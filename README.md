# StellarFronts

[![StellarFronts — a patrol crossing the dawn line](public/observatory/patrol.webp)](docs/client/visual-tour.md)

StellarFronts is a browser-based multiplayer 4X space-strategy prototype. Players claim a country,
explore a persistent procedural galaxy, build planetary and orbital infrastructure, design fleets,
research technologies, trade, negotiate, and fight real-time battles. The custom WebGPU renderer
keeps one camera from the galaxy map to a ship in orbit. React handles account and home pages.
The command HUD uses HTML over the game canvas.

Balance and content are still in active development.

## Try the flight controls

[Watch a 38-second flight](docs/client/showcase/flight.mp4) from the spiral arms to a shipyard,
alongside a cruiser and down to low orbit. [Open the gallery](docs/client/visual-tour.md)
for ships, stations and stellar phenomena.

Run `npm ci` and `npm run dev`. Open
[the Observatory](http://localhost:5173/observatory) to inspect the ships, station tiers,
planets, stars and nebulae. It works with the client alone.

- [Free flight](http://localhost:5173/observatory?tab=flight) opens a sample galaxy. Point at
  a star and scroll or pinch in. Keep zooming toward a planet or a patrol ship to follow it.
  Reverse the gesture to fly back out.
- [Take a tour](http://localhost:5173/observatory?tab=flight&tour=1) flies past the orbital city
  at Erath-α and down to a moving planet. Any camera gesture hands you control. With reduced
  motion enabled, use **Take a tour** to start.
- [Cross the rings](http://localhost:5173/observatory?tab=flight&tour=rings) takes you from the
  spiral arms to the ice around Nawis-β I. Drag as the red giant rises to frame your own shot.
- [Fly through the rings](http://localhost:5173/observatory?tab=planets&item=Methane&view=Rings) of Nereid. Move **Altitude** through the middle and zoom between bands.
- In a match, press **V** for graphics and map layers, **F** to focus and **C** for cinematic
  flight. **P** saves a clean screenshot. System access follows your faction’s intelligence.

WebGPU requires a secure browser context such as localhost or HTTPS. Other supported browsers
use WebGL 2. See [rendering and controls](docs/client/scenes-and-rendering.md) and
[editable 3D assets](docs/client/3d-assets.md).

## Quick start

Requirements: a current Node.js release supported by the dependencies and npm.

```bash
npm install
```

Create `.env` in the repository root:

```env
ADMIN_PASSWORD=replace-with-a-local-admin-password
DEV_PANEL_PASSWORD=replace-with-a-local-dev-panel-password
CONTROL_TOKEN=replace-with-a-long-random-shared-control-token
```

Both variables are required; startup fails instead of falling back to a built-in password. Values are
read literally, so parentheses or quotes become part of the password. Then run:

```bash
npm run dev:all
```

Open `http://localhost:5173`. The local stack uses:

| Service | Default |
| --- | --- |
| Vite client | `http://localhost:5173` |
| Auth HTTP server | `http://localhost:8788` |
| Orchestrator game gateway | `ws://localhost:8787` |

See [the local development guide](docs/must-read/06-local-dev-and-environments.md) and
[`.env.example`](.env.example) for all environment variables and production examples.

## Architecture

For an isolated overnight test with 15 active AIs, the full default map, every production tick and forensic recording, run `npm run grandsimulation`. It defaults to 15 wall hours and an 80 GB soft budget with old-log compaction. For unattended execution with crash recovery, use `pm2 start ecosystem.grandsimulation.cjs`. It uses no live servers or auth database. See the [grand simulation guide](docs/server/grand-simulation.md) for storage estimates, recovery and result analysis.

For an isolated three-country combat test with two matched colonies each, run `npm run ai:simulate -- war --days 1800`. The countries start at war and cannot make AI peace in this fixture. The AI must recruit and deploy its own ground troops. See the [war validation guide](docs/server/war-validation.md) for recordings and timing limits.

StellarFronts normally runs as three long-lived processes:

- `src/`: React pages, the WebGPU engine, DOM HUD/panels, and gameplay modules shared with the server.
- `server/auth-server.ts`: account, profile, news, messaging, game-catalog, and developer HTTP APIs.
- `server/orchestrator.ts`: the supervised multi-version host and public WebSocket gateway.

The orchestrator launches `server/index.ts` once per active code version and proxies each client to
the correct runtime. Game state is saved per game; accounts and cross-game progression live in
SQLite. The `/dev` panel is the normal operations surface for versions, lifecycle, failures,
verified backups, rollback, and gateway/process health.

`src/data/` and `src/game/` are imported by both browser and server code. Changes there affect both
builds and must remain compatible with persisted state and the supported wire protocol. Start with
[the engineering docs](docs/README.md) before changing shared models.

## App routes

- `/`: login and signup.
- `/home`: game catalog, joined games, account profile, progression, quests, and achievements.
- `/observatory` opens the interactive gallery. `?tab=flight` opens its sample galaxy.
- `/game/:gameId` opens the connected galaxy and system command view.
- `/news` and `/news/:slug`: public news, comments, and voting.
- `/dev`: password-gated developer and version-management tools.

Google and Microsoft OAuth routes currently return `501`. Email-verification UI exists, but there is
no backend verification flow.

## Gameplay

Implemented systems include:

- A deterministic 500-star, 15-faction galaxy with hyperlanes and generated planets/nebulae.
- Field-level intelligence with sensor suites, current/stale observations, known lanes, nebula
  blocking, and current information for owned assets.
- Real-time fleet movement with route segments, system/hyperlane travel, orbiting, merging, retreat,
  tactical formations, repair orders, and selectable doctrines.
- Modular ship design across hulls, sections, weapons, defenses, and utilities.
- Starbase construction, upgrades, buildings, shipyards, ship queues, defenses, and repairs.
- Planetary districts, urban sub-districts, buildings/upgrades, construction queues, and colonies.
- Population by species, jobs/classes, housing, amenities, happiness, crime, stability, growth,
  habitability, species rights, and living standards.
- Food, minerals, energy, goods, alloys, and research production/upkeep with shortages.
- Technology prerequisites, active/passive research, unlocks, and economic/fleet modifiers.
- Government laws and positions, recruitable leaders, and planet/fleet/government assignments.
- Market prices, player pressure, direct trades, transaction history, and auto-trade orders.
- Diplomacy messages, border policies, wars, treaties, migration/trade privileges, and peace terms.
- Continuous fleet/starbase combat with range bands, projectiles, interception, subsystem damage,
  tactical orders, retreats, reports, and captured systems.
- Situations, decision events, notifications, admin commands, and runtime developer controls.

## Account progression and Dark Matter

XP, 20 account levels, achievements, weekly/three-day quests, news activity, and direct messages are
stored per account. Achievements and quests reward both XP and Dark Matter.

Dark Matter carries across games. It currently supports:

- 10× fleet movement for 1 Dark Matter per in-game moving day, stopping on arrival or when the
  account runs out.
- Immediate planetary construction completion at
  `max(1, ceil(remaining days × 0.05))` Dark Matter.

The game server performs atomic account debits and pushes balance updates to every connected session
for that account. See
[Account Progression & Dark Matter](docs/systems/account-progression-and-dark-matter.md).

## Accounts and persistence

Authentication uses PBKDF2 password hashes and an HttpOnly `sf_session` cookie. First startup seeds:

- `observer` / `observer`: read-only full-truth observer.
- `admin` / `$ADMIN_PASSWORD`: privileged read-only game observer with admin commands.
- `color_1` through `color_15`: ordinary local player accounts whose password matches the username.

Ordinary accounts claim a generated country independently in each game. Account state, sessions,
memberships, news, messaging, and progression are stored in `server/state/auth.sqlite`. Game saves
are stored under `server/state/games/<gameId>/game-state.json`.

## Versioning

The current build advertises protocol version 12 and schema version 30. Schema 30 is a deliberate
new-game boundary for persistent Army Units and ground battles; schema-29 saves are not migrated.
The browser client accepts wire protocols 5 through 12. The orchestrator
checks compatibility before moving a game and creates checksummed, version-aware backups around
destructive operations. Corrupt or incompatible saves are quarantined and preserved rather than
being replaced with a fresh galaxy.

See [Versioning & Schema](docs/must-read/03-versioning-and-schema.md) before changing persisted or
wire state.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite client. |
| `npm run auth:dev` | Start the auth HTTP server. |
| `npm run server:dev` | Start the standalone game WebSocket server. |
| `npm run dev:all` | Start client, auth, and the multi-version orchestrator/gateway. |
| `npm run dev:bare` | Start client, auth, and one standalone game server. |
| `npm run orchestrator:dev` | Start the multi-version gateway/orchestrator. |
| `npm run control` | Call orchestrator version/game lifecycle commands. |
| `npx tsc --noEmit` | Type-check client and shared TypeScript. |
| `npm run server:typecheck` | Type-check server and shared TypeScript. |
| `npm run server:test` | Run the Node server test suite. |
| `npm run server:test:coverage` | Run server tests with enforced line, branch, and function coverage floors. |
| `npm run models:export` / `npm run models:check` | Export or verify the editable GLBs. |
| `npm run graphics:test` | Draw every asset class in Chromium and check the rendered output. |
| `npm run graphics:panels` | Check planet, ship and station previews on the game panels. |
| `npm run graphics:flight` | Check gallery and flight controls with wheel, keyboard and touch. |
| `npm run graphics:recovery` | Force device or context loss and compare two restored views. |
| `npm run graphics:production` | Test the built site, including the geometry worker, responsive layout and static login. Run `npm run build` first. |
| `npm run graphics:thumbnails` | Regenerate the Observatory's WebP strips and home artwork. |
| `npm run build` | Type-check and build the production client. |
| `npm run preview` | Preview the production client build. |

## Repository map

```text
package.json     Project metadata, dependencies, and npm commands
*.config.*       Tool configuration (Vite, TypeScript, Wrangler)
scripts/         Local utilities, asset generators, and bundle checks
src/
  auth/          Auth client and shared account/profile types
  components/    React shells and shared page components
  data/          Shared gameplay models and definitions
  game/          Protocol, time, boot, and shared gameplay helpers
  engine/        WebGPU renderer, WGSL, WebGL 2 compatibility, cameras and model assemblies
  observatory/   Catalogue, exhibits and sample flights
  pages/         Login, home, game, news, Observatory and developer pages
  scenes/        Interactive galaxy and system layers
  ui/            In-game DOM HUD, panels, and modals
server/
  game/          Authoritative simulation, persistence, intelligence, snapshots
  tests/         Node test suite
  auth-store.ts  SQLite accounts, catalog, news, messaging, progression
  auth-server.ts HTTP API
  index.ts       Game server/runtime and command handlers
  orchestrator.ts Multi-version host and gateway
docs/            Engineering and gameplay-system documentation
resources/       Source and original art, models, and texture packs
public/          Browser-served static assets
```

Original, unprocessed assets belong under `resources/original-assets/` (split into `models/` and
`textures/`). Runtime assets served by the client belong under `public/`.

## Documentation

- [Documentation index](docs/README.md)
- [Project overview](docs/must-read/01-project-overview.md)
- [Architecture and data flow](docs/must-read/02-architecture.md)
- [Contributing rules](docs/must-read/05-contributing-rules.md)
- [Gameplay systems](docs/systems/README.md)
- [Server engineering](docs/server/README.md)
- [Client engineering](docs/client/README.md)
