// Masking Version 4's look: how a mask is named in its list.

import type { Mask } from "./mask-store";

/** What a mask is called in Version 4's list: its own name once renamed;
 *  until then, what it holds ("Subject", "Sky 2") rather than "Mask 1". */
export function maskTitle(mask: Mask, all: Mask[]): string {
  if (!/^Mask \d+$/.test(mask.name)) return mask.name;
  const base = mask.components[0]?.label;
  if (!base) return mask.name;
  const same = all.filter((m) => /^Mask \d+$/.test(m.name) && m.components[0]?.label === base);
  const i = same.findIndex((m) => m.id === mask.id);
  return same.length > 1 && i > 0 ? `${base} ${i + 1}` : base;
}
