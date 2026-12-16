import { useSyncExternalStore } from "react";
import type { AlbumHistory } from "./album-history";

// One slider value being previewed outside the album history (speed edit
// keys). Writing to history re-renders the whole album (~150 ms a step), so
// while a key is held only the loupe photo reads this; history gets the final
// value on release, as one step.

type Preview = { image: number; key: string; value: number } | null;

let preview: Preview = null;
const listeners = new Set<() => void>();

export function setLivePreview(next: Preview) {
  preview = next;
  listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** The value being previewed right now (or null). */
export const useLivePreview = () => useSyncExternalStore(subscribe, () => preview);

/** `history`, with the previewed value (if it is on `image`) laid over it. */
export function useHistoryWithPreview(
  history: AlbumHistory | null,
  image: number,
): AlbumHistory | null {
  const p = useSyncExternalStore(subscribe, () => preview);
  if (!history || !p || p.image !== image) return history;
  return {
    ...history,
    getValue: (img: number, key: string) =>
      img === p.image && key === p.key ? p.value : history.getValue(img, key),
  };
}
