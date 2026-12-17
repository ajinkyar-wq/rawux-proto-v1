// AI album sections — zero-shot CLIP classification against a handful of
// prompts per section. Weddings only for the POC (per the semantic-search
// spec); other genres get their own definitions later.

export interface SectionDef {
  id: string;
  name: string;
  prompts: string[];
}

// In the order the segment picker shows them. Ids are stable (saved picks and
// the user's corrections refer to them); names follow the Storyline design.
export const WEDDING_SECTIONS: SectionDef[] = [
  {
    id: "rehearsal",
    name: "Rehearsal",
    prompts: [
      "a photo of a wedding rehearsal dinner with guests at a long table",
      "a photo of people practising a wedding ceremony walk-through in casual clothes",
    ],
  },
  {
    id: "details",
    name: "Details",
    prompts: [
      "a close-up photo of wedding rings",
      "a detail photo of wedding shoes, jewellery or an invitation",
      "a close-up photo of a bridal bouquet or flower arrangement",
      "a photo of wedding table decorations and place settings",
    ],
  },
  {
    id: "preparations",
    name: "Getting Ready",
    prompts: [
      "a photo of a bride getting ready, having her hair and makeup done",
      "a photo of a groom getting dressed, putting on his tie or jacket",
      "a photo of bridesmaids helping the bride put on her dress",
    ],
  },
  {
    id: "first-look",
    name: "First Look",
    prompts: [
      "a photo of a groom turning around to see the bride for the first time",
      "an emotional first look between the bride and groom before the ceremony",
    ],
  },
  {
    id: "portraits",
    name: "Portraits",
    prompts: [
      "a romantic portrait of the bride and groom posing together outdoors",
      "a portrait photo of the bride alone",
      "a portrait photo of the groom alone",
    ],
  },
  {
    id: "ceremony",
    name: "Ceremony",
    prompts: [
      "a photo of a wedding ceremony at the altar",
      "a photo of the bride walking down the aisle",
      "a photo of a couple exchanging vows in front of an officiant",
      "a photo of guests seated during a wedding ceremony",
    ],
  },
  {
    id: "reception",
    name: "Reception",
    prompts: [
      "a photo of the first dance at a wedding reception",
      "a photo of guests dancing at a wedding party",
      "a photo of the couple cutting the wedding cake",
      "a photo of a speech or toast at a wedding dinner",
    ],
  },
  {
    id: "groups",
    name: "Formals",
    prompts: [
      "a posed group photo of family members at a wedding",
      "a group photo of the bridal party, bridesmaids and groomsmen",
    ],
  },
];

/** Picked until the user chooses their own (Rehearsal and Formals start off). */
export const DEFAULT_WEDDING_SECTIONS = [
  "details",
  "preparations",
  "first-look",
  "portraits",
  "ceremony",
  "reception",
];

export const SECTION_PROMPTS: string[] = WEDDING_SECTIONS.flatMap((s) => s.prompts);

/**
 * Below this best prompt score a photo fits no section well enough and stays
 * Unassigned. Uncalibrated, like SEMANTIC_TUNING: CLIP ViT-B/32 image–caption
 * cosines for a real match usually sit around 0.22–0.32.
 */
export const SECTION_MIN_SCORE = 0.2;

/**
 * Assign an image to the (enabled) section whose best prompt it matches most
 * closely, or undefined when nothing matches well (Unassigned).
 * `promptEmbeds` is aligned with SECTION_PROMPTS.
 */
export function classifySection(
  imageEmbed: Float32Array,
  promptEmbeds: Float32Array[],
  /** Only these sections compete (the user's picks); all when omitted. */
  enabled?: ReadonlySet<string>,
): string | undefined {
  let bestId =
    WEDDING_SECTIONS.find((s) => !enabled || enabled.has(s.id))?.id ?? WEDDING_SECTIONS[0].id;
  let best = -Infinity;
  let p = 0;
  for (const section of WEDDING_SECTIONS) {
    if (enabled && !enabled.has(section.id)) {
      p += section.prompts.length;
      continue;
    }
    for (let k = 0; k < section.prompts.length; k++, p++) {
      const s = dot(imageEmbed, promptEmbeds[p]);
      if (s > best) {
        best = s;
        bestId = section.id;
      }
    }
  }
  return best >= SECTION_MIN_SCORE ? bestId : undefined;
}

export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
