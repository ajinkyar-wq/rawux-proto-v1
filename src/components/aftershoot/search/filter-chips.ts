import type { Chip, Term } from "@/lib/semanticSearch/query";
import { COLOR_NAME_TO_RATING, RATING_TO_COLOR_NAME } from "../rating";
import { EDIT_STATUS_SECTIONS, MORE_SECTIONS, type PhotoFilters } from "../photo-filters";

// The search bar and the filter bar share one state. The filter bar's store
// (../photo-filters) is the source of truth for flag, ratings, labels, people,
// Edit Status and More:
//
//   • each of those filters shows in the search bar as one chip
//     (ratings 3★ + 4★ is one chip, "3, 4 stars"), and removing the chip clears
//     that filter;
//   • picking one of them in the search dropdown (or typing "picked",
//     "4 stars and above"…) ticks it in the filter bar instead of adding a
//     search-only chip.
//
// Cull Filters stay out of this: they're the AI's verdicts, shown in the side
// panel, and on by default in Culling.

/** A chip as the search bar shows it: a search chip, or one of the filter bar's filters. */
export type ShownChip = Chip & {
  /** Set on filter-bar chips: overrides termLabel(term). */
  label?: string;
  /** Colour dots for a label chip. */
  dots?: string[];
  /** A filter-bar filter, not a search chip. */
  filter?: boolean;
  /** Overrides termCategory(term) in the chip's tooltip. */
  category?: string;
};

/** The chip for the segment the grid is scoped to (always required, whatever AND / OR says). */
export const SCOPE_CHIP = "scope";

const FILTER_PREFIX = "filter:";
export const isFilterChip = (id: string) => id.startsWith(FILTER_PREFIX);

const labelDot = (rating: number) =>
  `var(--ui-color-label-${RATING_TO_COLOR_NAME[rating] ?? "gray"})`;
const colorName = (rating: number) => RATING_TO_COLOR_NAME[rating] ?? "none";
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const sortNum = (s: Set<number>) => [...s].sort((a, b) => a - b);

/** "3, 4 stars", "4+ stars", "Unrated, 5 stars". */
function ratingsLabel(values: number[]): string {
  const rated = values.filter((v) => v > 0);
  const lo = rated[0];
  const contiguousToTop =
    rated.length > 1 && rated[rated.length - 1] === 5 && rated.length === 6 - lo;
  const stars = contiguousToTop
    ? `${lo}+ stars`
    : rated.length
      ? `${rated.join(", ")} star${rated.length === 1 && rated[0] === 1 ? "" : "s"}`
      : "";
  return [values.includes(0) ? "Unrated" : "", stars].filter(Boolean).join(", ");
}

/** Section headings that a group of "Section/Option" ids touch, in order. */
function sectionsOf(ids: Set<string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  ids.forEach((id) => {
    const [sec, opt] = id.split("/");
    out.set(sec, [...(out.get(sec) ?? []), opt]);
  });
  return out;
}

const chip = (key: string, term: Term, label: string, dots?: string[]): ShownChip => ({
  id: FILTER_PREFIX + key,
  raw: label,
  term,
  join: "and",
  label,
  dots,
  filter: true,
});

/** The filter bar's filters as search-bar chips. */
export function filterChips(f: PhotoFilters, people: { id: string; name: string }[]): ShownChip[] {
  const out: ShownChip[] = [];
  if (f.flag !== "none") {
    const value = f.flag === "flagged" ? "picked" : "rejected";
    out.push(chip("flag", { kind: "flag", value }, value === "picked" ? "Picked" : "Rejected"));
  }
  if (f.ratings.size) {
    const values = sortNum(f.ratings);
    out.push(chip("ratings", { kind: "stars", cmp: "eq", value: values[0] }, ratingsLabel(values)));
  }
  if (f.colors.size) {
    const values = sortNum(f.colors).reverse(); // green first, as in the bar
    const names = values.filter((r) => r > 0).map((r) => titleCase(colorName(r)));
    const label = [
      names.length === 1 ? `${names[0]} label` : names.length ? `${names.join(", ")} labels` : "",
      values.includes(0) ? "No label" : "",
    ]
      .filter(Boolean)
      .join(", ");
    out.push(
      chip("colors", { kind: "color", value: colorName(values[0]) }, label, values.map(labelDot)),
    );
  }
  if (f.people.size) {
    const named = [...f.people].map((id) => ({
      id,
      name: people.find((p) => p.id === id)?.name ?? id,
    }));
    out.push(
      chip(
        "people",
        { kind: "person", id: named[0].id, name: named[0].name },
        named.map((p) => p.name).join(f.peopleMatch === "all" ? " & " : ", "),
      ),
    );
  }
  for (const [sec, opts] of sectionsOf(f.edit)) {
    const key = sec as "Edited" | "Retouched";
    const label =
      opts.length === 1 ? (opts[0] === "Yes" ? key : `Not ${key.toLowerCase()}`) : `${key}: any`;
    out.push(chip(`edit:${sec}`, { kind: "edit", key, value: opts[0] === "Yes" }, label));
  }
  for (const [sec, opts] of sectionsOf(f.more)) {
    out.push(
      chip(
        `more:${sec}`,
        { kind: "property", section: sec, option: opts[0] },
        sec === "File Type" ? `${opts.join(", ")} files` : opts.join(", "),
      ),
    );
  }
  return out;
}

const withAdded = <T>(set: Set<T>, ...values: T[]) => new Set([...set, ...values]);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, k) => from + k);

/**
 * The filter-bar change a search term stands for, or null when the term is
 * search-only (AI text, ISO, capture time…). Adds to what's ticked; a star
 * range ("4+ stars") replaces the ticked ratings.
 */
export function termToFilters(t: Term, f: PhotoFilters): Partial<PhotoFilters> | null {
  switch (t.kind) {
    case "flag":
      return { flag: t.value === "picked" ? "flagged" : "rejected" };
    case "stars":
      if (t.cmp === "gte") return { ratings: new Set(range(Math.max(t.value, 1), 5)) };
      if (t.cmp === "lte") return { ratings: new Set(range(0, t.value)) };
      return { ratings: withAdded(f.ratings, t.value) };
    case "color":
      return {
        colors: withAdded(f.colors, t.value === "none" ? 0 : COLOR_NAME_TO_RATING[t.value]),
      };
    case "person":
      return { people: withAdded(f.people, t.id) };
    case "edit":
      if (!EDIT_STATUS_SECTIONS.some((s) => s.heading === t.key)) return null;
      return { edit: withAdded(f.edit, `${t.key}/${t.value ? "Yes" : "No"}`) };
    case "property": {
      const sec = MORE_SECTIONS.find((s) => s.heading === t.section);
      if (!sec?.options.includes(t.option)) return null;
      return { more: withAdded(f.more, `${t.section}/${t.option}`) };
    }
    default:
      return null;
  }
}

const colorRating = (value: Extract<Term, { kind: "color" }>["value"]) =>
  value === "none" ? 0 : COLOR_NAME_TO_RATING[value];

/** Whether the search menu's quick row term (exact stars, flag, colour) is ticked in the filter bar. */
export function termIsOn(t: Term, f: PhotoFilters): boolean {
  if (t.kind === "stars") return t.cmp === "eq" && f.ratings.has(t.value);
  if (t.kind === "flag") return f.flag === (t.value === "picked" ? "flagged" : "rejected");
  if (t.kind === "color") return f.colors.has(colorRating(t.value));
  return false;
}

/** Unticking a quick row term: the filter-bar change, or null when it isn't one. */
export function termOffFilters(t: Term, f: PhotoFilters): Partial<PhotoFilters> | null {
  const without = <T>(set: Set<T>, v: T) => new Set([...set].filter((x) => x !== v));
  if (t.kind === "stars") return { ratings: without(f.ratings, t.value) };
  if (t.kind === "flag") return { flag: "none" };
  if (t.kind === "color") return { colors: without(f.colors, colorRating(t.value)) };
  return null;
}

/** Removing a filter chip: clear that filter. */
export function clearFilterChip(id: string, f: PhotoFilters): Partial<PhotoFilters> {
  const key = id.slice(FILTER_PREFIX.length);
  const dropSection = (ids: Set<string>, sec: string) =>
    new Set([...ids].filter((x) => !x.startsWith(`${sec}/`)));
  if (key === "flag") return { flag: "none" };
  if (key === "ratings") return { ratings: new Set() };
  if (key === "colors") return { colors: new Set() };
  if (key === "people") return { people: new Set() };
  if (key.startsWith("edit:")) return { edit: dropSection(f.edit, key.slice(5)) };
  if (key.startsWith("more:")) return { more: dropSection(f.more, key.slice(5)) };
  return {};
}

/** Every filter that shows as a chip, cleared (Cull Filters stay). */
export const CLEARED_CHIP_FILTERS: Partial<PhotoFilters> = {
  flag: "none",
  ratings: new Set(),
  colors: new Set(),
  people: new Set(),
  edit: new Set(),
  more: new Set(),
};
