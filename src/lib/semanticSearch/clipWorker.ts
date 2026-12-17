/// <reference lib="webworker" />
//
// Semantic-search worker: CLIP ViT-B/32 (quantized) via transformers.js.
// Embeds album images and text queries into the same 512-d space; the main
// thread does the cosine scoring so queries re-rank instantly.
//
// Weights come from the Hugging Face hub on first use (~150 MB for the q8
// vision + text towers) and are kept in the browser's Cache API afterwards.

import {
  AutoProcessor,
  AutoTokenizer,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  RawImage,
  env,
  type PreTrainedModel,
  type PreTrainedTokenizer,
  type Processor,
} from "@huggingface/transformers";
import type { ClipRequest, ClipResponse } from "./messages";

const MODEL_ID = "Xenova/clip-vit-base-patch32";
// CLIP's preprocessor resizes the shortest side to 224 and centre-crops; we
// pre-shrink on an OffscreenCanvas so the processor never touches a 24 MP
// decode.
const PRE_RESIZE = 256;

env.allowLocalModels = false;
env.useBrowserCache = true;

const post = (msg: ClipResponse, transfer: Transferable[] = []) =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

const log = (...args: unknown[]) => console.log("[clip:worker]", ...args);

let tokenizer: PreTrainedTokenizer | null = null;
let textModel: PreTrainedModel | null = null;
let processor: Processor | null = null;
let visionModel: PreTrainedModel | null = null;
let loading: Promise<void> | null = null;

function l2normalize(v: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const inv = 1 / (Math.sqrt(sum) || 1);
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] * inv;
  return out;
}

function ensureLoaded(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    // Aggregate download progress across all files for one status line.
    const files = new Map<string, { loaded: number; total: number }>();
    const progress_callback = (p: {
      status: string;
      file?: string;
      loaded?: number;
      total?: number;
    }) => {
      if (p.status !== "progress" || !p.file || !p.total) return;
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
      let loaded = 0;
      let total = 0;
      files.forEach((f) => {
        loaded += f.loaded;
        total += f.total;
      });
      post({
        type: "status",
        message: "Downloading search model",
        progress: total ? loaded / total : 0,
      });
    };

    post({ type: "status", message: "Loading search model", progress: 0 });
    const opts = { dtype: "q8" as const, device: "wasm" as const, progress_callback };
    [tokenizer, textModel, processor, visionModel] = await Promise.all([
      AutoTokenizer.from_pretrained(MODEL_ID, { progress_callback }),
      CLIPTextModelWithProjection.from_pretrained(MODEL_ID, opts),
      AutoProcessor.from_pretrained(MODEL_ID, { progress_callback }),
      CLIPVisionModelWithProjection.from_pretrained(MODEL_ID, opts),
    ]);
    log("model ready");
    post({ type: "loaded" });
  })();
  loading.catch((e) => {
    loading = null;
    post({ type: "error", message: `Search model failed to load: ${e?.message ?? e}` });
  });
  return loading;
}

async function embedImage(src: string) {
  const blob = await (await fetch(src)).blob();
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  const scale = PRE_RESIZE / Math.min(width, height);
  const w = Math.max(1, Math.round(width * Math.min(1, scale)));
  const h = Math.max(1, Math.round(height * Math.min(1, scale)));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const image = new RawImage(pixels, w, h, 4).rgb();

  const inputs = await processor!(image);
  const { image_embeds } = await visionModel!(inputs);
  const embedding = l2normalize(image_embeds.data as Float32Array);
  post({ type: "imageEmbedding", src, embedding, width, height }, [embedding.buffer]);
}

async function embedTexts(id: number, texts: string[]) {
  const inputs = tokenizer!(texts, { padding: true, truncation: true });
  const { text_embeds } = await textModel!(inputs);
  const dim = text_embeds.dims[1] as number;
  const flat = text_embeds.data as Float32Array;
  const embeddings = texts.map((_, i) => l2normalize(flat.slice(i * dim, (i + 1) * dim)));
  post(
    { type: "textEmbeddings", id, embeddings },
    embeddings.map((e) => e.buffer),
  );
}

// ── Scheduler ────────────────────────────────────────────────────────────────
// ONNX sessions are run one at a time. Text jobs always go first so typing a
// query mid-index returns in one image's worth of latency, not the album's.
const textJobs: Array<{ id: number; texts: string[] }> = [];
let imageJobs: string[] = [];
let pumping = false;

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    await ensureLoaded();
    for (;;) {
      const text = textJobs.shift();
      if (text) {
        try {
          await embedTexts(text.id, text.texts);
        } catch (e) {
          post({ type: "error", message: `Text embedding failed: ${(e as Error)?.message ?? e}` });
        }
        continue;
      }
      const src = imageJobs.shift();
      if (!src) break;
      try {
        await embedImage(src);
      } catch (e) {
        post({ type: "imageFailed", src, message: (e as Error)?.message ?? String(e) });
      }
    }
  } catch {
    // load failure already reported by ensureLoaded
  } finally {
    pumping = false;
  }
}

self.onmessage = (e: MessageEvent<ClipRequest>) => {
  const msg = e.data;
  switch (msg.type) {
    case "load":
      void ensureLoaded();
      break;
    case "embedImage":
      imageJobs.push(msg.src);
      void pump();
      break;
    case "embedText":
      textJobs.push({ id: msg.id, texts: msg.texts });
      void pump();
      break;
    case "clearImages":
      imageJobs = [];
      break;
  }
};
