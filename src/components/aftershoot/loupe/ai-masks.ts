import type { AiMaskOut, AnalyzeResult, SubjectResult } from "./ai-mask-worker";

export type { AiMaskOut, AnalyzeResult };

// Real AI masks: run once per photo in a worker, then kept forever in
// IndexedDB (keyed by the photo file), so every later visit is instant.

/* ------------------------------------------------------------- IndexedDB */

const DB_NAME = "rawux-ai-masks";
const STORE = "kv";
let dbP: Promise<IDBDatabase> | null = null;
function db() {
  if (!dbP)
    dbP = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  return dbP;
}
export async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const d = await db();
    return await new Promise((res, rej) => {
      const r = d.transaction(STORE).objectStore(STORE).get(key);
      r.onsuccess = () => res(r.result as T | undefined);
      r.onerror = () => rej(r.error);
    });
  } catch {
    return undefined;
  }
}
export async function idbSet(key: string, v: unknown) {
  try {
    const d = await db();
    await new Promise<void>((res, rej) => {
      const t = d.transaction(STORE, "readwrite");
      t.objectStore(STORE).put(v, key);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
  } catch {
    /* private mode etc. — memory only */
  }
}

/* ---------------------------------------------------------------- worker */

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { res: (v: unknown) => void; rej: (e: Error) => void }>();
function call<T>(msg: Record<string, unknown>): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL("./ai-mask-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.res(e.data.result);
      else p.rej(new Error(e.data.error));
    };
    // A worker that dies (out of memory, failed script load) never answers:
    // fail everything waiting on it and start a fresh one next call, so the
    // UI shows an error instead of loading forever.
    worker.onerror = (e) => {
      e.preventDefault();
      const err = new Error(`AI mask worker crashed: ${e.message || "unknown error"}`);
      for (const p of pending.values()) p.rej(err);
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = ++seq;
  return new Promise<T>((res, rej) => {
    pending.set(id, { res: res as (v: unknown) => void, rej });
    worker!.postMessage({ ...msg, id });
  });
}

/** Stable id of the photo file behind a URL (e.g. "187170"). */
export function photoFileKey(src: string) {
  const m = /([^/?#]+?)(?:-[A-Za-z0-9_]{6,})?\.(webp|jpe?g|png|avif)/i.exec(src);
  return m ? m[1] : src;
}

/** What's ready so far for a photo: Subject + Background, then Sky + Landscape, then People. */
export type AnalysisProgress = Partial<AnalyzeResult> & { done?: boolean };

type Job = {
  src: string;
  file: string;
  partial: AnalysisProgress;
  listeners: Set<(p: AnalysisProgress) => void>;
  promise: Promise<AnalyzeResult>;
  resolve: (r: AnalyzeResult) => void;
  reject: (e: Error) => void;
  /** Background prefetch only: skip it if a saved result exists. */
  prefetch: boolean;
  /** Resolved already (e.g. straight from the saved result): the queue skips it. */
  settled?: boolean;
  /** The saved-result lookup has been started for this job. */
  looked?: boolean;
};

const jobs = new Map<string, Job>();
const queue: Job[] = [];
let running = false;

/** Precomputed masks shipped with the app (public/ai-masks/<file>.json). */
const shipped = new Map<string, Promise<AnalyzeResult | undefined>>();
function shippedAnalysis(file: string) {
  let p = shipped.get(file);
  if (!p) {
    p = fetch(`/ai-masks/${encodeURIComponent(file)}.json`)
      .then((r) => (r.ok && r.headers.get("content-type")?.includes("json") ? r.json() : undefined))
      .then((a) => (a && a.parts && a.landscape ? a : undefined))
      .catch(() => undefined);
    shipped.set(file, p);
  }
  return p;
}

/** Whether a saved result exists, without loading it. */
async function hasSaved(file: string) {
  try {
    const r = await fetch(`/ai-masks/${encodeURIComponent(file)}.json`, { method: "HEAD" });
    if (r.ok && r.headers.get("content-type")?.includes("json")) return true;
  } catch {
    /* offline etc. */
  }
  return (await idbGet(`analysis:v4:${file}`)) !== undefined;
}

/** Saved analysis if this photo has one (shipped file, else IndexedDB). */
export async function cachedAnalysis(src: string): Promise<AnalyzeResult | undefined> {
  const file = photoFileKey(src);
  return (await shippedAnalysis(file)) ?? (await idbGet<AnalyzeResult>(`analysis:v4:${file}`));
}

/** One worker per run for the big Subject / Landscape models: a fresh WASM heap keeps memory low. */
function freshWorker() {
  const w = new Worker(new URL("./ai-mask-worker.ts", import.meta.url), { type: "module" });
  let n = 0;
  const ask = <T,>(msg: Record<string, unknown>) =>
    new Promise<T>((res, rej) => {
      const id = ++n;
      const on = (e: MessageEvent) => {
        if (e.data.id !== id) return;
        w.removeEventListener("message", on);
        if (e.data.ok) res(e.data.result);
        else rej(new Error(e.data.error));
      };
      w.addEventListener("message", on);
      w.postMessage({ ...msg, id });
    });
  return { ask, close: () => w.terminate() };
}

// The big Subject / Landscape models stay loaded across photos (loading them
// is seconds of work), in one worker that's replaced every few photos so its
// WASM heap never grows without bound.
const BIG_RECYCLE = 8;
let big: ReturnType<typeof freshWorker> | null = null;
let bigRuns = 0;
function bigWorker() {
  if (big && bigRuns >= BIG_RECYCLE) retireBig();
  if (!big) big = freshWorker();
  return big;
}
function retireBig() {
  big?.close();
  big = null;
  bigRuns = 0;
}

function publish(job: Job, patch: AnalysisProgress) {
  job.partial = { ...job.partial, ...patch };
  for (const l of job.listeners) l(job.partial);
}

/** Runs one photo: each stage is published as soon as it's ready. */
async function run(job: Job) {
  const { src, file } = job;
  if (job.settled) return;
  // (A real request may have claimed the job while we checked: then it's served below.)
  if (job.prefetch && (await hasSaved(file)) && job.prefetch && !job.settled) {
    job.settled = true;
    jobs.delete(file); // nothing to do; a real request will load it later
    job.resolve(undefined as unknown as AnalyzeResult);
    return;
  }
  const hit = await cachedAnalysis(src);
  if (job.settled) return;
  if (hit) {
    settleFromSaved(job, hit);
    return;
  }
  const fw = bigWorker();
  try {
    publish(job, await fw.ask<SubjectResult>({ type: "subject", src }));
    publish(job, await fw.ask<Pick<AnalyzeResult, "landscape">>({ type: "landscape", src }));
    bigRuns++;
  } catch (e) {
    retireBig(); // a failed run may have left its heap in a bad state
    throw e;
  }
  const people = await call<AnalyzeResult>({ type: "analyze", src });
  const r: AnalyzeResult = {
    ...people,
    subject: job.partial.subject!,
    background: job.partial.background!,
    subjectSource: job.partial.subjectSource!,
    landscape: job.partial.landscape ?? {},
  };
  publish(job, { ...r, done: true });
  job.settled = true;
  job.resolve(r);
  await idbSet(`analysis:v4:${file}`, r);
  // Save into the project so it never has to run again (dev server only).
  if (/^[A-Za-z0-9_-]+$/.test(file))
    await fetch(`/__ai-masks/${file}`, { method: "POST", body: JSON.stringify(r) }).catch(() => undefined);
  shipped.set(file, Promise.resolve(r));
}

/** Works through the queue one photo at a time, off the main thread, never in parallel. */
async function pump() {
  if (running) return;
  running = true;
  try {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        await run(job);
      } catch (e) {
        jobs.delete(job.file);
        job.reject(e as Error);
      }
      // Let the page breathe between photos.
      await new Promise((r) => setTimeout(r, 50));
    }
  } finally {
    running = false;
  }
}

function settleFromSaved(job: Job, hit: AnalyzeResult) {
  if (job.settled) return;
  job.settled = true;
  const i = queue.indexOf(job);
  if (i >= 0) queue.splice(i, 1);
  publish(job, { ...hit, done: true });
  job.resolve(hit);
}

/**
 * A photo the user is looking at never waits in the queue for masks that are
 * already saved: its saved result is loaded straight away, alongside whatever
 * model run is in progress for another photo. Only photos with nothing saved
 * wait their turn for the models.
 */
function lookupSaved(job: Job) {
  if (job.looked || job.settled) return;
  job.looked = true;
  void cachedAnalysis(job.src).then(
    (hit) => hit && settleFromSaved(job, hit),
    () => undefined,
  );
}

function enqueue(src: string, front: boolean, prefetch: boolean): Job {
  const file = photoFileKey(src);
  let job = jobs.get(file);
  if (job) {
    if (!prefetch) {
      job.prefetch = false;
      lookupSaved(job);
    }
    // The photo on screen jumps the queue.
    if (front) {
      const i = queue.indexOf(job);
      if (i > 0) {
        queue.splice(i, 1);
        queue.unshift(job);
      }
    }
    return job;
  }
  let resolve!: Job["resolve"], reject!: Job["reject"];
  const promise = new Promise<AnalyzeResult>((res, rej) => ((resolve = res), (reject = rej)));
  promise.catch(() => undefined);
  job = { src, file, partial: {}, listeners: new Set(), promise, resolve, reject, prefetch };
  jobs.set(file, job);
  if (front) queue.unshift(job);
  else queue.push(job);
  if (!prefetch) lookupSaved(job);
  void pump();
  return job;
}

/**
 * Subject / Background / Sky / Landscape / People for the photo — computed once,
 * kept forever. `onProgress` gets each stage as soon as it's ready.
 */
export function analyzePhoto(src: string, onProgress?: (p: AnalysisProgress) => void): Promise<AnalyzeResult> {
  const job = enqueue(src, true, false);
  if (onProgress) {
    job.listeners.add(onProgress);
    if (Object.keys(job.partial).length) onProgress(job.partial);
    void job.promise.finally(() => job.listeners.delete(onProgress));
  }
  return job.promise;
}

/** Queues photos (e.g. a freshly imported album) to be analysed in the background. */
export function prefetchAnalyses(srcs: string[]) {
  for (const s of srcs) if (s) enqueue(s, false, true);
}

/** MobileSAM on a box (normalized photo coords), plus painted points for brush select. */
export function segmentObject(src: string, box: [number, number, number, number], points?: [number, number][]) {
  return call<AiMaskOut>({ type: "object", src, box, points });
}

/** Loads the object model and encodes the photo now, so the first box select is instant. */
export function warmObjectModel(src: string) {
  call({ type: "warm", src }).catch(() => undefined);
}
