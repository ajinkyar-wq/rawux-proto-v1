import { toolOfKey } from "./history/edit-state";
import type { AlbumHistory, Tool } from "./history/album-history";

const RETOUCH_TOOLS: Tool[] = ["retouch", "background", "patch"];

/** Edit & Retouch: whether a photo has edits (Edit / Crop / Mask) and retouching (Retouch / Background / Object Removal) stored. */
export function editStatusOf(history: AlbumHistory | null, id: number) {
  let edited = false;
  let retouched = false;
  for (const key of history?.imageKeys(id) ?? []) {
    const tool = toolOfKey(key);
    if (!tool) continue;
    if (RETOUCH_TOOLS.includes(tool)) retouched = true;
    else edited = true;
  }
  return { edited, retouched };
}

const NONE = { edited: false, retouched: false };

/**
 * Edit / retouch status of every photo, in one pass over the stored values.
 * (Asking per photo scanned the whole album once per thumbnail, every render.)
 * Pass `history.values` and memoise on it, so it only reruns when edits change.
 */
export function editStatusMap(values: Record<string, unknown> | undefined) {
  const map = new Map<number, { edited: boolean; retouched: boolean }>();
  if (!values) return map;
  for (const k of Object.keys(values)) {
    const bar = k.indexOf("|");
    if (bar < 0) continue;
    const tool = toolOfKey(k.slice(bar + 1));
    if (!tool) continue;
    const id = Number(k.slice(0, bar));
    const s = map.get(id) ?? { edited: false, retouched: false };
    if (RETOUCH_TOOLS.includes(tool)) s.retouched = true;
    else s.edited = true;
    map.set(id, s);
  }
  return map;
}
export const statusIn = (map: Map<number, { edited: boolean; retouched: boolean }>, id: number) =>
  map.get(id) ?? NONE;

/** Bandaid (Figma "Bandaid-Custom"): a single plaster, unlike Phosphor's crossed pair. */
export function BandaidIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className}>
      <path d="M8.83325 8.00651V8C8.83325 7.72386 9.05711 7.5 9.33325 7.5C9.60939 7.5 9.83325 7.72386 9.83325 8V8.00651C9.83325 8.28265 9.60939 8.50651 9.33325 8.50651C9.05711 8.50651 8.83325 8.28265 8.83325 8.00651Z" />
      <path d="M6.16675 8.00651V8C6.16675 7.72386 6.39061 7.5 6.66675 7.5C6.94289 7.5 7.16675 7.72386 7.16675 8V8.00651C7.16675 8.28265 6.94289 8.50651 6.66675 8.50651C6.39061 8.50651 6.16675 8.28265 6.16675 8.00651Z" />
      <path d="M7.5 6.67314V6.66663C7.5 6.39048 7.72386 6.16663 8 6.16663C8.27614 6.16663 8.5 6.39048 8.5 6.66663V6.67314C8.5 6.94928 8.27614 7.17314 8 7.17314C7.72386 7.17314 7.5 6.94928 7.5 6.67314Z" />
      <path d="M7.5 9.33988V9.33337C7.5 9.05723 7.72386 8.83337 8 8.83337C8.27614 8.83337 8.5 9.05723 8.5 9.33337V9.33988C8.5 9.61603 8.27614 9.83988 8 9.83988C7.72386 9.83988 7.5 9.61603 7.5 9.33988Z" />
      <path d="M13.4668 5.33305C13.4667 4.59075 13.1713 3.87884 12.6465 3.35388C12.1214 2.82881 11.4086 2.53357 10.666 2.53357C9.92358 2.53366 9.21184 2.82889 8.68685 3.35388L3.35352 8.68722C2.82853 9.2122 2.5333 9.92395 2.5332 10.6664C2.5332 11.4089 2.82845 12.1218 3.35352 12.6469C3.87847 13.1717 4.59039 13.4671 5.33268 13.4672C6.07524 13.4672 6.78808 13.1719 7.31315 12.6469L12.6465 7.31352C13.1716 6.78845 13.4668 6.07561 13.4668 5.33305ZM14.4668 5.33305C14.4668 6.34083 14.0661 7.30794 13.3535 8.02055L8.02018 13.3539C7.30758 14.0665 6.34046 14.4672 5.33268 14.4672C4.32517 14.4671 3.35898 14.0662 2.64648 13.3539C1.93388 12.6413 1.5332 11.6742 1.5332 10.6664C1.5333 9.65873 1.93396 8.69271 2.64648 7.98018L7.97982 2.64685C8.69234 1.93433 9.65836 1.53366 10.666 1.53357C11.6738 1.53357 12.6409 1.93424 13.3535 2.64685C14.0659 3.35935 14.4667 4.32554 14.4668 5.33305Z" />
    </svg>
  );
}
