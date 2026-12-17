import { termLabel, type PhotoFacts, type Term } from "@/lib/semanticSearch/query";

// What the search dropdown can offer: the album's actual metadata values,
// grouped the way the Figma dropdown groups them (Camera settings, Metadata,
// File, People). Built from the same per-photo facts the query matches
// against, so every option it lists finds at least one photo.

export type CatalogOption = { label: string; term: Term };

export type CatalogGroup = "camera" | "metadata" | "file";

export type CatalogCategory = {
  key: string;
  label: string;
  group: CatalogGroup;
  options: CatalogOption[];
};

export type CatalogPerson = { id: string; name: string; face?: string };

export type SearchCatalog = {
  categories: CatalogCategory[];
  people: CatalogPerson[];
};

export const GROUP_LABEL: Record<CatalogGroup, string> = {
  camera: "Camera settings",
  metadata: "Metadata",
  file: "File",
};

const uniq = <T>(xs: T[]) => [...new Set(xs)];
const nums = (xs: Array<number | undefined>) =>
  uniq(xs.filter((x): x is number => x != null && !Number.isNaN(x))).sort((a, b) => a - b);
const strs = (xs: Array<string | undefined>) =>
  uniq(xs.filter((x): x is string => !!x)).sort((a, b) => a.localeCompare(b));
const field = (f: PhotoFacts, key: keyof NonNullable<PhotoFacts["fields"]>) => {
  const v = f.fields?.[key];
  return Array.isArray(v) ? v : v ? [v] : [];
};
const opt = (term: Term, label = termLabel(term)): CatalogOption => ({ label, term });

export function buildCatalog(facts: PhotoFacts[], people: CatalogPerson[]): SearchCatalog {
  const categories: CatalogCategory[] = [
    {
      key: "camera",
      label: "Camera",
      group: "camera",
      options: strs(facts.map((f) => f.camera)).map((v) => opt({ kind: "camera", value: v }, v)),
    },
    {
      key: "lens",
      label: "Lens",
      group: "camera",
      options: strs(facts.map((f) => f.lens)).map((v) => opt({ kind: "lens", value: v }, v)),
    },
    {
      key: "focal",
      label: "Focal Length",
      group: "camera",
      options: nums(facts.map((f) => f.focal)).map((v) =>
        opt({ kind: "focal", cmp: "eq", value: v }),
      ),
    },
    {
      key: "shutter",
      label: "Shutter Speed",
      group: "camera",
      // Fastest first, the way shutter dials read.
      options: nums(facts.map((f) => f.shutter)).map((v) =>
        opt({ kind: "shutter", cmp: "eq", value: v }),
      ),
    },
    {
      key: "aperture",
      label: "F-Stop",
      group: "camera",
      options: nums(facts.map((f) => f.aperture)).map((v) =>
        opt({ kind: "aperture", cmp: "eq", value: v }),
      ),
    },
    {
      key: "iso",
      label: "ISO",
      group: "camera",
      options: nums(facts.map((f) => f.iso)).map((v) => opt({ kind: "iso", cmp: "eq", value: v })),
    },
    {
      key: "flash",
      label: "Flash",
      group: "camera",
      options: strs(facts.flatMap((f) => field(f, "flash"))).map((v) =>
        opt({ kind: "field", field: "flash", value: v }, v),
      ),
    },
    {
      key: "album",
      label: "Album",
      group: "metadata",
      options: strs(facts.flatMap((f) => field(f, "album"))).map((v) =>
        opt({ kind: "field", field: "album", value: v }, v),
      ),
    },
    {
      key: "edited",
      label: "Edited",
      group: "metadata",
      options: [
        opt({ kind: "edit", key: "Edited", value: true }),
        opt({ kind: "edit", key: "Edited", value: false }),
        opt({ kind: "edit", key: "Retouched", value: true }),
        opt({ kind: "edit", key: "Retouched", value: false }),
      ],
    },
    {
      key: "location",
      label: "Location",
      group: "metadata",
      options: strs(facts.flatMap((f) => field(f, "location"))).map((v) =>
        opt({ kind: "field", field: "location", value: v }, v),
      ),
    },
    {
      key: "keyword",
      label: "Keyword",
      group: "metadata",
      options: strs(facts.flatMap((f) => field(f, "keyword"))).map((v) =>
        opt({ kind: "field", field: "keyword", value: v }, v),
      ),
    },
    {
      key: "type",
      label: "Type",
      group: "file",
      options: strs(facts.map((f) => f.properties["File Type"])).map((v) =>
        opt({ kind: "property", section: "File Type", option: v }, v),
      ),
    },
    {
      key: "extension",
      label: "Extension",
      group: "file",
      options: strs(facts.flatMap((f) => field(f, "extension"))).map((v) =>
        opt({ kind: "field", field: "extension", value: v }, `.${v}`),
      ),
    },
    {
      key: "orientation",
      label: "Orientation",
      group: "file",
      options: ["Landscape", "Portrait"].map((v) =>
        opt({ kind: "property", section: "Orientation", option: v }, v),
      ),
    },
  ];
  return { categories: categories.filter((c) => c.options.length > 0), people };
}

/** "Lens", "lens", "lens:" → the Lens category. */
export function categoryByName(catalog: SearchCatalog, name: string) {
  const n = name.trim().replace(/:$/, "").toLowerCase();
  return catalog.categories.find((c) => c.label.toLowerCase() === n || c.key === n);
}

const wordsStartWith = (label: string, q: string) =>
  label
    .toLowerCase()
    .split(/[\s\-/(),.]+/)
    .some((w) => w.startsWith(q)) || label.toLowerCase().startsWith(q);

/**
 * Typed text → matching options across every category. An option matches when
 * one of its words starts with the text; a category whose name starts with
 * the text lists its first options too ("C" → Camera, Candolim…).
 */
export function matchCatalog(
  catalog: SearchCatalog,
  text: string,
  perCategory = 4,
): Array<{
  category: CatalogCategory | { key: "people"; label: "People" };
  options: CatalogOption[];
}> {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const out: ReturnType<typeof matchCatalog> = [];
  for (const c of catalog.categories) {
    const hits = c.options.filter((o) => wordsStartWith(o.label, q));
    const options = hits.length ? hits : c.label.toLowerCase().startsWith(q) ? c.options : [];
    if (options.length) out.push({ category: c, options: options.slice(0, perCategory) });
  }
  const people = catalog.people
    .filter((p) => wordsStartWith(p.name, q))
    .map((p) => opt({ kind: "person", id: p.id, name: p.name }, p.name));
  if (people.length)
    out.push({
      category: { key: "people", label: "People" },
      options: people.slice(0, perCategory),
    });
  return out;
}
