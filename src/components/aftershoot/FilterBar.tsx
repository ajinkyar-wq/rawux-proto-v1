import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, ChevronDown, Flag, Minus, Star } from "lucide-react";
import { Divider } from "./primitives";
import { toPeople, useSubjects } from "./faces";
import { ratingColorHex } from "./rating";

// Filled star with the rating digit printed on it in the bar's background
// colour, so the number reads as cut out of the star.
function NumberedStar({ value, active }: { value: number; active: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden>
      <path
        fill={active ? "#e5e5e5" : "#8a8a8a"}
        d="M8 .8l2.1 4.25 4.7.68-3.4 3.31.8 4.68L8 11.5l-4.2 2.22.8-4.68L1.2 5.73l4.7-.68z"
      />
      <text
        x="8"
        y="8.6"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="6"
        fontWeight="700"
        fill="#1a1a1a"
        style={{ fontFamily: "system-ui, -apple-system, sans-serif" }}
      >
        {value}
      </text>
    </svg>
  );
}

// Rating colors as dots (green=5 … purple=1, grey=unrated). Each toggles its
// rating in the shared filter, so dots and stars stay in sync.
const COLOR_DOTS: { label: string; rating: number; value: string }[] = [
  { label: "Green", rating: 5, value: "#1f9d3f" },
  { label: "Blue", rating: 4, value: "#1f7fe0" },
  { label: "Yellow", rating: 3, value: "#d6990f" },
  { label: "Red", rating: 2, value: "#ea4040" },
  { label: "Purple", rating: 1, value: "#8b5cf6" },
  { label: "Unrated", rating: 0, value: "#5c5c5c" },
];

type Align = "left" | "right";

// --- Capture Info: grouped sections, single value selectable -------------

type Group = { heading: string; options: string[] };

const CAPTURE_GROUPS: Group[] = [
  { heading: "CAMERA NAME", options: ["SONY", "Others"] },
  { heading: "CAMERA MODEL", options: ["ILCE-6100", "Others"] },
  { heading: "CAMERA SERIAL NO.", options: ["Others"] },
  { heading: "LENS MODEL", options: ["E PZ 16-50mm F3.5-5.6 OSS II", "Others"] },
  { heading: "LENS SERIAL NO.", options: ["Others"] },
  { heading: "PHOTOGRAPHER", options: ["Others"] },
];

const FILE_GROUPS: Group[] = [
  { heading: "FILE TYPE", options: ["All", "RAW", "JPEG"] },
  { heading: "ORIENTATION", options: ["All", "Landscape", "Portrait"] },
];

const OTHER_GROUPS: Group[] = [
  { heading: "WARNINGS", options: ["All", "With Warnings", "Without Warnings"] },
  { heading: "DUPLICATES", options: ["All", "With Duplicates", "Without Duplicates"] },
  { heading: "FACE", options: ["All", "With Faces", "Without Faces"] },
];

function GroupedMenu({ groups, showChecks }: { groups: Group[]; showChecks: boolean }) {
  // Track the selected option per group; default to "All" where present.
  const [selected, setSelected] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      groups.filter((g) => g.options.includes("All")).map((g) => [g.heading, "All"]),
    ),
  );

  return (
    <div className="py-1">
      {groups.map((group, gi) => (
        <div key={group.heading}>
          {gi > 0 && <div className="mx-2.5 my-1 border-t border-white/[0.06]" />}
          <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold tracking-wider text-neutral-500">
            {group.heading}
          </div>
          {group.options.map((opt) => {
            const isSelected = selected[group.heading] === opt;
            return (
              <button
                key={opt}
                onClick={() => setSelected((prev) => ({ ...prev, [group.heading]: opt }))}
                className="flex w-full items-center justify-between gap-3 px-2.5 py-1.5 text-left text-[13px] text-neutral-200 hover:bg-white/[0.04]"
              >
                <span>{opt}</span>
                {showChecks && isSelected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-neutral-200" strokeWidth={2.5} />
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// --- Dropdown shell: label button + popover with open/close handling -----

function Dropdown({
  label,
  applied = false,
  align,
  width,
  children,
}: {
  label: React.ReactNode;
  /** Filters applied: outlined while closed, so it reads as active. */
  applied?: boolean;
  align: Align;
  width: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={`flex h-6 items-center justify-center gap-1.5 rounded px-1.5 text-[12px] ${
          open
            ? "bg-white/10 text-neutral-100"
            : applied
              ? "bg-white/[0.06] text-neutral-100 ring-1 ring-inset ring-white/20 hover:bg-white/10"
              : "text-neutral-300 hover:bg-white/5"
        }`}
      >
        <span className="flex items-center gap-1.5 whitespace-nowrap">{label}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          strokeWidth={1.75}
        />
      </button>
      {open && (
        <div
          className={`absolute top-full z-20 mt-1 max-h-[70vh] overflow-y-auto rounded-md border border-white/10 bg-[#1c1c1c] shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
          style={{ width }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

const EDIT_STATUS_GROUPS: Group[] = [
  { heading: "EDIT", options: ["All", "Edited", "Not Edited"] },
  { heading: "RETOUCH", options: ["All", "Retouched", "Not Retouched"] },
];

// --- Cull Filters: AI's cull categories as a checkbox tree ---------------
// Its own selection: ticking rows here does NOT switch on the colour / star
// filters in the bar (those are separate filters).
type CullRow = { label: string; count: number; rating: number };
const CULL_TREE: { label: string; count: number; children: CullRow[] }[] = [
  {
    label: "AI Selections",
    count: 124,
    children: [
      { label: "Selected", count: 118, rating: 5 },
      { label: "Highlights", count: 6, rating: 4 },
    ],
  },
  {
    label: "For Review",
    count: 44,
    children: [
      { label: "Blurred", count: 40, rating: 2 },
      { label: "Closed Eyes", count: 4, rating: 1 },
    ],
  },
];
const DUPLICATES_COUNT = 85;
const UNRATED_COUNT = 0;

type Tri = "on" | "off" | "mixed";
function Box({ state }: { state: Tri }) {
  return (
    <span
      className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] ${
        state === "off" ? "border border-white/20" : "bg-[#3b5bff]"
      }`}
    >
      {state === "on" && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
      {state === "mixed" && <Minus className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
    </span>
  );
}

function RatingPill({ rating }: { rating: number }) {
  return (
    <span
      className="ml-auto flex h-4 items-center gap-0.5 rounded px-1 text-[11px] font-medium text-white"
      style={{ backgroundColor: ratingColorHex(rating) }}
    >
      {rating}
      <Star className="h-2.5 w-2.5 fill-current" strokeWidth={0} />
    </span>
  );
}

// Kept outside the menu so ticks survive closing / reopening it.
// Each tab keeps its own Cull Filters ticks: CULL opens with the AI
// Selections (Selected + Highlights) applied; Edit & Retouch starts with none.
type CullScope = "cull" | "edit";
const cullPicked: Record<CullScope, Set<string>> = {
  cull: new Set(["Selected", "Highlights"]),
  edit: new Set(),
};
const cullListeners = new Set<() => void>();
const subscribeCull = (l: () => void) => {
  cullListeners.add(l);
  return () => {
    cullListeners.delete(l);
  };
};

function useCullPicked(scope: CullScope): [Set<string>, (next: Set<string>) => void] {
  const picked = useSyncExternalStore(subscribeCull, () => cullPicked[scope]);
  return [
    picked,
    (next) => {
      cullPicked[scope] = next;
      cullListeners.forEach((l) => l());
    },
  ];
}

function CullFiltersMenu({
  picked,
  setPicked,
}: {
  picked: Set<string>;
  setPicked: (next: Set<string>) => void;
}) {
  const has = (id: string) => picked.has(id);
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(picked);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    setPicked(next);
  };
  const row = "flex w-full items-center gap-2 py-1 text-left text-[12px] hover:bg-white/[0.04]";
  const count = (n: number) => <span className="text-neutral-500">{n}</span>;
  return (
    <div className="py-1">
      {CULL_TREE.map((g) => {
        const on = g.children.filter((c) => has(c.label)).length;
        const state: Tri = on === 0 ? "off" : on === g.children.length ? "on" : "mixed";
        return (
          <div key={g.label}>
            <button
              type="button"
              onClick={() =>
                toggle(
                  g.children.map((c) => c.label),
                  state !== "on",
                )
              }
              className={`${row} px-2.5 text-neutral-100`}
            >
              <Box state={state} />
              {g.label}
              {count(g.count)}
            </button>
            {g.children.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => toggle([c.label], !has(c.label))}
                className={`${row} pl-7 pr-2.5 text-neutral-300`}
              >
                <Box state={has(c.label) ? "on" : "off"} />
                {c.label}
                {count(c.count)}
                <RatingPill rating={c.rating} />
              </button>
            ))}
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => toggle(["Duplicates"], !has("Duplicates"))}
        className={`${row} px-2.5 text-neutral-100`}
      >
        <Box state={has("Duplicates") ? "on" : "off"} />
        Duplicates
        {count(DUPLICATES_COUNT)}
      </button>
      <button
        type="button"
        onClick={() => toggle(["Unrated"], !has("Unrated"))}
        className={`${row} px-2.5 text-neutral-100`}
      >
        <Box state={has("Unrated") ? "on" : "off"} />
        Unrated
        {count(UNRATED_COUNT)}
      </button>
    </div>
  );
}

const PERSON_TINTS = ["#8a6b5c", "#6f5a4e", "#9b7d68", "#7d6658"];

function Avatar({ tint, face, size = 18 }: { tint: string; face?: string; size?: number }) {
  return (
    <span
      className="block shrink-0 rounded-full bg-cover bg-center ring-1 ring-[#1a1a1a]"
      style={{
        width: size,
        height: size,
        background: face
          ? `center / cover url(${face})`
          : `radial-gradient(circle at 50% 38%, #e2c2a8 0 26%, ${tint} 27%)`,
      }}
    />
  );
}

function CheckRow({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-left text-[13px] text-neutral-200 hover:bg-white/[0.04]"
    >
      {children}
      {on && <Check className="ml-auto h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />}
    </button>
  );
}

type FlagState = "none" | "flagged" | "rejected";

// Filter bar: People · Cull Filters · (Edit Status in Edit & Retouch) · Pick / Reject
// flags · rating colors · numbered stars · More. Colors and stars both drive
// the shared rating filter (color ↔ rating), so they stay in sync with the
// grid and the Cull Filters. Cull Filters appear once a cull has run, in every tab.
export function FilterControls({
  ratingFilter,
  onToggleRating,
  cullComplete = false,
  editStatus = false,
}: {
  ratingFilter?: Set<number>;
  onToggleRating?: (rating: number) => void;
  cullComplete?: boolean;
  /** Edit & Retouch tabs: an Edit Status dropdown after Cull Filters. */
  editStatus?: boolean;
}) {
  const [flag, setFlag] = useState<FlagState>("none");
  const [cullPicked, setCullPicked] = useCullPicked(editStatus ? "edit" : "cull");
  const [people, setPeople] = useState<Set<string>>(new Set());
  const PEOPLE = toPeople(useSubjects());
  // Local fallback when used uncontrolled.
  const [localRatings, setLocalRatings] = useState<Set<number>>(new Set());
  const ratings = ratingFilter ?? localRatings;
  const toggleRating =
    onToggleRating ??
    ((r: number) =>
      setLocalRatings((prev) => {
        const next = new Set(prev);
        if (next.has(r)) next.delete(r);
        else next.add(r);
        return next;
      }));

  const iconBtn = (active: boolean) =>
    `flex h-6 w-6 items-center justify-center rounded ${active ? "bg-white/10" : "hover:bg-white/5"}`;

  return (
    <div className="flex items-center gap-0.5">
      {/* People: overlapping faces + caret. */}
      <Dropdown
        label={
          <span className="flex">
            {PEOPLE.slice(0, 3).map((p, i) => (
              <span key={p.id} style={{ marginLeft: i ? -6 : 0 }}>
                <Avatar tint={PERSON_TINTS[i % 4]} face={p.face} size={18} />
              </span>
            ))}
          </span>
        }
        align="left"
        width="200px"
      >
        <div className="py-1">
          {PEOPLE.map((p, i) => (
            <CheckRow
              key={p.id}
              on={people.has(p.id)}
              onClick={() =>
                setPeople((prev) => {
                  const next = new Set(prev);
                  if (next.has(p.id)) next.delete(p.id);
                  else next.add(p.id);
                  return next;
                })
              }
            >
              <Avatar tint={PERSON_TINTS[i % 4]} face={p.face} size={22} />
              {p.name}
              <span className="text-neutral-500">{p.count}</span>
            </CheckRow>
          ))}
        </div>
      </Dropdown>

      {cullComplete && (
        <>
          <Divider />
          <Dropdown
            label={
              <>
                Cull Filters
                {/* How many filters are ticked. */}
                {cullPicked.size > 0 && (
                  <span className="flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-semibold leading-none text-black">
                    {cullPicked.size}
                  </span>
                )}
              </>
            }
            applied={cullPicked.size > 0}
            align="left"
            width="240px"
          >
            <CullFiltersMenu picked={cullPicked} setPicked={setCullPicked} />
          </Dropdown>
        </>
      )}

      {editStatus && (
        <>
          <Divider />
          <Dropdown label="Edit Status" align="left" width="200px">
            <GroupedMenu groups={EDIT_STATUS_GROUPS} showChecks />
          </Dropdown>
        </>
      )}

      <Divider />

      <button
        onClick={() => setFlag((f) => (f === "flagged" ? "none" : "flagged"))}
        aria-label="Picked"
        aria-pressed={flag === "flagged"}
        className={iconBtn(flag === "flagged")}
      >
        <Flag className="h-3.5 w-3.5 fill-current text-neutral-300" strokeWidth={1.5} />
      </button>
      <button
        onClick={() => setFlag((f) => (f === "rejected" ? "none" : "rejected"))}
        aria-label="Rejected"
        aria-pressed={flag === "rejected"}
        className={iconBtn(flag === "rejected")}
      >
        <Flag className="h-3.5 w-3.5 text-neutral-300" strokeWidth={1.5} />
      </button>

      <Divider />

      {COLOR_DOTS.map((c) => (
        <button
          key={c.label}
          onClick={() => toggleRating(c.rating)}
          aria-label={c.label}
          aria-pressed={ratings.has(c.rating)}
          className={iconBtn(ratings.has(c.rating))}
        >
          <span className="h-3 w-3 rounded-full" style={{ backgroundColor: c.value }} />
        </button>
      ))}

      <Divider />

      {[0, 1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          onClick={() => toggleRating(n)}
          aria-label={n === 0 ? "Unrated" : `${n} star${n === 1 ? "" : "s"}`}
          aria-pressed={ratings.has(n)}
          className={iconBtn(ratings.has(n))}
        >
          <NumberedStar value={n} active={ratings.has(n)} />
        </button>
      ))}

      <Divider />

      <Dropdown label="More" align="right" width="280px">
        <GroupedMenu groups={[...FILE_GROUPS, ...CAPTURE_GROUPS, ...OTHER_GROUPS]} showChecks />
      </Dropdown>
    </div>
  );
}
