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
4. **The removal is mocked.** A removed area is filled with a blur of the
   photo. There's no inpainting model in the repo (the models in
   `public/models` only find / outline things). Options to run in the browser:
   **MI-GAN** (~30 MB ONNX, fast, fills a 512px crop around each removal,
   good on small / medium objects; suggested) or **LaMa** (~200 MB, better
   on large areas, heavy and slower). Either replaces the blur: Remove / Save
   Changes would run it on a crop and paste the result back. Or use a model
   the ML team already has.

## Behaviour

5. **"Remove from All Images"** is still not wired.
6. **No step-by-step undo while editing an applied removal.** Changes now wait
   for Save Changes, and Clear drops them all at once, but there's no ⌘Z for
   a single stroke as the draft has.
7. **Manual Patch above Smart:** should "No distractions detected" also count
   as done, and should the order stay once the smart removal is deleted?
   Smart removals made before the flag existed aren't marked.
8. ~~**Add / Subtract menus**~~ Resolved: Retouch's menus now list only its own
   tools (Brush, Object Brush, Object Box, Lasso), the same as Manual Patch and
   the toolbar. No Subject / People / Landscape, and no "Keep" heading.
9. **Remove** shows a short "Removing…" chip before it saves (Save Changes
   shows "Saving changes…").

## Design system

10. **Still on loupe components, not DS:** the removal rows, the Add /
    Subtract menu and the object Feather / Edge sliders. They're Object
    Removal's own copies now (RemovalParts), so switching them to DS no longer
    touches Masking.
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

## Changes made to Retouch (for review)

What changed in Object Removal since `ab7cfab`, to go over together.

- **Separate from Masking.** Same interactions, but its own brush / overlay /
  pins / Select Object settings, and its own panel pieces (`RemovalParts`),
  canvas pieces and toolbar adapter (`RemovalCanvas`), and tool list
  (`removal-tools`). Masking's panel is back to its own version.
- **Toolbar.** Ajinkya's floating toolbar (from main), driven by Object
  Removal's settings. Its brush sliders moved off the panel; the toolbar is
  the only place for Size / Feather / Flow and Select Object Feather / Edge.
  Until a tool is picked, its tool list is held open (no default tool).
- **One tool set everywhere.** Brush, Object Brush, Object Box, Lasso, in the
  Manual Patch row, the toolbar and the Add / Subtract menus (no Subject /
  People / Landscape). "Rectangle select" is now Object Box. The panel and
  toolbar light up the same tool; the panel's Add / Subtract → Brush sets the
  toolbar's Brush / Eraser like in Masking.
- **Flat removal rows.** A removal is one row (thumbnail, name, eye, ✕); the
  strokes / objects it's made of aren't listed. ✕ deletes it with Undo in
  the toast (also right-click → Delete and the Delete key).
- **Draft.** "New removal" (Draft) with its own undo; Clear / Remove on the
  photo and in the panel; Remove saves with Undo in the toast; switching
  photo or tab discards it.
- **Editing a removed area.** Changes wait for Save Changes: Clear / Save
  Changes on the photo (placed under the edit, not the whole area) and in the
  panel's Editing section (Unsaved / Applied tag). Leaving the photo or tab
  drops unsaved changes.
- **Smart Object Removal** folds while manual work is going on, now with a
  smooth height / fade animation.
- **Merged main** (`d0ad5b5`, masking update + toolbar). Main has since moved
  on (`376bf84`, Before / After compare), not merged yet.
