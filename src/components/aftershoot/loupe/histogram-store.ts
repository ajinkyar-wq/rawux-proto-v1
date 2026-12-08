import { useSyncExternalStore } from "react";

// Real R / G / B histograms of what the loupe actually shows, read back from
// the WebGL photo (PhotoGL) a few times a second. Keyed by album image.

export const HIST_BINS = 160;
export type Hist = { r: Float32Array; g: Float32Array; b: Float32Array };

const hists = new Map<number, Hist>();
let version = 0;
const listeners = new Set<() => void>();

export function publishHistogram(image: number, h: Hist) {
  hists.set(image, h);
  version++;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The image's measured histogram, or undefined until the photo has rendered. */
export function useHistogram(image: number): Hist | undefined {
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  return hists.get(image);
}

/** Bins RGBA pixels into HIST_BINS per channel (lightly smoothed). */
export function binPixels(data: ArrayLike<number>): Hist {
  const r = new Float32Array(HIST_BINS);
  const g = new Float32Array(HIST_BINS);
  const b = new Float32Array(HIST_BINS);
  const k = (HIST_BINS - 1) / 255;
  for (let i = 0; i < data.length; i += 4) {
    r[Math.round(data[i] * k)]++;
    g[Math.round(data[i + 1] * k)]++;
    b[Math.round(data[i + 2] * k)]++;
  }
  const smooth = (a: Float32Array) => {
    const out = new Float32Array(HIST_BINS);
    for (let i = 0; i < HIST_BINS; i++) {
      let s = 0;
      let n = 0;
      for (let j = -2; j <= 2; j++) {
        const v = a[i + j];
        if (v !== undefined) {
          s += v;
          n++;
        }
      }
      out[i] = s / n;
    }
    return out;
  };
  return { r: smooth(r), g: smooth(g), b: smooth(b) };
}
