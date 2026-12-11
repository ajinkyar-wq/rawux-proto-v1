# Object Removal: parked for discussion

Points raised while building Object Removal on the masking code, kept for a
later discussion. Newest at the bottom.

## Detection

1. **People need a visible face.** People detection keeps a person only if
   the face detector also finds their face (confidence ≥ 0.65). People facing
   away, small or blurred are dropped. 33 of the 68 shipped analyses have no
   people, including every photo but one in the second sample set
   (`h001`–`h034`). Options: count people without a face, lower the face
   threshold, or leave it. Shipped results (`public/ai-masks/*.json`) override
   fresh runs, so a change needs them regenerated. Masking's People would
   change too.
2. **The People picker doesn't scale.** Add / Subtract → People… lists every
   person, each with Entire Person plus all their parts. With a crowd that's
   a very long list. (Masking only now: Retouch's menus no longer have People.)
3. **The Smart scan is mocked.** Its four types (Exit Signs, Fire Alarms, Fire
   Extinguishers, Thermostats) and their shapes are made up per photo. The
   ADE20K model already in the app could find some real distractions
   (signboard, pole, streetlight, trash can, car, person), but not these four.
4. ~~**The removal is mocked.**~~ Now filled by **MI-GAN**
   (`public/models/migan_pipeline_v2.onnx`, ~28 MB, MIT), in the browser on
   a crop around each removal. Remove / Save Changes wait for it. Still open:
   LaMa for large areas, or the ML team's own model; the fill is redone after
   a reload (not stored); a blur shows if the model fails.

## Behaviour

5. **"Remove from All Images"** is still not wired.
6. **No step-by-step undo while editing an applied removal.** Changes now wait
   for Save Changes, and Clear drops them all at once, but there's no ⌘Z for
   a single stroke as the draft has.
7. ~~**Manual Patch above Smart**~~ Resolved: Manual Patch is always the first
   section, Smart Object Removal the second — the order no longer moves with
   what's been removed. `Removal.smart` is still set by the smart removal but
   nothing reads it now; keep it if we want to mark those rows later.
8. ~~**Add / Subtract menus**~~ Resolved: Retouch's menus now list only its own
   tools (Brush, Object Brush, Object Box, Lasso), the same as Manual Patch and
   the toolbar. No Subject / People / Landscape, and no "Keep" heading.
9. **Remove** shows a short "Removing…" chip before it saves (Save Changes
   shows "Saving changes…").

## Design system

10. **Still on loupe components, not DS:** the removal rows, the Add /
    Subtract menu and the object Feather / Edge sliders. They're Object
    Removal's own copies now (RemovalParts), so switching them to DS no longer
    touches Masking. The Manual Patch tiles and the distraction-type chips are
    also RemovalParts: the kit has no labelled tile (IconButton is 20 / 24px)
    and its Pill is a toggle with an X, not a static chip with an icon. Both
    are built from the kit's tokens — candidates for the kit if they spread.
11. **DS Checkbox labels are 13px**, which is tight for long names ("Fire
    Extinguishers") in the two-column results grid.

## Project

12. **`yarn build` fails** with `Could not resolve entry module "index.html"`,
    on the committed code too. Likely from installing with yarn while the repo
    uses bun (`bun.lock`). `yarn.lock` is untracked.
## Behaviour (added later)

13. **⌘Z in Retouch with no draft open undoes the last Masking change.**
    Masking's undo (from main) uses the album history, which is shared; the
    draft's own ⌘Z only takes over while a draft exists.
14. **The toolbar pill shows the Brush icon before any tool is picked**, while
    the tool list is held open. A neutral icon may read better.
15. **With no Removed list, a removal can't be hidden, renamed or found from
    the panel.** Hide / rename lived on the row; deleting needs the area
    selected on the photo first. Show Overlay is only in the panel after a
    scan now; otherwise it's the `O` key.
16. ~~The toolbar still lists Object Brush as a tool~~ — the floating brush
    toolbar is gone from Object Removal.
17. ~~Feather and Flow have no control~~ — decided: Object Removal's brush
    has Size only; feather / flow are fixed (`REMOVAL_BRUSH`).
18. ~~Editing controls shown twice~~ — the panel's "Editing …" row is gone;
    a removed area is edited from its pin's bar only.

## Changes made to Retouch (for review)

What changed in Object Removal since `ab7cfab`, to go over together.

- **Separate from Masking.** Same interactions, but its own brush / overlay /
  pins / Select Object settings, and its own panel pieces (`RemovalParts`),
  canvas pieces and toolbar adapter (`RemovalCanvas`), and tool list
  (`removal-tools`). Masking's panel is back to its own version.
- **Toolbar.** Ajinkya's floating toolbar (from main), driven by Object
  Removal's settings. Feather / Flow and Select Object Feather / Edge are
  on the toolbar only; Size is on both the toolbar and the panel (under the
  Brush tile), the same setting.
  Until a tool is picked, its tool list is held open (no default tool).
- **One tool set everywhere.** Brush, Object Brush, Object Box, Lasso, in the
  toolbar and the Add / Subtract menus (no Subject / People / Landscape).
  "Rectangle select" is now Object Box. The panel and toolbar light up the
  same tool; the panel's Add / Subtract → Brush sets the toolbar's Brush /
  Eraser like in Masking. Manual Patch shows three of them as tiles (Brush,
  Object Box, Lasso). Object Brush is a checkbox under the Brush tile ("finds
  the object you paint over") with the brush Size slider; the Brush tile stays
  lit for both brushes. The toolbar and the Add / Subtract menus still list
  Object Brush as its own tool.
- **No Removed list in the panel.** Removals live on the photo only: each
  removed area has a blue pin (hover: "<name> · click to edit"). Clicking it
  shows the area's mask overlay and an edit bar under the pin: Add ▾ /
  Subtract ▾ (kit DropdownSelector + Menu listing the brush types), Reset
  (drop unsaved changes), ✓ (save / close) and Delete. Pins and the bar hide
  while a stroke is drawn. Delete key and right-click → Delete still work,
  with Undo in the toast. The draft and a removed area being edited still show as a row
  (thumbnail, name, eye) above their Clear / Remove pair.
- **Draft.** "New removal" (Draft) with its own undo; Clear / Remove on the
  photo and in the panel; Remove saves with Undo in the toast; switching
  photo or tab discards it.
- **Editing a removed area.** Changes wait for Save Changes: Clear / Save
  Changes on the photo (placed under the edit, not the whole area) and in the
  panel's Editing section (Unsaved / Applied tag). Leaving the photo or tab
  drops unsaved changes.
- **Smart Object Removal** is a plain section now (no accordion, no folding
  while manual work goes on). It's the second section, under Manual
  Patch, and its opening state lists what it looks for as chips (Exit Signs,
  Fire Alarms, Thermostats, Fire Extinguishers) in place of the banner —
  `public/patch/graphic.png` is unused and can go if the banner isn't coming
  back. People, in the design with a NEW badge, is left out for now.
- **Merged main** (`24badef`, masking update, Before / After compare, object
  model preload + WebGPU).
