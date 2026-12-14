# From the spiral arms to the shipyard

These are frames from the WebGPU renderer. The same models fly in a match, in the
ship designer and in the [Observatory](http://localhost:5173/observatory).
To explore them locally, run `npm ci` and `npm run dev`. The Observatory works without a login.

[![Patrol ships crossing an inhabited world's dawn line on the way to a starhold](../../public/observatory/patrol.webp)](http://localhost:5173/observatory?tab=flight&tour=1)

## Fly to Erath-α

[![A view across the four spiral arms of the sample galaxy](showcase/spiral.webp)](http://localhost:5173/observatory?tab=flight)

[Watch the recorded flight](showcase/flight.mp4) · 38 seconds · 720p · 9.5 MiB

The camera passes through a stellar nursery, rounds the docks at Erath-α and flies
alongside a cruiser. Follow the aurora into daylight and climb back out to the spiral arms.
The clip is one continuous shot, captured at 24 fixed steps per second. Playback speed
is independent of the machine that rendered it.

[Fly the same route](http://localhost:5173/observatory?tab=flight&tour=1) in the Observatory.
Drag, pinch or scroll to take control at any point. With reduced motion enabled, press
**Take a tour** to start.

In [free flight](http://localhost:5173/observatory?tab=flight), point at any star and
keep scrolling in. Hold the pointer over a ship to follow it as you get closer. Right-drag
to look along its hull. Scroll out to see the star, the surrounding cloud and the whole galaxy.

## Look back toward the core

| From the patrol | From the orbital docks |
| --- | --- |
| ![The leading patrol ship with the galactic center above its bow](showcase/patrol-sky.webp) | ![The same dust lanes and warm galactic center above the station, with Erath blazing below](showcase/port-sky.webp) |

Follow the broken band of dust across the sky at Erath-α. The warm patch behind it
points back toward the center of the galaxy. Turn toward the rim to see the cooler
light of the outer arms. Fly to a different star to see how those arms line up from there.

## At the hyperlane

| Departing cruiser | Arriving destroyer |
| --- | --- |
| ![Blue light building ahead of a cruiser as it leaves the system](showcase/departure.webp) | ![A destroyer crossing the amber light of the same gate on its way in](showcase/arrival.webp) |

In [free flight](http://localhost:5173/observatory?tab=flight), choose **Erath-α** and
select **Hyperlane to Dezor-γ**. The two crossings repeat while you follow the gate.
With reduced motion enabled, the cruiser holds its approach. In a match the light
follows the routes of fleets you can see.

## The orbital city

[![Nine berths on the twin decks of the Star Fortress](showcase/city.webp)](http://localhost:5173/observatory?tab=stations&item=starFortress)

The same central spire anchors [four generations of stations](3d-assets.md#starbase-upgrades). Follow the arms out to the
first two berths on an [outpost](http://localhost:5173/observatory?tab=stations&item=outpost).
The next upgrade joins the outer docks with an open arc. The starhold closes the ring.
On the fortress, a second promenade carries traffic below nine industrial and civic berths.
Switch to [Building](http://localhost:5173/observatory?tab=stations&item=starFortress&view=Building)
to watch the work lights move.

## A closer look at the fleet

[![Resolute cruiser with ivory hull plates, teal livery and fitted modules](showcase/cruiser.webp)](http://localhost:5173/observatory?tab=ships&item=cruiser)

Look down on the two equipment decks of the [cruiser](http://localhost:5173/observatory?tab=ships&item=cruiser).
Switch between **Standard**, **Refit** and **Empty slots** without changing the camera.
On the civilian ships, watch the survey array sweep, the construction arms close and the
two habitat rings rotate in opposite directions. Compare [all nine silhouettes](3d-assets.md#fleet-lineup) and download the editable
models with their attachment points and animated joints.

## Light on the shield

| [Cruiser](http://localhost:5173/observatory?tab=ships&item=cruiser&view=Shield) | [Fortress](http://localhost:5173/observatory?tab=stations&item=starFortress&view=Shield) |
| --- | --- |
| ![A blue pulse spreading across the bow of a cruiser in formation](showcase/shield.webp) | ![The leading edge of a shield wave moving around the outer berths of a fortress](showcase/bastion.webp) |

These two staged encounters use the game's combat effects. In **Shield** view, tap a
point on the field. Turn the model to watch the ripple pass around the hull. A hit
in a match moves with its ship as the formation turns.

## Weather and local time

| [Nereid](http://localhost:5173/observatory?tab=planets&item=Methane) | [Aurelia at night](http://localhost:5173/observatory?tab=planets&item=Grassland&view=Night) |
| --- | --- |
| ![An enormous storm in blue latitudinal bands under ice rings](showcase/rings.webp) | ![Golden city networks and a green aurora along the polar night](showcase/nightside.webp) |
| Follow the thin shadow of the rings across the cloud bands. | Turn toward the dark hemisphere to see the aurora above the cities. |

## Cross the rings

[![Nawis-β rising over an orbital fortress, seen through the ice along the limb of its first planet](showcase/nawis.webp)](http://localhost:5173/observatory?tab=flight&tour=rings)

[Fly from the spiral arms to Nawis-β I](http://localhost:5173/observatory?tab=flight&tour=rings).
Watch the aurora slip out of view as the ring bands resolve into individual
pieces of ice. Drag during the crossing to take over and frame the giant star.
Choose **Cross the rings** on the map to start the route again.

### Explore the ice

[Watch the crossing over Nereid](showcase/ring-flight.mp4) · 8 seconds · 720p · 3.3 MiB

In this WebGPU capture, the camera descends through a gap in Nereid’s ice.
Watch the far arc disappear behind the clouds as the near arc passes overhead.
The recording uses 30 fixed steps per second.

| [Sunrise over Halcyon](http://localhost:5173/observatory?tab=planets&item=Gaseous&view=Rings) | [Nereid’s ice](http://localhost:5173/observatory?tab=planets&item=Methane&view=Rings) |
| --- | --- |
| ![An amber sun above the dusty rings and bright limb of a gas giant](showcase/ring-sunrise.webp) | ![Faceted ice against the blue storm clouds of a methane world](showcase/ring-ice.webp) |

Choose **Rings** on either giant. Move **Altitude** slowly from above to below and
pause at **Level**. Drag to turn around the equator. Scroll or pinch to travel
between bands. On WebGPU at Medium or higher, watch the inner fragments overtake
the outer ones. On Low and WebGL 2 the dust bands remain visible.

To find a ringed world in [free flight](http://localhost:5173/observatory?tab=flight),
fly to **Nawis-β**. Focus on **Nawis-β I**, zoom in close and tilt with a right drag
or one finger until the bands run edge-on across the clouds.

Press **C** or hide the controls, then drag to bring the horizon into frame. The
camera stays in orbit as the planet moves. Right-drag to turn around the planet
while keeping it off center. Press **0** or use **Center subject** to face the planet again.

## Chase an eclipse

[![A rocky satellite casting a soft-edged shadow across the sea and clouds of Aurelia](showcase/eclipse.webp)](http://localhost:5173/observatory?tab=planets&item=Grassland&view=Eclipse)

Open [Eclipse](http://localhost:5173/observatory?tab=planets&item=Grassland&view=Eclipse)
and drag **Transit**. Watch the shadow narrow as it reaches the edge of the planet.
Try it on [Halcyon](http://localhost:5173/observatory?tab=planets&item=Gaseous&view=Eclipse)
to move the shadow from the clouds across the rings. The satellite is part of the
demonstration. In a game the actual orbits determine when two planets line up.

## Starlight and dust

| [Ember](http://localhost:5173/observatory?tab=stars&item=K) | [The Cradle](http://localhost:5173/observatory?tab=nebulae&item=stellarNursery) |
| --- | --- |
| ![Arches of plasma above the rim of an orange dwarf](showcase/gold.webp) | ![Pink and blue cloud knots and intervening dark dust](showcase/nursery.webp) |
| Loops of plasma rise above the bright granules. | Switch from **Outside** to **Within** to see how dust divides the cloud. |
| [Pulsar](http://localhost:5173/observatory?tab=stars&item=Pulsar) | [Black hole](http://localhost:5173/observatory?tab=stars&item=Black%20Hole) |
| ![Jets and twisting blue and violet filaments](showcase/ion.webp) | ![Light from the rear of the accretion disk bending above the shadow](showcase/horizon.webp) |
| Rotate around the narrow jets to see the surrounding field. | Tilt the disk nearly edge-on to follow the lensed far side. |

The archive is a sample sky. In a match, exploration and intelligence determine what you
can see. See [controls and graphics settings](scenes-and-rendering.md) for the differences
between rendering modes.
