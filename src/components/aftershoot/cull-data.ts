import { imageOf } from "./duplicates";
import { getTetherShots } from "./tether-shots";

// Shared cull dataset — the single source of truth that BOTH the FilterBar
// (star + color filters) and the side-panel Cull Filters filter against, and
// that the CanvasGrid renders. Each image has a rating; rating maps to a color
// and a cull category (see ./rating).
//
// The label counts shown in the Cull Filters panel are the "real" numbers
// (Selected 90, Highlights 60, …). The grid renders a lighter PROPORTIONAL
// sample (÷10) so we don't draw hundreds of tiles, while the filter math still
// lines up category-by-category.

export type CullCategory = "selected" | "highlights" | "blurred" | "closed-eyes" | "unrated";

// Real counts (shown as labels in the Cull Filters panel).
export const CATEGORY_COUNT: Record<CullCategory, number> = {
  selected: 90,
  highlights: 60,
  blurred: 70,
  "closed-eyes": 45,
  unrated: 5,
};

// rating each category maps to (0 = unrated). 5=green,4=blue,2=red,1=purple.
export const CATEGORY_RATING: Record<CullCategory, number> = {
  selected: 5,
  highlights: 4,
  blurred: 2,
  "closed-eyes": 1,
  unrated: 0,
};

// Proportional sample size per category for the grid (÷10, min 1).
const SAMPLE_DIVISOR = 10;
function sampleCount(c: CullCategory) {
  return Math.max(1, Math.round(CATEGORY_COUNT[c] / SAMPLE_DIVISOR));
}

export type CullImage = {
  id: number;
  name: string;
  category: CullCategory;
  rating: number; // 0..5
};

// Build the proportional sample, interleaving categories so the grid looks
// mixed rather than grouped.
export const CULL_IMAGES: CullImage[] = (() => {
  const order: CullCategory[] = ["selected", "highlights", "blurred", "closed-eyes", "unrated"];
  // Per-category queues of the right length.
  const queues = order.map((c) => Array.from({ length: sampleCount(c) }, () => c));
  const interleaved: CullCategory[] = [];
  let added = true;
  while (added) {
    added = false;
    for (const q of queues) {
      const next = q.shift();
      if (next) {
        interleaved.push(next);
        added = true;
      }
    }
  }
  return interleaved.map((category, id) => ({
    id,
    name: `DSC0${3000 + id}.JPG`,
    category,
    rating: CATEGORY_RATING[category],
  }));
})();

// The sample album's photos (src/assets/samples), sorted by filename. Every
// image in the prototype is one of these; ids wrap around when there are more
// tiles than photos. All are 3:2.
const sorted = (g: Record<string, unknown>) =>
  Object.entries(g)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, url]) => url as string);

// Each album shows one sample set. Portrait samples (2:3) are listed by sorted
// index; the rest are 3:2 landscape.
const SAMPLE_SETS: { urls: string[]; portrait: Set<number> }[] = [
  {
    // Sample Album: src/assets/samples
    urls: sorted(import.meta.glob("../../assets/samples/*.webp", { eager: true, query: "?url", import: "default" })),
    portrait: new Set([5, 10, 13, 14, 16, 17, 18, 19, 20, 21, 22, 23, 25, 27, 31]),
  },
  {
    // Hong Kong & New Zealand: src/assets/samples-2 — one photographer's trip
    // (Bernard Spragg, public domain; see CREDITS.json there): harbour, skyline,
    // streets, ferries, lakes, mountains, coast.
    urls: sorted(import.meta.glob("../../assets/samples-2/*.jpg", { eager: true, query: "?url", import: "default" })),
    portrait: new Set(),
  },
];
// Small (512px) copies of the samples for every thumbnail — the originals are
// 6000×4000, far too big to decode per tile. Regenerate with:
//   sips -Z 512 -s format jpeg -s formatOptions 82 <photo> --out src/assets/thumbs/<set>/<name>.jpg
const baseName = (u: string) => /([^/?#]+?)(?:-[A-Za-z0-9_-]{6,})?\.[a-z]+(?:[?#].*)?$/i.exec(u)?.[1] ?? u;
const THUMBS = new Map<string, string>(
  Object.entries(
    import.meta.glob("../../assets/thumbs/*/*.jpg", { eager: true, query: "?url", import: "default" }) as Record<
      string,
      string
    >,
  ).map(([path, url]) => [`${path.split("/").slice(-2, -1)[0]}/${baseName(path)}`, url]),
);
const SET_DIRS = ["samples", "samples-2"];
const thumbOf = (set: number, url: string) => (SET_DIRS[set] ? THUMBS.get(`${SET_DIRS[set]}/${baseName(url)}`) : undefined);

let active = SAMPLE_SETS[0];
let activeSet = 0;
let SAMPLE_URLS = active.urls;
// A tethered album's photo shows the sample its capture stands in for.
const sampleOfImage = (image: number) => getTetherShots()?.[image]?.sample ?? image;
const sampleIndex = (id: number) => ((id % SAMPLE_URLS.length) + SAMPLE_URLS.length) % SAMPLE_URLS.length;

/** Switches every photo in the app to an album's sample set (call before the album renders). */
export function setSampleSet(i: number) {
  active = SAMPLE_SETS[i] ?? SAMPLE_SETS[0];
  activeSet = SAMPLE_SETS[i] ? i : 0;
  SAMPLE_URLS = active.urls;
  SAMPLE_COUNT = SAMPLE_URLS.length;
}

/** Adds a photo set (e.g. an album made with Import) and returns its index. */
export function registerSampleSet(urls: string[], portrait: number[] = []): number {
  SAMPLE_SETS.push({ urls, portrait: new Set(portrait) });
  return SAMPLE_SETS.length - 1;
}

/** Which sample photo a photo (or duplicate) shows: what search indexes. */
export const photoSample = (id: number) => sampleIndex(sampleOfImage(imageOf(id)));

/** A sample photo's thumbnail (≤ 512px) — plenty for CLIP's 224px input. */
export const sampleThumbUrl = (n: number) => {
  const url = sampleUrl(n);
  return thumbOf(activeSet, url) ?? url;
};

/** First photo of a sample set (album covers). */
export const sampleSetCover = (i: number) => (SAMPLE_SETS[i] ?? SAMPLE_SETS[0]).urls[0];

/** Native width:height of an image's photo (3:2 landscape or 2:3 portrait). */
export const photoAspect = (id: number) =>
  active.portrait.has(sampleIndex(sampleOfImage(imageOf(id)))) ? 2 / 3 : 3 / 2;

/** Number of distinct sample photos. */
export let SAMPLE_COUNT = SAMPLE_URLS.length;

export const sampleUrl = (n: number) => SAMPLE_URLS[((n % SAMPLE_URLS.length) + SAMPLE_URLS.length) % SAMPLE_URLS.length];

// Photo for an image: the same picture every time for the same id. `width` is
// picks the small thumbnail copy (≤ 480) or the full photo.
// Thumbnail sizes (≤ 480) get the small copy when there is one.
export const photoUrl = (id: number, width = 1200) => {
  const url = sampleUrl(sampleOfImage(imageOf(id)));
  return (width <= 480 && thumbOf(activeSet, url)) || url;
};
