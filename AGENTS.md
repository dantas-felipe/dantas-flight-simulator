<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Simulator
- The flight simulator is a classic global-script page kept intact in `public/sim/` and shown by `src/routes/index.tsx` in a full-screen iframe. Why: its ~60 scripts share one global scope and load order; porting to React modules would break them.
- Files over ~20 MB never go in `public/`; upload with `lovable-assets`, keep the pointer in `src/assets/`, and list the URL in `public/sim/js/boot/asset-urls.js`. Why: hosting rejects static files over 25 MB.
- Night apron lighting lives in `public/sim/js/mundo/iluminacao-patio.js` (`DFS_PATIO`): additive ground glow per airport plus a small fixed pool of real lights moved to the poles nearest the camera, kept in the scene at intensity 0 by day. Why: one real light per pole, or adding/removing lights, slows every frame and recompiles shaders.
- Airport realism extras (approach/centreline lights, parked aircraft, stands, fence, beacon, runway pads/rubber) live in `public/sim/js/mundo/aeroportos-realismo.js` (`DFS_REAL`), called from one hook at the end of `addAirportDetails`, each part in its own try/catch. Why: the user wants additions only; a failure there must never break the original airport build.
- Real airport layouts come from OpenStreetMap via `osm-aeroportos.js` (`DFS_OSM`), glued to the game by `osm-ligacao.js` (must load before it); Caruaru (`real: true`, AISWEB data) keeps its original generator; airports without OSM data get ONLY the real runway (OurAirports) — no invented taxiways, aprons, terminal, hangars, stands or parked aircraft. Why: the user wants real-world layouts only, nothing created.
- ATC (`public/sim/js/atc/`): `atc-engine.js` is the controller (DECEA-style phraseology, ATIS, readback, lineup-and-wait, circuit calls, simulated traffic, MAYDAY/PAN-PAN); `atc-voice.js` is TTS (per-sector voices, number-to-words, pauses, radio noise); `atc-world.js` bridges airports/wind/QNH/weather; `atc-ui.js` + `css/atc.css` is the panel. Voice (`DFS_ATC_CORE.handle(text)`) and buttons (`DFS_ATC_CORE.request(id)`, catalog `ACTIONS` in the engine) share one intent pipeline. Why: a button must behave exactly like the equivalent spoken call.
- 3D cumulus clouds are drawn by `public/sim/js/clima/nuvens-realistas.js`, which replaces `buildClouds`/`updateCloudCells` at load time (must load after `nuvens.js`) with soft camera-facing puffs sorted back to front per cell, and keeps the `cloudMesh`/`cloudPuffs` contract used by `nuvens.js`; on failure it falls back to the original sphere clouds. Why: soft-edged clouds need blending and ordering the opaque spheres never had, and the in-cloud whiteout and quality settings read that contract.
