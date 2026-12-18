import { useEffect, useRef, useSyncExternalStore } from "react";
import { sliderDisplay, sliderKey, sliderOp, type AlbumHistory } from "../history/album-history";
import type { ViewMode } from "../Toolbar";
import type { Gradient } from "../loupe/slider-primitives";
import { useKeyDispatcher } from "./useKeyDispatcher";
import { setLivePreview } from "../history/live-preview";
import type { ShortcutMode } from "./useShortcutMode";

/**
 * Speed edit keys, as in the locked Export push prototype (Delayed Hold):
 * hold a slider's key to quick-edit that slider, release to finish.
 *
 * While the key is held:
 *   - trackpad / mouse wheel (either axis) adjusts the value;
 *   - ↑ / ↓ nudge it (⇧ = 5×);
 *   - Space resets it to default.
 * A HUD over the image mirrors the slider once something actually moves.
 *
 * Works from ANY screen (Grid, Loupe, Survey; Cull or Enhance), not only with
 * the Edit panel open. It edits the current image, writing to the same album
 * history keys the loupe Edit panel reads, so the panel shows the new value and
 * each hold is one Undo step.
 */

/** The speed-edit sliders: ids match the Keyboard Shortcuts modal's bindings. */
export const SPEED_SLIDERS: Record<
  string,
  { label: string; scope: string; initial: number; max?: number; gradient?: Gradient; asShot?: number }
> = {
  // Same defaults as the Edit panel's rows (EditPanel.tsx), so a slider starts
  // where the panel shows it.
  temperature: {
    label: "Temperature",
    scope: "White Balance",
    initial: 50,
    asShot: 50,
    max: 10000,
    gradient: "temperature",
  },
  tint: { label: "Tint", scope: "White Balance", initial: 55, asShot: 55, gradient: "tint" },
  exposure: { label: "Exposure", scope: "Light", initial: 50 },
  contrast: { label: "Contrast", scope: "Light", initial: 50 },
  highlights: { label: "Highlights", scope: "Light", initial: 50 },
  shadows: { label: "Shadows", scope: "Light", initial: 50 },
  whites: { label: "Whites", scope: "Light", initial: 50 },
  blacks: { label: "Blacks", scope: "Light", initial: 50 },
  texture: { label: "Texture", scope: "Presence", initial: 50 },
  clarity: { label: "Clarity", scope: "Presence", initial: 50 },
  dehaze: { label: "Dehaze", scope: "Presence", initial: 50 },
  vibrance: { label: "Vibrance", scope: "Presence", initial: 50, gradient: "rainbow" },
  saturation: { label: "Saturation", scope: "Presence", initial: 50, gradient: "rainbow" },
};

const TOOL = "edit" as const;
const keyOf = (id: string) => sliderKey(TOOL, SPEED_SLIDERS[id].scope, SPEED_SLIDERS[id].label);
const clamp = (v: number) => Math.max(0, Math.min(100, v));
/** Slider position (0–100) -> the number the panel and HUD show. */
const displayOf = (id: string, pos: number) =>
  Number(sliderDisplay(pos, SPEED_SLIDERS[id].max ?? 100).replace("+", ""));

/**
 * The held key's state, outside React: a hold or a wheel tick re-renders only
 * the HUD and the Edit panel rows that read it, not the whole album (which
 * took ~150 ms a render).
 */
export type SpeedHold = { activeId: string | null; image: number; editing: boolean; value: number };
let hold: SpeedHold = { activeId: null, image: 0, editing: false, value: 0 };
const holdListeners = new Set<() => void>();
function setHold(patch: Partial<SpeedHold>) {
  const next = { ...hold, ...patch };
  if (
    next.activeId === hold.activeId &&
    next.image === hold.image &&
    next.editing === hold.editing &&
    next.value === hold.value
  )
    return;
  hold = next;
  holdListeners.forEach((fn) => fn());
}
function subscribeHold(fn: () => void) {
  holdListeners.add(fn);
  return () => {
    holdListeners.delete(fn);
  };
}
export const useSpeedHold = () => useSyncExternalStore(subscribeHold, () => hold);
/** True while a speed edit key is held: the album's other plain keys wait. */
export const isSpeedEditHolding = () => hold.activeId !== null;

/** HUD range and default for a slider, on the panel's readout scale. */
export function speedHudRange(id: string) {
  const s = SPEED_SLIDERS[id];
  const wide = !!s.max && s.max !== 100;
  return { min: wide ? 0 : -100, max: wide ? s.max! : 100, defaultValue: displayOf(id, s.initial) };
}

/** The slider being speed-edited, so the Edit panel can highlight its row. */
const TARGETS = Object.fromEntries(
  Object.entries(SPEED_SLIDERS).map(([id, s]) => [id, { scope: s.scope, label: s.label }]),
);
export function useSpeedEditTarget(): { scope: string; label: string } | null {
  const id = useSyncExternalStore(subscribeHold, () => hold.activeId);
  return id ? TARGETS[id] : null;
}

export function useSpeedEdit({
  history,
  image,
  view,
  enabled,
  shortcutMode,
  lookupSliderForKey,
}: {
  history: AlbumHistory;
  /** The current image (Loupe / Survey) or the primary grid selection. */
  image: number;
  view: ViewMode;
  /** Off while a modal is open. */
  enabled: boolean;
  shortcutMode: ShortcutMode;
  lookupSliderForKey: (key: string) => string | null;
}) {

  // Latest state for the window listeners registered once.
  const live = useRef({ history, image, view });
  live.current = { history, image, view };
  const activeRef = useRef<string | null>(null);
  // Value when the hold started (undefined = slider was at default).
  const startRef = useRef<{ stored: number | undefined; pos: number; image: number } | null>(null);
  const wheelAccum = useRef(0);
  // The held slider's position right now. The album history only catches up
  // on the next frame, so steps must build on this, not on history (reading
  // history dropped every step but one per frame: the slider crawled).
  const posRef = useRef(0);

  const valueOf = (id: string, img = live.current.image) =>
    live.current.history.getValue(img, keyOf(id)) ?? SPEED_SLIDERS[id].initial;

  const setValue = (next: number) => {
    const id = activeRef.current;
    const start = startRef.current;
    if (!id || !start) return;
    // Armed by the key; the HUD shows from the first real adjustment.
    const v = clamp(next);
    if (v === posRef.current) {
      setHold({ editing: true });
      return;
    }
    posRef.current = v;
    setHold({ editing: true, value: displayOf(id, v) });
    // Only the loupe photo redraws while held; history gets it on release.
    setLivePreview({ image: start.image, key: keyOf(id), value: v });
  };

  const enter = (id: string) => {
    if (!SPEED_SLIDERS[id]) return;
    const { history: h, image: img } = live.current;
    activeRef.current = id;
    startRef.current = { stored: h.getValue(img, keyOf(id)), pos: valueOf(id, img), image: img };
    posRef.current = startRef.current.pos;
    wheelAccum.current = 0;
    setHold({ activeId: id, image: img, editing: false, value: displayOf(id, posRef.current) });
  };

  // Release: one history step for the whole hold (if anything changed).
  const exit = () => {
    const id = activeRef.current;
    const start = startRef.current;
    activeRef.current = null;
    startRef.current = null;
    setHold({ activeId: null, editing: false });
    if (!id || !start) return;
    const end = posRef.current;
    if (Math.round(end) === Math.round(start.pos)) {
      setLivePreview(null);
      return;
    }
    const s = SPEED_SLIDERS[id];
    live.current.history.record({
      kind: "change",
      op: sliderOp(s.scope, s.label),
      value: sliderDisplay(end, s.max ?? 100),
      view: live.current.view,
      tool: TOOL,
      images: [start.image],
      effects: [{ image: start.image, key: keyOf(id), prev: start.stored, next: end }],
    });
    // Same tick as the record: the photo swaps preview for history in one render.
    setLivePreview(null);
  };

  // A modal opening mid-hold ends the hold.
  useEffect(() => {
    if (!enabled && activeRef.current) exit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useKeyDispatcher({
    speedEditEnabled: enabled,
    allowOverlap: shortcutMode === "speedToggle",
    holdForSlider: shortcutMode === "hold",
    lookupSpeedEdit: lookupSliderForKey,
    enterSpeedEdit: enter,
    exitSpeedEdit: exit,
  });

  // While held: arrows / Space / wheel drive the slider. Capture phase so the
  // album's own keys (and page scroll) don't also react.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const id = activeRef.current;
      if (!id) return;
      if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        e.stopPropagation();
        setValue(SPEED_SLIDERS[id].initial);
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        const step = e.shiftKey ? 5 : 1;
        setValue(posRef.current + (e.key === "ArrowUp" ? step : -step));
      }
    };
    const onWheel = (e: WheelEvent) => {
      const id = activeRef.current;
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      // Whichever axis dominates drives the value; up / right adds.
      const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? -e.deltaY : -e.deltaX;
      wheelAccum.current += raw * (100 / 300);
      const delta = Math.trunc(wheelAccum.current);
      if (delta === 0) return;
      wheelAccum.current -= delta;
      setValue(posRef.current + delta);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("wheel", onWheel, { capture: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hold state lives in the store above (useSpeedHold / useSpeedEditTarget).
}
