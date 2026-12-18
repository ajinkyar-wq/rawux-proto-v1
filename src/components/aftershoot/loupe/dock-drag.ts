import type React from "react";
import { dockMaskBlock, floatMaskBlock, type MaskBlock } from "./mask-version";

// Dragging the Masking panel's blocks (Masks list, tool settings, Settings)
// between the side panel and the photo, and reordering them in the panel.
//
// Picked up, the block stays in place (dimmed) and a copy of it follows the
// pointer — moved with a transform, no React re-render per frame, so the drag
// is smooth. Over the side panel a line shows where it will go in the panel's
// order; over the photo it floats where the copy is dropped. Released
// anywhere else (or Esc) it goes back where it was.

const PANEL = "[data-rail-panel]";
/** The floating blocks' box over the photo (MaskFloatingBlocks). */
const HOST = "[data-mask-float-host]";
const CANVAS = "[data-loupe-canvas]";
const MARGIN = 12;
/** px from the top-right corner within which a dropped Masks card snaps into it. */
export const CORNER_SNAP = 24;
const LIFT = 4; // px the pointer moves before the block lifts (a click stays a click)

type Target =
  { kind: "panel"; before: MaskBlock | null; after: MaskBlock | null } | { kind: "canvas" } | null;

const isOver = (el: Element | null, x: number, y: number) => {
  const r = el?.getBoundingClientRect();
  return !!r && r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};

/**
 * Pointer down on a block's grip / header. `el`: the block (what's copied and
 * measured). `canFloat`: false keeps it in the panel (reorder only).
 */
export function beginBlockDrag(
  e: React.PointerEvent,
  id: MaskBlock,
  el: HTMLElement | null,
  { canFloat = true }: { canFloat?: boolean } = {},
) {
  if (e.button !== 0 || !el) return;
  // Buttons, checkboxes and sliders keep their own clicks.
  if (
    (e.target as HTMLElement).closest("button, label, input, [role=slider], [data-no-block-drag]")
  )
    return;
  e.stopPropagation();
  e.preventDefault();
  const sx = e.clientX;
  const sy = e.clientY;
  const r0 = el.getBoundingClientRect();
  let ghost: HTMLElement | null = null;
  let line: HTMLElement | null = null;
  let lit: HTMLElement | null = null;
  let target: Target = null;

  const light = (next: HTMLElement | null) => {
    if (lit === next) return;
    if (lit) lit.style.boxShadow = "";
    if (next) next.style.boxShadow = "inset 0 0 0 2px rgba(59,130,246,0.9)";
    lit = next;
  };

  const lift = () => {
    ghost = el.cloneNode(true) as HTMLElement;
    ghost.removeAttribute("data-dock-block");
    ghost
      .querySelectorAll("[data-dock-block]")
      .forEach((n) => n.removeAttribute("data-dock-block"));
    Object.assign(ghost.style, {
      position: "fixed",
      left: `${r0.left}px`,
      top: `${r0.top}px`,
      right: "auto",
      bottom: "auto",
      width: `${r0.width}px`,
      height: "auto",
      maxHeight: `${Math.min(r0.height, window.innerHeight * 0.6)}px`,
      overflow: "hidden",
      margin: "0",
      zIndex: "1000",
      pointerEvents: "none",
      opacity: "0.92",
      background: "#1a1a1a",
      borderRadius: "8px",
      boxShadow: "0 0 0 1px rgba(255,255,255,0.08), 0 16px 40px rgba(0,0,0,0.6)",
      transition: "none",
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(ghost);
    line = document.createElement("div");
    Object.assign(line.style, {
      position: "fixed",
      height: "2px",
      borderRadius: "1px",
      background: "rgb(59,130,246)",
      boxShadow: "0 0 0 1px rgba(0,0,0,0.4)",
      zIndex: "1001",
      pointerEvents: "none",
      display: "none",
    });
    document.body.appendChild(line);
    el.style.opacity = "0.35";
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
  };

  const findTarget = (x: number, y: number): Target => {
    const panel = document.querySelector<HTMLElement>(PANEL);
    if (isOver(panel, x, y)) {
      // Where it goes among the panel's other docked blocks: before the
      // first whose middle is below the pointer, else after the last.
      const blocks = [...panel!.querySelectorAll<HTMLElement>("[data-dock-block]")].filter(
        (b) => b !== el && !b.contains(el),
      );
      const pr = panel!.getBoundingClientRect();
      let before: HTMLElement | null = null;
      for (const b of blocks) {
        const br = b.getBoundingClientRect();
        if (y < br.top + br.height / 2) {
          before = b;
          break;
        }
      }
      const after = before ? null : (blocks[blocks.length - 1] ?? null);
      let lineY: number;
      if (before) lineY = before.getBoundingClientRect().top - 6;
      else if (after) lineY = after.getBoundingClientRect().bottom + 6;
      else {
        // No other block docked: where the Masking panel's blocks start.
        const root = panel!.querySelector<HTMLElement>("[data-mask-panel-root]");
        lineY = root ? root.getBoundingClientRect().top : pr.top + MARGIN;
      }
      if (line) {
        Object.assign(line.style, {
          display: "block",
          left: `${pr.left + MARGIN}px`,
          width: `${pr.width - MARGIN * 2}px`,
          top: `${lineY - 1}px`,
        });
      }
      light(null);
      return {
        kind: "panel",
        before: (before?.dataset.dockBlock as MaskBlock) ?? null,
        after: (after?.dataset.dockBlock as MaskBlock) ?? null,
      };
    }
    if (line) line.style.display = "none";
    const host = document.querySelector<HTMLElement>(HOST);
    if (canFloat && isOver(host, x, y)) {
      light(document.querySelector<HTMLElement>(CANVAS));
      return { kind: "canvas" };
    }
    light(null);
    return null;
  };

  const onMove = (ev: PointerEvent) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < LIFT) return;
      lift();
    }
    ghost!.style.transform = `translate(${ev.clientX - sx}px, ${ev.clientY - sy}px)`;
    target = findTarget(ev.clientX, ev.clientY);
  };

  const cleanup = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
    ghost?.remove();
    line?.remove();
    light(null);
    el.style.opacity = "";
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  };

  const onUp = () => {
    const g = ghost?.getBoundingClientRect();
    const t = target;
    cleanup();
    if (!g || !t) return;
    if (t.kind === "panel") {
      dockMaskBlock(id, { before: t.before, after: t.after });
      return;
    }
    // On the photo: the card lands where its copy was dropped, kept inside the canvas.
    const host = document.querySelector<HTMLElement>(HOST);
    if (!host) return;
    const hr = host.getBoundingClientRect();
    // The Masks card or the tool card dropped near the photo's top-right corner
    // snaps into it (its default place, null): 5px off the top bar and the side panel.
    if ((id === "masks" || id === "tools") && hr.right - g.right <= CORNER_SNAP && g.top - hr.top <= CORNER_SNAP) {
      floatMaskBlock(id, null);
      return;
    }
    const x = Math.min(
      Math.max(MARGIN, g.left - hr.left),
      Math.max(MARGIN, hr.width - g.width - MARGIN),
    );
    const y = Math.min(
      Math.max(MARGIN, g.top - hr.top),
      Math.max(MARGIN, hr.height - Math.min(g.height, 160) - MARGIN),
    );
    floatMaskBlock(id, { x: Math.round(x), y: Math.round(y) });
  };

  const onCancel = () => {
    target = null;
    cleanup();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !ghost) return;
    ev.stopPropagation();
    ev.preventDefault();
    onCancel();
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKey, true);
}

/**
 * Reorder rows inside one list (a section's sliders) by dragging a row's grip:
 * a copy of the row follows the pointer up and down, a line shows where it
 * will go, and `onDrop` gets the row's new index. Esc or a release outside the
 * list leaves the order as it was. Rows are the list's `[data-reorder-row]`s.
 */
export function beginRowDrag(
  e: React.PointerEvent,
  row: HTMLElement | null,
  onDrop: (index: number) => void,
) {
  const list = row?.parentElement;
  if (e.button !== 0 || !row || !list) return;
  e.stopPropagation();
  e.preventDefault();
  const sy = e.clientY;
  const r0 = row.getBoundingClientRect();
  const rows = [...list.querySelectorAll<HTMLElement>(":scope > [data-reorder-row]")];
  const from = rows.indexOf(row);
  let ghost: HTMLElement | null = null;
  let line: HTMLElement | null = null;
  let to: number | null = null;

  const lift = () => {
    ghost = row.cloneNode(true) as HTMLElement;
    Object.assign(ghost.style, {
      position: "fixed",
      left: `${r0.left}px`,
      top: `${r0.top}px`,
      width: `${r0.width}px`,
      margin: "0",
      zIndex: "1000",
      pointerEvents: "none",
      background: "#242424",
      borderRadius: "4px",
      boxShadow: "0 0 0 1px rgba(255,255,255,0.08), 0 8px 24px rgba(0,0,0,0.5)",
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(ghost);
    line = document.createElement("div");
    Object.assign(line.style, {
      position: "fixed",
      height: "2px",
      borderRadius: "1px",
      background: "rgb(59,130,246)",
      zIndex: "1001",
      pointerEvents: "none",
      display: "none",
    });
    document.body.appendChild(line);
    row.style.opacity = "0.35";
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
  };

  const onMove = (ev: PointerEvent) => {
    if (!ghost) {
      if (Math.abs(ev.clientY - sy) < LIFT) return;
      lift();
    }
    const lr = list.getBoundingClientRect();
    // Up and down only, kept to the list.
    const dy = Math.max(lr.top - r0.top - 8, Math.min(lr.bottom - r0.bottom + 8, ev.clientY - sy));
    ghost!.style.transform = `translateY(${dy}px)`;
    // Index among the rows (this row taken out) where it lands.
    const others = rows.filter((r) => r !== row);
    let i = others.findIndex((r) => {
      const rr = r.getBoundingClientRect();
      return ev.clientY < rr.top + rr.height / 2;
    });
    if (i < 0) i = others.length;
    const inside = ev.clientX >= lr.left - 40 && ev.clientX <= lr.right + 40;
    to = inside ? i : null;
    if (!line) return;
    if (to === null || to === from) {
      line.style.display = "none";
      return;
    }
    const y =
      i < others.length
        ? others[i].getBoundingClientRect().top - 2
        : others[others.length - 1].getBoundingClientRect().bottom + 1;
    Object.assign(line.style, {
      display: "block",
      left: `${lr.left}px`,
      width: `${lr.width}px`,
      top: `${y}px`,
    });
  };

  const cleanup = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", cleanup);
    window.removeEventListener("keydown", onKey, true);
    ghost?.remove();
    line?.remove();
    row.style.opacity = "";
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  };
  const onUp = () => {
    const lifted = !!ghost;
    const t = to;
    cleanup();
    if (lifted && t !== null && t !== from) onDrop(t);
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !ghost) return;
    ev.stopPropagation();
    ev.preventDefault();
    cleanup();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", cleanup);
  window.addEventListener("keydown", onKey, true);
}

/**
 * For something that drags itself (the floating brush toolbar): while it's
 * dragged, call `panelDropHover` with the pointer — over the side panel it
 * shows the insertion line (as a block drag does) and returns true, so the
 * caller can hold still. On release, `panelDrop` docks `id` there if the
 * pointer was over the panel (returns true), and clears the line either way.
 */
let hoverLine: HTMLElement | null = null;
let hoverSlot: { before: MaskBlock | null; after: MaskBlock | null } | null = null;

export function panelDropHover(x: number, y: number): boolean {
  const panel = document.querySelector<HTMLElement>(PANEL);
  if (!isOver(panel, x, y)) {
    if (hoverLine) hoverLine.style.display = "none";
    hoverSlot = null;
    return false;
  }
  const blocks = [...panel!.querySelectorAll<HTMLElement>("[data-dock-block]")];
  const pr = panel!.getBoundingClientRect();
  let before: HTMLElement | null = null;
  for (const b of blocks) {
    const br = b.getBoundingClientRect();
    if (y < br.top + br.height / 2) {
      before = b;
      break;
    }
  }
  const after = before ? null : (blocks[blocks.length - 1] ?? null);
  let lineY: number;
  if (before) lineY = before.getBoundingClientRect().top - 6;
  else if (after) lineY = after.getBoundingClientRect().bottom + 6;
  else {
    const root = panel!.querySelector<HTMLElement>("[data-mask-panel-root]");
    lineY = root ? root.getBoundingClientRect().top : pr.top + MARGIN;
  }
  if (!hoverLine) {
    hoverLine = document.createElement("div");
    Object.assign(hoverLine.style, {
      position: "fixed",
      height: "2px",
      borderRadius: "1px",
      background: "rgb(59,130,246)",
      boxShadow: "0 0 0 1px rgba(0,0,0,0.4)",
      zIndex: "1001",
      pointerEvents: "none",
    });
    document.body.appendChild(hoverLine);
  }
  Object.assign(hoverLine.style, {
    display: "block",
    left: `${pr.left + MARGIN}px`,
    width: `${pr.width - MARGIN * 2}px`,
    top: `${lineY - 1}px`,
  });
  hoverSlot = {
    before: (before?.dataset.dockBlock as MaskBlock) ?? null,
    after: (after?.dataset.dockBlock as MaskBlock) ?? null,
  };
  return true;
}

export function panelDrop(id: MaskBlock, x: number, y: number): boolean {
  const over = panelDropHover(x, y);
  const slot = hoverSlot;
  hoverLine?.remove();
  hoverLine = null;
  hoverSlot = null;
  if (!over || !slot) return false;
  dockMaskBlock(id, slot);
  return true;
}
