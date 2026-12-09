import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CaretDown,
  Cloud,
  CircleHalf,
  BoundingBox,
  Cube,
  Eye,
  EyeSlash,
  Eraser,
  Gradient,
  Mountains,
  PaintBrush,
  Palette,
  PlusCircle,
  SelectionInverse,
  Stack,
  Sun,
  User,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import { Checkbox } from "../primitives";
import { IconTooltip } from "../IconTooltip";
import { SliderHistoryContext, SliderScopeContext } from "../history/album-history";
import { SliderRow } from "./slider-primitives";
import { Section } from "./EditPanel";
import {
  aiMasksOf,
  aiPending,
  brushArmed,
  cancelTool,
  commitPeople,
  commitLandscape,
  landOf,
  openPeople,
  type AiMaskItem,
  createAiMask,
  MASK_SLIDERS,
  maskActions,
  maskScope,
  maskUrl,
  nextName,
  peopleOf,
  selected,
  startTool,
  TOOL_LABEL,
  useMaskStore,
  type Component,
  type Mask,
  type Mode,
  type ToolKind,
} from "./mask-store";
import { maskImageStyle } from "./MaskLayer";

// Masking panel. Same building blocks and look as the rest of the loupe panels
// (Section, SliderRow, Checkbox, the Masks list rows); the masks themselves come
// from mask-store (AI masks, gradients, brush, Add / Subtract / Intersect).

const ICON: Record<ToolKind, ReactNode> = {
  subject: <User size={16} weight="light" />,
  sky: <Cloud size={16} weight="light" />,
  landscape: <Mountains size={16} weight="light" />,
  background: <SelectionInverse size={16} weight="light" />,
  object: <Cube size={16} weight="light" />,
  people: <UsersThree size={16} weight="light" />,
  brush: <PaintBrush size={16} weight="light" />,
  linear: <Gradient size={16} weight="light" />,
  radial: <CircleHalf size={16} weight="light" />,
  color: <Palette size={16} weight="light" />,
  luminance: <Sun size={16} weight="light" />,
  depth: <Stack size={16} weight="light" />,
};

export function MaskingPanel() {
  const { ui, masks } = useMaskStore();
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const ai = aiMasksOf();
  const sel = selected();
  // A tool picked for a new mask shows its row right away (Lightroom), before
  // anything is painted / dragged / detected. Pickers show their own UI.
  const pendingNew = !!ui.tool && ui.tool.target === "new" && !ui.peoplePicker && !ui.landPicker;

  return (
    <div className="flex flex-col gap-3">
      <section className="flex flex-col gap-3">
        <div className="flex h-6 items-center justify-between">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-neutral-300">
            Masks
          </span>
          {masks.length > 0 && (
            <IconTooltip label="Add mask">
              <button
                type="button"
                // Keep the menu's outside-click from closing it before this toggles it.
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setAddMenu(addMenu ? null : { x: r.right - 180, y: r.bottom + 4 });
                }}
                className={`rounded p-0.5 hover:bg-white/5 hover:text-white ${
                  addMenu ? "text-white" : "text-neutral-400"
                }`}
              >
                <PlusCircle size={16} weight="light" />
              </button>
            </IconTooltip>
          )}
        </div>

        {masks.length === 0 && !ui.tool && !ui.peoplePicker && !ui.landPicker && <MaskTiles onPicked={() => undefined} />}

        {addMenu && (
          <FloatingMenu
            at={addMenu}
            onClose={() => setAddMenu(null)}
            items={[
              ...(["subject", "people", "landscape"] as const).flatMap((g) => {
                const items = (ai ?? []).filter((m) => m.group === g);
                if (!items.length) return [];
                return [
                  { label: GROUP_LABEL[g], heading: true, onClick: () => undefined },
                  ...items.map((m) => ({ label: m.label, icon: ICON[m.kind], onClick: () => pickAi(m) })),
                ];
              }),
              { label: "Tools", heading: true, onClick: () => undefined },
              ...MANUAL_TILES.map((t) => ({
                label: t.label,
                icon: ICON[t.kind],
                onClick: () => void startTool(t.kind, "add", "new"),
              })),
            ]}
          />
        )}

        {ui.peoplePicker && <PeoplePicker />}
        {ui.landPicker && <LandscapePicker />}

        {(masks.length > 0 || pendingNew) && (
          <div className="flex flex-col gap-2">
            {masks.map((m) => (
              <MaskRow key={m.id} mask={m} active={!pendingNew && ui.selMask === m.id} />
            ))}
            {pendingNew && <PendingMaskRow />}
          </div>
        )}
      </section>

      {masks.length > 0 && (
        <label className="flex cursor-pointer items-center gap-2 pb-1 text-[12px] text-neutral-200">
          <Checkbox checked={ui.overlay.show} onChange={(v) => maskActions.overlay({ show: v })} />
          Show Overlay
        </label>
      )}

      <ToolOptions comp={sel.comp} maskId={sel.mask?.id ?? null} />

      {/* While a new mask is pending, the old one's sliders would edit the wrong mask. */}
      {sel.mask && !pendingNew && <MaskSliders key={sel.mask.id} mask={sel.mask} />}
    </div>
  );
}

/* ------------------------------------------------- tiles (create a mask) */

const MANUAL_TILES: { kind: ToolKind; label: string; icon: ReactNode }[] = [
  { kind: "object", label: "Object", icon: <Cube size={20} weight="light" /> },
  { kind: "linear", label: "Linear", icon: <Gradient size={20} weight="light" /> },
  { kind: "radial", label: "Radial", icon: <CircleHalf size={20} weight="light" /> },
  { kind: "brush", label: "Brush tool", icon: <PaintBrush size={20} weight="light" /> },
];

const tileBox =
  "relative flex h-[54px] w-full items-center justify-center overflow-hidden rounded-[4px] bg-white/[0.06] text-neutral-400 transition-colors group-hover:bg-white/[0.1] group-hover:text-white";
const tileLabel = "w-full truncate text-center text-[12px] text-neutral-300 group-hover:text-white";

const GROUP_LABEL = { subject: "Subject", people: "People", landscape: "Landscape" } as const;

/** Subject / Sky / Background / a landscape category make a mask right away; a person opens its parts. */
function pickAi(m: AiMaskItem) {
  if (m.group === "people" && m.personId) openPeople(m.personId, "add", "new");
  else createAiMask(m.kind, m.ref, m.label);
}

function AiTile({ m, src }: { m: AiMaskItem; src: string }) {
  const { ui } = useMaskStore();
  // The photo's own shape (from the image itself — the shared aspect can be
  // another photo's), so the whole photo always fits inside the tile.
  const [ar, setAr] = useState<number | null>(null);
  const aspect = ar ?? ui.aspect;
  return (
    <button type="button" onClick={() => pickAi(m)} className="group flex min-w-0 flex-col items-center gap-1.5">
      <span className={`${tileBox} bg-black`}>
        {src && (
          // Whole photo, uncropped, so the mask lines up with it exactly.
          <span
            className="relative block"
            // Fit, never fill: as wide as the tile allows without exceeding its 54px height.
            style={{ width: `min(100%, ${(54 * aspect).toFixed(1)}px)`, aspectRatio: aspect }}
          >
            {/* Outside the mask: dark + greyscale. Inside: full colour + overlay tint. */}
            <img
              src={src}
              alt=""
              draggable={false}
              onLoad={(e) => {
                const i = e.currentTarget;
                if (i.naturalWidth && i.naturalHeight) setAr(i.naturalWidth / i.naturalHeight);
              }}
              className="absolute inset-0 h-full w-full opacity-20 grayscale"
            />
            <img
              src={src}
              alt=""
              draggable={false}
              className="absolute inset-0 h-full w-full"
              style={maskImageStyle(`url("${m.url}")`)}
            />
            <span
              className="absolute inset-0"
              style={{ background: ui.overlay.color, opacity: 0.45, ...maskImageStyle(`url("${m.url}")`) }}
            />
          </span>
        )}
      </span>
      <span className={tileLabel}>{m.label}</span>
    </button>
  );
}

function LoadingTile({ label }: { label: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1.5">
      <span className={`${tileBox} animate-pulse`}>
        <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#ababab] border-t-transparent" />
      </span>
      <span className={`${tileLabel} text-neutral-500`}>{label}</span>
    </div>
  );
}

function MaskTiles({ onPicked }: { onPicked: () => void }) {
  const { ui } = useMaskStore();
  const ai = aiMasksOf() ?? [];
  // Each group shows up the moment its masks are ready.
  const pending = aiPending();
  const subject = ai.filter((m) => m.group === "subject");
  const people = ai.filter((m) => m.group === "people");
  const land = ai.filter((m) => m.group === "landscape");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-[12px] text-neutral-400">Subject</span>
        <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
          {pending.subject
            ? ["Subject", "Background"].map((l) => <LoadingTile key={l} label={l} />)
            : subject.map((m) => <AiTile key={m.ref} m={m} src={ui.src} />)}
          {pending.land && <LoadingTile label="Sky" />}
        </div>
      </div>
      {(pending.people || people.length > 0) && (
        <div className="flex flex-col gap-2">
          <span className="text-[12px] text-neutral-400">People</span>
          <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
            {pending.people ? <LoadingTile label="People" /> : people.map((m) => <AiTile key={m.ref} m={m} src={ui.src} />)}
          </div>
        </div>
      )}
      {(pending.land || land.length > 0) && (
        <div className="flex flex-col gap-2">
          <span className="text-[12px] text-neutral-400">Landscape</span>
          <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
            {pending.land ? <LoadingTile label="Landscape" /> : land.map((m) => <AiTile key={m.ref} m={m} src={ui.src} />)}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <span className="text-[12px] text-neutral-400">Tools</span>
        <div className="grid grid-cols-4 gap-x-2.5 gap-y-3">
          {MANUAL_TILES.map((t) => (
            <button
              key={t.kind}
              type="button"
              onClick={() => {
                void startTool(t.kind, "add", "new");
                onPicked();
              }}
              className="group flex min-w-0 flex-col items-center gap-1.5"
            >
              <span className={tileBox}>{t.icon}</span>
              <span className={tileLabel}>{t.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- people picker */

/** People / Landscape picker: the same checkbox list as the cull filters (32px
 *  rows, hover tint). Hovering a row previews its mask on the photo; rows only
 *  set it and leaving the whole list clears it, so moving row to row never
 *  flashes back to the ticked masks in between. */
function PickRow({
  label,
  checked,
  onToggle,
  hoverKey,
  indent = false,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  hoverKey?: string;
  indent?: boolean;
}) {
  const { ui } = useMaskStore();
  const hovered = !!hoverKey && ui.pickHover === hoverKey;
  return (
    <label
      onMouseEnter={hoverKey ? () => maskActions.pickHover(hoverKey) : undefined}
      className={`-mx-1.5 flex h-8 cursor-pointer items-center gap-2.5 rounded px-1.5 ${indent ? "pl-[34px]" : ""} ${
        hovered ? "bg-white/[0.06]" : "hover:bg-white/[0.03]"
      }`}
    >
      <Checkbox
        checked={checked}
        onChange={() => {
          onToggle();
          // After a click the photo shows the whole ticked selection (e.g. Entire
          // Person + Face Skin), not just this row; hovering another row previews again.
          maskActions.pickHover(null);
        }}
      />
      <span className={`text-[12px] ${indent ? "text-neutral-300" : "text-neutral-200"}`}>{label}</span>
    </label>
  );
}

function PickerList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col" onMouseLeave={() => maskActions.pickHover(null)}>
      <span className="pb-1 text-[11px] font-medium uppercase tracking-wider text-neutral-500">{title}</span>
      {children}
    </div>
  );
}

function PickerFooter({ canCreate, onCreate }: { canCreate: boolean; onCreate: () => void }) {
  const { ui } = useMaskStore();
  return (
    <div className="flex flex-col gap-3 border-t border-white/5 pt-3">
      {ui.tool?.target === "new" && (
        <PickRow
          label="Create separate masks"
          checked={ui.peopleSeparate}
          onToggle={() => maskActions.peopleSeparate(!ui.peopleSeparate)}
        />
      )}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={cancelTool}
          className="flex h-7 items-center rounded-md px-3 text-[12px] text-neutral-400 hover:bg-white/5 hover:text-white"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!canCreate}
          onClick={onCreate}
          className="flex h-7 items-center rounded-md bg-[#3b5bff] px-3 text-[12px] font-medium text-white hover:bg-[#4866ff] disabled:pointer-events-none disabled:opacity-40"
        >
          Create
        </button>
      </div>
    </div>
  );
}

function PeoplePicker() {
  const { ui } = useMaskStore();
  useEffect(() => () => maskActions.pickHover(null), []);
  const people = peopleOf().filter((p) => !ui.peopleOnly || p.id === ui.peopleOnly);
  return (
    <div className="flex flex-col gap-4">
      {people.length === 0 && <span className="text-[12px] text-neutral-400">No people detected</span>}
      {people.map((p) => (
        <PickerList key={p.id} title={p.name}>
          <PickRow
            label="Entire Person"
            hoverKey={p.id}
            checked={ui.peopleSel.includes(p.id)}
            onToggle={() => {
              // Entire Person and its parts are either/or: ticking it clears the parts.
              if (!ui.peopleSel.includes(p.id))
                for (const x of p.parts) if (ui.peopleSel.includes(`${p.id}:${x.key}`)) maskActions.togglePerson(`${p.id}:${x.key}`);
              maskActions.togglePerson(p.id);
            }}
          />
          {p.parts.length > 0 && <div className="my-1 ml-[28px] border-t border-white/[0.06]" />}
          {p.parts.map((x) => {
            const key = `${p.id}:${x.key}`;
            return (
              <PickRow
                key={key}
                indent
                label={x.label}
                hoverKey={key}
                checked={ui.peopleSel.includes(key)}
                onToggle={() => {
                  // Ticking a part unticks Entire Person.
                  if (!ui.peopleSel.includes(key) && ui.peopleSel.includes(p.id)) maskActions.togglePerson(p.id);
                  maskActions.togglePerson(key);
                }}
              />
            );
          })}
        </PickerList>
      ))}
      <PickerFooter canCreate={ui.peopleSel.length > 0} onCreate={() => commitPeople(ui.peopleSel)} />
    </div>
  );
}

function LandscapePicker() {
  const { ui } = useMaskStore();
  useEffect(() => () => maskActions.pickHover(null), []);
  const land = landOf();
  return (
    <div className="flex flex-col gap-4">
      <PickerList title="Landscape">
        {land.length === 0 && <span className="text-[12px] text-neutral-400">No landscape detected</span>}
        {land.map((x) => (
          <PickRow
            key={x.key}
            label={x.label}
            hoverKey={x.key}
            checked={ui.landSel.includes(x.key)}
            onToggle={() => maskActions.toggleLand(x.key)}
          />
        ))}
      </PickerList>
      <PickerFooter canCreate={ui.landSel.length > 0} onCreate={() => commitLandscape(ui.landSel)} />
    </div>
  );
}

/* ------------------------------------------------------------- mask rows */

// The photo's own shape, read from the image (the shared ui.aspect can be
// another photo's), so thumbnails fit the whole photo instead of filling.
const photoAspects = new Map<string, number>();
function usePhotoAspect() {
  const { ui } = useMaskStore();
  const [, bump] = useState(0);
  const known = ui.src ? photoAspects.get(ui.src) : undefined;
  useEffect(() => {
    if (!ui.src || photoAspects.has(ui.src)) return;
    const src = ui.src;
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth && img.naturalHeight) photoAspects.set(src, img.naturalWidth / img.naturalHeight);
      bump((n) => n + 1);
    };
    img.src = src;
  }, [ui.src]);
  return known ?? (ui.aspect || 1.5);
}

function Thumb({ mask, size }: { mask: Pick<Mask, "components" | "inverted">; size: number }) {
  const a = usePhotoAspect();
  return (
    <div
      className="flex shrink-0 items-center justify-center overflow-hidden rounded bg-white/[0.04]"
      style={{ width: size, height: size }}
    >
      {/* The photo's area is black; the letterbox around it stays the tile tint. */}
      <div className="relative bg-black" style={{ width: a >= 1 ? size : size * a, height: a >= 1 ? size / a : size }}>
        {mask.components.length > 0 && (
          <div className="absolute inset-0 bg-white/80" style={maskImageStyle(maskUrl(mask, a))} />
        )}
      </div>
    </div>
  );
}

function MaskRow({ mask, active }: { mask: Mask; active: boolean }) {
  const { ui } = useMaskStore();
  // Add / Subtract / Intersect → tool: its component row shows before it's made.
  const pendingHere = !!ui.tool && ui.tool.target === mask.id && !ui.peoplePicker && !ui.landPicker;
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // Selecting a mask selects its first component too, so a gradient's handles show right away.
  const [expanded, setExpanded] = useState(true);
  // Click selects (and expands); clicking the selected mask again collapses / expands it.
  const select = () => {
    if (active) {
      setExpanded((v) => !v);
      return;
    }
    setExpanded(true);
    maskActions.select(mask.id, mask.components[0]?.id ?? null);
  };

  return (
    <div className="flex flex-col gap-1">
      <div
        role="button"
        tabIndex={0}
        aria-pressed={active}
        onClick={select}
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === "Enter" || e.key === " ") && select()}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        className={`-mx-1.5 flex cursor-pointer items-center gap-3 rounded px-1.5 py-1 ${
          active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
        }`}
      >
        {/* Same accordion caret as Section headers (filled, rotates when closed). */}
        <button
          type="button"
          aria-label={active && expanded ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation();
            select();
          }}
          className="-mr-1.5 shrink-0"
        >
          <CaretDown
            size={12}
            weight="fill"
            className={`text-neutral-400 transition-transform ${active && expanded ? "" : "-rotate-90"}`}
          />
        </button>
        <Thumb mask={mask} size={40} />
        {renaming ? (
          <RenameInput mask={mask} onDone={() => setRenaming(false)} />
        ) : (
          <span
            className={`flex-1 truncate text-[12px] ${mask.hidden ? "text-neutral-500" : "text-white"}`}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setRenaming(true);
            }}
          >
            {mask.name}
          </span>
        )}
        <IconTooltip label={mask.inverted ? "Un-invert mask" : "Invert mask"}>
          <button
            type="button"
            aria-pressed={mask.inverted}
            onClick={(e) => {
              e.stopPropagation();
              maskActions.updateMask(mask.id, { inverted: !mask.inverted });
            }}
            className={`rounded p-0.5 hover:bg-white/5 hover:text-white ${
              mask.inverted ? "bg-white/[0.08] text-white" : "text-neutral-500"
            }`}
          >
            <SelectionInverse size={16} weight="light" />
          </button>
        </IconTooltip>
        <IconTooltip label={mask.hidden ? "Show mask" : "Hide mask"}>
          <button
            type="button"
            aria-pressed={mask.hidden}
            onClick={(e) => {
              e.stopPropagation();
              maskActions.updateMask(mask.id, { hidden: !mask.hidden });
            }}
            className="rounded p-0.5 text-neutral-500 hover:bg-white/5 hover:text-white"
          >
            {mask.hidden ? <EyeSlash size={16} weight="light" /> : <Eye size={16} weight="light" />}
          </button>
        </IconTooltip>
      </div>

      {active && expanded && (
        <div className="ml-[40px] flex flex-col gap-1 border-l border-white/10 pl-3">
          {mask.components.map((c, i) => (
            <ComponentRow key={c.id} mask={mask} comp={c} first={i === 0} pending={pendingHere} />
          ))}
          {pendingHere && <PendingComponentRow first={mask.components.length === 0} />}
          <div className="flex gap-3 pt-0.5">
            <AddButton mode="add" maskId={mask.id} />
            <AddButton mode="subtract" maskId={mask.id} />
            <AddButton mode="intersect" maskId={mask.id} />
          </div>
        </div>
      )}

      {menu && (
        <FloatingMenu
          at={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: "Rename", onClick: () => setRenaming(true) },
            { label: "Duplicate", onClick: () => maskActions.duplicateMask(mask.id) },
            { label: "Duplicate and Invert", onClick: () => maskActions.duplicateMask(mask.id, true) },
            { label: "Delete", onClick: () => maskActions.deleteMask(mask.id) },
          ]}
        />
      )}
    </div>
  );
}

function RenameInput({ mask, onDone }: { mask: Mask; onDone: () => void }) {
  const [name, setName] = useState(mask.name);
  const commit = () => {
    if (name.trim()) maskActions.updateMask(mask.id, { name: name.trim() });
    onDone();
  };
  return (
    <input
      autoFocus
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={commit}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") onDone();
      }}
      className="min-w-0 flex-1 rounded bg-black/40 px-1 py-0.5 text-[12px] text-white outline-none"
    />
  );
}

const MODE_LABEL: Record<Mode, string> = { add: "Add", subtract: "Subtract", intersect: "Intersect" };

/** The new mask a just-picked tool is about to make: name + its tool, selected. */
function PendingMaskRow() {
  return (
    <div className="flex flex-col gap-1">
      <div className="-mx-1.5 flex items-center gap-3 rounded bg-white/[0.08] px-1.5 py-1">
        <CaretDown size={12} weight="fill" className="-mr-1.5 shrink-0 text-neutral-400" />
        <Thumb mask={{ components: [], inverted: false }} size={40} />
        <span className="flex-1 truncate text-[12px] text-white">{nextName()}</span>
      </div>
      <div className="ml-[40px] flex flex-col gap-1 border-l border-white/10 pl-3">
        <PendingComponentRow first />
      </div>
    </div>
  );
}

/** The component the active tool will add, shown selected until it exists. */
function PendingComponentRow({ first }: { first: boolean }) {
  const { ui } = useMaskStore();
  const tool = ui.tool;
  if (!tool) return null;
  const waitsOnAi =
    ((tool.kind === "subject" || tool.kind === "background") && aiPending().subject) ||
    (tool.kind === "sky" && aiPending().land);
  return (
    <div className="-mx-1.5 flex items-center gap-2 rounded bg-white/[0.08] px-1.5 py-1">
      <Thumb mask={{ components: [], inverted: false }} size={24} />
      <span className="min-w-0 flex-1 truncate text-[12px] text-neutral-200">
        {!first && tool.mode !== "add" ? `${MODE_LABEL[tool.mode]} · ` : ""}
        {TOOL_LABEL[tool.kind]}
        {waitsOnAi && <span className="text-neutral-500"> · Detecting…</span>}
      </span>
    </div>
  );
}

function ComponentRow({
  mask,
  comp,
  first,
  pending = false,
}: {
  mask: Mask;
  comp: Component;
  first: boolean;
  /** A tool is about to add a component here: that row is the selected one. */
  pending?: boolean;
}) {
  const { ui } = useMaskStore();
  const active = !pending && ui.selComp === comp.id;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => maskActions.select(mask.id, comp.id)}
      onKeyDown={(e) => e.key === "Enter" && maskActions.select(mask.id, comp.id)}
      className={`-mx-1.5 flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 ${
        active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
      }`}
    >
      <Thumb mask={{ components: [{ ...comp, mode: "add" }], inverted: false }} size={24} />
      <span className="min-w-0 flex-1 truncate text-[12px] text-neutral-200">
        {!first && comp.mode !== "add" ? `${MODE_LABEL[comp.mode]} · ` : ""}
        {comp.label}
      </span>
      <IconTooltip label={comp.invert ? "Un-invert" : "Invert"}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            maskActions.updateComp(mask.id, comp.id, (c) => ({ ...c, invert: !c.invert }));
          }}
          className={`rounded p-0.5 hover:bg-white/5 hover:text-white ${
            comp.invert ? "bg-white/[0.08] text-white" : "text-neutral-500"
          }`}
        >
          <SelectionInverse size={14} weight="light" />
        </button>
      </IconTooltip>
      <IconTooltip label="Remove">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            maskActions.deleteComp(mask.id, comp.id);
          }}
          className="rounded p-0.5 text-neutral-500 hover:bg-white/5 hover:text-white"
        >
          <X size={14} weight="light" />
        </button>
      </IconTooltip>
    </div>
  );
}

const ADD_TOOLS: ToolKind[] = ["subject", "sky", "background", "people", "landscape", "object", "brush", "linear", "radial"];

function AddButton({ mode, maskId }: { mode: Mode; maskId: string }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
        className="text-[12px] text-neutral-400 hover:text-white"
      >
        {MODE_LABEL[mode]}
      </button>
      {at && (
        <FloatingMenu
          at={at}
          onClose={() => setAt(null)}
          items={ADD_TOOLS.map((k) => ({
            label: TOOL_LABEL[k],
            icon: ICON[k],
            onClick: () => void startTool(k, mode, maskId),
          }))}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------ tool options */

// Brush / Radial / Range settings. Same SliderRow as everywhere, but local
// (not album history) — these are tool settings, not edits.
/** Select Object: draw a box, or paint over the object. */
function ObjectOptions() {
  const { ui } = useMaskStore();
  const opt = (m: "box" | "brush", label: string, icon: ReactNode) => (
    <button
      type="button"
      aria-pressed={ui.objectMode === m}
      onClick={() => maskActions.objectMode(m)}
      className={`flex h-6 flex-1 items-center justify-center gap-1.5 rounded-[3px] text-[12px] ${
        ui.objectMode === m ? "bg-white/10 text-white" : "text-neutral-400 hover:text-neutral-200"
      }`}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title="Select Object">
        <div className="flex gap-0.5 rounded-[4px] bg-white/[0.04] p-0.5">
          {opt("box", "Box", <BoundingBox size={13} weight="light" />)}
          {opt("brush", "Brush", <PaintBrush size={13} weight="light" />)}
        </div>
        {ui.objectMode === "brush" && (
          <SliderRow
            key="obj-size"
            label="Size"
            signed={false}
            initial={(ui.brush.size / 0.4) * 100}
            max={100}
            onChange={(v) => maskActions.brush({ size: Math.max(0.004, (v / 100) * 0.4) })}
          />
        )}
        <SliderRow
          key="obj-feather"
          label="Feather"
          signed={false}
          initial={ui.objectOpts.feather}
          onChange={(v) => maskActions.objectOpts({ feather: v })}
        />
        <SliderRow
          key="obj-edge"
          label="Edge"
          initial={ui.objectOpts.edge}
          onChange={(v) => maskActions.objectOpts({ edge: v })}
        />
      </Section>
    </SliderHistoryContext.Provider>
  );
}

/** A selected object: tune its Feather / Edge after it's made. */
function ObjectEdgeOptions({ comp, maskId }: { comp: Component; maskId: string }) {
  const upd = (patch: Partial<Component>) => maskActions.updateComp(maskId, comp.id, (c) => ({ ...c, ...patch }));
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title={comp.label}>
        <SliderRow
          key={`feather-${comp.id}`}
          label="Feather"
          signed={false}
          initial={comp.feather ?? 0}
          onChange={(v) => upd({ feather: v })}
        />
        <SliderRow key={`edge-${comp.id}`} label="Edge" initial={comp.edge ?? 0} onChange={(v) => upd({ edge: v })} />
      </Section>
    </SliderHistoryContext.Provider>
  );
}

function ToolOptions({ comp, maskId }: { comp: Component | null; maskId: string | null }) {
  const { ui } = useMaskStore();
  const brush = brushArmed();
  if (ui.tool?.kind === "object") return <ObjectOptions />;
  if (comp?.kind === "object" && maskId) return <ObjectEdgeOptions comp={comp} maskId={maskId} />;
  if (!brush && comp?.shape.t !== "radial" && comp?.refine === undefined) return null;
  const upd = (fn: (c: Component) => Component) => comp && maskId && maskActions.updateComp(maskId, comp.id, fn);
  return (
    <SliderHistoryContext.Provider value={null}>
      <Section title={brush ? "Brush" : comp ? comp.label : "Tool"}>
        {brush && (
          <>
            <div className="flex items-center gap-1">
              {([false, true] as const).map((erase) => (
                <IconTooltip key={String(erase)} label={erase ? "Eraser (hold ⌥)" : "Brush"}>
                  <button
                    type="button"
                    aria-pressed={ui.brush.erase === erase}
                    onClick={() => maskActions.brush({ erase })}
                    className={`rounded border p-1.5 hover:text-white ${
                      ui.brush.erase === erase
                        ? "border-white/30 bg-white/[0.08] text-white"
                        : "border-transparent text-neutral-500 hover:bg-white/5"
                    }`}
                  >
                    {erase ? <Eraser size={18} weight="light" /> : <PaintBrush size={18} weight="light" />}
                  </button>
                </IconTooltip>
              ))}
            </div>
            <SliderRow
              key={`size-${comp?.id}`}
              label="Size"
              signed={false}
              initial={(ui.brush.size / 0.4) * 100}
              max={100}
              onChange={(v) => maskActions.brush({ size: Math.max(0.004, (v / 100) * 0.4) })}
            />
            <SliderRow
              key={`feather-${comp?.id}`}
              label="Feather"
              signed={false}
              initial={ui.brush.feather * 100}
              onChange={(v) => maskActions.brush({ feather: v / 100 })}
            />
            <SliderRow
              key={`flow-${comp?.id}`}
              label="Flow"
              signed={false}
              initial={ui.brush.flow * 100}
              onChange={(v) => maskActions.brush({ flow: Math.max(0.01, v / 100) })}
            />
          </>
        )}
        {!brush && comp?.shape.t === "radial" && (
          <SliderRow
            key={`rfeather-${comp.id}`}
            label="Feather"
            signed={false}
            initial={comp.shape.feather * 100}
            onChange={(v) => upd((c) => (c.shape.t === "radial" ? { ...c, shape: { ...c.shape, feather: v / 100 } } : c))}
          />
        )}
        {!brush && comp?.refine !== undefined && (
          <SliderRow
            key={`refine-${comp.id}`}
            label="Refine"
            signed={false}
            initial={comp.refine}
            onChange={(v) => upd((c) => ({ ...c, refine: v }))}
          />
        )}
      </Section>
    </SliderHistoryContext.Provider>
  );
}

/* ------------------------------------------------------------- adjustments */

// The original Masking sliders — White Balance, Light, Presence — stored per
// mask in the album history (scope "<mask id> · <section>").
function MaskSliders({ mask }: { mask: Mask }) {
  const section = (title: "White Balance" | "Light" | "Presence") => {
    const scope = maskScope(mask.id, title);
    return (
      <Section title={title} scopes={[scope]}>
        <SliderScopeContext.Provider value={scope}>
          {MASK_SLIDERS.filter((s) => s.section === title).map((s) => (
            <SliderRow key={s.label} label={s.label} gradient={s.gradient} initial={s.initial} max={s.max} />
          ))}
        </SliderScopeContext.Provider>
      </Section>
    );
  };
  return (
    <>
      {section("White Balance")}
      {section("Light")}
      {section("Presence")}
    </>
  );
}

/* ------------------------------------------------------------ floating menu */

type MenuItem = { label: string; onClick: () => void; icon?: ReactNode; heading?: boolean };

function FloatingMenu({ at, items, onClose }: { at: { x: number; y: number }; items: MenuItem[]; onClose: () => void }) {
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
