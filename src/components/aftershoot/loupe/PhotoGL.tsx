import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useHistoryWithPreview } from "../history/live-preview";
import { useAlbumHistoryContext } from "../history/album-history";
import { editParamsOf, maskParamsOf, MASK_PARAM_COUNT, type EditParams } from "./edit-params";
import { binPixels, publishHistogram, type Hist } from "./histogram-store";
import { maskCanvas, maskKeyFor, masksOf, useMaskStore } from "./mask-store";

// The loupe photo, rendered by WebGL with every Edit slider and every mask's
// local adjustments applied for real (one full-resolution GPU pass per frame).
// If WebGL isn't available, onStatus(false) and the caller keeps its <img>.

const MAX_MASKS = 8;

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uImg;
uniform sampler2D uCurve;
uniform sampler2D uMask0, uMask1, uMask2, uMask3, uMask4, uMask5, uMask6, uMask7;
uniform vec2 uSize;
uniform bool uNeutral;
uniform bool uLocal;   // anything needs local luminance (blurred) samples

uniform mat3 uMat;
uniform float uExposure;
uniform float uTone[5];   // contrast, highlights, shadows, whites, blacks
uniform float uPres[5];   // texture, clarity, dehaze, vibrance, saturation
uniform vec2 uProf;       // profile contrast, saturation
uniform bool uMix;
uniform float uMixer[24]; // 8 hues x (hue, sat, lum)
uniform vec4 uGrade[4];   // global, shadows, midtones, highlights: rgb push + lum
uniform vec2 uGradeShape; // blending, balance
uniform vec4 uSharpen;    // amount, radius, detail, masking
uniform vec2 uNoise;      // luminance, colour
uniform float uShadowTint;

uniform int uMaskN;
uniform float uMP[${MAX_MASKS * MASK_PARAM_COUNT}];

const vec3 W = vec3(0.2126, 0.7152, 0.0722);
float luma(vec3 c) { return dot(c, W); }
vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toGam(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }

// Soft local average from the mip chain (5 taps, so no blocky edges).
vec3 blurAt(float lod) {
  vec2 o = exp2(lod) / uSize;
  return (textureLod(uImg, vUv, lod).rgb * 2.0
    + textureLod(uImg, vUv + vec2(o.x, o.y), lod).rgb
    + textureLod(uImg, vUv + vec2(-o.x, o.y), lod).rgb
    + textureLod(uImg, vUv + vec2(o.x, -o.y), lod).rgb
    + textureLod(uImg, vUv - o, lod).rgb) / 6.0;
}

// White balance + calibration + exposure, in linear light; back to display gamma.
vec3 front(vec3 s) {
  vec3 l = uMat * toLin(s);
  l *= exp2(uExposure * 3.0);
  return toGam(l);
}

// Light + Presence, shared by the global edit and every mask.
// yl = large-scale local luminance, yt = fine-scale (for Texture).
vec3 lightPresence(vec3 p, float yl, float yt,
    float con, float hi, float sh, float wh, float bk,
    float tex, float cla, float dh, float vib, float sat) {
  float y = luma(p);
  float ym = mix(y, yl, 0.5);
  float d = hi * 0.35 * smoothstep(0.45, 1.0, ym)
          + sh * 0.35 * (1.0 - smoothstep(0.0, 0.55, ym))
          + wh * 0.25 * smoothstep(0.55, 1.0, y)
          + bk * 0.18 * (1.0 - smoothstep(0.0, 0.35, y));
  if (d != 0.0) {
    float ny = max(y + d, 0.0);
    p = y > 1e-3 ? p * (ny / y) : p + d;
    y = ny;
  }
  if (con != 0.0) p = (p - 0.5) * (1.0 + con * 0.8) + 0.5;
  if (cla != 0.0) {
    y = luma(p);
    float midw = 1.0 - pow(abs(2.0 * clamp(y, 0.0, 1.0) - 1.0), 2.0);
    p += (y - yl) * cla * 1.1 * midw;
  }
  if (tex != 0.0) p += (luma(p) - yt) * tex * 1.6;
  if (dh > 0.0) {
    float t = dh * 0.35 * smoothstep(0.2, 0.9, yl);
    p = (p - 0.85 * t) / (1.0 - t);
    float g = luma(p);
    p = g + (p - g) * (1.0 + dh * 0.3);
  } else if (dh < 0.0) {
    p = mix(p, vec3(0.82), -dh * 0.45);
  }
  if (sat != 0.0) {
    float g = luma(p);
    p = g + (p - g) * (1.0 + sat);
  }
  if (vib != 0.0) {
    float sv = clamp(max(p.r, max(p.g, p.b)) - min(p.r, min(p.g, p.b)), 0.0, 1.0);
    float g = luma(p);
    p = g + (p - g) * (1.0 + vib * (1.0 - sv) * 1.2);
  }
  return p;
}

vec3 rgb2hsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float l = (mx + mn) * 0.5;
  float h = 0.0, s = 0.0, d = mx - mn;
  if (d > 1e-5) {
    s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn);
    if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
  }
  return vec3(h, s, l);
}
float hue2rgb(float p, float q, float t) {
  t = fract(t);
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}
vec3 hsl2rgb(vec3 h) {
  if (h.y < 1e-5) return vec3(h.z);
  float q = h.z < 0.5 ? h.z * (1.0 + h.y) : h.z + h.y - h.z * h.y;
  float p = 2.0 * h.z - q;
  return vec3(hue2rgb(p, q, h.x + 1.0 / 3.0), hue2rgb(p, q, h.x), hue2rgb(p, q, h.x - 1.0 / 3.0));
}

// Color Mixer: Red, Orange, Yellow, Green, Aqua, Blue, Purple, Magenta.
const float HC[9] = float[9](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0, 360.0);
vec3 mixer(vec3 p) {
  vec3 hsl = rgb2hsl(clamp(p, 0.0, 1.0));
  if (hsl.y < 1e-3) return p;
  float H = hsl.x * 360.0;
  float dh = 0.0, ds = 0.0, dl = 0.0;
  for (int i = 0; i < 8; i++) {
    if (H >= HC[i] && H < HC[i + 1]) {
      float t = (H - HC[i]) / (HC[i + 1] - HC[i]);
      int j = i == 7 ? 0 : i + 1;
      dh = mix(uMixer[i * 3], uMixer[j * 3], t);
      ds = mix(uMixer[i * 3 + 1], uMixer[j * 3 + 1], t);
      dl = mix(uMixer[i * 3 + 2], uMixer[j * 3 + 2], t);
    }
  }
  hsl.x = fract(hsl.x + dh * 30.0 / 360.0);
  hsl.y = clamp(hsl.y * (1.0 + ds), 0.0, 1.0);
  hsl.z = clamp(hsl.z + dl * 0.3 * hsl.y, 0.0, 1.0);
  return hsl2rgb(hsl);
}

// Color Grading: colour (and brightness) pushed into shadows / midtones / highlights.
vec3 grade(vec3 p) {
  float y = clamp(luma(p), 0.0, 1.0);
  float m = 0.5 + uGradeShape.y * 0.2;
  float wid = 0.25 + (uGradeShape.x * 0.5 + 0.5) * 0.35;
  float ws = 1.0 - smoothstep(m - wid, m + wid * 0.3, y);
  float wh = smoothstep(m - wid * 0.3, m + wid, y);
  float wm = clamp(1.0 - ws - wh, 0.0, 1.0);
  p += uGrade[0].rgb * 0.18 + uGrade[1].rgb * 0.25 * ws + uGrade[2].rgb * 0.2 * wm + uGrade[3].rgb * 0.25 * wh;
  p += uGrade[0].a * 0.15 + uGrade[1].a * 0.2 * ws + uGrade[2].a * 0.2 * wm + uGrade[3].a * 0.2 * wh;
  return p;
}

float curve(float v, int c) {
  vec4 t = texture(uCurve, vec2(clamp(v, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0, 0.5));
  return c == 0 ? t.r : c == 1 ? t.g : t.b;
}

// A mask's local adjustments (13 values from uMP, in MASK_SLIDERS order).
vec3 local(vec3 p, int b, float yl, float yt) {
  float t = uMP[b], m = uMP[b + 1];
  vec3 gn = vec3(1.0 + 0.42 * t, 1.0 - 0.3 * m, 1.0 - 0.42 * t);
  gn /= dot(gn, W);
  p = toGam(toLin(p) * gn * exp2(uMP[b + 2] * 2.0));
  return lightPresence(p, yl, yt,
    uMP[b + 3], uMP[b + 4], uMP[b + 5], uMP[b + 6], uMP[b + 7],
    uMP[b + 8], uMP[b + 9], uMP[b + 10], uMP[b + 11], uMP[b + 12]);
}

void main() {
  vec3 s = texture(uImg, vUv).rgb;
  if (uNeutral && uMaskN == 0) { outColor = vec4(s, 1.0); return; }

  // Detail: noise reduction, then sharpening (negative amount softens).
  if (uNoise.x > 0.0 || uNoise.y > 0.0) {
    vec3 b1 = blurAt(1.0);
    float y = luma(s), yb = luma(b1);
    float edge = smoothstep(0.03, 0.15, abs(y - yb));
    float ny = mix(y, yb, uNoise.x * 0.85 * (1.0 - edge));
    vec3 b3 = blurAt(2.5);
    vec3 ch = mix(s - y, b3 - luma(b3), uNoise.y);
    s = ch + ny;
  }
  if (uSharpen.x != 0.0) {
    vec3 hi = s - blurAt(mix(0.4, 1.8, uSharpen.y * 0.5 + 0.5));
    float th = (uSharpen.w * 0.5 + 0.5) * 0.12;
    float msk = th > 0.004 ? smoothstep(th, th + 0.04, length(hi)) : 1.0;
    float det = 0.6 + (uSharpen.z * 0.5 + 0.5) * 0.8;
    s += hi * uSharpen.x * 2.0 * msk * det;
  }

  vec3 p = front(s);
  float yl = luma(p), yt = yl;
  if (uLocal) {
    yl = luma(front(blurAt(5.0)));
    yt = luma(front(blurAt(2.0)));
  }

  p = lightPresence(p, yl, yt,
    uTone[0] + uProf.x, uTone[1], uTone[2], uTone[3], uTone[4],
    uPres[0], uPres[1], uPres[2], uPres[3], uPres[4] + uProf.y);
  p = clamp(p, 0.0, 1.0);
  if (uMix) p = mixer(p);
  p = grade(p);
  p.g -= uShadowTint * 0.06 * (1.0 - smoothstep(0.0, 0.5, luma(p)));
  p = clamp(p, 0.0, 1.0);
  p = vec3(curve(p.r, 0), curve(p.g, 1), curve(p.b, 2));

  if (uMaskN > 0) {
    float al[8];
    al[0] = texture(uMask0, vUv).a;
    al[1] = uMaskN > 1 ? texture(uMask1, vUv).a : 0.0;
    al[2] = uMaskN > 2 ? texture(uMask2, vUv).a : 0.0;
    al[3] = uMaskN > 3 ? texture(uMask3, vUv).a : 0.0;
    al[4] = uMaskN > 4 ? texture(uMask4, vUv).a : 0.0;
    al[5] = uMaskN > 5 ? texture(uMask5, vUv).a : 0.0;
    al[6] = uMaskN > 6 ? texture(uMask6, vUv).a : 0.0;
    al[7] = uMaskN > 7 ? texture(uMask7, vUv).a : 0.0;
    for (int i = 0; i < 8; i++) {
      if (i >= uMaskN) break;
      if (al[i] > 0.002) p = mix(p, clamp(local(p, i * ${MASK_PARAM_COUNT}, yl, yt), 0.0, 1.0), al[i]);
    }
  }
  outColor = vec4(clamp(p, 0.0, 1.0), 1.0);
}`;

/* ---------------------------------------------------------------- renderer */

export type GLState = {
  gl: WebGL2RenderingContext;
  prog: WebGLProgram;
  img: WebGLTexture;
  curve: WebGLTexture;
  curveKey: string;
  masks: WebGLTexture[];
  maskSrc: (HTMLCanvasElement | null)[];
  loc: (name: string) => WebGLUniformLocation | null;
  /** Async (non-blocking) readback of a small copy, for the histogram. */
  hist?: { fbo: WebGLFramebuffer; rb: WebGLRenderbuffer; pbo: WebGLBuffer; w: number; h: number; fence: WebGLSync | null };
};

const HIST_W = 200;

/**
 * Right after a draw: copies the frame down to 200px on the GPU and starts an
 * async read of it. Never stalls the page; collect it with pollReadback.
 */
export function startReadback(st: GLState, w: number, h: number) {
  const { gl } = st;
  const hw = HIST_W;
  const hh = Math.max(1, Math.round((HIST_W * h) / w));
  if (st.hist?.fence) return; // previous read still in flight
  if (!st.hist || st.hist.w !== hw || st.hist.h !== hh) {
    const fbo = st.hist?.fbo ?? gl.createFramebuffer()!;
    const rb = st.hist?.rb ?? gl.createRenderbuffer()!;
    const pbo = st.hist?.pbo ?? gl.createBuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, hw, hh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, hw * hh * 4, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    st.hist = { fbo, rb, pbo, w: hw, h: hh, fence: null };
  }
  const H = st.hist;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, H.fbo);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, hw, hh, gl.COLOR_BUFFER_BIT, gl.LINEAR);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, H.fbo);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, H.pbo);
  gl.readPixels(0, 0, hw, hh, gl.RGBA, gl.UNSIGNED_BYTE, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  H.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
}

/** The pixels of a finished readback, or null if it isn't done yet (or none started). */
export function pollReadback(st: GLState): Uint8Array | null {
  const H = st.hist;
  if (!H?.fence) return null;
  const { gl } = st;
  const r = gl.clientWaitSync(H.fence, 0, 0);
  if (r !== gl.ALREADY_SIGNALED && r !== gl.CONDITION_SATISFIED) return null;
  gl.deleteSync(H.fence);
  H.fence = null;
  const out = new Uint8Array(H.w * H.h * 4);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, H.pbo);
  gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  return out;
}

export function setup(canvas: HTMLCanvasElement): GLState | null {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: false, antialias: false });
  if (!gl) return null;
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.bindAttribLocation(prog, 0, "aPos");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const tex = (unit: number, mip: boolean) => {
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const cache = new Map<string, WebGLUniformLocation | null>();
  const loc = (name: string) => {
    if (!cache.has(name)) cache.set(name, gl.getUniformLocation(prog, name));
    return cache.get(name)!;
  };
  const img = tex(0, true);
  const curve = tex(1, false);
  const masks = Array.from({ length: MAX_MASKS }, (_, i) => tex(2 + i, false));
  gl.uniform1i(loc("uImg"), 0);
  gl.uniform1i(loc("uCurve"), 1);
  for (let i = 0; i < MAX_MASKS; i++) {
    gl.uniform1i(loc(`uMask${i}`), 2 + i);
    // An empty 1×1 until a mask is uploaded.
    gl.activeTexture(gl.TEXTURE2 + i);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  return { gl, prog, img, curve, curveKey: "", masks, maskSrc: Array(MAX_MASKS).fill(null), loc };
}

/** Puts a photo in the source texture (with mipmaps for the local-contrast blurs). */
export function uploadPhoto(st: GLState, im: TexImageSource) {
  const { gl } = st;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, st.img);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
  gl.generateMipmap(gl.TEXTURE_2D);
}

export type GLMask = { canvas: HTMLCanvasElement; p: number[] };

export function draw(st: GLState, w: number, h: number, ep: EditParams | null, masks: GLMask[]) {
  const { gl, loc } = st;
  gl.viewport(0, 0, w, h);
  gl.uniform2f(loc("uSize"), w, h);
  const neutral = !ep || ep.neutral;
  gl.uniform1i(loc("uNeutral"), neutral ? 1 : 0);
  const local =
    masks.length > 0 ||
    (!!ep && (ep.tone[1] !== 0 || ep.tone[2] !== 0 || ep.presence[0] !== 0 || ep.presence[1] !== 0 || ep.presence[2] !== 0));
  gl.uniform1i(loc("uLocal"), local ? 1 : 0);
  if (ep) {
    gl.uniformMatrix3fv(loc("uMat"), false, ep.mat);
    gl.uniform1f(loc("uExposure"), ep.exposure);
    gl.uniform1fv(loc("uTone"), ep.tone);
    gl.uniform1fv(loc("uPres"), ep.presence);
    gl.uniform2fv(loc("uProf"), ep.profile);
    gl.uniform1i(loc("uMix"), ep.mixer.some((v) => v !== 0) ? 1 : 0);
    gl.uniform1fv(loc("uMixer"), ep.mixer);
    gl.uniform4fv(loc("uGrade"), ep.grade);
    gl.uniform2fv(loc("uGradeShape"), ep.gradeShape);
    gl.uniform4fv(loc("uSharpen"), ep.sharpen);
    gl.uniform2fv(loc("uNoise"), ep.noise);
    gl.uniform1f(loc("uShadowTint"), ep.shadowTint);
    if (ep.curveKey !== st.curveKey) {
      st.curveKey = ep.curveKey;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, st.curve);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, ep.curve);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    }
  } else {
    // Before view: identity everything.
    gl.uniformMatrix3fv(loc("uMat"), false, new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
  }
  const n = Math.min(MAX_MASKS, masks.length);
  const mp = new Float32Array(MAX_MASKS * MASK_PARAM_COUNT);
  for (let i = 0; i < n; i++) {
    mp.set(masks[i].p.slice(0, MASK_PARAM_COUNT), i * MASK_PARAM_COUNT);
    if (st.maskSrc[i] !== masks[i].canvas) {
      st.maskSrc[i] = masks[i].canvas;
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, st.masks[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, masks[i].canvas);
    }
  }
  gl.uniform1i(loc("uMaskN"), n);
  gl.uniform1fv(loc("uMP"), mp);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/*
 * One WebGL canvas for the loupe, kept for the life of the page: going
 * loupe ↔ grid just moves it in and out of the DOM. No new context, no shader
 * compile, and no re-upload when the photo is the same one as last time.
 */
type Shared = {
  canvas: HTMLCanvasElement;
  st: GLState | null;
  failed: boolean;
  /** Photo currently in the texture, and its size. */
  src: string;
  w: number;
  h: number;
  inUse: boolean;
};
let shared: Shared | null = null;

// Everything draw() reads, as one string. Mask canvases are cached and
// replaced (never repainted) when a mask changes, so their identity stands
// for their content — the same test draw() uses to re-upload them.
const canvasIds = new WeakMap<HTMLCanvasElement, number>();
let nextCanvasId = 1;
function pixelSig(size: { w: number; h: number; src: string }, params: EditParams | null, masks: GLMask[]) {
  let sig = `${size.src}|${size.w}x${size.h}|${JSON.stringify(params)}`;
  for (const m of masks) {
    let id = canvasIds.get(m.canvas);
    if (!id) canvasIds.set(m.canvas, (id = nextCanvasId++));
    sig += `|${id}:${m.p.join(",")}`;
  }
  return sig;
}
function acquire(): Shared {
  // Marked in use on mount (not here: render may run twice in dev).
  if (shared && !shared.inUse && !shared.failed) return shared;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "pointer-events-none absolute inset-0 h-full w-full";
  canvas.style.opacity = "0";
  let st: GLState | null = null;
  try {
    st = setup(canvas);
  } catch (e) {
    console.warn("[edit] WebGL setup failed", e);
  }
  const s: Shared = { canvas, st, failed: !st, src: "", w: 0, h: 0, inUse: false };
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    s.failed = true;
  });
  if (!shared || shared.failed) shared = s;
  return s;
}

/** WebGL photo: `params` null = the untouched original (Before). */
export function PhotoGL({
  src,
  params,
  masks,
  onAspect,
  onStatus,
  onHistogram,
}: {
  src: string;
  params: EditParams | null;
  masks: GLMask[];
  onAspect?: (a: number) => void;
  onStatus?: (ok: boolean) => void;
  /** The rendered photo's histogram, at most ~10× a second. */
  onHistogram?: (h: Hist) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [gl] = useState(() => (typeof document === "undefined" ? null : acquire()));
  const st = useRef<GLState | null>(gl?.st ?? null);
  const canvasRef = useRef<HTMLCanvasElement | null>(gl?.canvas ?? null);
  // Same photo already in the texture (back from the grid): ready at once.
  const [size, setSize] = useState<{ w: number; h: number; src: string } | null>(() =>
    gl && !gl.failed && gl.src === src ? { w: gl.w, h: gl.h, src } : null,
  );
  const failed = useRef(!gl || gl.failed);
  const status = useRef(onStatus);
  status.current = onStatus;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!gl || !host) return;
    gl.inUse = true;
    host.appendChild(gl.canvas);
    if (gl.failed) status.current?.(false);
    const lost = () => {
      failed.current = true;
      status.current?.(false);
    };
    gl.canvas.addEventListener("webglcontextlost", lost);
    return () => {
      gl.canvas.removeEventListener("webglcontextlost", lost);
      gl.canvas.remove();
      gl.inUse = false;
    };
  }, [gl]);

  // Upload the photo (full resolution, with mipmaps for the local-contrast
  // blurs) — decoded off the main thread first, and skipped if already there.
  useEffect(() => {
    const s = st.current;
    if (!s || !gl) return;
    if (gl.src === src && gl.w) {
      onAspect?.(gl.w / gl.h);
      setSize({ w: gl.w, h: gl.h, src });
      status.current?.(true);
      return;
    }
    let dead = false;
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.decoding = "async";
    im.src = src;
    im.decode().then(
      () => {
        if (dead || failed.current) return;
        try {
          uploadPhoto(s, im);
        } catch (e) {
          console.warn("[edit] photo upload failed", e);
          failed.current = true;
          status.current?.(false);
          return;
        }
        gl.src = src;
        gl.w = im.naturalWidth;
        gl.h = im.naturalHeight;
        onAspect?.(im.naturalWidth / im.naturalHeight);
        setSize({ w: im.naturalWidth, h: im.naturalHeight, src });
        status.current?.(true);
      },
      () => {
        if (!dead) status.current?.(false);
      },
    );
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // Histogram: an async GPU readback started right after a draw (≤ ~8× a
  // second), collected on a later frame — the page never waits on the GPU.
  const latest = useRef<{ params: EditParams | null; masks: GLMask[] }>({ params, masks });
  latest.current = { params, masks };
  const onHist = useRef(onHistogram);
  onHist.current = onHistogram;
  const lastRead = useRef(0);
  const pollRaf = useRef(0);
  const trailing = useRef(0);
  const poll = () => {
    pollRaf.current = 0;
    const s = st.current;
    if (!s) return;
    const px = pollReadback(s);
    if (px) onHist.current?.(binPixels(px));
    else if (s.hist?.fence) pollRaf.current = requestAnimationFrame(poll);
  };
  // What the last draw showed. The canvas is full resolution and only scaled
  // by CSS, so a render that changes nothing here (the loupe box resizing as
  // the filmstrip is dragged, panels opening, selection…) keeps the frame on
  // screen instead of paying a full-res GPU pass + histogram readback.
  const drawnSig = useRef("");
  const drawNow = (force = false) => {
    const s = st.current;
    const cv = canvasRef.current;
    if (!s || !cv || !size || size.src !== src || failed.current) return;
    const sig = pixelSig(size, latest.current.params, latest.current.masks);
    if (!force && sig === drawnSig.current) return;
    drawnSig.current = sig;
    if (cv.width !== size.w) cv.width = size.w;
    if (cv.height !== size.h) cv.height = size.h;
    draw(s, size.w, size.h, latest.current.params, latest.current.masks);
    if (!onHist.current) return;
    window.clearTimeout(trailing.current);
    if (performance.now() - lastRead.current > 120) {
      lastRead.current = performance.now();
      startReadback(s, size.w, size.h);
      if (!pollRaf.current) pollRaf.current = requestAnimationFrame(poll);
    } else {
      // Make sure the final state is measured once things settle.
      trailing.current = window.setTimeout(() => drawNow(true), 140);
    }
  };
  useEffect(
    () => () => {
      window.clearTimeout(trailing.current);
      cancelAnimationFrame(pollRaf.current);
    },
    [],
  );

  // Redraw before the browser paints, whenever the pixels would change.
  useLayoutEffect(() => drawNow());

  const ready = !!size && size.src === src && !failed.current;
  useLayoutEffect(() => {
    if (gl) gl.canvas.style.opacity = ready ? "1" : "0";
  }, [gl, ready]);
  return <div ref={hostRef} aria-hidden className="pointer-events-none absolute inset-0" />;
}

/**
 * The loupe's edited photo: every Edit slider, plus each visible mask's local
 * adjustments. Subscribes to the mask store itself, so mask edits re-render
 * only this.
 */
export function EditedPhotoGL({
  image,
  photoKey,
  src,
  showAfter,
  onStatus,
}: {
  image: number;
  photoKey: string | number;
  src: string;
  showAfter: boolean;
  onStatus?: (ok: boolean) => void;
}) {
  // A held speed edit key previews here only (see live-preview.ts).
  const history = useHistoryWithPreview(useAlbumHistoryContext(), image);
  useMaskStore();
  const [aspect, setAspect] = useState(1.5);
  const params = showAfter ? editParamsOf(history, image) : null;
  const masks: GLMask[] = [];
  if (showAfter)
    for (const m of masksOf(maskKeyFor(src, photoKey))) {
      if (m.hidden || !m.components.length || masks.length >= MAX_MASKS) continue;
      const p = maskParamsOf(history, image, m);
      if (p) masks.push({ canvas: maskCanvas(m, aspect), p });
    }
  return (
    <PhotoGL
      src={src}
      params={params}
      masks={masks}
      onAspect={setAspect}
      onStatus={onStatus}
      onHistogram={(h) => publishHistogram(image, h)}
    />
  );
}
