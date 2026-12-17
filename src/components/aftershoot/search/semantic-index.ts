import { useSyncExternalStore } from "react";
import type { ClipRequest, ClipResponse } from "@/lib/semanticSearch/messages";
import { SECTION_PROMPTS } from "@/lib/semanticSearch/sections";

// CLIP embeddings for the open album's sample photos and for search text.
// Owns the semantic-search worker (src/lib/semanticSearch/clipWorker.ts);
// <SemanticIndexRunner /> feeds it the album's photos. Caches are keyed by
// URL / text, so reopening an album never re-embeds.

export type SemanticIndexStatus = {
  /** Bumps whenever new embeddings land — use as a memo dependency. */
  version: number;
  isModelReady: boolean;
  /** "Downloading search model", "Indexing 12/34"… empty when idle. */
  message: string;
  /** 0–1 model download progress. */
  progress: number;
  error: string | null;
  indexed: number;
  total: number;
};

const log = (...args: unknown[]) => console.log("[clip:index]", ...args);

const imageCache = new Map<string, Float32Array>();
const textCache = new Map<string, Float32Array>();
const pendingImages = new Set<string>();
const pendingTexts = new Set<string>();
const textJobs = new Map<number, string[]>();
let nextTextId = 1;

let worker: Worker | null = null;
let srcs: string[] = [];

let status: SemanticIndexStatus = {
  version: 0,
  isModelReady: false,
  message: "",
  progress: 0,
  error: null,
  indexed: 0,
  total: 0,
};
const listeners = new Set<() => void>();

function publish(patch: Partial<SemanticIndexStatus>) {
  const indexed = srcs.reduce((n, s) => n + (imageCache.has(s) ? 1 : 0), 0);
  status = { ...status, ...patch, indexed, total: srcs.length, version: status.version + 1 };
  listeners.forEach((l) => l());
}

// Embeddings stream in every ~100 ms while indexing; coalesce re-renders.
let bumpTimer: ReturnType<typeof setTimeout> | null = null;
function bumpSoon() {
  if (bumpTimer) return;
  bumpTimer = setTimeout(() => {
    bumpTimer = null;
    publish({});
  }, 200);
}

function post(msg: ClipRequest) {
  worker?.postMessage(msg);
}

function queueTexts(texts: string[]) {
  const todo = Array.from(new Set(texts)).filter(
    (t) => t && !textCache.has(t) && !pendingTexts.has(t),
  );
  if (!todo.length || !worker) return;
  todo.forEach((t) => pendingTexts.add(t));
  const id = nextTextId++;
  textJobs.set(id, todo);
  post({ type: "embedText", id, texts: todo });
}

function onMessage(e: MessageEvent<ClipResponse>) {
  const msg = e.data;
  switch (msg.type) {
    case "status":
      publish({ message: msg.message, progress: msg.progress ?? status.progress });
      break;
    case "loaded":
      publish({ isModelReady: true, message: "", error: null });
      break;
    case "imageEmbedding":
      pendingImages.delete(msg.src);
      imageCache.set(msg.src, msg.embedding);
      bumpSoon();
      break;
    case "imageFailed":
      pendingImages.delete(msg.src);
      console.warn("[clip:index] could not index", msg.src, msg.message);
      bumpSoon();
      break;
    case "textEmbeddings": {
      const texts = textJobs.get(msg.id) ?? [];
      textJobs.delete(msg.id);
      texts.forEach((t, i) => {
        pendingTexts.delete(t);
        textCache.set(t, msg.embeddings[i]);
      });
      // Query results should show now, not on the coalesced tick.
      publish({});
      break;
    }
    case "error":
      console.error("[clip:index]", msg.message);
      pendingTexts.clear();
      textJobs.clear();
      publish({ error: msg.message, message: "" });
      break;
  }
}

function ensureWorker() {
  if (worker) return;
  log("spawning worker");
  worker = new Worker(new URL("../../../lib/semanticSearch/clipWorker.ts", import.meta.url), {
    type: "module",
    name: "semantic-search",
  });
  worker.onmessage = onMessage;
  worker.onerror = (e) => {
    console.error("[clip:index] worker error", e);
    publish({ error: e.message || "Search worker crashed", message: "" });
  };
  post({ type: "load" });
  // Section prompts are needed as soon as there's an album to organise.
  queueTexts(SECTION_PROMPTS);
}

/** Index these sample photos (the open album's), replacing any queued work. */
export function indexSamples(list: string[]) {
  ensureWorker();
  srcs = list;
  post({ type: "clearImages" });
  pendingImages.clear();
  let queued = 0;
  for (const src of new Set(list)) {
    if (imageCache.has(src)) continue;
    pendingImages.add(src);
    post({ type: "embedImage", src });
    queued++;
  }
  log(`indexing ${queued} photo(s), ${list.length - queued} cached`);
  publish({});
}

/** Stop the worker (album closed). Caches are kept for next time. */
export function disposeSemanticIndex() {
  worker?.terminate();
  worker = null;
  pendingImages.clear();
  pendingTexts.clear();
  textJobs.clear();
  if (bumpTimer) clearTimeout(bumpTimer);
  bumpTimer = null;
  srcs = [];
  status = { ...status, isModelReady: false, message: "", progress: 0 };
}

/** Queue search text for embedding (no-op for cached / pending text). */
export const requestTexts = (texts: string[]) => queueTexts(texts);

/** Embedding of sample photo `n` of the open album, once indexed. */
export const sampleEmbedding = (n: number) => {
  const src = srcs[n];
  return src ? imageCache.get(src) : undefined;
};

export const textEmbedding = (text: string) => textCache.get(text);

/** Whether text is still waiting on its embedding. */
export const isTextPending = (text: string) => pendingTexts.has(text);

/** Section prompt embeddings, aligned with SECTION_PROMPTS (null until ready). */
export function sectionPromptEmbeddings(): Float32Array[] | null {
  const out: Float32Array[] = [];
  for (const t of SECTION_PROMPTS) {
    const e = textCache.get(t);
    if (!e) return null;
    out.push(e);
  }
  return out;
}

export function useSemanticIndexStatus(): SemanticIndexStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
    () => status,
  );
}

/** Status line for the search bar: indexing progress once the model is up. */
export function statusMessage(s: SemanticIndexStatus): string {
  if (s.error) return "";
  if (s.isModelReady && s.indexed < s.total) return `Indexing ${s.indexed}/${s.total}`;
  return s.message;
}
