/** Lightroom's person parts, in its order (shared by the worker and the store). */
export const PERSON_PARTS = [
  ["faceSkin", "Face Skin"],
  ["bodySkin", "Body Skin"],
  ["eyebrows", "Eyebrows"],
  ["sclera", "Eye Sclera"],
  ["iris", "Iris and Pupil"],
  ["lips", "Lips"],
  ["teeth", "Teeth"],
  ["hair", "Hair"],
  ["clothes", "Clothes"],
] as const;
export type PartKey = (typeof PERSON_PARTS)[number][0];

/** Lightroom's Landscape categories, in its order. */
export const LANDSCAPE_PARTS = [
  ["sky", "Sky"],
  ["water", "Water"],
  ["mountains", "Mountains"],
  ["vegetation", "Vegetation"],
  ["naturalGround", "Natural Ground"],
  ["architecture", "Architecture"],
  ["artificialGround", "Artificial Ground"],
] as const;
export type LandKey = (typeof LANDSCAPE_PARTS)[number][0];
