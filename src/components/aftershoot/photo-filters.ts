import { createContext, useContext, useSyncExternalStore } from "react";
import type { ModelSubject } from "@/types/detection";
import type { AlbumHistory } from "./history/album-history";
import { toolOfKey } from "./history/edit-state";
import { CULL_IMAGES, photoAspect, SAMPLE_COUNT, type CullCategory } from "./cull-data";
import { dupId, dupOf, duplicateCount, duplicateIds, imageOf, stackRating } from "./duplicates";

// The filter bar's filters, and which photos they let through.
//
// Each tab keeps its own filters (Cull vs Edit & Retouch). Ratings and Colors
// are separate filters: ticking a star never ticks a colour, and a photo has
// to pass both. Inside one filter (or one section of Edit Status / More) the
// ticked options are OR'd; different filters are AND'd.
//
// Duplicates only stack in Culling while Cull Filters are on: then a stack
// stays in the grid / filmstrip when ANY of its photos passes, and its
// duplicates strip shows the whole stack. Otherwise (and in Edit & Retouch)
// each photo is checked on its own.

export type FilterScope = "cull" | "edit";
export type FlagFilter = "none" | "flagged" | "rejected";
export type PeopleMatch = "any" | "all";
/** How the search bar's chips combine: every one must match, or any one. */
export type ChipMatch = "all" | "any";

export type PhotoFilters = {
  flag: FlagFilter;
  /** Star ratings 0..5 (0 = unrated). */
  ratings: Set<number>;
  /** Colour labels, keyed by the rating they're drawn with (0 = none). */
  colors: Set<number>;
  people: Set<string>;
  peopleMatch: PeopleMatch;
  /** Cull Filters leaves ("Highlights", "Blurred", …). */
  cull: Set<string>;
  /** Edit Status, "Section/Option". */
  edit: Set<string>;
  /** More, "Section/Option". */
  more: Set<string>;
};

const empty = (): PhotoFilters => ({
  flag: "none",
  ratings: new Set(),
  colors: new Set(),
  people: new Set(),
  peopleMatch: "any",
  cull: new Set(),
  edit: new Set(),
  more: new Set(),
});

/* ---------------- Store ---------------- */

// Culling opens with the AI Selections (Highlights + Selected) ticked.
const state: Record<FilterScope, PhotoFilters> = {
  cull: { ...empty(), cull: new Set(["Highlights", "Selected"]) },
  edit: empty(),
};
const listeners = new Set<() => void>();

export function updateFilters(scope: FilterScope, patch: Partial<PhotoFilters>) {
  state[scope] = { ...state[scope], ...patch };
  listeners.forEach((l) => l());
}

export function useFilters(scope: FilterScope): PhotoFilters {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state[scope],
    () => state[scope],
  );
}

export const toggleIn = <T>(set: Set<T>, v: T) => {
  const next = new Set(set);
  if (next.has(v)) next.delete(v);
  else next.add(v);
  return next;
};

/* ---------------- Menu options (shared with the bar) ---------------- */

export type Section = { heading: string; options: string[] };

export const EDIT_STATUS_SECTIONS: Section[] = [
  { heading: "Edited", options: ["Yes", "No"] },
  { heading: "Retouched", options: ["Yes", "No"] },
];

export const CULL_TREE: { label: string; children: string[] }[] = [
  { label: "AI Selections", children: ["Highlights", "Selected"] },
  { label: "For Review", children: ["Maybe", "Blurred", "Closed Eyes"] },
];

// Two columns; the camera block sits below a divider.
export const MORE_TOP: [Section[], Section[]] = [
  [
    { heading: "File Type", options: ["RAW", "JPEG"] },
    { heading: "Warnings", options: ["With Warnings", "Without Warnings"] },
    { heading: "Faces", options: ["With Faces", "Without Faces"] },
  ],
  [
    { heading: "Orientation", options: ["Landscape", "Portrait"] },
    { heading: "Duplicates", options: ["With Duplicates", "Without Duplicates"] },
  ],
];
export const MORE_CAMERA: [Section[], Section[]] = [
  [
    { heading: "Camera Model", options: ["Canon EOS R5", "Sony A7 IV", "Nikon Z6 II"] },
    {
      heading: "Lens Model",
      options: [
        "EF-M 15-45mm f/3.5-6.3",
        "RF 50mm f/1.8",
        "FE 24-70mm f/2.8 GM",
        "FE 85mm f/1.4 GM",
      ],
    },
  ],
  [
    { heading: "Lens Serial", options: ["00000d9eb0", "LN1234567"] },
    { heading: "Photographer", options: ["Juliana", "Assistant"] },
  ],
];
export const MORE_SECTIONS = [...MORE_TOP.flat(), ...MORE_CAMERA.flat()];

/* ---------------- Per-photo attributes ---------------- */

/** Everything the matcher needs that lives in screen state. */
export type FilterContext = {
  ratingOf: (id: number) => number;
  flagged: Set<number>;
  history: AlbumHistory | null;
  subjects: ModelSubject[];
  /** The set the grid is scoped to (a section / quick set): always required. */
  scope?: (id: number) => boolean;
  /** The search bar's own chips (already combined by `match`); undefined with none. */
  search?: (id: number) => boolean;
  /**
   * How the chips in the search bar combine. The filter bar's flag, ratings,
   * labels, people, Edit Status and More show there as chips too
   * (./search/filter-chips), so they follow it: "all" = each must pass (the
   * filter bar's usual behaviour), "any" = one is enough. Cull Filters aren't
   * chips and always apply.
   */
  match?: ChipMatch;
};

const sampleIndex = (id: number) => imageOf(id) % SAMPLE_COUNT;

// Stable pseudo-random pick per photo (mock EXIF and AI flags).
function hash(id: number, salt: number) {
  let h = Math.imul(id + 1 + salt * 7919, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return (h ^ (h >>> 13)) >>> 0;
}

const CATEGORY_LABEL: Record<CullCategory, string> = {
  highlights: "Highlights",
  selected: "Selected",
  unrated: "Maybe",
  blurred: "Blurred",
  "closed-eyes": "Closed Eyes",
};
const RATING_CATEGORY: Record<number, CullCategory> = {
  5: "selected",
  4: "highlights",
  2: "blurred",
  1: "closed-eyes",
};

/** The AI's cull verdict for a photo (duplicates follow their stack rating). */
function cullLabel(id: number): string {
  const inStack = stackRating(id);
  if (inStack !== undefined) return CATEGORY_LABEL[RATING_CATEGORY[inStack] ?? "unrated"];
  return CATEGORY_LABEL[CULL_IMAGES[imageOf(id) % CULL_IMAGES.length].category];
}

function hasFaces(id: number, ctx: FilterContext) {
  const s = sampleIndex(id);
  if (ctx.subjects.length)
    return ctx.subjects.some((p) => p.appearances.some((a) => a.imageIndex === s));
  return hash(id, 3) % 5 !== 0;
}

/** Whether a photo has a given person in it (mock until detection finishes). */
export function hasPerson(id: number, personId: string, ctx: FilterContext) {
  const s = sampleIndex(id);
  const subject = ctx.subjects.find((p) => `p${p.id}` === personId);
  if (subject) return subject.appearances.some((a) => a.imageIndex === s);
  return hash(imageOf(id), Number(personId.replace(/\D/g, "")) || 1) % 3 === 0;
}

function editState(id: number, ctx: FilterContext) {
  const keys = ctx.history?.imageKeys(imageOf(id)) ?? [];
  const tools = keys.map(toolOfKey);
  return {
    Edited: tools.some((t) => t === "edit" || t === "crop" || t === "mask"),
    Retouched: tools.some((t) => t === "retouch" || t === "background" || t === "patch"),
  };
}

/** The option a photo has in each More section. */
function moreValues(id: number, ctx: FilterContext): Record<string, string> {
  const pick = (sec: string, salt: number) => {
    const opts = MORE_SECTIONS.find((s) => s.heading === sec)!.options;
    return opts[hash(imageOf(id), salt) % opts.length];
  };
  return {
    "File Type": pick("File Type", 11),
    Orientation: photoAspect(id) < 1 ? "Portrait" : "Landscape",
    Warnings: hash(imageOf(id), 13) % 4 === 0 ? "With Warnings" : "Without Warnings",
    Duplicates: duplicateCount(imageOf(id)) > 1 ? "With Duplicates" : "Without Duplicates",
    Faces: hasFaces(id, ctx) ? "With Faces" : "Without Faces",
    "Camera Model": pick("Camera Model", 17),
    "Lens Model": pick("Lens Model", 19),
    "Lens Serial": pick("Lens Serial", 23),
    Photographer: pick("Photographer", 29),
  };
}

/** A photo's AI cull label, edit status and More values — what search matches against. */
export function photoProperties(id: number, ctx: FilterContext) {
  return { cull: cullLabel(id), ...editState(id, ctx), more: moreValues(id, ctx) };
}

/** Ticked "Section/Option" ids grouped by section. */
function bySection(ids: Set<string>) {
  const out = new Map<string, Set<string>>();
  ids.forEach((id) => {
    const [sec, opt] = id.split("/");
    if (!out.has(sec)) out.set(sec, new Set());
    out.get(sec)!.add(opt);
  });
  return out;
}

/* ---------------- Matching ---------------- */

export const filterCount = (f: PhotoFilters) =>
  (f.flag !== "none" ? 1 : 0) +
  f.ratings.size +
  f.colors.size +
  f.people.size +
  f.cull.size +
  f.edit.size +
  f.more.size;

/**
 * One check per chip the search bar shows for this photo: each filter-bar
 * filter (inside one, ticked options are OR'd), then the search chips.
 * Lazy, so "all" / "any" can stop at the first miss / hit.
 */
function chipChecks(id: number, f: PhotoFilters, ctx: FilterContext): (() => boolean)[] {
  const checks: (() => boolean)[] = [];
  // No separate reject flag exists yet: Rejected = not picked.
  if (f.flag !== "none") checks.push(() => ctx.flagged.has(id) === (f.flag === "flagged"));
  if (f.ratings.size) checks.push(() => f.ratings.has(ctx.ratingOf(id)));
  // Colour labels are drawn from the rating (green = 5 …), so a photo's colour
  // is its rating's — but the Colors filter is ticked on its own.
  if (f.colors.size) checks.push(() => f.colors.has(ctx.ratingOf(id)));
  if (f.people.size)
    checks.push(() => {
      const hits = [...f.people].filter((p) => hasPerson(id, p, ctx)).length;
      return f.peopleMatch === "any" ? hits > 0 : hits === f.people.size;
    });
  for (const [sec, opts] of bySection(f.edit))
    checks.push(() => opts.has(editState(id, ctx)[sec as "Edited" | "Retouched"] ? "Yes" : "No"));
  for (const [sec, opts] of bySection(f.more))
    checks.push(() => opts.has(moreValues(id, ctx)[sec]));
  if (ctx.search) checks.push(() => ctx.search!(id));
  return checks;
}

/** Whether one photo passes the active filters and search. */
export function photoPasses(id: number, f: PhotoFilters, ctx: FilterContext): boolean {
  if (f.cull.size && !f.cull.has(cullLabel(id))) return false;
  if (ctx.scope && !ctx.scope(id)) return false;
  const checks = chipChecks(id, f, ctx);
  if (!checks.length) return true;
  return ctx.match === "any" ? checks.some((c) => c()) : checks.every((c) => c());
}

/** Per-scope matchers the views read: an album image (stack) and a single photo. */
export type PhotoFilterApi = {
  active: boolean;
  /** Cull Filters are on in Culling: filtering is per stack, and the duplicates strip / panel show. (Stack count badges always show in Culling.) */
  stacked: boolean;
  /**
   * Duplicates are NOT stacked (Edit & Retouch, or Culling with Cull Filters
   * off): every photo of a set gets its own tile in the grid and filmstrips.
   * Culling still shows the set's count on each; Edit & Retouch shows none.
   */
  flat: boolean;
  /** Album image (grid tile / filmstrip tile): any photo of its stack while stacked. */
  showImage: (image: number) => boolean;
  /** One photo on its own. */
  showPhoto: (id: number) => boolean;
  /**
   * How many album photos have an option, for the menu counts: "ratings:3",
   * "colors:5", "people:p1", "cull:Selected", "edit:Edited/Yes",
   * "more:File Type/RAW".
   */
  count: (key: string) => number;
};

/** Every option's photo count across the album's photos. */
function countOptions(ctx: FilterContext, total: number): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
  for (let id = 0; id < total; id++) {
    const rating = ctx.ratingOf(id);
    add(`ratings:${rating}`);
    add(`colors:${rating}`);
    add(`cull:${cullLabel(id)}`);
    const e = editState(id, ctx);
    add(`edit:Edited/${e.Edited ? "Yes" : "No"}`);
    add(`edit:Retouched/${e.Retouched ? "Yes" : "No"}`);
    for (const [sec, v] of Object.entries(moreValues(id, ctx))) add(`more:${sec}/${v}`);
    const s = sampleIndex(id);
    ctx.subjects.forEach((p) => {
      if (p.appearances.some((a) => a.imageIndex === s)) add(`people:p${p.id}`);
    });
  }
  return counts;
}

export function makeFilterApi(
  f: PhotoFilters,
  ctx: FilterContext,
  stacked: boolean,
  total: number,
  flat = false,
): PhotoFilterApi {
  const active = filterCount(f) > 0 || !!ctx.search || !!ctx.scope;
  const showPhoto = (id: number) => !active || photoPasses(id, f, ctx);
  const showImage = (image: number) =>
    !active ||
    (stacked ? duplicateIds(image).some((id) => photoPasses(id, f, ctx)) : showPhoto(image));
  // Counted on first use (when a menu opens), then reused for this render.
  let counts: Map<string, number> | null = null;
  const count = (key: string) => (counts ??= countOptions(ctx, total)).get(key) ?? 0;
  return { active, stacked, flat, showImage, showPhoto, count };
}

const SHOW_ALL: PhotoFilterApi = {
  active: false,
  stacked: false,
  flat: false,
  showImage: () => true,
  showPhoto: () => true,
  count: () => 0,
};
export const PhotoFilterContext = createContext<PhotoFilterApi>(SHOW_ALL);
export const usePhotoFilter = () => useContext(PhotoFilterContext);

/**
 * The next album image in `dir` that the filters show (arrow keys, , / .),
 * skipping hidden ones so the selection never lands on a photo that isn't on
 * screen. Null when there's none that way.
 */
export function nextShown(
  from: number,
  dir: 1 | -1,
  last: number,
  showImage: (image: number) => boolean,
): number | null {
  for (let i = from + dir; i >= 0 && i <= last; i += dir) if (showImage(i)) return i;
  return null;
}

/** The photos a tile list shows for an album image: every duplicate when flat, else the image. */
export const tilesOf = (image: number, flat: boolean) =>
  flat ? duplicateIds(image) : [image];

/**
 * The next photo in `dir` across every duplicate of every image (unstacked
 * Culling), skipping hidden ones. Null when there's none that way.
 */
export function nextShownPhoto(
  from: number,
  dir: 1 | -1,
  lastImage: number,
  showPhoto: (id: number) => boolean,
): number | null {
  let image = imageOf(from);
  let k = dupOf(from);
  for (;;) {
    k += dir;
    if (k < 0) {
      image -= 1;
      if (image < 0) return null;
      k = duplicateCount(image) - 1;
    } else if (k >= duplicateCount(image)) {
      image += 1;
      if (image > lastImage) return null;
      k = 0;
    }
    const id = dupId(image, k);
    if (showPhoto(id)) return id;
  }
}
