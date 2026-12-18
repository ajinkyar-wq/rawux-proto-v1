import type React from "react";
import { useSyncExternalStore } from "react";
import { imageOf } from "../duplicates";
import { photoAspect } from "../cull-data";
import { sliderKey, type AlbumHistory } from "../history/album-history";

// Shared crop definitions: the Crop panel's Aspect Ratio options and how to
// read an image's current crop out of the album history (used by the
// filmstrip to draw each thumbnail at its cropped shape).

// Stored by index (per image, in the album history): only ever append.
export const CROP_ASPECTS = [
  "Original",
  "Free",
  "1:1",
  "3:2",
  "4:3",
  "16:9",
  "4:5",
  "5:7",
  "16:10",
  "8.5:11",
] as const;
export type CropAspect = (typeof CROP_ASPECTS)[number];

/** Lightroom's Aspect menu: its order and names. */
export const CROP_ASPECT_MENU: { value: CropAspect; label: string }[] = [
  { value: "Original", label: "Original" },
  { value: "Free", label: "Custom" },
  { value: "1:1", label: "1 x 1" },
  { value: "4:5", label: "4 x 5 / 8 x 10" },
  { value: "8.5:11", label: "8.5 x 11" },
  { value: "5:7", label: "5 x 7" },
  { value: "3:2", label: "2 x 3 / 4 x 6" },
  { value: "4:3", label: "4 x 3" },
  { value: "16:9", label: "16 x 9" },
  { value: "16:10", label: "16 x 10" },
];

/** Orientation of the picked ratio: as the photo is shot, or turned (X). */
export const CROP_ORIENTATIONS = ["Auto", "Flipped"] as const;

// Where each crop value lives in the album history. The Aspect Ratio,
// orientation and Straightening controls sit outside the panel's "Crop"
// section (empty scope); the box is stored under "Crop".
export const CROP_KEYS = {
  aspect: sliderKey("crop", "", "Aspect Ratio"),
  orientation: sliderKey("crop", "", "Aspect Orientation"),
  straighten: sliderKey("crop", "", "Straightening"),
  rotate: sliderKey("crop", "", "Rotate"),
  flipH: sliderKey("crop", "", "Flip Horizontal"),
  flipV: sliderKey("crop", "", "Flip Vertical"),
  box: (f: keyof CropRect) => sliderKey("crop", "Crop", `Crop Box.${f}`),
};

// Photos are 3:2 landscape or 2:3 portrait; see photoAspect in cull-data.
// Crop rects are % of the photo, so converting to a shape needs its aspect.
export { photoAspect };

/**
 * Crop rectangle in % of the photo *as oriented* (after Rotate / Flip): x / y
 * from the top-left, w / h size. `o` carries the orientation, so anything
 * that draws a crop also draws the photo turned / flipped.
 */
export type CropRect = { x: number; y: number; w: number; h: number; o?: Orient };

/* ------------------------------------------------- rotate 90° and flip */

/** Quarter turns clockwise (applied first), then flips in the turned frame. */
export type Orient = { q: number; fh: boolean; fv: boolean };
export const NO_ORIENT: Orient = { q: 0, fh: false, fv: false };
const isTurned = (o?: Orient) => !!o && (o.q % 2 !== 0);
export const hasOrient = (o?: Orient) => !!o && (o.q % 4 !== 0 || o.fh || o.fv);

export function orientOf(history: AlbumHistory | null, image: number): Orient {
  if (!history) return NO_ORIENT;
  const q = (((history.getValue(image, CROP_KEYS.rotate) ?? 0) % 4) + 4) % 4;
  const fh = (history.getValue(image, CROP_KEYS.flipH) ?? 0) === 1;
  const fv = (history.getValue(image, CROP_KEYS.flipV) ?? 0) === 1;
  return q || fh || fv ? { q, fh, fv } : NO_ORIENT;
}

/** Width:height of the photo as oriented. */
export const orientedAspect = (image: number, o?: Orient) => {
  const pa = photoAspect(imageOf(image));
  return isTurned(o) ? 1 / pa : pa;
};

/** Photo point (fractions, as shot) → where it lands in the oriented photo. */
export function toOriented(p: { x: number; y: number }, o?: Orient) {
  if (!o) return p;
  let { x, y } = p;
  for (let i = 0; i < o.q % 4; i++) [x, y] = [1 - y, x];
  if (o.fh) x = 1 - x;
  if (o.fv) y = 1 - y;
  return { x, y };
}

/** Oriented photo point (fractions) → the point in the photo as shot. */
export function fromOriented(p: { x: number; y: number }, o?: Orient) {
  if (!o) return p;
  let { x, y } = p;
  if (o.fh) x = 1 - x;
  if (o.fv) y = 1 - y;
  for (let i = 0; i < o.q % 4; i++) [x, y] = [y, 1 - x];
  return { x, y };
}

/**
 * Style for a box holding the photo as shot (width:height `pa`), placed
 * inside the oriented photo's box so it fills it once turned / flipped.
 */
export function orientInnerStyle(o: Orient | undefined, pa: number): React.CSSProperties | undefined {
  if (!hasOrient(o)) return undefined;
  const w = isTurned(o) ? pa * 100 : 100;
  const h = isTurned(o) ? 100 / pa : 100;
  return {
    position: "absolute",
    width: `${w}%`,
    height: `${h}%`,
    left: `${(100 - w) / 2}%`,
    top: `${(100 - h) / 2}%`,
    transform: `scale(${o!.fh ? -1 : 1}, ${o!.fv ? -1 : 1}) rotate(${(o!.q % 4) * 90}deg)`,
  };
}

/** Moves a crop rect (in the oriented photo) along with a turn / flip. */
function orientRect(r: CropRect, action: OrientAction): CropRect {
  const { x, y, w, h } = r;
  if (action === "cw") return { x: 100 - (y + h), y: x, w: h, h: w };
  if (action === "ccw") return { x: y, y: 100 - (x + w), w: h, h: w };
  if (action === "fh") return { x: 100 - (x + w), y, w, h };
  return { x, y: 100 - (y + h), w, h };
}

export type OrientAction = "cw" | "ccw" | "fh" | "fv";
const ORIENT_LABEL: Record<OrientAction, string> = {
  cw: "Rotate Right",
  ccw: "Rotate Left",
  fh: "Flip Horizontal",
  fv: "Flip Vertical",
};

/**
 * One history step: turns / flips the photo, carrying the crop box with it
 * (and mirroring Straightening on a flip), like Lightroom.
 */
export function recordOrient(history: AlbumHistory, image: number, action: OrientAction) {
  const o = orientOf(history, image);
  // A turn after a flip: the flip now runs along the other axis.
  const next: Orient =
    action === "cw" || action === "ccw"
      ? { q: (o.q + (action === "cw" ? 1 : 3)) % 4, fh: o.fv, fv: o.fh }
      : action === "fh"
        ? { ...o, fh: !o.fh }
        : { ...o, fv: !o.fv };
  const box = orientRect(cropOf(history, image), action);
  const full = box.x <= 0.001 && box.y <= 0.001 && box.w >= 99.999 && box.h >= 99.999;
  const pos = history.getValue(image, CROP_KEYS.straighten);
  const fx = (key: string, v: number | undefined) => ({ image, key, prev: history.getValue(image, key), next: v });
  const effects = [
    fx(CROP_KEYS.rotate, next.q || undefined),
    fx(CROP_KEYS.flipH, next.fh ? 1 : undefined),
    fx(CROP_KEYS.flipV, next.fv ? 1 : undefined),
    ...(["x", "y", "w", "h"] as const).map((f) => fx(CROP_KEYS.box(f), full ? undefined : box[f])),
    ...(action === "fh" || action === "fv"
      ? [fx(CROP_KEYS.straighten, pos === undefined || pos === 50 ? pos : 100 - pos)]
      : []),
  ].filter((e) => e.prev !== e.next);
  history.record({
    kind: "change",
    op: ORIENT_LABEL[action],
    value: ORIENT_LABEL[action],
    view: "loupe",
    tool: "crop",
    images: [image],
    effects,
  });
}

const FULL: CropRect = { x: 0, y: 0, w: 100, h: 100 };

/** A centred rect of the given width:height ratio inside a photo of aspect `pa`. */
function centred(ratio: number, pa: number): CropRect {
  if (ratio >= pa) {
    const h = (pa / ratio) * 100;
    return { x: 0, y: (100 - h) / 2, w: 100, h };
  }
  const w = (ratio / pa) * 100;
  return { x: (100 - w) / 2, y: 0, w, h: 100 };
}

/**
 * The image's crop: the crop box if it was dragged, otherwise a centred crop
 * for a picked Aspect Ratio, otherwise the photo's own shape (shotCrop).
 */
export function cropOf(history: AlbumHistory | null, image: number): CropRect {
  if (!history) return FULL;
  const o = orientOf(history, image);
  const r = cropRectOf(history, image, o);
  return hasOrient(o) ? { ...r, o } : r;
}

function cropRectOf(history: AlbumHistory, image: number, o: Orient): CropRect {
  const box = (f: keyof CropRect) =>
    history.getValue(image, CROP_KEYS.box(f));
  const x = box("x");
  const y = box("y");
  const w = box("w");
  const h = box("h");
  if (x !== undefined && y !== undefined && w !== undefined && h !== undefined)
    return { x, y, w, h };

  const ratio = ratioFor(cropAspectChoice(history, image), cropFlipped(history, image), orientedAspect(image, o));
  if (ratio === null) return FULL;
  return centred(ratio, orientedAspect(image, o));
}

/** The picked Aspect Ratio option for an image. */
export function cropAspectChoice(history: AlbumHistory | null, image: number): CropAspect {
  const idx = history?.getValue(image, CROP_KEYS.aspect);
  return (idx === undefined ? undefined : CROP_ASPECTS[idx]) ?? "Original";
}

/** Whether the ratio is turned from the photo's own orientation. */
export function cropFlipped(history: AlbumHistory | null, image: number) {
  return (history?.getValue(image, CROP_KEYS.orientation) ?? 0) === 1;
}

/**
 * Width:height the crop is locked to, or null when free (Custom). Ratios
 * follow the photo's orientation (4 x 5 is portrait on a portrait photo);
 * Flipped (X) turns them.
 */
export function ratioFor(choice: CropAspect, flipped: boolean, pa: number): number | null {
  if (choice === "Free") return null;
  let r: number;
  if (choice === "Original") r = pa;
  else {
    const [a, b] = choice.split(":").map(Number);
    const long = Math.max(a, b) / Math.min(a, b);
    r = pa >= 1 ? long : 1 / long;
  }
  return flipped ? 1 / r : r;
}

export function cropRatioOf(history: AlbumHistory | null, image: number): number | null {
  return ratioFor(
    cropAspectChoice(history, image),
    cropFlipped(history, image),
    orientedAspect(image, orientOf(history, image)),
  );
}

/**
 * Lightroom's response to picking a ratio: the largest box of that shape that
 * fits in the photo, centred where the current crop is centred.
 */
export function fitRatio(box: CropRect, ratio: number | null, image: number): CropRect {
  if (ratio === null) return box;
  const rp = ratio / orientedAspect(image, box.o); // w% / h%
  const w = rp >= 1 ? 100 : 100 * rp;
  const h = rp >= 1 ? 100 / rp : 100;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  return {
    x: Math.max(0, Math.min(100 - w, cx - w / 2)),
    y: Math.max(0, Math.min(100 - h, cy - h / 2)),
    w,
    h,
    o: box.o,
  };
}

/* ------------------------------------------------------ crop overlay (UI) */

// The crop grid drawn over the box — a view preference (like Lightroom's
// Tool Overlay), not part of the photo's edits. O cycles it.
export const CROP_OVERLAYS = ["Thirds", "Golden Ratio", "Grid", "Diagonal", "None"] as const;
export type CropOverlayKind = (typeof CROP_OVERLAYS)[number];
let overlayKind: CropOverlayKind = "Thirds";
const overlayListeners = new Set<() => void>();
export function setCropOverlay(k: CropOverlayKind) {
  overlayKind = k;
  overlayListeners.forEach((l) => l());
}
export function cycleCropOverlay() {
  setCropOverlay(CROP_OVERLAYS[(CROP_OVERLAYS.indexOf(overlayKind) + 1) % CROP_OVERLAYS.length]);
}
export function useCropOverlay(): CropOverlayKind {
  return useSyncExternalStore(
    (l) => {
      overlayListeners.add(l);
      return () => overlayListeners.delete(l);
    },
    () => overlayKind,
    () => "Thirds" as CropOverlayKind,
  );
}

/**
 * One history step that sets the aspect ratio and/or orientation and reshapes
 * the box to match (Lightroom: picking a ratio redraws the crop at that shape).
 */
export function recordCropAspect(
  history: AlbumHistory,
  image: number,
  next: { aspect?: CropAspect; flipped?: boolean },
  label: string,
) {
  const aspect = next.aspect ?? cropAspectChoice(history, image);
  const flipped = next.flipped ?? cropFlipped(history, image);
  const cur = cropOf(history, image);
  const box = fitRatio(cur, ratioFor(aspect, flipped, orientedAspect(image, cur.o)), image);
  const fx = (key: string, v: number | undefined) => ({ image, key, prev: history.getValue(image, key), next: v });
  const effects = [
    fx(CROP_KEYS.aspect, aspect === "Original" ? undefined : CROP_ASPECTS.indexOf(aspect)),
    fx(CROP_KEYS.orientation, flipped ? 1 : undefined),
    ...(["x", "y", "w", "h"] as const).map((f) =>
      fx(CROP_KEYS.box(f), box.x === 0 && box.y === 0 && box.w === 100 && box.h === 100 ? undefined : box[f]),
    ),
  ].filter((e) => e.prev !== e.next);
  if (!effects.length) return;
  history.record({
    kind: "change",
    op: next.aspect !== undefined ? "Aspect Ratio" : "Crop Orientation",
    value: label,
    view: "loupe",
    tool: "crop",
    images: [image],
    effects,
  });
}

// Each photo starts uncropped, at its own native shape.
export const shotCrop = (_image: number): CropRect => FULL;

/** Width:height of a crop of an image's photo. */
export const cropAspect = (c: CropRect, image: number) => (c.w / c.h) * orientedAspect(image, c.o);

// Filmstrip tiles follow the crop's shape, but only between these ratios: a
// panorama crop would otherwise take a huge stretch of the strip, and a sliver
// crop would be a hairline. Beyond them the tile stops at the limit and the
// photo sits centred inside it with space around (above/below when too wide,
// either side when too thin). 16:9, 2:1, 3:1, 4:1, 4:5, 9:16 all still fill their tile.
export const STRIP_TILE_MAX_ASPECT = 4;
export const STRIP_TILE_MIN_ASPECT = 1 / 2;

/**
 * A strip tile's box width and the photo's size inside it, as multiples of the
 * tile height (so CSS can scale them with the height, no re-render).
 */
export function stripTileRatios(aspect: number) {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 3 / 2;
  const box = Math.min(STRIP_TILE_MAX_ASPECT, Math.max(STRIP_TILE_MIN_ASPECT, a));
  return a > STRIP_TILE_MAX_ASPECT ? { box, photoW: box, photoH: box / a } : { box, photoW: a, photoH: 1 };
}

/** stripTileRatios in pixels, for a tile height. */
export function stripTileFit(height: number, aspect: number) {
  const r = stripTileRatios(aspect);
  return {
    boxWidth: Math.round(height * r.box),
    photoWidth: Math.round(height * r.photoW),
    photoHeight: Math.round(height * r.photoH),
  };
}

/** Straightening angle (degrees) for an image: 0–100 slider, centre = 0°, ±45°. */
export function straightenOf(history: AlbumHistory | null, image: number): number {
  const pos = history?.getValue(image, CROP_KEYS.straighten) ?? 50;
  return ((pos - 50) / 50) * 45;
}

/**
 * Lightroom-style "constrain to image": the photo rotates at its own size, so
 * the crop box shrinks (keeping its shape, about its own centre) to the
 * largest size whose corners all stay inside the rotated photo — no empty
 * corners ever end up in the crop.
 */
export function fitCropToRotation(box: CropRect, deg: number, image: number): CropRect {
  if (!deg) return box;
  const W = orientedAspect(image, box.o);
  const H = 1;
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  // Box in photo units, relative to the photo centre.
  const cx = ((box.x + box.w / 2) / 100) * W - W / 2;
  const cy = ((box.y + box.h / 2) / 100) * H - H / 2;
  const hw = (box.w / 200) * W;
  const hh = (box.h / 200) * H;
  const inside = (k: number) =>
    [-1, 1].every((sx) =>
      [-1, 1].every((sy) => {
        const px = cx + sx * hw * k;
        const py = cy + sy * hh * k;
        // Into the rotated photo's own axes.
        const rx = px * c + py * s;
        const ry = -px * s + py * c;
        return Math.abs(rx) <= W / 2 + 1e-9 && Math.abs(ry) <= H / 2 + 1e-9;
      }),
    );
  if (inside(1)) return box;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (inside(mid)) lo = mid;
    else hi = mid;
  }
  const w = box.w * lo;
  const h = box.h * lo;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, o: box.o };
}

/** The crop actually applied: the crop box constrained to the straightened photo. */
export function effectiveCropOf(history: AlbumHistory | null, image: number): CropRect {
  return fitCropToRotation(cropOf(history, image), straightenOf(history, image), image);
}

/**
 * The part of the photo the applied crop shows (after Rotate / Flip and
 * Straightening), for placing markers on it — e.g. Masking's pins. Points are
 * fractions of the photo as shot. `margin` keeps a point that far (fraction of
 * the crop's size) inside its edges. Null when nothing is cropped away.
 */
export type CropView = {
  key: string;
  inside(p: [number, number], margin?: number): boolean;
  clamp(p: [number, number], margin?: number): [number, number];
};

export function cropViewOf(history: AlbumHistory | null, image: number): CropView | null {
  const crop = effectiveCropOf(history, image);
  const deg = straightenOf(history, image);
  if (!deg && crop.x <= 0 && crop.y <= 0 && crop.w >= 100 && crop.h >= 100) return null;
  const o = crop.o;
  const W = orientedAspect(image, o);
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const x0 = crop.x / 100;
  const y0 = crop.y / 100;
  const cw = crop.w / 100;
  const ch = crop.h / 100;
  // Photo (as shot) → the un-rotated frame the crop is drawn in, and back.
  const toFrame = (p: [number, number]) => {
    const q = toOriented({ x: p[0], y: p[1] }, o);
    const dx = (q.x - 0.5) * W;
    const dy = q.y - 0.5;
    return { x: 0.5 + (dx * c - dy * s) / W, y: 0.5 + (dx * s + dy * c) };
  };
  const fromFrame = (f: { x: number; y: number }): [number, number] => {
    const dx = (f.x - 0.5) * W;
    const dy = f.y - 0.5;
    const q = fromOriented({ x: 0.5 + (dx * c + dy * s) / W, y: 0.5 + (-dx * s + dy * c) }, o);
    return [q.x, q.y];
  };
  const bounds = (m = 0) => ({
    l: x0 + cw * m,
    r: x0 + cw * (1 - m),
    t: y0 + ch * m,
    b: y0 + ch * (1 - m),
  });
  return {
    key: [crop.x, crop.y, crop.w, crop.h, o?.q ?? 0, o?.fh ? 1 : 0, o?.fv ? 1 : 0, deg].map((v) => +(+v).toFixed(4)).join(","),
    inside(p, m = 0) {
      const f = toFrame(p);
      const b = bounds(m);
      return f.x >= b.l && f.x <= b.r && f.y >= b.t && f.y <= b.b;
    },
    clamp(p, m = 0) {
      const f = toFrame(p);
      const b = bounds(m);
      if (f.x >= b.l && f.x <= b.r && f.y >= b.t && f.y <= b.b) return p;
      return fromFrame({ x: Math.max(b.l, Math.min(b.r, f.x)), y: Math.max(b.t, Math.min(b.b, f.y)) });
    },
  };
}
