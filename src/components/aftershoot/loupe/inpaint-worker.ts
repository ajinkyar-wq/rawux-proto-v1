/// <reference lib="webworker" />
// Object Removal's fill, off the main thread: MI-GAN (public/models/
// migan_pipeline_v2.onnx, MIT) fills the removed area from its surroundings.
// The pipeline model takes the RGB image and a mask at any size (uint8, NCHW;
// mask 0 = fill, 255 = keep) and returns the whole image with the hole filled.
// We send it a crop around the removal and get the filled crop back as a PNG.

/* eslint-disable @typescript-eslint/no-explicit-any */

export type InpaintReq = {
  id: number;
  src: string;
  /** The crop, normalized to the photo: [x0, y0, x1, y1]. */
  rect: [number, number, number, number];
  /** The removal's coverage over that crop (alpha, any size): > 0 is filled. */
  mask: { data: Uint8ClampedArray; w: number; h: number };
};

/** Longest side the crop is run at (the model works on any size; this keeps it quick). */
const MAX_SIDE = 1536;

// One runtime per worker; a failed load (network blip) is retried next time.
let ortP: Promise<any> | null = null;
function loadOrt() {
  if (!ortP) {
    ortP = (async () => {
      const res = await fetch("/ort/ort.min.js");
      if (!res.ok) throw new Error(`ONNX runtime failed to load (${res.status})`);
      const o = new Function(`${await res.text()}\nreturn ort;`)();
      o.env.wasm.wasmPaths = "/ort/";
      o.env.wasm.numThreads = (self as any).crossOriginIsolated
        ? Math.max(1, Math.min(8, navigator.hardwareConcurrency || 4))
        : 1;
      return o;
    })();
    ortP.catch(() => (ortP = null));
  }
  return ortP;
}

let session: Promise<any> | null = null;
function migan() {
  if (!session) {
    session = loadOrt().then((o) =>
      o.InferenceSession.create("/models/migan_pipeline_v2.onnx", { executionProviders: ["wasm"] }),
    );
    session.catch(() => (session = null));
  }
  return session;
}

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

async function inpaint({ src, rect, mask }: InpaintReq) {
  const [o, s, img] = await Promise.all([loadOrt(), migan(), bitmapOf(src)]);
  // The crop in photo px, then scaled down to MAX_SIDE if it's bigger.
  const sx = Math.round(rect[0] * img.width);
  const sy = Math.round(rect[1] * img.height);
  const sw = Math.max(1, Math.round(rect[2] * img.width) - sx);
  const sh = Math.max(1, Math.round(rect[3] * img.height) - sy);
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const w = Math.max(8, Math.round(sw * k));
  const h = Math.max(8, Math.round(sh * k));
  const n = w * h;

  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const image = new Uint8Array(3 * n);
  for (let i = 0; i < n; i++) {
    image[i] = px[i * 4];
    image[n + i] = px[i * 4 + 1];
    image[2 * n + i] = px[i * 4 + 2];
  }

  // The mask, scaled to the crop. Any coverage at all (the feathered edge
  // included) is filled, so no trace of the object is left at the rim.
  const mc = new OffscreenCanvas(mask.w, mask.h);
  mc.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(mask.data), mask.w, mask.h), 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(mc, 0, 0, w, h);
  const ma = ctx.getImageData(0, 0, w, h).data;
  const hole = new Uint8Array(n);
  for (let i = 0; i < n; i++) hole[i] = ma[i * 4 + 3] > 8 ? 0 : 255;

  const out = await s.run({
    image: new o.Tensor("uint8", image, [1, 3, h, w]),
    mask: new o.Tensor("uint8", hole, [1, 1, h, w]),
  });
  const d = out.result.data as Uint8Array;
  const res = new ImageData(w, h);
  for (let i = 0; i < n; i++) {
    res.data[i * 4] = d[i];
    res.data[i * 4 + 1] = d[n + i];
    res.data[i * 4 + 2] = d[2 * n + i];
    res.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(res, 0, 0);
  return c.convertToBlob({ type: "image/png" });
}

// One request at a time: an ONNX Runtime session can't run twice at once
// ("Session already started"), e.g. two removals re-filling after a reload.
let queue: Promise<unknown> = Promise.resolve();

self.onmessage = (e: MessageEvent<InpaintReq | { id: number; warm: true }>) => {
  const { id } = e.data;
  const req = e.data;
  queue = queue.then(async () => {
    try {
      const result = "warm" in req ? await migan().then(() => null) : await inpaint(req);
      self.postMessage({ id, ok: true, result });
    } catch (err) {
      self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
};
