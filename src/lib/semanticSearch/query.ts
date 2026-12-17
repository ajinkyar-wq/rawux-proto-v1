// One search bar for semantic and metadata queries.
//
// Each chip the user enters is parsed into a Term: either a metadata / AI
// property condition (stars, colour label, pick, Blurred, ISO, capture time…)
// or, when nothing structured matches, free text that CLIP scores
// semantically. Chips combine by one AND / OR switch per tab (every chip
// must match, or any one); see use-album-search.
//
// Pure module: everything it knows about a photo comes in through PhotoFacts,
// so it doesn't depend on how the app mocks or stores that data.

export type Cmp = "gte" | "lte" | "eq";
export type ColorName = "green" | "blue" | "yellow" | "red" | "purple";

export type Term =
  | { kind: "semantic"; text: string }
  | { kind: "section"; id: string; name: string }
  | { kind: "stars"; cmp: Cmp; value: number }
  | { kind: "color"; value: ColorName | "none" }
  | { kind: "flag"; value: "picked" | "rejected" }
  | { kind: "cull"; value: string } // AI cull label: Highlights, Selected, Maybe, Blurred, Closed Eyes
  | { kind: "edit"; key: "Edited" | "Retouched"; value: boolean }
  | { kind: "property"; section: string; option: string } // "File Type" / "RAW", "Faces" / "With Faces"…
  | { kind: "iso"; cmp: Cmp; value: number }
  | { kind: "aperture"; cmp: Cmp; value: number }
  | { kind: "focal"; cmp: Cmp; value: number }
  | { kind: "shutter"; cmp: Cmp; value: number } // seconds; lte = faster
  | { kind: "camera"; value: string }
  | { kind: "lens"; value: string }
  | { kind: "time"; from: number; to: number } // minutes since midnight, inclusive
  // A metadata value picked from the search dropdown (Flash, Location, Keyword…).
  | { kind: "field"; field: FieldKey; value: string }
  // A detected person, picked from the People row.
  | { kind: "person"; id: string; name: string };

/** Metadata the dropdown offers that has no typed shorthand. */
export type FieldKey = "flash" | "location" | "keyword" | "extension" | "album";

export const FIELD_LABEL: Record<FieldKey, string> = {
  flash: "Flash",
  location: "Location",
  keyword: "Keyword",
  extension: "Extension",
  album: "Album",
};

export type Join = "and" | "or";

export interface Chip {
  id: string;
  raw: string;
  term: Term;
  /**
   * How this chip joins the previous one (matchesQuery only). The search bar
   * no longer sets it per chip: chips combine by the tab's AND / OR switch.
   */
  join: Join;
}

export interface ParseContext {
  cameras?: string[];
  lenses?: string[];
  photographers?: string[];
  sections?: Array<{ id: string; name: string }>;
}

// ── Parsing ──────────────────────────────────────────────────────────────────

const NUMBER_WORDS: Record<string, string> = {
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
};

const GTE_RE =
  /(>=|≥|>|\+|\babove\b|\bover\b|\bmore than\b|\bgreater than\b|\bhigher than\b|\bat least\b|\bminimum\b|\bmin\b|\band (?:above|up|higher|more|over)\b|\bor (?:more|higher|above|better)\b|\bslower than\b|\blonger than\b)/;
const LTE_RE =
  /(<=|≤|<|\bbelow\b|\bunder\b|\bless than\b|\blower than\b|\bat most\b|\bmaximum\b|\bmax\b|\band (?:below|under|lower|less)\b|\bor (?:less|lower|below|fewer)\b|\bfaster than\b|\bshorter than\b)/;

function cmpOf(s: string): Cmp {
  if (GTE_RE.test(s)) return "gte";
  if (LTE_RE.test(s)) return "lte";
  return "eq";
}

const BRANDS =
  /\b(sony|canon|nikon|fuji(?:film)?|leica|panasonic|lumix|olympus|om system|hasselblad|ricoh|pentax|sigma|iphone|pixel)\b/;

/** Phrases for the AI / album properties, longest first within each. */
const PROPERTY_PHRASES: Array<[RegExp, Term]> = [
  [/^(picked|picks|flagged|pick)$/, { kind: "flag", value: "picked" }],
  [/^(rejected|rejects|not picked|unpicked)$/, { kind: "flag", value: "rejected" }],
  [/^(closed eyes?|eyes? closed|blinks?|blinking)$/, { kind: "cull", value: "Closed Eyes" }],
  [/^(blur(?:red|ry)?|out of focus|soft focus|motion blur)$/, { kind: "cull", value: "Blurred" }],
  [/^highlights?$/, { kind: "cull", value: "Highlights" }],
  [/^(selected|ai selected|selections?)$/, { kind: "cull", value: "Selected" }],
  [/^(maybe|for review|needs review)$/, { kind: "cull", value: "Maybe" }],
  [/^(edited|has edits)$/, { kind: "edit", key: "Edited", value: true }],
  [/^(not edited|unedited|no edits)$/, { kind: "edit", key: "Edited", value: false }],
  [/^(retouched)$/, { kind: "edit", key: "Retouched", value: true }],
  [/^(not retouched|unretouched)$/, { kind: "edit", key: "Retouched", value: false }],
  [/^(raws?|raw files?|raw photos?)$/, { kind: "property", section: "File Type", option: "RAW" }],
  [/^(jpe?gs?|jpe?g files?)$/, { kind: "property", section: "File Type", option: "JPEG" }],
  [
    /^(vertical|portrait orientation|vertical (?:photos?|shots?|images?))$/,
    { kind: "property", section: "Orientation", option: "Portrait" },
  ],
  [
    /^(horizontal|landscape orientation|horizontal (?:photos?|shots?|images?))$/,
    { kind: "property", section: "Orientation", option: "Landscape" },
  ],
  [
    /^(duplicates?|with duplicates|has duplicates|stacked)$/,
    { kind: "property", section: "Duplicates", option: "With Duplicates" },
  ],
  [
    /^(no duplicates|without duplicates|unique)$/,
    { kind: "property", section: "Duplicates", option: "Without Duplicates" },
  ],
  [
    /^(faces?|with faces|has faces|people)$/,
    { kind: "property", section: "Faces", option: "With Faces" },
  ],
  [
    /^(no faces|without faces|no people)$/,
    { kind: "property", section: "Faces", option: "Without Faces" },
  ],
  [
    /^(warnings?|with warnings|has warnings)$/,
    { kind: "property", section: "Warnings", option: "With Warnings" },
  ],
  [
    /^(no warnings|without warnings)$/,
    { kind: "property", section: "Warnings", option: "Without Warnings" },
  ],
];

/** Parse "6 pm" / "18:30" / "6:30pm" tokens → minutes since midnight. */
function parseTimes(s: string): number[] {
  const out: number[] = [];
  const re = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const [, hStr, minStr, ampm] = m;
    // A bare number isn't a time — require am/pm or an HH:MM form.
    if (!ampm && minStr == null) continue;
    let h = parseInt(hStr, 10);
    const min = minStr ? parseInt(minStr, 10) : 0;
    if (h > 23 || min > 59) continue;
    if (ampm === "pm" && h < 12) h += 12;
    if (ampm === "am" && h === 12) h = 0;
    out.push(h * 60 + min);
  }
  return out;
}

export function parseTerm(input: string, ctx: ParseContext = {}): Term {
  const raw = input.trim();
  let s = raw.toLowerCase().replace(/\s+/g, " ");
  s = s.replace(/\b(zero|one|two|three|four|five)\b/g, (w) => NUMBER_WORDS[w]);

  // Section: exact name, or "in ceremony" / "section: ceremony".
  const sectionName = s.replace(/^(?:in|section:?)\s+/, "").replace(/\s+section$/, "");
  const section = ctx.sections?.find(
    (sec) => sec.name.toLowerCase() === sectionName || sec.id === sectionName,
  );
  if (section) return { kind: "section", id: section.id, name: section.name };

  for (const [re, term] of PROPERTY_PHRASES) if (re.test(s)) return term;

  // Photographer (album property).
  const byline = s.replace(/^(?:shot by|by|photographer:?)\s+/, "");
  const who = ctx.photographers?.find((p) => p.toLowerCase() === byline);
  if (who) return { kind: "property", section: "Photographer", option: who };

  // Colour label: "red", "red label", "green tag", "no label".
  if (/^(no (?:colou?r )?(?:label|tag)|unlabell?ed|no colou?r)$/.test(s))
    return { kind: "color", value: "none" };
  const color = s.match(
    /^(red|yellow|green|blue|purple)(?: (?:colou?r )?(?:label|tag)s?| colou?r)?$/,
  );
  if (color) return { kind: "color", value: color[1] as ColorName };

  // Stars: "4 stars and above", "4+ stars", "★4", "unrated".
  if (/^(unrated|no stars?|not rated)$/.test(s)) return { kind: "stars", cmp: "eq", value: 0 };
  if (/^rated$/.test(s)) return { kind: "stars", cmp: "gte", value: 1 };
  const stars = s.match(/(\d)\s*\+?\s*(?:stars?|★)/) ?? s.match(/★\s*(\d)/);
  if (stars) return { kind: "stars", cmp: cmpOf(s), value: Math.min(5, parseInt(stars[1], 10)) };

  // ISO.
  const iso = s.match(/\biso\b\D{0,24}?(\d{2,6})/) ?? s.match(/(\d{2,6})\s*iso\b/);
  if (iso) return { kind: "iso", cmp: cmpOf(s), value: parseInt(iso[1], 10) };

  // Aperture: "f/1.4", "f1.4", "aperture 2.8".
  const ap =
    s.match(/\bf\s*\/\s*(\d+(?:\.\d+)?)/) ??
    s.match(/\bf(\d+(?:\.\d+)?)\b/) ??
    s.match(/\baperture\b\D{0,16}?(\d+(?:\.\d+)?)/);
  if (ap) {
    // "f/2.8 or wider" means a smaller f-number.
    let cmp = cmpOf(s);
    if (/\bwider\b/.test(s)) cmp = "lte";
    if (/\bnarrower\b/.test(s)) cmp = "gte";
    return { kind: "aperture", cmp, value: parseFloat(ap[1]) };
  }

  // Shutter speed: "1/1000", "shutter 2s", "faster than 1/500".
  const frac = s.match(/\b1\s*\/\s*(\d+)\b/);
  if (frac) return { kind: "shutter", cmp: cmpOf(s), value: 1 / parseInt(frac[1], 10) };
  const secs = s.match(/\bshutter\b\D{0,24}?(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?\b/);
  if (secs) return { kind: "shutter", cmp: cmpOf(s), value: parseFloat(secs[1]) };

  // Zoom range → lens ("24-70mm"); single focal length → focal ("85mm").
  const range = s.match(/\b(\d{1,3})\s*-\s*(\d{1,3})\s*mm\b/);
  if (range) return { kind: "lens", value: `${range[1]}-${range[2]}` };
  const focal = s.match(/\b(\d{1,4})\s*mm\b/);
  if (focal) return { kind: "focal", cmp: cmpOf(s), value: parseInt(focal[1], 10) };

  // Capture time: "between 6 PM and 8 PM", "after 6pm", "before 10:30".
  const times = parseTimes(s);
  if (times.length >= 2)
    return { kind: "time", from: Math.min(times[0], times[1]), to: Math.max(times[0], times[1]) };
  if (times.length === 1) {
    if (/\b(after|since|from|later than)\b/.test(s))
      return { kind: "time", from: times[0], to: 24 * 60 - 1 };
    if (/\b(before|until|till|by|earlier than)\b/.test(s))
      return { kind: "time", from: 0, to: times[0] };
    return { kind: "time", from: times[0], to: times[0] + 59 };
  }

  // Camera / lens: match against what's actually in the album, then brands.
  const stripped = s.replace(/^(?:shot (?:on|with)|camera:?|lens:?)\s+/, "");
  if (stripped.length >= 2) {
    const hit = (list?: string[]) =>
      list?.some((c) => {
        const lc = c.toLowerCase();
        return lc.includes(stripped) || stripped.includes(lc);
      });
    if (hit(ctx.cameras)) return { kind: "camera", value: stripped };
    if (hit(ctx.lenses)) return { kind: "lens", value: stripped };
    if (BRANDS.test(stripped) && stripped.split(" ").length <= 4)
      return { kind: "camera", value: stripped };
  }

  return { kind: "semantic", text: raw };
}

// ── Labels ───────────────────────────────────────────────────────────────────

const CMP_SYMBOL: Record<Cmp, string> = { gte: "≥ ", lte: "≤ ", eq: "" };

function fmtTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${ampm}` : `${h12} ${ampm}`;
}

const fmtShutter = (sec: number) => (sec < 1 ? `1/${Math.round(1 / sec)}s` : `${sec}s`);
const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

export function termLabel(t: Term): string {
  switch (t.kind) {
    case "semantic":
      return t.text;
    case "section":
      return t.name;
    case "stars":
      if (t.cmp === "eq" && t.value === 0) return "Unrated";
      return t.cmp === "gte"
        ? `${t.value}+ stars`
        : t.cmp === "lte"
          ? `≤ ${t.value} stars`
          : `${t.value} star${t.value === 1 ? "" : "s"}`;
    case "color":
      return t.value === "none" ? "No label" : `${titleCase(t.value)} label`;
    case "flag":
      return t.value === "picked" ? "Picked" : "Rejected";
    case "cull":
      return t.value;
    case "edit":
      return t.value ? t.key : `Not ${t.key.toLowerCase()}`;
    case "property":
      return t.section === "Orientation"
        ? t.option === "Portrait"
          ? "Vertical"
          : "Horizontal"
        : t.section === "File Type"
          ? `${t.option} files`
          : t.section === "Photographer"
            ? `By ${t.option}`
            : t.option;
    case "iso":
      return `ISO ${CMP_SYMBOL[t.cmp]}${t.value}`;
    case "aperture":
      return `${CMP_SYMBOL[t.cmp]}f/${t.value}`;
    case "focal":
      return `${CMP_SYMBOL[t.cmp]}${t.value}mm`;
    case "shutter":
      return t.cmp === "lte"
        ? `Faster than ${fmtShutter(t.value)}`
        : t.cmp === "gte"
          ? `Slower than ${fmtShutter(t.value)}`
          : fmtShutter(t.value);
    case "camera":
      return titleCase(t.value);
    case "lens":
      return /^\d+-\d+$/.test(t.value) ? `${t.value}mm lens` : titleCase(t.value);
    case "time":
      if (t.from === 0) return `Before ${fmtTime(t.to)}`;
      if (t.to === 24 * 60 - 1) return `After ${fmtTime(t.from)}`;
      return `${fmtTime(t.from)} – ${fmtTime(t.to)}`;
    case "field":
      return t.field === "flash"
        ? `Flash ${t.value.toLowerCase()}`
        : t.field === "extension"
          ? `.${t.value}`
          : t.value;
    case "person":
      return t.name;
  }
}

/** Category shown in the parse preview so users see how their text was read. */
export function termCategory(t: Term): string {
  switch (t.kind) {
    case "semantic":
      return "AI search";
    case "section":
      return "Section";
    case "stars":
    case "color":
    case "flag":
      return "Rating & labels";
    case "cull":
      return "AI cull";
    case "edit":
      return "Edit status";
    case "property":
      return t.section;
    case "time":
      return "Capture time";
    case "field":
      return FIELD_LABEL[t.field];
    case "person":
      return "People";
    default:
      return "Camera & capture";
  }
}

// ── Semantic matching ────────────────────────────────────────────────────────

/** Tunables for turning raw CLIP cosine similarities into matches. */
export const SEMANTIC_TUNING = {
  /** Std-devs above the album mean a photo must score to count as a match. */
  zThreshold: 1.0,
  /** …and it must be within this much of the best-scoring photo. */
  topMargin: 0.06,
  /** Below this best score the query is treated as weak (no confident hits). */
  weakTop: 0.22,
  /** In weak mode, show this many closest photos instead of nothing. */
  weakTopK: 8,
};

export interface SemanticMatch {
  /** Per sample photo: similarity (NaN if not indexed yet). */
  scores: Float32Array;
  matched: Uint8Array;
  weak: boolean;
}

export function matchSemantic(scores: Float32Array): SemanticMatch {
  const n = scores.length;
  const matched = new Uint8Array(n);
  let count = 0;
  let sum = 0;
  let top = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = scores[i];
    if (Number.isNaN(v)) continue;
    count++;
    sum += v;
    if (v > top) top = v;
  }
  if (!count) return { scores, matched, weak: false };
  const mean = sum / count;
  let varSum = 0;
  for (let i = 0; i < n; i++) if (!Number.isNaN(scores[i])) varSum += (scores[i] - mean) ** 2;
  const std = Math.sqrt(varSum / count);

  const weak = top < SEMANTIC_TUNING.weakTop;
  if (weak) {
    Array.from({ length: n }, (_, i) => i)
      .filter((i) => !Number.isNaN(scores[i]))
      .sort((a, b) => scores[b] - scores[a])
      .slice(0, SEMANTIC_TUNING.weakTopK)
      .forEach((i) => (matched[i] = 1));
    return { scores, matched, weak };
  }

  const threshold = Math.max(
    mean + SEMANTIC_TUNING.zThreshold * std,
    top - SEMANTIC_TUNING.topMargin,
  );
  for (let i = 0; i < n; i++) if (scores[i] >= threshold) matched[i] = 1;
  return { scores, matched, weak };
}

// ── Evaluation ───────────────────────────────────────────────────────────────

/** What a term can ask about one photo. */
export interface PhotoFacts {
  rating: number;
  /** Colour label name, or "none". */
  color: ColorName | "none";
  flagged: boolean;
  cull: string;
  edited: boolean;
  retouched: boolean;
  /** Album property sections → the photo's option ("File Type" → "RAW"). */
  properties: Record<string, string>;
  iso?: number;
  aperture?: number;
  shutter?: number;
  focal?: number;
  camera?: string;
  lens?: string;
  /** Capture time, minutes since midnight. */
  minutes?: number;
  /** Which sample photo it shows (semantic scores are per sample). */
  sample: number;
  section?: string;
  /** Values for the dropdown-only metadata (keywords hold several). */
  fields?: Partial<Record<FieldKey, string | string[]>>;
  /** Whether a detected person is in the photo. */
  hasPerson?: (personId: string) => boolean;
}

/** semantic text → match info (undefined while its embedding is pending). */
export type SemanticMatches = Map<string, SemanticMatch | undefined>;

function cmpNum(v: number | undefined, cmp: Cmp, target: number, eps = 0): boolean {
  if (v == null || Number.isNaN(v)) return false;
  if (cmp === "gte") return v >= target - eps;
  if (cmp === "lte") return v <= target + eps;
  return Math.abs(v - target) <= eps;
}

const squash = (s: string) => s.toLowerCase().replace(/[\s-]+/g, "");

export function matchTerm(t: Term, p: PhotoFacts, semantic: SemanticMatches): boolean {
  switch (t.kind) {
    case "semantic":
      return !!semantic.get(t.text)?.matched[p.sample];
    case "section":
      return p.section === t.id;
    case "stars":
      return cmpNum(p.rating, t.cmp, t.value);
    case "color":
      return p.color === t.value;
    case "flag":
      return t.value === "picked" ? p.flagged : !p.flagged;
    case "cull":
      return p.cull === t.value;
    case "edit":
      return (t.key === "Edited" ? p.edited : p.retouched) === t.value;
    case "property":
      return p.properties[t.section] === t.option;
    case "iso":
      return cmpNum(p.iso, t.cmp, t.value);
    case "aperture":
      return cmpNum(p.aperture, t.cmp, t.value, 0.05);
    case "focal":
      return cmpNum(p.focal, t.cmp, t.value, 0.5);
    case "shutter":
      return cmpNum(p.shutter, t.cmp, t.value, t.value * 0.02);
    case "camera":
      return !!p.camera && squash(p.camera).includes(squash(t.value));
    case "lens":
      return !!p.lens && squash(p.lens).includes(squash(t.value));
    case "time":
      return p.minutes != null && p.minutes >= t.from && p.minutes <= t.to;
    case "field": {
      const v = p.fields?.[t.field];
      return Array.isArray(v) ? v.includes(t.value) : v === t.value;
    }
    case "person":
      return !!p.hasPerson?.(t.id);
  }
}

/** Split chips into OR-groups of AND-ed terms. */
export function toGroups(chips: Chip[]): Chip[][] {
  const groups: Chip[][] = [];
  chips.forEach((c, k) => {
    if (k === 0 || c.join === "or") groups.push([c]);
    else groups[groups.length - 1].push(c);
  });
  return groups;
}

/** Whether a photo matches the chips (no chips = everything matches). */
export function matchesQuery(chips: Chip[], p: PhotoFacts, semantic: SemanticMatches): boolean {
  if (!chips.length) return true;
  return toGroups(chips).some((g) => g.every((c) => matchTerm(c.term, p, semantic)));
}
