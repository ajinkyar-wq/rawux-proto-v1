import { getTetherShots } from "./tether-shots";

// Duplicate sets (placeholder data). Every album image has a set of N photos;
// since these are sample images, each duplicate is the SAME picture repeated.
// Loupe's duplicates strip, the Duplicates panel and Survey Mode all read from
// here so they agree on how many duplicates an image has.
//
// A duplicate needs its own identity (its own rating, its own tile in Survey).
// The first photo of a set (k = 0) is the album image itself; the others get a
// "virtual id" above VIRTUAL_BASE that decodes back to (image, k).

// Stack sizes are pseudo-random per image (stable across renders): mostly
// small stacks with the occasional big one.
const STACK_SIZES = [2, 2, 3, 3, 3, 4, 4, 5, 6, 7, 9, 12, 16];
function stackHash(image: number) {
  let h = Math.imul(image + 1, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return (h ^ (h >>> 13)) >>> 0;
}

/** About a third of album images have duplicates; the rest are single photos. */
export const isStacked = (image: number) => (stackHash(image) >>> 8) % 20 < 7;

/** Number of photos in an image's duplicate set (the image itself included). */
export const duplicateCount = (image: number) =>
  // Tethered captures come in one at a time: nothing is stacked.
  !getTetherShots() && isStacked(image) ? STACK_SIZES[stackHash(image) % STACK_SIZES.length] : 1;

/**
 * AI cull rating inside a stack: the album image itself (k = 0, the one the
 * filmstrip shows) is the stack's pick — 5★ / green. Every other duplicate is
 * strictly lower, 1–4★ (stable per photo).
 */
export function stackRating(id: number): number | undefined {
  const image = imageOf(id);
  if (duplicateCount(image) < 2) return undefined;
  const k = dupOf(id);
  return k === 0 ? 5 : 1 + (stackHash(image * 31 + k) % 4);
}

/**
 * The order a stack's photos show in the duplicates strip (and ↑ / ↓ / , / .
 * cycle through): as shot, or by importance — highest rating first, ties
 * keeping their shot order.
 */
export function stackOrder(
  image: number,
  ratingOf: (id: number) => number,
  byImportance: boolean,
): number[] {
  const ks = Array.from({ length: duplicateCount(image) }, (_, k) => k);
  if (!byImportance) return ks;
  return ks
    .map((k) => ({ k, r: ratingOf(dupId(image, k)) }))
    .sort((a, b) => b.r - a.r || a.k - b.k)
    .map((x) => x.k);
}

const VIRTUAL_BASE = 1_000_000;
const SLOTS = 1000; // max duplicates per image

/** Id of the k-th photo of an image's set (k = 0 is the image itself). */
export const dupId = (image: number, k: number) =>
  k === 0 ? image : VIRTUAL_BASE + image * SLOTS + k;

/** The album image a photo id belongs to. */
export const imageOf = (id: number) =>
  id >= VIRTUAL_BASE ? Math.floor((id - VIRTUAL_BASE) / SLOTS) : id;

/** Position of a photo id within its image's duplicate set. */
export const dupOf = (id: number) => (id >= VIRTUAL_BASE ? (id - VIRTUAL_BASE) % SLOTS : 0);

/** All photo ids in an image's duplicate set, in order. */
export const duplicateIds = (image: number) =>
  Array.from({ length: duplicateCount(image) }, (_, k) => dupId(image, k));

/** File name of a photo: duplicates get a numeric suffix. */
export const photoName = (id: number) => {
  const shot = getTetherShots()?.[imageOf(id)];
  if (shot) return `IMG_${String(shot.n).padStart(4, "0")}.${shot.ext}`;
  const base = `DSC0${3000 + imageOf(id)}`;
  const k = dupOf(id);
  return k === 0 ? `${base}.JPG` : `${base}-${k + 1}.JPG`;
};
