import { useState } from "react";
import { Eye, EyeSlash, PaintBrush, PlusCircle, SelectionInverse } from "@phosphor-icons/react";
import { Checkbox } from "../primitives";
import { IconTooltip } from "../IconTooltip";
import { SliderRow } from "./slider-primitives";
import { Section } from "./EditPanel";
import { maskSelection, useActiveMask, type MaskEntryId } from "./mask-selection";

const MASKS: { id: MaskEntryId; label: string }[] = [
  { id: "brush", label: "Brush Mask" },
  { id: "subject", label: "Subject Mask" },
  { id: "background", label: "Background Mask" },
];

export function MaskingPanel() {
  const [showOverlay, setShowOverlay] = useState(true);

  return (
    <div className="flex flex-col gap-3">
      <MasksList />

      <label className="flex cursor-pointer items-center gap-2 pb-1 text-[12px] text-neutral-200">
        <Checkbox checked={showOverlay} onChange={setShowOverlay} />
        Show Overlay
      </label>

      <Section title="White Balance">
        <SliderRow label="Temperature" gradient="temperature" initial={70} max={10000} />
        <SliderRow label="Tint" gradient="tint" />
      </Section>

      <Section title="Light">
        <SliderRow label="Exposure" />
        <SliderRow label="Contrast" />
        <SliderRow label="Highlights" />
        <SliderRow label="Shadows" />
        <SliderRow label="Whites" />
        <SliderRow label="Blacks" />
      </Section>

      <Section title="Presence">
        <SliderRow label="Texture" />
        <SliderRow label="Clarity" />
        <SliderRow label="Dehaze" />
        <SliderRow label="Vibrance" gradient="rainbow" />
        <SliderRow label="Saturation" gradient="rainbow" />
      </Section>
    </div>
  );
}

/* ---------------- MASKS list ---------------- */

function MasksList() {
  const activeMask = useActiveMask();
  return (
    <section className="flex flex-col gap-3">
      <div className="flex h-6 items-center justify-between">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
          Masks
        </span>
        <IconTooltip label="Add mask">
          <button
            type="button"
            className="rounded p-0.5 text-neutral-400 hover:bg-white/5 hover:text-white"
          >
            <PlusCircle size={16} weight="light" />
          </button>
        </IconTooltip>
      </div>

      <div className="flex flex-col gap-2">
        {MASKS.map((m) => (
          <MaskRow
            key={m.id}
            id={m.id}
            label={m.label}
            active={activeMask === m.id}
            onSelect={() => maskSelection.set(m.id)}
          />
        ))}
      </div>
    </section>
  );
}

function MaskRow({
  id,
  label,
  active,
  onSelect,
}: {
  id: MaskEntryId;
  label: string;
  active: boolean;
  onSelect: () => void;
}) {
  const [inverted, setInverted] = useState(false);
  const [hidden, setHidden] = useState(false);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={active}
      onClick={onSelect}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelect()}
      className={`-mx-1.5 flex cursor-pointer items-center gap-3 rounded px-1.5 py-1 ${
        active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
      }`}
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-black">
        {id === "brush" ? (
          <PaintBrush size={18} weight="light" className="text-white/70" />
        ) : (
          <div className="h-4 w-5 rounded-t-full bg-white/70" />
        )}
      </div>
      <span className="flex-1 text-[12px] text-white">{label}</span>
      <IconTooltip label={inverted ? "Un-invert mask" : "Invert mask"}>
        <button
          type="button"
          aria-pressed={inverted}
          onClick={(e) => {
            e.stopPropagation();
            setInverted((v) => !v);
          }}
          className={`rounded p-0.5 hover:bg-white/5 hover:text-white ${
            inverted ? "bg-white/[0.08] text-white" : "text-neutral-500"
          }`}
        >
          <SelectionInverse size={16} weight="light" />
        </button>
      </IconTooltip>
      <IconTooltip label={hidden ? "Show mask" : "Hide mask"}>
        <button
          type="button"
          aria-pressed={hidden}
          onClick={(e) => {
            e.stopPropagation();
            setHidden((v) => !v);
          }}
          className="rounded p-0.5 text-neutral-500 hover:bg-white/5 hover:text-white"
        >
          {hidden ? <EyeSlash size={16} weight="light" /> : <Eye size={16} weight="light" />}
        </button>
      </IconTooltip>
    </div>
  );
}
