import { sliderKey, type AlbumHistory } from "../history/album-history";
import { MASK_SLIDERS, maskScope, type Mask } from "./mask-store";
import { monotone } from "./ToneCurve";

// Every Edit-panel control turned into numbers for the WebGL renderer
// (photo-gl.ts). Slider tracks are 0–100; each becomes −1…+1 around its
// neutral position (nothing stored = neutral), so the shader never needs to
// know about readouts.

type Get = (key: string) => number | undefined;

/** Track position → −1…+1 around `init` (each side scaled to its own length). */
function norm(v: number | undefined, init = 50) {
  if (v === undefined) return 0;
  const d = v - init;
  if (Math.abs(d) < 0.25) return 0;
  return d / (d > 0 ? 100 - init : init);
}

const MIXER = ["Red", "Orange", "Yellow", "Green", "Aqua", "Blue", "Purple", "Magenta"] as const;
const RANGES = ["Global", "Shadows", "Midtones", "Highlights"] as const;
const COLOR_PROFILES = ["Adobe Portrait", "Adobe Standard", "Adobe Vivid", "Camera Standard"];
// WB Profile presets as Temperature / Tint track positions (Temperature is K / 100).
const WB_PRESETS: Record<number, [number, number] | undefined> = {
  1: [52, 55], // Auto
  2: [55, 55], // Daylight
  3: [65, 57], // Cloudy
  4: [75, 58], // Shade
  5: [28.5, 50], // Tungsten
};

export type EditParams = {
  /** 3×3 colour matrix (column-major): white balance + calibration + profile, in linear light. */
  mat: Float32Array;
  exposure: number;
  /** contrast, highlights, shadows, whites, blacks */
  tone: [number, number, number, number, number];
  /** texture, clarity, dehaze, vibrance, saturation */
  presence: [number, number, number, number, number];
  /** profile contrast, profile saturation */
  profile: [number, number];
  /** 8 hues × (hue, sat, lum) */
  mixer: Float32Array;
  /** 4 ranges (global, shadows, midtones, highlights) × (r, g, b, lum) colour push */
  grade: Float32Array;
  /** blending, balance */
  gradeShape: [number, number];
  /** sharpen amount, radius, detail, masking */
  sharpen: [number, number, number, number];
  /** luminance NR, colour NR */
  noise: [number, number];
  /** calibration shadows tint */
  shadowTint: number;
  /** 256 × RGBA tone-curve lookup (master baked into each channel). */
  curve: Uint8Array;
  /** Changes whenever the curve does (to skip re-uploads). */
  curveKey: string;
  /** Nothing is moved: the photo renders untouched. */
  neutral: boolean;
};

/* ------------------------------------------------------------------ colour */

function hsv(h: number, s: number, v = 1): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}

// Rotate an RGB vector's hue about the grey axis (degrees).
function hueRotate([r, g, b]: number[], deg: number): [number, number, number] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const k = 1 / 3;
  const q = Math.sqrt(k);
  const m = [
    c + (1 - c) * k, k * (1 - c) - q * s, k * (1 - c) + q * s,
    k * (1 - c) + q * s, c + k * (1 - c), k * (1 - c) - q * s,
    k * (1 - c) - q * s, k * (1 - c) + q * s, c + k * (1 - c),
  ];
  return [m[0] * r + m[1] * g + m[2] * b, m[3] * r + m[4] * g + m[5] * b, m[6] * r + m[7] * g + m[8] * b];
}

/** White balance gains for −1…+1 temperature (warm +) and tint (magenta +). */
export function wbGains(temp: number, tint: number): [number, number, number] {
  const r = 1 + 0.42 * temp;
  const b = 1 - 0.42 * temp;
  const g = 1 - 0.3 * tint;
  // Keep overall brightness: normalise by luma.
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / y, g / y, b / y];
}

/* ------------------------------------------------------------------- read */

export function editParamsOf(history: AlbumHistory | null, image: number): EditParams {
  const get: Get = (key) => history?.getValue(image, key);
  const s = (scope: string, label: string, init = 50) => norm(get(sliderKey("edit", scope, label)), init);

  // White balance: a WB Profile preset applies unless Temperature/Tint were moved.
  const wbIdx = get(sliderKey("edit", "White Balance", "WB Profile")) ?? 0;
  const preset = WB_PRESETS[wbIdx];
  const tRaw = get(sliderKey("edit", "White Balance", "Temperature")) ?? preset?.[0];
  const mRaw = get(sliderKey("edit", "White Balance", "Tint")) ?? preset?.[1];
  // Temperature: the track is K / 100, so neutral (As Shot) is 5000K; warmer = higher K.
  const temp = tRaw === undefined ? 0 : Math.max(-1, Math.min(1, (tRaw - 50) / 30));
  const tint = norm(mRaw, 55);

  // Calibration: each primary's hue / saturation, plus white balance, as one matrix.
  const prim = ["Red primary", "Green primary", "Blue primary"].map((sc, i) => {
    const e = [0, 0, 0];
    e[i] = 1;
    const h = s(sc, "Hue") * 30;
    const sat = 1 + s(sc, "Saturation") * 0.6;
    const v = hueRotate(e, h);
    const grey = (v[0] + v[1] + v[2]) / 3;
    return v.map((x) => grey + (x - grey) * sat);
  });
  // Rows normalised so white stays white.
  const M = [0, 1, 2].map((row) => {
    const r = [prim[0][row], prim[1][row], prim[2][row]];
    const sum = r[0] + r[1] + r[2] || 1;
    return r.map((x) => x / sum);
  });
  const g = wbGains(temp, tint);
  // Column-major for GLSL: col j = M[.][j] * gain[row].
  const mat = new Float32Array(9);
  for (let col = 0; col < 3; col++) for (let row = 0; row < 3; row++) mat[col * 3 + row] = M[row][col] * g[row];

  const profIdx = get(sliderKey("edit", "", "Color Profile")) ?? 0;
  const profile: [number, number] =
    COLOR_PROFILES[profIdx] === "Adobe Vivid"
      ? [0.18, 0.22]
      : COLOR_PROFILES[profIdx] === "Camera Standard"
        ? [0.1, 0.06]
        : COLOR_PROFILES[profIdx] === "Adobe Portrait"
          ? [-0.04, -0.05]
          : [0, 0];

  const mixer = new Float32Array(24);
  MIXER.forEach((c, i) => {
    mixer[i * 3] = s("Color Mixer · Hue", c);
    mixer[i * 3 + 1] = s("Color Mixer · Saturation", c);
    mixer[i * 3 + 2] = s("Color Mixer · Luminance", c);
  });

  // Colour grading: a wheel (x/y 0..1, centre .5) or Hue + Saturation sliders per range.
  const grade = new Float32Array(16);
  RANGES.forEach((r, i) => {
    const sc = `Color Grading · ${r}`;
    const wx = (get(sliderKey("edit", sc, "Wheel.x")) ?? 0.5) - 0.5;
    const wy = (get(sliderKey("edit", sc, "Wheel.y")) ?? 0.5) - 0.5;
    let hue = 0;
    let sat = Math.min(1, Math.hypot(wx, wy) * 2);
    if (sat > 0.005) hue = ((Math.atan2(-wy, wx) * 180) / Math.PI + 360) % 360;
    else {
      const hv = get(sliderKey("edit", sc, "Hue"));
      hue = ((hv ?? 50) / 100) * 360;
      sat = 0;
    }
    sat = Math.max(0, Math.min(1, sat + Math.max(0, s(sc, "Saturation"))));
    const [cr, cg, cb] = hsv(hue, 1);
    const y = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
    grade[i * 4] = (cr - y) * sat;
    grade[i * 4 + 1] = (cg - y) * sat;
    grade[i * 4 + 2] = (cb - y) * sat;
    grade[i * 4 + 3] = s(sc, "Luminance");
  });

  // Tone curve → 256-entry LUT per channel (master applied first).
  const pts = (ch: string) => {
    const n = get(sliderKey("edit", "Curves", `${ch}.n`));
    if (!n) return null;
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < n; i++) {
      const x = get(sliderKey("edit", "Curves", `${ch}.x${i}`));
      const y = get(sliderKey("edit", "Curves", `${ch}.y${i}`));
      if (x !== undefined && y !== undefined) out.push({ x, y });
    }
    out.sort((a, b) => a.x - b.x);
    return out.length >= 2 ? out : null;
  };
  const chans = ["master", "red", "green", "blue"].map(pts);
  const curveKey = JSON.stringify(chans);
  const curve = curveLut(chans);

  const tone: EditParams["tone"] = [
    s("Light", "Contrast"),
    s("Light", "Highlights"),
    s("Light", "Shadows"),
    s("Light", "Whites"),
    s("Light", "Blacks"),
  ];
  const presence: EditParams["presence"] = [
    s("Presence", "Texture"),
    s("Presence", "Clarity"),
    s("Presence", "Dehaze"),
    s("Presence", "Vibrance"),
    s("Presence", "Saturation"),
  ];
  const sharpen: EditParams["sharpen"] = [
    s("Sharpening", "Amount"),
    s("Sharpening", "Radius"),
    s("Sharpening", "Detail"),
    s("Sharpening", "Masking"),
  ];
  const noise: EditParams["noise"] = [
    Math.max(0, s("Manual noise reduction", "Luminance")),
    Math.max(0, s("Manual noise reduction", "Color")),
  ];
  const exposure = s("Light", "Exposure");
  const shadowTint = s("Shadows", "Tint");
  const gradeShape: [number, number] = [s("Color Grading", "Blending"), s("Color Grading", "Balance")];

  const any = (xs: ArrayLike<number>) => Array.prototype.some.call(xs, (v: number) => Math.abs(v) > 1e-4);
  const neutral =
    !temp &&
    !tint &&
    !exposure &&
    !shadowTint &&
    !any(tone) &&
    !any(presence) &&
    !any(mixer) &&
    !any(grade) &&
    !any(sharpen) &&
    !any(noise) &&
    !any(profile) &&
    chans.every((c) => !c) &&
    prim.every((v, i) => Math.abs(v[i] - 1) < 1e-4);

  return {
    mat,
    exposure,
    tone,
    presence,
    profile,
    mixer,
    grade,
    gradeShape,
    sharpen,
    noise,
    shadowTint,
    curve,
    curveKey,
    neutral,
  };
}

const lutCache = new Map<string, Uint8Array>();
function curveLut(chans: ({ x: number; y: number }[] | null)[]): Uint8Array {
  const key = JSON.stringify(chans);
  const hit = lutCache.get(key);
  if (hit) return hit;
  const fns = chans.map((p) => (p ? monotone(p) : null));
  const out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * 100;
    const m = fns[0] ? Math.max(0, Math.min(100, fns[0](x))) : x;
    for (let c = 0; c < 3; c++) {
      const f = fns[c + 1];
      const v = f ? Math.max(0, Math.min(100, f(m))) : m;
      out[i * 4 + c] = Math.round((v / 100) * 255);
    }
    out[i * 4 + 3] = 255;
  }
  if (lutCache.size > 50) lutCache.clear();
  lutCache.set(key, out);
  return out;
}

/* ------------------------------------------------------------------ masks */

/** Values per mask, in MASK_PARAMS order. */
export const MASK_PARAM_COUNT = 13;

/** A mask's 13 local adjustments (−1…+1), or null if none is moved. */
export function maskParamsOf(history: AlbumHistory | null, image: number, m: Mask): number[] | null {
  const out = MASK_SLIDERS.map((d) =>
    norm(history?.getValue(image, sliderKey("mask", maskScope(m.id, d.section), d.label)), d.initial ?? 50),
  );
  return out.some((v) => Math.abs(v) > 1e-4) ? out : null;
}
