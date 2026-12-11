import { useState } from "react";
import { useCullStore } from "@/features/import/store/useCullStore";
import cameraIcon from "@/assets/tether/camera-empty.svg";

// A tethered album before its first capture (Figma "Empty state/Full Screen",
// Tethering 1:12620): the canvas waits for a shot; no filmstrip or bottom bar.
export function TetherEmptyState() {
  return (
    <div className="flex min-h-0 flex-1 select-none flex-col items-center justify-center gap-2 rounded-lg bg-[#111] p-5">
      <div className="flex w-full flex-col items-center gap-4">
        <img src={cameraIcon} alt="" className="size-12" draggable={false} />
        <div className="flex w-full flex-col gap-1 text-center">
          <p className="text-[16px] font-semibold leading-5 text-[#e2e2e2]">
            Waiting for your first shot
          </p>
          <p className="text-[13px] leading-4 text-[#ababab]">
            Press your camera shutter or click Capture
          </p>
        </div>
      </div>
    </div>
  );
}

// Floating shutter over a tethered album's canvas: see-through until hovered,
// then solid. Each click captures a frame (one photo, or a CR3 + JPG pair with
// RAW + JPEG import on) with a quick flash.
export function CaptureButton() {
  const capture = useCullStore((s) => s.captureTether);
  const [flash, setFlash] = useState(0);
  return (
    <>
      {flash > 0 && (
        <div
          key={flash}
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 animate-[tether-flash_300ms_ease-out_forwards] bg-white"
        />
      )}
      <button
        type="button"
        aria-label="Capture"
        title="Capture"
        onClick={() => {
          capture();
          setFlash((n) => n + 1);
        }}
        className="group absolute bottom-4 left-1/2 z-30 flex size-11 -translate-x-1/2 items-center justify-center rounded-full border-2 border-white/30 opacity-40 transition-opacity duration-150 hover:opacity-100 focus-visible:opacity-100 active:scale-95"
      >
        <span className="size-[34px] rounded-full bg-white group-active:bg-white/75" />
      </button>
      <style>{`@keyframes tether-flash { from { opacity: .6 } to { opacity: 0 } }`}</style>
    </>
  );
}
