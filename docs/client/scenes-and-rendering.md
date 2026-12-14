# Scenes and rendering

The map and the local system share one camera, canvas, render loop and coordinate system.
The [Observatory](http://localhost:5173/observatory) uses the same engine for the gallery
and its [free-flight galaxy](http://localhost:5173/observatory?tab=flight).
Run `npm ci` and `npm run dev` to use these pages without a game server.

## Controls

| Gesture | Result |
| --- | --- |
| Scroll or pinch in over a star | Approach it and enter its system when accessible |
| Keep zooming over a planet, station or ship | Follow the object as it moves |
| Zoom out | Release the close-up, then fly back to the map |
| Mouse drag, WASD, or Shift + wheel | Pan and release tracking |
| Drag one finger | Orbit a tracked object or pan when free |
| Right drag, Q or E | Orbit the target |
| Double-click or F | Focus a body or selection |
| Select a fleet in a system, then choose Follow on a ship portrait | Track that vessel within the formation. Use the fleet name to reopen the roster. |
| Home in a system | Frame the star and its orbits |
| C | Hide or restore the command interface |
| Drag in cinematic view while following a subject | Reframe the view around the current eye position |
| 0 in cinematic view | Center the subject again |
| P in a match | Download a PNG without the HUD, selection, orders, borders or orbit lines |
| V in a match | Open graphics, map layers and frame statistics |
| Esc | Dismiss the current control or step back |

[`Controls`](../../src/engine/Controls.ts) handles pointer capture, wheel units and touch
gestures in CSS pixels. A drag or pinch cannot also issue a click on release. The camera,
[labels](../../src/scenes/system/SystemLabelOverlay.ts) and
[selection rays](../../src/engine/SpatialIndex.ts) all use the same CSS projection.
Changing display resolution affects the drawing buffer independently.

## From map to orbit

1. [`Universe`](../../src/engine/Universe.ts) routes the pointer to the visible layer.
   [`GalaxyScene`](../../src/scenes/GalaxyScene.ts) identifies a permitted destination.
   The same flight controller handles wheel, touch and explicit star navigation.
2. [`Flight`](../../src/engine/Flight.ts) interpolates log distance. The selected star
   initially stays near the pointer, then moves toward the center as its system fills the view.
   A burst of wheel events stays attached to the original destination even if a different
   body crosses the cursor.
3. [`SystemStream`](../../src/game/SystemStream.ts) opens one speculative system detail
   subscription below a target radius of 154 galaxy units. Entering below 61 activates it.
   The server must confirm the detail for this perspective. A rejected destination or lost
   visibility cancels the approach. See [detail subscriptions](server-client-and-details.md).
4. One galaxy unit spans 14 local units. Rebasing around the star moves the camera target
   and the whole map by the same vector. With a local layer active, the mix rises smoothly
   between radii 74 and 24. A 240 ms ease-in starts at zero even if a slow scroll or pan has
   brought the camera inside this range. While detail is in flight, the map and known stellar
   body continue to render. [`SystemScene`](../../src/scenes/SystemScene.ts) joins the existing
   loop on arrival. A delayed response starts a separate fade for the newly supplied objects,
   leaving the star and the sky at their current brightness.
5. The stream stays active through short reversals and releases after the camera passes 91
   galaxy units on the way out. This separation between entry and departure prevents repeated
   subscribe/unsubscribe traffic when hovering near a system.

When switching focus between objects inside a system, [FocusPath](../../src/engine/FocusPath.ts)
checks the proposed route against the visible star and planets. The camera pulls back for
long transfers and bends around obstructions. Wheel and pan gestures can interrupt the
move. A surface check also keeps manual movements outside celestial bodies without
changing the requested orbit angles or zoom.

The optional [patrol](http://localhost:5173/observatory?tab=flight&tour=1)
and [ring crossing](http://localhost:5173/observatory?tab=flight&tour=rings) in free flight use
[`Flyby`](../../src/observatory/Flyby.ts) to steer the same camera. Both last 38 seconds.
A gesture takes control at the current position. During the crossing it also keeps the
offset view, so a drag can reframe the horizon. Choose **End tour** or press **Esc**
to restore the interface. Reduced-motion preferences disable automatic starts.

## Drawing a frame

[`Viewport`](../../src/engine/Viewport.ts) owns the canvas, scheduling, recovery and render
targets. It skips work while the document is hidden and limits outstanding submissions.
It resets a transient [`Frame`](../../src/engine/Frame.ts) and calls the scene to supply its
bodies, meshes, lights, strokes and effects.

- [`GalacticMap`](../../src/engine/GalacticMap.ts) draws known stars, hyperlanes, territory and
  volumetric nebulae. On the first galaxy frame, [DiskLight](../../src/engine/DiskLight.ts)
  builds a mipmapped field of starlight and dust on the GPU. The
  [disk shader](../../src/engine/shaders/disk.wgsl) samples it at different heights for
  parallax and projects the stellar bulge separately. Tactical views lower the background
  exposure to keep systems and lanes readable. The camera stays inside the same nebula when
  entering a member system. At orbital altitude, WebGPU integrates sight lines through
  the same spiral field from the star's map coordinates. It reuses that 1280 × 112 panorama
  across camera turns and even bends it around black holes. WebGL 2 approximates path
  length with an ellipse. Both place the warm core in the direction of the galactic center.
  [`Territory`](../../src/engine/Territory.ts) updates the ownership field when its inputs change.
- [`Solar`](../../src/engine/Solar.ts) places bodies with the shared
  [orbit functions](../../src/data/SystemCoordinates.ts). Stellar activity, terrain, rings and
  atmospheres are drawn by [WGSL shaders](../../src/engine/shaders/) and
  [`StellarAtmosphere`](../../src/engine/StellarAtmosphere.ts). Surface seeds are stable.
  WebGPU restricts surface shading to the projected disk and the glow to a narrow
  strip around its edge. Exact ray intersections determine the visible outline.
  Population and habitation control settlement lights. The planet manager and object
  panels reuse [small crops](../../src/data/CelestialAtlas.ts) of the rendered Observatory
  strips and request only the appropriate panorama for a known object.
  [Orbital lighting](../../src/engine/OrbitalLight.ts) retains known planets outside the
  frustum. The [lighting shader](../../src/engine/shaders/orbit.wgsl) measures how much
  of the star remains visible to a surface, ring or hull. Nearby ships also receive
  light reflected from the day side of a planet. WebGL 2 approximates disk overlap.
- [Rings](../../src/engine/shaders/ring.wgsl) have a finite thickness. Each ray can
  pass through two arcs of dust. WebGPU draws the far arc, the atmospheric
  glow, then the near arc over the solid scene. Each layer checks for a
  closer ship or surface. On WebGPU at Medium or higher,
  [individual fragments](../../src/engine/shaders/debris.wgsl) resolve near the camera.
  Each ring draws only the nearest eighth of each orbit. Larger pieces get rotating
  facets and chipped surfaces. Reduced motion freezes the dust and debris.
  In the gallery, [RingOrbit](../../src/observatory/RingOrbit.ts) uses the same
  seeded axis to position the camera. The **Altitude** slider crosses the
  equator at its midpoint and has finer control near the dust layer.
- [`Hyperlane`](../../src/engine/Hyperlane.ts) places each aperture at the corresponding
  route endpoint. Its three layers turn independently. Only a supplied movement plan
  can light an exit in a match. Departures intensify in cyan, arrivals fade in amber,
  and boosted fleets cast violet light. Prediction stops at the local endpoint while
  the client waits for a new system snapshot.
- [`FleetLayer`](../../src/engine/FleetLayer.ts) keeps transforms, banking and trail history
  keyed by ship ID. [`BattleEffects`](../../src/engine/BattleEffects.ts) renders server contacts.
  A [shield wave](../../src/engine/Shield.ts) stays in the struck unit's local coordinates.
  Its [two surfaces](../../src/engine/shaders/shield.wgsl) are depth tested separately.
  The unit can come from an observed projectile, a single-ship fleet or a recent matching
  damage timestamp. Ambiguous contacts keep a smaller fleet-level flash.
  Damage, movement orders and combat outcomes remain server decisions.
- [`SystemAssetRegistry`](../../src/engine/SystemAssetRegistry.ts) caches hulls, modules, stations
  and facilities by design and detail level. Livery, damage and highlighting are instance data.
  The designer and station inspector render the same [assemblies](3d-assets.md) as the game.
  A [geometry worker](../../src/engine/models/ModelQueue.ts) builds reusable meshes while
  the camera moves. Flight draws the best ready level and requests more detail ahead of the
  next zoom threshold. A hull and its chosen fittings switch together. The smallest ships
  keep real [3D profiles](../../src/engine/models/Profiles.ts) and their original drive anchors.
  If workers are blocked, the same generators run on the main thread.
  The ship designer, station inspector and construction menus reuse small
  [model portraits](../../src/ui/ModelArt.ts) baked from the same geometry.
- [`InstanceData`](../../src/engine/InstanceData.ts) subtracts the eye before packing positions
  into floats. [`Batches`](../../src/engine/Batches.ts) groups instances by mesh, reuses upload
  buffers and retires unused geometry. Each batch places local shadow casters first so that
  both passes share one upload. Coordinate conventions are Y up and +Z forward.

The [login patrol](../../src/engine/Dawn.ts) and [home convoy](../../src/engine/Convoy.ts)
share hulls, fittings and lighting with flight. Decorative canvases and equipment previews
stop scheduling frames while offscreen. With reduced motion the backdrops draw once,
then redraw as needed after resizing,
changing graphics options or restoring the device. Both use a still image when a
browser cannot draw the scene. Direct links to a game or the home page skip the
login scene and its assets while the session resolves.

## Graphics and recovery

WebGPU requires a secure context, normally HTTPS or localhost.
[`Pipelines`](../../src/engine/Pipelines.ts) shares one device and compiled programs across active
views. Each [`WebRenderer`](../../src/engine/WebRenderer.ts) owns its color, reversed-depth,
shadow and bloom textures. The renderer draws local shadows, sky, gas, bodies, models and
effects into a linear HDR scene. The final pass applies edge filtering, contact shading,
optional bloom and a filmic curve. At the lower presets, gas integration reuses a downsampled
bloom target before bloom extraction. Fine dust remains at display resolution.
[SkyState](../../src/engine/SkyState.ts) allows a stable view to reuse distant light in
linear HDR. The cache uses up to 32 MiB and is specific to the viewport and resolution.
Changes to the lens, sky, map projection and ownership invalidate the corresponding
image. Moving stars, clouds, bodies and ships always draw over it.

If WebGPU cannot start, the
[WebGL 2 renderer](../../src/engine/portable/PortableRenderer.ts) consumes the same geometry
and camera data with lighter GLSL shading. The View panel disables shadow maps and bloom on
this backend. Losing a WebGPU device invalidates shared pipelines. Each viewport tries to
reconnect with increasing delays while keeping its camera and scene. WebGL views rebuild
resources on the browser's context restoration event.

[`Graphics`](../../src/engine/Graphics.ts) persists quality preferences under
`stellarfronts.graphics.v1`. Low, Medium and High adapt the render scale to sustained frame times.
Ultra uses native volume integration and a fixed scale. Resolution is capped by the device limit
and the pixel budget of each viewport. A screenshot asks for twice the CSS size subject to those
same limits. Close-up models and their fittings use the saved image size for detail
selection, even if the worker is still building the live view. In a match, choose
**View → Save image** or press **P**. In cinematic view,
tap the canvas to reveal the camera button. The image is generated locally. Reduced
motion disables ambient animation by default.

## Browser checks

Use a local Chrome or Chromium installation. Set `CHROMIUM_PATH` if it is outside the paths
in [the test harness](../../scripts/render-browser.mjs). Each check runs its own loopback Vite
server with no game, authentication service or save.

| Command | Check |
| --- | --- |
| `npm run graphics:test` | Draw every catalogue entry, check nonempty pixels, compare eclipses and galaxy layers, and verify the removal of settlement lights and gas |
| `npm run graphics:panels` | Check planet intelligence, designer previews and station upgrades in the match UI |
| `npm run graphics:flight` | Check streamed model rigs, inspect and capture assets, use wheel and pinch inputs, interrupt both guided routes, and check for unwanted service traffic |
| `npm run graphics:recovery` | Force device or context loss, restore two concurrent views and compare their frames |
| `npm run graphics:production` | After `npm run build`, serve `dist/` and test the home page, module worker, flight and sign-in with graphics disabled |
| `npm run graphics:thumbnails` | Regenerate the WebGPU catalogue strips and home artwork under `public/observatory/` |
| `npm run models:check` | Compare all exported GLBs with their procedural assemblies |

For headless Linux with Chromium's software drivers, append `-- --software`. Add `--portable`
to exercise WebGL 2. Thumbnail generation always uses WebGPU. The software runs check
correctness. Measure frame rate and GPU memory on the target hardware using the same viewpoint
and quality settings.

```sh
npm run graphics:test -- --software
npm run graphics:flight -- --software --portable
npm run graphics:recovery -- --software
```
