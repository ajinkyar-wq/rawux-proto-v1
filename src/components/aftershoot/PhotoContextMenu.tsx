import { createContext, Fragment, useContext, type ReactNode } from "react";
import * as CM from "@radix-ui/react-context-menu";
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretRight,
  Clock,
  Copy,
  CornersOut,
  Crosshair,
  Flag,
  FolderSimple,
  ImageSquare,
  Monitor,
  StarFour,
  SquareSplitHorizontal,
  Star,
  Trash,
  UploadSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import { COLOR_HEX, COLOR_NAME_TO_RATING, type ColorName } from "./rating";
import { StarRatingIcon } from "./RatingStarIcons";

// One right-click menu for every tab (Culling / Editing / Retouching) and view
// (Loupe / Grid / Survey / Filmstrip). Items and order are the same everywhere;
// an item only appears where its feature exists, and an item that can't run
// right now stays visible but greyed out. Styled from the Figma "Drop Down
// Wrapper" (Playground Q4-26, node 189:43014).

export type MenuSurface = "loupe" | "grid" | "survey" | "film";
export type MenuTab = "Culling" | "Editing" | "Retouching";

export type PhotoMenuApi = {
  tab: MenuTab;
  /** The view the user is in (the filmstrip lives inside Loupe / Survey). */
  view: "grid" | "loupe" | "survey";
  /** Multi-selection in Grid; other surfaces act on the one photo clicked. */
  selection: Set<number>;
  flagged: Set<number>;
  /** Culling: photos added to Highlights. */
  highlighted: Set<number>;
  busy: boolean;
  surveyAvailable: boolean;
  canPaste: boolean;
  /** Right-click landed on a photo outside the selection: make it the selection. */
  prepare: (id: number) => void;
  rate: (ids: number[], stars: number) => void;
  /** Current rating 0..5 (stars and colour are the same value; 0 = none). */
  ratingOf: (id: number) => number;
  toggleFlag: (ids: number[]) => void;
  toggleHighlight: (ids: number[]) => void;
  clone: (ids: number[]) => void;
  openFullscreen: (id: number) => void;
  openLoupe: (id: number) => void;
  openSurvey: (id: number) => void;
  rotate: (ids: number[], dir: "left" | "right") => void;
  copyEdits: (id: number) => void;
  pasteEdits: (ids: number[]) => void;
  exportTo: (ids: number[], target: string) => void;
  reveal: (id: number) => void;
  setAlbumCover: (id: number) => void;
  editCaptureTime: (ids: number[]) => void;
  reportIssue: (id: number) => void;
  remove: (ids: number[]) => void;
};

export const PhotoMenuContext = createContext<PhotoMenuApi | null>(null);

// Swatch colours from the Figma "Color Tag" components (node 14:2092).
const COLORS: { name: ColorName | "none"; hex: string; label: string }[] = [
  { name: "green", hex: "#15803d", label: "Green" },
  { name: "blue", hex: "#007bd5", label: "Blue" },
  { name: "yellow", hex: "#ca8a04", label: "Yellow" },
  { name: "red", hex: "#ef4444", label: "Red" },
  { name: "purple", hex: "#8b5cf6", label: "Purple" },
  { name: "none", hex: "#5e5e5e", label: "None" },
];

const STAR_VALUES = [0, 1, 2, 3, 4, 5] as const;
// A star in the strip: grey #777 at rest, #e2e2e2 on hover; the photo's
// current rating is #e2e2e2 on the menu's highlight fill.
const STRIP_ITEM =
  "flex shrink-0 cursor-default select-none items-center justify-center rounded p-[3px] text-[#777] outline-none data-[highlighted]:text-[#e2e2e2] data-[active]:bg-[rgba(226,226,226,0.1)] data-[active]:text-[#e2e2e2]";

// Figma cell: 8px sides, 8px top/bottom, 4px radius, 6px gap, 12px medium text.
const CELL =
  "flex cursor-default select-none items-center gap-1.5 rounded px-2 py-2 text-[12px] font-medium leading-4 text-[#ababab] outline-none data-[highlighted]:bg-[rgba(226,226,226,0.1)] data-[highlighted]:text-[#e2e2e2] data-[state=open]:bg-[rgba(226,226,226,0.1)] data-[state=open]:text-[#e2e2e2] data-[disabled]:pointer-events-none data-[disabled]:text-[#5a5a5a]";
const PANEL =
  "z-[200] flex flex-col gap-0.5 rounded-lg border border-[#474747] bg-[#242424] p-1 font-[Geist,-apple-system,BlinkMacSystemFont,'Segoe_UI',sans-serif] shadow-2xl";
// RawUX menu (Figma "Context Menu - RawUX": Cull grid node 1:287, Edit grid
// node 1:370): 240px wide, 12px icons, keyboard badges on the right.
const ICON = 12;

// Keyboard badge (Figma "Trailing Icon" key): 16px, 0.5px #303030 edge.
function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="ml-auto flex shrink-0 gap-0.5">
      {keys.map((k) => (
        <kbd
          key={k}
          className="flex size-4 items-center justify-center rounded-[2px] border-[0.5px] border-[#303030] bg-[#242424] font-[inherit] text-[11px] font-normal leading-none text-[#e2e2e2]"
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}

function Divider() {
  return <CM.Separator className="h-px shrink-0 bg-[#474747]" />;
}

function Item({
  icon,
  label,
  onSelect,
  disabled,
  keys,
}: {
  icon: ReactNode;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Keyboard shortcut shown as badges on the right. */
  keys?: string[];
}) {
  return (
    <CM.Item disabled={disabled} onSelect={onSelect} className={CELL}>
      {icon !== null && (
        <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
      )}
      <span className="flex-1 truncate">{label}</span>
      {keys && <Keys keys={keys} />}
    </CM.Item>
  );
}

function SubItem({
  icon,
  label,
  strip,
  children,
}: {
  icon?: ReactNode;
  label: string;
  /** A horizontal row of options (stars, colours): sized to its content. */
  strip?: boolean;
  children: ReactNode;
}) {
  return (
    <CM.Sub>
      <CM.SubTrigger className={CELL}>
        {icon !== undefined && (
          <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
        )}
        <span className="flex-1 truncate">{label}</span>
        <CaretRight size={12} weight="bold" className="shrink-0" />
      </CM.SubTrigger>
      <CM.Portal>
        <CM.SubContent
          sideOffset={6}
          alignOffset={-4}
          className={`${PANEL} ${strip ? "" : "w-[218px]"}`}
        >
          {children}
        </CM.SubContent>
      </CM.Portal>
    </CM.Sub>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <div className="px-2 py-2 text-[12px] font-semibold uppercase leading-4 tracking-[0.5px] text-[#777]">
      {children}
    </div>
  );
}

export function PhotoContextMenu({
  id,
  surface,
  children,
}: {
  /** The photo this trigger belongs to. */
  id: number;
  surface: MenuSurface;
  children: ReactNode;
}) {
  const api = useContext(PhotoMenuContext);
  if (!api) return <>{children}</>;

  const multiSurface = surface === "grid" || (surface === "film" && api.view === "loupe");
  const ids =
    multiSurface && api.selection.has(id) ? [...api.selection].sort((a, b) => a - b) : [id];
  const multi = ids.length > 1;
  const noun = `${ids.length} photos`;
  const cull = api.tab === "Culling";
  const allFlagged = ids.every((i) => api.flagged.has(i));
  const allHighlighted = ids.every((i) => api.highlighted.has(i));
  // The photo(s) the menu acts on: one rating shared by all → that star and
  // colour show as active; mixed ratings → nothing is active.
  const firstRating = api.ratingOf(ids[0]);
  const activeRating = ids.every((i) => api.ratingOf(i) === firstRating) ? firstRating : null;

  return (
    <CM.Root>
      <CM.Trigger asChild onContextMenu={() => multiSurface && api.prepare(id)}>
        {children}
      </CM.Trigger>
      <CM.Portal>
        <CM.Content className={`${PANEL} w-[240px]`} alignOffset={4} collisionPadding={8}>
          {/* Export */}
          <SubItem
            icon={<UploadSimple size={ICON} />}
            label={multi ? `Export ${noun}` : "Export Image"}
          >
            <Item
              icon={<FolderSimple size={ICON} weight="fill" />}
              label="Export to Folder…"
              onSelect={() => api.exportTo(ids, "Folder")}
            />
            <Divider />
            <SectionTitle>Export to</SectionTitle>
            <Item
              icon={null}
              label="Lightroom Classic"
              onSelect={() => api.exportTo(ids, "Lightroom Classic")}
            />
            <Item icon={null} label="Photoshop" onSelect={() => api.exportTo(ids, "Photoshop")} />
            <SubItem label="Other Apps">
              <Item icon={null} label="Lightroom" onSelect={() => api.exportTo(ids, "Lightroom")} />
              <Item
                icon={null}
                label="Capture One"
                onSelect={() => api.exportTo(ids, "Capture One")}
              />
              <Item
                icon={null}
                label="Adobe Bridge"
                onSelect={() => api.exportTo(ids, "Adobe Bridge")}
              />
            </SubItem>
          </SubItem>
          <Divider />

          {/* Rate & label */}
          <SubItem strip icon={<Star size={ICON} weight="fill" />} label="Change Stars">
            {/* Figma node 14:1535: no-stars, divider, 1–5. Each star keeps 3px of
                hit area per side so the visible gap stays 6px and the cell 8px. */}
            <div className="flex flex-row items-center p-[5px]">
              {STAR_VALUES.map((n) => (
                <Fragment key={n}>
                  {n === 1 && <span className="mx-[3px] h-4 w-px shrink-0 bg-[#303030]" />}
                  <CM.Item
                    aria-label={n === 0 ? "No stars" : `${n} star${n > 1 ? "s" : ""}`}
                    data-active={activeRating === n ? "" : undefined}
                    onSelect={() => api.rate(ids, n)}
                    className={STRIP_ITEM}
                  >
                    <StarRatingIcon stars={n} />
                  </CM.Item>
                </Fragment>
              ))}
            </div>
          </SubItem>
          <SubItem
            strip
            icon={<span className="size-3 rounded-full" style={{ background: COLOR_HEX.green }} />}
            label="Change Colors"
          >
            {/* Figma node 14:2092: 20px tags, 1px apart, 12px dot; hover rings it. */}
            <div className="flex flex-row items-center gap-px px-2 py-[5px]">
              {COLORS.map((c) => {
                const value = c.name === "none" ? 0 : COLOR_NAME_TO_RATING[c.name];
                return (
                  <CM.Item
                    key={c.name}
                    aria-label={c.label}
                    data-active={activeRating === value ? "" : undefined}
                    onSelect={() => api.rate(ids, value)}
                    className="group flex size-5 shrink-0 cursor-default items-center justify-center rounded-full outline-none"
                  >
                    <span className="flex size-[18px] items-center justify-center rounded-full border border-transparent group-data-[highlighted]:border-[#777] group-data-[active]:!border-[#e2e2e2]">
                      <span className="size-3 rounded-full" style={{ background: c.hex }} />
                    </span>
                  </CM.Item>
                );
              })}
            </div>
          </SubItem>
          <Item
            icon={<Flag size={ICON} />}
            label={allFlagged ? "Unflag Image" : "Flag Image"}
            keys={["D"]}
            onSelect={() => api.toggleFlag(ids)}
          />
          <Item
            icon={<StarFour size={ICON} />}
            label={allHighlighted ? "Remove from Highlights" : "Add to Highlights"}
            keys={["Y"]}
            onSelect={() => api.toggleHighlight(ids)}
          />

          {/* View */}
          <Divider />
          {surface !== "loupe" && (
            <Item
              icon={<Monitor size={ICON} />}
              label="Open in Loupe View"
              keys={["L"]}
              onSelect={() => api.openLoupe(id)}
            />
          )}
          {cull && api.view !== "survey" && (
            <Item
              icon={<SquareSplitHorizontal size={ICON} />}
              label="Open in Survey Mode"
              disabled={!api.surveyAvailable}
              keys={["N"]}
              onSelect={() => api.openSurvey(id)}
            />
          )}
          <Item
            icon={<CornersOut size={ICON} />}
            label="Open in Fullscreen"
            keys={["F"]}
            onSelect={() => api.openFullscreen(id)}
          />

          {/* Transform */}
          <Divider />
          <Item
            icon={<ArrowCounterClockwise size={ICON} />}
            label={multi ? `Rotate ${noun} left` : "Rotate Image Left"}
            keys={["⌘", "["]}
            onSelect={() => api.rotate(ids, "left")}
          />
          <Item
            icon={<ArrowClockwise size={ICON} />}
            label={multi ? `Rotate ${noun} right` : "Rotate Image Right"}
            keys={["⌘", "]"]}
            onSelect={() => api.rotate(ids, "right")}
          />

          {/* File & export */}
          <Divider />
          <Item
            icon={<Crosshair size={ICON} />}
            label="Reveal in Finder"
            onSelect={() => api.reveal(id)}
          />
          <Item
            icon={<ImageSquare size={ICON} />}
            label="Set as Album Cover"
            disabled={multi}
            onSelect={() => api.setAlbumCover(id)}
          />
          <Item
            icon={<Clock size={ICON} />}
            label="Edit Capture Time"
            onSelect={() => api.editCaptureTime(ids)}
          />

          {/* Feedback */}
          <Divider />
          <Item
            icon={<WarningCircle size={ICON} />}
            label="Report AI Issues"
            onSelect={() => api.reportIssue(id)}
          />

          {/* Clone (Editing / Retouching) & Delete */}
          <Divider />
          {!cull && (
            <Item
              icon={<Copy size={ICON} />}
              label={multi ? `Clone ${noun}` : "Clone Image"}
              keys={["⌘", "'"]}
              onSelect={() => api.clone(ids)}
            />
          )}
          <Item
            icon={<Trash size={ICON} />}
            label={multi ? `Delete ${noun}` : "Delete Image"}
            disabled={api.busy}
            keys={["⌫"]}
            onSelect={() => api.remove(ids)}
          />
        </CM.Content>
      </CM.Portal>
    </CM.Root>
  );
}
