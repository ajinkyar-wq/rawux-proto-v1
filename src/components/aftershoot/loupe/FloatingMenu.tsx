import { useEffect, useRef, type ReactNode } from "react";

// Small fixed-position menu (Masking's Add menu, mask / removal row right-click,
// Add / Subtract component pickers). Closes on outside click or Esc.

export type MenuItem = { label: string; onClick: () => void; icon?: ReactNode; heading?: boolean };

export function FloatingMenu({
  at,
  items,
  onClose,
}: {
  at: { x: number; y: number };
  items: MenuItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      className="fixed z-50 flex min-w-[160px] flex-col rounded-md border border-white/10 bg-[#1f1f1f] py-1 shadow-xl"
      style={{ left: at.x, top: at.y }}
    >
      {items.map((it, i) =>
        it.heading ? (
          <div
            key={`h-${it.label}`}
            className={`px-3 pb-1 pt-1.5 text-[11px] text-neutral-500 ${i > 0 ? "mt-1 border-t border-white/10" : ""}`}
          >
            {it.label}
          </div>
        ) : (
          <button
            key={it.label}
            type="button"
            onClick={() => {
              onClose();
              it.onClick();
            }}
            className="flex items-center gap-2 px-3 py-1.5 text-left text-[12px] text-neutral-200 hover:bg-white/[0.07]"
          >
            {it.icon && <span className="text-neutral-400">{it.icon}</span>}
            {it.label}
          </button>
        ),
      )}
    </div>
  );
}
