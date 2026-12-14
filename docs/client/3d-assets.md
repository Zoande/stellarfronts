# Ship and station artwork

The playable models are built from the hulls, fittings and joints under
[`src/engine/models`](../../src/engine/models/). The scene, designer and station
inspector use [the same assemblies](../../src/engine/SystemAssetRegistry.ts).
The client can draw a fleet without fetching a mesh for each design.

## Inspect a fitting in a match

Open **Fleet Operations → Ship Designer**. Select a socket on the ship or a slot in
the surrounding rows. The camera moves to that mounting point. Hover over the
choices or move focus with Tab to compare them from the same angle. Click to
apply one to the draft. **Whole ship** returns to the previous angle and zoom.
**Inspect slot** moves back in. With the canvas focused, press **0** to reset.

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
