# Client engineering

React hosts account pages, the game selector and the Observatory. A running match uses
an HTML command interface over a WebGPU or WebGL 2 canvas. See the [gameplay guides](../systems/)
for the rules of the simulation.

| Guide | Covers |
| --- | --- |
| [App flow and boot](app-flow-and-boot.md) | Routing, authentication, startup and cleanup |
| [Visual tour](visual-tour.md) | In-engine captures and links to the interactive exhibits |
| [Scenes and rendering](scenes-and-rendering.md) | Flight controls, drawing, quality settings and browser checks |
| [Ship and station artwork](3d-assets.md) | Editable GLBs, module sockets, facilities and animation |
| [UI panels](ui-panels.md) | HUD, panels, previews and modals |
| [Server client and details](server-client-and-details.md) | Snapshots, subscriptions and commands |
| [Flags](flags.md) | Procedural faction flags |

## Where to make changes

- Add a page under [`src/pages`](../../src/pages/) and register it in [`App.tsx`](../../src/App.tsx).
- Create an in-game panel under [`src/ui`](../../src/ui/). Connect it in
  [`GameUiCoordinator`](../../src/game/GameUiCoordinator.ts). Subscribe only while the data
  is needed and return the subscription handle on close.
- Put input and game-specific visual state in [`src/scenes`](../../src/scenes/).
  [`src/engine`](../../src/engine/) handles projection, graphics resources and drawing.
  [`src/observatory`](../../src/observatory/) exercises those same components without a server.
- Render the latest permitted server state. Send a command for changes to the match.
  See [compatibility](../must-read/04-backward-compatibility.md) before touching the protocol.
