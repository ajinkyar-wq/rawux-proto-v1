import { useSyncExternalStore } from "react";
import type { Chip } from "@/lib/semanticSearch/query";
import type { FilterScope } from "../photo-filters";

// Search state, kept outside React like the filter bar's (./photo-filters).
//
//   Per album + tab (Cull / Edit & Retouch, like the other filters):
//     the search chips and which set the grid is scoped to.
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

type TabSearch = { chips: Chip[]; scope: SetScope };
type AlbumSets = {
  quickSets: QuickSet[];
  /** Sample photo index → section id, overriding the AI's pick. */
  sectionOverrides: Record<number, string>;
};

const EMPTY_TAB: TabSearch = { chips: [], scope: { type: "all" } };
const EMPTY_SETS: AlbumSets = { quickSets: [], sectionOverrides: {} };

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

export function addQuickSet(album: string, set: QuickSet) {
  const cur = loadSets(album);
  saveSets(album, { ...cur, quickSets: [...cur.quickSets, set] });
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

export function moveToSection(album: string, samples: number[], sectionId: string) {
  const cur = loadSets(album);
  const sectionOverrides = { ...cur.sectionOverrides };
  samples.forEach((n) => (sectionOverrides[n] = sectionId));
  saveSets(album, { ...cur, sectionOverrides });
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
