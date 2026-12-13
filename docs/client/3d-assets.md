# Ship and station artwork

The playable models are built from the hulls, fittings and joints under
[`src/engine/models`](../../src/engine/models/). The scene, designer and station
inspector use [the same assemblies](../../src/engine/SystemAssetRegistry.ts).
The client can draw a fleet without fetching a mesh for each design.

## Fleet lineup

Each ship is framed to show its silhouette and standard fittings. All views come
from the WebGPU renderer. Run `npm ci` and `npm run dev`, then select a class name
to rotate the ship in the [Observatory](http://localhost:5173/observatory).
Use the **GLB** links to open the individual models.

| [Corvette](http://localhost:5173/observatory?tab=ships&item=corvette) | [Destroyer](http://localhost:5173/observatory?tab=ships&item=destroyer) | [Cruiser](http://localhost:5173/observatory?tab=ships&item=cruiser) |
| --- | --- | --- |
| ![Swept wings and twin vertical fins](showcase/models/corvette.webp) | ![Two narrow prows framing a recessed spine](showcase/models/destroyer.webp) | ![Broad shoulders around two equipment decks](showcase/models/cruiser.webp) |
| Falcon · [GLB](../../public/ships/corvette/model.glb) | Vanguard · [GLB](../../public/ships/destroyer/model.glb) | Resolute · [GLB](../../public/ships/cruiser/model.glb) |

| [Battleship](http://localhost:5173/observatory?tab=ships&item=battleship) | [Defense Platform](http://localhost:5173/observatory?tab=ships&item=defensePlatform) | [Army Ship](http://localhost:5173/observatory?tab=ships&item=armyShip) |
| --- | --- | --- |
| ![Stepped forward decks and four side galleries](showcase/models/battleship.webp) | ![Four radial platforms around the command module](showcase/models/defensePlatform.webp) | ![Reinforced passenger bays and a lowered bow ramp](showcase/models/armyShip.webp) |
| Bulwark · [GLB](../../public/ships/battleship/model.glb) | Sentinel · [GLB](../../public/ships/defense_platform/model.glb) | Legion · [GLB](../../public/ships/army_ship/model.glb) |

| [Science Ship](http://localhost:5173/observatory?tab=ships&item=scienceShip) | [Construction Ship](http://localhost:5173/observatory?tab=ships&item=constructionShip) | [Colonization Ship](http://localhost:5173/observatory?tab=ships&item=colonizationShip) |
| --- | --- | --- |
| ![Gold dish and long paired sensor booms](showcase/models/scienceShip.webp) | ![Two moving trusses with grasping arms](showcase/models/constructionShip.webp) | ![Twin rotating habitat rings on a central shaft](showcase/models/colonizationShip.webp) |
| Pathfinder · [GLB](../../public/ships/science_ship/model.glb) | Pioneer · [GLB](../../public/ships/construction_ship/model.glb) | Odyssey · [GLB](../../public/ships/colonization_ship/model.glb) |

### Inspect a fitting in a match

Open **Fleet Operations → Ship Designer**. Select a socket on the ship or a slot in
the surrounding rows. The camera moves to that mounting point. Hover over the
choices or move focus with Tab to compare them from the same angle. Click to
apply one to the draft. **Whole ship** returns to the previous angle and zoom.
**Inspect slot** moves back in. With the canvas focused, press **0** to reset.

## Starbase upgrades

All four stations are shown at the same camera distance and scale. The spire
keeps its place at the center as the docks expand. Follow the open arc of the
starbase around to the far side of the starhold, then look below the outer
berths for the lower deck of the fortress.

| [Outpost](http://localhost:5173/observatory?tab=stations&item=outpost) | [Starbase](http://localhost:5173/observatory?tab=stations&item=starbase) |
| --- | --- |
| ![A solitary spindle between two berths](showcase/models/outpost.webp) | ![Four berths connected by a partial arc](showcase/models/starbase.webp) |
| Level 1 · 2 berths · [GLB](../../public/starbases/outpost/model.glb) | Level 2 · 4 berths · [GLB](../../public/starbases/starbase/model.glb) |

| [Starhold](http://localhost:5173/observatory?tab=stations&item=starhold) | [Star Fortress](http://localhost:5173/observatory?tab=stations&item=starFortress) |
| --- | --- |
| ![Six berths on the completed ring](showcase/models/starhold.webp) | ![Nine berths, stacked decks and three extended docking piers](showcase/models/starFortress.webp) |
| Level 3 · 6 berths · [GLB](../../public/starbases/starhold/model.glb) | Level 4 · 9 berths · [GLB](../../public/starbases/star_fortress/model.glb) |

## Editable models

Each of the nine [ships](../../public/ships/) and four
[station frames](../../public/starbases/) has a high-detail `model.glb`.
Open it with Blender's glTF 2.0 importer. The [fitting library](../../public/ships/fittings.glb)
includes every ship module. The [facilities library](../../public/starbases/facilities.glb)
contains the station buildings and their moving parts.

- A ship opens with its default design. The hull, socket plates, moving parts
  and equipment are separate objects. The `paint` material is faction trim.
- A socket name includes the fitting type, section, slot and, where applicable,
  size. Labels count from one. Custom properties `index` and `section` count from
  zero and match the arrays in [ShipDesigns.ts](../../src/data/ShipDesigns.ts).
- To try a different fit in Blender, parent the fitting mesh from the library
  to a matching socket. Reset its local location, rotation and scale. The
  separate `emitter` child stays with the fitting. Keep the parent socket's
  transform, which includes the section's scale and orientation.
- Station berths and hangars carry their slot numbers. Parent the building's
  `.model` group to the berth, keeping any articulated children in the group.
  The terminal tier has nine berths and two stacked promenades.
- The `Operations` clip samples 30 seconds of the runtime joints. Geometry
  uses the simulation's Y-up, +Z-forward basis. The exporter reflects Z
  and reverses winding for glTF. Importers handle any further axis conversion.

## Change and validate the artwork

Edit the TypeScript model sources for changes that should appear in play.
Run `npm run models:export` to regenerate the GLBs and `npm run models:check`
to verify that the files match. The exporter is one way. Editing an exported
GLB in a modelling package does not update the procedural source.

Use `node --import tsx --test server/tests/visual-assets.test.ts server/tests/system-asset-registry.test.ts`
to verify the exported transforms, installed components, capacities and
geometry at all three detail levels.
