# PISTOL LAB — PL-01 Meridian

**Interactive 3D Exploded View** · a non-functional industrial display object, built as a real-time WebGL2 inspection instrument.

> **Display geometry only.** PL-01 Meridian is a fictional, non-functional design study. It contains no working fire-control mechanism, no dimensional firearm specification, no internal connection data and no reproducible assembly procedure. Every “internal” module is invented sculpture. Nothing in this project is a guide to building or modifying a firearm.

![PISTOL LAB hero](docs/screens/final-desktop-hero.png)

---

## Run it

No build step. Three.js, fonts and all assets are local.

```bash
cd projects/pistol-lab
node serve.mjs 5185
# → http://127.0.0.1:5185/
```

Any static file server works too:

```bash
python -m http.server 5185
# or, from the WISHCRAFT repository root:
node scripts/build-site.mjs --skip-install --only=pistol-lab
node scripts/serve-site.mjs 5180
# → http://127.0.0.1:5180/projects/pistol-lab/
```

Requirements: a browser with **WebGL2 and hardware GPU acceleration**. The viewer deliberately refuses software rasterisers (`SwiftShader`, `llvmpipe`, …) instead of silently falling back to CPU rendering.

---

## What it is

PL-01 Meridian is a procedural precision-display object with **19 independent components** in three assemblies:

| Assembly | Components |
| --- | --- |
| **Upper** | Slide Shell, Optic Plate, Fluted Shroud, Front Index, Rear Index, Port Inset |
| **Lower** | Grip Shell, Grip Panel L/R, Flared Base, Guard Loop, Trigger Form, Display Rail, Control Lever, Index Pin, Fastener Set, Chassis Spine |
| **Display Modules** | Harmonic Core, Sensor Stack |

Every component is a real Three.js pivot group with its own geometry, PBR materials, world/local transform, bounds, statistics and dossier. The exploded view moves those pivots along authored 3D vectors; it is not a model swap, a sprite trick or a scale animation.

The model is built entirely from procedural geometry: chamfered extrusions, fluted profiles, rounded boxes, tubes, lathes, instanced checkering and serrations. There are **no image textures, no photos, no video, no downloaded GLB and no CDN dependencies**.

---

## Feature map

### Explosion & assembly
- One-click **EXPLODE** / **ASSEMBLE** with authored per-component paths.
- **Layer staging**: Full / Shell / Module / Open targets via the layer switch.
- **Explosion spread**: a 60–160% distance control in Settings tunes the authored 3D separation while keeping every path and guide rail in sync.
- **Timeline scrubbing** with real transforms at every progress value.
- Play, pause, reverse, ping-pong loop, 0.25×–2× speed.
- **Spatial guide rails** from each home position to its exploded position, with selected-path emphasis.
- **Callout labels** with numbered tags and thin SVG leader lines, projected from real 3D anchors.
- **Cinema** sequence: 40 s looping film with hero orbit, upper close-up, grip close-up, full explosion, suspension drift and reassembly.

### Inspection
- Hover outline and click-to-select with smooth camera fly-to.
- Right-hand dossier: name, number, assembly, material/finish, display mass, triangle count, description and surface readout.
- Rotate the selected part on X/Y/Z, adjust opacity, local detail scale, hide, ghost, isolate, reset.
- **Dock** a component into a floating inspection bay with a magnetic cradle ring; drag components in the viewport and release in the bay, or let them snap home.
- X-ray shell, clipping-plane section cut, wireframe, normals debug and component ID overlay.
- Real per-component material clones, so transparency/isolation never leak between parts.

### Camera & presentation
- Six presets: **Hero, Side, Top, Front, Exploded, Inspection** — all smoothly interpolated.
- Orbit, pan, wheel zoom, touch orbit/pinch-pan; double-click focus.
- Slow auto-orbit.
- ACES Filmic finishing, restrained bloom, GTAO contact shading, depth of field with autofocus, screen-space selection outline, fine film grain and vignette.
- Three render profiles: **Standard / High / Cinematic**, with adaptive resolution and graceful post-effect reduction on sustained low frame rate.
- Fullscreen, clean HUD (`H`), collapsible rails, responsive drawers on mobile.
- PNG capture.

### Engineering
- GPU-only rendering: WebGL2 context is requested with `failIfMajorPerformanceCaveat` and checked via `WEBGL_debug_renderer_info`; software contexts are rejected with a clear fatal panel.
- Real GPU telemetry when available: renderer/vendor/WebGL version, `EXT_disjoint_timer_query_webgl2` frame time (or **N/A**), FPS, CPU frame submission time, draw calls, triangles, estimated resident geometry/render-target memory, render resolution and DPR.
- Procedural HDR studio environment baked with `PMREMGenerator`; four studio light presets.
- Loading progress, WebGL context-loss overlay with automatic restore handling, window resize, pagehide resource disposal.
- URL state for camera, explosion, quality, part, autoplay, UI, panels, section, xray, wireframe, normals, IDs, mode and screenshot workflows.
- Local settings persistence for quality, finish, studio light, grain, callouts, reduced motion, auto-orbit, loop/speed and rails.
- Keyboard shortcuts and a complete help dialog.

---

## Controls

### Pointer

| Action | Result |
| --- | --- |
| Drag background | Orbit camera |
| Right-drag | Pan |
| Wheel / pinch | Zoom |
| Hover a component | Fine outline + name in the tree |
| Click a component | Select, populate inspector, fly to focus |
| Drag a component | Move it in 3D; release in the bay to dock or elsewhere to magnetise home |
| Double-click a component | Tighter focus |
| Double-click empty space | Return to the model |

### Keyboard

| Key | Action |
| --- | --- |
| `Space` | Play / pause sequence (or cinematic hold) |
| `E` / `A` | Explode / assemble |
| `1`–`6` | Hero / Side / Top / Front / Exploded / Inspection |
| `C` | Cinema on/off |
| `X` / `I` | X-ray / isolate |
| `K` / `W` / `N` | Section / wireframe / normals |
| `D` | Component IDs |
| `F` | Focus selected part |
| `O` | Slow auto-orbit |
| `R` | Reverse sequence direction |
| `S` | Capture PNG |
| `H` | Hide / show interface |
| `/` | Focus component search |
| `?` | Help |
| `Esc` | Close menu / clear selection |

---

## URL parameters

All parameters are optional and compose. Invalid values fall back safely.

| Parameter | Values | Effect |
| --- | --- | --- |
| `camera` | `hero` `side` `top` `front` `exploded` `inspection` | Initial camera preset |
| `explosion` | `0`–`1` | Initial explosion progress |
| `spread` | `0.6`–`1.6` | Explosion separation distance |
| `quality` | `standard` `high` `cinematic` | Initial render profile |
| `part` | component id, e.g. `slide` | Selects and inspects a component |
| `autoplay` | `1` / `0` | Starts sequence playback after boot |
| `mode` | `interactive` `cinema` | Starts the cinematic sequence |
| `ui` | `0` / `1` | Clean-interface mode |
| `panels` | `0` / `1` | Collapse/restore both side rails |
| `section` | `1` / `0` | Section cut |
| `xray` | `1` / `0` | X-ray shell |
| `wireframe` | `1` / `0` | Wireframe |
| 
ormals` | `1` / `0` | Normal debug |
| `ids` | `1` / `0` | Component ID overlay |
| `screenshot` | `1` | Deterministic capture mode: boot is exposed via `window.__PISTOL_LAB__`, autoplay is suppressed |
| `download` | `1` | Trigger a PNG download shortly after ready |

Example:

```text
?camera=exploded&explosion=1&quality=high&part=slide&ui=1&screenshot=1
```

Automation hook: `window.__PISTOL_LAB__` exposes `ready`, `app`, `state`, `model`, `timeline`, `listParts()`, `getGPUInfo()`, `getMetrics()`, `selectPart(id)`, `setCamera(name)`, `setExplosion(v)`, `setQuality(name)`, `capture({download})`, `loseContext()` and `restoreContext()`.

---

## Architecture

```text
pistol-lab/
├─ index.html                 UI contract, dialogs, import map
├─ styles/app.css             industrial interface system
├─ src/
│  ├─ main.js                 boot, App orchestration, public API
│  ├─ camera.js               OrbitControls, presets, focus/fit, DOF autofocus
│  ├─ cinema.js               looping camera/explosion sequence
│  ├─ interaction.js          raycast selection, drag, magnetic dock
│  ├─ timeline.js             scrub, tweens, ping-pong playback
│  ├─ ui.js                   tree, inspector, transport, dialogs, telemetry
│  ├─ core/
│  │  ├─ gpu.js               hardware gate, GPU info, timer, frame stats
│  │  ├─ pipeline.js          WebGL2 renderer, post chain, quality, adaptive resolution
│  │  ├─ studio.js            procedural HDRI, lights, plinth, guides, bay
│  │  ├─ state.js             state, URL params, persistence
│  │  └─ utils.js             math/timing helpers
│  ├─ model/
│  │  ├─ model.js             assembly pivots, transforms, opacity, clipping, debug
│  │  ├─ part-specs.js        19 component dossiers + explosion design
│  │  ├─ part-builders.js     procedural geometry for every component
│  │  ├─ geometry.js          profile/extrusion/flute/tube helpers
│  │  └─ materials.js         PBR roles, finish presets, studio presets
│  └─ ui/
│     ├─ tree.js              assembly tree, search, keyboard navigation
│     └─ callouts.js          projected labels + SVG leaders
├─ vendor/three/              local Three.js r187 build + addons
├─ assets/fonts/              self-hosted Inter Tight / IBM Plex Mono / Noto SC subset
├─ docs/screens/              browser QA evidence
├─ docs/QA_REPORT.md          actual test matrix and performance results
├─ tools/qa.mjs               Playwright hardware-browser verification
├─ serve.mjs                  dependency-free static server
└─ wish.json                  WISHCRAFT portfolio manifest
```

### Transform model

Each component owns a pivot group whose origin is the component’s measured bounding-box centre. Geometry is authored in model coordinates and offset inside that pivot, so:

```text
world position = home centre + explodeOffset × eased(progress) + user drag offset + dock blend
world rotation = user inspection quaternion
```

This keeps local rotation, free dragging, docked inspection and every intermediate explosion state mathematically coherent. No component is faked with scaling or swapping.

### Render chain

`RenderPass → OutlinePass → GTAO → DOF → Bloom → custom ACES finish (sRGB + vignette + grain)`

- Half-float HDR composer targets with MSAA (2× Standard, 4× High/Cinematic).
- Custom finish shader performs ACES, sRGB encoding, subtle chromatic aberration, contrast/saturation, vignette and monochrome grain.
- GTAO and DOF are enabled only on High/Cinematic; Standard keeps the lighter bloom+outline chain.
- Adaptive governor reduces resolution first, then DOF, then GTAO, then bloom strength; it never switches to software rendering.
- Static part meshes are merged per material role after generation; instanced serrations/checkering/fasteners remain instanced. Geometry and PMREM data stay on the GPU between frames.
- A deterministic 420-point studio dust field is animated entirely in its vertex shader (GPU) — no per-frame CPU particle simulation.

---

## Hardware / performance

Measured in Chrome with the reported ANGLE D3D11 backend on the machine used for development:

| Profile | Renderer | Resolution | Observed | Notes |
| --- | --- | --- | --- | --- |
| Standard | Intel UHD Graphics 770 (ANGLE D3D11) | 1440×900, DPR 1, scale 1.0 | **59.99 FPS mean**, GPU 12.49 ms, CPU 2.18 ms | GTAO/DOF off, MSAA 2× |
| High | Intel UHD Graphics 770 (ANGLE D3D11) | 1008×630, scale 0.7 (adaptive) | **35.2 FPS mean**, GPU 31.7 ms | GTAO + DOF + MSAA 4× are heavy on integrated graphics |
| Standard | Intel UHD Graphics 770 | 390×844 mobile viewport, DPR 1.35 | ~60 FPS in the integration pass | DPR-capped mobile render; see QA report for the formal desktop/tablet evidence |

These are measurements, not universal guarantees. The brief’s targets are Standard 60 FPS on ordinary integrated GPUs and High 60 FPS on mainstream discrete GPUs; a discrete GPU was not available in this environment, so High/Cinematic performance is not claimed for that class. See [docs/QA_REPORT.md](docs/QA_REPORT.md) for the current test matrix.

A fresh visit on an integrated GPU starts in **Standard**; High/Cinematic remain one click away and are persisted. The GPU guard, actual renderer string, timer-query result (or N/A), draw calls and estimated memory are visible in the bottom-left telemetry and the settings dialog.

---

## Verification

```bash
cd projects/pistol-lab
node serve.mjs 5187          # in one terminal
node tools/qa.mjs            # in another (Playwright + hardware Chrome)
```

The QA suite checks hardware/WebGL2, console/network cleanliness, the 19-component tree, explosion/assembly, timeline scrub, camera presets, selection/inspector, isolate/ghost/hide/rotate/reset, dock, x-ray, section, wireframe, normals, IDs, quality/finish/environment, help/settings/display modes, search, panels/HUD, keyboard shortcuts, PNG export, URL parameters, persistence, desktop/tablet/mobile layout and real GPU telemetry. Final result: **68 PASS · 0 FAIL · 2 documented warnings** (headless context-restore limitation). It writes structured results and screenshots into `docs/`.

---

## Notes & limitations

- **Non-functional by design.** The model does not represent a real firearm, real dimensions, a real trigger linkage, a real barrel bore or real assembly steps. No instructions are provided.
- The display mass values are fictional UI labels, not physical measurements.
- Headless Chrome on this test machine fires `webglcontextlost` but does not deliver a real `webglcontextrestored` event even for a minimal WebGL canvas. The app’s recovery UI path is verified with a synthetic restore event; on a normal browser the listener rebuilds the composer/environment when the context returns. The loss overlay also offers a page reload.
- High/Cinematic on integrated graphics can be below 60 FPS until the adaptive governor reduces effects; this is reported honestly rather than hidden.
- The 19 components are a curated display assembly, not an engineering BOM; names are design language, not functional parts.

## License

Project code and procedural model are original work for this repository. Three.js r187 is included locally under its MIT license in [`vendor/three/LICENSE`](vendor/three/LICENSE). Self-hosted fonts are used within their respective open licenses.



