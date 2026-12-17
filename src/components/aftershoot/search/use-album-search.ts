import { useEffect, useMemo } from "react";
import {
  matchSemantic,
  matchTerm,
  type Chip,
  type ParseContext,
  type PhotoFacts,
  type SemanticMatches,
} from "@/lib/semanticSearch/query";
import {
  DEFAULT_WEDDING_SECTIONS,
  WEDDING_SECTIONS,
  classifySection,
  dot,
} from "@/lib/semanticSearch/sections";
import { photoSample } from "../cull-data";
import { imageOf } from "../duplicates";
import { metaFor } from "../loupe/image-meta";
import { toPeople } from "../faces";
import {
  MORE_CAMERA,
  hasPerson,
  photoProperties,
  type ChipMatch,
  type FilterContext,
  type FilterScope,
} from "../photo-filters";
import { RATING_TO_COLOR_NAME } from "../rating";
import {
  requestTexts,
  sampleEmbedding,
  sectionPromptEmbeddings,
  statusMessage,
  textEmbedding,
  useSemanticIndexStatus,
} from "./semantic-index";
import {
  useAlbumSets,
  useSegmentPicks,
  useTabSearch,
  type AlbumSets,
  type QuickSet,
  type SetScope,
} from "./search-store";
import { buildCatalog, type SearchCatalog } from "./search-catalog";

/** RAW extension by camera maker; JPEGs are .JPG whatever the body. */
const rawExtension = (body: string) =>
  /nikon/i.test(body) ? "NEF" : /sony/i.test(body) ? "ARW" : /canon/i.test(body) ? "CR3" : "RAW";

/** CLIP prompt template; plain phrases score better wrapped as a caption. */
const promptOf = (text: string) => `a photo of ${text}`;

// The first three are the Figma dropdown's "Try searching for".
const SEMANTIC_EXAMPLES = [
  "bride walking down the aisle",
  "first dance",
  "cake cutting",
  "ring close-up",
  "group photo with family",
  "candid laughter",
];
const PROPERTY_EXAMPLES = [
  "4 stars and above",
  "picked",
  "closed eyes",
  "blurred",
  "ISO above 1600",
  "between 6 PM and 8 PM",
  "f/1.2",
  "RAW",
  "vertical",
];

const minutesOf = (time: string) => {
  const m = /(\d{1,2}):(\d{2})/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};
const shutterSeconds = (s: string) => {
  const frac = /1\s*\/\s*(\d+(?:\.\d+)?)/.exec(s);
  return frac ? 1 / Number(frac[1]) : parseFloat(s);
};

export type SectionCount = { id: string; name: string; count: number };
/** A segment: an AI section or the user's own (a quick set). */
export type SegmentId = { type: "section" | "quickset"; id: string };
export type QuickSetCount = { id: string; name: string; count: number };

export type AlbumSearch = {
  chips: Chip[];
  scope: SetScope;
  parseContext: ParseContext;
  suggestions: string[];
  /** How the chips combine (AND / OR). The filter bar's chips follow it too. */
  match: ChipMatch;
  /** The set the grid is scoped to, as a photo predicate; undefined for All. */
  scopePredicate: ((id: number) => boolean) | undefined;
  /** The search chips, combined by `match`; undefined with no chips. */
  chipsPredicate: ((id: number) => boolean) | undefined;
  /** Semantic chip texts still waiting on an embedding or the album index. */
  pending: Set<string>;
  /** Semantic chip texts with no confident hits (showing closest instead). */
  weak: Set<string>;
  /** null while organising; [] when this album has no AI sections. */
  sections: SectionCount[] | null;
  sectionsEnabled: boolean;
  quickSets: QuickSetCount[];
  rawQuickSets: QuickSet[];
  /** Sample photo index → section id. */
  sectionOfSample: (n: number) => string | undefined;
  /** The one segment an album image is in; undefined = Unassigned. */
  segmentOfImage: (image: number) => SegmentId | undefined;
  status: { isModelReady: boolean; message: string; progress: number; error: string | null };
  sectionsStatus: string;
  /** Everything the search dropdown can offer for this album. */
  catalog: SearchCatalog;
  /** The user's segment preference (wedding section ids). */
  segmentPicks: string[];
  /** The segments setup was confirmed for this album. */
  segmentsSetUp: boolean;
  /** What's been run on each segment with its own settings. */
  applied: AlbumSets["applied"];
  /** The user's order for the segment cards. */
  segmentOrder: string[];
};

export function useAlbumSearch({
  album,
  scope,
  ctx,
  total,
  sectionsEnabled,
}: {
  album: string;
  scope: FilterScope;
  ctx: FilterContext;
  /** Album image count. */
  total: number;
  /** AI sections are wedding-only for the POC. */
  sectionsEnabled: boolean;
}): AlbumSearch {
  const { chips, scope: setScope, match } = useTabSearch(album, scope);
  const sets = useAlbumSets(album);
  // The user's segment preference: AI sorts photos into these only.
  const picks = useSegmentPicks(DEFAULT_WEDDING_SECTIONS);
  const picked = useMemo(() => new Set(picks), [picks]);
  const pickedSections = useMemo(() => WEDDING_SECTIONS.filter((s) => picked.has(s.id)), [picked]);
  const index = useSemanticIndexStatus();

  // ── Semantic scoring ───────────────────────────────────────────────────────
  const texts = useMemo(
    () =>
      Array.from(new Set(chips.flatMap((c) => (c.term.kind === "semantic" ? [c.term.text] : [])))),
    [chips],
  );
  const textsKey = texts.join("\n");
  useEffect(() => {
    if (texts.length) requestTexts(texts.map(promptOf));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textsKey, index.isModelReady]);

  const semantic: SemanticMatches = useMemo(() => {
    const map: SemanticMatches = new Map();
    for (const text of texts) {
      const te = textEmbedding(promptOf(text));
      if (!te) {
        map.set(text, undefined);
        continue;
      }
      const scores = new Float32Array(index.total);
      for (let n = 0; n < index.total; n++) {
        const ie = sampleEmbedding(n);
        scores[n] = ie ? dot(ie, te) : NaN;
      }
      map.set(text, matchSemantic(scores));
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textsKey, index.version]);

  const indexed = index.total > 0 && index.indexed >= index.total;
  const pending = useMemo(() => {
    const s = new Set<string>();
    if (index.error) return s;
    texts.forEach((t) => {
      if (!semantic.get(t) || !indexed) s.add(t);
    });
    return s;
  }, [texts, semantic, indexed, index.error]);
  const weak = useMemo(() => {
    const s = new Set<string>();
    semantic.forEach((m, t) => m?.weak && s.add(t));
    return s;
  }, [semantic]);

  // ── AI sections (per sample photo) ─────────────────────────────────────────
  const aiSections = useMemo(() => {
    if (!sectionsEnabled) return null;
    const prompts = sectionPromptEmbeddings();
    if (!prompts) return null;
    return Array.from({ length: index.total }, (_, n) => {
      const ie = sampleEmbedding(n);
      return ie ? classifySection(ie, prompts, picked) : undefined;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionsEnabled, index.version, picked]);
  // A correction into a segment the user has since unpicked falls back to the AI's pick.
  // A deleted section's photos (AI-placed or moved there) are Unassigned.
  const removed = new Set(sets.removedSections);
  const sectionOfSample = (n: number) => {
    const override = sets.sectionOverrides[n];
    const id = override && picked.has(override) ? override : aiSections?.[n];
    return id && !removed.has(id) ? id : undefined;
  };

  // One segment per photo. The user's own segment wins over the AI's section
  // (an explicit pick beats a guess); if older data has a photo in two user
  // segments, the newer one wins.
  const quickSetOfImage = useMemo(() => {
    const m = new Map<number, string>();
    for (const q of sets.quickSets) for (const i of q.images) m.set(i, q.id);
    return m;
  }, [sets.quickSets]);
  const segmentOfImage = (image: number): SegmentId | undefined => {
    const q = quickSetOfImage.get(image);
    if (q) return { type: "quickset", id: q };
    const s = sectionOfSample(photoSample(image));
    return s ? { type: "section", id: s } : undefined;
  };
  const sectionOfImage = (image: number) => {
    const seg = segmentOfImage(image);
    return seg?.type === "section" ? seg.id : undefined;
  };

  // ── Per-photo facts the query matches against ──────────────────────────────
  const facts = (id: number): PhotoFacts => {
    const rating = ctx.ratingOf(id);
    const props = photoProperties(id, ctx);
    const m = metaFor(imageOf(id));
    const sample = photoSample(id);
    return {
      rating,
      color: RATING_TO_COLOR_NAME[rating] ?? "none",
      flagged: ctx.flagged.has(id),
      cull: props.cull,
      edited: props.Edited,
      retouched: props.Retouched,
      properties: props.more,
      iso: m.iso,
      aperture: parseFloat(m.aperture.replace(/^f\//, "")),
      shutter: shutterSeconds(m.shutter),
      focal: m.focal,
      camera: m.body,
      lens: m.lens,
      minutes: minutesOf(m.time),
      sample,
      section: sectionOfImage(imageOf(id)),
      fields: {
        flash: m.flash,
        location: m.location,
        keyword: m.keywords,
        album,
        extension: props.more["File Type"] === "JPEG" ? "JPG" : rawExtension(m.body),
      },
      hasPerson: (personId) => hasPerson(id, personId, ctx),
    };
  };

  const inScope = (id: number) => {
    if (setScope.type === "all") return true;
    const seg = segmentOfImage(imageOf(id));
    return seg?.type === setScope.type && seg.id === setScope.id;
  };

  const scopePredicate = setScope.type !== "all" ? inScope : undefined;
  const chipsPredicate = chips.length
    ? (id: number) => {
        const p = facts(id);
        const hit = (c: Chip) => matchTerm(c.term, p, semantic);
        return match === "any" ? chips.some(hit) : chips.every(hit);
      }
    : undefined;

  // ── Bars ───────────────────────────────────────────────────────────────────
  const parseContext: ParseContext = useMemo(() => {
    const cameras = new Set<string>();
    const lenses = new Set<string>();
    for (let image = 0; image < total; image++) {
      const m = metaFor(image);
      cameras.add(m.body);
      lenses.add(m.lens);
    }
    const photographers =
      MORE_CAMERA.flat().find((s) => s.heading === "Photographer")?.options ?? [];
    return {
      cameras: [...cameras],
      lenses: [...lenses],
      photographers,
      sections: sectionsEnabled ? pickedSections.map(({ id, name }) => ({ id, name })) : [],
    };
  }, [total, sectionsEnabled, pickedSections]);

  const suggestions = useMemo(
    () =>
      [
        ...(sectionsEnabled
          ? SEMANTIC_EXAMPLES
          : ["sunset", "city skyline at night", "boats on the water", "mountains"]),
        ...(sectionsEnabled ? pickedSections.map((s) => s.name) : []),
        ...PROPERTY_EXAMPLES,
        parseContext.cameras?.[0] ?? "",
      ].filter(Boolean),
    [sectionsEnabled, parseContext],
  );

  const sectionsReady = sectionsEnabled && !!aiSections && indexed;
  const sections: SectionCount[] | null = !sectionsEnabled
    ? []
    : !sectionsReady
      ? null
      : (() => {
          const counts = new Map<string, number>();
          for (let image = 0; image < total; image++) {
            const s = sectionOfImage(image);
            if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
          }
          return pickedSections
            .filter(({ id }) => !removed.has(id))
            .map(({ id, name }) => ({ id, name, count: counts.get(id) ?? 0 }));
        })();

  const catalog = useMemo(
    () =>
      buildCatalog(
        Array.from({ length: total }, (_, image) => facts(image)),
        toPeople(ctx.subjects).map((p) => ({ id: p.id, name: p.name, face: p.face })),
      ),
    // Metadata is fixed per image; only the album, its size and the people change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [album, total, ctx.subjects],
  );

  const quickSetCounts = new Map<string, number>();
  quickSetOfImage.forEach((id) => quickSetCounts.set(id, (quickSetCounts.get(id) ?? 0) + 1));
  const quickSets = sets.quickSets.map((q) => ({
    id: q.id,
    name: q.name,
    count: quickSetCounts.get(q.id) ?? 0,
  }));

  return {
    chips,
    scope: setScope,
    parseContext,
    suggestions,
    match,
    scopePredicate,
    chipsPredicate,
    pending,
    weak,
    sections,
    sectionsEnabled,
    quickSets,
    rawQuickSets: sets.quickSets,
    segmentsSetUp: sets.segmentsSetUp,
    applied: sets.applied,
    segmentOrder: sets.segmentOrder,
    sectionOfSample,
    segmentOfImage,
    catalog,
    segmentPicks: picks,
    status: {
      isModelReady: index.isModelReady,
      message: statusMessage(index),
      progress: index.progress,
      error: index.error,
    },
    sectionsStatus: index.error
      ? "Unavailable"
      : !index.isModelReady
        ? index.message || "Loading model…"
        : `Organising ${index.indexed}/${index.total}`,
  };
}
