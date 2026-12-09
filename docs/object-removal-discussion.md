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
   a very long list.
3. **The Smart scan is mocked.** Its four types (Exit Signs, Fire Alarms, Fire
   Extinguishers, Thermostats) and their shapes are made up per photo. The
   ADE20K model already in the app could find some real distractions
   (signboard, pole, streetlight, trash can, car, person), but not these four.
4. **The removal is mocked.** A removed area is filled with a blur of the
   photo. There's no inpainting model.

## Behaviour

5. **"Remove from All Images"** is still not wired.
6. **No undo while editing an applied removal.** Changes apply right away. The
   draft has its own ⌘Z, but editing does not.
7. **Manual Patch above Smart:** should "No distractions detected" also count
   as done, and should the order stay once the smart removal is deleted?
   Smart removals made before the flag existed aren't marked.
8. **Add / Subtract menus:** Lasso is only in Manual Patch, not in the menus.
   "Keep" is a heading in the Subtract menu, not the button label.
9. **Remove** shows a short "Removing…" chip before it saves.

## Design system

10. **Still on loupe components, shared with Masking:** tool option sliders
    and their section header, the mask / removal rows, the People / Landscape
    pickers. Switching them would change Masking too.
11. **DS Checkbox labels are 13px**, which is tight for long names ("Fire
    Extinguishers") in the two-column results grid.

## Project

12. **`yarn build` fails** with `Could not resolve entry module "index.html"`,
    on the committed code too. Likely from installing with yarn while the repo
    uses bun (`bun.lock`). `yarn.lock` is untracked.
