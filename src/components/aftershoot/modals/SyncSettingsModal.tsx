import { Fragment, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Info, Minus, Plus, Trash2, X } from "lucide-react";
import { FadersHorizontal, UserRectangle } from "@phosphor-icons/react";
import type { Tool } from "../history/album-history";
import { toolOfKey } from "../history/edit-state";

// "Sync and Copy Settings": which settings Sync / Copy carry across images.
// Opened from the gear next to the loupe footer's Sync button, and by Sync
// itself (as a confirm step whose primary button runs the sync).
//
// Editing and Retouching mirror the two halves of the rail. Two layouts are
// prototyped (switched from the floating pill above the modal):
//   • Single list — both sections in one scroll, each with its own header + select-all
//   • Separate tabs — one section at a time
// Both share the preset dropdown (Lightroom Classic style): pick a preset to
// fill the checkboxes, tweak, then create a new one / delete.

type Group = { name: string; children?: string[] };
export type SyncTab = "edit" | "retouch";
type Layout = "list" | "tabs" | "tools";

const SECTIONS: {
  key: SyncTab;
  label: string;
  hint: string;
  icon: typeof FadersHorizontal;
  columns: Group[][];
}[] = [
  {
    key: "edit",
    label: "Editing",
    hint: "Manual Editing, Crop & Rotate and Masking",
    icon: FadersHorizontal,
    columns: [
      [
        { name: "Color Profile" },
        { name: "White Balance", children: ["Temperature", "Tint"] },
        {
          name: "Light",
          children: ["Exposure", "Contrast", "Highlights", "Shadows", "Whites", "Blacks"],
        },
        { name: "Presence", children: ["Texture", "Clarity", "De-Haze", "Vibrance", "Saturation"] },
      ],
      [
        { name: "Curve", children: ["Parametric Curve", "Point Curve"] },
        { name: "HSL", children: ["Hue", "Saturation", "Luminance"] },
        { name: "Color Grading" },
        { name: "Effects", children: ["Vignette", "Grain"] },
        { name: "Detail", children: ["Sharpening", "Manual Noise Reduction"] },
      ],
      [
        {
          name: "Lens Corrections",
          children: ["Remove Chromatic Aberration", "Enable Profile Corrections"],
        },
        {
          name: "Calibration",
          children: ["Shadows Tint", "Red Primary", "Green Primary", "Blue Primary"],
        },
        { name: "Crop & Straighten Angle" },
      ],
      [{ name: "Masking" }],
    ],
  },
  {
    key: "retouch",
    label: "Retouching",
    hint: "Retouching and Background",
    icon: UserRectangle,
    columns: [
      [
        { name: "Face Spots", children: ["Acne", "Blemish", "Freckles"] },
        { name: "Face Wrinkles", children: ["Forehead", "Smile Lines", "Eleven Lines"] },
        { name: "Teeth", children: ["Brighten", "Whiten"] },
        { name: "Dodge & Burn", children: ["Even", "Contour"] },
      ],
      [
        {
          name: "Face Enhance",
          children: ["Brighten", "Smoothen", "Even Face Tone", "Remove Shine", "Double Chin"],
        },
        { name: "Neck Enhance", children: ["Brighten", "Smoothen", "Neck Wrinkles"] },
      ],
      [
        {
          name: "Eyes",
          children: [
            "Glass Glare",
            "Eye Brighten",
            "Eye Bags/Lines",
            "Dark Circles",
            "Eye Cleanup",
          ],
        },
        { name: "Hair", children: ["Flyaways", "Radius"] },
        {
          name: "Body",
          children: ["Smoothen", "Blemish", "Baby Skin", "Cloth Dewrinkle", "Cloth Lint"],
        },
      ],
      [
        {
          name: "Background",
          children: ["Backdrop", "Fill & Position", "Flip & Rotation", "AI Shadows"],
        },
        { name: "Smart Object" },
      ],
    ],
  },
];

// Leaf ids: "Group/Child", or just "Group" for groups without children.
const leavesOf = (g: Group) => (g.children ? g.children.map((c) => `${g.name}/${c}`) : [g.name]);
const groupLeaves = (names: string[]) =>
  SECTIONS.flatMap((s) => s.columns.flat())
    .filter((g) => names.includes(g.name))
    .flatMap(leavesOf);
const LEAVES: Record<SyncTab, string[]> = {
  edit: SECTIONS[0].columns.flat().flatMap(leavesOf),
  retouch: SECTIONS[1].columns.flat().flatMap(leavesOf),
};
const ALL_LEAVES = [...LEAVES.edit, ...LEAVES.retouch];
const OFF_BY_DEFAULT = ["Crop & Straighten Angle", "Masking"];

/* ---------------- Which stored keys each checkbox covers ---------------- */

// Stored keys are `tool:scope/label` (see sliderKey in album-history).
type ParsedKey = { tool: Tool | null; scope: string; label: string };
function parseKey(key: string): ParsedKey {
  const colon = key.indexOf(":");
  // Seeded summary keys ("preset", "crop", "mask") have no scope.
  if (colon < 0)
    return { tool: toolOfKey(key), scope: "", label: key.charAt(0).toUpperCase() + key.slice(1) };
  const slash = key.indexOf("/", colon);
  return {
    tool: toolOfKey(key),
    scope: key.slice(colon + 1, slash),
    label: key.slice(slash + 1),
  };
}
type Match = (k: ParsedKey) => boolean;

/** Whole tool (Crop, Masking). */
const tool =
  (t: Tool): Match =>
  (k) =>
    k.tool === t;
/** Everything in these sections, incl. their tabs ("Color Mixer · Hue"). */
const scope =
  (t: Tool, ...scopes: string[]): Match =>
  (k) =>
    k.tool === t && scopes.some((s) => k.scope === s || k.scope.startsWith(`${s} · `));
/** These controls in one section (multi-value ones like "Position.x" too). */
const labels =
  (t: Tool, sc: string, ...names: string[]): Match =>
  (k) =>
    k.tool === t &&
    k.scope === sc &&
    names.some((n) => k.label === n || k.label.startsWith(`${n}.`));
const either =
  (...ms: Match[]): Match =>
  (k) =>
    ms.some((m) => m(k));

const WB_PROFILE = labels("edit", "White Balance", "WB Profile");
const MIXER_ALL = scope("edit", "Color Mixer · All");

// Leaf id → the stored keys it carries. Leaves with no entry have no control
// in the prototype yet (e.g. Vignette, Eleven Lines) and match nothing.
const MATCH: Record<string, Match> = {
  "Color Profile": labels("edit", "", "Color Profile"),
  // The WB Profile dropdown travels with either slider.
  "White Balance/Temperature": either(labels("edit", "White Balance", "Temperature"), WB_PROFILE),
  "White Balance/Tint": either(labels("edit", "White Balance", "Tint"), WB_PROFILE),
  ...Object.fromEntries(
    ["Exposure", "Contrast", "Highlights", "Shadows", "Whites", "Blacks"].map((l) => [
      `Light/${l}`,
      labels("edit", "Light", l),
    ]),
  ),
  "Presence/Texture": labels("edit", "Presence", "Texture"),
  "Presence/Clarity": labels("edit", "Presence", "Clarity"),
  "Presence/De-Haze": labels("edit", "Presence", "Dehaze"),
  "Presence/Vibrance": labels("edit", "Presence", "Vibrance"),
  "Presence/Saturation": labels("edit", "Presence", "Saturation"),
  "Curve/Point Curve": scope("edit", "Curves"),
  // The mixer's ALL tab travels with any of the three.
  ...Object.fromEntries(
    ["Hue", "Saturation", "Luminance"].map((l) => [
      `HSL/${l}`,
      either(scope("edit", `Color Mixer · ${l}`), MIXER_ALL),
    ]),
  ),
  "Color Grading": scope("edit", "Color Grading"),
  "Detail/Sharpening": scope("edit", "Sharpening"),
  "Detail/Manual Noise Reduction": scope("edit", "Manual noise reduction"),
  "Calibration/Shadows Tint": scope("edit", "Shadows"),
  "Calibration/Red Primary": scope("edit", "Red primary"),
  "Calibration/Green Primary": scope("edit", "Green primary"),
  "Calibration/Blue Primary": scope("edit", "Blue primary"),
  "Crop & Straighten Angle": tool("crop"),
  Masking: tool("mask"),
  // Retouching: the prototype panel's sections are named differently from the
  // production list shown here; map each slider to its panel equivalent.
  "Face Spots/Acne": labels("retouch", "Face Blemish", "Acne"),
  "Face Spots/Blemish": labels("retouch", "Face Blemish", "Spots"),
  "Face Spots/Freckles": labels("retouch", "Face Blemish", "Freckle"),
  "Face Wrinkles/Forehead": labels("retouch", "Face Wrinkles", "Forehead"),
  "Face Wrinkles/Smile Lines": labels("retouch", "Face Wrinkles", "Smile Lines"),
  "Teeth/Brighten": labels("retouch", "Teeth", "Brighten"),
  "Teeth/Whiten": labels("retouch", "Teeth", "Whiten"),
  "Face Enhance/Brighten": labels("retouch", "Face Skin", "Brighten"),
  "Face Enhance/Smoothen": labels("retouch", "Face Skin", "Smoothen"),
  "Face Enhance/Remove Shine": labels("retouch", "Face Skin", "Remove Shine"),
  "Eyes/Glass Glare": labels("retouch", "Eyes", "Glass Glare"),
  "Eyes/Eye Brighten": labels("retouch", "Eyes", "Brighten"),
  "Eyes/Eye Bags/Lines": labels("retouch", "Eyes", "Eyebags"),
  "Hair/Flyaways": labels("retouch", "Hair", "Flyaway"),
  "Body/Smoothen": labels("retouch", "Body Skin", "Smoothen"),
  "Body/Blemish": labels("retouch", "Body Skin", "Blemish"),
  "Background/Backdrop": labels("background", "", "Background"),
  "Background/Fill & Position": labels("background", "", "Fill", "Position"),
  "Background/Flip & Rotation": labels(
    "background",
    "",
    "Flip Horizontal",
    "Flip Vertical",
    "Rotation",
  ),
  "Background/AI Shadows": labels("background", "", "AI Shadows", "Intensity"),
  "Smart Object": tool("patch"),
};

// Side-by-side list layout: same order, re-balanced into fewer columns.
const GROUP_BY_NAME = Object.fromEntries(
  SECTIONS.flatMap((s) => s.columns.flat()).map((g) => [g.name, g]),
) as Record<string, Group>;
const LIST_COLUMNS: Record<SyncTab, string[][]> = {
  edit: [
    ["Color Profile", "White Balance", "Light", "Presence", "Curve"],
    [
      "HSL",
      "Color Grading",
      "Effects",
      "Detail",
      "Lens Corrections",
      "Calibration",
      "Crop & Straighten Angle",
      "Masking",
    ],
  ],
  retouch: [
    ["Face Spots", "Face Wrinkles", "Teeth", "Dodge & Burn", "Face Enhance"],
    ["Neck Enhance", "Eyes", "Hair", "Body", "Background", "Smart Object"],
  ],
};

// "By tool" layout: one section per rail tool.
type ToolRow = { label: string; groups: string[]; gapBefore?: boolean };
const NOT_EDITS = ["Crop & Straighten Angle", "Masking"];
const NOT_RETOUCH = ["Background", "Smart Object"];
const TOOL_ROWS: ToolRow[] = [
  {
    label: "Edits",
    groups: LIST_COLUMNS.edit.flat().filter((g) => !NOT_EDITS.includes(g)),
  },
  { label: "Masks", groups: ["Masking"], gapBefore: true },
  { label: "Crop & straighten", groups: ["Crop & Straighten Angle"] },
  {
    label: "Retouching",
    groups: LIST_COLUMNS.retouch.flat().filter((g) => !NOT_RETOUCH.includes(g)),
    gapBefore: true,
  },
  { label: "Background", groups: ["Background"], gapBefore: true },
  { label: "Smart Object", groups: ["Smart Object"] },
];
const toolLeaves = (r: ToolRow) => r.groups.flatMap((g) => leavesOf(GROUP_BY_NAME[g]));

export type SyncPreset = { id: string; name: string; leaves: string[] };

// Mock: how many of the selected photos contain each subject. Edits made for
// a subject that's in none of them won't land anywhere.
const SELECTED_COUNT = 48;
const SUBJECT_REACH: { label: string; photos: number }[] = [
  { label: "All Subjects", photos: 42 },
  { label: "Masculine", photos: 30 },
  { label: "Feminine", photos: 35 },
  { label: "Elderly", photos: 0 },
  { label: "Child", photos: 6 },
];

// Mock: subjects the current photo has retouch edits for.
const EDITED_SUBJECTS = ["All Subjects", "Feminine", "Elderly"];

// Only speaks up when some retouch edits won't land: the photo has edits for
// a subject that none of the selected photos contain. Otherwise renders nothing.
function RetouchSubjects() {
  const missing = EDITED_SUBJECTS.filter((n) => !SUBJECT_REACH.find((s) => s.label === n)?.photos);
  if (!missing.length) return null;
  const names =
    missing.length === 1
      ? missing[0]
      : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
  return (
    // A quiet notice chip: sits apart from the checkbox content, no louder than it.
    <div className="flex w-fit items-center gap-1.5 rounded-md bg-white/[0.04] px-2.5 py-1.5 text-[12px] leading-4 text-neutral-400">
      <Info className="h-3.5 w-3.5 shrink-0 text-neutral-500" strokeWidth={1.75} />
      <span>
        {names} edits won’t apply. No selected photo has{" "}
        {missing.length === 1
          ? `${/^[aeiou]/i.test(missing[0]) ? "an" : "a"} ${missing[0].toLowerCase()} subject`
          : "those subjects"}
        .
      </span>
    </div>
  );
}

// Mock: the sliders changed on the current image (drives "Modified").
const MODIFIED_LEAVES = [
  "White Balance/Temperature",
  "White Balance/Tint",
  "Light/Exposure",
  "Light/Contrast",
  "Light/Highlights",
  "Light/Shadows",
  "Presence/Clarity",
  "Presence/Vibrance",
  "Face Spots/Acne",
  "Face Spots/Blemish",
  ...groupLeaves(["Face Wrinkles", "Dodge & Burn", "Face Enhance"]),
];

const DEFAULT_LEAVES = ALL_LEAVES.filter((l) => !OFF_BY_DEFAULT.includes(l));

const BUILT_IN_PRESETS: SyncPreset[] = [
  { id: "all", name: "All", leaves: ALL_LEAVES },
  { id: "modified", name: "Modified", leaves: MODIFIED_LEAVES },
  { id: "default", name: "Default", leaves: DEFAULT_LEAVES },
  { id: "none", name: "None", leaves: [] },
];

export type SyncSettings = {
  selected: Set<string>;
  /** Sync runs straight away; the modal's "Show this every time you sync" unticked. */
  alwaysUse: boolean;
  /** ⌘C opens this modal first ("Show this every time you copy"); off = copy straight away. */
  askOnCopy: boolean;
  presets: SyncPreset[]; // user presets
  presetId: string | null;
  /** The "Default" preset's settings, rewritten by "Update defaults". */
  defaultLeaves: string[];
};
// Everything is on by default: Sync carries the whole image.
export const DEFAULT_SYNC_SETTINGS: SyncSettings = {
  selected: new Set(ALL_LEAVES),
  alwaysUse: false,
  askOnCopy: true,
  presets: [],
  presetId: "all",
  defaultLeaves: DEFAULT_LEAVES,
};

/* ---------------- Settings store (shared by Sync and Paste) ---------------- */

let current = DEFAULT_SYNC_SETTINGS;
const listeners = new Set<() => void>();
export function setSyncSettings(s: SyncSettings) {
  current = s;
  listeners.forEach((l) => l());
}
export const getSyncSettings = () => current;
export function useSyncSettings(): SyncSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => DEFAULT_SYNC_SETTINGS,
  );
}

/* ---------------- Copied edits (⌘C / Copy Edit Settings → Paste) ---------------- */

/** The photo whose edits were copied, and which settings Paste carries from it. */
export type CopiedEdits = { image: number; settings: SyncSettings };
let copied: CopiedEdits | null = null;
const copyListeners = new Set<() => void>();
export function setCopiedEdits(c: CopiedEdits | null) {
  copied = c;
  copyListeners.forEach((l) => l());
}
export const getCopiedEdits = () => copied;
export function useCopiedEdits(): CopiedEdits | null {
  return useSyncExternalStore(
    (l) => {
      copyListeners.add(l);
      return () => copyListeners.delete(l);
    },
    () => copied,
    () => null,
  );
}

/** Whether a stored key is carried by Sync / Paste under these settings. */
export function syncMatcher(s: SyncSettings): (key: string) => boolean {
  const on = ALL_LEAVES.filter((id) => s.selected.has(id))
    .map((id) => MATCH[id])
    .filter(Boolean);
  return (key) => {
    const k = parseKey(key);
    return on.some((m) => m(k));
  };
}

export const allSettingsSelected = (s: SyncSettings) => ALL_LEAVES.every((l) => s.selected.has(l));

type CheckState = "on" | "off" | "mixed";
const stateOf = (leaves: string[], sel: Set<string>): CheckState => {
  const n = leaves.filter((l) => sel.has(l)).length;
  return n === 0 ? "off" : n === leaves.length ? "on" : "mixed";
};
const sameAs = (sel: Set<string>, leaves: string[]) =>
  sel.size === leaves.length && leaves.every((l) => sel.has(l));

export function SyncSettingsModal({
  initial,
  initialTab = "edit",
  onClose,
  onSave,
  sync,
  copy,
}: {
  initial: SyncSettings;
  // Tabs layout opens on the tab matching the rail the gear was clicked from.
  initialTab?: SyncTab;
  onClose: () => void;
  /** Saves the settings (and, from Sync, runs the sync with them). */
  onSave: (s: SyncSettings) => void;
  /** Opened by Sync: the primary button syncs the current image to `count` others. */
  sync?: { from: string; count: number };
  /** Opened by Copy (⌘C): the primary button copies the current image's settings. */
  copy?: { from: string };
}) {
  // Opens on the "Modified" preset: just what was changed on this photo. The
  // By tool sections start collapsed.
  const [selected, setSelected] = useState(() => new Set(MODIFIED_LEAVES));
  const [presets, setPresets] = useState(initial.presets);
  const [presetId, setPresetId] = useState<string | null>("modified");
  const [layout, setLayout] = useState<Layout>("tools");
  const [tab, setTab] = useState<SyncTab>(initialTab);
  // "By tool" accordions: the rows currently expanded (all start collapsed).
  const [openTools, setOpenTools] = useState<Set<string>>(() => new Set());
  const toggleTool = (label: string) =>
    setOpenTools((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  // Inline name field for "Save as new" / "Rename".
  const [naming, setNaming] = useState<null | { value: string }>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [askOnCopy, setAskOnCopy] = useState(initial.askOnCopy);
  const [askOnSync, setAskOnSync] = useState(!initial.alwaysUse);
  const [defaultLeaves, setDefaultLeaves] = useState(initial.defaultLeaves);
  const builtIns = BUILT_IN_PRESETS.map((p) =>
    p.id === "default" ? { ...p, leaves: defaultLeaves } : p,
  );

  const preset = [...builtIns, ...presets].find((p) => p.id === presetId) ?? null;
  const edited = !!preset && !sameAs(selected, preset.leaves);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menuOpen) setMenuOpen(false);
      else if (naming) setNaming(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, menuOpen, naming]);

  // Toggling a parent (or Select All) turns all its leaves on, unless they
  // already all are — then off.
  const toggle = (leaves: string[]) =>
    setSelected((prev) => {
      const next = new Set(prev);
      const allOn = leaves.every((l) => prev.has(l));
      leaves.forEach((l) => (allOn ? next.delete(l) : next.add(l)));
      return next;
    });

  const applyPreset = (p: SyncPreset) => {
    setPresetId(p.id);
    setSelected(new Set(p.leaves));
    setMenuOpen(false);
  };

  const commitName = () => {
    if (!naming) return;
    const name = naming.value.trim();
    if (!name) return;
    const p = { id: `user-${Date.now()}`, name, leaves: [...selected] };
    setPresets((ps) => [...ps, p]);
    setPresetId(p.id);
    setNaming(null);
  };

  const deletePreset = (id: string) => {
    setPresets((ps) => ps.filter((p) => p.id !== id));
    if (id === presetId) setPresetId(null);
  };

  const groupBlock = (g: Group, className = "") => {
    const leaves = leavesOf(g);
    return (
      <div key={g.name} className={`flex flex-col gap-2 ${className}`}>
        <CheckRow
          label={g.name}
          state={stateOf(leaves, selected)}
          onToggle={() => toggle(leaves)}
        />
        {g.children?.map((c) => {
          const id = `${g.name}/${c}`;
          return (
            <CheckRow
              key={id}
              label={c}
              state={selected.has(id) ? "on" : "off"}
              onToggle={() => toggle([id])}
              className="pl-7"
            />
          );
        })}
      </div>
    );
  };

  // Tabs layout: the fixed 4-column arrangement.
  const sectionGrid = (key: SyncTab) => (
    <div className="grid grid-cols-4 gap-x-6 pl-2">
      {SECTIONS.find((s) => s.key === key)!.columns.map((col, i) => (
        <div key={i} className="flex flex-col gap-4">
          {col.map((g) => groupBlock(g))}
        </div>
      ))}
    </div>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-black/60 p-6"
      onClick={onClose}
    >
      {/* Prototype-only: floating layout switcher above the modal. */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-1 rounded-full border border-white/15 bg-[#111]/90 p-1 text-[12px] shadow-xl backdrop-blur"
      >
        <span className="px-2 text-neutral-500">Layout</span>
        {(["list", "tabs", "tools"] as Layout[]).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => setLayout(l)}
            className={`rounded-full px-3 py-1 font-medium ${
              layout === l ? "bg-white text-black" : "text-neutral-300 hover:text-white"
            }`}
          >
            {l === "list" ? "Single list" : l === "tabs" ? "Separate tabs" : "By tool"}
          </button>
        ))}
      </div>

      <div
        role="dialog"
        aria-label="Sync and Copy Settings"
        onClick={(e) => {
          e.stopPropagation();
          setMenuOpen(false);
        }}
        className={`flex max-h-[calc(100%-48px)] ${
          layout === "list" ? "w-[1000px]" : layout === "tools" ? "w-[860px]" : "w-[860px]"
        } max-w-full flex-col rounded-xl border border-white/15 bg-[#1c1c1c] p-5 shadow-2xl`}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-[17px] font-semibold text-white">Sync and Copy Settings</h2>
            {/* Only when opened by Sync: says where the settings are going. */}
            {sync && (
              <p className="mt-1.5 text-[13px] text-neutral-400">
                Select the settings to sync from {sync.from} to{" "}
                {sync.count === 1 ? "1 photo" : `${sync.count} photos`}.
              </p>
            )}
            {copy && (
              <p className="mt-1.5 text-[13px] text-neutral-400">
                Select the settings to copy from {copy.from}.
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded p-1 text-neutral-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {layout === "tools" ? (
          // One section per rail tool, each with its groups and individual sliders.
          <div className="mt-5 min-h-0 overflow-y-auto pr-1">
            {TOOL_ROWS.map((r) => {
              const leaves = toolLeaves(r);
              const single = leaves.length === 1;
              const groups = r.groups.map((g) => GROUP_BY_NAME[g]);
              const open = openTools.has(r.label);
              return (
                <section key={r.label} className={r.gapBefore ? "mt-4" : "mt-1"}>
                  {/* Accordion row: ▸ caret · checkbox · UPPERCASE label. */}
                  <div className="flex items-center gap-2.5">
                    {single ? (
                      <span className="w-4 shrink-0" />
                    ) : (
                      <button
                        type="button"
                        aria-label={open ? `Collapse ${r.label}` : `Expand ${r.label}`}
                        aria-expanded={open}
                        onClick={() => toggleTool(r.label)}
                        className="flex w-4 shrink-0 justify-center text-neutral-400 hover:text-white"
                      >
                        <Caret open={open} />
                      </button>
                    )}
                    <CheckBox
                      state={stateOf(leaves, selected)}
                      onToggle={() => toggle(leaves)}
                      label={r.label}
                    />
                    <button
                      type="button"
                      onClick={() => (single ? toggle(leaves) : toggleTool(r.label))}
                      className="flex flex-1 items-center py-1.5 text-left text-[13px] uppercase tracking-wide text-neutral-300 hover:text-white"
                    >
                      {r.label}
                      {r.label === "Retouching" && (
                        <span className="ml-3 normal-case tracking-normal">
                          <RetouchSubjects />
                        </span>
                      )}
                      {!single && (
                        <span className="ml-auto text-[12px] font-normal normal-case tracking-normal tabular-nums text-neutral-500">
                          {leaves.filter((l) => selected.has(l)).length} of {leaves.length}
                        </span>
                      )}
                    </button>
                  </div>
                  {!single &&
                    open &&
                    (groups.length === 1 && groups[0].children ? (
                      // Single group (Background): its sliders directly, 3 across.
                      <div className="grid grid-cols-3 gap-x-6 gap-y-2 pb-2 pl-[52px] pt-3">
                        {groups[0].children.map((c) => {
                          const id = `${groups[0].name}/${c}`;
                          return (
                            <CheckRow
                              key={id}
                              label={c}
                              state={selected.has(id) ? "on" : "off"}
                              onToggle={() => toggle([id])}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <div className="columns-3 gap-x-6 pl-[52px] pt-3">
                        {groups.map((g) => groupBlock(g, "mb-4 break-inside-avoid"))}
                      </div>
                    ))}
                </section>
              );
            })}
          </div>
        ) : layout === "list" ? (
          // Side by side in one scroll: Editing | divider | Retouching.
          <div className="mt-5 min-h-0 overflow-y-auto pr-1">
            <CheckRow
              label="Select All"
              state={stateOf(ALL_LEAVES, selected)}
              onToggle={() => toggle(ALL_LEAVES)}
            />
            <div className="mt-6 grid grid-cols-[1fr_1px_1fr] gap-x-8">
              {SECTIONS.map((s, i) => {
                const Icon = s.icon;
                const on = LEAVES[s.key].filter((l) => selected.has(l)).length;
                return (
                  <Fragment key={s.key}>
                    {i === 1 && <div className="bg-white/10" />}
                    <section className="min-w-0">
                      <div className="mb-5 flex items-center gap-2.5 border-b border-white/10 pb-3">
                        <CheckBox
                          state={stateOf(LEAVES[s.key], selected)}
                          onToggle={() => toggle(LEAVES[s.key])}
                          label={`Select all ${s.label}`}
                        />
                        <Icon className="size-4 text-neutral-400" />
                        <span className="text-[14px] font-semibold text-white">{s.label}</span>
                        {s.key === "retouch" && <RetouchSubjects />}
                        <span className="ml-auto flex items-center gap-3 text-[12px] tabular-nums text-neutral-500">
                          {on} of {LEAVES[s.key].length}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-6">
                        {LIST_COLUMNS[s.key].map((col, ci) => (
                          <div key={ci} className="flex flex-col gap-4">
                            {col.map((name) => groupBlock(GROUP_BY_NAME[name]))}
                          </div>
                        ))}
                      </div>
                    </section>
                  </Fragment>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            <div role="tablist" className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-black/30 p-1">
              {SECTIONS.map((t) => {
                const sel = t.key === tab;
                const on = LEAVES[t.key].filter((l) => selected.has(l)).length;
                const Icon = t.icon;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={sel}
                    onClick={() => setTab(t.key)}
                    className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-left transition-colors ${
                      sel
                        ? "bg-[#2e2e2e] text-white shadow"
                        : "text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    <Icon className="size-[18px] shrink-0" />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[13px] font-medium leading-4">{t.label}</span>
                      <span className="truncate text-[11px] leading-4 text-neutral-500">
                        {t.hint}
                      </span>
                    </span>
                    <span
                      className={`ml-auto shrink-0 rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                        sel ? "bg-[#3b5bff]/20 text-[#9fb0ff]" : "bg-white/5 text-neutral-500"
                      }`}
                    >
                      {on}/{LEAVES[t.key].length}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-5 flex items-center gap-3">
              <CheckRow
                label={`Select all ${tab === "edit" ? "editing" : "retouching"} settings`}
                state={stateOf(LEAVES[tab], selected)}
                onToggle={() => toggle(LEAVES[tab])}
              />
              {tab === "retouch" && <RetouchSubjects />}
            </div>
            <div role="tabpanel" className="mt-5 min-h-[320px] overflow-y-auto">
              {sectionGrid(tab)}
            </div>
          </>
        )}

        {/* Footer: presets left (menu opens upward); show-again checkbox + primary button right. */}
        <div className="mt-6 shrink-0 border-t border-white/10 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[13px] text-neutral-400">Select</span>
            {naming ? (
              // Create sits inside the field; Esc or clicking away empty cancels.
              <form
                className="relative w-[260px]"
                onSubmit={(e) => {
                  e.preventDefault();
                  commitName();
                }}
              >
                <input
                  autoFocus
                  value={naming.value}
                  onChange={(e) => setNaming({ ...naming, value: e.target.value })}
                  onBlur={() => !naming.value.trim() && setNaming(null)}
                  placeholder="Preset name"
                  className="h-8 w-full rounded-md border border-[#3b5bff] bg-black/30 pl-2.5 pr-[68px] text-[13px] text-white outline-none placeholder:text-neutral-500"
                />
                <button
                  type="submit"
                  disabled={!naming.value.trim()}
                  className="absolute right-1 top-1 h-6 rounded-md px-2.5 text-[13px] text-neutral-200 hover:bg-white/[0.06] hover:text-white disabled:bg-transparent disabled:text-neutral-600"
                >
                  Create
                </button>
              </form>
            ) : (
              <>
                <div className="relative" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen((o) => !o)}
                    className="flex h-8 w-[260px] items-center gap-2 rounded-md border border-white/15 bg-white/[0.04] px-2.5 text-left text-[13px] text-neutral-100 hover:border-white/25"
                  >
                    <span className="truncate">{preset ? preset.name : "Custom"}</span>
                    {edited && <span className="shrink-0 text-neutral-500">(edited)</span>}
                    <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0 text-neutral-400" />
                  </button>
                  {menuOpen && (
                    <div
                      role="menu"
                      className="absolute bottom-9 left-0 z-10 w-full rounded-lg border border-white/15 bg-[#262626] p-1 text-[12px] shadow-2xl"
                    >
                      {builtIns.map((p) => (
                        <MenuItem
                          key={p.id}
                          checked={p.id === presetId}
                          onClick={() => applyPreset(p)}
                        >
                          {p.name}
                        </MenuItem>
                      ))}
                      {presets.length > 0 && <div className="-mx-1 my-1 h-px bg-white/10" />}
                      {presets.map((p) => (
                        // Trash icon appears on hover; clicking it deletes
                        // without picking the preset.
                        <div key={p.id} className="group relative">
                          <MenuItem checked={p.id === presetId} onClick={() => applyPreset(p)}>
                            <span className="pr-6">{p.name}</span>
                          </MenuItem>
                          <button
                            type="button"
                            aria-label={`Delete ${p.name}`}
                            onClick={() => deletePreset(p.id)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-500 opacity-0 hover:bg-white/10 hover:text-red-400 group-hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      ))}
                      <div className="-mx-1 my-1 h-px bg-white/10" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setNaming({ value: "" });
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[#8fa2ff] hover:bg-white/[0.06]"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                        Create preset
                      </button>
                    </div>
                  )}
                </div>
                {(edited || !preset) && (
                  // Rewrites the Default preset with what's ticked now.
                  <button
                    type="button"
                    onClick={() => {
                      // Saved straight away, even if the modal is then closed.
                      const leaves = [...selected];
                      setDefaultLeaves(leaves);
                      setPresetId("default");
                      setSyncSettings({ ...getSyncSettings(), defaultLeaves: leaves });
                    }}
                    className="h-8 rounded-md border border-white/15 bg-white/[0.04] px-3 text-[13px] text-neutral-200 hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
                  >
                    Update defaults
                  </button>
                )}
              </>
            )}
            {/* Right: show-again checkbox + primary button. */}
            <div className="ml-auto flex items-center gap-4">
              {/* Sync asks about Sync; Copy and the gear ask about Copy. */}
              {(() => {
                const on = sync ? askOnSync : askOnCopy;
                return (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => (sync ? setAskOnSync((v) => !v) : setAskOnCopy((v) => !v))}
                    className="flex items-center gap-1.5 text-[13px] text-neutral-400 hover:text-neutral-200"
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] ${
                        on ? "bg-[#3b5bff]" : "border border-white/20 bg-white/[0.04]"
                      }`}
                    >
                      {on && <Check className="h-3 w-3 text-white" strokeWidth={2.5} />}
                    </span>
                    {sync ? "Show every time when syncing" : "Show every time when copying"}
                  </button>
                );
              })()}
              <button
                type="button"
                disabled={(!!sync || !!copy) && selected.size === 0}
                onClick={() => {
                  onSave({
                    selected,
                    alwaysUse: !askOnSync,
                    askOnCopy,
                    presets,
                    presetId,
                    defaultLeaves,
                  });
                  onClose();
                }}
                className={`h-9 rounded-md bg-[#3b5bff] px-5 text-[13px] font-medium text-white hover:bg-[#4a68ff] disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {sync ? "Sync" : copy ? "Copy" : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function MenuItem({
  children,
  checked,
  disabled,
  danger,
  onClick,
}: {
  children: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-white/[0.06] disabled:pointer-events-none disabled:opacity-40 ${
        danger ? "text-red-400" : "text-neutral-200"
      }`}
    >
      <span className="flex w-3.5 shrink-0 justify-center">
        {checked && <Check className="h-3.5 w-3.5 text-[#8fa2ff]" strokeWidth={2.5} />}
      </span>
      <span className="truncate">{children}</span>
    </button>
  );
}

function CheckBox({
  state,
  onToggle,
  label,
}: {
  state: CheckState;
  onToggle: () => void;
  label: string;
}) {
  const on = state !== "off";
  return (
    <button
      type="button"
      role="checkbox"
      aria-label={label}
      aria-checked={state === "mixed" ? "mixed" : on}
      onClick={onToggle}
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] ${
        on ? "bg-[#3b5bff]" : "border border-white/20 bg-white/[0.04]"
      }`}
    >
      {state === "on" && <Check className="h-3 w-3 text-white" strokeWidth={2.5} />}
      {state === "mixed" && <Minus className="h-3 w-3 text-white" strokeWidth={2.5} />}
    </button>
  );
}

function CheckRow({
  label,
  state,
  onToggle,
  className = "",
}: {
  label: string;
  state: CheckState;
  onToggle: () => void;
  className?: string;
}) {
  const on = state !== "off";
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "mixed" ? "mixed" : on}
      onClick={onToggle}
      className={`flex items-start gap-2.5 self-start text-left text-[13px] text-neutral-200 hover:text-white ${className}`}
    >
      <span
        className={`mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] ${
          on ? "bg-[#3b5bff]" : "border border-white/20 bg-white/[0.04]"
        }`}
      >
        {state === "on" && <Check className="h-3 w-3 text-white" strokeWidth={2.5} />}
        {state === "mixed" && <Minus className="h-3 w-3 text-white" strokeWidth={2.5} />}
      </span>
      {label}
    </button>
  );
}

// Filled disclosure triangle: points right when closed, down when open.
function Caret({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 10 10"
      aria-hidden
      className={`h-2.5 w-2.5 fill-current transition-transform ${open ? "" : "-rotate-90"}`}
    >
      <path d="M1 3h8L5 8z" />
    </svg>
  );
}
