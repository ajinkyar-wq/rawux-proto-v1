import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowElbowDownLeftIcon,
  BookmarkSimpleIcon,
  FlagIcon,
  MagnifyingGlassIcon,
  SparkleIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  parseTerm,
  termCategory,
  termLabel,
  type ParseContext,
  type Term,
} from "@/lib/semanticSearch/query";
import { ColorSwatch } from "@/features/import/ui-kit/components/ColorSwatch/ColorSwatch";
import { IconTooltip } from "../IconTooltip";
import { StarRatingIcon } from "../RatingStarIcons";
import {
  GROUP_LABEL,
  categoryByName,
  matchCatalog,
  type CatalogCategory,
  type CatalogGroup,
  type SearchCatalog,
} from "./search-catalog";
import { AI_ACCENT, Spinner, ui } from "./search-ui";
import type { ShownChip } from "./filter-chips";
import type { ChipMatch } from "../photo-filters";

// Album search, built to the Figma "New Input Field" (397:39189), its searched
// state (397:46880) and the search dropdown (397:42671).
//
// The dropdown has three views:
//   home      empty field: AI examples, quick rating/flag/label filters, the
//             metadata categories and People.
//   category  a category chip was picked: the field reads "Lens:" and the
//             dropdown lists that category's values.
//   matches   text typed: matching values across every category, then the
//             typed text itself as a search.

export interface SearchStatus {
  isModelReady: boolean;
  /** "Downloading search model", "Indexing 12/34"… empty when idle. */
  message: string;
  /** 0–1 model download progress. */
  progress: number;
  error: string | null;
}

interface SearchBarProps {
  /** The search chips, plus the filter bar's filters shown as chips (./filter-chips). */
  chips: ShownChip[];
  /** A term was picked or typed. The parent decides: filter bar or search chip. */
  onAddTerm: (raw: string, term: Term) => void;
  onRemoveChip: (id: string) => void;
  /** Whether a quick row term (stars, flag, colour) is already applied: shown as on. */
  isTermOn?: (term: Term) => boolean;
  /** A quick row term clicked while on: turn it off. */
  onRemoveTerm?: (term: Term) => void;
  /** Clear every chip (search and filter bar). */
  onClear: () => void;
  /** How the chips combine: all must match (AND) or any one (OR). */
  match: ChipMatch;
  onMatchChange: (match: ChipMatch) => void;
  parseContext: ParseContext;
  catalog: SearchCatalog;
  status: SearchStatus;
  /** Semantic chip texts still waiting on an embedding or the album index. */
  pendingTexts: Set<string>;
  /** Semantic chip texts with no confident hits (showing closest instead). */
  weakTexts: Set<string>;
  resultCount: number | null;
  /** Parked: Save segment (saving the current search/filters) is off for now. */
  onSaveSegment?: (name: string) => void;
  /** AI example queries for the home view. */
  suggestions: string[];
  placeholder?: string;
  /** Where the field sits in its reserved slot, and which way it widens. */
  align?: "center" | "end" | "start";
}

/** One selectable row in the dropdown (keyboard-navigable). */
type Row = {
  key: string;
  label: string;
  term: Term;
  raw: string;
  /** Right-hand muted label (the category, in the matches view). */
  hint?: string;
  ai?: boolean;
  /** Section header shown above this row. */
  header?: string;
};

// The design system's label swatches, as on the filter bar's Tags.
const COLOR_TAGS: Array<{
  value: Extract<Term, { kind: "color" }>["value"];
  label: string;
  color: string;
}> = [
  { value: "green", label: "Green label", color: "var(--ui-color-label-green)" },
  { value: "blue", label: "Blue label", color: "var(--ui-color-label-blue)" },
  { value: "yellow", label: "Yellow label", color: "var(--ui-color-label-yellow)" },
  { value: "red", label: "Red label", color: "var(--ui-color-label-red)" },
  { value: "purple", label: "Purple label", color: "var(--ui-color-label-purple)" },
  { value: "none", label: "No label", color: "var(--ui-color-label-gray)" },
];
const COLOR_DOT = Object.fromEntries(COLOR_TAGS.map((c) => [c.value, c.color]));

const GROUPS: CatalogGroup[] = ["camera", "metadata", "file"];

const chipLabel = (c: ShownChip) => c.label ?? termLabel(c.term);

const FIELD_WIDTH = { idle: 320, active: 440, start: 420 };

const SearchBar = ({
  chips,
  onAddTerm,
  onRemoveChip,
  isTermOn,
  onRemoveTerm,
  onClear,
  match,
  onMatchChange,
  parseContext,
  catalog,
  status,
  pendingTexts,
  weakTexts,
  resultCount,
  onSaveSegment,
  suggestions,
  placeholder = "Search photos",
  align = "center",
}: SearchBarProps) => {
  const [text, setText] = useState("");
  const [category, setCategory] = useState<CatalogCategory | null>(null);
  const [focused, setFocused] = useState(false);
  // Hidden after a pick so the results show; typing or clicking the field reopens it.
  const [menuHidden, setMenuHidden] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // The field's full (active) width, reserved in the layout so the bar around
  // it never reflows while the field widens. The menu anchors here.
  const slotRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const saveBtnRef = useRef<HTMLButtonElement>(null);
  const savePopRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 0 });
  const [savePos, setSavePos] = useState({ top: 0, right: 0 });

  const q = text.trim();
  const view: "home" | "category" | "matches" = category ? "category" : q ? "matches" : "home";

  // ── Rows (the keyboard-navigable part of each view) ────────────────────────
  const rows: Row[] = useMemo(() => {
    const used = new Set(chips.map((c) => c.raw.toLowerCase()));
    if (view === "category" && category) {
      const lc = q.toLowerCase();
      return category.options
        .filter((o) => !lc || o.label.toLowerCase().includes(lc))
        .map((o, k) => ({
          key: `c-${o.label}`,
          label: o.label,
          term: o.term,
          raw: `${category.label}: ${o.label}`,
          header: k === 0 ? category.label : undefined,
        }));
    }
    if (view === "home") {
      return suggestions
        .filter((s) => !used.has(s.toLowerCase()))
        .slice(0, 3)
        .map((s, k) => ({
          key: `s-${s}`,
          label: s,
          term: parseTerm(s, parseContext),
          raw: s,
          ai: true,
          header: k === 0 ? "Try searching for" : undefined,
        }));
    }
    // matches
    const out: Row[] = [];
    for (const { category: c, options } of matchCatalog(catalog, q)) {
      options.forEach((o, k) =>
        out.push({
          key: `m-${c.key}-${o.label}`,
          label: o.label,
          term: o.term,
          raw: `${c.label}: ${o.label}`,
          header: k === 0 ? c.label : undefined,
        }),
      );
    }
    const lc = q.toLowerCase();
    suggestions
      .filter(
        (s) => s.toLowerCase().includes(lc) && s.toLowerCase() !== lc && !used.has(s.toLowerCase()),
      )
      .slice(0, 3)
      .forEach((s, k) =>
        out.push({
          key: `ms-${s}`,
          label: s,
          term: parseTerm(s, parseContext),
          raw: s,
          ai: parseTerm(s, parseContext).kind === "semantic",
          header: k === 0 ? "Suggestions" : undefined,
        }),
      );
    // The typed text itself, read the way Enter would read it.
    const typed = parseTerm(q, parseContext);
    out.push({
      key: "typed",
      label: typed.kind === "semantic" ? `“${q}”` : termLabel(typed),
      term: typed,
      raw: q,
      ai: typed.kind === "semantic",
      hint: termCategory(typed),
      header: typed.kind === "semantic" ? "Search with AI" : "Search",
    });
    return out;
  }, [view, category, q, catalog, suggestions, parseContext, chips]);

  useEffect(() => setHighlight(0), [text, category]);

  const menuOpen = focused && !menuHidden;

  useLayoutEffect(() => {
    if (!menuOpen || !slotRef.current) return;
    // Anchored to the slot (the field's final width), not the widening field:
    // measured once, and again only if the window or bar resizes.
    const measure = () => {
      const r = slotRef.current!.getBoundingClientRect();
      setMenuPos({ top: r.bottom + 4, left: r.left, width: r.width });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(slotRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [menuOpen]);

  // Close the save popover on outside click.
  useEffect(() => {
    if (!saveOpen) return;
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!savePopRef.current?.contains(t) && !saveBtnRef.current?.contains(t)) setSaveOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [saveOpen]);

  // ── Actions ────────────────────────────────────────────────────────────────
  const addTerm = (raw: string, term: Term) => {
    const value = raw.trim();
    if (!value) return;
    onAddTerm(value, term);
    setText("");
    setCategory(null);
    setMenuHidden(true);
  };
  const addRow = (row: Row) => addTerm(row.raw, row.term);

  const openCategory = (c: CatalogCategory) => {
    setCategory(c);
    setText("");
    setMenuHidden(false);
    inputRef.current?.focus();
  };

  const removeChip = (id: string) => onRemoveChip(id);
  const clearAll = () => {
    onClear();
    setText("");
    setCategory(null);
  };

  const onTextChange = (value: string) => {
    setMenuHidden(false);
    // "lens:" drills into the Lens category.
    if (!category && value.endsWith(":")) {
      const c = categoryByName(catalog, value);
      if (c) return openCategory(c);
    }
    setText(value);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setMenuHidden(false);
      if (rows.length) setHighlight((h) => (h + 1) % rows.length);
    } else if (e.key === "ArrowUp" && rows.length) {
      e.preventDefault();
      setHighlight((h) => (h - 1 + rows.length) % rows.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = menuOpen ? rows[highlight] : undefined;
      if (row) addRow(row);
      else if (q && !category) addTerm(q, parseTerm(q, parseContext));
    } else if (e.key === "Backspace" && !text) {
      if (category) setCategory(null);
      else if (chips.length) removeChip(chips[chips.length - 1].id);
    } else if (e.key === "Escape") {
      if (category) setCategory(null);
      else if (text) setText("");
      else if (menuOpen) setMenuHidden(true);
      else inputRef.current?.blur();
    }
    // Keep grid shortcuts (stars, arrows) from firing while typing.
    e.stopPropagation();
  };

  const openSave = () => {
    if (saveBtnRef.current) {
      const r = saveBtnRef.current.getBoundingClientRect();
      setSavePos({ top: r.bottom + 6, right: window.innerWidth - r.right });
    }
    setSaveName(chips.map(chipLabel).join(match === "any" ? " or " : " + "));
    setSaveOpen((o) => !o);
  };
  const submitSave = () => {
    const name = saveName.trim();
    if (!name) return;
    onSaveSegment?.(name);
    setSaveOpen(false);
  };

  const anyWeak = chips.some((c) => c.term.kind === "semantic" && weakTexts.has(c.term.text));
  const active = focused || chips.length > 0 || !!text || !!category;

  // Trailing status inside the field: errors > model download > indexing.
  let statusNode: React.ReactNode = null;
  if (status.error && chips.some((c) => c.term.kind === "semantic")) {
    statusNode = (
      <span
        className="flex items-center gap-1 whitespace-nowrap text-[11px] text-[var(--ui-type-accent--default--error)]"
        title={status.error}
      >
        <WarningCircleIcon size={12} />
        AI search unavailable
      </span>
    );
  } else if (status.message && chips.some((c) => c.term.kind === "semantic")) {
    const pct =
      !status.isModelReady && status.progress > 0 ? ` ${Math.round(status.progress * 100)}%` : "";
    statusNode = (
      <span className="flex items-center gap-1.5 whitespace-nowrap text-[11px] tabular-nums text-[var(--ui-type-2)]">
        <Spinner size={10} />
        {status.message}
        {pct}
      </span>
    );
  }
  // Result count in the field: removed for now (the weak chips still flag "closest" matches).
  /* else if (chips.length > 0 && resultCount != null && !text && !category) {
    statusNode = (
      <span
        className={`whitespace-nowrap text-[11px] tabular-nums ${
          anyWeak ? "text-[var(--ui-type-accent--default--warning)]" : "text-[var(--ui-type-3)]"
        }`}
        title={anyWeak ? "Nothing matched strongly, so these are the closest photos" : undefined}
      >
        {anyWeak ? `Closest ${resultCount}` : `${resultCount}`}
      </span>
    );
  } */

  // ── Dropdown pieces ────────────────────────────────────────────────────────
  const Title = ({ children }: { children: React.ReactNode }) => (
    <div className="px-2 py-1.5 text-[11px] font-semibold uppercase leading-3 tracking-[0.5px] text-[var(--ui-type-3)]">
      {children}
    </div>
  );
  const Divider = () => (
    <div className="flex h-2 shrink-0 items-center" aria-hidden>
      <div className="h-px w-full bg-[var(--ui-edge-6)]" />
    </div>
  );
  const renderRow = (row: Row, k: number) => (
    <div key={row.key} className="flex flex-col">
      {row.header && (
        <>
          {k > 0 && <Divider />}
          <Title>{row.header}</Title>
        </>
      )}
      <button
        role="option"
        aria-selected={highlight === k}
        onMouseEnter={() => setHighlight(k)}
        onClick={() => addRow(row)}
        className={`flex w-full items-center gap-1.5 rounded-[var(--ui-rounded-sm)] px-2 py-2 text-left text-[12px] font-medium leading-4 transition-colors duration-150 ${
          highlight === k
            ? "bg-[var(--ui-surface-clear--default--active)] text-[var(--ui-type-1)]"
            : "text-[var(--ui-type-2)]"
        }`}
      >
        {row.ai && (
          <SparkleIcon size={12} weight="fill" className="shrink-0" style={{ color: AI_ACCENT }} />
        )}
        {row.term.kind === "color" && (
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ background: COLOR_DOT[row.term.value] }}
          />
        )}
        <span className="truncate">{row.label}</span>
        {(row.hint || highlight === k) && (
          <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-[11px] font-normal text-[var(--ui-type-3)]">
            {row.hint}
            {highlight === k && <ArrowElbowDownLeftIcon size={12} />}
          </span>
        )}
      </button>
    </div>
  );

  const iconBtn = (on = false) =>
    `flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--ui-rounded-sm)] transition-colors duration-150 ${ui.focusRing} ${
      on
        ? "bg-[var(--ui-surface-3)] text-[var(--ui-type-0)]"
        : "text-[var(--ui-type-2)] hover:bg-[var(--ui-surface-clear--default--hover)] hover:text-[var(--ui-type-0)]"
    }`;

  // Quick row: each one shows whether it's applied and toggles it. The menu
  // stays open so several can be stacked and the change is visible.
  const quickOn = (term: Term) => isTermOn?.(term) ?? false;
  const toggleQuick = (raw: string, term: Term) => {
    if (quickOn(term)) onRemoveTerm?.(term);
    else onAddTerm(raw, term);
    inputRef.current?.focus();
  };

  const quickFilters = (
    <div className="flex flex-wrap items-center justify-between gap-y-2.5 px-2 py-2">
      <div className="flex items-center gap-1">
        {/* Exact ratings, ticked like the filter bar's stars (several = any of them). */}
        <div className="flex items-center">
          {([0, 1, 2, 3, 4, 5] as const).map((n) => {
            const term: Term = { kind: "stars", cmp: "eq", value: n };
            const on = quickOn(term);
            return (
              <button
                key={n}
                onClick={() => toggleQuick(termLabel(term), term)}
                className={iconBtn(on)}
                aria-pressed={on}
                title={termLabel(term)}
              >
                <StarRatingIcon stars={n} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex items-center gap-1">
        {(
          [
            ["Picked", "picked", "fill"],
            ["Rejected", "rejected", "regular"],
          ] as const
        ).map(([label, value, weight]) => {
          const term: Term = { kind: "flag", value };
          const on = quickOn(term);
          return (
            <button
              key={value}
              onClick={() => toggleQuick(label, term)}
              className={iconBtn(on)}
              aria-pressed={on}
              title={label}
            >
              <FlagIcon size={16} weight={weight} />
            </button>
          );
        })}
      </div>
      <div className="flex items-center">
        {COLOR_TAGS.map((c) => {
          const term: Term = { kind: "color", value: c.value };
          return (
            <ColorSwatch
              key={c.value}
              color={c.color}
              label={c.label}
              active={quickOn(term)}
              onClick={() => toggleQuick(c.label, term)}
            />
          );
        })}
      </div>
    </div>
  );

  const categoryChip = (c: CatalogCategory) => (
    <button
      key={c.key}
      onClick={() => openCategory(c)}
      className={`flex h-6 items-center rounded-[var(--ui-rounded-sm)] bg-[var(--ui-surface-3)] px-2 text-[13px] leading-4 text-[var(--ui-type-2)] transition-colors duration-150 hover:bg-[var(--ui-edge-5)] hover:text-[var(--ui-type-0)] ${ui.focusRing}`}
    >
      {c.label}
    </button>
  );

  // AND / OR: how every chip in the field combines (the filter bar's too).
  // A footer pinned to the menu's bottom edge in every view: a setting on the
  // results, read after the options, not the first thing in the list.
  const matchSwitch = (
    <div className="sticky -bottom-1 -mx-1 -mb-1 mt-1 flex shrink-0 items-center justify-between gap-2 rounded-b-[var(--ui-rounded-lg)] border-t border-[var(--ui-edge-6)] bg-[var(--ui-surface-2)] py-2 pl-3 pr-2">
      <span className="text-[11px] leading-4 text-[var(--ui-type-3)]">
        {match === "all" ? "Photos match every filter" : "Photos match any filter"}
      </span>
      <div
        role="tablist"
        aria-label="How filters combine"
        className="flex items-center rounded-[var(--ui-rounded-sm)] bg-[var(--ui-surface-1)] p-0.5"
      >
        {(
          [
            ["all", "AND", "Photos must match every filter"],
            ["any", "OR", "Photos can match any filter"],
          ] as const
        ).map(([value, label, hint]) => (
          <button
            key={value}
            role="tab"
            aria-selected={match === value}
            title={hint}
            onClick={() => onMatchChange(value)}
            className={`flex h-5 min-w-10 items-center justify-center rounded-[var(--ui-rounded-sm)] px-2 text-[10px] font-semibold leading-3 tracking-[0.5px] transition-colors duration-150 ${ui.focusRing} ${
              match === value
                ? "bg-[var(--ui-surface-3)] text-[var(--ui-type-0)]"
                : "text-[var(--ui-type-3)] hover:text-[var(--ui-type-1)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );

  const people = catalog.people.slice(0, 8);
  const homeExtras = (
    <>
      {rows.length > 0 && <Divider />}
      {quickFilters}
      {GROUPS.map((g) => {
        const cats = catalog.categories.filter((c) => c.group === g);
        if (!cats.length) return null;
        return (
          <div key={g} className="flex flex-col">
            <Divider />
            <Title>{GROUP_LABEL[g]}</Title>
            <div className="flex flex-wrap items-center gap-2.5 px-2 py-2">
              {cats.map(categoryChip)}
            </div>
          </div>
        );
      })}
      {people.length > 0 && (
        <div className="flex flex-col">
          <Divider />
          <Title>People</Title>
          <div className="flex flex-wrap items-center gap-2.5 px-2 py-2">
            {people.map((p) => (
              <button
                key={p.id}
                onClick={() => addTerm(p.name, { kind: "person", id: p.id, name: p.name })}
                title={p.name}
                aria-label={p.name}
                className={`size-10 shrink-0 overflow-hidden rounded-full bg-[var(--ui-surface-3)] ring-offset-2 ring-offset-[var(--ui-surface-2)] transition-shadow duration-150 hover:ring-1 hover:ring-[var(--ui-edge-2)] ${ui.focusRing}`}
              >
                {p.face ? (
                  <img src={p.face} alt="" className="size-full object-cover" draggable={false} />
                ) : (
                  <span className="flex size-full items-center justify-center text-[12px] font-medium text-[var(--ui-type-2)]">
                    {p.name.replace(/^Person\s*/, "P")}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );

  // "start": the view bar's search, left after the view toggles, always full width.
  const fixed = align === "start";
  return (
    <div
      ref={slotRef}
      style={{ width: fixed ? FIELD_WIDTH.start : FIELD_WIDTH.active }}
      className={`relative flex min-w-0 max-w-full items-center ${align === "end" ? "justify-end" : fixed ? "justify-start" : "justify-center"}`}
    >
      <div
        ref={boxRef}
        onMouseDown={(e) => {
          setMenuHidden(false);
          if (e.target !== inputRef.current) {
            e.preventDefault();
            inputRef.current?.focus();
          }
        }}
        style={{ width: active || fixed ? "100%" : `min(${FIELD_WIDTH.idle}px, 100%)` }}
        className={`flex h-7 min-w-0 max-w-full cursor-text items-center gap-1 rounded-[var(--ui-rounded-md)] border-[0.5px] bg-[var(--ui-surface-2)] px-2 transition-[width,border-color] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-[border-color] ${
          focused
            ? "border-[var(--ui-edge-4)]"
            : "border-[var(--ui-edge-6)] hover:border-[var(--ui-edge-5)]"
        }`}
      >
        <MagnifyingGlassIcon size={16} className="shrink-0 text-[var(--ui-type-3)]" />

        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {chips.map((c) => {
            const isSem = c.term.kind === "semantic";
            const pending = isSem && pendingTexts.has((c.term as { text: string }).text);
            const weak = isSem && weakTexts.has((c.term as { text: string }).text);
            const dots =
              c.dots ?? (c.term.kind === "color" ? [COLOR_DOT[c.term.value]] : undefined);
            return (
              <div key={c.id} className="flex shrink-0 items-center gap-1">
                <span
                  title={
                    weak
                      ? "No strong matches, showing the closest photos"
                      : `${c.category ?? termCategory(c.term)}: ${chipLabel(c)}`
                  }
                  className={`group/tag flex h-6 min-w-6 items-center gap-1 whitespace-nowrap rounded-[var(--ui-rounded-sm)] border-[0.5px] border-transparent px-1 text-[12px] font-medium leading-4 backdrop-blur-[2px] ${
                    weak
                      ? "bg-[var(--ui-color-yellow-500)]/12 text-[var(--ui-type-accent--default--warning)]"
                      : "bg-[#11111166] text-[var(--ui-type-0)]"
                  }`}
                >
                  {pending ? (
                    <Spinner size={10} />
                  ) : weak ? (
                    <WarningCircleIcon size={12} />
                  ) : dots ? (
                    <span className="flex items-center">
                      {dots.map((d, k) => (
                        <span
                          key={k}
                          className={`h-2 w-2 rounded-full ring-1 ring-[var(--ui-surface-2)] ${k ? "-ml-0.5" : ""}`}
                          style={{ background: d }}
                        />
                      ))}
                    </span>
                  ) : null}
                  <span className="max-w-[180px] truncate">{chipLabel(c)}</span>
                  <button
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => removeChip(c.id)}
                    className={`-mr-0.5 flex h-4 w-4 items-center justify-center rounded-[var(--ui-rounded-sm)] text-[var(--ui-type-2)] transition-colors duration-150 hover:bg-[var(--ui-surface-clear--default--hover)] hover:text-[var(--ui-type-0)] ${ui.focusRing}`}
                    aria-label={`Remove ${chipLabel(c)}`}
                  >
                    <XIcon size={10} weight="bold" />
                  </button>
                </span>
              </div>
            );
          })}

          {category && (
            <span className="shrink-0 whitespace-nowrap text-[12px] font-medium leading-4 text-[var(--ui-type-0)]">
              {category.label}:
            </span>
          )}

          <input
            ref={inputRef}
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            onFocus={() => {
              setFocused(true);
              setMenuHidden(false);
            }}
            onBlur={() => {
              setFocused(false);
              setCategory(null);
            }}
            onKeyDown={onKeyDown}
            aria-label="Search photos"
            placeholder={chips.length || category ? "" : placeholder}
            className="h-full min-w-[60px] flex-1 bg-transparent text-[12px] font-medium leading-4 text-[var(--ui-type-0)] caret-[var(--ui-type-0)] outline-none placeholder:text-[var(--ui-type-3)]"
          />
        </div>

        {statusNode && <div className="shrink-0 pl-1">{statusNode}</div>}

        {/* PARKED: Save segment (saving search/filters) is off for now. Restore by
            uncommenting this button and passing onSaveSegment.
        (Save segment sat in the field's trailing edge, so it never moved the field.)
        {chips.length > 0 && (
          <IconTooltip label="Save segment" side="bottom">
            <button
              ref={saveBtnRef}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={openSave}
              disabled={!resultCount}
              aria-label="Save segment"
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--ui-rounded-sm)] transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40 ${ui.focusRing} ${
                saveOpen
                  ? "bg-[var(--ui-surface-clear--default--active)] text-[var(--ui-type-0)]"
                  : "text-[var(--ui-type-2)] hover:bg-[var(--ui-surface-clear--default--hover)] hover:text-[var(--ui-type-0)]"
              }`}
            >
              <BookmarkSimpleIcon size={14} weight={saveOpen ? "fill" : "regular"} />
            </button>
          </IconTooltip>
        )}

        */}
        {(chips.length > 0 || text || category) && (
          <button
            onMouseDown={(e) => e.stopPropagation()}
            onClick={clearAll}
            className={`flex h-4 w-4 shrink-0 items-center justify-center text-[var(--ui-type-2)] transition-colors duration-150 hover:text-[var(--ui-type-0)] ${ui.focusRing}`}
            title="Clear search"
          >
            <XIcon size={16} />
          </button>
        )}
      </div>

      {menuOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            onMouseDown={(e) => e.preventDefault() /* keep input focus */}
            className="search-menu-in fixed z-[110] flex max-h-[min(700px,calc(100vh-120px))] flex-col gap-0.5 overflow-y-auto rounded-[var(--ui-rounded-lg)] border border-[var(--ui-edge-5)] bg-[var(--ui-surface-2)] p-1 shadow-[var(--ui-shadow-elevated)]"
            style={{ top: menuPos.top, left: menuPos.left, width: menuPos.width }}
          >
            {rows.map(renderRow)}
            {view === "home" && homeExtras}
            {view === "category" && rows.length === 0 && (
              <>
                <Title>{category?.label}</Title>
                <div className="px-2 py-2 text-[12px] leading-4 text-[var(--ui-type-3)]">
                  No {category?.label.toLowerCase()} matches “{q}”
                </div>
              </>
            )}
            {matchSwitch}
          </div>,
          document.body,
        )}

      {saveOpen &&
        createPortal(
          <div
            ref={savePopRef}
            className={`${ui.surface} flex w-72 flex-col gap-3 p-3`}
            style={{ top: savePos.top, right: savePos.right }}
          >
            <div className="flex flex-col gap-1">
              <span className="text-[13px] font-medium leading-4 text-[var(--ui-type-0)]">
                Save as segment
              </span>
              <span className="text-[11px] leading-4 text-[var(--ui-type-2)]">
                Groups these {resultCount} photo{resultCount === 1 ? "" : "s"} into a segment you
                can cull, edit, retouch or export separately.
              </span>
            </div>
            <input
              autoFocus
              aria-label="Segment name"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") submitSave();
                if (e.key === "Escape") setSaveOpen(false);
              }}
              className={ui.input}
            />
            <div className="flex justify-end gap-1">
              <button onClick={() => setSaveOpen(false)} className={ui.ghostBtn}>
                Cancel
              </button>
              <button onClick={submitSave} disabled={!saveName.trim()} className={ui.primaryBtn}>
                Save
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};

export default SearchBar;
