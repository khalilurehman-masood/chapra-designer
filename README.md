# Chapra Designer — first prototype

Offline app for chapra shopkeepers: design a bamboo roof in 3D, get the exact material list and cost.
Built from the finalized specification (React + TypeScript + Vite + Three.js + Zustand).

## See it right now (no install)

Open `preview/chapra-designer.html` in Chrome (desktop or phone). Everything is in that one file.

## Run the source

Needs Node.js 20+.

```
npm install
npm run dev      # opens a dev server; use the "Network" URL to try it on your phone (same Wi-Fi)
npm test         # engine unit tests
npm run build    # production build in dist/
npm run build:single   # one self-contained HTML file in dist-single/
```

## What works

- **Pillar distances**: dotted lines on the ground join neighbouring pillars, labelled in feet and inches. Labels show for the row nearest you (or the selected pillar's row), plus the row-to-row distances at the near end; looking straight down (plan view) labels every row. A gap that differs from your chosen spacing (a moved pillar, an odd last bay) turns orange; labels follow a pillar live while you drag it. The same button shows **secondary bamboo spacing**: a dotted line along the eave of the near slope with a tick at each secondary; each gap is labelled when there is room, otherwise one summary label ("↔ 2′ × 21"); a gap that differs from your setting (usually the last) is always labelled. In the **plan view** (rotate to look straight down) the distances follow the topmost layer still ticked under Layers: pillars → distances between pillars; primary bamboo → length of each piece (joins as orange dots); secondary or binding bamboo → spacing; chik, kaani or plastic → the size on each mat or sheet ("12 × 22"), with overlaps coloured orange (no numbers). Toggle with the **↔ Distances** button next to Layers.
- **No-keyboard input**: every measurement is a − / + stepper (hold to repeat; the step suits the field: 1′ for length/width, 6″ for spacing, 3″ for overlaps and overhangs). Tap the value for a feet + inches wheel with quick-pick chips and a keyboard fallback. Counts use a stepper; centre row position is a slider snapping every 6″ with the distance shown. Rates and money still use the number keypad.
- **Layer switches**: the Layers checkboxes (Design) and the Layers grid at the top of the estimate are the same switches: unticking a layer greys it, hides it in 3D and leaves it out of the estimate; ticking it again uses its current catalogue rates. Sections have no separate on/off toggle; a switched-off layer's section is greyed.
- **Panel follows the layers**: ticking or unticking a layer under Layers opens the panel section of the topmost visible layer, collapses the rest and scrolls it to the top of the panel (sections run from the ground up).
- **3D editor**: opens in 3D and reframes itself when the length, width or template changes; rotatable (cannot go under the ground), layer visibility toggles. Rotate to look straight down for the plan view.
- **Tap a pillar** to select it; **drag the selected pillar** (snaps every 6 in, optional lock to its row), with live distances to its neighbours. Tap a bamboo or covering to open its layer.
- **Templates**: V roof (centre row taller, movable centre), single slope (shop front), lean-to against a wall.
- **Pillars**: spacing mode or count mode (a new project starts with the spacing used last), uneven-spacing warning with equal-spacing options, row sizes, in-ground depth (global and per pillar), above/in-ground labels, remove/put back, per-pillar size.
- **Pankha**: a layer just above the tarpal (below kaani / chik 2), in two qualities, Pankha Poch and Pankha Malir (7 × 18 ft, laid like kaani). Either chik layer can use Chik (good) or Chik (low).
- **Bamboo types**: Golden and Ghabba bamboo are separate materials with their own sizes, rates and stock; the Primary and Secondary sections each choose either.
- **Layers**: pillars → primary bamboo (along rows) → secondary (across, every 2 ft) → chik → tarpal → pankha → kaani (off by default) → low chik → binding bamboo (along each secondary, or on fewer lines: **Binding lines** count in the binding card; the app spreads them evenly over the secondaries, always keeping both ends). Each covering can be switched off.
- **Optimizer**:
  - Bamboo and binding bamboo: long runs are joined with the cheapest chain (joins shown as orange dots); all pieces are then cut from stock lengths using cost per foot actually used (within stock limits), then each piece is downsized to the cheapest stock that still holds its cuts. This is a strong heuristic, not a proven minimum.
  - Chik and kaani: exact search over stick lengths; every seam sits on a secondary bamboo with at least the target overlap; per layer choose **Cheapest** or **Fewest mats** (fewest pieces over the roof; ties go to the cheaper). Both try one mat over the ridge and one mat per slope.
  - Tarpal: rectangular sheets (length × width), each size tried both ways round; cheapest wins; upper sheets lap over lower; on a V roof the ridge is covered by a crossing.
- **Estimate** (green **Estimate** button next to Layers, opens a full-screen popup): one screen with the layer switches and column headings frozen at the top; each row shows the item, pieces needed, its rate (editable right there, saved to Rates) and cost (every piece priced at its rate: the figure is what to ask the client); stock shortages shown at the top, other costs for the job (binding wire, nails, labour: one amount each), private "my extra", final figure, cutting and join plan. Tap a row to highlight it in 3D.
- **Rates**: edit sizes and rates per material (chik, kaani and tarpal: enter **Rs / sq ft** or the piece's total, each fills the other); add/remove sizes. **In stock** per size: ticked = plenty, ticked with a number = only that many, unticked = not available. The optimizer never suggests more than is in stock: chik, kaani and tarpal find the exact cheapest layout within the limits (tarpal can mix sizes column by column); bamboo cutting respects limits and splits long runs when long bamboo runs out; pillars warn when there are not enough.
- **+ Size in every layer section**: each layer lists its material's sizes with a **+ Size** button; set the dimensions with steppers, the rate and stock, and the new size is used by the optimizer straight away.
- **Projects**: save/open/delete (saves the rates used), export and restore a backup file.
- **Urdu / English** switch with right-to-left layout (Noto Naskh Arabic font bundled, works offline).
- Undo/redo (also Ctrl+Z / Ctrl+Shift+Z).

## Structure

```
src/engine/      plain TypeScript, no React or Three.js
  types.ts       design document, catalogue, engine output
  catalogue.ts   sample catalogue (SAMPLE RATES) and default settings
  generate.ts    design + catalogue → pillars, rods, coverings, warnings, estimate
  linear.ts      bamboo join chains and cutting-stock optimizer
  cover.ts       chik/kaani seam search, plastic sheet tiling
  engine.test.ts unit tests
src/renderer/Scene3D.ts   Three.js view: instanced meshes, camera, picking, dragging
src/store/store.ts        Zustand store: design document, undo/redo, persistence
src/ui/                   React screens and panels, English/Urdu text
```

## Not done yet (next steps)

- Android packaging with Capacitor and SQLite (storage is browser localStorage for now).
- Dragging bamboo joins in 3D (they are shown, placed automatically).
- "Save as my template".
- Warning messages are English only.
- Performance check on a low-end Android phone.
- Kaani direction, overlap defaults and lean-to wall details still to confirm (see spec).
- **Looking up from inside**: keep rotating down past ground level and the camera slides along the ground in under the roof, so you can tilt up until you're looking almost straight up at the bamboo and chik. Rotating back up returns to your earlier distance. The camera never goes below the ground (about 1 ft above it at the lowest).
- **Pillar rows**: rows start about 10 ft apart and are added as the width grows (a V roof adds them in pairs, one each side of the ridge, so the count stays odd: 3, 5, 7). − / + on **Rows of pillars** sets the count yourself; **Auto** goes back to following the width. Each row has its own height above ground, depth in the ground, distance from the row before and number of pillars (equal by default, spread evenly along the length). The end rows and the ridge set the shape; the rows between them sit on a straight slope ("even") unless you set them, and a set distance makes the other gaps on that side share the rest evenly, so the ridge stays put. Each row gets the shortest pillar in stock that covers above + in ground; any extra length goes into the ground (shown under the row), and a row with no long-enough size gets a warning.
