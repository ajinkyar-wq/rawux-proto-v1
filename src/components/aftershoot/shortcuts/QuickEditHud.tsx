import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SliderHistoryContext, SliderScopeContext } from "../history/album-history";
import { SliderRow } from "../loupe/slider-primitives";
import { SPEED_SLIDERS, useSpeedHold } from "./useSpeedEdit";

/**
 * Speed edit on the canvas: while a speed edit key is held, the Edit panel's
 * own slider row for it floats at the bottom of the photo, just above the
 * filmstrip. It is the same SliderRow, on the same image and history key, so
 * it moves with the panel's row (both read the live preview) and shows the
 * same focused state.
 *
 * Portalled into the canvas ([data-quick-edit-hud-host="canvas"] in Loupe,
 * the album's anchor elsewhere). Reads the held key's store, so a hold
 * re-renders only this and the panel's rows, not the album.
 */
export function SpeedEditHud() {
  const { activeId, image, editing } = useSpeedHold();
  const visible = !!activeId && editing;

  // Keep the last slider for one fade-out pass after the key is released.
  const last = useRef<{ id: string; image: number } | null>(null);
  if (activeId) last.current = { id: activeId, image };
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setHost(
      document.querySelector<HTMLElement>('[data-quick-edit-hud-host="canvas"]') ??
        document.querySelector<HTMLElement>("[data-quick-edit-hud-host]"),
    );
  }, [visible]);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    const t = window.setTimeout(() => setMounted(false), 180);
    return () => window.clearTimeout(t);
  }, [visible]);

  const shown = last.current;
  if (!mounted || !shown || !host) return null;
  const s = SPEED_SLIDERS[shown.id];

  return createPortal(
    <div className="pointer-events-none absolute inset-x-0 bottom-[12px] z-[30] flex justify-center px-[16px]">
      <div
        className={`w-[312px] rounded-[8px] bg-[#1c1c1c]/92 px-[12px] py-[8px] shadow-[0_4px_16px_rgba(0,0,0,0.5)] backdrop-blur-[12px] transition-[opacity,transform] duration-150 ease-out ${
          visible ? "translate-y-0 opacity-100" : "translate-y-[6px] opacity-0"
        }`}
      >
        <SliderHistoryContext.Provider value={{ image: shown.image, tool: "edit" }}>
          <SliderScopeContext.Provider value={s.scope}>
            <SliderRow
              label={s.label}
              gradient={s.gradient}
              initial={s.initial}
              asShot={s.asShot}
              max={s.max}
            />
          </SliderScopeContext.Provider>
        </SliderHistoryContext.Provider>
      </div>
    </div>,
    host,
  );
}
