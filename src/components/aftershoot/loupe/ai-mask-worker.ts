/// <reference lib="webworker" />
// AI masks, off the main thread. Ported from ai-region-select's segmentation
// pipeline (src/lib/segmentation.ts + sam-segmentation.ts):
//   faces (YOLOv8n-face) → people (YOLOv8s-seg boxes that contain a face)
//   → MobileSAM mask per person, then person parts (face parsing + clothes
//   parsing, SegFormer) inside each person. Subject is its own model
//   (RMBG-1.4 salient object), Background is its inverse. Object selection =
//   MobileSAM on a drawn box.
// Masks come back as greyscale PNG data URLs (white = selected) at 1024px on the
// long side.

/* eslint-disable @typescript-eslint/no-explicit-any */

type AnalyzeReq = { type: "analyze"; id: number; src: string };
type ObjectReq = {
  type: "object";
  id: number;
  src: string;
  box: [number, number, number, number];
  /** Brush select: points painted over the object (normalized). */
  points?: [number, number][];
};
type SubjectReq = { type: "subject"; id: number; src: string };
type LandscapeReq = { type: "landscape"; id: number; src: string };
/** Load the object model and encode the photo ahead of the first box. */
type WarmReq = { type: "warm"; id: number; src: string };
type Req = AnalyzeReq | ObjectReq | SubjectReq | LandscapeReq | WarmReq;
export type SubjectResult = Pick<AnalyzeResult, "subject" | "background" | "subjectSource" | "landscape">;

export type AiMaskOut = { url: string; box: [number, number, number, number]; center: [number, number] };
import { LANDSCAPE_PARTS, PERSON_PARTS, type LandKey, type PartKey } from "./person-parts";

export type AnalyzeResult = {
  width: number;
  height: number;
  subjectSource: "rmbg" | "people" | "u2net";
  subject: AiMaskOut;
  background: AiMaskOut;
  people: AiMaskOut[];
  /** Per person (same order as `people`): only the parts that were found. */
  parts?: Partial<Record<PartKey, AiMaskOut>>[];
  /** Sky + landscape categories that are in the photo (SegFormer ADE20K). */
  landscape?: Partial<Record<LandKey, AiMaskOut>>;
};

// One runtime per worker, even when several models ask for it at once: on a
// slow network the first fetch is still in flight when the next request comes.
let ortP: Promise<any> | null = null;
function loadOrt() {
  if (!ortP) {
    ortP = (async () => {
      const res = await fetch("/ort/ort.min.js");
      if (!res.ok) throw new Error(`ONNX runtime failed to load (${res.status})`);
      const o = new Function(`${await res.text()}\nreturn ort;`)();
      o.env.wasm.wasmPaths = "/ort/";
      // Every core when the page is cross-origin isolated (see vite.config), else one.
      o.env.wasm.numThreads = (self as any).crossOriginIsolated
        ? Math.max(1, Math.min(8, navigator.hardwareConcurrency || 4))
        : 1;
      return o;
    })();
    ortP.catch(() => (ortP = null));
  }
  return ortP;
}

const sessions: Record<string, Promise<any>> = {};
/** A session can't run twice at once ("Session already started"): e.g. the
 *  photo still encoding for Select Object when the first box comes in, or two
 *  photos analysed together. Later runs wait for the one in progress. */
function oneRunAtATime(s: any) {
  let last: Promise<unknown> = Promise.resolve();
  const run = s.run.bind(s);
  s.run = (...args: unknown[]) => {
    const next = last.then(() => run(...args));
    last = next.catch(() => undefined);
    return next;
  };
  return s;
}
// CPU (WASM) only. WebGPU was tried for the fp32 models, but ONNX Runtime sets
// its backend up once for the whole worker: when that WebGPU setup stalls (as
// it did on the hosted site, where the CPU models load at the same time),
// every session waits on it forever, and Select Object stays on "Selecting…".
function session(name: string) {
  if (!sessions[name]) {
    sessions[name] = loadOrt()
      .then((o) => o.InferenceSession.create(`/models/${name}.onnx`, { executionProviders: ["wasm"] }))
      .then(oneRunAtATime);
    // A failed load (network blip) is retried next time, not cached as failed.
    sessions[name].catch(() => delete sessions[name]);
  }
  return sessions[name];
}

/* ------------------------------------------------------------- constants */

const YOLO_SIZE = 640;
const TOPK = 100;
const IOU_THRESHOLD = 0.8;
const SCORE_THRESHOLD = 0.01;
const NUM_CLASS = 80;
const PERSON_MIN_SCORE = 0.25;
const FACE_CONF_THRESHOLD = 0.65;
const FACE_NMS_IOU_THRESHOLD = 0.15;
const U2NET_SIZE = 320;
const U2NET_MEAN = [0.485, 0.456, 0.406];
const U2NET_STD = [0.229, 0.224, 0.225];
const SAM_SIZE = 1024;
const SAM_MEAN = [123.675, 116.28, 103.53];
const SAM_STD = [58.395, 57.12, 57.375];

type BBox = { x1: number; y1: number; x2: number; y2: number };

/* --------------------------------------------------------------- images */

const bitmaps = new Map<string, Promise<ImageBitmap>>();
function bitmapOf(src: string) {
  if (!bitmaps.has(src)) {
    if (bitmaps.size > 4) bitmaps.clear();
    bitmaps.set(
      src,
      fetch(src)
        .then((r) => r.blob())
        .then((b) => createImageBitmap(b)),
    );
  }
  return bitmaps.get(src)!;
}

/** Draws `img` at dw×dh into a cw×ch canvas (rest black), returns its pixels. */
function pixels(img: CanvasImageSource, cw: number, ch: number, dw: number, dh: number) {
  const c = new OffscreenCanvas(cw, ch);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(img, 0, 0, dw, dh);
  return ctx.getImageData(0, 0, cw, ch).data;
}

function chw(data: Uint8ClampedArray, n: number, f: (v: number, c: number) => number) {
  const t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    t[i] = f(data[i * 4], 0);
    t[n + i] = f(data[i * 4 + 1], 1);
    t[2 * n + i] = f(data[i * 4 + 2], 2);
  }
  return t;
}

/* ---------------------------------------------------------------- utils */

function iou(a: BBox, b: BBox) {
  const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const inter = ix * iy;
  return inter / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter + 1e-6);
}
function nmsBoxes(dets: { bbox: BBox; conf: number }[], thr: number) {
  dets.sort((a, b) => b.conf - a.conf);
  const kept: BBox[] = [];
  const gone = new Set<number>();
  for (let i = 0; i < dets.length; i++) {
    if (gone.has(i)) continue;
    kept.push(dets[i].bbox);
    for (let j = i + 1; j < dets.length; j++) if (!gone.has(j) && iou(dets[i].bbox, dets[j].bbox) > thr) gone.add(j);
  }
  return kept;
}
const overlaps = (a: BBox, b: BBox) =>
  Math.min(a.x2, b.x2) > Math.max(a.x1, b.x1) && Math.min(a.y2, b.y2) > Math.max(a.y1, b.y1);

/* ------------------------------------------------------------ face/YOLO */

async function yoloInput(src: string) {
  const o = await loadOrt();
  const img = await bitmapOf(src);
  const s = YOLO_SIZE / Math.max(img.width, img.height);
  const data = pixels(img, YOLO_SIZE, YOLO_SIZE, Math.round(img.width * s), Math.round(img.height * s));
  const t = chw(data, YOLO_SIZE * YOLO_SIZE, (v) => v / 255);
  return { tensor: new o.Tensor("float32", t, [1, 3, YOLO_SIZE, YOLO_SIZE]), scale: s, img };
}

async function detectFaces(tensor: any): Promise<BBox[]> {
  const face = await session("yolov8n-face-lindevs");
  const out = await face.run({ [face.inputNames[0]]: tensor });
  const r = out[face.outputNames[0]];
  const data = r.data as Float32Array;
  const dims = r.dims as number[];
  let anchors: number, feats: number, tr: boolean;
  if (dims.length === 3) {
    if (dims[1] < dims[2]) [tr, feats, anchors] = [true, dims[1], dims[2]];
    else [tr, anchors, feats] = [false, dims[1], dims[2]];
  } else [tr, anchors, feats] = [false, dims[0], dims[1] ?? 20];
  const get = (i: number, f: number) => (tr ? data[f * anchors + i] : data[i * feats + f]);
  const dets: { bbox: BBox; conf: number }[] = [];
  for (let i = 0; i < anchors; i++) {
    const conf = get(i, 4);
    if (conf < FACE_CONF_THRESHOLD) continue;
    const cx = get(i, 0), cy = get(i, 1), w = get(i, 2), h = get(i, 3);
    dets.push({ bbox: { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 }, conf });
  }
  return nmsBoxes(dets, FACE_NMS_IOU_THRESHOLD);
}

/** Person boxes (640 space) that contain a detected face, best first. */
async function detectPeople(tensor: any, faces: BBox[]): Promise<BBox[]> {
  const o = await loadOrt();
  const [yolo, nms] = await Promise.all([session("yolov8s-seg"), session("nms-yolov8")]);
  const out = await yolo.run({ images: tensor });
  const config = new o.Tensor("float32", new Float32Array([NUM_CLASS, TOPK, IOU_THRESHOLD, SCORE_THRESHOLD]));
  const { selected } = await nms.run({ detection: out.output0, config });
  const people: { box: BBox; score: number }[] = [];
  const stride = selected.dims[2];
  for (let i = 0; i < selected.dims[1]; i++) {
    const d = (selected.data as Float32Array).slice(i * stride, (i + 1) * stride);
    let best = 0;
    let cls = 0;
    for (let c = 0; c < NUM_CLASS; c++) if (d[4 + c] > best) [best, cls] = [d[4 + c], c];
    if (cls !== 0 || best < PERSON_MIN_SCORE) continue;
    const x1 = Math.max(0, d[0] - d[2] / 2);
    const y1 = Math.max(0, d[1] - d[3] / 2);
    const box = { x1, y1, x2: Math.min(YOLO_SIZE, x1 + d[2]), y2: Math.min(YOLO_SIZE, y1 + d[3]) };
    if (!faces.some((f) => overlaps(box, f))) continue;
    if (people.some((p) => iou(p.box, box) > 0.6)) continue;
    people.push({ box, score: best });
  }
  // Left → right, so "Person 1" is the leftmost.
  return people.map((p) => p.box).sort((a, b) => a.x1 - b.x1);
}

/* ------------------------------------------------------------------ SAM */

type SamEmbedding = { src: string; emb: any; w: number; h: number; scale: number };
/** The current photo's encoding, shared: the warm-up on opening Masking and the
 *  first box wait on the same run rather than encoding the photo twice. */
let samCache: { src: string; p: Promise<SamEmbedding> } | null = null;

function samEncode(src: string): Promise<SamEmbedding> {
  if (samCache?.src === src) return samCache.p;
  const p = encodeForSam(src);
  samCache = { src, p };
  p.catch(() => {
    if (samCache?.p === p) samCache = null;
  });
  return p;
}

async function encodeForSam(src: string): Promise<SamEmbedding> {
  const o = await loadOrt();
  const enc = await session("mobile_sam_encoder");
  const img = await bitmapOf(src);
  const scale = SAM_SIZE / Math.max(img.width, img.height);
  const data = pixels(img, SAM_SIZE, SAM_SIZE, Math.round(img.width * scale), Math.round(img.height * scale));
  const t = chw(data, SAM_SIZE * SAM_SIZE, (v, c) => (v - SAM_MEAN[c]) / SAM_STD[c]);
  const out = await enc.run({ images: new o.Tensor("float32", t, [1, 3, SAM_SIZE, SAM_SIZE]) });
  return { src, emb: out[enc.outputNames[0]], w: img.width, h: img.height, scale };
}

/** Mask size: the photo at 1024 on the long side. */
const maskSize = (w: number, h: number) => {
  const s = Math.min(1, SAM_SIZE / Math.max(w, h));
  return { mw: Math.max(1, Math.round(w * s)), mh: Math.max(1, Math.round(h * s)) };
};

/** Box (original-image px) → binary mask at maskSize. */
async function samBox(src: string, box: BBox, point = true, extra: [number, number][] = []): Promise<Uint8Array> {
  const o = await loadOrt();
  const dec = await session("mobile_sam_decoder");
  const { emb, w, h, scale } = await samEncode(src);
  const { mw, mh } = maskSize(w, h);
  const coords: number[] = [];
  const labels: number[] = [];
  // Positive points: what was painted (brush select), else the box centre.
  for (const [x, y] of extra) {
    coords.push(x * scale, y * scale);
    labels.push(1);
  }
  if (point && !extra.length) {
    coords.push(((box.x1 + box.x2) / 2) * scale, ((box.y1 + box.y2) / 2) * scale);
    labels.push(1);
  }
  coords.push(box.x1 * scale, box.y1 * scale, box.x2 * scale, box.y2 * scale);
  labels.push(2, 3);
  const n = labels.length;
  const out = await dec.run({
    image_embeddings: emb,
    point_coords: new o.Tensor("float32", Float32Array.from(coords), [1, n, 2]),
    point_labels: new o.Tensor("float32", Float32Array.from(labels), [1, n]),
    mask_input: new o.Tensor("float32", new Float32Array(256 * 256), [1, 1, 256, 256]),
    has_mask_input: new o.Tensor("float32", Float32Array.from([0]), [1]),
    orig_im_size: new o.Tensor("float32", Float32Array.from([mh, mw]), [2]),
  });
  const t = out.masks ?? out[dec.outputNames[0]];
  const dims = t.dims as number[];
  const oh = dims[dims.length - 2];
  const ow = dims[dims.length - 1];
  const area = ow * oh;
  const k = dims.length === 4 ? dims[1] : 1;
  const logits = t.data as Float32Array;
  const iouP = out.iou_predictions?.data as Float32Array | undefined;
  const order = Array.from({ length: k }, (_, i) => i);
  if (iouP) order.sort((a, b) => (iouP[b] ?? 0) - (iouP[a] ?? 0));
  const minFg = Math.max(16, Math.floor(area * 0.0005));
  let off = order[0] * area;
  let thr = 0;
  outer: for (const th of [0, -1, -2, -4])
    for (const ch of order) {
      let fg = 0;
      for (let i = 0; i < area; i++) if (logits[ch * area + i] > th) fg++;
      if (fg >= minFg) {
        off = ch * area;
        thr = th;
        break outer;
      }
    }
  const mask = new Uint8Array(mw * mh);
  for (let y = 0; y < mh; y++) {
    const sy = Math.min(oh - 1, Math.floor((y / mh) * oh));
    for (let x = 0; x < mw; x++) {
      const sx = Math.min(ow - 1, Math.floor((x / mw) * ow));
      mask[y * mw + x] = logits[off + sy * ow + sx] > thr ? 255 : 0;
    }
  }
  return mask;
}

/* ---------------------------------------------------------------- U2Net */

async function u2net(src: string, mw: number, mh: number): Promise<Uint8Array> {
  const o = await loadOrt();
  const s = await session("u2net.quant");
  const img = await bitmapOf(src);
  const n = U2NET_SIZE * U2NET_SIZE;
  const data = pixels(img, U2NET_SIZE, U2NET_SIZE, U2NET_SIZE, U2NET_SIZE);
  const t = chw(data, n, (v, c) => (v / 255 - U2NET_MEAN[c]) / U2NET_STD[c]);
  const res = await s.run({ [s.inputNames[0]]: new o.Tensor("float32", t, [1, 3, U2NET_SIZE, U2NET_SIZE]) });
  const raw = res[s.outputNames[0]].data as Float32Array;
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < n; i++) {
    if (raw[i] < mn) mn = raw[i];
    if (raw[i] > mx) mx = raw[i];
  }
  const range = mx - mn || 1;
  // Upscale the soft map smoothly, then keep U2Net's >0.5 cut.
  const small = new OffscreenCanvas(U2NET_SIZE, U2NET_SIZE);
  const sctx = small.getContext("2d")!;
  const id = sctx.createImageData(U2NET_SIZE, U2NET_SIZE);
  for (let i = 0; i < n; i++) {
    const v = Math.round(((raw[i] - mn) / range) * 255);
    id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v;
    id.data[i * 4 + 3] = 255;
  }
  sctx.putImageData(id, 0, 0);
  const up = pixels(small, mw, mh, mw, mh);
  const out = new Uint8Array(mw * mh);
  for (let i = 0; i < out.length; i++) out[i] = up[i * 4] > 127 ? up[i * 4] : 0;
  return out;
}

/* ------------------------------------------------------------ RMBG-1.4 */

const RMBG_SIZE = 1024;

/** Salient-object subject (soft), at mw×mh — BRIA RMBG-1.4. */
async function rmbg(src: string, mw: number, mh: number): Promise<Uint8Array> {
  const o = await loadOrt();
  const s = await session("rmbg-1.4.quant");
  const img = await bitmapOf(src);
  const N = RMBG_SIZE;
  const data = pixels(img, N, N, N, N);
  const t = chw(data, N * N, (v) => v / 255 - 0.5);
  const res = await s.run({ [s.inputNames[0]]: new o.Tensor("float32", t, [1, 3, N, N]) });
  const out = res[s.outputNames[0]];
  const raw = out.data as Float32Array;
  const dims = out.dims as number[];
  const oh = dims[dims.length - 2];
  const ow = dims[dims.length - 1];
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < ow * oh; i++) {
    if (raw[i] < mn) mn = raw[i];
    if (raw[i] > mx) mx = raw[i];
  }
  const range = mx - mn || 1;
  const small = new OffscreenCanvas(ow, oh);
  const sctx = small.getContext("2d")!;
  const id = sctx.createImageData(ow, oh);
  for (let i = 0; i < ow * oh; i++) {
    id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = Math.round(((raw[i] - mn) / range) * 255);
    id.data[i * 4 + 3] = 255;
  }
  sctx.putImageData(id, 0, 0);
  const up = pixels(small, mw, mh, mw, mh);
  const m = new Uint8Array(mw * mh);
  for (let i = 0; i < m.length; i++) m[i] = up[i * 4] < 16 ? 0 : up[i * 4];
  return m;
}

/* ------------------------------------------------------------- landscape */

// ADE20K class → Lightroom landscape category.
const ADE_GROUPS: Record<LandKey, number[]> = {
  sky: [2],
  water: [21, 26, 60, 104, 109, 113, 128],
  mountains: [16, 34, 68],
  vegetation: [4, 9, 17, 29, 66, 72],
  naturalGround: [13, 46, 91, 94],
  architecture: [0, 1, 8, 14, 25, 32, 38, 42, 48, 51, 61, 79, 84, 86, 106, 140],
  artificialGround: [3, 6, 11, 52, 53, 54, 59, 121],
};

/** Sky + landscape categories, soft-edged, at mw×mh. Only categories that are really there. */
async function landscapeOf(src: string, mw: number, mh: number) {
  const o = await loadOrt();
  const s = await session("segformer-ade-b4.quant");
  const img = await bitmapOf(src);
  const data = pixels(img, PARSE_SIZE, PARSE_SIZE, PARSE_SIZE, PARSE_SIZE);
  const t = chw(data, PARSE_SIZE * PARSE_SIZE, (v, c) => (v / 255 - U2NET_MEAN[c]) / U2NET_STD[c]);
  const res = await s.run({ [s.inputNames[0]]: new o.Tensor("float32", t, [1, 3, PARSE_SIZE, PARSE_SIZE]) });
  const out = res[s.outputNames[0]];
  const [, C, H, W] = out.dims as number[];
  const L = out.data as Float32Array;
  const plane = H * W;
  const keys = LANDSCAPE_PARTS.map(([k]) => k);
  const groupOf = new Int8Array(C).fill(-1);
  keys.forEach((k, g) => ADE_GROUPS[k].forEach((c) => c < C && (groupOf[c] = g)));
  // Per low-res pixel: softmax over classes, summed into each category.
  const prob = keys.map(() => new Float32Array(plane));
  for (let i = 0; i < plane; i++) {
    let mx = -Infinity;
    for (let c = 0; c < C; c++) mx = Math.max(mx, L[c * plane + i]);
    let sum = 0;
    for (let c = 0; c < C; c++) sum += Math.exp(L[c * plane + i] - mx);
    for (let c = 0; c < C; c++) {
      const g = groupOf[c];
      if (g >= 0) prob[g][i] += Math.exp(L[c * plane + i] - mx) / sum;
    }
  }
  // Upsample each category's probability smoothly; soft edge around 50 %.
  const result: Partial<Record<LandKey, AiMaskOut>> = {};
  const minPx = mw * mh * 0.003;
  for (let g = 0; g < keys.length; g++) {
    const c = new OffscreenCanvas(W, H);
    const ctx = c.getContext("2d")!;
    const id = ctx.createImageData(W, H);
    for (let i = 0; i < plane; i++) {
      id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = Math.round(prob[g][i] * 255);
      id.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
    const up = pixels(c, mw, mh, mw, mh);
    const m = new Uint8Array(mw * mh);
    let n = 0;
    for (let i = 0; i < m.length; i++) {
      const v = (up[i * 4] / 255 - 0.35) / 0.3;
      const a = v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v);
      m[i] = Math.round(a * 255);
      if (m[i] > 127) n++;
    }
    if (n >= minPx) result[keys[g]] = await finish(toPng(m, mw, mh));
  }
  return result;
}

/* ---------------------------------------------------------- person parts */

const PARSE_SIZE = 512;
type Crop = { x: number; y: number; w: number; h: number }; // mask px

/** Runs a SegFormer parser on a crop; returns a class per crop pixel (bilinear logits). */
async function parseCrop(model: string, img: ImageBitmap, crop: Crop, k: number) {
  const o = await loadOrt();
  const s = await session(model);
  const c = new OffscreenCanvas(PARSE_SIZE, PARSE_SIZE);
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, crop.x * k, crop.y * k, crop.w * k, crop.h * k, 0, 0, PARSE_SIZE, PARSE_SIZE);
  const data = ctx.getImageData(0, 0, PARSE_SIZE, PARSE_SIZE).data;
  const t = chw(data, PARSE_SIZE * PARSE_SIZE, (v, ch) => (v / 255 - U2NET_MEAN[ch]) / U2NET_STD[ch]);
  const res = await s.run({ [s.inputNames[0]]: new o.Tensor("float32", t, [1, 3, PARSE_SIZE, PARSE_SIZE]) });
  const out = res[s.outputNames[0]];
  const [, C, H, W] = out.dims as number[];
  const L = out.data as Float32Array;
  const plane = H * W;
  const labels = new Uint8Array(crop.w * crop.h);
  for (let py = 0; py < crop.h; py++) {
    const v = Math.max(0, Math.min(H - 1, ((py + 0.5) / crop.h) * H - 0.5));
    const y0 = Math.floor(v), y1 = Math.min(H - 1, y0 + 1), fy = v - y0;
    for (let px = 0; px < crop.w; px++) {
      const u = Math.max(0, Math.min(W - 1, ((px + 0.5) / crop.w) * W - 0.5));
      const x0 = Math.floor(u), x1 = Math.min(W - 1, x0 + 1), fx = u - x0;
      const a = y0 * W + x0, b = y0 * W + x1, cc = y1 * W + x0, d = y1 * W + x1;
      const wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wd = fx * fy;
      let best = 0, bv = -Infinity;
      for (let ci = 0; ci < C; ci++) {
        const o2 = ci * plane;
        const val = L[o2 + a] * wa + L[o2 + b] * wb + L[o2 + cc] * wc + L[o2 + d] * wd;
        if (val > bv) [bv, best] = [val, ci];
      }
      labels[py * crop.w + px] = best;
    }
  }
  return labels;
}

function cropOf(b: BBox, pad: number, mw: number, mh: number): Crop {
  const w = b.x2 - b.x1, h = b.y2 - b.y1;
  const x = Math.max(0, Math.floor(b.x1 - w * pad));
  const y = Math.max(0, Math.floor(b.y1 - h * pad));
  const x2 = Math.min(mw, Math.ceil(b.x2 + w * pad));
  const y2 = Math.min(mh, Math.ceil(b.y2 + h * pad));
  return { x, y, w: Math.max(1, x2 - x), h: Math.max(1, y2 - y) };
}

// Part ids: index into PERSON_PARTS + 1 (0 = none).
const P = Object.fromEntries(PERSON_PARTS.map(([k], i) => [k, i + 1])) as Record<PartKey, number>;
// segformer_b2_clothes classes
const BODY: Record<number, number> = {
  1: P.clothes, 2: P.hair, 4: P.clothes, 5: P.clothes, 6: P.clothes, 7: P.clothes, 8: P.clothes,
  9: P.clothes, 10: P.clothes, 11: P.faceSkin, 12: P.bodySkin, 13: P.bodySkin, 14: P.bodySkin,
  15: P.bodySkin, 17: P.clothes,
};
// face-parsing (CelebAMask-HQ) classes; 4/5 eyes and 10 mouth are split by brightness below.
const FACE: Record<number, number> = {
  1: P.faceSkin, 2: P.faceSkin, 8: P.faceSkin, 9: P.faceSkin, 6: P.eyebrows, 7: P.eyebrows,
  11: P.lips, 12: P.lips, 13: P.hair, 14: P.clothes, 17: P.bodySkin, 18: P.clothes,
};
const EYE = 250, MOUTH = 251;

/** Splits a person (mask px) into Lightroom's parts. */
async function personParts(
  src: string, person: Uint8Array, box: BBox, face: BBox | null, mw: number, mh: number, luma: Uint8Array,
) {
  const img = await bitmapOf(src);
  const k = img.width / mw;
  const label = new Uint8Array(mw * mh);

  const bc = cropOf(box, 0.04, mw, mh);
  const body = await parseCrop("segformer-clothes.quant", img, bc, k);
  for (let y = 0; y < bc.h; y++)
    for (let x = 0; x < bc.w; x++) {
      const i = (bc.y + y) * mw + bc.x + x;
      if (person[i] > 127) label[i] = BODY[body[y * bc.w + x]] ?? 0;
    }

  if (face) {
    // Square around the face, generous enough for hair and neck.
    const cx = (face.x1 + face.x2) / 2, cy = (face.y1 + face.y2) / 2;
    const r = Math.max(face.x2 - face.x1, face.y2 - face.y1) * 0.5;
    const fc = cropOf({ x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r }, 0.45, mw, mh);
    const fl = await parseCrop("face-parsing.quant", img, fc, k);
    const eyes: number[] = [], mouth: number[] = [];
    for (let y = 0; y < fc.h; y++)
      for (let x = 0; x < fc.w; x++) {
        const i = (fc.y + y) * mw + fc.x + x;
        if (person[i] <= 127) continue;
        const c = fl[y * fc.w + x];
        if (c === 0 || c === 3 || c === 15 || c === 16) continue;
        if (c === 4 || c === 5) {
          label[i] = EYE;
          eyes.push(i);
        } else if (c === 10) {
          label[i] = MOUTH;
          mouth.push(i);
        } else if (FACE[c]) label[i] = FACE[c];
      }
    // Eyes: bright = sclera, dark = iris and pupil. Mouth: bright = teeth.
    const mean = (ix: number[]) => ix.reduce((a, i) => a + luma[i], 0) / (ix.length || 1);
    const eT = mean(eyes);
    for (const i of eyes) label[i] = luma[i] > eT ? P.sclera : P.iris;
    const mT = Math.max(mean(mouth), 90);
    for (const i of mouth) label[i] = luma[i] > mT ? P.teeth : 0;
  }

  const masks: Uint8Array[] = PERSON_PARTS.map(() => new Uint8Array(mw * mh));
  const count = new Array(PERSON_PARTS.length).fill(0);
  for (let i = 0; i < label.length; i++) {
    const l = label[i];
    if (l >= 1 && l <= PERSON_PARTS.length) {
      masks[l - 1][i] = 255;
      count[l - 1]++;
    }
  }
  return { masks, count };
}

/* --------------------------------------------------------------- encode */

function toPng(mask: Uint8Array, w: number, h: number): AiMaskOut {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext("2d")!;
  const id = ctx.createImageData(w, h);
  let x1 = w, y1 = h, x2 = 0, y2 = 0, sx = 0, sy = 0, n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = mask[i];
      // White, with the mask in alpha: works as a CSS mask-image (alpha) and
      // inside an SVG <mask> (luminance × alpha).
      id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = 255;
      id.data[i * 4 + 3] = v;
      if (v > 127) {
        if (x < x1) x1 = x;
        if (y < y1) y1 = y;
        if (x > x2) x2 = x;
        if (y > y2) y2 = y;
        sx += x;
        sy += y;
        n++;
      }
    }
  ctx.putImageData(id, 0, 0);
  return {
    url: "", // filled in by finish()
    box: n ? [x1 / w, y1 / h, (x2 + 1) / w, (y2 + 1) / h] : [0, 0, 1, 1],
    center: n ? [sx / n / w, sy / n / h] : [0.5, 0.5],
    // stash the canvas for async encoding
    ...({ canvas: c } as object),
  } as AiMaskOut;
}
async function finish(m: AiMaskOut): Promise<AiMaskOut> {
  const c = (m as any).canvas as OffscreenCanvas;
  const blob = await c.convertToBlob({ type: "image/png" });
  const url = new FileReaderSync().readAsDataURL(blob);
  return { url, box: m.box, center: m.center };
}

/* ------------------------------------------------------------- handlers */

async function analyze(src: string): Promise<AnalyzeResult> {
  const { tensor, scale: ys, img } = await yoloInput(src);
  const { mw, mh } = maskSize(img.width, img.height);
  const k = mw / img.width; // original px → mask px
  const faces = (await detectFaces(tensor)).map((f) => ({ x1: f.x1 / ys, y1: f.y1 / ys, x2: f.x2 / ys, y2: f.y2 / ys }));
  const boxes = faces.length
    ? (await detectPeople(tensor, faces.map((f) => ({ x1: f.x1 * ys, y1: f.y1 * ys, x2: f.x2 * ys, y2: f.y2 * ys }))))
    : [];
  const rgb = pixels(img, mw, mh, mw, mh);
  const luma = new Uint8Array(mw * mh);
  for (let i = 0; i < luma.length; i++)
    luma[i] = Math.round(0.299 * rgb[i * 4] + 0.587 * rgb[i * 4 + 1] + 0.114 * rgb[i * 4 + 2]);

  const people: Uint8Array[] = [];
  const parts: Partial<Record<PartKey, AiMaskOut>>[] = [];
  const minPx = Math.max(12, Math.round(mw * mh * 0.00002));
  for (const b of boxes) {
    const box = { x1: b.x1 / ys, y1: b.y1 / ys, x2: b.x2 / ys, y2: b.y2 / ys };
    const pm = await samBox(src, box);
    people.push(pm);
    // The face inside this person's box that overlaps it most.
    let face: BBox | null = null;
    let bestA = 0;
    for (const f of faces) {
      const a =
        Math.max(0, Math.min(f.x2, box.x2) - Math.max(f.x1, box.x1)) *
        Math.max(0, Math.min(f.y2, box.y2) - Math.max(f.y1, box.y1));
      if (a > bestA) [bestA, face] = [a, f];
    }
    const sc = (q: BBox): BBox => ({ x1: q.x1 * k, y1: q.y1 * k, x2: q.x2 * k, y2: q.y2 * k });
    const { masks, count } = await personParts(src, pm, sc(box), face && sc(face), mw, mh, luma);
    const entry: Partial<Record<PartKey, AiMaskOut>> = {};
    for (let j = 0; j < PERSON_PARTS.length; j++)
      if (count[j] >= minPx) entry[PERSON_PARTS[j][0]] = await finish(toPng(masks[j], mw, mh));
    parts.push(entry);
  }

  // Subject + Background come from their own model, run in a separate
  // worker (see subjectOf) and merged in by the caller.
  const empty = await finish(toPng(new Uint8Array(mw * mh), mw, mh));
  return {
    width: mw,
    height: mh,
    subjectSource: "people",
    subject: empty,
    background: empty,
    people: await Promise.all(people.map((p) => finish(toPng(p, mw, mh)))),
    parts,
  };
}

/** Subject (RMBG-1.4 salient object; U2Net if it can't run) and its inverse. */
async function subjectOf(src: string): Promise<SubjectResult> {
  const img = await bitmapOf(src);
  const { mw, mh } = maskSize(img.width, img.height);
  let subject: Uint8Array;
  let subjectSource: AnalyzeResult["subjectSource"] = "rmbg";
  try {
    subject = await rmbg(src, mw, mh);
  } catch (e) {
    console.warn("[masking] RMBG failed, using U2Net", e);
    subject = await u2net(src, mw, mh);
    subjectSource = "u2net";
  }
  const background = new Uint8Array(mw * mh);
  for (let i = 0; i < background.length; i++) background[i] = 255 - subject[i];
  return {
    subjectSource,
    subject: await finish(toPng(subject, mw, mh)),
    background: await finish(toPng(background, mw, mh)),
  };
}

/** Sky + landscape categories (empty if the model can't run). */
async function landscapeFor(src: string): Promise<Pick<AnalyzeResult, "landscape">> {
  const img = await bitmapOf(src);
  const { mw, mh } = maskSize(img.width, img.height);
  try {
    return { landscape: await landscapeOf(src, mw, mh) };
  } catch (e) {
    console.warn("[masking] landscape model failed", e);
    return { landscape: {} };
  }
}

async function selectObject(
  src: string,
  nb: [number, number, number, number],
  points: [number, number][] = [],
): Promise<AiMaskOut> {
  const img = await bitmapOf(src);
  const { mw, mh } = maskSize(img.width, img.height);
  const box = { x1: nb[0] * img.width, y1: nb[1] * img.height, x2: nb[2] * img.width, y2: nb[3] * img.height };
  const pts = points.map(([x, y]) => [x * img.width, y * img.height] as [number, number]);
  return finish(toPng(await samBox(src, box, true, pts), mw, mh));
}

self.onmessage = async (e: MessageEvent<Req>) => {
  const req = e.data;
  try {
    const result =
      req.type === "analyze"
        ? await analyze(req.src)
        : req.type === "subject"
          ? await subjectOf(req.src)
          : req.type === "landscape"
            ? await landscapeFor(req.src)
            : req.type === "warm"
              ? (await Promise.all([session("mobile_sam_decoder"), samEncode(req.src)]), null)
              : await selectObject(req.src, req.box, req.points);
    (self as any).postMessage({ id: req.id, ok: true, result });
  } catch (err) {
    (self as any).postMessage({ id: req.id, ok: false, error: String((err as Error)?.message ?? err) });
  }
};
