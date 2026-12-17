// Message protocol shared between useSemanticIndex (main thread) and
// clipWorker (web worker). Imported with `import type` only.

// Main thread → worker
export type ClipRequest =
  | { type: "load" }
  // Embed one album image. `src` is a same-origin URL (Vite asset or blob:)
  // which the worker fetches and decodes itself.
  | { type: "embedImage"; src: string }
  // Embed a batch of text prompts. Text jobs jump ahead of queued images so a
  // search stays responsive while the album is still being indexed.
  | { type: "embedText"; id: number; texts: string[] }
  // Drop every queued (not yet started) image job — sent when the album changes.
  | { type: "clearImages" };

// Worker → main thread
export type ClipResponse =
  | { type: "status"; message: string; progress?: number }
  | { type: "loaded" }
  | { type: "imageEmbedding"; src: string; embedding: Float32Array; width: number; height: number }
  | { type: "imageFailed"; src: string; message: string }
  | { type: "textEmbeddings"; id: number; embeddings: Float32Array[] }
  | { type: "error"; message: string };
