# PISTOL LAB — Browser QA Report

**Generated:** 09/11/2026, 19:45:48 (Asia/Shanghai)

**Result:** 68 passed · 0 failed · 2 warnings · 0 informational (70 checks)

## Scope

Browser QA for the no-build static PISTOL LAB site: boot health, hardware WebGL2 gate, local assets and self-hosted fonts, URL-deep-linking, interactive inspection UI (including explosion spread), real rendered-pixel verification, GPU-timed performance, WebGL context loss, localStorage persistence, responsive layout at 1440×900 / 1024×768 / 390×844, and the final evidence screenshots. The application source was not modified.

## Hardware & environment

- **GPU:** Google Inc. (Intel) — `ANGLE (Intel, Intel(R) UHD Graphics 770 (0x0000A780) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- **WebGL:** WebGL 2.0 (OpenGL ES 3.0 Chromium); renderer reports hardware acceleration: yes
- **Extensions:** GPU timer available, float render targets available, max samples 8
- **DPR / viewport:** evidence captured at device scale factor 1; desktop 1440×900, tablet 1024×768, mobile 390×844
- **Chrome:** 156.0.8078.81 (headless: yes) · Node v25.2.1 · playwright-core 1.64.1
- **Server:** http://127.0.0.1:5187/ (existing)
- **Fonts:** Inter Tight, IBM Plex Mono, Noto Sans SC (self-hosted woff2, all loaded)

## How to run

```powershell
cd D:\workspace\许愿池\projects\pistol-lab
# terminal 1 — static server
python -m http.server 5187 --bind 127.0.0.1
# terminal 2 — QA harness
node tools/qa.mjs
```

The harness reuses a server on `http://127.0.0.1:5187/` when present, otherwise starts one on port 5191. It requires Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe` and `playwright-core` from the sibling inference project. It writes `docs/QA.json`, this report and `docs/screens/final-*.png`.

## Test matrix

### Environment & assets

| Check | Result | Measured / note |
| --- | --- | --- |
| Boots to ready state with no console/page errors, failed requests or 404s | **PASS** | responses: 44; consoleWarnings: 0; readyState: complete |
| Hardware GPU / WebGL2 renderer reported by the page (not software) | **PASS** | vendor: Google Inc. (Intel); renderer: ANGLE (Intel, Intel(R) UHD Graphics 770 (0x0000A780) Direct3D11 vs_5_0 ps_5_0, D3D11); version: WebGL 2.0 (OpenGL ES 3.0 Chromium) |
| All assets are local and load with HTTP 200 | **PASS** | fonts: 4; styles: 1; vendorModules: 19 |
| Self-hosted font families load and are applied | **PASS** | fontFaces: [{"family":"Inter Tight","status":"loaded"},{"family":"IBM Plex Mono","status":"loaded"},{"family":"IBM Plex Mono","status":"loaded"},{"family":"Noto …; checkedFonts: {"interTight":true,"interTightBody":true,"plexMono":true,"notoSansSc":true}; fontFamilies: {"brand":"\"Inter Tight\", \"Noto Sans SC\", \"Helvetica Neue\", Arial, sans-serif","mono":"\"IBM Plex Mono\", \"Noto Sans SC\", ui-monospace, SFMono-… |

### URL parameters

| Check | Result | Measured / note |
| --- | --- | --- |
| ?camera=side applies the SIDE preset | **PASS** | state: {"camera":"side"}; camera: {"x":0.05000000000000003,"y":0.9500000000000008,"z":7.500000000000004,"label":"SIDE","controlsEnabled":true,"quality":"standard"} |
| ?camera=exploded&explosion=1 fully explodes and frames the model | **PASS** | state: {"camera":"exploded","explosion":1}; detail: {"progress":1,"slideOffset":{"x":0.04000000000000001,"y":1.04,"z":0.02},"label":"EXPLODED","modelStatus":"EXPLODED","calloutCount":8,"guidesVisible":t… |
| ?quality=standard selects the STANDARD render profile | **PASS** | quality: standard; label: STANDARD; htmlQuality: standard |
| ?part=slide preselects the Slide Shell in the inspector | **PASS** | selectedId: slide; partName: Slide Shell; partId: PL01-SLD |
| ?autoplay=1 starts the explosion sequence automatically | **PASS** | playing: true; direction: 1; timelinePlaying: true |
| ?panels=0 closes both rails and exposes panel tabs | **PASS** | panels: {"left":false,"right":false}; htmlLeft: closed; htmlRight: closed |
| ?ui=0 hides the HUD and shows the interface restore control | **PASS** | hudHidden: true; htmlHud: hidden; restoreHidden: false |
| ?screenshot=1 hides the loading overlay immediately and pauses playback | **PASS** | screenshotMode: true; playing: false; loadingHidden: true |
| ?section=1&xray=1 enables the section cut and x-ray shell | **PASS** | section: true; xray: true; sectionPressed: true |
| ?spread=1.4 scales the explosion offsets and guide-rail endpoints | **PASS** | spread: 1.4; modelSpread: 1.4; urlSpread: 1.4 |

### Interactive interface

| Check | Result | Measured / note |
| --- | --- | --- |
| VIEW menu selects a camera preset | **PASS** | camera: side; label: SIDE; popoverHidden: true |
| EXPLODE button animates to full explosion | **PASS** | progress: 1; explosion: 1; status: EXPLODED |
| ASSEMBLE button returns to the assembled state | **PASS** | progress: 0; explosion: 0; status: ASSEMBLED |
| Timeline scrub to ~0.5 updates progress and geometry | **PASS** | progress: 0.5; explosion: 0.5; ariaNow: 50 |
| Tree selection populates the inspector and focuses the camera | **PASS** | selectedId: gripShell; name: Grip Shell; partId: PL01-GRP |
| ISOLATE dims all other components | **PASS** | isolated: true; pressed: true; selectedOpacity: 1 |
| HIDE/SHOW toggles component visibility | **PASS** | hidden: {"hidden":true,"pivotVisible":false,"flag":"HIDDEN","button":"SHOW","eyePressed":"false"}; shown: {"hidden":false,"pivotVisible":true,"flag":"VISIBLE","button":"HIDE"} |
| GHOST/RESTORE adjusts selected component opacity | **PASS** | ghosted: {"ghosted":true,"opacity":0.35,"label":"RESTORE","slider":"100"}; restored: {"ghosted":false,"opacity":1,"label":"GHOST"} |
| Rotate + RESET restores component orientation | **PASS** | before: {"x":0,"y":0,"z":0,"w":1}; rotated: {"quaternion":{"x":0.19509032201612825,"y":0,"z":0,"w":0.9807852804032304},"matrix":[0.19509032201612825,0,0,0.9807852804032304]}; reset: {"quaternion":{"x":0,"y":0,"z":0,"w":1},"scale":1,"opacity":1} |
| DETAIL SCALE and OPACITY sliders drive the selected part | **PASS** | detail: {"scale":1.4,"opacity":0.55,"scaleText":"140%","opacityText":"55%","contentScale":1.4}; reset: {"scale":1,"opacity":1} |
| DOCK puts the selected part fully inside the inspection bay (not cropped) | **PASS** | projected: {"left":531.5062045733354,"right":932.2452993678254,"top":363.974852836963,"bottom":550.0552087693615,"width":400.73909479449003,"height":186.08035593…; bay: {"left":300,"right":1108,"top":68,"bottom":776}; widthFraction: 0.496 |
| X-RAY rail toggles ghost shells | **PASS** | xray: true; pressed: true; active: true |
| SECTION rail enables a real clipping plane | **PASS** | section: true; pressed: true; sectionActive: true |
| WIREFRAME rail switches materials to wireframe | **PASS** | wireframe: true; pressed: true; materialsWireframe: [true,true,true] |
| NORMAL rail swaps in the normal-debug material | **PASS** | normals: true; pressed: true; normalMode: true |
| IDS rail shows component code callouts | **PASS** | ids: true; pressed: true; callouts: 16 |
| Quality popover switches HIGH and back to STANDARD | **PASS** | high: {"quality":"high","label":"HIGH","html":"high","msaa":4,"gtao":true,"dof":true,"metrics":{"fps":30.010003334444672,"averageFps":44.133083060314924,"cp…; standard: {"quality":"standard","msaa":2} |
| Settings dialog switches surface finish | **PASS** | gpuText: ANGLE (Intel, Intel(R) UHD Graphics 770 (0x0000A780) Direct3D11 vs_5_0 ps_5_0, D3D11); titanium: {"finish":"titanium","modelFinish":"titanium","pressed":["true"],"dialogOpen":true}; graphite: {"finish":"graphite","modelFinish":"graphite","pressed":["true"]} |
| Settings dialog switches studio environment | **PASS** | warm: {"environment":"warm","studioEnvironment":"warm","exposure":1.08,"pressed":["true"]}; neutral: {"environment":"neutral","studioEnvironment":"neutral"} |
| Settings DISPLAY MODES toggle x-ray/section/wireframe/normals/ids and CAPTURE PNG | **PASS** | modes: {"xray":{"on":{"state":true,"pressed":"true","label":"X-RAY"},"off":{"state":false,"pressed":"false"}},"section":{"on":{"state":true,"pressed":"true",…; capture: {"suggested":"pistol-lab-pl01-2026-11-09T11-44-24.png","bytes":1396958,"width":1353,"height":846} |
| Settings LOOP SEQUENCE checkbox syncs with the transport loop state | **PASS** | before: {"loop":true,"timelineLoop":true,"checked":true,"transportPressed":"true"}; off: {"loop":false,"timelineLoop":false,"checked":false,"transportPressed":"false"}; on: {"loop":true,"timelineLoop":true,"checked":true,"transportPressed":"true"} |
| Settings TOGGLE FULLSCREEN engages fullscreen (or refuses gracefully in headless) | **PASS** | requested: true; after: {"fullscreen":true,"htmlFullscreen":"true","toast":"PNG captured at render resolution."}; exited: {"fullscreen":false} |
| EXPLOSION SPREAD slider scales part separation and guide endpoints, and persists to state | **PASS** | baseline: {"spread":1,"modelSpread":1,"offsetLength":1.0409610943738483,"offsetY":1.04,"guideLength":1.0409610943738483,"guideEndpoint":{"x":0.06752238422632217…; sliderInfo: {"min":"60","max":"160","step":"1","value":"100"}; ui: {"sliderValue":"140","label":"140%","stateSpread":1.4,"modelSpread":1.4,"apiSetSpread":true} |
| Help dialog opens with the shortcut manual and closes | **PASS** | title: Interface & Shortcuts; shortcuts: 19 |
| Search filters the component tree | **PASS** | filtered: {"visible":["slide","slideStop"],"total":19,"status":"02 MATCHES / PL-01","statusHidden":false}; cleared: {"visible":19,"statusHidden":true} |
| Left and right rails collapse and restore | **PASS** | leftClosed: {"panels":{"left":false,"right":true},"html":"closed","tabHidden":false,"ariaExpanded":"false"}; leftOpen: {"panels":{"left":true,"right":true},"html":"open"}; rightClosed: {"panels":{"left":true,"right":false},"html":"closed","tabHidden":false} |
| H hides the HUD and restores it | **PASS** | hidden: {"hudHidden":true,"html":"hidden","restoreHidden":false}; restored: {"hudHidden":false,"html":"visible","restoreHidden":true} |
| Space toggles explosion playback | **PASS** | playing: {"playing":true,"timelinePlaying":true,"icon":"❚❚","playState":"PLAYING"}; paused: {"playing":false,"icon":"▶","playState":"PAUSED"} |
| E explodes and A assembles | **PASS** | exploding: {"tweenTo":1,"progress":0.004307562500000001}; assembling: {"tweenTo":0,"progress":0.004280758493729255} |
| Keys 1–6 select all six camera presets | **PASS** | observed: [{"camera":"hero","label":"HERO"},{"camera":"side","label":"SIDE"},{"camera":"top","label":"TOP"},{"camera":"front","label":"FRONT"},{"camera":"explod…; expected: ["hero","side","top","front","exploded","inspection"] |
| Keys X/I/K/W/N/D toggle display modes | **PASS** | xrayOn: true; xrayOff: false; isolateOn: true |
| F focuses the selected component | **PASS** | camera: inspection; label: INSPECTION; selectedId: gripShell |
| C starts and stops the cinematic sequence | **PASS** | started: {"cinema":true,"cinemaPlaying":true,"mode":"cinema","playState":"CINEMA PLAY","htmlCinema":"true"}; stopped: {"cinema":false,"mode":"interactive","camera":"hero","htmlCinema":"false","label":"HERO"} |
| CAPTURE downloads a real PNG at render resolution | **PASS** | suggested: pistol-lab-pl01-2026-11-09T11-44-37.png; bytes: 1522410; width: 1411 |
| Clicking the rendered model selects a component in 3D | **PASS** | clicked: {"id":"gripShell","x":713.9783100356159,"y":497.0541209994843}; selected: gripShell |

### Performance

| Check | Result | Measured / note |
| --- | --- | --- |
| STANDARD profile performance over a 6s window | **PASS** | fps: {"mean":59.99,"median":59.99,"min":59.75,"max":60.15,"p95":60.13,"stddev":0.09}; gpuMs: {"mean":12.49,"median":12.45,"p95":13.13,"samples":23}; cpuMs: {"mean":2.18,"median":1.88} |
| HIGH profile performance over a 6s window | **PASS** | fps: {"mean":35.2,"median":35.26,"min":30.06,"max":43.98,"p95":40.77,"stddev":3.57}; gpuMs: {"mean":31.7,"median":31.16,"p95":40.4,"samples":23}; cpuMs: {"mean":3.33,"median":2.69} |

### Context loss

| Check | Result | Measured / note |
| --- | --- | --- |
| loseContext() shows the explicit GPU context lost overlay | **PASS** | visible: true; title: Rendering context suspended; stateText: AWAITING CONTEXT RESTORE |
| Real webglcontextrestored event after restoreContext() (headless limitation probe) | **WARN** | limitation: Headless Chrome did not dispatch webglcontextrestored for WEBGL_lose_context.restoreContext(); verified with a direct canvas event listener.; restoreAttempt: {"eventFired":false,"isContextLost":true,"overlayVisible":true} |
| RELOAD SCENE recovers a fully working view | **PASS** | ready: true; overlayHidden: true; fatalHidden: true |
| Synthetic webglcontextrestored probe (labelled synthetic, not used as recovery evidence) | **WARN** | reason: Synthetic dispatch produced browser errors, so it is not used as recovery evidence; the physical reload path is the verified recovery.; synthetic: {"beforeOverlay":true,"afterOverlay":false,"stateText":"CONTEXT RESTORED / REBUILDING","toast":"","glLost":true,"consoleErrors":[],"pageErrors":[{"mes… |

### Persistence

| Check | Result | Measured / note |
| --- | --- | --- |
| Settings changes are written to localStorage | **PASS** | initial: {"raw":"{\"quality\":\"standard\",\"finish\":\"graphite\",\"environment\":\"neutral\",\"adaptive\":true,\"grain\":true,\"callouts\":true,\"reducedMoti…; stored: {"quality":"high","finish":"titanium","environment":"warm","adaptive":true,"grain":true,"callouts":true,"reducedMotion":false,"autoRotate":false,"loop…; loopOff: {"loop":false,"checked":false,"transportPressed":"false"} |
| Quality/finish/environment/panel state survives a reload | **PASS** | quality: high; finish: titanium; environment: warm |

### Evidence captures

| Check | Result | Measured / note |
| --- | --- | --- |
| Capture final-desktop-hero.png (1440×900, STANDARD, UI visible) | **PASS** | bytes: 722900; meanLuminance: 7.22; stdLuminance: 19.94 |
| Capture final-desktop-inspection.png (selected part, populated dossier) | **PASS** | bytes: 601807; meanLuminance: 5.04; stdLuminance: 16.33 |
| Capture final-desktop-section.png (section cut enabled) | **PASS** | bytes: 686859; meanLuminance: 7.6; stdLuminance: 26.63 |
| Capture final-desktop-xray.png (x-ray shell enabled) | **PASS** | bytes: 651617; meanLuminance: 4.78; stdLuminance: 16.75 |
| Capture final-desktop-wireframe.png (wireframe debug) | **PASS** | bytes: 733759; meanLuminance: 5.23; stdLuminance: 18.99 |
| Capture final-desktop-help.png (help dialog) | **PASS** | bytes: 162422; meanLuminance: 7.22; stdLuminance: 19.94 |
| Capture final-desktop-exploded.png (full explosion at HIGH, callouts) | **PASS** | bytes: 588239; meanLuminance: 5.08; stdLuminance: 18.98 |
| Capture final-mobile-hero.png (390×844, panels closed, no overflow) | **PASS** | bytes: 209079; meanLuminance: 6.53; stdLuminance: 18.92 |
| Capture final-mobile-panel.png (assembly drawer open) | **PASS** | bytes: 78374; meanLuminance: 6.62; stdLuminance: 19.13 |
| Capture final-tablet-hero.png (1024×768) | **PASS** | bytes: 511753; meanLuminance: 8.53; stdLuminance: 21.52 |

### Responsive layout audit

| Check | Result | Measured / note |
| --- | --- | --- |
| 1440×900 layout: no overflow, clipped chrome, missing content or contrast failures | **PASS** | scrollWidth: 1440; horizontalOverflow: false; contrastSamples: [{"selector":".tree-item__meta","ratio":4.64,"required":4.5,"fontSize":7,"color":"rgb(131, 124, 112)","background":"rgb(16, 15, 13)","sample":"SLD · S… |
| 390×844 mobile layout: default panels closed, no overflow, touch targets | **PASS** | scrollWidth: 390; transport: {"x":0,"y":714.8,"width":390,"height":129.2,"top":714.8,"right":390,"bottom":844,"left":0}; touchTargets: [{"selector":".transport button","label":"Reverse playback direction","width":40,"height":44},{"selector":".transport button","label":"Play explosion … |
| 1024×768 tablet layout: no overflow or clipped chrome | **PASS** | scrollWidth: 1024; panels: {"left":"closed","right":"closed"}; transport: {"x":16,"y":652,"width":992,"height":100,"top":652,"right":1008,"bottom":752,"left":16} |

## Performance (real render loop, GPU timer)

Measured at 1440×900 in a stable 6s window after a 3s shader-warmup. Adaptive resolution was left at its saved default (ON), so the render resolution and scale in the table are what the app actually used.

| Profile | Requested=applied | Samples | FPS mean / median / min | GPU frame | CPU time | Draw calls | Triangles | Render resolution | DPR | Render scale | Post effects |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| STANDARD | yes | 23 | 59.99 / 59.99 / 59.75 | 12.49 ms (median 12.45) | 2.18 ms | 169 | 139,834 | 1440×900 | 1 | 1 | GTAO off / DOF off / bloom on |
| HIGH | yes | 23 | 35.2 / 35.26 / 30.06 | 31.7 ms (median 31.16) | 3.33 ms | 473 | 419,271 | 1008×630 | 0.7 | 0.7–0.9 | GTAO on / DOF on / bloom on |

**Interpretation:** STANDARD sustains ~59.99 fps with GPU frame time ~12.49 ms on the Intel UHD 770. HIGH measures ~35.2 fps (GPU ~31.7 ms) with GTAO + DOF enabled — below 60 fps on this integrated adapter. These are measurements on this machine, not a universal 60 fps claim.

The adaptive controller reduced HIGH to 1008×630 (render scale 0.7) during the window; FPS therefore reflects a lower internal resolution, not a full-resolution high-profile claim.

## Rendered-pixel verification

Every `final-*` desktop/mobile/tablet capture is checked twice: the PNG file size/headers and the live WebGL framebuffer read back through `PISTOL_LAB.capture()`, decoded in-page and analysed for luminance mean/std-dev, non-dark pixel ratio and populated luminance buckets. A capture passes only when the framebuffer has real spatial variation (not a flat/blank frame). Evidence captures were taken with adaptive resolution disabled so the internal canvas equals the CSS viewport exactly.

| Screenshot | Viewport | Internal canvas | Profile | File size | Mean luma | Std luma | Non-dark |
| --- | --- | --- | --- | --- | --- | --- | --- |
| final-desktop-hero.png | 1440×900 | 1440×900 | standard | 706 kB | 7.22 | 19.94 | 0.1295 |
| final-desktop-inspection.png | 1440×900 | 1440×900 | standard | 588 kB | 5.04 | 16.33 | 0.0844 |
| final-desktop-section.png | 1440×900 | 1440×900 | standard | 671 kB | 7.6 | 26.63 | 0.0793 |
| final-desktop-xray.png | 1440×900 | 1440×900 | standard | 636 kB | 4.78 | 16.75 | 0.0586 |
| final-desktop-wireframe.png | 1440×900 | 1440×900 | standard | 717 kB | 5.23 | 18.99 | 0.0631 |
| final-desktop-help.png | 1440×900 | 1440×900 | standard | 159 kB | 7.22 | 19.94 | 0.1295 |
| final-desktop-exploded.png | 1440×900 | 1440×900 | high | 574 kB | 5.08 | 18.98 | 0.0741 |
| final-mobile-hero.png | 390×844 | 390×844 | standard | 204 kB | 6.53 | 18.92 | 0.1146 |
| final-mobile-panel.png | 390×844 | 390×844 | standard | 77 kB | 6.62 | 19.13 | 0.1157 |
| final-tablet-hero.png | 1024×768 | 1024×768 | standard | 500 kB | 8.53 | 21.52 | 0.1555 |

## Screenshot gallery

### Desktop hero — 1440×900, STANDARD, full interface

![Desktop hero — 1440×900, STANDARD, full interface](screens/final-desktop-hero.png)

[Open final-desktop-hero.png](screens/final-desktop-hero.png) — PL-01 Meridian hero view at 1440×900, default STANDARD profile with the full inspection interface visible. _(standard profile, 1440×900, 706 kB)_

### Desktop exploded — HIGH, callouts and guide paths

![Desktop exploded — HIGH, callouts and guide paths](screens/final-desktop-exploded.png)

[Open final-desktop-exploded.png](screens/final-desktop-exploded.png) — Full explosion (progress 1.0) at HIGH profile, with projected callouts and explosion guide paths visible. _(high profile, 1440×900, 574 kB)_

### Desktop inspection — Slide Shell dossier and focus

![Desktop inspection — Slide Shell dossier and focus](screens/final-desktop-inspection.png)

[Open final-desktop-inspection.png](screens/final-desktop-inspection.png) — Slide Shell selected and focused in inspection view; the Component Dossier is populated and the part is outlined. _(standard profile, 1440×900, 588 kB)_

### Desktop section cut

![Desktop section cut](screens/final-desktop-section.png)

[Open final-desktop-section.png](screens/final-desktop-section.png) — Section cut enabled on the assembled object — a real clipping plane slices the display shells. _(standard profile, 1440×900, 671 kB)_

### Desktop x-ray shell

![Desktop x-ray shell](screens/final-desktop-xray.png)

[Open final-desktop-xray.png](screens/final-desktop-xray.png) — X-ray shell enabled: external shells turn translucent so the internal display modules read through them. _(standard profile, 1440×900, 636 kB)_

### Desktop wireframe debug

![Desktop wireframe debug](screens/final-desktop-wireframe.png)

[Open final-desktop-wireframe.png](screens/final-desktop-wireframe.png) — Wireframe debug view: the procedural triangulation on every display component. _(standard profile, 1440×900, 717 kB)_

### Desktop help and shortcuts dialog

![Desktop help and shortcuts dialog](screens/final-desktop-help.png)

[Open final-desktop-help.png](screens/final-desktop-help.png) — Operator manual: help and keyboard shortcut dialog at 1440×900. _(standard profile, 1440×900, 159 kB)_

### Mobile hero — 390×844, panels closed

![Mobile hero — 390×844, panels closed](screens/final-mobile-hero.png)

[Open final-mobile-hero.png](screens/final-mobile-hero.png) — Mobile hero at 390×844: both rails closed by default, 3D object owns the viewport, compact transport dock. _(standard profile, 390×844, 204 kB)_

### Mobile assembly drawer open

![Mobile assembly drawer open](screens/final-mobile-panel.png)

[Open final-mobile-panel.png](screens/final-mobile-panel.png) — Mobile assembly drawer open at 390×844: the component tree slides over the viewport without horizontal overflow. _(standard profile, 390×844, 77 kB)_

### Tablet hero — 1024×768

![Tablet hero — 1024×768](screens/final-tablet-hero.png)

[Open final-tablet-hero.png](screens/final-tablet-hero.png) — Tablet hero at 1024×768: responsive rails collapse off-canvas so the 3D object keeps the viewport. _(standard profile, 1024×768, 500 kB)_

## Responsive layout audit

| Viewport | Horizontal overflow | Major issues | Contrast samples (approx, opaque backgrounds) |
| --- | --- | --- | --- |
| 1440x900 | no | none | .tree-item__meta 4.64:1; .status-foot span 4.88:1; .disclaimer 4.88:1 |
| 390x844 | no | none | .timeline__head span 6.29:1; .timeline__labels span 6.29:1; .transport .text-toggle 11.59:1 |
| 1024x768 | no | none | .status-foot span 4.88:1; .disclaimer 4.88:1; .timeline__head span 6.29:1 |

Advisory findings: 1440x900: small-controls; 390x844: small-controls; 1024x768: small-controls. These are reported for review rather than treated as blocking (semi-transparent panel backgrounds make CSS-only contrast approximate).

Measured smallest chrome controls (pointer targets): 1440x900 .transport select 42×8.5px; 390x844 .transport select 38×9px; 1024x768 .transport select 42×8.5px. The SPEED control's native `<select>` is 42×8.5 CSS px inside a 26px-tall bordered control, and the mobile drawer handles are 28px wide — this is the only layout advisory and is not a clipping or overflow defect.

Micro-typography check: 1440x900 .tree-item__meta 7px @ 4.64:1; 1440x900 .status-foot span 7px @ 4.88:1; 1440x900 .disclaimer 6.5px @ 4.88:1; 1440x900 .timeline__head span 7.5px @ 6.29:1; 1440x900 .timeline__labels span 7px @ 6.29:1; 1440x900 .status-grid span 7px @ 6.62:1. All measured contrast ratios remain at or above the 4.5:1 small-text threshold; these are deliberate micro-labels, not unreadable text.

## Context loss

- **Explicit overlay:** shown correctly — "AWAITING CONTEXT RESTORE"
- **REAL webglcontextrestored after restoreContext():** did not fire (headless limitation)
- **Synthetic handler probe:** dispatched and explicitly labelled synthetic; the UI overlay hid via the UI recovery handler, while gl.isContextLost() remained true; browser errors: 1.
- **RELOAD SCENE recovery:** fully recovered to a ready, rendered app

**Limitation:** Headless Chrome did not dispatch a real webglcontextrestored event after WEBGL_lose_context.restoreContext() (observed here and in a minimal WebGL probe). The explicit lost overlay and the in-app RELOAD SCENE recovery path were verified against the running app. A synthetic webglcontextrestored dispatch is labelled synthetic, exercises the UI recovery handler only, and is not treated as a real restore.

## Persistence

Fresh browser context wrote settings under `pistol-lab:settings:v1` and restored quality, finish, environment, explosion spread, loop sequence and panel state across a reload (verified in a fresh context so no other test polluted storage).

## Known limitations

### Non-functional display model

PL-01 Meridian is a non-functional display object. The UI and dossier copy state this explicitly; QA verifies presentation, geometry, interaction and telemetry only. No firing mechanism, dimensional specification or assembly procedure exists to test.

### Headless Chrome context restoration

In headless Chrome, WEBGL_lose_context.loseContext() produces the explicit lost overlay, but restoreContext() does not dispatch a real webglcontextrestored event (observed here and in a minimal probe). The in-app RELOAD SCENE recovery path was verified to recover a fully working app; the synthetic webglcontextrestored probe is labelled synthetic and produced 1 browser error(s) (Three.js internal restore handler), so it is not used as recovery evidence.

### High profile on integrated graphics

Measured HIGH: mean 35.2 fps / GPU frame 31.7 ms at 1008×630 (renderScale 0.7). STANDARD measured 59.99 fps under the same conditions. The HIGH profile (MSAA 4, GTAO, DOF) therefore does not hold 60 fps on this integrated adapter.

### GPU timer precision

GPU frame time comes from EXT_disjoint_timer_query_webgl2 and is subject to driver query granularity; it is reported as measured, not as a synthetic benchmark.

### Adaptive resolution

The app adapts render scale under load by design, including after boot-time shader compilation spikes. Performance tables include the render resolution, renderScale and DPR observed during each measurement window so FPS is interpreted with its actual internal resolution.

### Evidence capture resolution

Evidence screenshots were captured with adaptive resolution disabled so the live WebGL framebuffer matches the CSS viewport exactly (1440×900, 1024×768, 390×844). This is stated in docs/QA.json for every screenshot; the in-page HUD in those captures shows the corresponding full render resolution.

### Headless compositor

Evidence screenshots are captured in headless Chrome with hardware acceleration enabled (ANGLE/D3D11). Each screenshot is a single composited frame with CSS animations disabled; no motion blur is applied.

## Defects

No blocking defects were found by this harness.

## Artifacts

- `docs/QA.json` — raw structured results, metrics, pixel analyses and screenshot metadata.
- `docs/screens/final-*.png` — final evidence screenshots listed above.
- Removed stale debug screenshots (16): capture-test.png, portfolio-check.png, portfolio-project.png, software-guard.png, v10-settings.png, v10-spread.png, v11-mobile-assembly.png, v11-mobile-inspector-selected.png, v11-mobile-inspector.png, v12-settings-modes.png, v7-dock-slide.png, v7-focus-slide.png, v8-cinema.png, v8-dock-bay.png, v9-hero-high.png, v9-hero-standard.png

---

_Generated by `tools/qa.mjs`. Values in this report are measurements from the run described above; no DOM-only claims are used for rendered output._
