import { useState } from "react";
import { createPortal } from "react-dom";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CaretDown, Check, FolderSimple, X } from "@phosphor-icons/react";
import { useCullStore } from "@/features/import/store/useCullStore";

// "Setup your tethered shoot": opens over the album the first time a tethered
// shoot starts in a session. Prototype only — nothing talks to a camera.

const CAMERA = "Canon EOS R6 Mark II";
const RAW_EXT = "CR3";

const NAMING = [
  "Prefix + Sequence",
  "Date + Sequence",
  "Camera + Sequence",
  "Sequence only",
] as const;
type Naming = (typeof NAMING)[number];

// Figma dropdown spec (same cells as the photo context menu).
const MENU_PANEL =
  "z-[200] flex min-w-[200px] flex-col gap-0.5 rounded-lg border border-[#474747] bg-[#242424] p-1 shadow-2xl";
const MENU_CELL =
  "flex cursor-default select-none items-center gap-3 rounded px-2 py-2 text-[12px] font-medium leading-4 text-[#ababab] outline-none data-[highlighted]:bg-[rgba(226,226,226,0.1)] data-[highlighted]:text-[#e2e2e2] data-[state=checked]:text-[#e2e2e2]";

function Divider() {
  return <div className="h-px w-full shrink-0 bg-white/[0.08]" role="separator" />;
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`flex h-4 w-8 shrink-0 items-center rounded-full p-0.5 transition-colors ${
        on ? "justify-end bg-[#2563eb]" : "justify-start bg-[#303030]"
      }`}
    >
      <span className="size-3 rounded-full bg-white" />
    </button>
  );
}

function example(naming: Naming, prefix: string) {
  const p = prefix.trim() || "Smith";
  switch (naming) {
    case "Prefix + Sequence":
      return `${p}-001.${RAW_EXT}`;
    case "Date + Sequence":
      return `2026-12-11-001.${RAW_EXT}`;
    case "Camera + Sequence":
      return `${CAMERA.replace(/\s+/g, "")}-001.${RAW_EXT}`;
    case "Sequence only":
      return `IMG-001.${RAW_EXT}`;
  }
}

export function TetherSetupModal() {
  const open = useCullStore((s) => s.isTetherSetupOpen);
  const close = useCullStore((s) => s.closeTetherSetup);
  const [destination, setDestination] = useState("");
  const [naming, setNaming] = useState<Naming>("Prefix + Sequence");
  const [prefix, setPrefix] = useState("");
  const [saveSd, setSaveSd] = useState(true);
  if (!open) return null;

  const pickFolder = async () => {
    const w = window as unknown as { showDirectoryPicker?: () => Promise<{ name: string }> };
    if (!w.showDirectoryPicker) return;
    try {
      const handle = await w.showDirectoryPicker();
      setDestination(`~/Pictures/${handle.name}`);
    } catch {
      /* cancelled */
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div className="flex w-[448px] max-w-full flex-col gap-4 rounded-2xl border border-[#303030] bg-[#1c1c1c] p-5 text-[13px] shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-semibold leading-6 text-[#e2e2e2]">
            Setup your tethered shoot
          </h3>
          <button
            type="button"
            aria-label="Close"
            onClick={close}
            className="flex size-6 items-center justify-center rounded text-[#777] hover:bg-white/5 hover:text-[#e2e2e2]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Connected camera */}
        <div className="flex h-9 items-center gap-1.5 rounded-lg border border-[#383838] bg-[#242424] px-2">
          <span className="text-[14px] font-medium text-[#e2e2e2]">{CAMERA}</span>
          <span className="size-1.5 rounded-full bg-[#2ecc71]" aria-label="Connected" />
        </div>

        <Divider />

        {/* Destination folder */}
        <div className="flex flex-col gap-2">
          <span className="text-[#ababab]">Destination Folder</span>
          <div className="flex items-center gap-2 border-b border-[#474747] pb-2">
            <input
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="~/Pictures/Client Preview"
              className="min-w-0 flex-1 bg-transparent text-[#e2e2e2] outline-none placeholder:text-[#777]"
            />
            <button
              type="button"
              aria-label="Choose folder"
              onClick={pickFolder}
              className="text-[#ababab] hover:text-[#e2e2e2]"
            >
              <FolderSimple size={16} />
            </button>
          </div>
        </div>

        {/* File naming */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[#ababab]">File Naming</span>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-1 font-medium text-[#ababab] outline-none hover:text-[#e2e2e2]"
                >
                  {naming}
                  <CaretDown size={14} />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  collisionPadding={8}
                  className={MENU_PANEL}
                >
                  <DropdownMenu.RadioGroup
                    value={naming}
                    onValueChange={(v) => setNaming(v as Naming)}
                  >
                    {NAMING.map((n) => (
                      <DropdownMenu.RadioItem key={n} value={n} className={MENU_CELL}>
                        <span className="flex-1">{n}</span>
                        <span className="flex size-4 items-center justify-center">
                          <DropdownMenu.ItemIndicator>
                            <Check size={16} weight="light" />
                          </DropdownMenu.ItemIndicator>
                        </span>
                      </DropdownMenu.RadioItem>
                    ))}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
          {naming === "Prefix + Sequence" && (
            <input
              value={prefix}
              onChange={(e) => setPrefix(e.target.value.replace(/[/\\:*?"<>|]/g, ""))}
              placeholder="Smith"
              className="border-b border-[#474747] bg-transparent pb-2 text-[#e2e2e2] outline-none placeholder:text-[#777]"
            />
          )}
          <span className="text-[12px] text-[#ababab]">Ex: {example(naming, prefix)}</span>
        </div>

        <Divider />

        <div className="flex items-center justify-between">
          <span className="text-[#ababab]">Save to SD Card</span>
          <Toggle on={saveSd} onChange={setSaveSd} />
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={close}
            className="rounded-lg bg-[#2563eb] px-4 py-2 text-[14px] font-medium text-white hover:bg-[#3b7af5] active:bg-[#1d4ed8]"
          >
            Start Shooting
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
