import { useSyncExternalStore } from "react";
import type { Chip } from "@/lib/semanticSearch/query";
import type { ChipMatch, FilterScope } from "../photo-filters";

// Search state, kept outside React like the filter bar's (./photo-filters).
//
//   Per album + tab (Cull / Edit & Retouch, like the other filters):
//     the search chips, how they combine (AND / OR), and which set the grid
//     is scoped to.
//   Per album: the quick sets saved there and the user's corrections to the
//     AI sections. Kept for this browser session (sessionStorage).

/** What the grid is scoped to before the search query applies. */
export type SetScope =
  { type: "all" } | { type: "section"; id: string } | { type: "quickset"; id: string };

/** A user-saved group of album images (usually the results of a search). */
export type QuickSet = {
  id: string;
  name: string;
  /** Album image ids; their duplicates come along. */
  images: number[];
  /** The chip texts that produced it. */
  query: string[];
  createdAt: number;
};

type TabSearch = { chips: Chip[]; scope: SetScope; match: ChipMatch };
export type AlbumSets = {
  quickSets: QuickSet[];
  /** Sample photo index → section id, overriding the AI's pick. */
  sectionOverrides: Record<number, string>;
  /** The segments setup was confirmed for this album (asked once, on first list view). */
  segmentsSetUp: boolean;
  /** AI sections deleted from this album; their photos become Unassigned. */
  removedSections: string[];
  /**
   * What's been run on a segment with its own settings, by segment key
   * (`sec-<id>` for an AI section, the quick set id otherwise): action →
   * label shown on its card ("Automated cull", "AI profile: Moody"…).
   */
  applied: Record<string, Partial<Record<SegmentRunKind, string>>>;
  /** The user's order for the list view's segment cards (group ids); unlisted ones follow. */
  segmentOrder: string[];
};

export type SegmentRunKind = "cull" | "edit" | "retouch" | "export";

const EMPTY_TAB: TabSearch = { chips: [], scope: { type: "all" }, match: "all" };
const EMPTY_SETS: AlbumSets = {
  quickSets: [],
  sectionOverrides: {},
  segmentsSetUp: false,
  removedSections: [],
  applied: {},
  segmentOrder: [],
};

const tabs = new Map<string, TabSearch>();
const albums = new Map<string, AlbumSets>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

const tabKey = (album: string, scope: FilterScope) => `${album}::${scope}`;
const storageKey = (album: string) => `search.sets.v1::${album}`;

function loadSets(album: string): AlbumSets {
  const hit = albums.get(album);
  if (hit) return hit;
  let sets = EMPTY_SETS;
  try {
    const raw =
      typeof sessionStorage !== "undefined" ? sessionStorage.getItem(storageKey(album)) : null;
    if (raw) sets = { ...EMPTY_SETS, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  albums.set(album, sets);
  return sets;
}

function saveSets(album: string, next: AlbumSets) {
  albums.set(album, next);
  try {
    sessionStorage.setItem(storageKey(album), JSON.stringify(next));
  } catch {
    /* quota / private mode */
  }
  notify();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/* ---------------- Per tab ---------------- */

export function useTabSearch(album: string, scope: FilterScope): TabSearch {
  const get = () => tabs.get(tabKey(album, scope)) ?? EMPTY_TAB;
  return useSyncExternalStore(subscribe, get, () => EMPTY_TAB);
}

export function updateTabSearch(album: string, scope: FilterScope, patch: Partial<TabSearch>) {
  const key = tabKey(album, scope);
  tabs.set(key, { ...(tabs.get(key) ?? EMPTY_TAB), ...patch });
  notify();
}

/* ---------------- Per album ---------------- */

export function useAlbumSets(album: string): AlbumSets {
  return useSyncExternalStore(
    subscribe,
    () => loadSets(album),
    () => EMPTY_SETS,
  );
}

// One segment per photo. Putting photos in a segment (saving a search, Move
// here) takes them out of every other user segment; a user segment also
// outranks the AI's section (use-album-search segmentOfImage), so moving into
// a section takes them out of the user segments.
const withoutImages = (quickSets: QuickSet[], images: number[], keep?: string) => {
  const drop = new Set(images);
  return quickSets.map((q) =>
    q.id === keep ? q : { ...q, images: q.images.filter((i) => !drop.has(i)) },
  );
};

export function addQuickSet(album: string, set: QuickSet) {
  const cur = loadSets(album);
  saveSets(album, { ...cur, quickSets: [...withoutImages(cur.quickSets, set.images), set] });
}

/** Move album images into a user segment (out of whatever segment they were in). */
export function moveToQuickSet(album: string, id: string, images: number[]) {
  const cur = loadSets(album);
  const quickSets = withoutImages(cur.quickSets, images, id).map((q) =>
    q.id === id ? { ...q, images: [...new Set([...q.images, ...images])] } : q,
  );
  saveSets(album, { ...cur, quickSets });
}

export function updateQuickSet(album: string, id: string, update: (q: QuickSet) => QuickSet) {
  const cur = loadSets(album);
  saveSets(album, { ...cur, quickSets: cur.quickSets.map((q) => (q.id === id ? update(q) : q)) });
}

export function deleteQuickSet(album: string, id: string) {
  const cur = loadSets(album);
  saveSets(album, { ...cur, quickSets: cur.quickSets.filter((q) => q.id !== id) });
  // A deleted set can't stay the grid's scope in either tab.
  (["cull", "edit"] as FilterScope[]).forEach((scope) => {
    const t = tabs.get(tabKey(album, scope));
    if (t?.scope.type === "quickset" && t.scope.id === id)
      updateTabSearch(album, scope, { scope: { type: "all" } });
  });
}

export function removeSection(album: string, sectionId: string) {
  const cur = loadSets(album);
  saveSets(album, { ...cur, removedSections: [...new Set([...cur.removedSections, sectionId])] });
  // The grid can't stay scoped to a deleted section.
  (["cull", "edit"] as FilterScope[]).forEach((scope) => {
    const t = tabs.get(tabKey(album, scope));
    if (t?.scope.type === "section" && t.scope.id === sectionId)
      updateTabSearch(album, scope, { scope: { type: "all" } });
  });
}

export function setSegmentOrder(album: string, order: string[]) {
  const cur = loadSets(album);
  saveSets(album, { ...cur, segmentOrder: order });
}

export function markSegmentApplied(
  album: string,
  key: string,
  kind: SegmentRunKind,
  label: string,
) {
  const cur = loadSets(album);
  saveSets(album, {
    ...cur,
    applied: { ...cur.applied, [key]: { ...cur.applied[key], [kind]: label } },
  });
}

/** Segments setup confirmed with `picked`: a deleted section picked again comes back. */
export function markSegmentsSetUp(album: string, picked: string[] = []) {
  const cur = loadSets(album);
  const removedSections = cur.removedSections.filter((id) => !picked.includes(id));
  saveSets(album, { ...cur, segmentsSetUp: true, removedSections });
}

/** Move album images (and their sample photos) into an AI section, out of any user segment. */
export function moveToSection(
  album: string,
  images: number[],
  samples: number[],
  sectionId: string,
) {
  const cur = loadSets(album);
  const sectionOverrides = { ...cur.sectionOverrides };
  samples.forEach((n) => (sectionOverrides[n] = sectionId));
  saveSets(album, {
    ...cur,
    sectionOverrides,
    quickSets: withoutImages(cur.quickSets, images),
  });
}

/* ---------------- User preference: which AI segments to organise into ---------------- */

// Kept across sessions (localStorage): it's how this photographer likes their
// albums organised, not a property of one album.
const PREFS_KEY = "search.segmentPrefs.v1";
let segmentPicks: string[] | null = null;

function loadPicks(fallback: string[]): string[] {
  if (segmentPicks) return segmentPicks;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(PREFS_KEY) : null;
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(parsed) && parsed.length) segmentPicks = parsed.map(String);
  } catch {
    /* ignore */
  }
  return segmentPicks ?? fallback;
}

/** The wedding segments the user wants albums organised into. */
export function useSegmentPicks(fallback: string[]): string[] {
  return useSyncExternalStore(
    subscribe,
    () => loadPicks(fallback),
    () => fallback,
  );
}

export function setSegmentPicks(ids: string[]) {
  segmentPicks = ids;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(ids));
  } catch {
    /* quota / private mode */
  }
  notify();
}
