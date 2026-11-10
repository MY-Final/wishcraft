/**
 * PISTOL LAB — PL-01 Meridian
 * Interactive 3D exploded view of a non-functional industrial display object.
 *
 * Boot order: hardware WebGL2 gate → procedural model → GPU studio/pipeline →
 * camera/timeline/interaction → interface → URL state → render loop.
 */

import * as THREE from 'three';
import { AppState, STORAGE_KEY, clearSettings } from './core/state.js';
import { createHardwareContext, WebGLSupportError } from './core/gpu.js';
import { RenderPipeline } from './core/pipeline.js';
import { Studio } from './core/studio.js';
import { PistolModel } from './model/model.js';
import { CameraDirector } from './camera.js';
import { TimelineController } from './timeline.js';
import { CinemaSequence } from './cinema.js';
import { InteractionSystem } from './interaction.js';
import { UIController } from './ui.js';
import { clamp, debounce, nextFrame, wait } from './core/utils.js';

const bootBar = document.getElementById('loading-bar');
const bootProgressText = document.getElementById('loading-progress');
const bootLabel = document.getElementById('loading-label');

function setBootProgress(value, label) {
  const pct = Math.round(clamp(value, 0, 1) * 100);
  if (bootBar) bootBar.style.width = `${pct}%`;
  if (bootProgressText) bootProgressText.textContent = `${String(pct).padStart(3, '0')}%`;
  if (bootLabel) bootLabel.textContent = label;
}

function showFatalFallback(error) {
  const loading = document.getElementById('loading');
  const fatal = document.getElementById('fatal');
  if (loading) loading.hidden = true;
  if (fatal) fatal.hidden = false;
  const message = document.getElementById('fatal-message');
  const gl = document.getElementById('fatal-gl');
  const renderer = document.getElementById('fatal-renderer');
  const reason = document.getElementById('fatal-reason');
  if (message) {
    message.textContent =
      error?.message ??
      'PISTOL LAB could not start. A hardware-accelerated WebGL2 context is required.';
  }
  if (gl) gl.textContent = error?.details?.version ?? '—';
  if (renderer) renderer.textContent = error?.details?.renderer ?? '—';
  if (reason) reason.textContent = error?.details?.reason ?? 'HARDWARE_CHECK_FAILED';
  document.documentElement.dataset.ready = 'false';
}

class PistolLabApp {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = new AppState();
    this.ready = false;
    this.disposed = false;
    this.cinemaPhase = '';
    this.pendingCinema = this.state.values.cinema;
    this.pendingPlayback = Boolean(this.state.values.playing);
    this.lastStatsUpdate = 0;
    this.lastCalloutUpdate = 0;
    this.clockTime = 0;
    this.raf = 0;
  }

  async boot() {
    setBootProgress(0.03, 'INITIALISING STUDIO');
    await nextFrame();
    setBootProgress(0.08, 'VERIFYING HARDWARE GPU');
    const { gl, info } = createHardwareContext(this.canvas);
    this.gl = gl;
    this.gpuInfo = info;
    // A fresh visit on an integrated GPU starts in the 60 fps profile. High and
    // Cinematic remain available from the quality menu and are remembered.
    let storedQuality = false;
    try {
      storedQuality = Boolean(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')?.quality);
    } catch {
      storedQuality = false;
    }
    const integrated = /Intel|Iris|UHD|Apple|Mali|Adreno|PowerVR|Radeon Graphics/i.test(info.renderer);
    if (!this.state.url.quality && !storedQuality && integrated) {
      this.state.set({ quality: 'standard' });
    }
    await nextFrame();

    setBootProgress(0.16, 'BUILDING PROCEDURAL GEOMETRY');
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      32,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      0.08,
      70,
    );
    this.camera.position.set(3.65, 2.22, 4.7);
    this.camera.lookAt(0.02, 0.08, 0);

    this.model = new PistolModel({
      scene: this.scene,
      state: this.state,
      finish: this.state.values.finish,
    });
    await nextFrame();

    setBootProgress(0.34, 'COMPILING GPU PIPELINE');
    this.pipeline = new RenderPipeline({
      canvas: this.canvas,
      gl,
      info,
      scene: this.scene,
      camera: this.camera,
      state: this.state,
      model: this.model,
      onContextEvent: (event, payload) => this._onContextEvent(event, payload),
    });
    await nextFrame();

    setBootProgress(0.52, 'BAKING STUDIO REFLECTIONS');
    this.studio = new Studio({
      scene: this.scene,
      renderer: this.pipeline.renderer,
      model: this.model,
      state: this.state,
    });
    this.pipeline.setExposure(this.studio.exposure ?? 1.0);
    this.pipeline.setGrain(this.state.values.grain);
    await nextFrame();

    setBootProgress(0.68, 'ALIGNING CAMERA DATUM');
    this.cameraDirector = new CameraDirector({
      camera: this.camera,
      renderer: this.pipeline.renderer,
      model: this.model,
      state: this.state,
    });
    this.cameraDirector.setAutoRotate(this.state.values.autoRotate);

    this.timeline = new TimelineController({
      state: this.state,
      model: this.model,
      onProgress: (progress) => {
        this.lastProgress = progress;
      },
    });

    this.cinema = new CinemaSequence({
      cameraDirector: this.cameraDirector,
      state: this.state,
      onExplosion: (value) => {
        this.timeline.setProgress(value, { source: 'cinema', pause: false });
      },
      onPhase: (phase) => {
        this.cinemaPhase = phase;
        this.ui?.syncStatus();
      },
      onStart: () => {
        this.cinemaPhase = 'CINEMA / ENGAGED';
        this.ui?.syncStatus();
      },
      onEnd: ({ ended }) => this._onCinemaEnd(ended),
    });

    this.interaction = new InteractionSystem({
      canvas: this.canvas,
      camera: this.camera,
      model: this.model,
      state: this.state,
      cameraDirector: this.cameraDirector,
      callbacks: {
        onSelect: (id, options) => this.selectPart(id, options),
        onClearSelection: (source) => this.clearSelection(source),
        onHover: (id) => this.setHovered(id),
        onInterruptCinema: () => this.stopCinema(),
        onDock: (id, worldTarget) => this._onDock(id, worldTarget),
        onDragEnd: () => this.ui?.syncDropZone(),
      },
    });

    setBootProgress(0.82, 'BINDING INSPECTION INTERFACE');
    this.ui = new UIController({
      app: this,
      state: this.state,
      model: this.model,
      timeline: this.timeline,
      cameraDirector: this.cameraDirector,
      pipeline: this.pipeline,
      cinema: this.cinema,
      gpuInfo: this.gpuInfo,
    });
    this.ui.setLoading(0.86, 'BINDING INSPECTION INTERFACE');
    await nextFrame();

    this._bindState();
    this._bindWindow();
    this._applyInitialModes();
    this._applyUrlState();
    await this._waitForFonts();

    setBootProgress(0.96, 'CALIBRATING EXPOSURE');
    this.ui.setLoading(0.96, 'CALIBRATING EXPOSURE');
    await nextFrame();
    setBootProgress(1, 'READY');
    this.ui.setLoading(1, 'READY');
    await nextFrame();

    this.ready = true;
    this.state.set({ ready: true });
    this.ui.finishLoading({ immediate: this.state.values.screenshotMode });
    document.documentElement.dataset.ready = 'true';
    this._startLoop();
    this._exposeApi();

    if (this.state.url.downloadOnCapture) {
      setTimeout(() => {
        this.capture({ download: true }).catch(() => {});
      }, 550);
    }
    if (this.pendingCinema) {
      this.pendingCinema = false;
      setTimeout(() => this.startCinema(), 420);
    } else if (this.pendingPlayback) {
      this.pendingPlayback = false;
      setTimeout(() => this.timeline.play(), 420);
    }
  }

  _waitForFonts() {
    return Promise.race([
      document.fonts?.ready ?? Promise.resolve(),
      wait(1800),
    ]);
  }

  _bindState() {
    this.unsubscribeState = this.state.subscribe((values, changed) => {
      if ('quality' in changed) {
        this.pipeline.applyQuality(values.quality);
        this.studio.setQuality(values.quality);
      }
      if ('finish' in changed) this.model.setFinish(values.finish);
      if ('environment' in changed) {
        const preset = this.studio.setEnvironment(values.environment);
        this.pipeline.setExposure(preset.exposure ?? 1);
      }
      if ('grain' in changed) this.pipeline.setGrain(values.grain);
      if ('spread' in changed) {
        this.model.setSpread(values.spread);
        this.studio.setGuideSpread(values.spread);
        this.model.setExplosion(values.explosion, { dt: 0 });
      }
      if ('autoRotate' in changed) this.cameraDirector.setAutoRotate(values.autoRotate);
      if ('section' in changed) {
        this.model.setSection(values.section);
        this.studio.setSection(values.section);
      }
      if ('wireframe' in changed) this.model.setWireframe(values.wireframe);
      if ('normals' in changed) this.model.setNormals(values.normals);
      if ('xray' in changed || 'isolated' in changed) {
        this.model.applyVisualState();
        this.refreshOutline();
      }
      if ('selectedId' in changed || 'hoveredId' in changed) {
        this.refreshOutline();
        this.studio.setSelectedGuide(values.selectedId ?? values.hoveredId);
      }
      if ('reducedMotion' in changed) {
        document.documentElement.dataset.reducedMotion = String(values.reducedMotion);
        this.cameraDirector.controls.enableDamping = !values.reducedMotion;
      }
      if ('quality' in changed) {
        this.ui?.syncQuality?.();
      }
    });
  }

  _bindWindow() {
    this._narrow = window.innerWidth <= 1180;
    this._onResize = debounce(() => {
      if (this.disposed) return;
      this.pipeline.resize(window.innerWidth, window.innerHeight);
      const narrow = window.innerWidth <= 1180;
      if (narrow !== this._narrow) {
        this._narrow = narrow;
        if (narrow) this.state.set({ panels: { left: false, right: false } });
        this.ui?.applyPanels();
        const selected = this.state.values.selectedId;
        if (selected) this.cameraDirector.focusPart(selected, { immediate: true });
        else this.cameraDirector.goToPreset(this.state.values.camera, { immediate: true });
      }
    }, 100);
    window.addEventListener('resize', this._onResize);
    this._onPageHide = () => this.dispose();
    window.addEventListener('pagehide', this._onPageHide, { once: true });
  }

  _applyInitialModes() {
    const values = this.state.values;
    if (values.xray) this.model.applyVisualState();
    if (values.section) {
      this.model.setSection(true);
      this.studio.setSection(true);
    }
    if (values.wireframe) this.model.setWireframe(true);
    if (values.normals) this.model.setNormals(true);
    if (values.autoRotate) this.cameraDirector.setAutoRotate(true);
    this.model.setSpread(values.spread);
    this.model.setExplosion(values.explosion, { dt: 0 });
    this.studio.setGuideSpread(values.spread);
    this.pipeline.setGrain(values.grain);
    this.pipeline.setExposure(this.studio.exposure ?? 1);
    if (values.reducedMotion) {
      document.documentElement.dataset.reducedMotion = 'true';
      this.cameraDirector.controls.enableDamping = false;
    }
    this.ui?.syncSettings();
    this.ui?.syncToolStates();
  }

  _applyUrlState() {
    const url = this.state.url;
    const values = this.state.values;
    const cameraName = url.camera ?? values.camera ?? 'hero';

    if (url.camera) {
      this.cameraDirector.goToPreset(cameraName, { immediate: true });
    }
    if (url.explosion !== undefined) {
      this.timeline.setProgress(values.explosion, { source: 'url', pause: false });
    } else if (url.camera === 'exploded') {
      this.timeline.setProgress(1, { source: 'url', pause: false });
    }
    if (url.camera === 'inspection' && url.part) {
      const part = this.model.getPart(url.part);
      if (part) {
        this.state.set({ selectedId: part.id });
        this.cameraDirector.focusPart(part.id, { immediate: true });
        this.studio.setSelectedGuide(part.id);
        this.refreshOutline();
        this.ui?.updateInspector();
      }
    } else if (url.part) {
      const part = this.model.getPart(url.part);
      if (part) {
        this.state.set({ selectedId: part.id });
        this.studio.setSelectedGuide(part.id);
        this.refreshOutline();
        this.ui?.updateInspector();
      } else {
        this.ui?.toast(`Component "${url.part}" was not found in PL-01.`, 'warn');
      }
    }
    this.state.set({ camera: cameraName });
    this.ui?.syncViewLabel();
    if (values.hudHidden) this.ui?.applyHud();
    this.ui?.syncSettings();
  }

  _startLoop() {
    this.lastFrameTime = performance.now();
    const frame = (now) => {
      if (this.disposed) return;
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = clamp(rawDt, 0.001, 0.05);
      this.clockTime += dt;

      if (!this.state.values.cinema) this.timeline.update(dt);
      this.cinema.update(dt);
      this.interaction.update(dt);
      this.cameraDirector.update(dt);

      const values = this.state.values;
      this.model.setExplosion(values.explosion, {
        time: this.clockTime,
        cinema: values.cinema,
        dt,
      });
      this.studio.update(dt, this.clockTime, values.explosion, values.selectedId, this.camera);
      this.pipeline.setFocusDistance(this.cameraDirector.getFocusDistance());
      this.pipeline.render(dt);

      if (this.ui) {
        if (this.clockTime - this.lastCalloutUpdate > 0.034) {
          this.lastCalloutUpdate = this.clockTime;
          this.ui.updateCallouts(values.explosion, values.selectedId);
        }
        if (this.clockTime - this.lastStatsUpdate > 0.26) {
          this.lastStatsUpdate = this.clockTime;
          this.ui.updateStats(this.pipeline.getMetrics());
        }
      }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  _onContextEvent(event, payload) {
    if (event === 'lost') {
      this.ui?.showContextLost();
      return;
    }
    if (event === 'restored') {
      try {
        this.studio.rebuildEnvironment();
        this.pipeline.setExposure(this.studio.exposure ?? 1);
        this.pipeline.setOutline(this._outlineIds ?? []);
      } catch {
        this.ui?.toast('The GPU context returned, but the studio could not be rebuilt. Reload to continue.', 'warn');
      } finally {
        this.ui?.restoreContext();
      }
      return;
    }
    if (event === 'error') {
      this.ui?.toast('WebGL context restoration failed. Reload to continue.', 'warn');
    }
  }

  _onCinemaEnd(ended) {
    this.cinemaPhase = '';
    this.state.set({
      cinema: false,
      cinemaPlaying: false,
      mode: 'interactive',
      playing: false,
    });
    this.cameraDirector.setCinemaActive(false);
    this.cameraDirector.goToPreset('hero', { duration: 1.2 });
    this.state.set({ camera: 'hero' });
    this.ui?.syncMode();
    this.ui?.syncTransport();
    if (ended) this.ui?.toast('Cinematic sequence complete.');
  }

  _onDock(id, worldTarget) {
    const part = this.model.getPart(id);
    if (!part) return;
    const direction = this.camera.position.clone().sub(worldTarget);
    if (direction.lengthSq() < 0.001) direction.set(1, 0.4, 1);
    direction.normalize();
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const fov = aspect < 0.8 ? 33 : 27;
    const distance = this.cameraDirector.fitPartDistance(id, {
      safeX: aspect < 0.8 ? 0.86 : 0.58,
      safeY: aspect < 0.8 ? 0.7 : 0.68,
      fov,
      padding: 1.08,
    });
    this.cameraDirector.startTween(
      worldTarget.clone().addScaledVector(direction, distance),
      worldTarget,
      fov,
      1.05,
    );
    this.state.set({ camera: 'inspection' });
    this.studio.setSelectedGuide(id);
    this.studio.showInspectionBay(part, worldTarget);
    this.refreshOutline();
    this.ui?.updateInspector();
    this.ui?.toast('Component docked in the inspection bay.');
  }

  /* ── public API used by the interface ─────────────────────────────── */

  selectPart(id, { focus = true, source = 'ui', immediate = false } = {}) {
    if (!this.ready && source !== 'url') return;
    const part = this.model.getPart(id);
    if (!part) return;
    if (this.state.values.cinema) this.stopCinema();
    if (this.state.values.selectedId && this.state.values.selectedId !== id) {
      this.studio.hideInspectionBay();
    }
    if (part.hidden) this.model.setPartVisible(id, true);
    this.state.set({ selectedId: id });
    this.studio.setSelectedGuide(id);
    this.refreshOutline();
    if (focus && source !== 'dock') {
      this.state.set({ camera: 'inspection' });
      if (immediate) this.cameraDirector.focusPart(id, { immediate: true });
      else this.cameraDirector.focusPart(id);
    }
    this.ui?.updateInspector();
    this.ui?.tree.updateVisibility(this.model);
  }

  clearSelection(source = 'ui') {
    const selected = this.state.values.selectedId;
    if (selected) {
      const part = this.model.getPart(selected);
      if (part?.docked) this.model.clearDock(selected);
    }
    if (this.state.values.cinema) this.stopCinema();
    this.state.set({ selectedId: null, isolated: false, hoveredId: null });
    this.studio.setSelectedGuide(null);
    this.studio.hideInspectionBay();
    this.refreshOutline();
    this.ui?.updateInspector();
    if (source === 'escape') this.ui?.toast('Selection cleared.');
  }

  setHovered(id) {
    if (this.state.values.hoveredId === id) return;
    this.state.set({ hoveredId: id });
    this.refreshOutline();
    this.studio.setSelectedGuide(this.state.values.selectedId ?? id);
  }

  refreshOutline() {
    if (!this.pipeline) return;
    const values = this.state.values;
    const ids = [];
    if (values.selectedId) ids.push(values.selectedId);
    if (values.hoveredId && values.hoveredId !== values.selectedId) ids.push(values.hoveredId);
    this._outlineIds = ids;
    this.pipeline.setOutline(ids);
  }

  setCamera(name, { immediate = false } = {}) {
    if (!this.cameraDirector) return;
    if (this.state.values.cinema) this.stopCinema();
    if (name === 'inspection' && this.state.values.selectedId) {
      this.cameraDirector.focusPart(this.state.values.selectedId, { immediate });
    } else {
      this.cameraDirector.goToPreset(name, { immediate });
    }
    this.state.set({ camera: name });
    if (name === 'exploded') {
      if (immediate) this.timeline.setProgress(1, { source: 'preset', pause: false });
      else this.timeline.animateTo(1, { duration: 1.7, source: 'preset' });
    }
    this.ui?.syncViewLabel();
  }

  setQuality(quality) {
    this.state.set({ quality });
    this.ui?.syncQuality();
  }

  setFinish(finish) {
    this.state.set({ finish });
    this.ui?.syncFinish();
  }

  setEnvironment(environment) {
    this.state.set({ environment });
    this.ui?.syncEnvironment();
    this.ui?.toast(`Studio light: ${environment.toUpperCase()}.`);
  }

  toggleVisibility(id) {
    this.model.togglePartVisible(id);
    this.ui?.tree.updateVisibility(this.model);
    this.ui?.updateInspector();
    this.refreshOutline();
  }

  toggleGroupVisibility(groupId) {
    const state = this.model.getGroupVisibility(groupId);
    this.model.setGroupVisible(groupId, state.visible === 0);
    this.ui?.tree.updateVisibility(this.model);
    this.ui?.updateInspector();
    this.refreshOutline();
  }

  showAll() {
    this.model.setAllVisible(true);
    this.ui?.tree.updateVisibility(this.model);
    this.ui?.updateInspector();
    this.refreshOutline();
    this.ui?.toast('All components visible.');
  }

  resetAll() {
    this.timeline.setProgress(0, { source: 'reset' });
    this.model.resetAllTransforms();
    this.model.setAllVisible(true);
    this.state.set({ selectedId: null, isolated: false });
    this.studio.setSelectedGuide(null);
    this.studio.hideInspectionBay();
    this.refreshOutline();
    this.ui?.tree.updateVisibility(this.model);
    this.ui?.updateInspector();
    this.ui?.toast('Assembly reset to full state.');
  }

  resetPart(id) {
    const part = this.model.getPart(id);
    if (!part) return;
    this.model.clearDock(id);
    this.model.resetPart(id);
    this.studio.hideInspectionBay();
    this.ui?.updateInspector();
    this.ui?.toast(`${part.spec.name} restored.`);
  }

  rotatePart(axis, angle) {
    const id = this.state.values.selectedId;
    if (!id) return;
    this.model.rotatePart(id, axis, angle);
  }

  setPartOpacity(factor) {
    const id = this.state.values.selectedId;
    if (!id) return;
    this.model.setPartOpacity(id, factor);
    this.ui?.updateInspector();
  }

  setPartScale(factor) {
    const id = this.state.values.selectedId;
    if (!id) return;
    this.model.setPartScale(id, factor);
  }

  toggleGhost() {
    const id = this.state.values.selectedId;
    if (!id) return;
    const part = this.model.getPart(id);
    if (!part) return;
    this.model.setPartGhost(id, !part.ghosted);
    this.ui?.updateInspector();
  }

  isolateSelected() {
    if (!this.state.values.selectedId) {
      this.ui?.toast('Select a component to isolate it.', 'warn');
      return;
    }
    this.state.set({ isolated: !this.state.values.isolated });
    this.model.applyVisualState();
    this.refreshOutline();
    this.ui?.syncInspectorFlags();
  }

  focusSelected() {
    const id = this.state.values.selectedId;
    if (id) {
      this.state.set({ camera: 'inspection' });
      this.cameraDirector.focusPart(id);
    } else {
      this.state.set({ camera: 'hero' });
      this.cameraDirector.frameModel();
    }
    this.ui?.syncViewLabel();
  }

  dockSelected() {
    const id = this.state.values.selectedId;
    const part = id ? this.model.getPart(id) : null;
    if (!part) {
      this.ui?.toast('Select a component to dock it.', 'warn');
      return;
    }
    if (part.hidden) this.model.setPartVisible(id, true);
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const worldTarget = this.camera.position
      .clone()
      .addScaledVector(forward, 3.15)
      .addScaledVector(right, 0.12)
      .addScaledVector(up, 0.05);
    const localTarget = this.model.root.worldToLocal(worldTarget.clone());
    this.model.setDock(id, localTarget);
    this.state.set({ selectedId: id, isolated: true, camera: 'inspection' });
    this._onDock(id, worldTarget);
    this.ui?.tree.updateVisibility(this.model);
  }

  toggleXray() {
    const next = !this.state.values.xray;
    this.state.set({ xray: next });
    this.model.applyVisualState();
    this.refreshOutline();
    this.ui?.syncToolStates();
    this.ui?.toast(next ? 'X-ray shell enabled.' : 'X-ray shell disabled.');
  }

  toggleSection() {
    const next = !this.state.values.section;
    this.state.set({ section: next });
    this.model.setSection(next);
    this.studio.setSection(next);
    this.ui?.syncToolStates();
    this.ui?.toast(next ? 'Section cut enabled.' : 'Section cut disabled.');
  }

  toggleWireframe() {
    const next = !this.state.values.wireframe;
    this.state.set({ wireframe: next });
    this.model.setWireframe(next);
    this.ui?.syncToolStates();
  }

  toggleNormals() {
    const next = !this.state.values.normals;
    this.state.set({ normals: next });
    this.model.setNormals(next);
    this.ui?.syncToolStates();
  }

  toggleIds() {
    const next = !this.state.values.ids;
    this.state.set({ ids: next });
    this.ui?.syncToolStates();
    this.ui?.toast(next ? 'Component ID overlay enabled.' : 'Component ID overlay disabled.');
  }

  toggleAutoRotate() {
    if (this.state.values.cinema) this.stopCinema();
    const next = !this.state.values.autoRotate;
    this.state.set({ autoRotate: next });
    this.cameraDirector.setAutoRotate(next);
    this.ui?.syncToolStates();
    this.ui?.toast(next ? 'Slow orbit enabled.' : 'Slow orbit disabled.');
  }

  toggleCinema() {
    if (this.state.values.cinema) this.stopCinema();
    else this.startCinema();
  }

  startCinema() {
    if (!this.ready || this.state.values.cinema) return;
    this.timeline.pause();
    this.cameraDirector.cancelTween();
    this.state.set({
      cinema: true,
      cinemaPlaying: true,
      mode: 'cinema',
      playing: false,
      selectedId: null,
      isolated: false,
      autoRotate: false,
    });
    this.studio.setSelectedGuide(null);
    this.refreshOutline();
    this.cinema.start();
    this.ui?.syncMode();
    this.ui?.syncTransport();
    this.ui?.toast('Cinematic sequence engaged.');
  }

  stopCinema() {
    if (!this.state.values.cinema) return;
    this.cinema.stop({ ended: false });
  }

  togglePlay() {
    if (this.state.values.cinema) {
      if (this.cinema.playing) {
        this.cinema.pause();
        this.state.set({ cinemaPlaying: false });
      } else {
        this.cinema.resume();
        this.state.set({ cinemaPlaying: true });
      }
      this.ui?.syncTransport();
      return;
    }
    this.timeline.togglePlay();
    this.ui?.syncTransport();
  }

  pauseForScrub() {
    if (this.state.values.cinema) this.stopCinema();
    this.timeline.pause();
  }

  reverse() {
    if (this.state.values.cinema) this.stopCinema();
    this.timeline.reverse();
    this.ui?.syncTransport();
  }

  setSpeed(speed) {
    this.timeline.setSpeed(speed);
    this.ui?.syncTransport();
  }

  toggleLoop() {
    this.timeline.setLoop(!this.state.values.loop);
    this.ui?.syncTransport();
  }

  explode() {
    if (this.state.values.cinema) this.stopCinema();
    this.timeline.explode();
    this.ui?.syncTransport();
  }

  assemble() {
    if (this.state.values.cinema) this.stopCinema();
    this.timeline.assemble();
    this.ui?.syncTransport();
  }

  setLayerMode(mode) {
    if (this.state.values.cinema) this.stopCinema();
    this.timeline.setLayerMode(mode);
    this.ui?.syncTransport();
  }

  setMode(mode) {
    if (mode === 'cinema') this.startCinema();
    else this.stopCinema();
    this.state.set({ mode });
  }

  setSpread(spread) {
    this.state.set({ spread: clamp(Number(spread) || 1, 0.6, 1.6) });
  }

  setAdaptive(enabled) {
    this.state.set({ adaptive: Boolean(enabled) });
  }

  setGrain(enabled) {
    this.state.set({ grain: Boolean(enabled) });
    this.pipeline?.setGrain(Boolean(enabled));
  }

  setCallouts(enabled) {
    this.state.set({ callouts: Boolean(enabled) });
    this.ui?.callouts.setEnabled(Boolean(enabled));
  }

  setReducedMotion(enabled) {
    this.state.set({ reducedMotion: Boolean(enabled) });
    document.documentElement.dataset.reducedMotion = String(Boolean(enabled));
    this.cameraDirector.controls.enableDamping = !enabled;
  }

  setAutoRotate(enabled) {
    this.state.set({ autoRotate: Boolean(enabled) });
    this.cameraDirector.setAutoRotate(Boolean(enabled));
    this.ui?.syncToolStates();
  }

  setLoop(enabled) {
    this.timeline.setLoop(Boolean(enabled));
    this.ui?.syncTransport();
  }

  resetSettings() {
    this.state.resetSettings();
    this._applyInitialModes();
    this.ui?.syncSettings();
  }

  clearLocal() {
    clearSettings();
    this.state.resetSettings();
    this._applyInitialModes();
    this.ui?.syncSettings();
  }

  togglePanel(side) {
    if (side !== 'left' && side !== 'right') return;
    const panels = { ...this.state.values.panels };
    const opening = !panels[side];
    panels[side] = opening;
    if (opening && window.innerWidth <= 1180) {
      panels[side === 'left' ? 'right' : 'left'] = false;
    }
    this.state.set({ panels });
    this.ui?.applyPanels();
  }

  toggleHud() {
    this.state.set({ hudHidden: !this.state.values.hudHidden });
    this.ui?.applyHud();
  }

  async capture({ download = true, filename } = {}) {
    const finalName = filename ?? `pistol-lab-pl01-${new Date().toISOString().replaceAll(':', '-').slice(0, 19)}.png`;
    return this.pipeline.capture({ filename: finalName, download });
  }

  getMetrics() {
    return this.pipeline.getMetrics();
  }

  _exposeApi() {
    const app = this;
    window.__PISTOL_LAB__ = {
      ready: true,
      version: '1.0.0',
      app,
      state: this.state,
      model: this.model,
      timeline: this.timeline,
      listParts: () => [...this.model.parts.keys()],
      getGPUInfo: () => ({ ...this.gpuInfo }),
      getMetrics: () => this.pipeline.getMetrics(),
      selectPart: (id) => app.selectPart(id, { focus: true, source: 'api' }),
      clearSelection: () => app.clearSelection('api'),
      setCamera: (name) => app.setCamera(name),
      setExplosion: (value) => app.timeline.setProgress(value, { source: 'api' }),
      setQuality: (quality) => app.setQuality(quality),
      setXray: (enabled) => {
        if (Boolean(enabled) !== app.state.values.xray) app.toggleXray();
      },
      capture: (options = {}) => app.capture({ download: options.download ?? false, filename: options.filename }),
      loseContext: () => app.gl.getExtension('WEBGL_lose_context')?.loseContext(),
      restoreContext: () => app.gl.getExtension('WEBGL_lose_context')?.restoreContext(),
    };
    document.documentElement.dataset.api = 'ready';
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.unsubscribeState?.();
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('pagehide', this._onPageHide);
    this.interaction?.dispose();
    this.ui?.dispose();
    this.cameraDirector?.dispose();
    this.model?.dispose();
    this.studio?.dispose();
    this.pipeline?.dispose();
    this.state.dispose();
    delete window.__PISTOL_LAB__;
  }
}

async function main() {
  const canvas = document.getElementById('gl');
  if (!canvas) throw new Error('The WebGL canvas was not found.');
  const app = new PistolLabApp(canvas);
  try {
    await app.boot();
  } catch (error) {
    if (error instanceof WebGLSupportError) {
      showFatalFallback(error);
      return;
    }
    console.error('[PISTOL LAB] boot failed', error);
    showFatalFallback(error);
  }
}

main();
