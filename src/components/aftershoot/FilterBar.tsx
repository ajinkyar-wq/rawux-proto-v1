import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Flag, Minus, Star } from "lucide-react";
import { Divider } from "./primitives";
import { toPeople, useSubjects } from "./faces";
import {
  EDIT_STATUS_SECTIONS,
  filterCount,
  MORE_CAMERA,
  MORE_TOP,
  toggleIn,
  updateFilters,
  useFilters,
  usePhotoFilter,
  type FilterScope,
  type PhotoFilters,
  type Section,
} from "./photo-filters";

// Filter bar (same in every tab and view): Pick / Reject flags · Ratings ·
// Tags · People · Cull Filters (once a cull has run) · Edit Status · More.
// Every filter lives in ./photo-filters (one set per tab), which the grid,
// filmstrip and duplicates strip read. Ratings and Tags (colours) are separate
// filters. Menu counts are how many album photos have each option.

/* ---------------- Shared pieces ---------------- */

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

/** Uppercase section heading inside a menu. */
function Heading({ children }: { children: React.ReactNode }) {
  return (
    <div className="pb-1 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
      {children}
    </div>
  );
}

/** Checkbox · label · count, the row used by every list menu. */
function CheckRow({
  state,
  onClick,
  count,
  indent = false,
  children,
}: {
  state: Tri;
  onClick: () => void;
  count?: number;
  indent?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded py-2 text-left text-[13px] text-neutral-200 hover:text-white ${
        indent ? "pl-5" : ""
      }`}
    >
      <Box state={state} />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count !== undefined && <span className="tabular-nums text-neutral-500">{count}</span>}
    </button>
  );
}

function ClearLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-2 self-start text-[12px] text-neutral-400 underline underline-offset-2 hover:text-white"
    >
      Clear
    </button>
  );
}

/** White count bubble on a dropdown button: how many filters are ticked. */
function CountBadge({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-semibold leading-none text-black">
      {n}
    </span>
  );
}

/* ---------------- Dropdown shell ---------------- */

type Align = "left" | "right";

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
  /** Rendered only while open (its counts scan every photo). */
  children: () => React.ReactNode;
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
          className={`absolute top-full z-50 mt-1.5 flex max-h-[70vh] flex-col overflow-y-auto rounded-lg border border-white/15 bg-[#222] p-3 shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
          style={{ width }}
        >
          {children()}
        </div>
      )}
    </div>
  );
}

/* ---------------- Ratings ---------------- */

// Star with the rating digit cut out of it; 0 (unrated) is a struck-through star.
function RatingStar({ value, active }: { value: number; active: boolean }) {
  const fill = active ? "#f2f2f2" : "#8a8a8a";
  const star = "M8 .8l2.1 4.25 4.7.68-3.4 3.31.8 4.68L8 11.5l-4.2 2.22.8-4.68L1.2 5.73l4.7-.68z";
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden>
      <path fill={fill} d={star} />
      {value === 0 ? (
        <path d="M2 1.5l12 12.5" stroke="#262626" strokeWidth="2.6" />
      ) : (
        <text
          x="8"
          y="8.6"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="6"
          fontWeight="700"
          fill="#262626"
          style={{ fontFamily: "system-ui, -apple-system, sans-serif" }}
        >
          {value}
        </text>
      )}
      {value === 0 && <path d="M2 1.5l12 12.5" stroke={fill} strokeWidth="1.2" />}
    </svg>
  );
}

/** A selectable tile in a row: icon on top, count under it. */
function Tile({
  on,
  label,
  count,
  onClick,
  children,
}: {
  on: boolean;
  label: string;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={`flex flex-1 flex-col items-center gap-1 rounded-md py-2 text-[13px] tabular-nums ${
        on ? "bg-white/10 text-white" : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200"
      }`}
    >
      <span className="flex h-4 items-center">{children}</span>
      {count}
    </button>
  );
}

/* ---------------- Tags (colour labels) ---------------- */

// Colour labels, keyed by the rating they're drawn with. A filter of their
// own: ticking a colour never ticks a star.
const COLOR_DOTS: { label: string; rating: number; value: string }[] = [
  { label: "Green", rating: 5, value: "#1f9d3f" },
  { label: "Blue", rating: 4, value: "#1f7fe0" },
  { label: "Red", rating: 2, value: "#ea4040" },
  { label: "Yellow", rating: 3, value: "#d6990f" },
  { label: "Purple", rating: 1, value: "#8b5cf6" },
  { label: "None", rating: 0, value: "#5c5c5c" },
];

/* ---------------- Cull Filters ---------------- */

const CULL_MENU: { label: string; children: { label: string }[] }[] = [
  { label: "AI Selections", children: [{ label: "Highlights" }, { label: "Selected" }] },
  {
    label: "For Review",
    children: [{ label: "Maybe" }, { label: "Blurred" }, { label: "Closed Eyes" }],
  },
];

/* ---------------- People ---------------- */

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

/* ---------------- The bar ---------------- */

export function FilterControls({
  scope,
  cullComplete = false,
  showCullFilters = true,
}: {
  /** Which tab's filters this bar shows and edits. */
  scope: FilterScope;
  cullComplete?: boolean;
  /** Off where the side panel already shows Cull Filters (Culling grid). */
  showCullFilters?: boolean;
}) {
  const f = useFilters(scope);
  const set = (patch: Partial<PhotoFilters>) => updateFilters(scope, patch);
  const PEOPLE = toPeople(useSubjects());
  const { count } = usePhotoFilter();

  const iconBtn = (active: boolean) =>
    `flex h-6 w-6 items-center justify-center rounded ${active ? "bg-white/10" : "hover:bg-white/5"}`;

  const sectionList = (
    kind: "edit" | "more",
    sections: Section[],
    picked: Set<string>,
    onChange: (s: Set<string>) => void,
  ) =>
    sections.map((sec) => (
      <div key={sec.heading} className="mb-3 last:mb-0">
        <Heading>{sec.heading}</Heading>
        {sec.options.map((opt) => {
          const id = `${sec.heading}/${opt}`;
          return (
            <CheckRow
              key={id}
              state={picked.has(id) ? "on" : "off"}
              count={count(`${kind}:${id}`)}
              onClick={() => onChange(toggleIn(picked, id))}
            >
              {opt}
            </CheckRow>
          );
        })}
      </div>
    ));

  return (
    <div className="flex items-center gap-0.5">
      <button
        onClick={() => set({ flag: f.flag === "flagged" ? "none" : "flagged" })}
        aria-label="Picked"
        aria-pressed={f.flag === "flagged"}
        className={iconBtn(f.flag === "flagged")}
      >
        <Flag className="h-3.5 w-3.5 fill-current text-neutral-300" strokeWidth={1.5} />
      </button>
      <button
        onClick={() => set({ flag: f.flag === "rejected" ? "none" : "rejected" })}
        aria-label="Rejected"
        aria-pressed={f.flag === "rejected"}
        className={iconBtn(f.flag === "rejected")}
      >
        <Flag className="h-3.5 w-3.5 text-neutral-300" strokeWidth={1.5} />
      </button>

      <Divider />

      {/* Ratings: a row of star tiles (unrated, 1–5), each with its count. */}
      <Dropdown
        label={
          <>
            <Star className="h-3.5 w-3.5 fill-current text-neutral-300" strokeWidth={1.5} />
            Ratings
            <CountBadge n={f.ratings.size} />
          </>
        }
        applied={f.ratings.size > 0}
        align="right"
        width="264px"
      >
        {() => (
          <>
            <Heading>Ratings</Heading>
            <div className="mt-1 flex gap-1">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <Tile
                  key={n}
                  on={f.ratings.has(n)}
                  label={n === 0 ? "Unrated" : `${n} star${n === 1 ? "" : "s"}`}
                  count={count(`ratings:${n}`)}
                  onClick={() => set({ ratings: toggleIn(f.ratings, n) })}
                >
                  <RatingStar value={n} active={f.ratings.has(n)} />
                </Tile>
              ))}
            </div>
            <ClearLink onClick={() => set({ ratings: new Set() })} />
          </>
        )}
      </Dropdown>

      <Divider />

      {/* Tags: a row of colour tiles, each with its count. */}
      <Dropdown
        label={
          <>
            Tags
            <span className="flex">
              {COLOR_DOTS.slice(0, 3).map((c, i) => (
                <span
                  key={c.label}
                  className="block h-3 w-3 rounded-full ring-1 ring-[#1a1a1a]"
                  style={{ backgroundColor: c.value, marginLeft: i ? -4 : 0 }}
                />
              ))}
            </span>
            <CountBadge n={f.colors.size} />
          </>
        }
        applied={f.colors.size > 0}
        align="right"
        width="264px"
      >
        {() => (
          <>
            <Heading>Colors</Heading>
            <div className="mt-1 flex gap-1">
              {COLOR_DOTS.map((c) => {
                const on = f.colors.has(c.rating);
                return (
                  <Tile
                    key={c.label}
                    on={on}
                    label={c.label}
                    count={count(`colors:${c.rating}`)}
                    onClick={() => set({ colors: toggleIn(f.colors, c.rating) })}
                  >
                    <span
                      className={`block h-3 w-3 rounded-full ${
                        on ? "ring-2 ring-white ring-offset-2 ring-offset-[#303030]" : ""
                      }`}
                      style={{ backgroundColor: c.value }}
                    />
                  </Tile>
                );
              })}
            </div>
            <ClearLink onClick={() => set({ colors: new Set() })} />
          </>
        )}
      </Dropdown>

      <Divider />

      {/* People: first three faces + how many more; the menu is a face grid. */}
      <Dropdown
        label={
          <span className="flex items-center">
            {PEOPLE.slice(0, 3).map((p, i) => (
              <span key={p.id} style={{ marginLeft: i ? -6 : 0 }}>
                <Avatar tint={PERSON_TINTS[i % 4]} face={p.face} size={18} />
              </span>
            ))}
            {PEOPLE.length > 3 && (
              <span className="-ml-1 rounded-full bg-neutral-200 px-1 text-[10px] font-semibold leading-[14px] text-black ring-1 ring-[#1a1a1a]">
                +{PEOPLE.length - 3}
              </span>
            )}
          </span>
        }
        applied={f.people.size > 0}
        // Opens to the left, so the side panel on the right can't cover it.
        align="right"
        width="500px"
      >
        {() => (
          <>
            <div className="flex items-center justify-between pb-3">
              <Heading>People</Heading>
              {/* Photos with any of the picked people, or all of them together. */}
              <div className="flex rounded-md bg-black/40 p-0.5 text-[12px]">
                {(
                  [
                    ["any", "At least One"],
                    ["all", "Everyone"],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => set({ peopleMatch: k })}
                    className={`rounded px-2 py-0.5 ${
                      f.peopleMatch === k
                        ? "bg-[#303030] text-white"
                        : "text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-6 gap-x-2 gap-y-3">
              {PEOPLE.map((p, i) => {
                const on = f.people.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    aria-label={p.name}
                    onClick={() => set({ people: toggleIn(f.people, p.id) })}
                    className="flex flex-col items-center gap-1"
                  >
                    <span
                      className={`relative rounded-full ${
                        on ? "ring-2 ring-[#3b5bff] ring-offset-2 ring-offset-[#222]" : ""
                      }`}
                    >
                      <Avatar tint={PERSON_TINTS[i % 4]} face={p.face} size={68} />
                      {on && (
                        <span className="absolute -bottom-0.5 -right-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[#3b5bff] ring-2 ring-[#222]">
                          <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />
                        </span>
                      )}
                    </span>
                    <span
                      className={`text-[12px] tabular-nums ${on ? "font-medium text-white" : "text-neutral-500"}`}
                    >
                      {/* Detected people: photos they're in; placeholders keep their mock count. */}
                      {p.face ? count(`people:${p.id}`) : p.count}
                    </span>
                  </button>
                );
              })}
            </div>
            <ClearLink onClick={() => set({ people: new Set() })} />
          </>
        )}
      </Dropdown>

      {cullComplete && showCullFilters && (
        <>
          <Divider />
          <Dropdown
            label={
              <>
                Cull Filters
                <CountBadge n={f.cull.size} />
              </>
            }
            applied={f.cull.size > 0}
            align="right"
            width="210px"
          >
            {() => (
              <>
                {CULL_MENU.map((g) => {
                  const ids = g.children.map((c) => c.label);
                  const on = ids.filter((id) => f.cull.has(id)).length;
                  const state: Tri = on === 0 ? "off" : on === ids.length ? "on" : "mixed";
                  return (
                    <div key={g.label}>
                      <CheckRow
                        state={state}
                        count={g.children.reduce((n, c) => n + count(`cull:${c.label}`), 0)}
                        onClick={() => {
                          const next = new Set(f.cull);
                          ids.forEach((id) => (state === "on" ? next.delete(id) : next.add(id)));
                          set({ cull: next });
                        }}
                      >
                        {g.label}
                      </CheckRow>
                      {g.children.map((c) => (
                        <CheckRow
                          key={c.label}
                          indent
                          state={f.cull.has(c.label) ? "on" : "off"}
                          count={count(`cull:${c.label}`)}
                          onClick={() => set({ cull: toggleIn(f.cull, c.label) })}
                        >
                          {c.label}
                        </CheckRow>
                      ))}
                    </div>
                  );
                })}
                <ClearLink onClick={() => set({ cull: new Set() })} />
              </>
            )}
          </Dropdown>
        </>
      )}

      <Divider />

      <Dropdown
        label={
          <>
            Edit Status
            <CountBadge n={f.edit.size} />
          </>
        }
        applied={f.edit.size > 0}
        align="right"
        width="150px"
      >
        {() => (
          <>
            {sectionList("edit", EDIT_STATUS_SECTIONS, f.edit, (edit) => set({ edit }))}
            <ClearLink onClick={() => set({ edit: new Set() })} />
          </>
        )}
      </Dropdown>

      <Divider />

      <Dropdown
        label={
          <>
            More
            <CountBadge n={f.more.size} />
          </>
        }
        applied={f.more.size > 0}
        align="right"
        width="460px"
      >
        {() => (
          <>
            <div className="grid grid-cols-2 gap-x-6">
              {MORE_TOP.map((col, i) => (
                <div key={i}>{sectionList("more", col, f.more, (more) => set({ more }))}</div>
              ))}
            </div>
            <div className="-mx-3 my-3 h-px shrink-0 bg-white/10" />
            <div className="grid grid-cols-2 gap-x-6">
              {MORE_CAMERA.map((col, i) => (
                <div key={i}>{sectionList("more", col, f.more, (more) => set({ more }))}</div>
              ))}
            </div>
            <ClearLink onClick={() => set({ more: new Set() })} />
          </>
        )}
      </Dropdown>
    </div>
  );
}

/* ---------------- The funnel's panel ---------------- */

/** Small uppercase section title, as in the search dropdown. */
function PanelTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between pb-2">
      <span className="text-[11px] font-semibold uppercase leading-3 tracking-[0.5px] text-[var(--ui-type-3)]">
        {children}
      </span>
      {aside}
    </div>
  );
}

/**
 * Every filter in one panel that hangs off the view bar's funnel, instead of a
 * second bar of dropdowns. Sections stack in the order photographers reach
 * for them (flags, rating, labels, people), the long tail folded under More.
 * Changes apply as you click; the panel stays open so filters can be stacked.
 */
export function FilterPanel({
  scope,
  cullComplete = false,
  showCullFilters = true,
  anchorRef,
  onClose,
}: {
  scope: FilterScope;
  cullComplete?: boolean;
  /** Off where the side panel already shows Cull Filters (Culling grid). */
  showCullFilters?: boolean;
  /** The funnel; the panel lines up with its right edge. */
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const f = useFilters(scope);
  const set = (patch: Partial<PhotoFilters>) => updateFilters(scope, patch);
  const PEOPLE = toPeople(useSubjects());
  const { count } = usePhotoFilter();
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const [moreOpen, setMoreOpen] = useState(f.more.size > 0);

  useLayoutEffect(() => {
    const measure = () => {
      const r = anchorRef.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 4, right: window.innerWidth - r.right });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [anchorRef]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !anchorRef.current?.contains(t)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchorRef, onClose]);

  const applied = filterCount(f);
  const sectionList = (
    kind: "edit" | "more",
    sections: Section[],
    picked: Set<string>,
    onChange: (s: Set<string>) => void,
  ) =>
    sections.map((sec) => (
      <div key={sec.heading} className="mb-2 last:mb-0">
        <div className="pb-0.5 text-[11px] text-[var(--ui-type-3)]">{sec.heading}</div>
        {sec.options.map((opt) => {
          const id = `${sec.heading}/${opt}`;
          return (
            <CheckRow
              key={id}
              state={picked.has(id) ? "on" : "off"}
              count={count(`${kind}:${id}`)}
              onClick={() => onChange(toggleIn(picked, id))}
            >
              {opt}
            </CheckRow>
          );
        })}
      </div>
    ));
  const divider = <div className="-mx-3 my-3 h-px shrink-0 bg-[var(--ui-edge-6)]" />;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Filters"
      className="fixed z-[110] flex max-h-[min(720px,calc(100vh-120px))] w-[340px] flex-col overflow-hidden rounded-[var(--ui-rounded-lg)] border border-[var(--ui-edge-5)] bg-[var(--ui-surface-2)] shadow-[var(--ui-shadow-elevated)]"
      style={{ top: pos?.top ?? 0, right: pos?.right ?? 0, visibility: pos ? "visible" : "hidden" }}
    >
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--ui-edge-6)] px-3">
        <span className="text-[13px] font-medium text-[var(--ui-type-1)]">
          Filters
          {applied > 0 && (
            <span className="ml-1.5 tabular-nums text-[var(--ui-type-3)]">{applied}</span>
          )}
        </span>
        <button
          type="button"
          disabled={applied === 0}
          onClick={() =>
            set({
              flag: "none",
              ratings: new Set(),
              colors: new Set(),
              people: new Set(),
              cull: new Set(),
              edit: new Set(),
              more: new Set(),
            })
          }
          className="text-[12px] text-[var(--ui-type-2)] hover:text-[var(--ui-type-0)] disabled:pointer-events-none disabled:opacity-40"
        >
          Clear all
        </button>
      </div>

      <div className="flex flex-col overflow-y-auto p-3">
        <PanelTitle>Flags</PanelTitle>
        <div className="flex gap-1">
          {(
            [
              ["flagged", "Picked", true],
              ["rejected", "Rejected", false],
            ] as const
          ).map(([value, label, filled]) => {
            const on = f.flag === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                onClick={() => set({ flag: on ? "none" : value })}
                className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md text-[12px] ${
                  on
                    ? "bg-white/10 text-white"
                    : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200"
                }`}
              >
                <Flag className={`h-3.5 w-3.5 ${filled ? "fill-current" : ""}`} strokeWidth={1.5} />
                {label}
              </button>
            );
          })}
        </div>

        {divider}
        <PanelTitle>Rating</PanelTitle>
        <div className="flex gap-1">
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <Tile
              key={n}
              on={f.ratings.has(n)}
              label={n === 0 ? "Unrated" : `${n} star${n === 1 ? "" : "s"}`}
              count={count(`ratings:${n}`)}
              onClick={() => set({ ratings: toggleIn(f.ratings, n) })}
            >
              <RatingStar value={n} active={f.ratings.has(n)} />
            </Tile>
          ))}
        </div>

        {divider}
        <PanelTitle>Colour labels</PanelTitle>
        <div className="flex gap-1">
          {COLOR_DOTS.map((c) => {
            const on = f.colors.has(c.rating);
            return (
              <Tile
                key={c.label}
                on={on}
                label={c.label}
                count={count(`colors:${c.rating}`)}
                onClick={() => set({ colors: toggleIn(f.colors, c.rating) })}
              >
                <span
                  className={`block h-3 w-3 rounded-full ${
                    on ? "ring-2 ring-white ring-offset-2 ring-offset-[#303030]" : ""
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              </Tile>
            );
          })}
        </div>

        {PEOPLE.length > 0 && (
          <>
            {divider}
            <PanelTitle
              aside={
                <div className="flex rounded-md bg-black/40 p-0.5 text-[11px]">
                  {(
                    [
                      ["any", "At least one"],
                      ["all", "Everyone"],
                    ] as const
                  ).map(([k, l]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => set({ peopleMatch: k })}
                      className={`rounded px-2 py-0.5 ${
                        f.peopleMatch === k
                          ? "bg-[#303030] text-white"
                          : "text-neutral-400 hover:text-neutral-200"
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              }
            >
              People
            </PanelTitle>
            <div className="grid grid-cols-6 gap-x-2 gap-y-2">
              {PEOPLE.map((p, i) => {
                const on = f.people.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    aria-label={p.name}
                    title={p.name}
                    onClick={() => set({ people: toggleIn(f.people, p.id) })}
                    className="flex flex-col items-center gap-1"
                  >
                    <span
                      className={`rounded-full ${
                        on ? "ring-2 ring-[#3b5bff] ring-offset-2 ring-offset-[#242424]" : ""
                      }`}
                    >
                      <Avatar tint={PERSON_TINTS[i % 4]} face={p.face} size={40} />
                    </span>
                    <span
                      className={`text-[11px] tabular-nums ${on ? "text-white" : "text-neutral-500"}`}
                    >
                      {p.face ? count(`people:${p.id}`) : p.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {cullComplete && showCullFilters && (
          <>
            {divider}
            <PanelTitle>Cull filters</PanelTitle>
            {CULL_MENU.map((g) => {
              const ids = g.children.map((c) => c.label);
              const on = ids.filter((id) => f.cull.has(id)).length;
              const state: Tri = on === 0 ? "off" : on === ids.length ? "on" : "mixed";
              return (
                <div key={g.label}>
                  <CheckRow
                    state={state}
                    count={g.children.reduce((n, c) => n + count(`cull:${c.label}`), 0)}
                    onClick={() => {
                      const next = new Set(f.cull);
                      ids.forEach((id) => (state === "on" ? next.delete(id) : next.add(id)));
                      set({ cull: next });
                    }}
                  >
                    {g.label}
                  </CheckRow>
                  {g.children.map((c) => (
                    <CheckRow
                      key={c.label}
                      indent
                      state={f.cull.has(c.label) ? "on" : "off"}
                      count={count(`cull:${c.label}`)}
                      onClick={() => set({ cull: toggleIn(f.cull, c.label) })}
                    >
                      {c.label}
                    </CheckRow>
                  ))}
                </div>
              );
            })}
          </>
        )}

        {divider}
        <PanelTitle>Edit status</PanelTitle>
        <div className="grid grid-cols-2 gap-x-4">
          {sectionList("edit", EDIT_STATUS_SECTIONS, f.edit, (edit) => set({ edit }))}
        </div>

        {divider}
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
          className="flex items-center justify-between text-left"
        >
          <span className="text-[11px] font-semibold uppercase leading-3 tracking-[0.5px] text-[var(--ui-type-3)]">
            More
            {f.more.size > 0 && (
              <span className="ml-1.5 normal-case tracking-normal text-[var(--ui-type-2)]">
                {f.more.size}
              </span>
            )}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[var(--ui-type-3)] transition-transform ${moreOpen ? "rotate-180" : ""}`}
            strokeWidth={1.75}
          />
        </button>
        {moreOpen && (
          <div className="grid grid-cols-2 gap-x-4 pt-3">
            {[...MORE_TOP, ...MORE_CAMERA].map((col, i) => (
              <div key={i}>{sectionList("more", col, f.more, (more) => set({ more }))}</div>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
