import { useEffect } from "react";
import { CaretDown } from "@phosphor-icons/react";
import {
  openRetouchChooser,
  RETOUCH_VERSIONS,
  setRetouchVersion,
  useRetouchChooserOpen,
  useRetouchVersion,
  type RetouchVersion,
} from "./retouch-version";

/** Prototype version chooser for Retouch, like Masking's: a blocking overlay
 *  over the photo each time Retouch opens, and again from the "Version N"
 *  button on the canvas. The current version is highlighted. */
export function RetouchVersionSelector() {
  const version = useRetouchVersion();
  const open = useRetouchChooserOpen();
  // Opens with Retouch (this mounts with it), closes when it's put away.
  useEffect(() => {
    openRetouchChooser(true);
    return () => openRetouchChooser(false);
  }, []);
  if (!open) {
    return (
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => openRetouchChooser(true)}
        className="absolute left-1/2 top-3 z-30 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#1a1a1a] px-3 text-[12px] font-medium text-neutral-300 shadow-xl shadow-black/40 hover:text-white"
      >
        {RETOUCH_VERSIONS.find((v) => v.id === version)?.label}
        <CaretDown size={10} weight="bold" className="text-neutral-500" />
      </button>
    );
  }
  const pick = (v: RetouchVersion) => {
    setRetouchVersion(v);
    openRetouchChooser(false);
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Choose retouching version"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
    >
      <div className="flex w-[400px] max-w-[calc(100%-24px)] flex-col gap-4 rounded-lg border border-white/[0.08] bg-[#1a1a1a] p-5 shadow-2xl shadow-black/50">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
          Choose retouching version
        </span>
        <div className="grid grid-cols-2 gap-2">
          {RETOUCH_VERSIONS.map((v) => (
            <button
              key={v.id}
              type="button"
              autoFocus={version === v.id}
              onClick={() => pick(v.id)}
              className={`flex flex-col items-start gap-1.5 rounded-[4px] border p-3 text-left transition-colors ${
                version === v.id
                  ? "border-[#5e5e5e] bg-white/10 text-white"
                  : "border-transparent bg-white/[0.04] text-neutral-300 hover:bg-white/[0.08] hover:text-white"
              }`}
            >
              <span className="text-[13px] font-medium">{v.label}</span>
              <span className="text-[11px] leading-4 text-neutral-400">{v.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
