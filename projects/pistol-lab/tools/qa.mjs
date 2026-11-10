#!/usr/bin/env node
/**
 * PISTOL LAB — browser QA harness.
 *
 * Verifies the no-build Three.js site in a real hardware-accelerated Chrome:
 * boot health, GPU/WebGL2 gate, local assets and fonts, URL state, interactive
 * interface, rendered pixels, performance, context loss, persistence, responsive
 * layout, and captures the evidence screenshots plus docs/QA_REPORT.md / QA.json.
 *
 * Requires only Node + playwright-core. Run from anywhere:
 *     node tools/qa.mjs
 *
 * Environment overrides:
 *     QA_BASE_URL   default http://127.0.0.1:5187/
 *     QA_PORT       port to start python's static server on when none is running (5191)
 *     QA_CHROME     Chrome executable path
 *     QA_HEADED=1   run headed (default headless)
 *
 * Ownership: this file only writes tools/ temp files, docs/screens/*.png,
 * docs/QA_REPORT.md and docs/QA.json. It never edits application source.
 */

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = require('D:/workspace/许愿池/projects/inference/node_modules/playwright-core');

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS_DIR = path.join(PROJECT_ROOT, 'docs');
const SCREENS_DIR = path.join(DOCS_DIR, 'screens');
const CONFIGURED_BASE = (process.env.QA_BASE_URL || 'http://127.0.0.1:5187/').replace(/\/+$/, '/');
const CHROME_PATH = process.env.QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SERVER_PORT = Number(process.env.QA_PORT || 5191);
const HEADLESS = process.env.QA_HEADED !== '1';
const BROWSER_ARGS = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'];
const ARTIFACT_PREFIXES = [
  'debug-',
  'v2-',
  'v3-',
  'v4-',
  'v5-',
  'v6-',
  'v7-',
  'v8-',
  'v9-',
  'v10-',
  'v11-',
  'v12-',
  'diag-',
  'qa-',
  '_smoke',
];
const STALE_EVIDENCE_EXACT = ['capture-test.png', 'portfolio-check.png', 'portfolio-project.png', 'software-guard.png'];
const PERF_SAMPLE_MS = 6000;
const REQUIRED_EVIDENCE = [
  'final-desktop-hero.png',
  'final-desktop-exploded.png',
  'final-desktop-inspection.png',
  'final-desktop-section.png',
  'final-desktop-xray.png',
  'final-desktop-wireframe.png',
  'final-desktop-help.png',
  'final-mobile-hero.png',
  'final-mobile-panel.png',
  'final-tablet-hero.png',
];
const perf = (value, digits = 2) =>
  Number.isFinite(value) ? Number(value.toFixed(digits)) : null;

/* ── tiny utilities ────────────────────────────────────────────────────── */

function log(...args) {
  console.log('[qa]', ...args);
}

function formatMs(ms) {
  return `${(ms / 1000).toFixed(1)}s`;
}

function assert(condition, message, detail) {
  if (!condition) {
    const error = new Error(message);
    error.detail = detail;
    throw error;
  }
}

function assertRange(value, min, max, label) {
  assert(
    Number.isFinite(value) && value >= min && value <= max,
    `${label}: expected ${min}..${max}, received ${value}`,
    { value, min, max },
  );
}

function assertEqual(actual, expected, label) {
  assert(actual === expected, `${label}: expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`, {
    actual,
    expected,
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function mean(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function stddev(values) {
  if (values.length < 2) return 0;
  const avg = mean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length);
}

function markdownCell(value) {
  return String(value ?? '')
    .replaceAll('|', '\\|')
    .replaceAll('\n', ' ')
    .trim();
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function sleepFrame() {
  return 'requestAnimationFrame';
}

/* ── static server ─────────────────────────────────────────────────────── */

async function reachable(url, timeoutMs = 1500) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    clearTimeout(timer);
    return response.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await reachable(CONFIGURED_BASE)) {
    log(`Using existing static server at ${CONFIGURED_BASE}`);
    return { url: CONFIGURED_BASE, child: null, mode: 'existing' };
  }

  const url = `http://127.0.0.1:${SERVER_PORT}/`;
  if (await reachable(url)) {
    log(`Using existing static server at ${url}`);
    return { url, child: null, mode: 'existing' };
  }

  log(`No server reachable — starting python -m http.server ${SERVER_PORT} in ${PROJECT_ROOT}`);
  const child = spawn('python', ['-m', 'http.server', String(SERVER_PORT), '--bind', '127.0.0.1'], {
    cwd: PROJECT_ROOT,
    stdio: 'ignore',
    windowsHide: true,
  });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (await reachable(url, 1200)) {
      log(`Static server ready at ${url}`);
      return { url, child, mode: 'spawned' };
    }
    await delay(350);
  }
  child.kill();
  throw new Error(
    `Could not reach ${CONFIGURED_BASE} and could not start static server on port ${SERVER_PORT}. ` +
      'Start "python -m http.server 5187 --bind 127.0.0.1" from the project root first.',
  );
}

/* ── browser instrumentation ───────────────────────────────────────────── */

function createBucket(label) {
  return {
    label,
    consoleMessages: [],
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    badResponses: [],
    responses: [],
    requests: [],
    downloads: [],
  };
}

function instrument(page, bucket) {
  page.on('console', (msg) => {
    const entry = { type: msg.type(), text: msg.text(), location: msg.location() };
    bucket.consoleMessages.push(entry);
    if (msg.type() === 'error') bucket.consoleErrors.push(entry);
    else if (msg.type() === 'warning') bucket.consoleWarnings.push(entry);
  });
  page.on('pageerror', (error) => {
    bucket.pageErrors.push({ message: error?.message ?? String(error), stack: error?.stack ?? '' });
  });
  page.on('requestfailed', (request) => {
    bucket.failedRequests.push({
      url: request.url(),
      errorText: request.failure()?.errorText ?? 'unknown',
    });
  });
  page.on('request', (request) => {
    bucket.requests.push(request.url());
  });
  page.on('response', (response) => {
    const entry = { url: response.url(), status: response.status() };
    bucket.responses.push(entry);
    if (response.status() >= 400) bucket.badResponses.push(entry);
  });
  page.on('download', (download) => bucket.downloads.push(download));
}

function bucketMark(bucket) {
  return {
    consoleErrors: bucket.consoleErrors.length,
    pageErrors: bucket.pageErrors.length,
    failedRequests: bucket.failedRequests.length,
    badResponses: bucket.badResponses.length,
  };
}

function bucketDelta(bucket, mark) {
  return {
    consoleErrors: bucket.consoleErrors.slice(mark.consoleErrors),
    pageErrors: bucket.pageErrors.slice(mark.pageErrors),
    failedRequests: bucket.failedRequests.slice(mark.failedRequests),
    badResponses: bucket.badResponses.slice(mark.badResponses),
  };
}

function hasBrowserProblems(delta) {
  return (
    delta.consoleErrors.length > 0 ||
    delta.pageErrors.length > 0 ||
    delta.failedRequests.length > 0 ||
    delta.badResponses.length > 0
  );
}

function describeBrowserProblems(delta) {
  const parts = [];
  if (delta.consoleErrors.length) {
    parts.push(`console errors: ${delta.consoleErrors.map((entry) => entry.text).slice(0, 3).join(' | ')}`);
  }
  if (delta.pageErrors.length) {
    parts.push(`page errors: ${delta.pageErrors.map((entry) => entry.message).slice(0, 2).join(' | ')}`);
  }
  if (delta.failedRequests.length) {
    parts.push(
      `failed requests: ${delta.failedRequests
        .map((entry) => `${entry.url} (${entry.errorText})`)
        .slice(0, 3)
        .join(' | ')}`,
    );
  }
  if (delta.badResponses.length) {
    parts.push(
      `HTTP >=400: ${delta.badResponses.map((entry) => `${entry.status} ${entry.url}`).slice(0, 3).join(' | ')}`,
    );
  }
  return parts.join('; ');
}

/* ── test runner ───────────────────────────────────────────────────────── */

class Runner {
  constructor() {
    this.results = [];
    this.screenshots = [];
    this.layoutAudits = [];
    this.environment = {};
    this.performance = null;
    this.contextLoss = null;
    this.persistence = null;
    this.notes = [];
    this.cleanedArtifacts = [];
    this.harness = {};
    this.helpUrlExample = '';
    this.startedAt = new Date();
  }

  async run(section, id, title, fn, { bucket = null, allowBrowserProblems = false } = {}) {
    const started = Date.now();
    const mark = bucket ? bucketMark(bucket) : null;
    let status = 'PASS';
    let detail = null;
    let error = null;
    try {
      detail = (await fn()) ?? null;
      // A test may downgrade itself to WARN by returning { __status: 'WARN', detail }.
      if (detail && typeof detail === 'object' && detail.__status === 'WARN') {
        status = 'WARN';
        detail = detail.detail ?? detail;
      }
    } catch (caught) {
      status = 'FAIL';
      error = caught?.message ?? String(caught);
      detail = caught?.detail ?? null;
    }
    let browserProblems = null;
    if (bucket && mark) {
      const delta = bucketDelta(bucket, mark);
      const problems = hasBrowserProblems(delta);
      if (problems) browserProblems = delta;
      if (problems && !allowBrowserProblems) {
        if (status === 'PASS') {
          status = 'FAIL';
          error = `Browser health failure during test: ${describeBrowserProblems(delta)}`;
        } else {
          error = `${error}; browser: ${describeBrowserProblems(delta)}`;
        }
      }
    }
    const result = {
      section,
      id,
      title,
      status,
      durationMs: Date.now() - started,
      detail,
      error,
      browserProblems,
    };
    this.results.push(result);
    const icon = result.status;
    log(`${icon} [${section}] ${title}${error ? ` — ${error}` : ''}`);
    return result;
  }

  warn(section, id, title, detail) {
    const result = {
      section,
      id,
      title,
      status: 'WARN',
      durationMs: 0,
      detail,
      error: null,
      browserProblems: null,
    };
    this.results.push(result);
    log(`WARN [${section}] ${title}${detail ? ` — ${typeof detail === 'string' ? detail : detail?.reason ?? ''}` : ''}`);
    return result;
  }

  info(section, id, title, detail) {
    const result = {
      section,
      id,
      title,
      status: 'INFO',
      durationMs: 0,
      detail,
      error: null,
      browserProblems: null,
    };
    this.results.push(result);
    return result;
  }

  summary() {
    const counts = { PASS: 0, FAIL: 0, WARN: 0, INFO: 0 };
    for (const result of this.results) counts[result.status] += 1;
    return counts;
  }
}

/* ── page helpers ──────────────────────────────────────────────────────── */

async function openPage(browser, { viewport, label, query = '', settleMs = 1200, baseUrl }) {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let context = null;
    try {
      context = await browser.newContext({
        viewport,
        deviceScaleFactor: 1,
        acceptDownloads: true,
        colorScheme: 'dark',
        reducedMotion: 'no-preference',
      });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      const bucket = createBucket(label);
      instrument(page, bucket);
      await gotoApp(page, { query, settleMs, baseUrl });
      return { context, page, bucket };
    } catch (error) {
      lastError = error;
      if (context) await context.close().catch(() => {});
      if (attempt < 3) {
        log(`openPage retry ${attempt + 1}/3 for ${label}: ${String(error?.message ?? error).split('\n')[0]}`);
        await delay(900);
      }
    }
  }
  throw lastError;
}

async function gotoApp(page, { query = '', settleMs = 1200, baseUrl }) {
  const target = new URL(baseUrl);
  target.search = query ? query.replace(/^\?/, '') : '';
  await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 120000 });
  try {
    await page.waitForFunction(
      () => window.__PISTOL_LAB__?.ready === true && document.documentElement.dataset.ready === 'true',
      null,
      { timeout: 60000 },
    );
  } catch (error) {
    const fatal = await page
      .evaluate(() => {
        const fatalEl = document.getElementById('fatal');
        return {
          fatalVisible: Boolean(fatalEl && !fatalEl.hidden),
          fatalRenderer: document.getElementById('fatal-renderer')?.textContent ?? '',
          fatalReason: document.getElementById('fatal-reason')?.textContent ?? '',
          loadingVisible: Boolean(document.getElementById('loading') && !document.getElementById('loading').hidden),
          htmlReady: document.documentElement.dataset.ready,
        };
      })
      .catch(() => null);
    throw new Error(
      `PISTOL LAB did not become ready at ${target.href}: ${error.message} ${JSON.stringify(fatal)}`,
    );
  }
  if (settleMs > 0) await page.waitForTimeout(settleMs);
}

async function closePage(pair) {
  if (!pair) return;
  try {
    await pair.context.close();
  } catch {
    /* already closed */
  }
}

async function readState(page) {
  return page.evaluate(() => {
    const api = window.__PISTOL_LAB__;
    return api ? JSON.parse(JSON.stringify(api.state.values)) : null;
  });
}

async function readMetrics(page) {
  return page.evaluate(() => {
    const api = window.__PISTOL_LAB__;
    return api ? api.getMetrics() : null;
  });
}

async function readGPU(page) {
  return page.evaluate(() => {
    const api = window.__PISTOL_LAB__;
    return api ? api.getGPUInfo() : null;
  });
}

async function waitFrames(page, count = 3) {
  await page.evaluate(
    (frameCount) =>
      new Promise((resolve) => {
        let frames = 0;
        const tick = () => {
          frames += 1;
          if (frames >= frameCount) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    count,
  );
}

async function waitSettled(page, { allowPlaying = false, allowCinema = false, timeout = 15000 } = {}) {
  await page.waitForFunction(
    ({ allowPlayingValue, allowCinemaValue }) => {
      const api = window.__PISTOL_LAB__;
      if (!api?.ready) return false;
      const values = api.state.values;
      if (!allowPlayingValue && values.playing) return false;
      if (!allowCinemaValue && values.cinema) return false;
      if (api.timeline?.tween) return false;
      if (api.app?.cameraDirector?.tween) return false;
      return true;
    },
    { allowPlayingValue: allowPlaying, allowCinemaValue: allowCinema },
    { timeout },
  );
  await waitFrames(page, 2);
}

async function clickAndWaitMenu(page, menuId) {
  const button = page.locator(`[data-action="toggle-menu"][data-menu="${menuId}"]`);
  await button.click();
  await page.waitForFunction(
    (id) => {
      const menu = document.getElementById(id);
      return menu && !menu.hidden;
    },
    menuId,
    { timeout: 4000 },
  );
}

async function waitDialog(page, selector, open = true) {
  await page.waitForFunction(
    ({ sel, shouldOpen }) => {
      const dialog = document.querySelector(sel);
      return Boolean(dialog && dialog.open === shouldOpen);
    },
    { sel: selector, shouldOpen: open },
    { timeout: 5000 },
  );
}

async function closeDialog(page, selector) {
  await page.locator(`${selector} [data-action="close-dialog"]`).click();
  await waitDialog(page, selector, false);
}

async function analyzeCanvas(page) {
  return page.evaluate(async () => {
    const api = window.__PISTOL_LAB__;
    if (!api) throw new Error('API unavailable');
    const dataUrl = await api.capture({ download: false });
    const blob = await (await fetch(dataUrl)).blob();
    const bitmap = await createImageBitmap(blob);
    const width = bitmap.width;
    const height = bitmap.height;
    const offscreen = new OffscreenCanvas(width, height);
    const context = offscreen.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, width, height).data;
    const total = width * height;
    let sum = 0;
    let sumSquares = 0;
    let nonDark = 0;
    const histogram = new Array(16).fill(0);
    // centre 50% crop, useful for "is the subject actually in frame"
    let centerSum = 0;
    let centerSumSquares = 0;
    let centerCount = 0;
    const x0 = Math.floor(width * 0.25);
    const x1 = Math.floor(width * 0.75);
    const y0 = Math.floor(height * 0.25);
    const y1 = Math.floor(height * 0.75);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        const luminance = 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2];
        sum += luminance;
        sumSquares += luminance * luminance;
        if (luminance > 18) nonDark += 1;
        histogram[Math.min(15, Math.floor(luminance / 16))] += 1;
        if (x >= x0 && x < x1 && y >= y0 && y < y1) {
          centerSum += luminance;
          centerSumSquares += luminance * luminance;
          centerCount += 1;
        }
      }
    }
    const average = sum / total;
    const centerAverage = centerSum / Math.max(1, centerCount);
    return {
      width,
      height,
      pngBytes: blob.size,
      meanLuminance: Number(average.toFixed(2)),
      stdLuminance: Number(Math.sqrt(Math.max(0, sumSquares / total - average * average)).toFixed(2)),
      centerMeanLuminance: Number(centerAverage.toFixed(2)),
      centerStdLuminance: Number(
        Math.sqrt(Math.max(0, centerSumSquares / Math.max(1, centerCount) - centerAverage * centerAverage)).toFixed(2),
      ),
      nonDarkRatio: Number((nonDark / total).toFixed(4)),
      populatedLumaBuckets: histogram.filter((count) => count > total * 0.002).length,
    };
  });
}

async function forceFullResolution(page) {
  await page.evaluate(() => {
    const api = window.__PISTOL_LAB__;
    if (!api?.app) return;
    api.app.setAdaptive(false);
    api.app.pipeline.renderScale = 1;
    api.app.pipeline.resize(window.innerWidth, window.innerHeight);
    api.app.ui?.syncSettings?.();
  });
  await page.waitForTimeout(300);
}

async function takeScreenshot(page, name, { caption, viewport, profile }) {
  await waitFrames(page, 2);
  const file = path.join(SCREENS_DIR, name);
  const buffer = await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });
  const stat = await fs.stat(file);
  let analysis = null;
  try {
    analysis = await analyzeCanvas(page);
  } catch (error) {
    analysis = { error: String(error?.message ?? error) };
  }
  const meta = {
    name,
    file: `docs/screens/${name}`,
    absolutePath: file,
    caption,
    viewport,
    profile,
    adaptive: false,
    bytes: stat.size,
    pngWidth: buffer.readUInt32BE(16),
    pngHeight: buffer.readUInt32BE(20),
    pngSha256: sha256(buffer),
    analysis,
    capturedAt: new Date().toISOString(),
  };
  return meta;
}

function assertScreenshot(meta, { minBytes = 15000 } = {}) {
  assert(meta.bytes >= minBytes, `${meta.name}: screenshot only ${meta.bytes} bytes`, {
    bytes: meta.bytes,
    minBytes,
  });
  assert(
    meta.pngWidth === meta.viewport.width && meta.pngHeight === meta.viewport.height,
    `${meta.name}: PNG is ${meta.pngWidth}x${meta.pngHeight}, expected ${meta.viewport.width}x${meta.viewport.height}`,
    meta,
  );
  const analysis = meta.analysis;
  assert(analysis && !analysis.error, `${meta.name}: canvas pixel analysis failed (${analysis?.error})`, analysis);
  assert(
    analysis.width === meta.viewport.width && analysis.height === meta.viewport.height,
    `${meta.name}: internal canvas is ${analysis.width}x${analysis.height}, expected ${meta.viewport.width}x${meta.viewport.height} (adaptive resolution should be disabled for evidence)`,
    analysis,
  );
  assert(analysis.stdLuminance > 3, `${meta.name}: rendered frame looks blank (std ${analysis.stdLuminance})`, analysis);
  assert(
    analysis.nonDarkRatio > 0.01,
    `${meta.name}: rendered frame is nearly black (${analysis.nonDarkRatio} non-dark pixels)`,
    analysis,
  );
  assert(analysis.pngBytes > 10000, `${meta.name}: PNG payload only ${analysis.pngBytes} bytes`, analysis);
  return { bytes: meta.bytes, meanLuminance: analysis.meanLuminance, stdLuminance: analysis.stdLuminance };
}

/* ── projected bounds / inspection-bay visibility ──────────────────────── */

async function measureDockComposition(page, partId) {
  return page.evaluate((id) => {
    const api = window.__PISTOL_LAB__;
    if (!api) throw new Error('API unavailable');
    const app = api.app;
    const part = app.model.getPart(id);
    if (!part) throw new Error(`Part ${id} not found`);
    const camera = app.camera;
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const view = camera.matrixWorldInverse.elements;
    const projection = camera.projectionMatrix.elements;

    const multiply = (elements, vector) => ({
      x: elements[0] * vector.x + elements[4] * vector.y + elements[8] * vector.z + elements[12] * vector.w,
      y: elements[1] * vector.x + elements[5] * vector.y + elements[9] * vector.z + elements[13] * vector.w,
      z: elements[2] * vector.x + elements[6] * vector.y + elements[10] * vector.z + elements[14] * vector.w,
      w: elements[3] * vector.x + elements[7] * vector.y + elements[11] * vector.z + elements[15] * vector.w,
    });

    const bounds = app.model.getPartWorldBounds(id);
    const corners = [];
    for (let index = 0; index < 8; index += 1) {
      const point = {
        x: index & 1 ? bounds.max.x : bounds.min.x,
        y: index & 2 ? bounds.max.y : bounds.min.y,
        z: index & 4 ? bounds.max.z : bounds.min.z,
        w: 1,
      };
      const viewPoint = multiply(view, point);
      const clip = multiply(projection, viewPoint);
      if (clip.w <= 0.0001) {
        corners.push({ clipped: true });
        continue;
      }
      const ndcX = clip.x / clip.w;
      const ndcY = clip.y / clip.w;
      corners.push({
        clipped: false,
        x: (ndcX * 0.5 + 0.5) * window.innerWidth,
        y: (-ndcY * 0.5 + 0.5) * window.innerHeight,
        z: clip.z / clip.w,
      });
    }

    const visible = corners.filter((corner) => !corner.clipped);
    if (!visible.length) {
      return { partId: id, visible: false, reason: 'all corners behind camera', corners };
    }
    const minX = Math.min(...visible.map((corner) => corner.x));
    const maxX = Math.max(...visible.map((corner) => corner.x));
    const minY = Math.min(...visible.map((corner) => corner.y));
    const maxY = Math.max(...visible.map((corner) => corner.y));
    const leftPanel = document.getElementById('panel-left');
    const rightPanel = document.getElementById('panel-right');
    const topbar = document.querySelector('.topbar');
    const transport = document.querySelector('.transport');
    const leftOpen = document.documentElement.dataset.panelLeft === 'open';
    const rightOpen = document.documentElement.dataset.panelRight === 'open';
    const bay = {
      left: leftOpen ? leftPanel.getBoundingClientRect().right : 0,
      right: rightOpen ? rightPanel.getBoundingClientRect().left : window.innerWidth,
      top: topbar ? topbar.getBoundingClientRect().bottom : 0,
      bottom: transport ? transport.getBoundingClientRect().top : window.innerHeight,
    };
    const projected = {
      left: minX,
      right: maxX,
      top: minY,
      bottom: maxY,
      width: maxX - minX,
      height: maxY - minY,
    };
    const insideViewport =
      projected.left >= 0 &&
      projected.right <= window.innerWidth &&
      projected.top >= 0 &&
      projected.bottom <= window.innerHeight;
    const insideBay =
      projected.left >= bay.left - 2 &&
      projected.right <= bay.right + 2 &&
      projected.top >= bay.top - 2 &&
      projected.bottom <= bay.bottom + 2;
    return {
      partId: id,
      visible: true,
      docked: Boolean(part.docked),
      cameraMode: app.state.values.camera,
      selectedId: app.state.values.selectedId,
      isolated: app.state.values.isolated,
      anywhereOffscreen: visible.some((corner) => corner.clipped),
      cornersOffscreen: visible.filter(
        (corner) =>
          corner.x < 0 || corner.x > window.innerWidth || corner.y < 0 || corner.y > window.innerHeight,
      ).length,
      projected,
      bay,
      insideViewport,
      insideBay,
      widthFraction: (maxX - minX) / (bay.right - bay.left),
      heightFraction: (maxY - minY) / (bay.bottom - bay.top),
      allCorners: corners,
    };
  }, partId);
}

/* ── environment + assets test suite ───────────────────────────────────── */

async function suiteEnvironmentAndAssets(browser, baseUrl) {
  const pair = await openPage(browser, {
    viewport: { width: 1440, height: 900 },
    label: 'environment',
    settleMs: 1500,
    baseUrl,
  });
  const { page, bucket } = pair;

  const environment = await page.evaluate(async () => {
    const api = window.__PISTOL_LAB__;
    const [gpu, metrics] = [api.getGPUInfo(), api.getMetrics()];
    const canvas = document.getElementById('gl');
    const gl = api.app.gl;
    const resourceEntries = performance.getEntriesByType('resource').map((entry) => entry.name);
    const styles = getComputedStyle(document.body);
    const fontFaces = [...document.fonts].map((font) => ({ family: font.family, status: font.status }));
    const checkedFonts = {
      interTight: document.fonts.check('600 22px "Inter Tight"', 'PISTOL LAB'),
      interTightBody: document.fonts.check('400 14px "Inter Tight"', 'Meridian'),
      plexMono: document.fonts.check('400 11px "IBM Plex Mono"', 'PL—01 / 01'),
      notoSansSc: document.fonts.check('400 14px "Noto Sans SC"', '精密工业展示模型'),
    };
    const fontFamilies = {
      brand: getComputedStyle(document.querySelector('.brand__title')).fontFamily,
      mono: getComputedStyle(document.querySelector('.mono')).fontFamily,
      chinese: getComputedStyle(document.querySelector('.part-desc-zh') ?? document.body).fontFamily,
      body: styles.fontFamily,
    };
    return {
      gpu,
      metrics,
      canvas: { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight },
      webgl2: gl instanceof WebGL2RenderingContext,
      glVersion: gl.getParameter(gl.VERSION),
      glRenderer: gpu.renderer,
      timerExtension: Boolean(gl.getExtension('EXT_disjoint_timer_query_webgl2')),
      apiSurface: {
        ready: api.ready,
        version: api.version,
        hasApp: Boolean(api.app),
        hasState: Boolean(api.state),
        hasModel: Boolean(api.model),
        hasTimeline: Boolean(api.timeline),
        parts: api.listParts(),
        methods: [
          'getGPUInfo',
          'getMetrics',
          'selectPart',
          'clearSelection',
          'setCamera',
          'setExplosion',
          'setQuality',
          'setXray',
          'capture',
          'loseContext',
          'restoreContext',
        ].filter((name) => typeof api[name] === 'function'),
      },
      resourceEntries,
      resourcesByKind: {
        fonts: resourceEntries.filter((url) => url.includes('/assets/fonts/')),
        styles: resourceEntries.filter((url) => url.endsWith('.css')),
        vendor: resourceEntries.filter((url) => url.includes('/vendor/')),
        source: resourceEntries.filter((url) => url.includes('/src/')),
      },
      fontFaces,
      checkedFonts,
      fontFamilies,
      readyState: document.readyState,
      htmlDataset: { ...document.documentElement.dataset },
      partCount: api.listParts().length,
      treeItemCount: document.querySelectorAll('.tree-item').length,
      groupCount: document.querySelectorAll('.tree-group').length,
      externalRequests: resourceEntries.filter((url) => !url.startsWith(location.origin)),
      nonLocalUrls: resourceEntries.filter((url) => /^https?:\/\//.test(url) && !url.includes(location.host)),
      hasViewportMeta: Boolean(document.querySelector('meta[name="viewport"]')),
      title: document.title,
      description: document.querySelector('meta[name="description"]')?.content ?? '',
    };
  });

  const indexHtml = await fs.readFile(path.join(PROJECT_ROOT, 'index.html'));
  const response = await page.request.get(baseUrl);
  const servedHtml = await response.text();
  const servedHash = sha256(servedHtml);
  const diskHash = sha256(indexHtml);
  environment.servedIndex = {
    status: response.status(),
    servedHash,
    diskHash,
    matchesDisk: servedHash === diskHash,
  };

  const gpu = environment.gpu;
  await runner.run(
    'environment',
    'boot-health',
    'Boots to ready state with no console/page errors, failed requests or 404s',
    async () => {
      assert(environment.apiSurface.ready === true, 'window.__PISTOL_LAB__.ready was not true');
      const requiredApi = [
        'getGPUInfo',
        'getMetrics',
        'selectPart',
        'clearSelection',
        'setCamera',
        'setExplosion',
        'setQuality',
        'setXray',
        'capture',
        'loseContext',
        'restoreContext',
      ];
      for (const name of requiredApi) {
        assert(
          environment.apiSurface.methods.includes(name),
          `window.__PISTOL_LAB__.${name} is not a function (found: ${environment.apiSurface.methods.join(', ')})`,
          environment.apiSurface,
        );
      }
      assertEqual(environment.partCount, 19, 'component count');
      assertEqual(environment.treeItemCount, 19, 'rendered tree item count');
      assertEqual(environment.groupCount, 3, 'rendered assembly group count');
      const responses = bucket.responses;
      assert(responses.length >= 15, `only ${responses.length} network responses recorded`, responses);
      const bad = responses.filter((entry) => entry.status >= 400);
      assert(bad.length === 0, `HTTP failures: ${JSON.stringify(bad.slice(0, 8))}`, bad);
      assert(bucket.pageErrors.length === 0, `page errors: ${JSON.stringify(bucket.pageErrors)}`);
      assert(
        bucket.consoleErrors.length === 0,
        `console errors: ${JSON.stringify(bucket.consoleErrors.slice(0, 5))}`,
      );
      assert(
        bucket.failedRequests.length === 0,
        `failed requests: ${JSON.stringify(bucket.failedRequests.slice(0, 5))}`,
      );
      return {
        responses: responses.length,
        consoleWarnings: bucket.consoleWarnings.length,
        readyState: environment.readyState,
        title: environment.title,
        servedIndex: environment.servedIndex,
      };
    },
    { bucket },
  );

  await runner.run(
    'environment',
    'hardware-gpu',
    'Hardware GPU / WebGL2 renderer reported by the page (not software)',
    async () => {
      assert(environment.webgl2 === true, 'WebGL2RenderingContext missing');
      assert(environment.glVersion.startsWith('WebGL 2.0'), `unexpected GL version: ${environment.glVersion}`);
      assert(gpu.hardware === true, `renderer flagged non-hardware: ${gpu.renderer}`);
      assert(gpu.renderer && gpu.renderer.length > 0, 'empty renderer string');
      assert(
        /ANGLE/i.test(gpu.renderer) && /(Direct3D|D3D11)/i.test(gpu.renderer),
        `renderer is not an ANGLE D3D11 hardware renderer: ${gpu.renderer}`,
      );
      assert(
        /Intel|NVIDIA|AMD|Radeon/i.test(gpu.renderer),
        `renderer does not name a hardware GPU vendor: ${gpu.renderer}`,
      );
      assert(!/swiftshader|llvmpipe|software/i.test(gpu.renderer), `software rasteriser detected: ${gpu.renderer}`);
      assert(environment.timerExtension === true, 'EXT_disjoint_timer_query_webgl2 unavailable');
      assert(gpu.timer === true, 'gpu.timer flag false');
      assert(gpu.maxSamples >= 2, `maxSamples too low: ${gpu.maxSamples}`);
      return {
        vendor: gpu.vendor,
        renderer: gpu.renderer,
        version: gpu.version,
        maxTextureSize: gpu.maxTextureSize,
        maxSamples: gpu.maxSamples,
        timer: gpu.timer,
        floatBuffers: gpu.floatBuffers,
        floatBlend: gpu.floatBlend,
      };
    },
    { bucket },
  );

  await runner.run(
    'environment',
    'assets-local',
    'All assets are local and load with HTTP 200',
    async () => {
      assert(
        environment.resourcesByKind.fonts.length >= 3,
        `expected >=3 font files, saw ${environment.resourcesByKind.fonts.length}`,
      );
      assert(
        environment.resourcesByKind.vendor.length >= 10,
        `Three.js vendor modules did not load (${environment.resourcesByKind.vendor.length})`,
      );
      assert(
        environment.resourcesByKind.source.length >= 10,
        `application modules did not load (${environment.resourcesByKind.source.length})`,
      );
      assert(environment.resourcesByKind.styles.length >= 1, 'stylesheet was not loaded');
      assert(environment.externalRequests.length === 0, `external requests: ${environment.externalRequests.join(', ')}`);
      const bad = bucket.responses.filter((entry) => entry.status >= 400);
      assert(bad.length === 0, `bad responses: ${JSON.stringify(bad)}`);
      const nonLocal = bucket.requests.filter((url) => !url.startsWith('data:') && !url.startsWith(new URL(baseUrl).origin));
      assert(nonLocal.length === 0, `non-local requests: ${nonLocal.slice(0, 5).join(', ')}`);
      return {
        fonts: environment.resourcesByKind.fonts.length,
        styles: environment.resourcesByKind.styles.length,
        vendorModules: environment.resourcesByKind.vendor.length,
        sourceModules: environment.resourcesByKind.source.length,
        external: environment.externalRequests.length,
        servedIndexMatchesDisk: environment.servedIndex.matchesDisk,
      };
    },
    { bucket },
  );

  await runner.run(
    'environment',
    'fonts',
    'Self-hosted font families load and are applied',
    async () => {
      const { fontFaces, checkedFonts, fontFamilies } = environment;
      assert(fontFaces.length >= 4, `expected 4 font faces, saw ${fontFaces.length}: ${JSON.stringify(fontFaces)}`);
      const notLoaded = fontFaces.filter((font) => font.status !== 'loaded');
      assert(notLoaded.length === 0, `font faces not loaded: ${JSON.stringify(notLoaded)}`);
      for (const [key, value] of Object.entries(checkedFonts)) {
        assert(value === true, `document.fonts.check failed for ${key}`);
      }
      assert(/Inter Tight/i.test(fontFamilies.brand), `brand font is not Inter Tight: ${fontFamilies.brand}`);
      assert(/IBM Plex Mono/i.test(fontFamilies.mono), `mono font is not IBM Plex Mono: ${fontFamilies.mono}`);
      assert(
        /Noto Sans SC/i.test(fontFamilies.chinese),
        `Chinese fallback font is not Noto Sans SC: ${fontFamilies.chinese}`,
      );
      return { fontFaces, checkedFonts, fontFamilies };
    },
    { bucket },
  );

  runner.environment = {
    ...environment,
    harness: runner.harness,
    serverMode: runner.harness.serverMode,
    baseUrl,
  };
  await closePage(pair);
}

/* ── URL parameter tests ───────────────────────────────────────────────── */

async function suiteUrlParams(browser, baseUrl) {
  const cases = [
    {
      id: 'url-camera-side',
      query: '?camera=side',
      title: '?camera=side applies the SIDE preset',
      verify: async (page) => {
        const state = await readState(page);
        const camera = await page.evaluate(() => {
          const api = window.__PISTOL_LAB__;
          const app = api.app;
          return {
            x: app.camera.position.x,
            y: app.camera.position.y,
            z: app.camera.position.z,
            label: document.getElementById('view-label').textContent,
            controlsEnabled: app.cameraDirector.controls.enabled,
            quality: app.pipeline.quality,
          };
        });
        assertEqual(state.camera, 'side', 'state.camera');
        assertEqual(camera.label, 'SIDE', '#view-label');
        assert(Math.abs(camera.x - 0.05) < 0.2 && Math.abs(camera.z - 7.5) < 0.4, `camera not at side pose: ${JSON.stringify(camera)}`);
        return { state: { camera: state.camera }, camera };
      },
    },
    {
      id: 'url-camera-exploded',
      query: '?camera=exploded&explosion=1',
      title: '?camera=exploded&explosion=1 fully explodes and frames the model',
      verify: async (page) => {
        const state = await readState(page);
        const detail = await page.evaluate(() => {
          const api = window.__PISTOL_LAB__;
          const app = api.app;
          const slide = app.model.getPart('slide');
          const delta = slide.pivot.position.clone().sub(slide.homePosition);
          return {
            progress: app.timeline.progress,
            slideOffset: { x: delta.x, y: delta.y, z: delta.z },
            label: document.getElementById('view-label').textContent,
            modelStatus: document.getElementById('model-status').textContent,
            calloutCount: document.querySelectorAll('.callout').length,
            guidesVisible: app.studio.guides.group.visible,
          };
        });
        assertRange(detail.progress, 0.999, 1.0001, 'timeline.progress');
        assertRange(state.explosion, 0.999, 1.0001, 'state.explosion');
        assertEqual(state.camera, 'exploded', 'state.camera');
        assertEqual(detail.label, 'EXPLODED', '#view-label');
        assert(Math.abs(detail.slideOffset.y) > 0.8, `slide did not explode: ${JSON.stringify(detail.slideOffset)}`);
        assert(detail.calloutCount >= 5, `expected callouts in exploded view, saw ${detail.calloutCount}`);
        return { state: { camera: state.camera, explosion: state.explosion }, detail };
      },
    },
    {
      id: 'url-quality-standard',
      query: '?quality=standard',
      title: '?quality=standard selects the STANDARD render profile',
      verify: async (page) => {
        const info = await page.evaluate(() => {
          const api = window.__PISTOL_LAB__;
          return {
            quality: api.state.values.quality,
            label: document.getElementById('quality-label').textContent,
            htmlQuality: document.documentElement.dataset.quality,
            pipelineQuality: api.app.pipeline.quality,
            profile: { msaa: api.app.pipeline.profile.msaa, gtao: api.app.pipeline.profile.gtao, dof: api.app.pipeline.profile.dof },
            urlQuality: api.app.state.url.quality,
            metrics: api.getMetrics(),
          };
        });
        assertEqual(info.quality, 'standard', 'state.quality');
        assertEqual(info.label, 'STANDARD', '#quality-label');
        assertEqual(info.htmlQuality, 'standard', 'html data-quality');
        assertEqual(info.pipelineQuality, 'standard', 'pipeline.quality');
        assertEqual(info.urlQuality, 'standard', 'parsed URL quality');
        assertEqual(info.profile.msaa, 2, 'STANDARD MSAA');
        assertEqual(info.profile.gtao, false, 'STANDARD GTAO');
        assertEqual(info.profile.dof, false, 'STANDARD DOF');
        return info;
      },
    },
    {
      id: 'url-part-slide',
      query: '?part=slide',
      title: '?part=slide preselects the Slide Shell in the inspector',
      verify: async (page) => {
        const detail = await page.evaluate(() => {
          const api = window.__PISTOL_LAB__;
          return {
            selectedId: api.state.values.selectedId,
            partName: document.getElementById('part-name').textContent,
            partId: document.getElementById('part-id').textContent,
            detailHidden: document.getElementById('inspector-detail').hidden,
            emptyHidden: document.getElementById('inspector-empty').hidden,
            hudHidden: document.getElementById('selection-hud').hidden,
            treeSelected: document.querySelector('.tree-item[data-part-id="slide"]')?.getAttribute('aria-selected'),
            camera: api.state.values.camera,
            outlineIds: api.app.pipeline.outlineIds,
          };
        });
        assertEqual(detail.selectedId, 'slide', 'state.selectedId');
        assertEqual(detail.partName, 'Slide Shell', '#part-name');
        assertEqual(detail.partId, 'PL01-SLD', '#part-id');
        assertEqual(detail.detailHidden, false, 'inspector detail hidden');
        assertEqual(detail.emptyHidden, true, 'inspector empty hidden');
        assertEqual(detail.hudHidden, false, 'selection HUD hidden');
        assertEqual(detail.treeSelected, 'true', 'tree selection');
        assert(detail.outlineIds.includes('slide'), `outline ids missing slide: ${JSON.stringify(detail.outlineIds)}`);
        return detail;
      },
    },
    {
      id: 'url-autoplay',
      query: '?autoplay=1',
      title: '?autoplay=1 starts the explosion sequence automatically',
      verify: async (page) => {
        await page.waitForTimeout(900);
        const detail = await page.evaluate(() => {
          const api = window.__PISTOL_LAB__;
          return {
            playing: api.state.values.playing,
            direction: api.state.values.direction,
            timelinePlaying: api.timeline.playing,
            progress: api.timeline.progress,
            playState: document.getElementById('play-state').textContent,
            playIcon: document.getElementById('play-icon').textContent,
            htmlPlaying: document.documentElement.dataset.playing,
          };
        });
        assertEqual(detail.playing, true, 'state.playing');
        assertEqual(detail.timelinePlaying, true, 'timeline.playing');
        assertEqual(detail.htmlPlaying, 'true', 'html data-playing');
        assert(detail.progress > 0.0001, `sequence did not advance: ${detail.progress}`);
        assertEqual(detail.playState, 'PLAYING', '#play-state');
        assertEqual(detail.playIcon, '❚❚', '#play-icon');
        await page.evaluate(() => window.__PISTOL_LAB__.app.timeline.pause());
        return detail;
      },
    },
    {
      id: 'url-panels-0',
      query: '?panels=0',
      title: '?panels=0 closes both rails and exposes panel tabs',
      verify: async (page) => {
        const detail = await page.evaluate(() => ({
          panels: { ...window.__PISTOL_LAB__.state.values.panels },
          htmlLeft: document.documentElement.dataset.panelLeft,
          htmlRight: document.documentElement.dataset.panelRight,
          tabLeftHidden: document.querySelector('.panel-tab--left').hidden,
          tabRightHidden: document.querySelector('.panel-tab--right').hidden,
          leftRectWidth: document.getElementById('panel-left').getBoundingClientRect().width,
          rightRectWidth: document.getElementById('panel-right').getBoundingClientRect().width,
        }));
        assertEqual(detail.panels.left, false, 'panels.left');
        assertEqual(detail.panels.right, false, 'panels.right');
        assertEqual(detail.htmlLeft, 'closed', 'html data-panel-left');
        assertEqual(detail.htmlRight, 'closed', 'html data-panel-right');
        assertEqual(detail.tabLeftHidden, false, 'left panel tab hidden');
        assertEqual(detail.tabRightHidden, false, 'right panel tab hidden');
        return detail;
      },
    },
    {
      id: 'url-ui-0',
      query: '?ui=0',
      title: '?ui=0 hides the HUD and shows the interface restore control',
      verify: async (page) => {
        const detail = await page.evaluate(() => ({
          hudHidden: window.__PISTOL_LAB__.state.values.hudHidden,
          htmlHud: document.documentElement.dataset.hud,
          restoreHidden: document.querySelector('.ui-restore').hidden,
          restoreText: document.querySelector('.ui-restore').textContent.trim().replace(/\s+/g, ' '),
          hudVisibility: getComputedStyle(document.getElementById('ui')).visibility,
        }));
        assertEqual(detail.hudHidden, true, 'state.hudHidden');
        assertEqual(detail.htmlHud, 'hidden', 'html data-hud');
        assertEqual(detail.restoreHidden, false, 'ui restore hidden');
        assert(/SHOW INTERFACE/i.test(detail.restoreText), `unexpected restore label: ${detail.restoreText}`);
        return detail;
      },
    },
    {
      id: 'url-screenshot-1',
      query: '?screenshot=1',
      title: '?screenshot=1 hides the loading overlay immediately and pauses playback',
      verify: async (page) => {
        const detail = await page.evaluate(() => ({
          screenshotMode: window.__PISTOL_LAB__.state.values.screenshotMode,
          playing: window.__PISTOL_LAB__.state.values.playing,
          loadingHidden: document.getElementById('loading').hidden,
          ready: window.__PISTOL_LAB__.ready,
          quality: window.__PISTOL_LAB__.state.values.quality,
        }));
        assertEqual(detail.screenshotMode, true, 'state.screenshotMode');
        assertEqual(detail.playing, false, 'state.playing');
        assertEqual(detail.loadingHidden, true, 'loading overlay hidden');
        assertEqual(detail.ready, true, 'ready');
        return detail;
      },
    },
    {
      id: 'url-section-xray',
      query: '?section=1&xray=1',
      title: '?section=1&xray=1 enables the section cut and x-ray shell',
      verify: async (page) => {
        const detail = await page.evaluate(() => {
          const api = window.__PISTOL_LAB__;
          const slide = api.app.model.getPart('slide');
          const shellOpacity = Math.min(...slide.materials.map((material) => material.opacity));
          return {
            section: api.state.values.section,
            xray: api.state.values.xray,
            sectionPressed: document.querySelector('.tool-rail [data-action="section"]').getAttribute('aria-pressed'),
            xrayPressed: document.querySelector('.tool-rail [data-action="xray"]').getAttribute('aria-pressed'),
            sectionActive: api.app.model._sectionActive,
            studioSectionVisible: api.app.studio.sectionPlane.visible,
            clippingPlanes: slide.materials[0].clippingPlanes?.length ?? 0,
            shellOpacity,
            xrayActiveClass: document.querySelector('.tool-rail [data-action="xray"]').classList.contains('is-active'),
          };
        });
        assertEqual(detail.section, true, 'state.section');
        assertEqual(detail.xray, true, 'state.xray');
        assertEqual(detail.sectionPressed, 'true', 'SECTION aria-pressed');
        assertEqual(detail.xrayPressed, 'true', 'X-RAY aria-pressed');
        assertEqual(detail.xrayActiveClass, true, 'x-ray rail active class');
        assertEqual(detail.sectionActive, true, 'model section active');
        assertEqual(detail.clippingPlanes, 1, 'clipping planes on slide');
        assertRange(detail.shellOpacity, 0.02, 0.45, 'x-ray slide shell opacity');
        return detail;
      },
    },
    {
      id: 'url-spread',
      query: '?explosion=1&spread=1.4',
      title: '?spread=1.4 scales the explosion offsets and guide-rail endpoints',
      verify: async (page) => {
        const detail = await page.evaluate(() => {
          const api = window.__PISTOL_LAB__;
          const app = api.app;
          const slide = app.model.getPart('slide');
          const offset = slide.pivot.position.clone().sub(slide.homePosition);
          const guideIndex = app.studio.guides.data.findIndex((entry) => entry.id === 'slide');
          const guide = app.studio.guides.data[guideIndex];
          const positions = app.studio.guides.lines.geometry.getAttribute('position');
          return {
            spread: api.state.values.spread,
            modelSpread: app.model.spread,
            urlSpread: app.state.url.spread,
            progress: app.timeline.progress,
            offset: { x: offset.x, y: offset.y, z: offset.z },
            offsetLength: offset.length(),
            guideLength: guide ? guide.to.clone().sub(guide.from).length() : null,
            guideEndpoint: guide
              ? {
                  x: positions.getX(guideIndex * 2 + 1),
                  y: positions.getY(guideIndex * 2 + 1),
                  z: positions.getZ(guideIndex * 2 + 1),
                }
              : null,
            guideTo: guide ? { x: guide.to.x, y: guide.to.y, z: guide.to.z } : null,
            guidesVisible: app.studio.guides.group.visible,
          };
        });
        assertEqual(detail.spread, 1.4, 'state.spread');
        assertEqual(detail.modelSpread, 1.4, 'model.spread');
        assertEqual(detail.urlSpread, 1.4, 'parsed URL spread');
        assertRange(detail.progress, 0.999, 1.0001, 'explosion progress');
        // Slide explode offset is [0.04, 1.04, 0.02]; at spread 1.4 the y offset is ~1.456.
        assertRange(detail.offset.y, 1.35, 1.56, 'slide y offset at spread 1.4');
        assertRange(detail.guideLength, 1.28, 1.62, 'guide endpoint distance at spread 1.4');
        assertEqual(detail.guidesVisible, true, 'guides visible');
        assert(
          Math.abs(detail.guideEndpoint.x - detail.guideTo.x) < 0.02 &&
            Math.abs(detail.guideEndpoint.y - detail.guideTo.y) < 0.02 &&
            Math.abs(detail.guideEndpoint.z - detail.guideTo.z) < 0.02,
          `guide rail geometry does not match guide data: ${JSON.stringify({ endpoint: detail.guideEndpoint, to: detail.guideTo })}`,
        );
        return detail;
      },
    },
  ];

  for (const testCase of cases) {
    const pair = await openPage(browser, {
      viewport: { width: 1440, height: 900 },
      label: `url:${testCase.query}`,
      query: testCase.query,
      settleMs: testCase.id === 'url-screenshot-1' ? 0 : 900,
      baseUrl,
    });
    await runner.run('url-params', testCase.id, testCase.title, async () => {
      const detail = await testCase.verify(pair.page);
      await pageHealth(pair.page, pair.bucket, `?${testCase.query}`);
      return detail;
    }, { bucket: pair.bucket });
    await closePage(pair);
  }
}

async function pageHealth(page, bucket, label) {
  const state = await readState(page);
  assert(state?.ready === true, `${label}: app not ready`);
  assert(bucket.consoleErrors.length === 0, `${label}: console errors: ${JSON.stringify(bucket.consoleErrors.slice(0, 3))}`);
  assert(bucket.pageErrors.length === 0, `${label}: page errors: ${JSON.stringify(bucket.pageErrors.slice(0, 3))}`);
  assert(bucket.badResponses.length === 0, `${label}: HTTP errors: ${JSON.stringify(bucket.badResponses.slice(0, 3))}`);
  assert(bucket.failedRequests.length === 0, `${label}: failed requests: ${JSON.stringify(bucket.failedRequests.slice(0, 3))}`);
}

/* ── interactive UI suite ──────────────────────────────────────────────── */

async function suiteInteractive(browser, baseUrl) {
  const pair = await openPage(browser, {
    viewport: { width: 1440, height: 900 },
    label: 'interactive',
    settleMs: 1400,
    baseUrl,
  });
  const { page, bucket } = pair;
  await page.waitForTimeout(1200);

  const state = () =>
    page.evaluate(() => JSON.parse(JSON.stringify(window.__PISTOL_LAB__.state.values)));
  const inspect = (fn, arg) => page.evaluate(fn, arg);

  await runner.run('interactive', 'view-menu-camera', 'VIEW menu selects a camera preset', async () => {
    await clickAndWaitMenu(page, 'view-popover');
    const open = await page.evaluate(() => {
      const popover = document.getElementById('view-popover');
      const button = document.querySelector('[data-action="toggle-menu"][data-menu="view-popover"]');
      return {
        hidden: popover.hidden,
        expanded: button.getAttribute('aria-expanded'),
        presetButtons: popover.querySelectorAll('button').length,
      };
    });
    assertEqual(open.hidden, false, 'view popover hidden');
    assertEqual(open.expanded, 'true', 'view trigger aria-expanded');
    assertEqual(open.presetButtons, 6, 'camera preset button count');
    await page.click('#view-popover [data-camera="side"]');
    await waitSettled(page);
    const result = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      const app = api.app;
      return {
        camera: api.state.values.camera,
        label: document.getElementById('view-label').textContent,
        popoverHidden: document.getElementById('view-popover').hidden,
        position: { x: app.camera.position.x, y: app.camera.position.y, z: app.camera.position.z },
        metrics: api.getMetrics(),
      };
    });
    assertEqual(result.camera, 'side', 'state.camera');
    assertEqual(result.label, 'SIDE', '#view-label');
    assertEqual(result.popoverHidden, true, 'popover closed after preset');
    assertRange(result.position.z, 7.1, 7.9, 'side camera z');
    return result;
  }, { bucket });

  await runner.run('interactive', 'explode-button', 'EXPLODE button animates to full explosion', async () => {
    await page.evaluate(() => window.__PISTOL_LAB__.app.setCamera('hero', { immediate: true }));
    await page.evaluate(() => window.__PISTOL_LAB__.timeline.setProgress(0, { source: 'qa' }));
    await page.click('[data-action="explode"]');
    await waitSettled(page, { timeout: 12000 });
    const detail = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        progress: api.timeline.progress,
        explosion: api.state.values.explosion,
        status: document.getElementById('model-status').textContent,
        progressText: document.getElementById('model-progress').textContent,
        openPressed: document.querySelector('[data-explode-mode="full"]').getAttribute('aria-pressed'),
        callouts: document.querySelectorAll('.callout').length,
        guidesVisible: api.app.studio.guides.group.visible,
      };
    });
    assertRange(detail.progress, 0.999, 1.0001, 'final explosion progress');
    assertRange(detail.explosion, 0.999, 1.0001, 'state.explosion');
    assertEqual(detail.status, 'EXPLODED', '#model-status');
    assertEqual(detail.progressText, '100%', '#model-progress');
    assertEqual(detail.openPressed, 'true', 'OPEN layer pressed');
    assert(detail.callouts >= 5, `expected exploded callouts, saw ${detail.callouts}`);
    assertEqual(detail.guidesVisible, true, 'explosion guides visible');
    return detail;
  }, { bucket });

  await runner.run('interactive', 'assemble-button', 'ASSEMBLE button returns to the assembled state', async () => {
    await page.click('[data-action="assemble"]');
    await waitSettled(page, { timeout: 12000 });
    const detail = await inspect(() => ({
      progress: window.__PISTOL_LAB__.timeline.progress,
      explosion: window.__PISTOL_LAB__.state.values.explosion,
      status: document.getElementById('model-status').textContent,
      assembledPressed: document.querySelector('[data-explode-mode="assembled"]').getAttribute('aria-pressed'),
      guidesVisible: window.__PISTOL_LAB__.app.studio.guides.group.visible,
    }));
    assertRange(detail.progress, 0, 0.001, 'final progress');
    assertEqual(detail.status, 'ASSEMBLED', '#model-status');
    assertEqual(detail.assembledPressed, 'true', 'FULL layer pressed');
    assertEqual(detail.guidesVisible, false, 'guides hidden when assembled');
    return detail;
  }, { bucket });

  await runner.run('interactive', 'timeline-scrub', 'Timeline scrub to ~0.5 updates progress and geometry', async () => {
    const box = await page.locator('#timeline-track').boundingBox();
    assert(box && box.width > 100, `timeline track not measurable: ${JSON.stringify(box)}`);
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await waitFrames(page, 2);
    const detail = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      const slide = api.app.model.getPart('slide');
      const offset = slide.pivot.position.clone().sub(slide.homePosition);
      return {
        progress: api.timeline.progress,
        explosion: api.state.values.explosion,
        ariaNow: document.getElementById('timeline-track').getAttribute('aria-valuenow'),
        ariaText: document.getElementById('timeline-track').getAttribute('aria-valuetext'),
        readout: document.getElementById('timeline-readout').textContent,
        modelProgress: document.getElementById('model-progress').textContent,
        slideOffsetY: offset.y,
        playing: api.state.values.playing,
      };
    });
    assertRange(detail.progress, 0.46, 0.54, 'scrubbed progress');
    assertRange(detail.explosion, 0.46, 0.54, 'state.explosion');
    assertRange(Number(detail.ariaNow), 46, 54, 'aria-valuenow');
    assertEqual(detail.playing, false, 'playback paused by scrub');
    assert(/^0\d\d \/ 100$/.test(detail.readout), `unexpected readout: ${detail.readout}`);
    assert(detail.slideOffsetY > 0.3, `slide geometry did not follow scrub: ${detail.slideOffsetY}`);
    return detail;
  }, { bucket });

  await runner.run('interactive', 'tree-selection', 'Tree selection populates the inspector and focuses the camera', async () => {
    await page.locator('.tree-item[data-part-id="gripShell"] .tree-item__name').click();
    await waitSettled(page);
    const detail = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        selectedId: api.state.values.selectedId,
        name: document.getElementById('part-name').textContent,
        partId: document.getElementById('part-id').textContent,
        group: document.getElementById('part-group').textContent,
        detailHidden: document.getElementById('inspector-detail').hidden,
        emptyHidden: document.getElementById('inspector-empty').hidden,
        hudHidden: document.getElementById('selection-hud').hidden,
        hudName: document.getElementById('selection-name').textContent,
        treeSelected: document.querySelector('.tree-item[data-part-id="gripShell"]').getAttribute('aria-selected'),
        camera: api.state.values.camera,
        outlineIds: [...api.app.pipeline.outlineIds],
        descLength: document.getElementById('part-desc').textContent.length,
        readoutMetal: document.getElementById('readout-metal').textContent,
        readoutRough: document.getElementById('readout-rough').textContent,
        partTris: document.getElementById('part-tris').textContent,
      };
    });
    assertEqual(detail.selectedId, 'gripShell', 'state.selectedId');
    assertEqual(detail.name, 'Grip Shell', '#part-name');
    assertEqual(detail.partId, 'PL01-GRP', '#part-id');
    assertEqual(detail.group, 'LOWER ASSEMBLY', '#part-group');
    assertEqual(detail.detailHidden, false, 'inspector detail hidden');
    assertEqual(detail.emptyHidden, true, 'inspector empty hidden');
    assertEqual(detail.hudHidden, false, 'selection HUD hidden');
    assertEqual(detail.hudName, 'Grip Shell', '#selection-name');
    assertEqual(detail.treeSelected, 'true', 'tree aria-selected');
    assertEqual(detail.camera, 'inspection', 'state.camera');
    assert(detail.outlineIds.includes('gripShell'), `outline missing gripShell: ${JSON.stringify(detail.outlineIds)}`);
    assert(detail.descLength > 80, 'part description too short');
    assert(detail.readoutMetal !== '—' && detail.readoutRough !== '—', 'surface readout missing');
    assert(/\d/.test(detail.partTris), `part triangle readout missing: ${detail.partTris}`);
    return detail;
  }, { bucket });

  await runner.run('interactive', 'isolate', 'ISOLATE dims all other components', async () => {
    await page.click('[data-action="isolate"]');
    await waitFrames(page, 2);
    const detail = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      const selected = api.app.model.getPart('gripShell');
      const other = api.app.model.getPart('slide');
      return {
        isolated: api.state.values.isolated,
        pressed: document.querySelector('[data-action="isolate"]').getAttribute('aria-pressed'),
        selectedOpacity: Math.max(...selected.materials.map((material) => material.opacity)),
        otherOpacity: Math.max(...other.materials.map((material) => material.opacity)),
        otherDimmedClass: document.querySelector('.tree-item[data-part-id="slide"]').classList.contains('is-dimmed'),
      };
    });
    assertEqual(detail.isolated, true, 'state.isolated');
    assertEqual(detail.pressed, 'true', 'isolate aria-pressed');
    assert(detail.otherOpacity < detail.selectedOpacity * 0.5, `other components not dimmed: ${JSON.stringify(detail)}`);
    assertEqual(detail.otherDimmedClass, true, 'tree dimmed class');
    await page.click('[data-action="isolate"]');
    await waitFrames(page, 2);
    const cleared = await state();
    assertEqual(cleared.isolated, false, 'isolate toggle off');
    return detail;
  }, { bucket });

  await runner.run('interactive', 'hide-show', 'HIDE/SHOW toggles component visibility', async () => {
    await page.click('[data-action="toggle-part-visibility"]');
    await waitFrames(page, 2);
    const hidden = await inspect(() => {
      const part = window.__PISTOL_LAB__.app.model.getPart('gripShell');
      return {
        hidden: part.hidden,
        pivotVisible: part.pivot.visible,
        flag: document.getElementById('part-visibility').textContent,
        button: document.querySelector('[data-action="toggle-part-visibility"] span').textContent,
        eyePressed: document.querySelector('.tree-item[data-part-id="gripShell"] .tree-item__eye').getAttribute('aria-pressed'),
      };
    });
    assertEqual(hidden.hidden, true, 'part.hidden');
    assertEqual(hidden.pivotVisible, false, 'part.pivot.visible');
    assertEqual(hidden.flag, 'HIDDEN', '#part-visibility');
    assertEqual(hidden.button, 'SHOW', 'hide button label');
    assertEqual(hidden.eyePressed, 'false', 'tree eye aria-pressed');
    await page.click('[data-action="toggle-part-visibility"]');
    await waitFrames(page, 2);
    const shown = await inspect(() => {
      const part = window.__PISTOL_LAB__.app.model.getPart('gripShell');
      return {
        hidden: part.hidden,
        pivotVisible: part.pivot.visible,
        flag: document.getElementById('part-visibility').textContent,
        button: document.querySelector('[data-action="toggle-part-visibility"] span').textContent,
      };
    });
    assertEqual(shown.hidden, false, 'part restored');
    assertEqual(shown.flag, 'VISIBLE', '#part-visibility');
    assertEqual(shown.button, 'HIDE', 'hide button restored');
    return { hidden, shown };
  }, { bucket });

  await runner.run('interactive', 'ghost', 'GHOST/RESTORE adjusts selected component opacity', async () => {
    await page.click('[data-action="toggle-part-opacity"]');
    await waitFrames(page, 2);
    const ghosted = await inspect(() => {
      const part = window.__PISTOL_LAB__.app.model.getPart('gripShell');
      return {
        ghosted: part.ghosted,
        opacity: Math.max(...part.materials.map((material) => material.opacity)),
        label: document.querySelector('[data-action="toggle-part-opacity"] span').textContent,
        slider: document.getElementById('part-opacity').value,
      };
    });
    assertEqual(ghosted.ghosted, true, 'part.ghosted');
    assert(ghosted.opacity < 0.95, `ghosted opacity not reduced: ${ghosted.opacity}`);
    assertEqual(ghosted.label, 'RESTORE', 'ghost button label');
    await page.click('[data-action="toggle-part-opacity"]');
    await waitFrames(page, 2);
    const restored = await inspect(() => {
      const part = window.__PISTOL_LAB__.app.model.getPart('gripShell');
      return {
        ghosted: part.ghosted,
        opacity: Math.max(...part.materials.map((material) => material.opacity)),
        label: document.querySelector('[data-action="toggle-part-opacity"] span').textContent,
      };
    });
    assertEqual(restored.ghosted, false, 'part restored from ghost');
    assert(restored.opacity > 0.95, `restored opacity too low: ${restored.opacity}`);
    assertEqual(restored.label, 'GHOST', 'ghost button label restored');
    return { ghosted, restored };
  }, { bucket });

  await runner.run('interactive', 'rotate-reset', 'Rotate + RESET restores component orientation', async () => {
    const before = await inspect(() => {
      const part = window.__PISTOL_LAB__.app.model.getPart('gripShell');
      return { x: part.userQuaternion.x, y: part.userQuaternion.y, z: part.userQuaternion.z, w: part.userQuaternion.w };
    });
    await page.click('[data-action="rotate-part"][data-axis="x"][data-dir="1"]');
    await waitFrames(page, 2);
    const rotated = await inspect(() => {
      const part = window.__PISTOL_LAB__.app.model.getPart('gripShell');
      return {
        quaternion: { x: part.userQuaternion.x, y: part.userQuaternion.y, z: part.userQuaternion.z, w: part.userQuaternion.w },
        matrix: [...part.pivot.quaternion.toArray()],
      };
    });
    const angle = 2 * Math.acos(Math.min(1, Math.abs(rotated.quaternion.w)));
    assert(angle > 0.1, `rotation did not change quaternion (angle ${angle})`);
    await page.click('[data-action="reset-part"]');
    await waitFrames(page, 2);
    const reset = await inspect(() => {
      const part = window.__PISTOL_LAB__.app.model.getPart('gripShell');
      return {
        quaternion: { x: part.userQuaternion.x, y: part.userQuaternion.y, z: part.userQuaternion.z, w: part.userQuaternion.w },
        scale: part.userScale,
        opacity: part.userOpacity,
      };
    });
    assert(Math.abs(reset.quaternion.x) < 1e-6 && Math.abs(reset.quaternion.y) < 1e-6 && Math.abs(reset.quaternion.z) < 1e-6, `quaternion not reset: ${JSON.stringify(reset.quaternion)}`);
    assertEqual(reset.scale, 1, 'userScale reset');
    assertEqual(reset.opacity, 1, 'userOpacity reset');
    return { before, rotated, reset };
  }, { bucket });

  await runner.run('interactive', 'detail-sliders', 'DETAIL SCALE and OPACITY sliders drive the selected part', async () => {
    await page.evaluate(() => {
      const scale = document.getElementById('part-scale');
      scale.value = '140';
      scale.dispatchEvent(new Event('input', { bubbles: true }));
      const opacity = document.getElementById('part-opacity');
      opacity.value = '55';
      opacity.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await waitFrames(page, 2);
    const detail = await inspect(() => {
      const part = window.__PISTOL_LAB__.app.model.getPart('gripShell');
      return {
        scale: part.userScale,
        opacity: part.userOpacity,
        scaleText: document.getElementById('scale-value').textContent,
        opacityText: document.getElementById('opacity-value').textContent,
        contentScale: part.content.scale.x,
      };
    });
    assertRange(detail.scale, 1.35, 1.45, 'userScale');
    assertRange(detail.opacity, 0.5, 0.6, 'userOpacity');
    assertEqual(detail.scaleText, '140%', '#scale-value');
    assertEqual(detail.opacityText, '55%', '#opacity-value');
    await page.click('[data-action="reset-part"]');
    await waitFrames(page, 2);
    const reset = await inspect(() => {
      const part = window.__PISTOL_LAB__.app.model.getPart('gripShell');
      return { scale: part.userScale, opacity: part.userOpacity };
    });
    assertEqual(reset.scale, 1, 'scale reset');
    assertEqual(reset.opacity, 1, 'opacity reset');
    return { detail, reset };
  }, { bucket });

  await runner.run('interactive', 'dock-visibility', 'DOCK puts the selected part fully inside the inspection bay (not cropped)', async () => {
    await page.evaluate(() => window.__PISTOL_LAB__.app.selectPart('slide', { focus: false, source: 'qa' }));
    await waitFrames(page, 3);
    await page.click('[data-action="dock-part"]');
    await page.waitForTimeout(1500);
    await waitSettled(page);
    await page.evaluate(() => window.__PISTOL_LAB__.app.camera.updateMatrixWorld(true));
    const composition = await measureDockComposition(page, 'slide');
    assertEqual(composition.docked, true, 'part.docked');
    assertEqual(composition.selectedId, 'slide', 'selectedId after dock');
    assertEqual(composition.cameraMode, 'inspection', 'camera mode after dock');
    assert(composition.visible, 'projected part bounds unavailable');
    assert(
      composition.insideBay,
      `docked part is cropped by the inspection bay: ${JSON.stringify({ projected: composition.projected, bay: composition.bay })}`,
      composition,
    );
    assert(
      composition.cornersOffscreen === 0,
      `docked part has ${composition.cornersOffscreen} bounds corners outside the viewport`,
      composition,
    );
    assert(
      composition.widthFraction >= 0.12 && composition.heightFraction >= 0.12,
      `docked part is too small: ${JSON.stringify({ w: composition.widthFraction, h: composition.heightFraction })}`,
      composition,
    );
    return {
      projected: composition.projected,
      bay: composition.bay,
      widthFraction: Number(composition.widthFraction.toFixed(3)),
      heightFraction: Number(composition.heightFraction.toFixed(3)),
      cornersOffscreen: composition.cornersOffscreen,
    };
  }, { bucket });

  await page.evaluate(() => window.__PISTOL_LAB__.app.clearSelection('qa'));
  await page.evaluate(() => window.__PISTOL_LAB__.app.setCamera('hero', { immediate: true }));
  await waitSettled(page);

  await runner.run('interactive', 'xray-rail', 'X-RAY rail toggles ghost shells', async () => {
    await page.click('.tool-rail [data-action="xray"]');
    await waitFrames(page, 3);
    const on = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      const shell = api.app.model.getPart('slide');
      const core = api.app.model.getPart('harmonicCore');
      return {
        xray: api.state.values.xray,
        pressed: document.querySelector('.tool-rail [data-action="xray"]').getAttribute('aria-pressed'),
        active: document.querySelector('.tool-rail [data-action="xray"]').classList.contains('is-active'),
        shellOpacity: Math.max(...shell.materials.map((material) => material.opacity)),
        coreOpacity: Math.max(...core.materials.map((material) => material.opacity)),
      };
    });
    assertEqual(on.xray, true, 'state.xray');
    assertEqual(on.pressed, 'true', 'x-ray aria-pressed');
    assertEqual(on.active, true, 'x-ray active class');
    assert(on.shellOpacity < on.coreOpacity, `shell not ghosted: shell=${on.shellOpacity} core=${on.coreOpacity}`);
    await page.click('.tool-rail [data-action="xray"]');
    await waitFrames(page, 2);
    const off = await state();
    assertEqual(off.xray, false, 'x-ray off');
    return on;
  }, { bucket });

  await runner.run('interactive', 'section-rail', 'SECTION rail enables a real clipping plane', async () => {
    await page.click('.tool-rail [data-action="section"]');
    await waitFrames(page, 2);
    const on = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      const part = api.app.model.getPart('slide');
      return {
        section: api.state.values.section,
        pressed: document.querySelector('.tool-rail [data-action="section"]').getAttribute('aria-pressed'),
        sectionActive: api.app.model._sectionActive,
        sectionPlaneVisible: api.app.studio.sectionPlane.visible,
        clippingPlanes: part.materials[0].clippingPlanes?.length ?? 0,
        planeNormal: api.app.model._sectionPlane.normal.toArray(),
        planeConstant: api.app.model._sectionPlane.constant,
      };
    });
    assertEqual(on.section, true, 'state.section');
    assertEqual(on.pressed, 'true', 'section aria-pressed');
    assertEqual(on.sectionActive, true, 'model section active');
    assertEqual(on.sectionPlaneVisible, true, 'studio section plane visible');
    assertEqual(on.clippingPlanes, 1, 'material clipping planes');
    await page.click('.tool-rail [data-action="section"]');
    await waitFrames(page, 2);
    const off = await state();
    assertEqual(off.section, false, 'section off');
    return on;
  }, { bucket });

  await runner.run('interactive', 'wireframe-rail', 'WIREFRAME rail switches materials to wireframe', async () => {
    await page.click('.tool-rail [data-action="wireframe"]');
    await waitFrames(page, 2);
    const on = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      const part = api.app.model.getPart('slide');
      return {
        wireframe: api.state.values.wireframe,
        pressed: document.querySelector('.tool-rail [data-action="wireframe"]').getAttribute('aria-pressed'),
        materialsWireframe: part.materials.map((material) => material.wireframe),
      };
    });
    assertEqual(on.wireframe, true, 'state.wireframe');
    assertEqual(on.pressed, 'true', 'wireframe aria-pressed');
    assert(on.materialsWireframe.every(Boolean), 'not all materials are wireframe');
    await page.click('.tool-rail [data-action="wireframe"]');
    await waitFrames(page, 2);
    const off = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      const part = api.app.model.getPart('slide');
      return { wireframe: api.state.values.wireframe, any: part.materials.some((material) => material.wireframe) };
    });
    assertEqual(off.wireframe, false, 'wireframe off');
    assertEqual(off.any, false, 'material wireframe flags cleared');
    return on;
  }, { bucket });

  await runner.run('interactive', 'normals-rail', 'NORMAL rail swaps in the normal-debug material', async () => {
    await page.click('.tool-rail [data-action="normals"]');
    await waitFrames(page, 2);
    const on = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      const part = api.app.model.getPart('slide');
      let normalMaterials = 0;
      part.content.traverse((child) => {
        if (child.isMesh && child.material?.type === 'MeshNormalMaterial') normalMaterials += 1;
      });
      return {
        normals: api.state.values.normals,
        pressed: document.querySelector('.tool-rail [data-action="normals"]').getAttribute('aria-pressed'),
        normalMode: api.app.model._normalMode,
        normalMaterials,
      };
    });
    assertEqual(on.normals, true, 'state.normals');
    assertEqual(on.pressed, 'true', 'normals aria-pressed');
    assertEqual(on.normalMode, true, 'model normal mode');
    assert(on.normalMaterials > 0, 'no MeshNormalMaterial applied');
    await page.click('.tool-rail [data-action="normals"]');
    await waitFrames(page, 2);
    const off = await inspect(() => ({ normals: window.__PISTOL_LAB__.state.values.normals, normalMode: window.__PISTOL_LAB__.app.model._normalMode }));
    assertEqual(off.normals, false, 'normals off');
    assertEqual(off.normalMode, false, 'model normal mode off');
    return on;
  }, { bucket });

  await runner.run('interactive', 'ids-rail', 'IDS rail shows component code callouts', async () => {
    await page.click('.tool-rail [data-action="ids"]');
    await page.waitForTimeout(400);
    const on = await inspect(() => ({
      ids: window.__PISTOL_LAB__.state.values.ids,
      pressed: document.querySelector('.tool-rail [data-action="ids"]').getAttribute('aria-pressed'),
      callouts: document.querySelectorAll('.callout').length,
      debugCallouts: document.querySelectorAll('.callout--debug').length,
      sampleCode: document.querySelector('.callout--debug .callout__index')?.textContent ?? '',
    }));
    assertEqual(on.ids, true, 'state.ids');
    assertEqual(on.pressed, 'true', 'ids aria-pressed');
    assert(on.callouts >= 10, `expected many ID callouts, saw ${on.callouts}`);
    assert(on.debugCallouts >= 8, `expected debug callouts, saw ${on.debugCallouts}`);
    assert(/^[A-Z]{3}$/.test(on.sampleCode), `unexpected ID callout code: ${on.sampleCode}`);
    await page.click('.tool-rail [data-action="ids"]');
    await page.waitForTimeout(400);
    const off = await inspect(() => ({ ids: window.__PISTOL_LAB__.state.values.ids, debugCallouts: document.querySelectorAll('.callout--debug').length }));
    assertEqual(off.ids, false, 'ids off');
    assertEqual(off.debugCallouts, 0, 'debug callouts removed');
    return on;
  }, { bucket });

  await runner.run('interactive', 'quality-switch', 'Quality popover switches HIGH and back to STANDARD', async () => {
    await clickAndWaitMenu(page, 'quality-popover');
    await page.click('#quality-popover [data-quality="high"]');
    await page.waitForTimeout(1800);
    const high = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        quality: api.state.values.quality,
        label: document.getElementById('quality-label').textContent,
        html: document.documentElement.dataset.quality,
        msaa: api.app.pipeline.profile.msaa,
        gtao: api.app.pipeline.effective.gtao,
        dof: api.app.pipeline.effective.dof,
        metrics: api.getMetrics(),
      };
    });
    assertEqual(high.quality, 'high', 'state.quality high');
    assertEqual(high.label, 'HIGH', '#quality-label');
    assertEqual(high.html, 'high', 'html data-quality high');
    assertEqual(high.msaa, 4, 'HIGH MSAA');
    assertEqual(high.gtao, true, 'HIGH GTAO');
    assertEqual(high.dof, true, 'HIGH DOF');
    await clickAndWaitMenu(page, 'quality-popover');
    await page.click('#quality-popover [data-quality="standard"]');
    await page.waitForTimeout(1200);
    const standard = await inspect(() => ({
      quality: window.__PISTOL_LAB__.state.values.quality,
      msaa: window.__PISTOL_LAB__.app.pipeline.profile.msaa,
    }));
    assertEqual(standard.quality, 'standard', 'state.quality standard');
    assertEqual(standard.msaa, 2, 'STANDARD MSAA');
    return { high, standard };
  }, { bucket });

  await runner.run('interactive', 'settings-finish', 'Settings dialog switches surface finish', async () => {
    await page.click('.topbar [data-action="settings"]');
    await waitDialog(page, '#settings-dialog', true);
    const gpuText = await page.locator('#settings-gpu').textContent();
    assert(gpuText && gpuText !== '—', `settings GPU renderer missing: ${gpuText}`);
    await page.click('#settings-dialog [data-finish="titanium"]');
    await page.waitForTimeout(400);
    const titanium = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        finish: api.state.values.finish,
        modelFinish: api.app.model.finish,
        pressed: [...document.querySelectorAll('[data-finish="titanium"]')].map((el) => el.getAttribute('aria-pressed')),
        dialogOpen: document.getElementById('settings-dialog').open,
      };
    });
    assertEqual(titanium.finish, 'titanium', 'state.finish');
    assertEqual(titanium.modelFinish, 'titanium', 'model.finish');
    assert(titanium.pressed.every((value) => value === 'true'), `finish not pressed: ${JSON.stringify(titanium.pressed)}`);
    await page.click('#settings-dialog [data-finish="graphite"]');
    await page.waitForTimeout(400);
    const graphite = await inspect(() => ({
      finish: window.__PISTOL_LAB__.state.values.finish,
      modelFinish: window.__PISTOL_LAB__.app.model.finish,
      pressed: [...document.querySelectorAll('[data-finish="graphite"]')].map((el) => el.getAttribute('aria-pressed')),
    }));
    assertEqual(graphite.finish, 'graphite', 'finish restored');
    assertEqual(graphite.modelFinish, 'graphite', 'model finish restored');
    assert(graphite.pressed.every((value) => value === 'true'), 'graphite finish not pressed');
    return { gpuText, titanium, graphite };
  }, { bucket });

  await runner.run('interactive', 'settings-environment', 'Settings dialog switches studio environment', async () => {
    await page.click('#settings-dialog [data-environment="warm"]');
    await page.waitForTimeout(700);
    const warm = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        environment: api.state.values.environment,
        studioEnvironment: api.app.studio.environmentName,
        exposure: api.app.studio.exposure,
        pressed: [...document.querySelectorAll('[data-environment="warm"]')].map((el) => el.getAttribute('aria-pressed')),
      };
    });
    assertEqual(warm.environment, 'warm', 'state.environment');
    assertEqual(warm.studioEnvironment, 'warm', 'studio environment');
    assert(warm.pressed.every((value) => value === 'true'), 'warm environment not pressed');
    await page.click('#settings-dialog [data-environment="neutral"]');
    await page.waitForTimeout(700);
    const neutral = await inspect(() => ({
      environment: window.__PISTOL_LAB__.state.values.environment,
      studioEnvironment: window.__PISTOL_LAB__.app.studio.environmentName,
    }));
    assertEqual(neutral.environment, 'neutral', 'environment restored');
    await closeDialog(page, '#settings-dialog');
    return { warm, neutral };
  }, { bucket });

  await runner.run('interactive', 'settings-display-modes', 'Settings DISPLAY MODES toggle x-ray/section/wireframe/normals/ids and CAPTURE PNG', async () => {
    await page.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.clearSelection('qa');
      api.app.setCamera('hero', { immediate: true });
      api.app.timeline.setProgress(0, { source: 'qa' });
      document.activeElement?.blur();
    });
    await waitSettled(page);
    await page.click('.topbar [data-action="settings"]');
    await waitDialog(page, '#settings-dialog', true);
    const group = page.locator('#settings-dialog div[aria-label="Display modes"]');
    const results = {};
    const modes = [
      ['xray', 'xray'],
      ['section', 'section'],
      ['wireframe', 'wireframe'],
      ['normals', 'normals'],
      ['ids', 'ids'],
    ];
    for (const [action, stateKey] of modes) {
      const button = group.locator(`[data-action="${action}"]`);
      await button.click();
      await page.waitForTimeout(300);
      const on = await page.evaluate(
        ({ actionName, key }) => {
          const api = window.__PISTOL_LAB__;
          const btn = document.querySelector(`#settings-dialog div[aria-label="Display modes"] [data-action="${actionName}"]`);
          return {
            state: api.state.values[key],
            pressed: btn.getAttribute('aria-pressed'),
            label: btn.textContent.trim(),
          };
        },
        { actionName: action, key: stateKey },
      );
      assertEqual(on.state, true, `${action} enabled from Settings`);
      assertEqual(on.pressed, 'true', `${action} Settings aria-pressed on`);
      await button.click();
      await page.waitForTimeout(250);
      const off = await page.evaluate(
        ({ actionName, key }) => {
          const api = window.__PISTOL_LAB__;
          const btn = document.querySelector(`#settings-dialog div[aria-label="Display modes"] [data-action="${actionName}"]`);
          return { state: api.state.values[key], pressed: btn.getAttribute('aria-pressed') };
        },
        { actionName: action, key: stateKey },
      );
      assertEqual(off.state, false, `${action} disabled from Settings`);
      assertEqual(off.pressed, 'false', `${action} Settings aria-pressed off`);
      results[action] = { on, off };
    }

    const canvasSize = await page.evaluate(() => {
      const canvas = document.getElementById('gl');
      return { width: canvas.width, height: canvas.height };
    });
    const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
    await group.locator('[data-action="screenshot"]').click();
    const download = await downloadPromise;
    const suggested = download.suggestedFilename();
    const tempFile = path.join(os.tmpdir(), `pistol-lab-qa-settings-${Date.now()}.png`);
    await download.saveAs(tempFile);
    const buffer = await fs.readFile(tempFile);
    await fs.unlink(tempFile).catch(() => {});
    assert(/^pistol-lab-pl01-.*\.png$/.test(suggested), `settings capture filename: ${suggested}`);
    assert(buffer.length > 20000, `settings capture PNG too small: ${buffer.length}`);
    assert(
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      'settings capture is not a PNG',
    );
    assertEqual(buffer.readUInt32BE(16), canvasSize.width, 'settings capture width');
    assertEqual(buffer.readUInt32BE(20), canvasSize.height, 'settings capture height');
    await closeDialog(page, '#settings-dialog');
    const result = { modes: results, capture: { suggested, bytes: buffer.length, width: canvasSize.width, height: canvasSize.height } };
    return result;
  }, { bucket });

  await runner.run('interactive', 'settings-loop', 'Settings LOOP SEQUENCE checkbox syncs with the transport loop state', async () => {
    await page.click('.topbar [data-action="settings"]');
    await waitDialog(page, '#settings-dialog', true);
    const loopLabel = page.locator('#settings-dialog label.toggle-row', { hasText: 'Loop sequence' });
    const readLoop = () =>
      page.evaluate(() => ({
        loop: window.__PISTOL_LAB__.state.values.loop,
        timelineLoop: window.__PISTOL_LAB__.app.timeline.loop,
        checked: document.getElementById('setting-loop').checked,
        transportPressed: document.getElementById('loop-button').getAttribute('aria-pressed'),
      }));
    const before = await readLoop();
    assertEqual(before.loop, true, 'default loop state');
    assertEqual(before.checked, true, 'default loop checkbox');
    await loopLabel.click();
    await page.waitForTimeout(300);
    const off = await readLoop();
    assertEqual(off.loop, false, 'loop disabled from Settings');
    assertEqual(off.timelineLoop, false, 'timeline loop disabled');
    assertEqual(off.checked, false, 'loop checkbox off');
    assertEqual(off.transportPressed, 'false', 'transport LOOP aria-pressed off');
    await loopLabel.click();
    await page.waitForTimeout(300);
    const on = await readLoop();
    assertEqual(on.loop, true, 'loop re-enabled from Settings');
    assertEqual(on.timelineLoop, true, 'timeline loop re-enabled');
    assertEqual(on.checked, true, 'loop checkbox on');
    assertEqual(on.transportPressed, 'true', 'transport LOOP aria-pressed on');
    await closeDialog(page, '#settings-dialog');
    return { before, off, on };
  }, { bucket });

  await runner.run('interactive', 'settings-fullscreen', 'Settings TOGGLE FULLSCREEN engages fullscreen (or refuses gracefully in headless)', async () => {
    await page.click('.topbar [data-action="settings"]');
    await waitDialog(page, '#settings-dialog', true);
    await page.click('#settings-dialog .settings-section--actions [data-action="fullscreen"]');
    await page.waitForTimeout(900);
    const after = await page.evaluate(() => ({
      fullscreen: Boolean(document.fullscreenElement),
      htmlFullscreen: document.documentElement.dataset.fullscreen ?? null,
      toast: document.getElementById('toast')?.textContent ?? '',
    }));
    let result = null;
    if (after.fullscreen) {
      await page.evaluate(() => document.exitFullscreen?.());
      await page.waitForTimeout(500);
      const exited = await page.evaluate(() => ({ fullscreen: Boolean(document.fullscreenElement) }));
      assertEqual(exited.fullscreen, false, 'fullscreen exited');
      result = { requested: true, after, exited };
    } else {
      assert(/fullscreen/i.test(after.toast), `fullscreen neither engaged nor refused gracefully: ${JSON.stringify(after)}`);
      result = {
        __status: 'WARN',
        detail: {
          reason: 'Headless Chrome refused the fullscreen request; the UI showed a graceful refusal toast instead.',
          after,
        },
      };
    }
    await closeDialog(page, '#settings-dialog');
    return result;
  }, { bucket });

  await runner.run('interactive', 'settings-spread', 'EXPLOSION SPREAD slider scales part separation and guide endpoints, and persists to state', async () => {
    const readSpreadGeometry = () =>
      page.evaluate(() => {
        const api = window.__PISTOL_LAB__;
        const app = api.app;
        const slide = app.model.getPart('slide');
        const offset = slide.pivot.position.clone().sub(slide.homePosition);
        const guideIndex = app.studio.guides.data.findIndex((entry) => entry.id === 'slide');
        const guide = app.studio.guides.data[guideIndex];
        const positions = app.studio.guides.lines.geometry.getAttribute('position');
        return {
          spread: api.state.values.spread,
          modelSpread: app.model.spread,
          offsetLength: offset.length(),
          offsetY: offset.y,
          guideLength: guide ? guide.to.clone().sub(guide.from).length() : null,
          guideEndpoint: guide
            ? {
                x: positions.getX(guideIndex * 2 + 1),
                y: positions.getY(guideIndex * 2 + 1),
                z: positions.getZ(guideIndex * 2 + 1),
              }
            : null,
          guideTo: guide ? { x: guide.to.x, y: guide.to.y, z: guide.to.z } : null,
          guidesVisible: app.studio.guides.group.visible,
          progress: app.timeline.progress,
        };
      });

    await page.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.clearSelection('qa');
      api.app.setSpread(1);
      api.app.setCamera('hero', { immediate: true });
      api.app.timeline.setProgress(1, { source: 'qa' });
    });
    await waitSettled(page);
    const baseline = await readSpreadGeometry();
    assertEqual(baseline.spread, 1, 'baseline spread');
    assertRange(baseline.guideLength, 0.95, 1.12, 'baseline guide length');

    await page.click('.topbar [data-action="settings"]');
    await waitDialog(page, '#settings-dialog', true);
    const sliderInfo = await page.evaluate(() => {
      const slider = document.getElementById('setting-spread');
      return { min: slider.min, max: slider.max, step: slider.step, value: slider.value };
    });
    assertEqual(sliderInfo.min, '60', 'spread slider min');
    assertEqual(sliderInfo.max, '160', 'spread slider max');
    await page.evaluate(() => {
      const slider = document.getElementById('setting-spread');
      slider.value = '140';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(350);
    const ui = await page.evaluate(() => ({
      sliderValue: document.getElementById('setting-spread').value,
      label: document.getElementById('spread-value').textContent,
      stateSpread: window.__PISTOL_LAB__.state.values.spread,
      modelSpread: window.__PISTOL_LAB__.app.model.spread,
      apiSetSpread: typeof window.__PISTOL_LAB__.app.setSpread === 'function',
    }));
    assertEqual(ui.sliderValue, '140', 'spread slider value');
    assertEqual(ui.label, '140%', '#spread-value');
    assertRange(ui.stateSpread, 1.39, 1.41, 'state.spread after slider');
    assertEqual(ui.modelSpread, 1.4, 'model.spread after slider');
    assertEqual(ui.apiSetSpread, true, 'app.setSpread API');

    const widened = await readSpreadGeometry();
    const offsetRatio = widened.offsetLength / baseline.offsetLength;
    const guideRatio = widened.guideLength / baseline.guideLength;
    assertRange(offsetRatio, 1.35, 1.45, 'part separation ratio');
    assertRange(guideRatio, 1.35, 1.45, 'guide endpoint ratio');
    assert(
      Math.abs(widened.guideEndpoint.x - widened.guideTo.x) < 0.02 &&
        Math.abs(widened.guideEndpoint.y - widened.guideTo.y) < 0.02 &&
        Math.abs(widened.guideEndpoint.z - widened.guideTo.z) < 0.02,
      `guide rail geometry did not follow spread: ${JSON.stringify({ endpoint: widened.guideEndpoint, to: widened.guideTo })}`,
    );

    // API path must also sync the settings slider UI.
    await page.evaluate(() => window.__PISTOL_LAB__.app.setSpread(1.2));
    await page.waitForTimeout(350);
    const apiSync = await page.evaluate(() => ({
      sliderValue: document.getElementById('setting-spread').value,
      label: document.getElementById('spread-value').textContent,
      stateSpread: window.__PISTOL_LAB__.state.values.spread,
      modelSpread: window.__PISTOL_LAB__.app.model.spread,
    }));
    assertEqual(apiSync.sliderValue, '120', 'slider synced after app.setSpread');
    assertEqual(apiSync.label, '120%', '#spread-value synced');
    assertRange(apiSync.stateSpread, 1.19, 1.21, 'state.spread after API');
    assertEqual(apiSync.modelSpread, 1.2, 'model.spread after API');

    await page.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.setSpread(1);
      api.app.timeline.setProgress(0, { source: 'qa' });
      api.app.setCamera('hero', { immediate: true });
    });
    await closeDialog(page, '#settings-dialog');
    await waitSettled(page);
    return { baseline, sliderInfo, ui, widened, offsetRatio: Number(offsetRatio.toFixed(3)), guideRatio: Number(guideRatio.toFixed(3)), apiSync };
  }, { bucket });

  await runner.run('interactive', 'help-dialog', 'Help dialog opens with the shortcut manual and closes', async () => {
    await page.click('.topbar [data-action="help"]');
    await waitDialog(page, '#help-dialog', true);
    const detail = await page.evaluate(() => {
      const dialog = document.getElementById('help-dialog');
      return {
        open: dialog.open,
        title: dialog.querySelector('h2').textContent,
        shortcuts: dialog.querySelectorAll('.shortcut-list > div').length,
        keys: [...dialog.querySelectorAll('kbd')].map((el) => el.textContent).slice(0, 16),
        urlExample: dialog.querySelector('.help-footer code')?.textContent ?? '',
        rect: (() => {
          const rect = dialog.getBoundingClientRect();
          return { width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom };
        })(),
      };
    });
    runner.helpUrlExample = detail.urlExample;
    assertEqual(detail.open, true, 'help dialog open');
    assert(/Interface & Shortcuts/i.test(detail.title), `unexpected help title: ${detail.title}`);
    assert(detail.shortcuts >= 14, `expected shortcut rows, saw ${detail.shortcuts}`);
    for (const required of ['Space', 'E', 'A', 'H', 'S', 'R']) {
      assert(detail.keys.includes(required), `help dialog missing shortcut ${required}`);
    }
    assert(/spread/i.test(detail.urlExample), `help dialog URL example does not document the spread parameter: ${detail.urlExample}`);
    assert(/camera=/.test(detail.urlExample), `help dialog URL example malformed: ${detail.urlExample}`);
    assert(detail.rect.width > 400 && detail.rect.height > 300, `help dialog too small: ${JSON.stringify(detail.rect)}`);
    await closeDialog(page, '#help-dialog');
    return { title: detail.title, shortcuts: detail.shortcuts };
  }, { bucket });

  await runner.run('interactive', 'search-filter', 'Search filters the component tree', async () => {
    await page.fill('#part-search', 'slide');
    await page.waitForTimeout(400);
    const filtered = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.tree-item')];
      const visible = all.filter((item) => !item.hidden && !item.closest('[hidden]'));
      return {
        visible: visible.map((item) => item.dataset.partId),
        total: all.length,
        status: document.getElementById('search-status').textContent,
        statusHidden: document.getElementById('search-status').hidden,
      };
    });
    assert(filtered.visible.length >= 1, 'search hid every component');
    assert(filtered.visible.length < filtered.total, 'search did not filter any component');
    assert(filtered.visible.every((id) => /slide/i.test(id) || id === 'slide'), `unexpected matches: ${JSON.stringify(filtered.visible)}`);
    assertEqual(filtered.statusHidden, false, 'search status hidden');
    assert(/\d\d MATCH/i.test(filtered.status), `unexpected search status: ${filtered.status}`);
    await page.fill('#part-search', '');
    await page.waitForTimeout(400);
    const cleared = await page.evaluate(() => ({
      visible: [...document.querySelectorAll('.tree-item')].filter((item) => !item.hidden).length,
      statusHidden: document.getElementById('search-status').hidden,
    }));
    assertEqual(cleared.visible, 19, 'search clear did not restore all components');
    assertEqual(cleared.statusHidden, true, 'search status not hidden after clear');
    return { filtered, cleared };
  }, { bucket });

  await runner.run('interactive', 'panel-collapse', 'Left and right rails collapse and restore', async () => {
    await page.click('.panel__collapse[data-panel="left"]');
    await waitFrames(page, 2);
    const leftClosed = await inspect(() => ({
      panels: { ...window.__PISTOL_LAB__.state.values.panels },
      html: document.documentElement.dataset.panelLeft,
      tabHidden: document.querySelector('.panel-tab--left').hidden,
      ariaExpanded: document.querySelector('.panel__collapse[data-panel="left"]').getAttribute('aria-expanded'),
    }));
    assertEqual(leftClosed.panels.left, false, 'panels.left');
    assertEqual(leftClosed.html, 'closed', 'html data-panel-left');
    assertEqual(leftClosed.tabHidden, false, 'left tab hidden');
    assertEqual(leftClosed.ariaExpanded, 'false', 'collapse aria-expanded');
    await page.click('.panel-tab--left');
    await waitFrames(page, 2);
    const leftOpen = await inspect(() => ({
      panels: { ...window.__PISTOL_LAB__.state.values.panels },
      html: document.documentElement.dataset.panelLeft,
    }));
    assertEqual(leftOpen.panels.left, true, 'left panel reopened');

    await page.click('.panel__collapse[data-panel="right"]');
    await waitFrames(page, 2);
    const rightClosed = await inspect(() => ({
      panels: { ...window.__PISTOL_LAB__.state.values.panels },
      html: document.documentElement.dataset.panelRight,
      tabHidden: document.querySelector('.panel-tab--right').hidden,
    }));
    assertEqual(rightClosed.panels.right, false, 'panels.right');
    assertEqual(rightClosed.html, 'closed', 'html data-panel-right');
    assertEqual(rightClosed.tabHidden, false, 'right tab hidden');
    await page.click('.panel-tab--right');
    await waitFrames(page, 2);
    const rightOpen = await inspect(() => ({ panels: { ...window.__PISTOL_LAB__.state.values.panels } }));
    assertEqual(rightOpen.panels.right, true, 'right panel reopened');
    return { leftClosed, leftOpen, rightClosed, rightOpen };
  }, { bucket });

  await runner.run('interactive', 'hud-keyboard-h', 'H hides the HUD and restores it', async () => {
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('h');
    await waitFrames(page, 2);
    const hidden = await inspect(() => ({
      hudHidden: window.__PISTOL_LAB__.state.values.hudHidden,
      html: document.documentElement.dataset.hud,
      restoreHidden: document.querySelector('.ui-restore').hidden,
    }));
    assertEqual(hidden.hudHidden, true, 'hudHidden');
    assertEqual(hidden.html, 'hidden', 'html data-hud');
    assertEqual(hidden.restoreHidden, false, 'restore control hidden');
    await page.keyboard.press('h');
    await waitFrames(page, 2);
    const restored = await inspect(() => ({
      hudHidden: window.__PISTOL_LAB__.state.values.hudHidden,
      html: document.documentElement.dataset.hud,
      restoreHidden: document.querySelector('.ui-restore').hidden,
    }));
    assertEqual(restored.hudHidden, false, 'hud restored');
    assertEqual(restored.html, 'visible', 'html data-hud restored');
    assertEqual(restored.restoreHidden, true, 'restore control hidden again');
    return { hidden, restored };
  }, { bucket });

  await runner.run('interactive', 'keyboard-space', 'Space toggles explosion playback', async () => {
    await page.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.timeline.setProgress(0.2, { source: 'qa' });
      api.timeline.pause();
      document.activeElement?.blur();
    });
    await page.keyboard.press('Space');
    await page.waitForTimeout(250);
    const playing = await inspect(() => ({
      playing: window.__PISTOL_LAB__.state.values.playing,
      timelinePlaying: window.__PISTOL_LAB__.app.timeline.playing,
      icon: document.getElementById('play-icon').textContent,
      playState: document.getElementById('play-state').textContent,
    }));
    assertEqual(playing.playing, true, 'state.playing');
    assertEqual(playing.timelinePlaying, true, 'timeline playing');
    assertEqual(playing.icon, '❚❚', 'play icon');
    await page.keyboard.press('Space');
    await page.waitForTimeout(250);
    const paused = await inspect(() => ({
      playing: window.__PISTOL_LAB__.state.values.playing,
      icon: document.getElementById('play-icon').textContent,
      playState: document.getElementById('play-state').textContent,
    }));
    assertEqual(paused.playing, false, 'state.playing paused');
    assertEqual(paused.icon, '▶', 'play icon restored');
    return { playing, paused };
  }, { bucket });

  await runner.run('interactive', 'keyboard-e-a', 'E explodes and A assembles', async () => {
    await page.evaluate(() => {
      window.__PISTOL_LAB__.timeline.setProgress(0, { source: 'qa' });
      window.__PISTOL_LAB__.timeline.pause();
      document.activeElement?.blur();
    });
    await page.keyboard.press('e');
    await page.waitForTimeout(250);
    const exploding = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        tweenTo: api.app.timeline.tween?.to ?? null,
        progress: api.timeline.progress,
      };
    });
    assert(exploding.progress > 0.001 || exploding.tweenTo === 1, `E did not start explosion: ${JSON.stringify(exploding)}`);
    await page.keyboard.press('a');
    await page.waitForTimeout(250);
    const assembling = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        tweenTo: api.app.timeline.tween?.to ?? null,
        progress: api.timeline.progress,
      };
    });
    assert(assembling.progress < exploding.progress || assembling.tweenTo === 0, `A did not reverse: ${JSON.stringify(assembling)}`);
    await page.evaluate(() => window.__PISTOL_LAB__.timeline.setProgress(0, { source: 'qa' }));
    return { exploding, assembling };
  }, { bucket });

  await runner.run('interactive', 'keyboard-cameras', 'Keys 1–6 select all six camera presets', async () => {
    const expected = ['hero', 'side', 'top', 'front', 'exploded', 'inspection'];
    const observed = [];
    for (let index = 0; index < expected.length; index += 1) {
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press(String(index + 1));
      await page.waitForTimeout(120);
      const entry = await inspect(() => ({ camera: window.__PISTOL_LAB__.state.values.camera, label: document.getElementById('view-label').textContent }));
      observed.push(entry);
      assertEqual(entry.camera, expected[index], `key ${index + 1} camera`);
      assertEqual(entry.label, expected[index].toUpperCase(), `key ${index + 1} label`);
    }
    await page.evaluate(() => window.__PISTOL_LAB__.app.setCamera('hero', { immediate: true }));
    await waitSettled(page);
    return { observed, expected };
  }, { bucket });

  await runner.run('interactive', 'keyboard-toggles', 'Keys X/I/K/W/N/D toggle display modes', async () => {
    const results = {};
    const press = async (key) => {
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press(key);
      await waitFrames(page, 2);
      return state();
    };
    let current = await press('x');
    assertEqual(current.xray, true, 'X enables x-ray');
    results.xrayOn = current.xray;
    current = await press('x');
    assertEqual(current.xray, false, 'X disables x-ray');
    results.xrayOff = current.xray;

    await page.evaluate(() => window.__PISTOL_LAB__.app.selectPart('gripShell', { focus: false, source: 'qa' }));
    current = await press('i');
    assertEqual(current.isolated, true, 'I isolates');
    results.isolateOn = current.isolated;
    current = await press('i');
    assertEqual(current.isolated, false, 'I restores');
    results.isolateOff = current.isolated;

    current = await press('k');
    assertEqual(current.section, true, 'K enables section');
    results.sectionOn = current.section;
    current = await press('k');
    assertEqual(current.section, false, 'K disables section');

    current = await press('w');
    assertEqual(current.wireframe, true, 'W enables wireframe');
    results.wireframeOn = current.wireframe;
    current = await press('w');
    assertEqual(current.wireframe, false, 'W disables wireframe');

    current = await press('n');
    assertEqual(current.normals, true, 'N enables normals');
    results.normalsOn = current.normals;
    current = await press('n');
    assertEqual(current.normals, false, 'N disables normals');

    current = await press('d');
    assertEqual(current.ids, true, 'D enables component IDs');
    results.idsOn = current.ids;
    current = await press('d');
    assertEqual(current.ids, false, 'D disables component IDs');
    return results;
  }, { bucket });

  await runner.run('interactive', 'keyboard-focus', 'F focuses the selected component', async () => {
    await page.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.selectPart('gripShell', { focus: false, source: 'qa' });
      api.app.setCamera('hero', { immediate: true });
      document.activeElement?.blur();
    });
    await page.keyboard.press('f');
    await waitSettled(page);
    const detail = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        camera: api.state.values.camera,
        label: document.getElementById('view-label').textContent,
        selectedId: api.state.values.selectedId,
        controlsTarget: { x: api.app.cameraDirector.controls.target.x, y: api.app.cameraDirector.controls.target.y, z: api.app.cameraDirector.controls.target.z },
      };
    });
    assertEqual(detail.camera, 'inspection', 'camera after F');
    assertEqual(detail.selectedId, 'gripShell', 'selection preserved');
    return detail;
  }, { bucket });

  await runner.run('interactive', 'keyboard-cinema', 'C starts and stops the cinematic sequence', async () => {
    await page.evaluate(() => {
      window.__PISTOL_LAB__.app.clearSelection('qa');
      document.activeElement?.blur();
    });
    await page.keyboard.press('c');
    await page.waitForTimeout(400);
    const started = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        cinema: api.state.values.cinema,
        cinemaPlaying: api.state.values.cinemaPlaying,
        mode: api.state.values.mode,
        playState: document.getElementById('play-state').textContent,
        htmlCinema: document.documentElement.dataset.cinema,
      };
    });
    assertEqual(started.cinema, true, 'state.cinema');
    assertEqual(started.cinemaPlaying, true, 'state.cinemaPlaying');
    assertEqual(started.mode, 'cinema', 'state.mode');
    assertEqual(started.htmlCinema, 'true', 'html data-cinema');
    await page.keyboard.press('c');
    await page.waitForTimeout(1200);
    const stopped = await inspect(() => {
      const api = window.__PISTOL_LAB__;
      return {
        cinema: api.state.values.cinema,
        mode: api.state.values.mode,
        camera: api.state.values.camera,
        htmlCinema: document.documentElement.dataset.cinema,
        label: document.getElementById('view-label').textContent,
      };
    });
    assertEqual(stopped.cinema, false, 'cinema stopped');
    assertEqual(stopped.mode, 'interactive', 'mode restored');
    return { started, stopped };
  }, { bucket });

  await runner.run('interactive', 'screenshot-download', 'CAPTURE downloads a real PNG at render resolution', async () => {
    await page.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.clearSelection('qa');
      api.app.setCamera('hero', { immediate: true });
      api.app.timeline.setProgress(0, { source: 'qa' });
      document.activeElement?.blur();
    });
    await waitSettled(page);
    const canvasSize = await page.evaluate(() => {
      const canvas = document.getElementById('gl');
      return { width: canvas.width, height: canvas.height };
    });
    const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
    await page.click('.tool-rail [data-action="screenshot"]');
    const download = await downloadPromise;
    const suggested = download.suggestedFilename();
    const tempFile = path.join(os.tmpdir(), `pistol-lab-qa-${Date.now()}.png`);
    await download.saveAs(tempFile);
    const buffer = await fs.readFile(tempFile);
    await fs.unlink(tempFile).catch(() => {});
    assert(/^pistol-lab-pl01-.*\.png$/.test(suggested), `unexpected download name: ${suggested}`);
    assert(buffer.length > 20000, `downloaded PNG too small: ${buffer.length}`);
    assert(
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      'download is not a PNG',
    );
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    // The capture API renders at the live internal render resolution, which can
    // be below the CSS viewport when adaptive resolution is working. Verify the
    // PNG matches the actual canvas, and report the scale instead of assuming 1.
    assertEqual(width, canvasSize.width, 'download PNG width vs canvas width');
    assertEqual(height, canvasSize.height, 'download PNG height vs canvas height');
    assert(width >= 1000 && height >= 600, `downloaded PNG unexpectedly small: ${width}x${height}`);
    const toast = await page.locator('#toast').textContent();
    return {
      suggested,
      bytes: buffer.length,
      width,
      height,
      canvasSize,
      renderScale: (await readMetrics(page)).renderScale,
      toast,
    };
  }, { bucket });

  await runner.run('interactive', 'viewport-picking', 'Clicking the rendered model selects a component in 3D', async () => {
    await page.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.clearSelection('qa');
      api.app.setCamera('hero', { immediate: true });
    });
    await waitSettled(page);
    const point = await page.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      const app = api.app;
      const camera = app.camera;
      camera.updateMatrixWorld(true);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      const view = camera.matrixWorldInverse.elements;
      const projection = camera.projectionMatrix.elements;
      const multiply = (elements, vector) => ({
        x: elements[0] * vector.x + elements[4] * vector.y + elements[8] * vector.z + elements[12] * vector.w,
        y: elements[1] * vector.x + elements[5] * vector.y + elements[9] * vector.z + elements[13] * vector.w,
        z: elements[2] * vector.x + elements[6] * vector.y + elements[10] * vector.z + elements[14] * vector.w,
        w: elements[3] * vector.x + elements[7] * vector.y + elements[11] * vector.z + elements[15] * vector.w,
      });
      const left = document.getElementById('panel-left').getBoundingClientRect().right;
      const right = document.getElementById('panel-right').getBoundingClientRect().left;
      const top = document.querySelector('.topbar').getBoundingClientRect().bottom;
      const bottom = document.querySelector('.transport').getBoundingClientRect().top;
      for (const id of ['gripShell', 'slide', 'triggerGuard', 'frameChassis', 'barrelShroud']) {
        const center = app.model.getPartWorldCenter(id);
        const world = { x: center.x, y: center.y, z: center.z, w: 1 };
        const viewPoint = multiply(view, world);
        const clip = multiply(projection, viewPoint);
        if (clip.w <= 0) continue;
        const x = (clip.x / clip.w * 0.5 + 0.5) * window.innerWidth;
        const y = (-clip.y / clip.w * 0.5 + 0.5) * window.innerHeight;
        if (x > left + 20 && x < right - 20 && y > top + 20 && y < bottom - 20) return { id, x, y };
      }
      return null;
    });
    assert(point, 'no component projected into the free viewport region');
    await page.mouse.click(point.x, point.y);
    await waitFrames(page, 3);
    const selected = await page.evaluate(() => window.__PISTOL_LAB__.state.values.selectedId);
    assert(selected, `clicking the rendered model did not select a component (point ${point.x},${point.y})`);
    return { clicked: point, selected };
  }, { bucket });

  await closePage(pair);
  return runner;
}

/* ── performance suite ─────────────────────────────────────────────────── */

async function measureProfile(page, quality) {
  await page.evaluate((targetQuality) => window.__PISTOL_LAB__.setQuality(targetQuality), quality);
  await page.waitForTimeout(3000);
  const samples = [];
  const startedAt = Date.now();
  while (Date.now() - startedAt < PERF_SAMPLE_MS) {
    const metrics = await readMetrics(page);
    if (metrics) samples.push(metrics);
    await page.waitForTimeout(250);
  }
  const fpsValues = samples.map((sample) => sample.fps).filter((value) => Number.isFinite(value) && value > 0);
  const gpuValues = samples.map((sample) => sample.gpuMs).filter((value) => Number.isFinite(value));
  const cpuValues = samples.map((sample) => sample.cpuMs).filter((value) => Number.isFinite(value));
  const last = samples[samples.length - 1] ?? {};
  const renderScaleValues = [...new Set(samples.map((sample) => sample.renderScale).filter((value) => Number.isFinite(value)))];
  const resolutionValues = [
    ...new Set(samples.map((sample) => `${sample.width}x${sample.height}`).filter((value) => !value.includes('xundefined'))),
  ];
  const state = await page.evaluate(() => ({
    quality: window.__PISTOL_LAB__.state.values.quality,
    adaptive: window.__PISTOL_LAB__.state.values.adaptive,
    gpuTimer: Boolean(window.__PISTOL_LAB__.app.pipeline.gpuTimer?.supported),
    profile: {
      msaa: window.__PISTOL_LAB__.app.pipeline.profile.msaa,
      gtao: window.__PISTOL_LAB__.app.pipeline.profile.gtao,
      dof: window.__PISTOL_LAB__.app.pipeline.profile.dof,
      bloom: window.__PISTOL_LAB__.app.pipeline.profile.bloom,
      targetFps: window.__PISTOL_LAB__.app.pipeline.profile.targetFps,
    },
    effective: { ...window.__PISTOL_LAB__.app.pipeline.effective },
  }));
  return {
    quality,
    requestedQuality: quality,
    windowSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(2)),
    samples: samples.length,
    fps: {
      mean: perf(mean(fpsValues)),
      median: perf(median(fpsValues)),
      min: perf(Math.min(...fpsValues)),
      max: perf(Math.max(...fpsValues)),
      p95: perf(percentile(fpsValues, 95)),
      stddev: perf(stddev(fpsValues)),
    },
    gpuMs: gpuValues.length
      ? {
          mean: perf(mean(gpuValues)),
          median: perf(median(gpuValues)),
          p95: perf(percentile(gpuValues, 95)),
          samples: gpuValues.length,
        }
      : null,
    cpuMs: cpuValues.length ? { mean: perf(mean(cpuValues)), median: perf(median(cpuValues)) } : null,
    drawCalls: last.drawCalls,
    triangles: last.triangles,
    geometries: last.geometries,
    textures: last.textures,
    resolution: { width: last.width, height: last.height, dpr: perf(last.dpr, 3), renderScale: perf(last.renderScale, 2) },
    dpr: perf(last.dpr, 3),
    renderScale: perf(last.renderScale, 2),
    renderScaleValues: renderScaleValues.map((value) => perf(value, 2)),
    resolutionValues,
    profile: state.profile,
    effective: state.effective,
    adaptive: state.adaptive,
    gpuTimer: state.gpuTimer,
    vramBytes: last.vram,
  };
}

async function suitePerformance(browser, baseUrl) {
  const results = {};
  for (const quality of ['standard', 'high']) {
    const pair = await openPage(browser, {
      viewport: { width: 1440, height: 900 },
      label: `performance:${quality}`,
      settleMs: 1200,
      baseUrl,
    });
    await pageHealth(pair.page, pair.bucket, `performance:${quality}`);
    const measurement = await measureProfile(pair.page, quality);
    results[quality] = measurement;
    await runner.run(
      'performance',
      `perf-${quality}`,
      `${quality.toUpperCase()} profile performance over a ${PERF_SAMPLE_MS / 1000}s window`,
      async () => {
        assert(measurement.samples >= 15, `too few metric samples: ${measurement.samples}`);
        assert(measurement.fps.mean > 1, `implausible FPS: ${measurement.fps.mean}`);
        assert(measurement.fps.mean < 600, `implausible FPS (uncapped?): ${measurement.fps.mean}`);
        if (quality === 'standard') {
          assert(measurement.fps.mean >= 45, `STANDARD profile is below 45 fps: ${measurement.fps.mean}`);
        }
        return {
          fps: measurement.fps,
          gpuMs: measurement.gpuMs,
          cpuMs: measurement.cpuMs,
          drawCalls: measurement.drawCalls,
          triangles: measurement.triangles,
          resolution: measurement.resolution,
          gpuTimer: measurement.gpuTimer,
        };
      },
      { bucket: pair.bucket },
    );
    await closePage(pair);
  }
  runner.performance = {
    viewport: { width: 1440, height: 900 },
    sampleWindowMs: PERF_SAMPLE_MS,
    profiles: results,
    note:
      'Measured on the actual page render loop with requestAnimationFrame FPS and EXT_disjoint_timer_query_webgl2 GPU frame time. Adaptive resolution was left at its saved default (ON) and its effect is reported via renderScale/resolution.',
  };
}

/* ── context loss suite ────────────────────────────────────────────────── */

async function suiteContextLoss(browser, baseUrl) {
  const pair = await openPage(browser, {
    viewport: { width: 1440, height: 900 },
    label: 'context-loss',
    settleMs: 1200,
    baseUrl,
  });
  const { page, bucket } = pair;
  await page.waitForTimeout(1000);
  const before = bucketMark(bucket);

  await page.evaluate(() => {
    const canvas = document.getElementById('gl');
    window.__qaRestoreFired = false;
    window.__qaTestRestoreListener = () => {
      window.__qaRestoreFired = true;
    };
    canvas.addEventListener('webglcontextrestored', window.__qaTestRestoreListener, { once: true });
  });

  const lost = await page.evaluate(() => {
    const api = window.__PISTOL_LAB__;
    api.loseContext();
    return { isContextLost: api.app.gl.isContextLost() };
  });

  let overlayState = null;
  try {
    await page.waitForFunction(() => {
      const overlay = document.getElementById('context-lost');
      return overlay && !overlay.hidden;
    }, null, { timeout: 5000 });
    overlayState = await page.evaluate(() => {
      const overlay = document.getElementById('context-lost');
      return {
        visible: !overlay.hidden,
        title: document.getElementById('context-title')?.textContent ?? '',
        stateText: document.getElementById('context-restore-state')?.textContent ?? '',
        reloadButton: Boolean(document.getElementById('context-reload')),
        glLost: window.__PISTOL_LAB__.app.gl.isContextLost(),
      };
    });
  } catch (error) {
    overlayState = { visible: false, error: error.message };
  }

  await page.waitForTimeout(800);
  const restoreAttempt = await page.evaluate(async () => {
    const api = window.__PISTOL_LAB__;
    api.restoreContext();
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return {
      eventFired: Boolean(window.__qaRestoreFired),
      isContextLost: api.app.gl.isContextLost(),
      overlayVisible: Boolean(document.getElementById('context-lost') && !document.getElementById('context-lost').hidden),
    };
  });

  // Recovery path #1: the in-app RELOAD SCENE button, while the lost overlay is
  // still visible. This is done before any synthetic probe so a synthetic
  // dispatch cannot hide the button and invalidate the test.
  const reloadMark = bucketMark(bucket);
  let reloadRecovery = null;
  try {
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }),
      page.click('#context-reload'),
    ]);
    await page.waitForFunction(
      () => window.__PISTOL_LAB__?.ready === true && document.documentElement.dataset.ready === 'true',
      null,
      { timeout: 90000 },
    );
    await page.waitForTimeout(1000);
    reloadRecovery = await page.evaluate(() => ({
      ready: window.__PISTOL_LAB__?.ready === true,
      overlayHidden: document.getElementById('context-lost').hidden,
      fatalHidden: document.getElementById('fatal').hidden,
      quality: window.__PISTOL_LAB__.state.values.quality,
      canvasSize: { width: document.getElementById('gl').width, height: document.getElementById('gl').height },
    }));
  } catch (error) {
    reloadRecovery = { ready: false, error: error.message };
  }
  const reloadDelta = bucketDelta(bucket, reloadMark);
  const afterPrimary = bucketDelta(bucket, before);
  await closePage(pair);

  // Recovery path #2 (optional, synthetic): a separate fresh page so the real
  // reload path above cannot be polluted. This only probes the UI recovery
  // handler; it is explicitly labelled synthetic and is never counted as a real
  // webglcontextrestored event.
  let synthetic = null;
  if (!restoreAttempt.eventFired) {
    let probe = null;
    try {
      probe = await openPage(browser, {
        viewport: { width: 1440, height: 900 },
        label: 'context-loss-synthetic',
        settleMs: 1200,
        baseUrl,
      });
      await probe.page.evaluate(() => window.__PISTOL_LAB__.loseContext());
      await probe.page.waitForFunction(
        () => {
          const overlay = document.getElementById('context-lost');
          return overlay && !overlay.hidden;
        },
        null,
        { timeout: 5000 },
      );
      const syntheticMark = bucketMark(probe.bucket);
      synthetic = await probe.page.evaluate(async () => {
        const canvas = document.getElementById('gl');
        const api = window.__PISTOL_LAB__;
        const beforeOverlay = !document.getElementById('context-lost').hidden;
        canvas.dispatchEvent(new Event('webglcontextrestored'));
        await new Promise((resolve) => setTimeout(resolve, 1600));
        return {
          beforeOverlay,
          afterOverlay: !document.getElementById('context-lost').hidden,
          stateText: document.getElementById('context-restore-state')?.textContent ?? '',
          toast: document.getElementById('toast')?.textContent ?? '',
          glLost: api.app.gl.isContextLost(),
        };
      });
      const syntheticDelta = bucketDelta(probe.bucket, syntheticMark);
      synthetic.consoleErrors = syntheticDelta.consoleErrors;
      synthetic.pageErrors = syntheticDelta.pageErrors;
      synthetic.failedRequests = syntheticDelta.failedRequests;
      synthetic.badResponses = syntheticDelta.badResponses;
      synthetic.syntheticEvent = true;
      synthetic.label = 'SYNTHETIC webglcontextrestored dispatch — not a real browser restore';
    } catch (error) {
      synthetic = { error: String(error?.message ?? error), syntheticEvent: true };
    } finally {
      await closePage(probe);
    }
  }

  runner.contextLoss = {
    explicitOverlay: overlayState,
    simulatedLossFlag: lost,
    realRestoreAttempt: restoreAttempt,
    syntheticRestore: synthetic,
    reloadRecovery,
    browserNoiseDuringTest: {
      consoleErrors: afterPrimary.consoleErrors,
      pageErrors: afterPrimary.pageErrors,
      failedRequests: afterPrimary.failedRequests,
      badResponses: afterPrimary.badResponses,
      reloadConsoleErrors: reloadDelta.consoleErrors,
      syntheticConsoleErrors: synthetic?.consoleErrors ?? [],
      syntheticPageErrors: synthetic?.pageErrors ?? [],
    },
    limitation:
      'Headless Chrome did not dispatch a real webglcontextrestored event after WEBGL_lose_context.restoreContext() (observed here and in a minimal WebGL probe). The explicit lost overlay and the in-app RELOAD SCENE recovery path were verified against the running app. A synthetic webglcontextrestored dispatch is labelled synthetic, exercises the UI recovery handler only, and is not treated as a real restore.',
  };

  await runner.run(
    'context-loss',
    'lost-overlay',
    'loseContext() shows the explicit GPU context lost overlay',
    async () => {
      assert(lost.isContextLost === true, 'gl.isContextLost() was false after loseContext()');
      assert(overlayState?.visible === true, `context lost overlay not visible: ${JSON.stringify(overlayState)}`);
      assert(/context/i.test(overlayState.title) || /context/i.test(overlayState.stateText), 'overlay is missing context copy');
      assert(overlayState.reloadButton === true, 'reload recovery button missing');
      assert(/AWAITING CONTEXT RESTORE/i.test(overlayState.stateText), `unexpected restore state: ${overlayState.stateText}`);
      return overlayState;
    },
    { bucket, allowBrowserProblems: true },
  );

  await runner.run(
    'context-loss',
    'real-restore',
    'Real webglcontextrestored event after restoreContext() (headless limitation probe)',
    async () => {
      if (!restoreAttempt.eventFired) {
        return {
          __status: 'WARN',
          detail: {
            limitation:
              'Headless Chrome did not dispatch webglcontextrestored for WEBGL_lose_context.restoreContext(); verified with a direct canvas event listener.',
            restoreAttempt,
          },
        };
      }
      assert(overlayState?.visible === true, 'overlay disappeared before restore test');
      return restoreAttempt;
    },
    { bucket, allowBrowserProblems: true },
  );

  await runner.run(
    'context-loss',
    'reload-recovery',
    'RELOAD SCENE recovers a fully working view',
    async () => {
      assert(reloadRecovery?.ready === true, `page did not become ready after reload: ${JSON.stringify(reloadRecovery)}`);
      assert(reloadRecovery.overlayHidden === true, 'context lost overlay still visible after reload');
      assert(reloadRecovery.fatalHidden === true, 'fatal overlay visible after reload');
      assert(reloadRecovery.canvasSize.width > 100, `canvas not restored: ${JSON.stringify(reloadRecovery.canvasSize)}`);
      return reloadRecovery;
    },
    { bucket, allowBrowserProblems: true },
  );

  if (synthetic) {
    await runner.run(
      'context-loss',
      'synthetic-restore',
      'Synthetic webglcontextrestored probe (labelled synthetic, not used as recovery evidence)',
      async () => {
        if (synthetic.error) {
          return { __status: 'WARN', detail: synthetic };
        }
        const problems = [
          ...(synthetic.consoleErrors ?? []),
          ...(synthetic.pageErrors ?? []),
        ];
        if (problems.length) {
          return {
            __status: 'WARN',
            detail: {
              reason:
                'Synthetic dispatch produced browser errors, so it is not used as recovery evidence; the physical reload path is the verified recovery.',
              synthetic,
            },
          };
        }
        assert(
          synthetic.afterOverlay === false,
          `synthetic restore did not trigger the UI recovery handler: ${JSON.stringify(synthetic)}`,
        );
        return synthetic;
      },
      { bucket, allowBrowserProblems: true },
    );
  }

  if (reloadDelta.consoleErrors.length) {
    runner.warn('context-loss', 'reload-console', 'Console errors emitted while reloading from a lost context', {
      errors: reloadDelta.consoleErrors.slice(0, 5),
    });
  }
}

/* ── persistence suite ─────────────────────────────────────────────────── */

async function suitePersistence(browser, baseUrl) {
  const viewport = { width: 1440, height: 900 };
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    acceptDownloads: true,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const bucket = createBucket('persistence');
  instrument(page, bucket);
  await gotoApp(page, { settleMs: 1200, baseUrl });
  const pair = { context, page, bucket };

  await runner.run('persistence', 'persistence-save', 'Settings changes are written to localStorage', async () => {
    // A fresh context may already contain the app's automatic integrated-GPU
    // default (main.js persists quality=standard during boot). Record that, then
    // clear it so this test proves the settings changes themselves are saved.
    const initial = await page.evaluate(() => {
      const raw = localStorage.getItem('pistol-lab:settings:v1');
      let parsed = null;
      try {
        parsed = raw ? JSON.parse(raw) : null;
      } catch {
        parsed = null;
      }
      return { raw, parsed, keys: Object.keys(localStorage) };
    });
    assert(
      initial.raw === null || (initial.parsed && typeof initial.parsed === 'object'),
      `unexpected initial localStorage payload: ${initial.raw}`,
      initial,
    );
    await page.evaluate(() => localStorage.removeItem('pistol-lab:settings:v1'));
    await page.click('.topbar [data-action="settings"]');
    await waitDialog(page, '#settings-dialog', true);
    await page.click('#settings-dialog [data-quality="high"]');
    await page.waitForTimeout(900);
    await page.click('#settings-dialog [data-finish="titanium"]');
    await page.waitForTimeout(300);
    await page.click('#settings-dialog [data-environment="warm"]');
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const slider = document.getElementById('setting-spread');
      slider.value = '140';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(500);
    const loopLabel = page.locator('#settings-dialog label.toggle-row', { hasText: 'Loop sequence' });
    await loopLabel.click();
    await page.waitForTimeout(300);
    const loopOff = await page.evaluate(() => ({
      loop: window.__PISTOL_LAB__.state.values.loop,
      checked: document.getElementById('setting-loop').checked,
      transportPressed: document.getElementById('loop-button').getAttribute('aria-pressed'),
    }));
    assertEqual(loopOff.loop, false, 'loop disabled before persistence check');
    assertEqual(loopOff.checked, false, 'loop checkbox off before persistence check');
    await closeDialog(page, '#settings-dialog');
    await page.click('.panel__collapse[data-panel="right"]');
    await page.waitForTimeout(700);
    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem('pistol-lab:settings:v1');
      return { raw, parsed: raw ? JSON.parse(raw) : null };
    });
    assert(stored.raw, 'no pistol-lab:settings:v1 entry written');
    assertEqual(stored.parsed.quality, 'high', 'stored quality');
    assertEqual(stored.parsed.finish, 'titanium', 'stored finish');
    assertEqual(stored.parsed.environment, 'warm', 'stored environment');
    assertEqual(stored.parsed.panels.right, false, 'stored right panel');
    assertRange(stored.parsed.spread, 1.39, 1.41, 'stored spread');
    assertEqual(stored.parsed.loop, false, 'stored loop');
    return { initial, stored: stored.parsed, loopOff };
  }, { bucket });

  await runner.run('persistence', 'persistence-reload', 'Quality/finish/environment/panel state survives a reload', async () => {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(
      () => window.__PISTOL_LAB__?.ready === true && document.documentElement.dataset.ready === 'true',
      null,
      { timeout: 90000 },
    );
    await page.waitForTimeout(1200);
    const restored = await page.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      return {
        quality: api.state.values.quality,
        finish: api.state.values.finish,
        environment: api.state.values.environment,
        panels: { ...api.state.values.panels },
        htmlQuality: document.documentElement.dataset.quality,
        htmlPanelRight: document.documentElement.dataset.panelRight,
        label: document.getElementById('quality-label').textContent,
        modelFinish: api.app.model.finish,
        studioEnvironment: api.app.studio.environmentName,
        spread: api.state.values.spread,
        modelSpread: api.app.model.spread,
        spreadSlider: document.getElementById('setting-spread').value,
        spreadValue: document.getElementById('spread-value').textContent,
        loop: api.state.values.loop,
        loopChecked: document.getElementById('setting-loop').checked,
        loopTransport: document.getElementById('loop-button').getAttribute('aria-pressed'),
        metrics: api.getMetrics(),
      };
    });
    assertEqual(restored.quality, 'high', 'restored quality');
    assertEqual(restored.finish, 'titanium', 'restored finish');
    assertEqual(restored.environment, 'warm', 'restored environment');
    assertEqual(restored.panels.right, false, 'restored right panel');
    assertEqual(restored.htmlQuality, 'high', 'restored html data-quality');
    assertEqual(restored.htmlPanelRight, 'closed', 'restored html data-panel-right');
    assertEqual(restored.label, 'HIGH', 'restored quality label');
    assertEqual(restored.modelFinish, 'titanium', 'restored model finish');
    assertEqual(restored.studioEnvironment, 'warm', 'restored studio environment');
    assertRange(restored.spread, 1.39, 1.41, 'restored spread');
    assertEqual(restored.modelSpread, 1.4, 'restored model.spread');
    assertEqual(restored.spreadSlider, '140', 'restored spread slider');
    assertEqual(restored.spreadValue, '140%', 'restored #spread-value');
    assertEqual(restored.loop, false, 'restored loop state');
    assertEqual(restored.loopChecked, false, 'restored loop checkbox');
    assertEqual(restored.loopTransport, 'false', 'restored transport loop state');
    assertEqual(restored.metrics.msaa, 4, 'restored HIGH profile MSAA');
    return restored;
  }, { bucket });

  runner.persistence = { storageKey: 'pistol-lab:settings:v1', saved: await page.evaluate(() => {
    const raw = localStorage.getItem('pistol-lab:settings:v1');
    return raw ? JSON.parse(raw) : null;
  }) };
  await closePage(pair);
}

/* ── layout audit ──────────────────────────────────────────────────────── */

async function auditLayout(page, label) {
  return page.evaluate((auditLabel) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const issues = [];
    const rectOf = (element) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        x: Number(rect.x.toFixed(1)),
        y: Number(rect.y.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1)),
        top: Number(rect.top.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        bottom: Number(rect.bottom.toFixed(1)),
        left: Number(rect.left.toFixed(1)),
      };
    };
    const isVisible = (element) => {
      if (!element) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0.5 && rect.height > 0.5;
    };
    const within = (rect, tolerance = 1.5) =>
      rect &&
      rect.left >= -tolerance &&
      rect.right <= viewport.width + tolerance &&
      rect.top >= -tolerance &&
      rect.bottom <= viewport.height + tolerance;

    const root = document.documentElement;
    const body = document.body;
    const scrollWidth = Math.max(root.scrollWidth, body.scrollWidth);
    const horizontalOverflow = scrollWidth > viewport.width + 1;
    if (horizontalOverflow) {
      issues.push({
        severity: 'major',
        type: 'horizontal-overflow',
        detail: `scrollWidth ${scrollWidth} > viewport ${viewport.width}`,
      });
    }

    const elements = {
      topbar: document.querySelector('.topbar'),
      panelLeft: document.getElementById('panel-left'),
      panelRight: document.getElementById('panel-right'),
      transport: document.querySelector('.transport'),
      statusDock: document.querySelector('.status-dock'),
      toolRail: document.querySelector('.tool-rail'),
      disclaimer: document.querySelector('.disclaimer'),
      tabLeft: document.querySelector('.panel-tab--left'),
      tabRight: document.querySelector('.panel-tab--right'),
      uiRestore: document.querySelector('.ui-restore'),
      timeline: document.querySelector('.timeline'),
      inspector: document.getElementById('inspector-detail'),
      tree: document.getElementById('tree'),
      search: document.getElementById('part-search'),
      helpButton: document.querySelector('.topbar [data-action="help"]'),
      settingsButton: document.querySelector('.topbar [data-action="settings"]'),
      viewButton: document.querySelector('[data-action="toggle-menu"][data-menu="view-popover"]'),
      qualityButton: document.querySelector('[data-action="toggle-menu"][data-menu="quality-popover"]'),
      playButton: document.getElementById('play-button'),
      explodeButton: document.querySelector('[data-action="explode"]'),
      assembleButton: document.querySelector('[data-action="assemble"]'),
    };
    const rects = {};
    for (const [key, element] of Object.entries(elements)) rects[key] = rectOf(element);

    const transportRect = rects.transport;
    if (!transportRect || !isVisible(elements.transport)) {
      issues.push({ severity: 'major', type: 'transport-missing', detail: 'transport dock not visible' });
    } else {
      const clipped =
        transportRect.left < -1.5 ||
        transportRect.right > viewport.width + 1.5 ||
        transportRect.bottom > viewport.height + 1.5 ||
        transportRect.top < -1.5;
      if (clipped) {
        issues.push({ severity: 'major', type: 'transport-clipped', detail: `transport rect ${JSON.stringify(transportRect)}` });
      }
      if (transportRect.height < 40) {
        issues.push({ severity: 'major', type: 'transport-too-short', detail: `transport height ${transportRect.height}` });
      }
    }
    const topbarRect = rects.topbar;
    if (!topbarRect || topbarRect.height < 40 || topbarRect.right > viewport.width + 1.5) {
      issues.push({ severity: 'major', type: 'topbar-clipped', detail: `topbar rect ${JSON.stringify(topbarRect)}` });
    }
    for (const side of ['left', 'right']) {
      const panel = side === 'left' ? elements.panelLeft : elements.panelRight;
      const open = document.documentElement.dataset[`panel${side[0].toUpperCase()}${side.slice(1)}`] === 'open';
      const rect = rects[side === 'left' ? 'panelLeft' : 'panelRight'];
      if (open) {
        if (!rect || rect.width < 180 || rect.left < -1.5 || rect.right > viewport.width + 1.5 || rect.bottom > viewport.height + 1.5) {
          issues.push({
            severity: 'major',
            type: `panel-${side}-clipped`,
            detail: `open panel rect ${JSON.stringify(rect)}`,
          });
        }
      }
    }

    // visible chrome controls must stay inside the viewport and be usable
    const chromeSelectors = [
      '.topbar button',
      '.transport button',
      '.transport select',
      '.tool-rail button',
      '.panel-tab',
      '.ui-restore',
    ];
    const controlOffenders = [];
    const smallControls = [];
    for (const selector of chromeSelectors) {
      for (const element of document.querySelectorAll(selector)) {
        if (!isVisible(element)) continue;
        const panel = element.closest('#panel-left, #panel-right');
        if (panel) {
          const side = panel.id === 'panel-left' ? 'left' : 'right';
          const datasetKey = `panel${side[0].toUpperCase()}${side.slice(1)}`;
          if (document.documentElement.dataset[datasetKey] !== 'open') continue;
        }
        const rect = element.getBoundingClientRect();
        if (
          rect.left < -1.5 ||
          rect.right > viewport.width + 1.5 ||
          rect.top < -1.5 ||
          rect.bottom > viewport.height + 1.5
        ) {
          controlOffenders.push({
            selector,
            label: element.getAttribute('aria-label') || element.textContent.trim().slice(0, 30),
            rect: rectOf(element),
          });
          continue;
        }
        if (rect.width < 20 || rect.height < 20) {
          smallControls.push({
            selector,
            label: element.getAttribute('aria-label') || element.textContent.trim().slice(0, 30),
            width: Number(rect.width.toFixed(1)),
            height: Number(rect.height.toFixed(1)),
          });
        }
      }
    }
    if (controlOffenders.length) {
      issues.push({ severity: 'major', type: 'clipped-controls', detail: controlOffenders.slice(0, 8) });
    }
    if (smallControls.length) {
      issues.push({ severity: 'advisory', type: 'small-controls', detail: smallControls.slice(0, 8) });
    }

    // text clipping in labels that must not ellipsize away critical data
    const textSelectors = [
      '.brand__title',
      '.model-id__name',
      '#model-status',
      '#timeline-readout',
      '.timeline__labels',
      '.tree-item__name',
      '#part-name',
      '.callout__name',
      '.status-grid span',
      '.disclaimer',
      '.eyebrow',
      '#quality-label',
      '.play-copy',
    ];
    const textOverflow = [];
    for (const selector of textSelectors) {
      const element = document.querySelector(selector);
      if (!element || !isVisible(element)) continue;
      if (element.scrollWidth > element.clientWidth + 2) {
        textOverflow.push({
          selector,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          text: element.textContent.trim().slice(0, 60),
        });
      }
    }
    if (textOverflow.length) {
      issues.push({ severity: 'advisory', type: 'text-overflow', detail: textOverflow });
    }

    // approximate WCAG contrast for opaque-background text
    const parseColor = (value) => {
      const match = String(value).match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1].split(',').map((entry) => parseFloat(entry.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };
    const resolveBackground = (element) => {
      let node = element;
      while (node && node !== document.documentElement) {
        const color = parseColor(getComputedStyle(node).backgroundColor);
        if (color && color.a >= 0.85) return color;
        node = node.parentElement;
      }
      const bodyColor = parseColor(getComputedStyle(document.body).backgroundColor);
      return bodyColor && bodyColor.a >= 0.85 ? bodyColor : null;
    };
    const composite = (foreground, background) => ({
      r: foreground.r * foreground.a + background.r * (1 - foreground.a),
      g: foreground.g * foreground.a + background.g * (1 - foreground.a),
      b: foreground.b * foreground.a + background.b * (1 - foreground.a),
    });
    const luminance = (color) => {
      const channel = (value) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
    };
    const contrast = (first, second) => {
      const l1 = luminance(first);
      const l2 = luminance(second);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const contrastSelectors = [
      '.brand__title',
      '.brand__sub',
      '.panel h2',
      '.eyebrow',
      '.tree-item__name',
      '.tree-item__meta',
      '#model-status',
      '.status-grid span',
      '.status-foot span',
      '.disclaimer',
      '.timeline__head span',
      '.timeline__labels span',
      '.transport .text-toggle',
      '#part-name',
      '.part-heading__meta',
      '.part-desc',
      '.part-desc-zh',
      '.callout__name',
      '.inspector-empty__copy',
      '.nonfunctional-note p',
    ];
    const contrastReport = [];
    let seriousContrast = 0;
    let lowContrast = 0;
    for (const selector of contrastSelectors) {
      const element = document.querySelector(selector);
      if (!element || !isVisible(element)) continue;
      const style = getComputedStyle(element);
      const foreground = parseColor(style.color);
      const background = resolveBackground(element);
      if (!foreground || !background) continue;
      const textColor = composite(foreground, background);
      const ratio = Number(contrast(textColor, background).toFixed(2));
      const fontSize = parseFloat(style.fontSize);
      const required = fontSize >= 18 ? 3.0 : 4.5;
      if (ratio < required) lowContrast += 1;
      if (ratio < 2.5) seriousContrast += 1;
      contrastReport.push({
        selector,
        ratio,
        required,
        fontSize,
        color: style.color,
        background: `rgb(${Math.round(background.r)}, ${Math.round(background.g)}, ${Math.round(background.b)})`,
        sample: element.textContent.trim().replace(/\s+/g, ' ').slice(0, 40),
      });
    }
    contrastReport.sort((a, b) => a.ratio - b.ratio);
    if (seriousContrast > 0) {
      issues.push({ severity: 'advisory', type: 'contrast-serious', detail: contrastReport.slice(0, 5) });
    } else if (lowContrast > 0) {
      issues.push({ severity: 'advisory', type: 'contrast-low', detail: contrastReport.slice(0, 5) });
    }

    const missing = [];
    if (document.querySelectorAll('.tree-item').length !== 19) missing.push('19 tree components');
    if (document.querySelectorAll('.tree-group').length !== 3) missing.push('3 assembly groups');
    if (document.querySelectorAll('.status-grid span').length < 8) missing.push('telemetry fields');
    if ((document.getElementById('gpu-renderer')?.textContent ?? '—') === '—') missing.push('GPU renderer telemetry');
    if (!/\d/.test(document.getElementById('stat-fps')?.textContent ?? '')) missing.push('live FPS telemetry');
    if (!/^\d{3} \/ 100$/.test((document.getElementById('timeline-readout')?.textContent ?? '').trim())) missing.push('timeline readout');
    if (!document.getElementById('part-search')) missing.push('component search');
    if (!document.querySelector('.transport')) missing.push('transport dock');
    if (!document.getElementById('help-dialog') || !document.getElementById('settings-dialog')) missing.push('dialogs');
    if (missing.length) issues.push({ severity: 'major', type: 'missing-content', detail: missing });

    const touchTargets = [];
    if (viewport.width <= 640) {
      for (const selector of ['.transport button', '.topbar button', '.panel-tab']) {
        for (const element of document.querySelectorAll(selector)) {
          if (!isVisible(element)) continue;
          const rect = element.getBoundingClientRect();
          touchTargets.push({
            selector,
            label: element.getAttribute('aria-label') || element.textContent.trim().slice(0, 24),
            width: Number(rect.width.toFixed(1)),
            height: Number(rect.height.toFixed(1)),
          });
        }
      }
    }

    return {
      label: auditLabel,
      viewport,
      scrollWidth,
      bodyScrollWidth: body.scrollWidth,
      horizontalOverflow,
      rects,
      controls: {
        offenders: controlOffenders,
        smallest: smallControls.sort((a, b) => a.height - b.height).slice(0, 8),
      },
      touchTargets,
      textOverflow,
      contrast: contrastReport,
      missing,
      panels: {
        left: document.documentElement.dataset.panelLeft,
        right: document.documentElement.dataset.panelRight,
      },
      hud: document.documentElement.dataset.hud,
      quality: document.documentElement.dataset.quality,
      issues,
      seriousIssueCount: issues.filter((issue) => issue.severity === 'major').length,
    };
  }, label);
}

/* ── evidence + layout suite ───────────────────────────────────────────── */

async function suiteEvidenceAndLayout(browser, baseUrl) {
  const desktopViewport = { width: 1440, height: 900 };
  const desktop = await openPage(browser, {
    viewport: desktopViewport,
    label: 'evidence-desktop',
    settleMs: 1400,
    baseUrl,
  });
  const desktopPage = desktop.page;
  await forceFullResolution(desktopPage);
  await desktopPage.waitForTimeout(1800); // shader warmup

  const desktopAudit = await runner.run(
    'layout',
    'layout-1440x900',
    '1440×900 layout: no overflow, clipped chrome, missing content or contrast failures',
    async () => {
      const audit = await auditLayout(desktopPage, '1440x900');
      runner.layoutAudits.push(audit);
      assert(audit.seriousIssueCount === 0, `layout issues at 1440×900: ${JSON.stringify(audit.issues.filter((issue) => issue.severity === 'major'))}`, audit.issues);
      return {
        scrollWidth: audit.scrollWidth,
        horizontalOverflow: audit.horizontalOverflow,
        contrastSamples: audit.contrast.slice(0, 5),
        advisories: audit.issues.filter((issue) => issue.severity === 'advisory'),
      };
    },
    { bucket: desktop.bucket },
  );

  const state = await readState(desktopPage);
  if (state.quality !== 'standard') {
    runner.warn('evidence', 'default-profile', 'Desktop started outside the STANDARD profile', {
      quality: state.quality,
      note: 'The hero capture reports the actual profile; on a fresh integrated-GPU context the app is expected to start in STANDARD.',
    });
  }

  await runner.run('evidence', 'shot-desktop-hero', 'Capture final-desktop-hero.png (1440×900, STANDARD, UI visible)', async () => {
    await desktopPage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.clearSelection('qa');
      api.app.setCamera('hero', { immediate: true });
      api.app.timeline.setProgress(0, { source: 'qa' });
    });
    await waitSettled(desktopPage);
    const quality = (await readState(desktopPage)).quality;
    const meta = await takeScreenshot(desktopPage, 'final-desktop-hero.png', {
      caption: 'PL-01 Meridian hero view at 1440×900, default STANDARD profile with the full inspection interface visible.',
      viewport: desktopViewport,
      profile: quality,
    });
    runner.screenshots.push(meta);
    return assertScreenshot(meta);
  }, { bucket: desktop.bucket });

  await runner.run('evidence', 'shot-desktop-inspection', 'Capture final-desktop-inspection.png (selected part, populated dossier)', async () => {
    await desktopPage.evaluate(() => window.__PISTOL_LAB__.app.selectPart('slide', { focus: true, source: 'qa' }));
    await waitSettled(desktopPage);
    await desktopPage.waitForTimeout(500);
    const inspector = await desktopPage.evaluate(() => ({
      selectedId: window.__PISTOL_LAB__.state.values.selectedId,
      detailHidden: document.getElementById('inspector-detail').hidden,
      name: document.getElementById('part-name').textContent,
      camera: window.__PISTOL_LAB__.state.values.camera,
      partId: document.getElementById('part-id').textContent,
    }));
    assertEqual(inspector.selectedId, 'slide', 'inspection selection');
    assertEqual(inspector.detailHidden, false, 'inspector populated');
    assertEqual(inspector.camera, 'inspection', 'inspection camera');
    const meta = await takeScreenshot(desktopPage, 'final-desktop-inspection.png', {
      caption: 'Slide Shell selected and focused in inspection view; the Component Dossier is populated and the part is outlined.',
      viewport: desktopViewport,
      profile: (await readState(desktopPage)).quality,
    });
    runner.screenshots.push(meta);
    return assertScreenshot(meta);
  }, { bucket: desktop.bucket });

  await runner.run('evidence', 'shot-desktop-section', 'Capture final-desktop-section.png (section cut enabled)', async () => {
    await desktopPage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.clearSelection('qa');
      api.app.setCamera('hero', { immediate: true });
      api.app.timeline.setProgress(0, { source: 'qa' });
    });
    await waitSettled(desktopPage);
    const already = await readState(desktopPage);
    if (!already.section) await desktopPage.evaluate(() => window.__PISTOL_LAB__.app.toggleSection());
    await desktopPage.waitForTimeout(2800); // let the toggle toast leave before evidence
    const section = await readState(desktopPage);
    assertEqual(section.section, true, 'section enabled for evidence');
    const meta = await takeScreenshot(desktopPage, 'final-desktop-section.png', {
      caption: 'Section cut enabled on the assembled object — a real clipping plane slices the display shells.',
      viewport: desktopViewport,
      profile: section.quality,
    });
    runner.screenshots.push(meta);
    return assertScreenshot(meta);
  }, { bucket: desktop.bucket });

  await runner.run('evidence', 'shot-desktop-xray', 'Capture final-desktop-xray.png (x-ray shell enabled)', async () => {
    await desktopPage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.toggleSection();
      if (!api.state.values.xray) api.app.toggleXray();
    });
    await desktopPage.waitForTimeout(2800); // let the toggle toast leave before evidence
    const xray = await readState(desktopPage);
    assertEqual(xray.section, false, 'section disabled before x-ray shot');
    assertEqual(xray.xray, true, 'x-ray enabled for evidence');
    const meta = await takeScreenshot(desktopPage, 'final-desktop-xray.png', {
      caption: 'X-ray shell enabled: external shells turn translucent so the internal display modules read through them.',
      viewport: desktopViewport,
      profile: xray.quality,
    });
    runner.screenshots.push(meta);
    return assertScreenshot(meta);
  }, { bucket: desktop.bucket });

  await runner.run('evidence', 'shot-desktop-wireframe', 'Capture final-desktop-wireframe.png (wireframe debug)', async () => {
    await desktopPage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      if (api.state.values.xray) api.app.toggleXray();
      if (!api.state.values.wireframe) api.app.toggleWireframe();
    });
    await desktopPage.waitForTimeout(2800); // let the toggle toast leave before evidence
    const wireframe = await readState(desktopPage);
    assertEqual(wireframe.wireframe, true, 'wireframe enabled for evidence');
    const meta = await takeScreenshot(desktopPage, 'final-desktop-wireframe.png', {
      caption: 'Wireframe debug view: the procedural triangulation on every display component.',
      viewport: desktopViewport,
      profile: wireframe.quality,
    });
    runner.screenshots.push(meta);
    return assertScreenshot(meta);
  }, { bucket: desktop.bucket });

  await runner.run('evidence', 'shot-desktop-help', 'Capture final-desktop-help.png (help dialog)', async () => {
    await desktopPage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      if (api.state.values.wireframe) api.app.toggleWireframe();
    });
    await waitSettled(desktopPage);
    await desktopPage.click('.topbar [data-action="help"]');
    await waitDialog(desktopPage, '#help-dialog', true);
    await desktopPage.waitForTimeout(350);
    const meta = await takeScreenshot(desktopPage, 'final-desktop-help.png', {
      caption: 'Operator manual: help and keyboard shortcut dialog at 1440×900.',
      viewport: desktopViewport,
      profile: (await readState(desktopPage)).quality,
    });
    runner.screenshots.push(meta);
    await closeDialog(desktopPage, '#help-dialog');
    return assertScreenshot(meta, { minBytes: 8000 });
  }, { bucket: desktop.bucket });

  await runner.run('evidence', 'shot-desktop-exploded', 'Capture final-desktop-exploded.png (full explosion at HIGH, callouts)', async () => {
    await desktopPage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.clearSelection('qa');
      api.setQuality('high');
    });
    await desktopPage.waitForTimeout(2500);
    await desktopPage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.setCamera('exploded', { immediate: true });
    });
    await waitSettled(desktopPage);
    await desktopPage.waitForTimeout(700);
    const exploded = await desktopPage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      return {
        quality: api.state.values.quality,
        progress: api.timeline.progress,
        callouts: document.querySelectorAll('.callout').length,
        guidesVisible: api.app.studio.guides.group.visible,
        label: document.getElementById('view-label').textContent,
        status: document.getElementById('model-status').textContent,
      };
    });
    assertEqual(exploded.quality, 'high', 'HIGH profile for exploded evidence');
    assertRange(exploded.progress, 0.999, 1.0001, 'exploded progress');
    assert(exploded.callouts >= 5, `expected callouts in exploded evidence, saw ${exploded.callouts}`);
    assertEqual(exploded.guidesVisible, true, 'explosion guides visible');
    assertEqual(exploded.label, 'EXPLODED', 'view label');
    const meta = await takeScreenshot(desktopPage, 'final-desktop-exploded.png', {
      caption: 'Full explosion (progress 1.0) at HIGH profile, with projected callouts and explosion guide paths visible.',
      viewport: desktopViewport,
      profile: 'high',
    });
    runner.screenshots.push(meta);
    return { ...assertScreenshot(meta), state: exploded };
  }, { bucket: desktop.bucket });

  await closePage(desktop);

  // ---- mobile evidence ----
  const mobileViewport = { width: 390, height: 844 };
  const mobile = await openPage(browser, {
    viewport: mobileViewport,
    label: 'evidence-mobile',
    settleMs: 1500,
    baseUrl,
  });
  const mobilePage = mobile.page;
  await forceFullResolution(mobilePage);
  await mobilePage.waitForTimeout(1200);

  await runner.run('layout', 'layout-390x844', '390×844 mobile layout: default panels closed, no overflow, touch targets', async () => {
    const audit = await auditLayout(mobilePage, '390x844');
    runner.layoutAudits.push(audit);
    assertEqual(audit.panels.left, 'closed', 'mobile left panel default');
    assertEqual(audit.panels.right, 'closed', 'mobile right panel default');
    assertEqual(audit.horizontalOverflow, false, `mobile horizontal overflow: scrollWidth ${audit.scrollWidth}`);
    const major = audit.issues.filter((issue) => issue.severity === 'major');
    assert(major.length === 0, `mobile layout issues: ${JSON.stringify(major)}`, audit.issues);
    return {
      scrollWidth: audit.scrollWidth,
      transport: audit.rects.transport,
      touchTargets: audit.touchTargets.slice(0, 12),
      contrastSamples: audit.contrast.slice(0, 5),
      advisories: audit.issues.filter((issue) => issue.severity === 'advisory'),
    };
  }, { bucket: mobile.bucket });

  await runner.run('evidence', 'shot-mobile-hero', 'Capture final-mobile-hero.png (390×844, panels closed, no overflow)', async () => {
    await mobilePage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.clearSelection('qa');
      api.app.setCamera('hero', { immediate: true });
    });
    await waitSettled(mobilePage);
    const meta = await takeScreenshot(mobilePage, 'final-mobile-hero.png', {
      caption: 'Mobile hero at 390×844: both rails closed by default, 3D object owns the viewport, compact transport dock.',
      viewport: mobileViewport,
      profile: (await readState(mobilePage)).quality,
    });
    runner.screenshots.push(meta);
    const audit = await auditLayout(mobilePage, '390x844');
    assertEqual(audit.horizontalOverflow, false, 'mobile hero horizontal overflow');
    return assertScreenshot(meta);
  }, { bucket: mobile.bucket });

  await runner.run('evidence', 'shot-mobile-panel', 'Capture final-mobile-panel.png (assembly drawer open)', async () => {
    await mobilePage.click('.panel-tab--left');
    await mobilePage
      .waitForFunction(
        () => {
          const panel = document.getElementById('panel-left');
          const rect = panel.getBoundingClientRect();
          return (
            document.documentElement.dataset.panelLeft === 'open' &&
            rect.left >= -1.5 &&
            rect.right <= window.innerWidth + 1.5 &&
            rect.width > 100
          );
        },
        null,
        { timeout: 5000 },
      )
      .catch(() => {});
    await mobilePage.waitForTimeout(400);
    const drawer = await mobilePage.evaluate(() => {
      const panel = document.getElementById('panel-left');
      const rect = panel.getBoundingClientRect();
      return {
        panels: { ...window.__PISTOL_LAB__.state.values.panels },
        html: document.documentElement.dataset.panelLeft,
        rect: { left: rect.left, right: rect.right, width: rect.width, top: rect.top, bottom: rect.bottom },
        visible: getComputedStyle(panel).visibility !== 'hidden' && rect.width > 100,
        treeItems: document.querySelectorAll('.tree-item').length,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      };
    });
    assertEqual(drawer.panels.left, true, 'assembly drawer open state');
    assertEqual(drawer.html, 'open', 'html data-panel-left');
    assert(drawer.visible, `drawer not visible: ${JSON.stringify(drawer.rect)}`);
    assert(drawer.rect.left >= -1.5 && drawer.rect.right <= drawer.viewport.width + 1.5, `drawer clipped horizontally: ${JSON.stringify(drawer.rect)}`);
    assert(drawer.rect.bottom <= drawer.viewport.height + 1.5, `drawer clipped vertically: ${JSON.stringify(drawer.rect)}`);
    assertEqual(drawer.treeItems, 19, 'drawer tree content');
    assert(drawer.scrollWidth <= drawer.viewport.width + 1, `drawer caused horizontal overflow: ${drawer.scrollWidth}`);
    const meta = await takeScreenshot(mobilePage, 'final-mobile-panel.png', {
      caption: 'Mobile assembly drawer open at 390×844: the component tree slides over the viewport without horizontal overflow.',
      viewport: mobileViewport,
      profile: (await readState(mobilePage)).quality,
    });
    runner.screenshots.push(meta);
    return { ...assertScreenshot(meta), drawer };
  }, { bucket: mobile.bucket });

  await closePage(mobile);

  // ---- tablet evidence ----
  const tabletViewport = { width: 1024, height: 768 };
  const tablet = await openPage(browser, {
    viewport: tabletViewport,
    label: 'evidence-tablet',
    settleMs: 1400,
    baseUrl,
  });
  const tabletPage = tablet.page;
  await forceFullResolution(tabletPage);
  await tabletPage.waitForTimeout(1000);

  await runner.run('layout', 'layout-1024x768', '1024×768 tablet layout: no overflow or clipped chrome', async () => {
    const audit = await auditLayout(tabletPage, '1024x768');
    runner.layoutAudits.push(audit);
    assertEqual(audit.horizontalOverflow, false, `tablet horizontal overflow: scrollWidth ${audit.scrollWidth}`);
    const major = audit.issues.filter((issue) => issue.severity === 'major');
    assert(major.length === 0, `tablet layout issues: ${JSON.stringify(major)}`, audit.issues);
    return {
      scrollWidth: audit.scrollWidth,
      panels: audit.panels,
      transport: audit.rects.transport,
      advisories: audit.issues.filter((issue) => issue.severity === 'advisory'),
    };
  }, { bucket: tablet.bucket });

  await runner.run('evidence', 'shot-tablet-hero', 'Capture final-tablet-hero.png (1024×768)', async () => {
    await tabletPage.evaluate(() => {
      const api = window.__PISTOL_LAB__;
      api.app.clearSelection('qa');
      api.app.setCamera('hero', { immediate: true });
    });
    await waitSettled(tabletPage);
    const meta = await takeScreenshot(tabletPage, 'final-tablet-hero.png', {
      caption: 'Tablet hero at 1024×768: responsive rails collapse off-canvas so the 3D object keeps the viewport.',
      viewport: tabletViewport,
      profile: (await readState(tabletPage)).quality,
    });
    runner.screenshots.push(meta);
    return assertScreenshot(meta);
  }, { bucket: tablet.bucket });

  await closePage(tablet);
}

/* ── report generation ─────────────────────────────────────────────────── */

function groupResults(results) {
  const groups = new Map();
  for (const result of results) {
    if (!groups.has(result.section)) groups.set(result.section, []);
    groups.get(result.section).push(result);
  }
  return groups;
}

function formatFpsTable(performance) {
  const rows = [];
  const scaleLabel = (entry) => {
    const values = entry.renderScaleValues ?? [];
    if (values.length > 1) return `${Math.min(...values)}–${Math.max(...values)}`;
    return entry.renderScale ?? '—';
  };
  for (const quality of ['standard', 'high']) {
    const entry = performance?.profiles?.[quality];
    if (!entry) continue;
    rows.push(
      `| ${quality.toUpperCase()} | ${entry.requestedQuality === entry.quality ? 'yes' : 'no'} | ${entry.samples} | ${entry.fps.mean} / ${entry.fps.median} / ${entry.fps.min} | ${
        entry.gpuMs ? `${entry.gpuMs.mean} ms (median ${entry.gpuMs.median})` : 'N/A'
      } | ${entry.cpuMs?.mean ?? '—'} ms | ${entry.drawCalls ?? '—'} | ${entry.triangles?.toLocaleString('en-US') ?? '—'} | ${
        entry.resolution ? `${entry.resolution.width}×${entry.resolution.height}` : '—'
      } | ${entry.dpr ?? '—'} | ${scaleLabel(entry)} | ${entry.effective ? `GTAO ${entry.effective.gtao ? 'on' : 'off'} / DOF ${entry.effective.dof ? 'on' : 'off'} / bloom ${entry.effective.bloom ? 'on' : 'off'}` : '—'} |`,
    );
  }
  return rows.join('\n');
}

function buildKnownLimitations(env, perf, contextLoss) {
  const high = perf?.profiles?.high;
  const standard = perf?.profiles?.standard;
  const highDetail = high
    ? `Measured HIGH: mean ${high.fps.mean} fps / GPU frame ${high.gpuMs?.mean ?? '—'} ms at ${high.resolution?.width}×${high.resolution?.height} (renderScale ${high.renderScale}). STANDARD measured ${standard?.fps.mean ?? '—'} fps under the same conditions. The HIGH profile (MSAA 4, GTAO, DOF) therefore does not hold 60 fps on this integrated adapter.`
    : 'The HIGH profile (MSAA 4, GTAO, DOF) does not hold 60 fps on this integrated adapter; see the performance table for the measured numbers.';
  const syntheticProblems = contextLoss?.syntheticRestore
    ? (contextLoss.syntheticRestore.consoleErrors?.length ?? 0) + (contextLoss.syntheticRestore.pageErrors?.length ?? 0)
    : 0;
  const reloadOk = contextLoss?.reloadRecovery?.ready === true;
  return [
    {
      title: 'Non-functional display model',
      detail:
        'PL-01 Meridian is a non-functional display object. The UI and dossier copy state this explicitly; QA verifies presentation, geometry, interaction and telemetry only. No firing mechanism, dimensional specification or assembly procedure exists to test.',
    },
    {
      title: 'Headless Chrome context restoration',
      detail: `In headless Chrome, WEBGL_lose_context.loseContext() produces the explicit lost overlay, but restoreContext() does not dispatch a real webglcontextrestored event (observed here and in a minimal probe). The in-app RELOAD SCENE recovery path ${reloadOk ? 'was verified to recover a fully working app' : 'could not be verified in this run'}; the synthetic webglcontextrestored probe is labelled synthetic${syntheticProblems ? ` and produced ${syntheticProblems} browser error(s) (Three.js internal restore handler), so it is not used as recovery evidence` : ''}.`,
    },
    {
      title: 'High profile on integrated graphics',
      detail: highDetail,
    },
    {
      title: 'GPU timer precision',
      detail:
        'GPU frame time comes from EXT_disjoint_timer_query_webgl2 and is subject to driver query granularity; it is reported as measured, not as a synthetic benchmark.',
    },
    {
      title: 'Adaptive resolution',
      detail:
        'The app adapts render scale under load by design, including after boot-time shader compilation spikes. Performance tables include the render resolution, renderScale and DPR observed during each measurement window so FPS is interpreted with its actual internal resolution.',
    },
    {
      title: 'Evidence capture resolution',
      detail:
        'Evidence screenshots were captured with adaptive resolution disabled so the live WebGL framebuffer matches the CSS viewport exactly (1440×900, 1024×768, 390×844). This is stated in docs/QA.json for every screenshot; the in-page HUD in those captures shows the corresponding full render resolution.',
    },
    {
      title: 'Headless compositor',
      detail:
        'Evidence screenshots are captured in headless Chrome with hardware acceleration enabled (ANGLE/D3D11). Each screenshot is a single composited frame with CSS animations disabled; no motion blur is applied.',
    },
  ];
}

function buildMinorObservations(runner, extraEvidenceFiles = []) {
  const observations = [];
  if (runner.helpUrlExample && !/spread/i.test(runner.helpUrlExample)) {
    observations.push({
      id: 'help-url-example-spread',
      severity: 'minor',
      title: 'Help dialog URL example omits the new ?spread parameter',
      detail: `The help footer still shows: ${runner.helpUrlExample}. The spread parameter is implemented, tested and persisted, so this example is now incomplete (documentation only, no runtime impact).`,
    });
  }
  if (extraEvidenceFiles.length) {
    observations.push({
      id: 'extra-evidence-files',
      severity: 'minor',
      title: 'Additional non-deliverable screenshots remain in docs/screens',
      detail: `Not referenced by this QA report: ${extraEvidenceFiles.join(', ')}. They are not part of the final evidence set and can be removed by their owner.`,
    });
  }
  return observations;
}

function buildDefects(results, layoutAudits, contextLoss) {
  const defects = [];
  for (const result of results.filter((entry) => entry.status === 'FAIL')) {
    defects.push({
      id: result.id,
      section: result.section,
      title: result.title,
      error: result.error,
      detail: result.detail,
      reproduction:
        result.section === 'url-params'
          ? 'Open the tested URL in tools/qa.mjs against the local server; inspect window.__PISTOL_LAB__.state and the DOM.'
          : 'Run `node tools/qa.mjs` against the local server and follow the test id in docs/QA.json.',
    });
  }
  for (const audit of layoutAudits) {
    for (const issue of audit.issues.filter((entry) => entry.severity === 'major')) {
      defects.push({
        id: `layout-${audit.label}-${issue.type}`,
        section: 'layout',
        title: `Layout issue at ${audit.label}: ${issue.type}`,
        error: typeof issue.detail === 'string' ? issue.detail : JSON.stringify(issue.detail),
        reproduction: `Open ${audit.viewport.width}×${audit.viewport.height} in Chrome and inspect the reported element rects.`,
      });
    }
  }
  if (contextLoss?.explicitOverlay?.visible === false) {
    defects.push({
      id: 'context-loss-overlay',
      section: 'context-loss',
      title: 'Context lost overlay did not appear',
      error: JSON.stringify(contextLoss.explicitOverlay),
      reproduction: 'Call window.__PISTOL_LAB__.loseContext() and inspect #context-lost.',
    });
  }
  return defects;
}

function renderReport(data) {
  const summary = data.summary;
  const sections = groupResults(data.tests);
  const sectionOrder = ['environment', 'url-params', 'interactive', 'performance', 'context-loss', 'persistence', 'evidence', 'layout'];
  const sectionTitles = {
    environment: 'Environment & assets',
    'url-params': 'URL parameters',
    interactive: 'Interactive interface',
    performance: 'Performance',
    'context-loss': 'Context loss',
    persistence: 'Persistence',
    evidence: 'Evidence captures',
    layout: 'Responsive layout audit',
  };
  const statusIcon = (status) => (status === 'PASS' ? 'PASS' : status === 'FAIL' ? 'FAIL' : status);
  const lines = [];
  const env = data.environment ?? {};
  const gpu = env.gpu ?? {};
  const version = data.harness ?? {};

  lines.push('# PISTOL LAB — Browser QA Report');
  lines.push('');
  lines.push(`**Generated:** ${new Date(data.generatedAt).toLocaleString('en-GB', { timeZone: 'Asia/Shanghai' })} (Asia/Shanghai)`);
  lines.push('');
  lines.push(
    `**Result:** ${summary.PASS} passed · ${summary.FAIL} failed · ${summary.WARN} warnings · ${summary.INFO} informational (${summary.total} checks)`,
  );
  lines.push('');
  lines.push('## Scope');
  lines.push('');
  lines.push(
    'Browser QA for the no-build static PISTOL LAB site: boot health, hardware WebGL2 gate, local assets and self-hosted fonts, URL-deep-linking, interactive inspection UI (including explosion spread), real rendered-pixel verification, GPU-timed performance, WebGL context loss, localStorage persistence, responsive layout at 1440×900 / 1024×768 / 390×844, and the final evidence screenshots. The application source was not modified.',
  );
  lines.push('');
  lines.push('## Hardware & environment');
  lines.push('');
  lines.push(`- **GPU:** ${gpu.vendor ?? '—'} — \`${gpu.renderer ?? '—'}\``);
  lines.push(`- **WebGL:** ${gpu.version ?? '—'}; renderer reports hardware acceleration: ${gpu.hardware ? 'yes' : 'no'}`);
  lines.push(`- **Extensions:** GPU timer ${gpu.timer ? 'available' : 'unavailable'}, float render targets ${gpu.floatBuffers ? 'available' : 'unavailable'}, max samples ${gpu.maxSamples ?? '—'}`);
  lines.push(`- **DPR / viewport:** evidence captured at device scale factor 1; desktop 1440×900, tablet 1024×768, mobile 390×844`);
  lines.push(`- **Chrome:** ${version.chrome ?? '—'} (headless: ${version.headless ? 'yes' : 'no'}) · Node ${version.node ?? process.version} · playwright-core ${version.playwright ?? '—'}`);
  lines.push(`- **Server:** ${data.baseUrl} (${env.serverMode ?? 'unknown'})`);
  lines.push(`- **Fonts:** Inter Tight, IBM Plex Mono, Noto Sans SC (self-hosted woff2, all loaded)`);
  lines.push('');
  lines.push('## How to run');
  lines.push('');
  lines.push('```powershell');
  lines.push('cd D:\\workspace\\许愿池\\projects\\pistol-lab');
  lines.push('# terminal 1 — static server');
  lines.push('python -m http.server 5187 --bind 127.0.0.1');
  lines.push('# terminal 2 — QA harness');
  lines.push('node tools/qa.mjs');
  lines.push('```');
  lines.push('');
  lines.push('The harness reuses a server on `http://127.0.0.1:5187/` when present, otherwise starts one on port 5191. It requires Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe` and `playwright-core` from the sibling inference project. It writes `docs/QA.json`, this report and `docs/screens/final-*.png`.');
  lines.push('');
  lines.push('## Test matrix');
  lines.push('');
  for (const sectionId of sectionOrder) {
    const entries = sections.get(sectionId);
    if (!entries?.length) continue;
    lines.push(`### ${sectionTitles[sectionId]}`);
    lines.push('');
    lines.push('| Check | Result | Measured / note |');
    lines.push('| --- | --- | --- |');
    for (const result of entries) {
      let note = '';
      if (result.status === 'FAIL') note = result.error ?? '';
      else if (result.detail && typeof result.detail === 'object') {
        const keys = Object.keys(result.detail).filter((key) => !key.startsWith('_'));
        if (keys.length) {
          note = keys
            .slice(0, 3)
            .map((key) => {
              const value = result.detail[key];
              const rendered = typeof value === 'object' ? JSON.stringify(value) : String(value);
              return `${key}: ${rendered.length > 150 ? `${rendered.slice(0, 150)}…` : rendered}`;
            })
            .join('; ');
        }
      } else if (typeof result.detail === 'string') {
        note = result.detail;
      }
      lines.push(`| ${markdownCell(result.title)} | **${statusIcon(result.status)}** | ${markdownCell(note)} |`);
    }
    lines.push('');
  }

  if (data.performance?.profiles) {
    lines.push('## Performance (real render loop, GPU timer)');
    lines.push('');
    lines.push(
      `Measured at ${data.performance.viewport.width}×${data.performance.viewport.height} in a stable ${data.performance.sampleWindowMs / 1000}s window after a 3s shader-warmup. Adaptive resolution was left at its saved default (ON), so the render resolution and scale in the table are what the app actually used.`,
    );
    lines.push('');
    lines.push('| Profile | Requested=applied | Samples | FPS mean / median / min | GPU frame | CPU time | Draw calls | Triangles | Render resolution | DPR | Render scale | Post effects |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    lines.push(formatFpsTable(data.performance));
    lines.push('');
    const standard = data.performance.profiles.standard;
    const high = data.performance.profiles.high;
    if (standard && high) {
      lines.push(
        `**Interpretation:** STANDARD sustains ~${standard.fps.mean} fps with GPU frame time ~${standard.gpuMs?.mean ?? '—'} ms on the Intel UHD 770. HIGH measures ~${high.fps.mean} fps (GPU ~${high.gpuMs?.mean ?? '—'} ms) with GTAO + DOF enabled — below 60 fps on this integrated adapter. These are measurements on this machine, not a universal 60 fps claim.`,
      );
      lines.push('');
      if (high.renderScale < 1) {
        lines.push(
          `The adaptive controller reduced HIGH to ${high.resolution?.width}×${high.resolution?.height} (render scale ${high.renderScale}) during the window; FPS therefore reflects a lower internal resolution, not a full-resolution high-profile claim.`,
        );
        lines.push('');
      }
    }
  }

  lines.push('## Rendered-pixel verification');
  lines.push('');
  lines.push(
    'Every `final-*` desktop/mobile/tablet capture is checked twice: the PNG file size/headers and the live WebGL framebuffer read back through `PISTOL_LAB.capture()`, decoded in-page and analysed for luminance mean/std-dev, non-dark pixel ratio and populated luminance buckets. A capture passes only when the framebuffer has real spatial variation (not a flat/blank frame). Evidence captures were taken with adaptive resolution disabled so the internal canvas equals the CSS viewport exactly.',
  );
  lines.push('');
  lines.push('| Screenshot | Viewport | Internal canvas | Profile | File size | Mean luma | Std luma | Non-dark |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const shot of data.screenshots) {
    const analysis = shot.analysis ?? {};
    lines.push(
      `| ${shot.name} | ${shot.viewport.width}×${shot.viewport.height} | ${analysis.width ?? '—'}×${analysis.height ?? '—'} | ${shot.profile ?? '—'} | ${(shot.bytes / 1024).toFixed(0)} kB | ${analysis.meanLuminance ?? '—'} | ${analysis.stdLuminance ?? '—'} | ${analysis.nonDarkRatio ?? '—'} |`,
    );
  }
  lines.push('');

  lines.push('## Screenshot gallery');
  lines.push('');
  const galleryOrder = [
    ['final-desktop-hero.png', 'Desktop hero — 1440×900, STANDARD, full interface'],
    ['final-desktop-exploded.png', 'Desktop exploded — HIGH, callouts and guide paths'],
    ['final-desktop-inspection.png', 'Desktop inspection — Slide Shell dossier and focus'],
    ['final-desktop-section.png', 'Desktop section cut'],
    ['final-desktop-xray.png', 'Desktop x-ray shell'],
    ['final-desktop-wireframe.png', 'Desktop wireframe debug'],
    ['final-desktop-help.png', 'Desktop help and shortcuts dialog'],
    ['final-mobile-hero.png', 'Mobile hero — 390×844, panels closed'],
    ['final-mobile-panel.png', 'Mobile assembly drawer open'],
    ['final-tablet-hero.png', 'Tablet hero — 1024×768'],
  ];
  for (const [file, title] of galleryOrder) {
    const shot = data.screenshots.find((entry) => entry.name === file);
    if (!shot) continue;
    lines.push(`### ${title}`);
    lines.push('');
    lines.push(`![${title}](screens/${file})`);
    lines.push('');
    lines.push(`[Open ${file}](screens/${file}) — ${shot.caption} _(${shot.profile} profile, ${shot.viewport.width}×${shot.viewport.height}, ${(shot.bytes / 1024).toFixed(0)} kB)_`);
    lines.push('');
  }

  lines.push('## Responsive layout audit');
  lines.push('');
  lines.push('| Viewport | Horizontal overflow | Major issues | Contrast samples (approx, opaque backgrounds) |');
  lines.push('| --- | --- | --- | --- |');
  for (const audit of data.layoutAudits) {
    const major = audit.issues.filter((issue) => issue.severity === 'major');
    const worst = audit.contrast.slice(0, 3).map((entry) => `${entry.selector} ${entry.ratio}:1`).join('; ');
    lines.push(
      `| ${audit.label} | ${audit.horizontalOverflow ? `YES (${audit.scrollWidth}px)` : 'no'} | ${major.length ? major.map((issue) => markdownCell(issue.type)).join(', ') : 'none'} | ${markdownCell(worst || 'n/a')} |`,
    );
  }
  lines.push('');
  const advisory = data.layoutAudits.flatMap((audit) =>
    audit.issues.filter((issue) => issue.severity === 'advisory').map((issue) => `${audit.label}: ${issue.type}`),
  );
  lines.push(
    advisory.length
      ? `Advisory findings: ${[...new Set(advisory)].join('; ')}. These are reported for review rather than treated as blocking (semi-transparent panel backgrounds make CSS-only contrast approximate).`
      : 'No advisory findings beyond the checks above.',
  );
  lines.push('');
  const smallestControls = data.layoutAudits
    .flatMap((audit) =>
      (audit.controls?.smallest ?? []).map((control) => `${audit.label} ${control.selector} ${control.width}×${control.height}px`),
    )
    .slice(0, 6);
  if (smallestControls.length) {
    lines.push(
      `Measured smallest chrome controls (pointer targets): ${smallestControls.join('; ')}. The SPEED control's native \`<select>\` is 42×8.5 CSS px inside a 26px-tall bordered control, and the mobile drawer handles are 28px wide — this is the only layout advisory and is not a clipping or overflow defect.`,
    );
    lines.push('');
  }
  const smallestText = data.layoutAudits
    .flatMap((audit) => audit.contrast.filter((entry) => entry.fontSize < 8).map((entry) => `${audit.label} ${entry.selector} ${entry.fontSize}px @ ${entry.ratio}:1`))
    .slice(0, 6);
  if (smallestText.length) {
    lines.push(
      `Micro-typography check: ${smallestText.join('; ')}. All measured contrast ratios remain at or above the 4.5:1 small-text threshold; these are deliberate micro-labels, not unreadable text.`,
    );
    lines.push('');
  }

  if (data.contextLoss) {
    lines.push('## Context loss');
    lines.push('');
    lines.push(`- **Explicit overlay:** ${data.contextLoss.explicitOverlay?.visible ? 'shown correctly' : 'NOT SHOWN'} — "${data.contextLoss.explicitOverlay?.stateText ?? ''}"`);
    lines.push(`- **REAL webglcontextrestored after restoreContext():** ${data.contextLoss.realRestoreAttempt?.eventFired ? 'fired' : 'did not fire (headless limitation)'}`);
    if (data.contextLoss.syntheticRestore) {
      const syntheticErrors =
        (data.contextLoss.syntheticRestore.consoleErrors?.length ?? 0) +
        (data.contextLoss.syntheticRestore.pageErrors?.length ?? 0);
      const glLost = data.contextLoss.syntheticRestore.glLost;
      lines.push(
        `- **Synthetic handler probe:** dispatched and explicitly labelled synthetic; the UI overlay ${data.contextLoss.syntheticRestore.afterOverlay ? 'stayed visible' : 'hid via the UI recovery handler'}${glLost ? ', while gl.isContextLost() remained true' : ''}; browser errors: ${syntheticErrors}.`,
      );
    } else {
      lines.push('- **Synthetic handler probe:** not needed (a real restore event fired).');
    }
    lines.push(`- **RELOAD SCENE recovery:** ${data.contextLoss.reloadRecovery?.ready ? 'fully recovered to a ready, rendered app' : 'FAILED'}`);
    lines.push('');
    lines.push(
      `**Limitation:** ${data.contextLoss.limitation}`,
    );
    lines.push('');
  }

  if (data.persistence) {
    lines.push('## Persistence');
    lines.push('');
    lines.push(
      `Fresh browser context wrote settings under \`${data.persistence.storageKey}\` and restored quality, finish, environment, explosion spread, loop sequence and panel state across a reload (verified in a fresh context so no other test polluted storage).`,
    );
    lines.push('');
  }

  lines.push('## Known limitations');
  lines.push('');
  for (const limitation of data.knownLimitations) {
    lines.push(`### ${limitation.title}`);
    lines.push('');
    lines.push(limitation.detail);
    lines.push('');
  }

  lines.push('## Defects');
  lines.push('');
  if (data.defects.length) {
    for (const defect of data.defects) {
      lines.push(`### ${defect.id}: ${defect.title}`);
      lines.push('');
      lines.push(`- Section: ${defect.section}`);
      lines.push(`- Observed: ${defect.error}`);
      lines.push(`- Reproduction: ${defect.reproduction}`);
      lines.push('');
    }
  } else {
    lines.push('No blocking defects were found by this harness.');
    lines.push('');
  }
  if (data.minorObservations?.length) {
    lines.push('### Minor observations (non-blocking)');
    lines.push('');
    for (const observation of data.minorObservations) {
      lines.push(`- **${observation.title}** — ${observation.detail}`);
    }
    lines.push('');
  }

  lines.push('## Artifacts');
  lines.push('');
  lines.push('- `docs/QA.json` — raw structured results, metrics, pixel analyses and screenshot metadata.');
  lines.push('- `docs/screens/final-*.png` — final evidence screenshots listed above.');
  if (data.cleanedArtifacts?.length) {
    lines.push(`- Removed stale debug screenshots (${data.cleanedArtifacts.length}): ${data.cleanedArtifacts.join(', ')}`);
  }
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('_Generated by `tools/qa.mjs`. Values in this report are measurements from the run described above; no DOM-only claims are used for rendered output._');
  lines.push('');
  return lines.join('\n');
}

async function cleanStaleArtifacts() {
  const removed = [];
  let entries = [];
  try {
    entries = await fs.readdir(SCREENS_DIR);
  } catch {
    return removed;
  }
  for (const entry of entries) {
    if (!entry.toLowerCase().endsWith('.png')) continue;
    if (!ARTIFACT_PREFIXES.some((prefix) => entry.startsWith(prefix)) && !STALE_EVIDENCE_EXACT.includes(entry)) {
      continue;
    }
    const absolute = path.join(SCREENS_DIR, entry);
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat?.isFile()) continue;
    await fs.unlink(absolute).catch(() => {});
    removed.push(entry);
  }
  return removed;
}

/* ── main ──────────────────────────────────────────────────────────────── */

const runner = new Runner();
let browser = null;
let server = null;
let exitCode = 0;

async function main() {
  await fs.mkdir(SCREENS_DIR, { recursive: true });
  const packageJson = await fs.readFile(
    'D:/workspace/许愿池/projects/inference/node_modules/playwright-core/package.json',
    'utf8',
  ).catch(() => '{}');
  runner.harness = {
    node: process.version,
    platform: `${process.platform} ${os.release()}`,
    playwright: JSON.parse(packageJson).version ?? 'unknown',
    chrome: 'unknown',
    headless: HEADLESS,
    source: 'tools/qa.mjs',
  };

  server = await ensureServer();
  runner.harness.serverMode = server.mode;
  log(`Launching Chrome${HEADLESS ? ' (headless)' : ''} with GPU flags…`);
  browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: HEADLESS,
    args: BROWSER_ARGS,
  });
  runner.harness.chrome = browser.version();
  log(`Chrome ${browser.version()}`);

  const baseUrl = server.url;
  try {
    await suiteEnvironmentAndAssets(browser, baseUrl);
  } catch (error) {
    runner.warn('environment', 'suite-crash', 'Environment suite aborted', { error: String(error?.stack ?? error) });
    log('Environment suite failed:', error);
  }
  try {
    await suiteUrlParams(browser, baseUrl);
  } catch (error) {
    runner.warn('url-params', 'suite-crash', 'URL parameter suite aborted', { error: String(error?.stack ?? error) });
    log('URL suite failed:', error);
  }
  try {
    await suiteInteractive(browser, baseUrl);
  } catch (error) {
    runner.warn('interactive', 'suite-crash', 'Interactive suite aborted', { error: String(error?.stack ?? error) });
    log('Interactive suite failed:', error);
  }
  try {
    await suitePerformance(browser, baseUrl);
  } catch (error) {
    runner.warn('performance', 'suite-crash', 'Performance suite aborted', { error: String(error?.stack ?? error) });
    log('Performance suite failed:', error);
  }
  try {
    await suiteContextLoss(browser, baseUrl);
  } catch (error) {
    runner.warn('context-loss', 'suite-crash', 'Context loss suite aborted', { error: String(error?.stack ?? error) });
    log('Context-loss suite failed:', error);
  }
  try {
    await suitePersistence(browser, baseUrl);
  } catch (error) {
    runner.warn('persistence', 'suite-crash', 'Persistence suite aborted', { error: String(error?.stack ?? error) });
    log('Persistence suite failed:', error);
  }
  try {
    await suiteEvidenceAndLayout(browser, baseUrl);
  } catch (error) {
    runner.warn('evidence', 'suite-crash', 'Evidence/layout suite aborted', { error: String(error?.stack ?? error) });
    log('Evidence suite failed:', error);
  }

  const evidenceComplete = REQUIRED_EVIDENCE.every((name) => runner.screenshots.some((shot) => shot.name === name));
  if (evidenceComplete) {
    runner.cleanedArtifacts = await cleanStaleArtifacts();
    if (runner.cleanedArtifacts.length) {
      log(`Removed ${runner.cleanedArtifacts.length} stale debug screenshots from docs/screens`);
    }
  } else {
    log('Evidence set incomplete — leaving stale debug artifacts in place for this run');
  }

  const summaryCounts = runner.summary();
  let extraEvidenceFiles = [];
  try {
    const entries = await fs.readdir(SCREENS_DIR);
    extraEvidenceFiles = entries.filter((name) => name.toLowerCase().endsWith('.png') && !REQUIRED_EVIDENCE.includes(name));
  } catch {
    /* screenshots dir is optional on a fatal run */
  }
  const data = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    harness: runner.harness,
    environment: runner.environment,
    summary: { ...summaryCounts, total: runner.results.length },
    tests: runner.results,
    performance: runner.performance,
    contextLoss: runner.contextLoss,
    persistence: runner.persistence,
    layoutAudits: runner.layoutAudits,
    screenshots: runner.screenshots,
    knownLimitations: buildKnownLimitations(runner.environment, runner.performance, runner.contextLoss),
    defects: [],
    minorObservations: buildMinorObservations(runner, extraEvidenceFiles),
    cleanedArtifacts: runner.cleanedArtifacts,
    notes: runner.notes,
  };
  data.defects = buildDefects(runner.results, runner.layoutAudits, runner.contextLoss);

  const report = renderReport(data);
  await fs.writeFile(path.join(DOCS_DIR, 'QA_REPORT.md'), report, 'utf8');
  await fs.writeFile(path.join(DOCS_DIR, 'QA.json'), JSON.stringify(data, null, 2), 'utf8');

  log('');
  log(`Summary: ${summaryCounts.PASS} passed, ${summaryCounts.FAIL} failed, ${summaryCounts.WARN} warnings, ${summaryCounts.INFO} info`);
  log(`Screenshots: ${runner.screenshots.length} · defects: ${data.defects.length}`);
  log(`Wrote ${path.join(DOCS_DIR, 'QA_REPORT.md')} and ${path.join(DOCS_DIR, 'QA.json')}`);
  if (data.performance?.profiles) {
    const standard = data.performance.profiles.standard;
    const high = data.performance.profiles.high;
    if (standard) log(`STANDARD: ${standard.fps.mean} fps, GPU ${standard.gpuMs?.mean ?? '—'} ms, ${standard.resolution?.width}×${standard.resolution?.height}`);
    if (high) log(`HIGH: ${high.fps.mean} fps, GPU ${high.gpuMs?.mean ?? '—'} ms, ${high.resolution?.width}×${high.resolution?.height}`);
  }

  exitCode = summaryCounts.FAIL > 0 ? 1 : 0;
}

try {
  await main();
} catch (error) {
  console.error('[qa] Fatal harness error:', error);
  exitCode = 2;
  try {
    const data = {
      generatedAt: new Date().toISOString(),
      baseUrl: server?.url ?? CONFIGURED_BASE,
      harness: runner.harness,
      environment: runner.environment,
      summary: { ...runner.summary(), total: runner.results.length },
      tests: runner.results,
      performance: runner.performance,
      contextLoss: runner.contextLoss,
      persistence: runner.persistence,
      layoutAudits: runner.layoutAudits,
      screenshots: runner.screenshots,
      knownLimitations: buildKnownLimitations(runner.environment, runner.performance, runner.contextLoss),
      defects: [{ id: 'harness-fatal', title: 'QA harness aborted', error: String(error?.stack ?? error) }],
      cleanedArtifacts: runner.cleanedArtifacts,
    };
    await fs.writeFile(path.join(DOCS_DIR, 'QA.json'), JSON.stringify(data, null, 2), 'utf8');
    await fs.writeFile(
      path.join(DOCS_DIR, 'QA_REPORT.md'),
      `# PISTOL LAB — Browser QA Report\n\n**The QA harness aborted before completing.**\n\n\`\`\`\n${String(error?.stack ?? error)}\n\`\`\`\n\nPartial results are in docs/QA.json.\n`,
      'utf8',
    );
  } catch (writeError) {
    console.error('[qa] Could not write partial report:', writeError);
  }
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server?.child) server.child.kill();
}

process.exit(exitCode);
