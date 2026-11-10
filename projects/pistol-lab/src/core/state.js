/**
 * Central application state.
 *
 * The store is intentionally small: it owns serialisable studio preferences and
 * a handful of interaction flags. Geometry and animation values stay inside the
 * dedicated model/timeline systems and are mirrored here only for the UI.
 */

import { clamp, numberOr } from './utils.js';

export const STORAGE_KEY = 'pistol-lab:settings:v1';

export const QUALITY_LEVELS = ['standard', 'high', 'cinematic'];
export const FINISHES = ['graphite', 'titanium', 'midnight', 'prototype'];
export const ENVIRONMENTS = ['neutral', 'hard', 'warm', 'cool'];
export const CAMERAS = ['hero', 'side', 'top', 'front', 'exploded', 'inspection'];

const PERSISTED_KEYS = [
  'quality',
  'finish',
  'environment',
  'adaptive',
  'grain',
  'callouts',
  'reducedMotion',
  'autoRotate',
  'loop',
  'speed',
  'spread',
  'panels',
];

export const DEFAULT_SETTINGS = Object.freeze({
  quality: 'high',
  finish: 'graphite',
  environment: 'neutral',
  adaptive: true,
  grain: true,
  callouts: true,
  reducedMotion: false,
  autoRotate: false,
  loop: true,
  speed: 1,
  spread: 1,
  panels: Object.freeze({ left: true, right: true }),
});

const DEFAULT_RUNTIME = Object.freeze({
  explosion: 0,
  selectedId: null,
  hoveredId: null,
  isolated: false,
  xray: false,
  section: false,
  wireframe: false,
  normals: false,
  ids: false,
  mode: 'interactive',
  cinema: false,
  cinemaPlaying: false,
  playing: false,
  direction: 1,
  camera: 'hero',
  ready: false,
  dropActive: false,
  dropHover: false,
  dragging: false,
  screenshotMode: false,
  downloadOnCapture: false,
  autoOrbitPaused: false,
  hudHidden: false,
});

function readStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function validateSettings(input = {}) {
  const next = { ...DEFAULT_SETTINGS, ...input };
  next.quality = QUALITY_LEVELS.includes(next.quality) ? next.quality : DEFAULT_SETTINGS.quality;
  next.finish = FINISHES.includes(next.finish) ? next.finish : DEFAULT_SETTINGS.finish;
  next.environment = ENVIRONMENTS.includes(next.environment)
    ? next.environment
    : DEFAULT_SETTINGS.environment;
  next.speed = clamp(numberOr(next.speed, 1), 0.25, 2);
  next.spread = clamp(numberOr(next.spread, 1), 0.6, 1.6);
  next.panels = {
    left: next.panels?.left !== false,
    right: next.panels?.right !== false,
  };
  for (const key of ['adaptive', 'grain', 'callouts', 'reducedMotion', 'autoRotate', 'loop']) {
    next[key] = Boolean(next[key]);
  }
  return next;
}

export function loadSettings() {
  return validateSettings(readStorage());
}

export function saveSettings(state) {
  try {
    const payload = {};
    for (const key of PERSISTED_KEYS) payload[key] = state.values[key];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* Storage can be unavailable in hardened/private contexts. */
  }
}

export function clearSettings() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* noop */
  }
}

function parseBoolean(value, fallback = false) {
  if (value === null) return fallback;
  if (['1', 'true', 'yes', 'on'].includes(value.toLowerCase())) return true;
  if (['0', 'false', 'no', 'off'].includes(value.toLowerCase())) return false;
  return fallback;
}

export function parseUrlState() {
  const params = new URLSearchParams(window.location.search);
  const result = { flags: {} };

  const camera = params.get('camera');
  if (camera && CAMERAS.includes(camera)) {
    result.camera = camera;
    result.flags.cameraFromUrl = true;
  }

  if (params.has('explosion')) {
    result.explosion = clamp(numberOr(params.get('explosion'), 0), 0, 1);
    result.flags.explosionFromUrl = true;
  }

  if (params.has('spread')) {
    result.spread = clamp(numberOr(params.get('spread'), 1), 0.6, 1.6);
  }

  const quality = params.get('quality');
  if (quality && QUALITY_LEVELS.includes(quality)) result.quality = quality;

  const finish = params.get('finish');
  if (finish && FINISHES.includes(finish)) result.finish = finish;

  const environment = params.get('environment');
  if (environment && ENVIRONMENTS.includes(environment)) result.environment = environment;

  const part = params.get('part');
  if (part) result.part = part;

  const mode = params.get('mode');
  if (mode === 'cinema' || mode === 'interactive') result.mode = mode;

  if (params.has('autoplay')) {
    result.playing = parseBoolean(params.get('autoplay'));
    result.autoplayFromUrl = params.has('autoplay');
  }

  if (params.has('ui')) {
    result.hudHidden = !parseBoolean(params.get('ui'), true);
  }

  if (params.has('panels')) {
    const panels = parseBoolean(params.get('panels'), true);
    result.panels = { left: panels, right: panels };
  }

  for (const key of ['section', 'xray', 'wireframe', 'normals', 'ids']) {
    if (params.has(key)) result[key] = parseBoolean(params.get(key));
  }

  if (params.has('screenshot')) {
    result.screenshotMode = parseBoolean(params.get('screenshot'));
    if (result.screenshotMode) result.playing = false;
  }

  if (params.has('download')) {
    result.downloadOnCapture = parseBoolean(params.get('download'));
  }

  return result;
}

export class AppState {
  constructor() {
    const settings = loadSettings();
    const url = parseUrlState();
    this.url = url;
    this.values = {
      ...DEFAULT_SETTINGS,
      ...settings,
      ...DEFAULT_RUNTIME,
      ...settings,
      ...(url.quality ? { quality: url.quality } : {}),
      ...(url.finish ? { finish: url.finish } : {}),
      ...(url.environment ? { environment: url.environment } : {}),
      ...(url.panels ? { panels: url.panels } : {}),
      ...(url.mode ? { mode: url.mode } : {}),
      ...(url.explosion !== undefined ? { explosion: url.explosion } : {}),
      ...(url.spread !== undefined ? { spread: url.spread } : {}),
      ...(url.playing !== undefined ? { playing: url.playing } : {}),
      ...(url.camera ? { camera: url.camera } : {}),
      ...(url.hudHidden ? { hudHidden: url.hudHidden } : {}),
      ...(url.screenshotMode ? { screenshotMode: true } : {}),
      ...(url.downloadOnCapture ? { downloadOnCapture: true } : {}),
      ...(url.section !== undefined ? { section: url.section } : {}),
      ...(url.xray !== undefined ? { xray: url.xray } : {}),
      ...(url.wireframe !== undefined ? { wireframe: url.wireframe } : {}),
      ...(url.normals !== undefined ? { normals: url.normals } : {}),
      ...(url.ids !== undefined ? { ids: url.ids } : {}),
    };
    if (url.mode === 'cinema') {
      this.values.cinema = true;
      this.values.cinemaPlaying = true;
    }
    // On phones and small tablets both rails start closed so the 3D object owns
    // the viewport. URL `panels=` wins when a capture needs a specific state.
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1180px)').matches && !url.panels) {
      this.values.panels = { left: false, right: false };
    }
    this.listeners = new Set();
    this.saveTimer = 0;
    this._pendingChanges = {};
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  set(patch, meta = {}) {
    const changed = {};
    let hasChange = false;
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'panels') {
        const previous = this.values.panels;
        if (previous?.left === value?.left && previous?.right === value?.right) continue;
        this.values.panels = { ...this.values.panels, ...value };
        changed.panels = this.values.panels;
        hasChange = true;
        continue;
      }
      if (Object.is(this.values[key], value)) continue;
      this.values[key] = value;
      changed[key] = value;
      hasChange = true;
    }
    if (!hasChange) return changed;

    if (PERSISTED_KEYS.some((key) => key in changed)) this.scheduleSave();
    for (const listener of this.listeners) listener(this.values, changed, meta);
    return changed;
  }

  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => saveSettings(this), 160);
  }

  resetSettings() {
    clearSettings();
    const defaults = {
      ...DEFAULT_SETTINGS,
      panels: { ...DEFAULT_SETTINGS.panels },
    };
    this.set(defaults, { source: 'reset-settings' });
  }

  dispose() {
    clearTimeout(this.saveTimer);
    this.listeners.clear();
  }
}
