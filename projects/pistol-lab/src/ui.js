/** Interface controller: panels, tree, inspector, transport, callouts and dialogs. */

import { GROUPS, LAYERS } from './model/part-specs.js';
import { PRESETS } from './camera.js';
import {
  clamp,
  debounce,
  formatCompact,
  formatBytes,
  formatNumber,
} from './core/utils.js';
import { TreeView } from './ui/tree.js';
import { CalloutLayer } from './ui/callouts.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const pad3 = (value) => String(Math.round(value * 100)).padStart(3, '0');

const formatGpuShort = (renderer) => {
  if (!renderer) return '—';
  return renderer.replace(/^ANGLE \(/, '').replace(/\)$/, '').split(',')[0].trim();
};

export class UIController {
  constructor({ app, state, model, timeline, cameraDirector, pipeline, cinema, gpuInfo }) {
    this.app = app;
    this.state = state;
    this.model = model;
    this.timeline = timeline;
    this.cameraDirector = cameraDirector;
    this.pipeline = pipeline;
    this.cinema = cinema;
    this.gpuInfo = gpuInfo;
    this.toastTimer = 0;
    this.timelineDragging = false;
    this.activeMenu = null;
    this.ready = false;
    this.dom = {
      html: document.documentElement,
      loading: $('#loading'),
      loadingBar: $('#loading-bar'),
      loadingLabel: $('#loading-label'),
      loadingProgress: $('#loading-progress'),
      fatal: $('#fatal'),
      fatalMessage: $('#fatal-message'),
      fatalGl: $('#fatal-gl'),
      fatalRenderer: $('#fatal-renderer'),
      fatalReason: $('#fatal-reason'),
      fatalRetry: $('#fatal-retry'),
      contextLost: $('#context-lost'),
      contextState: $('#context-restore-state'),
      contextReload: $('#context-reload'),
      toast: $('#toast'),
      panelLeft: $('#panel-left'),
      panelRight: $('#panel-right'),
      tabLeft: $('.panel-tab--left'),
      tabRight: $('.panel-tab--right'),
      uiRestore: $('.ui-restore'),
      tree: $('#tree'),
      search: $('#part-search'),
      searchStatus: $('#search-status'),
      assemblyCount: $('#assembly-count'),
      empty: $('#inspector-empty'),
      detail: $('#inspector-detail'),
      dossierTris: $('#dossier-tris'),
      partIndex: $('#part-index'),
      partGroup: $('#part-group'),
      partName: $('#part-name'),
      partSub: $('#part-sub'),
      partVisibility: $('#part-visibility'),
      partMaterial: $('#part-material'),
      partLayer: $('#part-layer'),
      partId: $('#part-id'),
      partFinish: $('#part-finish'),
      partMass: $('#part-mass'),
      partTris: $('#part-tris'),
      partDesc: $('#part-desc'),
      partDescZh: $('#part-desc-zh'),
      partOpacity: $('#part-opacity'),
      opacityValue: $('#opacity-value'),
      partScale: $('#part-scale'),
      scaleValue: $('#scale-value'),
      readoutMetal: $('#readout-metal'),
      readoutRough: $('#readout-rough'),
      readoutVerts: $('#readout-verts'),
      readoutBounds: $('#readout-bounds'),
      metalBar: $('#metal-bar'),
      roughBar: $('#rough-bar'),
      selectionHud: $('#selection-hud'),
      selectionName: $('#selection-name'),
      selectionId: $('#selection-id'),
      dropZone: $('#drop-zone'),
      viewLabel: $('#view-label'),
      qualityLabel: $('#quality-label'),
      qualityResolution: $('#quality-resolution'),
      qualityAdaptive: $('#quality-adaptive-state'),
      modelStatus: $('#model-status'),
      modelProgress: $('#model-progress'),
      statusLed: $('#status-led'),
      playButton: $('#play-button'),
      playIcon: $('#play-icon'),
      playState: $('#play-state'),
      loopButton: $('#loop-button'),
      speed: $('#speed-select'),
      timelineTrack: $('#timeline-track'),
      timelineFill: $('#timeline-fill'),
      timelineHead: $('#timeline-head'),
      timelineReadout: $('#timeline-readout'),
      gpuRenderer: $('#gpu-renderer'),
      gpuVendor: $('#gpu-vendor'),
      glVersion: $('#gl-version'),
      gpuTimerState: $('#gpu-timer-state'),
      statFps: $('#stat-fps'),
      statCpu: $('#stat-cpu'),
      statGpu: $('#stat-gpu'),
      statDraw: $('#stat-draw'),
      statTris: $('#stat-tris'),
      statVram: $('#stat-vram'),
      statRes: $('#stat-res'),
      statDpr: $('#stat-dpr'),
      settingsGpu: $('#settings-gpu'),
      settingsVendor: $('#settings-vendor'),
      settingsWebgl: $('#settings-webgl'),
      settingsGpuTimer: $('#settings-gpu-timer'),
      settingsExtensions: $('#settings-extensions'),
      settingAdaptive: $('#setting-adaptive'),
      settingGrain: $('#setting-grain'),
      settingCallouts: $('#setting-callouts'),
      settingMotion: $('#setting-motion'),
      settingOrbit: $('#setting-orbit'),
      settingLoop: $('#setting-loop'),
      settingSpread: $('#setting-spread'),
      spreadValue: $('#spread-value'),
      helpDialog: $('#help-dialog'),
      settingsDialog: $('#settings-dialog'),
    };

    this.tree = new TreeView({
      container: this.dom.tree,
      statusEl: this.dom.searchStatus,
      callbacks: {
        onSelect: (id, source) => this.app.selectPart(id, { focus: true, source }),
        onHover: (id) => this.app.setHovered(id),
        onToggleVisibility: (id) => {
          this.app.toggleVisibility(id);
          this.tree.updateVisibility(this.model);
          this.updateInspector();
        },
        onToggleGroupVisibility: (groupId) => {
          this.app.toggleGroupVisibility(groupId);
          this.tree.updateVisibility(this.model);
          this.updateInspector();
        },
      },
    });

    this.callouts = new CalloutLayer({
      svg: $('#leader-svg'),
      container: $('#callouts'),
      camera: this.app.camera,
      model,
      state,
    });

    this._setGpuInfo(gpuInfo);
    this._bind();
    this._syncAll();
    this._subscribe();
    this.updateInspector();
    this.updateTimeline(this.state.values.explosion);
    this.tree.updateVisibility(this.model);
    this.callouts.setEnabled(this.state.values.callouts);
  }

  _subscribe() {
    this.unsubscribe = this.state.subscribe((values, changed) => this._onState(values, changed));
  }

  _onState(values, changed) {
    if (!changed) return;
    if ('selectedId' in changed) {
      this.tree.setSelected(values.selectedId);
      this.updateInspector();
      this.syncSelectionHud();
    }
    if ('hoveredId' in changed) this.tree.setHovered(values.hoveredId);
    if ('explosion' in changed) {
      this.updateTimeline(values.explosion);
      this.syncStatus();
    }
    if ('playing' in changed || 'direction' in changed || 'cinema' in changed || 'cinemaPlaying' in changed) {
      this.syncTransport();
      this.syncStatus();
    }
    if ('loop' in changed) this.syncTransport();
    if ('speed' in changed) {
      if (this.dom.speed) this.dom.speed.value = String(values.speed);
    }
    if ('quality' in changed) {
      this.syncQuality();
      this.syncStatus();
    }
    if ('finish' in changed) this.syncFinish();
    if ('environment' in changed) this.syncEnvironment();
    if ('panels' in changed) this.applyPanels();
    if ('hudHidden' in changed) this.applyHud();
    if ('dropActive' in changed || 'dropHover' in changed) this.syncDropZone();
    if ('dragging' in changed) this.syncDropZone();
    if ('isolated' in changed || 'xray' in changed) {
      this.tree.updateDimming(values);
      this.syncInspectorFlags();
    }
    if ('xray' in changed || 'section' in changed || 'wireframe' in changed || 'normals' in changed || 'ids' in changed || 'autoRotate' in changed || 'cinema' in changed) {
      this.syncToolStates();
    }
    if ('callouts' in changed) {
      this.callouts.setEnabled(values.callouts);
      this.syncSettings();
    }
    if ('adaptive' in changed || 'grain' in changed || 'reducedMotion' in changed || 'spread' in changed) this.syncSettings();
    if ('mode' in changed || 'cinema' in changed) this.syncMode();
    if ('camera' in changed) this.syncViewLabel();
    this.syncInspectorFlags();
  }

  _bind() {
    document.addEventListener('click', (event) => this._handleClick(event));
    document.addEventListener('change', (event) => this._handleChange(event));
    document.addEventListener('keydown', (event) => this._handleKeyDown(event));
    document.addEventListener('pointerdown', (event) => {
      if (!this.activeMenu) return;
      if (event.target.closest('.menu-anchor')) return;
      this.closeMenus();
    });

    this.dom.search?.addEventListener(
      'input',
      debounce((event) => {
        this.tree.setSearch(event.target.value);
      }, 70),
    );
    this.dom.search?.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.target.value = '';
        this.tree.setSearch('');
        event.target.blur();
      }
    });

    this.dom.timelineTrack?.addEventListener('pointerdown', (event) => this._timelinePointerDown(event));
    this.dom.timelineTrack?.addEventListener('pointermove', (event) => this._timelinePointerMove(event));
    this.dom.timelineTrack?.addEventListener('pointerup', (event) => this._timelinePointerUp(event));
    this.dom.timelineTrack?.addEventListener('pointercancel', (event) => this._timelinePointerUp(event));
    this.dom.timelineTrack?.addEventListener('keydown', (event) => this._timelineKeyDown(event));

    this.dom.partOpacity?.addEventListener('input', (event) => {
      const value = clamp(Number(event.target.value) / 100, 0.1, 1);
      this.dom.opacityValue.textContent = `${Math.round(value * 100)}%`;
      if (this.state.values.selectedId) this.app.setPartOpacity(value);
    });
    this.dom.partScale?.addEventListener('input', (event) => {
      const value = clamp(Number(event.target.value) / 100, 0.6, 1.6);
      this.dom.scaleValue.textContent = `${Math.round(value * 100)}%`;
      if (this.state.values.selectedId) this.app.setPartScale(value);
    });
    this.dom.settingSpread?.addEventListener('input', (event) => {
      const value = clamp(Number(event.target.value) / 100, 0.6, 1.6);
      if (this.dom.spreadValue) this.dom.spreadValue.textContent = `${Math.round(value * 100)}%`;
      this.app.setSpread(value);
    });

    for (const dialog of [this.dom.helpDialog, this.dom.settingsDialog]) {
      dialog?.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
    }
    document.addEventListener('fullscreenchange', () => {
      this.dom.html.dataset.fullscreen = document.fullscreenElement ? 'true' : 'false';
    });

    this.dom.fatalRetry?.addEventListener('click', () => window.location.reload());
    this.dom.contextReload?.addEventListener('click', () => window.location.reload());
    window.addEventListener('resize', debounce(() => this.syncSelectionHud(), 120));
  }

  _handleClick(event) {
    const actionTarget = event.target.closest('[data-action]');
    if (actionTarget) {
      const action = actionTarget.dataset.action;
      event.preventDefault();
      this._runAction(action, actionTarget, event);
      return;
    }
    const modeTarget = event.target.closest('[data-mode]');
    if (modeTarget) {
      this.app.setMode(modeTarget.dataset.mode);
      return;
    }
    const layerTarget = event.target.closest('[data-explode-mode]');
    if (layerTarget) {
      this.app.setLayerMode(layerTarget.dataset.explodeMode);
      return;
    }
    const cameraTarget = event.target.closest('[data-camera]');
    if (cameraTarget) {
      this.app.setCamera(cameraTarget.dataset.camera);
      this.closeMenus();
    }
  }

  _handleChange(event) {
    const target = event.target;
    if (target === this.dom.speed) {
      this.app.setSpeed(Number(target.value));
      return;
    }
    if (target === this.dom.settingAdaptive) this.app.setAdaptive(target.checked);
    else if (target === this.dom.settingGrain) this.app.setGrain(target.checked);
    else if (target === this.dom.settingCallouts) this.app.setCallouts(target.checked);
    else if (target === this.dom.settingMotion) this.app.setReducedMotion(target.checked);
    else if (target === this.dom.settingOrbit) this.app.setAutoRotate(target.checked);
    else if (target === this.dom.settingLoop) this.app.setLoop(target.checked);
  }

  _runAction(action, target, event) {
    switch (action) {
      case 'toggle-menu':
        this._toggleMenu(target.dataset.menu, target);
        return;
      case 'camera':
        this.app.setCamera(target.dataset.camera);
        this.closeMenus();
        return;
      case 'quality':
        this.app.setQuality(target.dataset.quality);
        this.syncQuality();
        this.closeMenus();
        return;
      case 'finish':
        this.app.setFinish(target.dataset.finish);
        this.syncFinish();
        return;
      case 'environment':
        this.app.setEnvironment(target.dataset.environment);
        this.syncEnvironment();
        return;
      case 'toggle-panel':
        this.app.togglePanel(target.dataset.panel);
        return;
      case 'toggle-hud':
        this.app.toggleHud();
        return;
      case 'fullscreen':
        this._toggleFullscreen();
        return;
      case 'help':
        this.openDialog(this.dom.helpDialog);
        this.closeMenus();
        return;
      case 'settings':
        this.syncSettings();
        this.openDialog(this.dom.settingsDialog);
        this.closeMenus();
        return;
      case 'close-dialog':
        target.closest('dialog')?.close();
        return;
      case 'show-all':
        this.app.showAll();
        this.tree.updateVisibility(this.model);
        this.updateInspector();
        return;
      case 'reset-all':
        this.app.resetAll();
        this.tree.updateVisibility(this.model);
        this.updateInspector();
        return;
      case 'clear-selection':
        this.app.clearSelection('inspector');
        return;
      case 'reset-part':
        if (this.state.values.selectedId) {
          this.app.resetPart(this.state.values.selectedId);
          this.updateInspector();
        }
        return;
      case 'rotate-part':
        if (this.state.values.selectedId) {
          const dir = Number(target.dataset.dir) || 1;
          this.app.rotatePart(target.dataset.axis, dir * (Math.PI / 8));
        }
        return;
      case 'isolate':
        this.app.isolateSelected();
        this.syncInspectorFlags();
        return;
      case 'focus-part':
        this.app.focusSelected();
        return;
      case 'dock-part':
        this.app.dockSelected();
        return;
      case 'toggle-part-visibility':
        if (this.state.values.selectedId) {
          this.app.toggleVisibility(this.state.values.selectedId);
          this.tree.updateVisibility(this.model);
          this.updateInspector();
        }
        return;
      case 'toggle-part-opacity':
        this.app.toggleGhost();
        this.updateInspector();
        return;
      case 'xray':
        this.app.toggleXray();
        this.syncToolStates();
        this.syncInspectorFlags();
        return;
      case 'auto-rotate':
        this.app.toggleAutoRotate();
        return;
      case 'cinema':
        this.app.toggleCinema();
        return;
      case 'section':
        this.app.toggleSection();
        return;
      case 'wireframe':
        this.app.toggleWireframe();
        return;
      case 'normals':
        this.app.toggleNormals();
        return;
      case 'ids':
        this.app.toggleIds();
        return;
      case 'screenshot':
        this.capture();
        return;
      case 'reverse':
        this.app.reverse();
        return;
      case 'play':
        this.app.togglePlay();
        return;
      case 'loop':
        this.app.toggleLoop();
        return;
      case 'explode':
        this.app.explode();
        return;
      case 'assemble':
        this.app.assemble();
        return;
      case 'reset-settings':
        this.app.resetSettings();
        this.syncSettings();
        this.toast('Studio defaults restored.');
        return;
      case 'clear-local':
        this.app.clearLocal();
        this.syncSettings();
        this.toast('Local studio state cleared.');
        return;
      default:
        return;
    }
  }

  _handleKeyDown(event) {
    const tag = event.target?.tagName?.toLowerCase();
    const typing = ['input', 'textarea', 'select'].includes(tag) || event.target?.isContentEditable;
    const dialogOpen = Boolean(document.querySelector('dialog[open]'));
    if (event.key === 'Escape') {
      if (dialogOpen) return;
      if (this.activeMenu) {
        this.closeMenus();
        return;
      }
      if (typing) return;
      if (this.state.values.selectedId) {
        this.app.clearSelection('escape');
        return;
      }
      if (this.dom.search?.value) {
        this.dom.search.value = '';
        this.tree.setSearch('');
      }
      return;
    }
    if (typing || dialogOpen || !this.ready) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === ' ') {
      if (event.target.closest('button, a, [role="button"]')) return;
      event.preventDefault();
      this.app.togglePlay();
      return;
    }
    switch (event.key.toLowerCase()) {
      case 'e':
        event.preventDefault();
        this.app.explode();
        break;
      case 'a':
        event.preventDefault();
        this.app.assemble();
        break;
      case 'c':
        event.preventDefault();
        this.app.toggleCinema();
        break;
      case 'x':
        event.preventDefault();
        this.app.toggleXray();
        break;
      case 'i':
        event.preventDefault();
        this.app.isolateSelected();
        break;
      case 'k':
        event.preventDefault();
        this.app.toggleSection();
        break;
      case 'w':
        event.preventDefault();
        this.app.toggleWireframe();
        break;
      case 'n':
        event.preventDefault();
        this.app.toggleNormals();
        break;
      case 'd':
        event.preventDefault();
        this.app.toggleIds();
        break;
      case 'f':
        event.preventDefault();
        this.app.focusSelected();
        break;
      case 'h':
        event.preventDefault();
        this.app.toggleHud();
        break;
      case 's':
        event.preventDefault();
        this.capture();
        break;
      case 'r':
        event.preventDefault();
        this.app.reverse();
        break;
      case 'o':
        event.preventDefault();
        this.app.toggleAutoRotate();
        break;
      case '?':
        event.preventDefault();
        this.openDialog(this.dom.helpDialog);
        break;
      case '/':
        event.preventDefault();
        this.dom.search?.focus();
        break;
      case '1':
      case '2':
      case '3':
      case '4':
      case '5':
      case '6': {
        event.preventDefault();
        const cameras = ['hero', 'side', 'top', 'front', 'exploded', 'inspection'];
        this.app.setCamera(cameras[Number(event.key) - 1]);
        break;
      }
      default:
        break;
    }
  }

  _toggleMenu(menuId, button) {
    const menu = document.getElementById(menuId);
    if (!menu) return;
    const willOpen = menu.hidden;
    this.closeMenus();
    if (!willOpen) return;
    menu.hidden = false;
    button?.setAttribute('aria-expanded', 'true');
    this.activeMenu = menu;
    requestAnimationFrame(() => {
      const first = menu.querySelector('button');
      first?.focus({ preventScroll: true });
    });
  }

  closeMenus() {
    for (const menu of $$('.popover')) menu.hidden = true;
    for (const button of $$('[data-action="toggle-menu"]')) button.setAttribute('aria-expanded', 'false');
    this.activeMenu = null;
  }

  openDialog(dialog) {
    if (!dialog) return;
    this.closeMenus();
    if (!dialog.open) dialog.showModal();
  }

  _toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen?.()?.catch?.(() => {});
      return;
    }
    document.documentElement.requestFullscreen?.()?.catch?.(() => {
      this.toast('Fullscreen was refused by the browser.', 'warn');
    });
  }

  _timelinePointerDown(event) {
    if (event.button !== 0) return;
    this.timelineDragging = true;
    this.dom.timelineTrack.classList.add('is-dragging');
    this.dom.timelineTrack.setPointerCapture?.(event.pointerId);
    this.app.pauseForScrub();
    this._scrubToEvent(event);
    event.preventDefault();
  }

  _timelinePointerMove(event) {
    if (!this.timelineDragging) return;
    this._scrubToEvent(event);
  }

  _timelinePointerUp(event) {
    if (!this.timelineDragging) return;
    this.timelineDragging = false;
    this.dom.timelineTrack.classList.remove('is-dragging');
    if (this.dom.timelineTrack.hasPointerCapture?.(event.pointerId)) {
      this.dom.timelineTrack.releasePointerCapture(event.pointerId);
    }
    this._scrubToEvent(event);
  }

  _scrubToEvent(event) {
    const rect = this.dom.timelineTrack.getBoundingClientRect();
    const value = clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    this.timeline.setProgress(value, { source: 'scrub' });
  }

  _timelineKeyDown(event) {
    const progress = this.timeline.progress;
    let next = null;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = progress - (event.shiftKey ? 0.1 : 0.02);
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = progress + (event.shiftKey ? 0.1 : 0.02);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = 1;
    else if (event.key === 'PageDown') next = progress - 0.1;
    else if (event.key === 'PageUp') next = progress + 0.1;
    if (next === null) return;
    event.preventDefault();
    this.app.pauseForScrub();
    this.timeline.setProgress(next, { source: 'keyboard' });
  }

  async capture() {
    if (this.capturing) return;
    this.capturing = true;
    this.toast('Rendering capture…');
    try {
      const dataUrl = await this.app.capture();
      if (dataUrl) this.toast('PNG captured at render resolution.');
    } catch {
      this.toast('Capture failed — WebGL readback was unavailable.', 'warn');
    } finally {
      this.capturing = false;
    }
  }

  setLoading(progress, label = 'INITIALISING') {
    const clamped = clamp(progress, 0, 1);
    if (this.dom.loadingBar) this.dom.loadingBar.style.width = `${(clamped * 100).toFixed(0)}%`;
    if (this.dom.loadingProgress) this.dom.loadingProgress.textContent = `${String(Math.round(clamped * 100)).padStart(3, '0')}%`;
    if (this.dom.loadingLabel) this.dom.loadingLabel.textContent = label;
  }

  finishLoading({ immediate = false } = {}) {
    this.ready = true;
    this.dom.html.dataset.ready = 'true';
    this.dom.loading?.classList.add('is-done');
    const hide = () => {
      if (this.dom.loading) this.dom.loading.hidden = true;
    };
    if (immediate) hide();
    else setTimeout(hide, 700);
  }

  showFatal({ message, info = {}, reason } = {}) {
    if (this.dom.loading) this.dom.loading.hidden = true;
    if (this.dom.fatal) this.dom.fatal.hidden = false;
    if (this.dom.fatalMessage) this.dom.fatalMessage.textContent = message;
    if (this.dom.fatalGl) this.dom.fatalGl.textContent = info.version ?? '—';
    if (this.dom.fatalRenderer) this.dom.fatalRenderer.textContent = info.renderer ?? '—';
    if (this.dom.fatalReason) this.dom.fatalReason.textContent = reason ?? info.reason ?? 'HARDWARE_CHECK_FAILED';
    this.dom.html.dataset.ready = 'false';
  }

  showContextLost() {
    if (this.dom.contextLost) this.dom.contextLost.hidden = false;
    if (this.dom.contextState) this.dom.contextState.textContent = 'AWAITING CONTEXT RESTORE';
  }

  restoreContext() {
    if (this.dom.contextState) this.dom.contextState.textContent = 'CONTEXT RESTORED / REBUILDING';
    setTimeout(() => {
      if (this.dom.contextLost) this.dom.contextLost.hidden = true;
    }, 900);
  }

  setGPUInfo(info) {
    this._setGpuInfo(info);
  }

  _setGpuInfo(info) {
    if (!info) return;
    this.gpuInfo = info;
    const short = formatGpuShort(info.renderer);
    if (this.dom.gpuRenderer) {
      this.dom.gpuRenderer.textContent = short;
      this.dom.gpuRenderer.title = info.renderer ?? '';
    }
    if (this.dom.gpuVendor) this.dom.gpuVendor.textContent = `GPU ${info.vendor ?? '—'}`;
    if (this.dom.glVersion) this.dom.glVersion.textContent = info.version?.startsWith('WebGL 2') ? 'WEBGL2' : info.version ?? '—';
    if (this.dom.gpuTimerState) this.dom.gpuTimerState.textContent = info.timer ? 'GPU TIMER AVAILABLE' : 'GPU TIMER UNAVAILABLE';
    if (this.dom.settingsGpu) this.dom.settingsGpu.textContent = info.renderer ?? '—';
    if (this.dom.settingsVendor) this.dom.settingsVendor.textContent = info.vendor ?? '—';
    if (this.dom.settingsWebgl) this.dom.settingsWebgl.textContent = info.version ?? '—';
    if (this.dom.settingsGpuTimer) this.dom.settingsGpuTimer.textContent = info.timer ? 'AVAILABLE' : 'UNAVAILABLE';
    if (this.dom.settingsExtensions) {
      this.dom.settingsExtensions.textContent = [
        info.timer ? 'TIMER' : null,
        info.floatBuffers ? 'FLOAT_RT' : null,
        info.floatBlend ? 'FLOAT_BLEND' : null,
      ]
        .filter(Boolean)
        .join(' / ') || '—';
    }
  }

  updateStats(metrics) {
    if (!metrics) return;
    const set = (el, value) => {
      if (el) el.textContent = value;
    };
    set(this.dom.statFps, `${Math.round(metrics.fps || 0)}`);
    set(this.dom.statCpu, metrics.cpuMs ? `${metrics.cpuMs.toFixed(1)} ms` : '—');
    set(this.dom.statGpu, metrics.gpuTimer ? (Number.isFinite(metrics.gpuMs) ? `${metrics.gpuMs.toFixed(1)} ms` : '—') : 'N/A');
    set(this.dom.statDraw, formatNumber(metrics.drawCalls));
    set(this.dom.statTris, formatCompact(metrics.triangles));
    set(this.dom.statVram, formatBytes(metrics.vram));
    set(this.dom.statRes, `${metrics.width}×${metrics.height}`);
    set(this.dom.statDpr, metrics.dpr.toFixed(2));
    if (this.dom.qualityResolution) {
      this.dom.qualityResolution.textContent = `${metrics.width}×${metrics.height} · ${Math.round(metrics.renderScale * 100)}%`;
    }
    if (this.dom.qualityAdaptive) this.dom.qualityAdaptive.textContent = this.state.values.adaptive ? 'ON' : 'OFF';
    if (this.dom.dossierTris) this.dom.dossierTris.textContent = formatCompact(this.model.totalTriangles);
    this.dom.html.dataset.performance = metrics.fps < 40 ? 'low' : metrics.fps < 55 ? 'mid' : 'high';
  }

  updateCallouts(explosion, selectedId) {
    if (!this.callouts) return;
    this.callouts.update({
      explosion,
      selectedId,
      width: window.innerWidth,
      height: window.innerHeight,
    });
  }

  updateTimeline(progress) {
    const p = clamp(progress, 0, 1);
    if (this.dom.timelineFill) this.dom.timelineFill.style.width = `${(p * 100).toFixed(2)}%`;
    if (this.dom.timelineHead) this.dom.timelineHead.style.left = `${(p * 100).toFixed(2)}%`;
    if (this.dom.timelineReadout) this.dom.timelineReadout.textContent = `${pad3(p)} / 100`;
    if (this.dom.timelineTrack) {
      this.dom.timelineTrack.setAttribute('aria-valuenow', String(Math.round(p * 100)));
      this.dom.timelineTrack.setAttribute('aria-valuetext', this._progressLabel(p));
    }
    if (this.dom.modelProgress) this.dom.modelProgress.textContent = `${pad3(p)}%`;
    const mode = p <= 0.02 ? 'assembled' : p < 0.55 ? 'shell' : p < 0.85 ? 'module' : 'full';
    for (const button of $$('[data-explode-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.explodeMode === mode));
    }
    this.syncStatus();
  }

  _progressLabel(p) {
    if (p <= 0.02) return 'Assembled';
    if (p < 0.55) return 'Shell layer opening';
    if (p < 0.85) return 'Module layer opening';
    return 'Fully exploded';
  }

  syncStatus() {
    if (!this.dom.modelStatus) return;
    const values = this.state.values;
    let status = 'ASSEMBLED';
    if (values.cinema) status = this.app.cinemaPhase || 'CINEMATIC';
    else if (values.explosion >= 0.98) status = 'EXPLODED';
    else if (values.explosion > 0.02) status = values.playing ? (values.direction < 0 ? 'ASSEMBLING' : 'DISASSEMBLING') : 'SHELL OPEN';
    if (values.explosion > 0.55 && values.explosion < 0.85 && !values.playing) status = 'MODULE OPEN';
    this.dom.modelStatus.textContent = status;
    this.dom.statusLed?.classList.toggle('is-active', values.playing || values.cinema);
  }

  updateInspector() {
    const id = this.state.values.selectedId;
    const part = id ? this.model.getPart(id) : null;
    if (!part) {
      this.dom.empty.hidden = false;
      this.dom.detail.hidden = true;
      this.dom.selectionHud.hidden = true;
      this.dom.dossierTris.textContent = formatCompact(this.model.totalTriangles);
      return;
    }
    this.dom.empty.hidden = true;
    this.dom.detail.hidden = false;
    const spec = part.spec;
    const group = GROUPS.find((entry) => entry.id === spec.group);
    const layer = LAYERS[spec.layer];
    this.dom.partIndex.textContent = `PL—01 / ${String(spec.index).padStart(2, '0')}`;
    this.dom.partGroup.textContent = group?.label ?? 'ASSEMBLY';
    this.dom.partName.textContent = spec.name;
    this.dom.partSub.textContent = `${spec.nameZh} · ${layer.label}`;
    this.dom.partVisibility.textContent = part.hidden ? 'HIDDEN' : 'VISIBLE';
    this.dom.partVisibility.classList.toggle('is-off', part.hidden);
    this.dom.partMaterial.textContent = (this.model.getSurface(id)?.label ?? spec.role).toUpperCase();
    this.dom.partLayer.textContent = layer.label;
    this.dom.partId.textContent = spec.code;
    this.dom.partFinish.textContent = spec.finishLabel;
    this.dom.partMass.textContent = spec.mass;
    this.dom.partTris.textContent = formatNumber(part.stats.triangles);
    this.dom.partDesc.textContent = spec.description;
    this.dom.partDescZh.textContent = spec.descriptionZh;
    const surface = this.model.getSurface(id);
    if (surface) {
      this.dom.readoutMetal.textContent = surface.metalness.toFixed(2);
      this.dom.readoutRough.textContent = surface.roughness.toFixed(2);
      this.dom.readoutVerts.textContent = formatNumber(part.stats.vertices);
      this.dom.readoutBounds.textContent = surface.boundsText;
      this.dom.metalBar.style.width = `${Math.round(surface.metalness * 100)}%`;
      this.dom.roughBar.style.width = `${Math.round(surface.roughness * 100)}%`;
    }
    this.dom.partOpacity.value = String(Math.round(part.userOpacity * 100));
    this.dom.opacityValue.textContent = `${Math.round(part.userOpacity * 100)}%`;
    this.dom.partScale.value = String(Math.round(part.userScale * 100));
    this.dom.scaleValue.textContent = `${Math.round(part.userScale * 100)}%`;
    this.syncSelectionHud();
    this.syncInspectorFlags();
  }

  syncInspectorFlags() {
    const id = this.state.values.selectedId;
    const part = id ? this.model.getPart(id) : null;
    if (!part) return;
    const hideButton = $('[data-action="toggle-part-visibility"] span');
    if (hideButton) hideButton.textContent = part.hidden ? 'SHOW' : 'HIDE';
    const ghostButton = $('[data-action="toggle-part-opacity"] span');
    if (ghostButton) ghostButton.textContent = part.ghosted ? 'RESTORE' : 'GHOST';
    const isolate = $('[data-action="isolate"]');
    if (isolate) isolate.setAttribute('aria-pressed', String(this.state.values.isolated));
    const xray = $('[data-action="xray"]');
    if (xray) xray.setAttribute('aria-pressed', String(this.state.values.xray));
    if (this.dom.partVisibility) {
      this.dom.partVisibility.textContent = part.hidden ? 'HIDDEN' : 'VISIBLE';
      this.dom.partVisibility.classList.toggle('is-off', part.hidden);
    }
  }

  syncSelectionHud() {
    const id = this.state.values.selectedId;
    const part = id ? this.model.getPart(id) : null;
    if (!part) {
      this.dom.selectionHud.hidden = true;
      return;
    }
    this.dom.selectionHud.hidden = false;
    this.dom.selectionName.textContent = part.spec.name;
    this.dom.selectionId.textContent = `${part.spec.code} / ${LAYERS[part.spec.layer].label}`;
  }

  syncTransport() {
    const values = this.state.values;
    const playing = values.cinema ? values.cinemaPlaying : values.playing;
    if (this.dom.playIcon) this.dom.playIcon.textContent = playing ? '❚❚' : '▶';
    if (this.dom.playState) {
      if (values.cinema) this.dom.playState.textContent = values.cinemaPlaying ? 'CINEMA PLAY' : 'CINEMA HOLD';
      else if (values.playing) this.dom.playState.textContent = values.direction < 0 ? 'REVERSING' : 'PLAYING';
      else this.dom.playState.textContent = 'PAUSED';
    }
    this.dom.playButton?.setAttribute('aria-label', playing ? 'Pause explosion sequence' : 'Play explosion sequence');
    this.dom.html.dataset.playing = String(Boolean(playing));
    if (this.dom.loopButton) this.dom.loopButton.setAttribute('aria-pressed', String(values.loop));
    if (this.dom.speed) this.dom.speed.value = String(values.speed);
    this.syncStatus();
  }

  syncQuality() {
    const quality = this.state.values.quality;
    if (this.dom.qualityLabel) this.dom.qualityLabel.textContent = quality.toUpperCase();
    for (const button of $$('[data-action="quality"]')) {
      button.setAttribute('aria-pressed', String(button.dataset.quality === quality));
    }
    this.dom.html.dataset.quality = quality;
    this.syncStatus();
  }

  syncFinish() {
    const finish = this.state.values.finish;
    for (const button of $$('[data-action="finish"]')) {
      button.setAttribute('aria-pressed', String(button.dataset.finish === finish));
    }
  }

  syncEnvironment() {
    const environment = this.state.values.environment;
    for (const button of $$('[data-action="environment"]')) {
      button.setAttribute('aria-pressed', String(button.dataset.environment === environment));
    }
  }

  syncToolStates() {
    const values = this.state.values;
    const states = {
      'auto-rotate': values.autoRotate,
      cinema: values.cinema,
      xray: values.xray,
      section: values.section,
      wireframe: values.wireframe,
      normals: values.normals,
      ids: values.ids,
    };
    for (const button of $$('[data-action]')) {
      const action = button.dataset.action;
      if (action in states) button.setAttribute('aria-pressed', String(Boolean(states[action])));
    }
    for (const button of $$('.mode-switch [data-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === values.mode));
    }
    for (const button of $$('.tool-rail [data-action]')) {
      const action = button.dataset.action;
      if (action in states) button.classList.toggle('is-active', Boolean(states[action]));
    }
  }

  syncMode() {
    const cinema = this.state.values.cinema;
    this.dom.html.dataset.mode = cinema ? 'cinema' : 'interactive';
    this.dom.html.dataset.cinema = String(cinema);
    this.syncToolStates();
    this.syncTransport();
    this.syncViewLabel();
  }

  syncViewLabel() {
    if (!this.dom.viewLabel) return;
    if (this.state.values.cinema) {
      this.dom.viewLabel.textContent = 'CINEMA';
      return;
    }
    const preset = PRESETS[this.state.values.camera] ?? PRESETS.hero;
    this.dom.viewLabel.textContent = preset.label;
  }

  syncSettings() {
    const values = this.state.values;
    if (this.dom.settingAdaptive) this.dom.settingAdaptive.checked = values.adaptive;
    if (this.dom.settingGrain) this.dom.settingGrain.checked = values.grain;
    if (this.dom.settingCallouts) this.dom.settingCallouts.checked = values.callouts;
    if (this.dom.settingMotion) this.dom.settingMotion.checked = values.reducedMotion;
    if (this.dom.settingOrbit) this.dom.settingOrbit.checked = values.autoRotate;
    if (this.dom.settingLoop) this.dom.settingLoop.checked = values.loop;
    if (this.dom.settingSpread) this.dom.settingSpread.value = String(Math.round(values.spread * 100));
    if (this.dom.spreadValue) this.dom.spreadValue.textContent = `${Math.round(values.spread * 100)}%`;
    this.syncQuality();
    this.syncFinish();
    this.syncEnvironment();
  }

  syncDropZone() {
    const values = this.state.values;
    if (!this.dom.dropZone) return;
    this.dom.dropZone.hidden = !values.dragging;
    this.dom.dropZone.classList.toggle('is-over', Boolean(values.dropHover));
  }

  applyPanels() {
    const panels = this.state.values.panels;
    this.dom.html.dataset.panelLeft = panels.left ? 'open' : 'closed';
    this.dom.html.dataset.panelRight = panels.right ? 'open' : 'closed';
    if (this.dom.tabLeft) this.dom.tabLeft.hidden = panels.left;
    if (this.dom.tabRight) this.dom.tabRight.hidden = panels.right;
    const leftButton = $('[data-action="toggle-panel"][data-panel="left"]');
    const rightButton = $('[data-action="toggle-panel"][data-panel="right"]');
    leftButton?.setAttribute('aria-expanded', String(panels.left));
    rightButton?.setAttribute('aria-expanded', String(panels.right));
  }

  applyHud() {
    const hidden = this.state.values.hudHidden;
    this.dom.html.dataset.hud = hidden ? 'hidden' : 'visible';
    if (this.dom.uiRestore) this.dom.uiRestore.hidden = !hidden;
  }

  _syncAll() {
    this.applyPanels();
    this.applyHud();
    this.syncQuality();
    this.syncFinish();
    this.syncEnvironment();
    this.syncTransport();
    this.syncToolStates();
    this.syncMode();
    this.syncViewLabel();
    this.syncSettings();
    this.syncDropZone();
    this.syncSelectionHud();
    this.updateTimeline(this.state.values.explosion);
    this.tree.setSelected(this.state.values.selectedId, { scroll: false });
    this.tree.setHovered(this.state.values.hoveredId);
    this.tree.updateVisibility(this.model);
    this.tree.updateDimming(this.state.values);
    this.syncStatus();
  }

  toast(message, type = 'info') {
    if (!this.dom.toast) return;
    clearTimeout(this.toastTimer);
    this.dom.toast.textContent = message;
    this.dom.toast.classList.toggle('toast--warn', type === 'warn');
    this.dom.toast.classList.add('is-visible');
    this.toastTimer = setTimeout(() => {
      this.dom.toast.classList.remove('is-visible');
    }, 2600);
  }

  dispose() {
    this.unsubscribe?.();
    clearTimeout(this.toastTimer);
    this.tree.dispose();
    this.callouts.setEnabled(false);
    this.closeMenus();
  }
}
