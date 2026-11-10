/**
 * Hardware WebGL2 gate and renderer telemetry.
 *
 * PISTOL LAB refuses to start on a software rasteriser. The context is requested
 * with `failIfMajorPerformanceCaveat`; we additionally inspect the unmasked
 * renderer string because some browser/driver combinations ignore the hint.
 */

const SOFTWARE_PATTERNS = [
  /swiftshader/i,
  /llvmpipe/i,
  /softpipe/i,
  /lavapipe/i,
  /software/i,
  /microsoft basic render/i,
  /mesa offscreen/i,
  /gdi generic/i,
  /angle \(google, vulkan 1\.3\.0 \(swiftshader/i,
];

export class WebGLSupportError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'WebGLSupportError';
    this.details = details;
  }
}

export function createHardwareContext(canvas) {
  if (!window.WebGL2RenderingContext) {
    throw new WebGLSupportError('WebGL2 is not available in this browser.', {
      version: 'WebGL2 unavailable',
      renderer: '—',
      reason: 'WEBGL2_UNAVAILABLE',
    });
  }

  const attributes = {
    alpha: false,
    antialias: false,
    depth: true,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: true,
    desynchronized: true,
  };

  let gl = canvas.getContext('webgl2', attributes);
  let usedCaveat = true;
  if (!gl) {
    // Retry once without the caveat so the error can describe what the machine
    // actually offered instead of a bare null. The result is still rejected if
    // it is software-backed.
    usedCaveat = false;
    gl = canvas.getContext('webgl2', { ...attributes, failIfMajorPerformanceCaveat: false });
  }

  if (!gl) {
    throw new WebGLSupportError(
      'A hardware-accelerated WebGL2 context could not be created. Software rendering is not used as a fallback.',
      {
        version: 'WebGL2 unavailable',
        renderer: '—',
        reason: usedCaveat ? 'CONTEXT_CREATION_FAILED' : 'CONTEXT_CREATION_FAILED_NO_CAVEAT',
      },
    );
  }

  const info = readGPUInfo(gl);
  const software = SOFTWARE_PATTERNS.some(
    (pattern) => pattern.test(info.renderer) || pattern.test(info.vendor),
  );

  if (software) {
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    throw new WebGLSupportError(
      'This browser is exposing a software WebGL rasteriser. PISTOL LAB requires hardware GPU acceleration.',
      {
        version: info.version,
        renderer: info.renderer,
        vendor: info.vendor,
        reason: 'SOFTWARE_RASTERISER_DETECTED',
        raw: info,
      },
    );
  }

  return { gl, info };
}

export function readGPUInfo(gl) {
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const vendor = debugInfo
    ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)
    : gl.getParameter(gl.VENDOR);
  const renderer = debugInfo
    ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
    : gl.getParameter(gl.RENDERER);
  const version = gl.getParameter(gl.VERSION);
  const shadingLanguage = gl.getParameter(gl.SHADING_LANGUAGE_VERSION);
  const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const maxSamples = gl.getParameter(gl.MAX_SAMPLES);
  const timer = Boolean(gl.getExtension('EXT_disjoint_timer_query_webgl2'));
  const floatBuffers = Boolean(gl.getExtension('EXT_color_buffer_float'));
  const floatBlend = Boolean(gl.getExtension('EXT_float_blend'));

  return {
    vendor: String(vendor ?? '—'),
    renderer: String(renderer ?? '—'),
    version: String(version ?? '—'),
    shadingLanguage: String(shadingLanguage ?? '—'),
    maxTextureSize,
    maxSamples,
    timer,
    floatBuffers,
    floatBlend,
    hardware: !SOFTWARE_PATTERNS.some(
      (pattern) => pattern.test(String(renderer)) || pattern.test(String(vendor)),
    ),
  };
}

/** Wraps EXT_disjoint_timer_query_webgl2. Returns null when unavailable. */
export class GPUTimer {
  constructor(gl) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.pending = [];
    this.active = null;
    this.lastMs = null;
    this.disjointCount = 0;
    this.supported = Boolean(this.ext);
  }

  begin() {
    if (!this.supported || this.active) return false;
    try {
      const query = this.gl.createQuery();
      if (!query) return false;
      this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
      this.active = query;
      return true;
    } catch {
      this.supported = false;
      return false;
    }
  }

  end() {
    if (!this.active) return false;
    try {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.pending.push(this.active);
      this.active = null;
      if (this.pending.length > 8) {
        const stale = this.pending.shift();
        this.gl.deleteQuery(stale);
      }
      return true;
    } catch {
      this.active = null;
      this.supported = false;
      return false;
    }
  }

  poll() {
    if (!this.supported) return null;
    const { gl, ext } = this;
    try {
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      if (disjoint) {
        this.disjointCount += 1;
        for (const query of this.pending) gl.deleteQuery(query);
        this.pending.length = 0;
        return null;
      }
      while (this.pending.length) {
        const query = this.pending[0];
        if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
        const ns = gl.getQueryParameter(query, gl.QUERY_RESULT);
        this.lastMs = Number(ns) / 1_000_000;
        gl.deleteQuery(query);
        this.pending.shift();
      }
    } catch {
      this.supported = false;
    }
    return this.lastMs;
  }

  dispose() {
    if (!this.supported) return;
    try {
      for (const query of this.pending) this.gl.deleteQuery(query);
      if (this.active) this.gl.deleteQuery(this.active);
    } catch {
      /* context may already be lost */
    }
    this.pending.length = 0;
    this.active = null;
  }
}

/**
 * A compact rolling statistics window. FPS and CPU time are measured with the
 * real animation loop, never simulated.
 */
export class FrameStats {
  constructor() {
    this.frames = 0;
    this.elapsed = 0;
    this.fps = 0;
    this.frameMs = 0;
    this.cpuMs = 0;
    this.gpuMs = null;
    this.history = [];
    this.sinceSample = 0;
    this.sampleSeconds = 0.5;
    this.onSample = null;
  }

  tick(delta, cpuMs, gpuMs) {
    this.frames += 1;
    this.elapsed += delta;
    this.sinceSample += delta;
    this.frameMs = delta * 1000;
    this.cpuMs = this.cpuMs ? this.cpuMs * 0.9 + cpuMs * 0.1 : cpuMs;
    if (Number.isFinite(gpuMs)) this.gpuMs = gpuMs;
    if (this.elapsed >= 0.25) {
      this.fps = this.frames / this.elapsed;
      this.history.push(this.fps);
      if (this.history.length > 12) this.history.shift();
      this.frames = 0;
      this.elapsed = 0;
    }
    if (this.sinceSample >= this.sampleSeconds) {
      this.sinceSample = 0;
      this.onSample?.(this);
    }
  }

  get averageFps() {
    if (!this.history.length) return this.fps;
    return this.history.reduce((sum, value) => sum + value, 0) / this.history.length;
  }

  reset() {
    this.frames = 0;
    this.elapsed = 0;
    this.history.length = 0;
  }
}
