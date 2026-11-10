/**
 * WebGL2 rendering pipeline: physically based studio render, screen-space outline,
 * GTAO contact shading, depth of field, restrained bloom and a hand-written ACES
 * finishing pass with fine grain and vignette.
 *
 * The composer is rebuilt only when the render profile changes. Geometry and
 * environment data stay resident on the GPU between frames.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { FrameStats, GPUTimer } from './gpu.js';
import { clamp } from './utils.js';

const QUALITY_PROFILES = {
  standard: {
    label: 'STANDARD',
    msaa: 2,
    gtao: false,
    dof: false,
    bloom: true,
    bloomStrength: 0.13,
    bloomThreshold: 0.88,
    bloomRadius: 0.32,
    shadowSize: 1024,
    maxDpr: 1.35,
    targetFps: 56,
    maxScale: 1,
    minScale: 0.64,
  },
  high: {
    label: 'HIGH',
    msaa: 4,
    gtao: true,
    dof: true,
    bloom: true,
    bloomStrength: 0.2,
    bloomThreshold: 0.9,
    bloomRadius: 0.38,
    shadowSize: 2048,
    maxDpr: 1.75,
    targetFps: 56,
    maxScale: 1,
    minScale: 0.64,
  },
  cinematic: {
    label: 'CINEMATIC',
    msaa: 4,
    gtao: true,
    dof: true,
    bloom: true,
    bloomStrength: 0.26,
    bloomThreshold: 0.92,
    bloomRadius: 0.42,
    shadowSize: 2048,
    maxDpr: 2,
    targetFps: 44,
    maxScale: 1,
    minScale: 0.7,
  },
};

const FinishShader = {
  name: 'PL01FinishShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uExposure: { value: 1.0 },
    uGrain: { value: 0.018 },
    uVignette: { value: 0.32 },
    uChromatic: { value: 0.00035 },
    uContrast: { value: 1.02 },
    uSaturation: { value: 1.035 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uExposure;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uChromatic;
    uniform float uContrast;
    uniform float uSaturation;
    varying vec2 vUv;

    const mat3 ACESInputMat = mat3(
      0.59719, 0.07600, 0.02840,
      0.35458, 0.90834, 0.13383,
      0.04823, 0.01566, 0.83777
    );
    const mat3 ACESOutputMat = mat3(
       1.60475, -0.10208, -0.00327,
      -0.53108,  1.10813, -0.07276,
      -0.07367, -0.00605,  1.07602
    );

    vec3 RRTAndODTFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }

    vec3 acesFilmic(vec3 color) {
      color = ACESInputMat * color;
      color = RRTAndODTFit(color);
      color = ACESOutputMat * color;
      return clamp(color, 0.0, 1.0);
    }

    vec3 linearToSRGB(vec3 color) {
      vec3 low = color * 12.92;
      vec3 high = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(high, low, step(color, vec3(0.0031308)));
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float radius = dot(centered, centered);
      vec2 chromaticOffset = centered * radius * uChromatic;
      vec3 color;
      color.r = texture2D(tDiffuse, vUv + chromaticOffset).r;
      color.g = texture2D(tDiffuse, vUv).g;
      color.b = texture2D(tDiffuse, vUv - chromaticOffset).b;

      color *= uExposure;
      color = acesFilmic(color);

      // A restrained grade: tiny contrast and saturation, no colour cast.
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, uSaturation);
      color = (color - 0.5) * uContrast + 0.5;
      color = clamp(color, 0.0, 1.0);

      // Optical vignette, weighted towards the corners only.
      float vignette = smoothstep(0.78, 0.12, length(centered * vec2(1.05, 1.25)));
      color *= mix(1.0, vignette, uVignette);

      vec3 srgb = linearToSRGB(color);

      // Fine monochrome grain, strongest in the mids and shadows.
      float grainNoise = hash12(gl_FragCoord.xy + fract(uTime) * 431.37) - 0.5;
      float grainWeight = 0.35 + (1.0 - luma) * 0.65;
      srgb += grainNoise * uGrain * grainWeight;

      gl_FragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
    }
  `,
};

export class RenderPipeline {
  constructor({ canvas, gl, info, scene, camera, state, model, onContextEvent }) {
    this.canvas = canvas;
    this.gl = gl;
    this.info = info;
    this.scene = scene;
    this.camera = camera;
    this.state = state;
    this.model = model;
    this.onContextEvent = onContextEvent;
    this.quality = state.values.quality;
    this.profile = QUALITY_PROFILES[this.quality] ?? QUALITY_PROFILES.high;
    this.renderScale = 1;
    this.effective = {
      gtao: this.profile.gtao,
      dof: this.profile.dof,
      bloom: this.profile.bloom,
    };
    this.adaptiveCooldown = 0;
    this.lowSamples = 0;
    this.highSamples = 0;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.pixelRatio = 1;
    this.contextLost = false;
    this.outlineIds = [];
    this.dofFocus = 6;
    this.time = 0;
    this.stats = new FrameStats();
    this.gpuTimer = new GPUTimer(gl);
    this.stats.onSample = (sample) => this._onPerformanceSample(sample);
    this.contextListeners = [];

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      context: gl,
      antialias: false,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setClearColor(0x070808, 1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.localClippingEnabled = true;
    this.renderer.info.autoReset = false;
    this.renderer.autoClear = true;

    this._attachContextEvents();
    this._buildComposer();
    this.resize(window.innerWidth, window.innerHeight);
  }

  _attachContextEvents() {
    this._onLost = (event) => {
      event.preventDefault();
      this.contextLost = true;
      this.onContextEvent?.('lost', event);
    };
    this._onRestored = () => {
      this.contextLost = false;
      try {
        this.renderer.resetState();
        this._buildComposer();
        this.resize(this.width, this.height);
        this.setOutline(this.outlineIds);
        this.onContextEvent?.('restored');
      } catch (error) {
        this.onContextEvent?.('error', error);
      }
    };
    this.canvas.addEventListener('webglcontextlost', this._onLost, false);
    this.canvas.addEventListener('webglcontextrestored', this._onRestored, false);
  }

  _disposeComposer() {
    if (!this.composer) return;
    for (const pass of this.composer.passes) pass.dispose?.();
    this.composer.dispose?.();
    this.composer = null;
    this.outlinePass = null;
    this.gtaoPass = null;
    this.bokehPass = null;
    this.bloomPass = null;
    this.finishPass = null;
    this.renderPass = null;
  }

  _buildComposer() {
    this._disposeComposer();
    this.profile = QUALITY_PROFILES[this.quality] ?? QUALITY_PROFILES.high;
    const width = Math.max(2, Math.floor(this.width));
    const height = Math.max(2, Math.floor(this.height));
    const target = new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.HalfFloatType,
      samples: this.profile.msaa,
      depthBuffer: true,
      stencilBuffer: false,
    });
    target.texture.name = 'PL01.Composer';
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.renderToScreen = true;

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    this.outlinePass = new OutlinePass(new THREE.Vector2(width, height), this.scene, this.camera);
    this.outlinePass.edgeStrength = 1.8;
    this.outlinePass.edgeGlow = 0.0;
    this.outlinePass.edgeThickness = 0.45;
    this.outlinePass.pulsePeriod = 0;
    this.outlinePass.visibleEdgeColor.set('#cdb083');
    this.outlinePass.hiddenEdgeColor.set('#4e4230');
    this.outlinePass.selectedObjects = [];
    this.composer.addPass(this.outlinePass);

    this.gtaoPass = new GTAOPass(this.scene, this.camera, width, height);
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = 0.85;
    this.gtaoPass.updateGtaoMaterial({
      radius: 0.28,
      distanceExponent: 1.2,
      thickness: 1.0,
      distanceFallOff: 1.0,
      scale: 1.0,
      samples: 16,
    });
    this.gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2.2,
      normalPhi: 3.2,
      radius: 4,
      rings: 2,
      samples: 16,
    });
    this.gtaoPass.enabled = this.profile.gtao;
    this.composer.addPass(this.gtaoPass);

    this.bokehPass = new BokehPass(this.scene, this.camera, {
      focus: 6.0,
      aperture: 0.0018,
      maxblur: 0.0055,
    });
    this.bokehPass.enabled = this.profile.dof;
    this.composer.addPass(this.bokehPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      this.profile.bloomStrength,
      this.profile.bloomRadius,
      this.profile.bloomThreshold,
    );
    this.bloomPass.enabled = this.profile.bloom;
    this.composer.addPass(this.bloomPass);

    this.finishPass = new ShaderPass(FinishShader);
    this.finishPass.material.toneMapped = false;
    this.finishPass.material.depthTest = false;
    this.finishPass.material.depthWrite = false;
    this.finishPass.uniforms.uExposure.value = 1.0;
    this.finishPass.uniforms.uGrain.value = this.state.values.grain ? 0.018 : 0;
    this.composer.addPass(this.finishPass);

    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(width, height);
    if (this.outlineIds.length) this.setOutline(this.outlineIds);
  }

  applyQuality(quality) {
    if (!QUALITY_PROFILES[quality]) return;
    this.quality = quality;
    this.renderScale = 1;
    this.lowSamples = 0;
    this.highSamples = 0;
    this.adaptiveCooldown = 0;
    this.profile = QUALITY_PROFILES[quality];
    this.effective = {
      gtao: this.profile.gtao,
      dof: this.profile.dof,
      bloom: this.profile.bloom,
    };
    this._buildComposer();
    this.resize(this.width, this.height);
    this.state.set({ quality });
  }

  _computePixelRatio() {
    const device = window.devicePixelRatio || 1;
    const cap = this.profile.maxDpr;
    const mobileCap = window.innerWidth <= 700 ? Math.min(cap, 1.5) : cap;
    return clamp(Math.min(device, mobileCap) * this.renderScale, 0.55, 2);
  }

  resize(width, height) {
    this.width = Math.max(2, Math.floor(width));
    this.height = Math.max(2, Math.floor(height));
    this.pixelRatio = this._computePixelRatio();
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.pixelRatio);
      this.composer.setSize(this.width, this.height);
    }
    if (this.outlinePass) {
      this.outlinePass.setSize(
        Math.floor(this.width * this.pixelRatio),
        Math.floor(this.height * this.pixelRatio),
      );
    }
    if (this.finishPass) {
      this.finishPass.uniforms.uResolution.value.set(
        Math.floor(this.width * this.pixelRatio),
        Math.floor(this.height * this.pixelRatio),
      );
    }
  }

  setOutline(ids = []) {
    this.outlineIds = [...ids];
    if (!this.outlinePass) return;
    const roots = [];
    for (const id of this.outlineIds) {
      const part = this.model.getPart(id);
      if (part && !part.hidden) roots.push(part.pivot);
    }
    this.outlinePass.selectedObjects = roots;
  }

  setFocusDistance(distance) {
    this.dofFocus = clamp(distance, 0.5, 30);
    if (this.bokehPass) {
      this.bokehPass.uniforms.focus.value = this.dofFocus;
    }
  }

  setGrain(enabled) {
    if (this.finishPass) this.finishPass.uniforms.uGrain.value = enabled ? 0.018 : 0;
  }

  setExposure(exposure) {
    if (this.finishPass) this.finishPass.uniforms.uExposure.value = exposure;
  }

  setPostFlags({ gtao, dof, bloom } = {}) {
    if (gtao !== undefined && this.gtaoPass) {
      this.effective.gtao = gtao && this.profile.gtao;
      this.gtaoPass.enabled = this.effective.gtao;
    }
    if (dof !== undefined && this.bokehPass) {
      this.effective.dof = dof && this.profile.dof;
      this.bokehPass.enabled = this.effective.dof;
    }
    if (bloom !== undefined && this.bloomPass) {
      this.effective.bloom = bloom && this.profile.bloom;
      this.bloomPass.enabled = this.effective.bloom;
    }
  }

  _onPerformanceSample(sample) {
    if (!this.state.values.adaptive) return;
    if (this.adaptiveCooldown > 0) {
      this.adaptiveCooldown -= sample.sampleSeconds;
      return;
    }
    const target = this.profile.targetFps;
    const fps = sample.averageFps || sample.fps;
    if (fps < target * 0.82) {
      this.lowSamples += 1;
      this.highSamples = 0;
    } else if (fps > target * 1.03) {
      this.highSamples += 1;
      this.lowSamples = 0;
    } else {
      this.lowSamples = 0;
      this.highSamples = 0;
    }

    if (this.lowSamples >= 1) {
      this.lowSamples = 0;
      this.adaptiveCooldown = 1.35;
      if (this.renderScale > this.profile.minScale + 0.01) {
        this.renderScale = clamp(this.renderScale - 0.1, this.profile.minScale, this.profile.maxScale);
        this.resize(this.width, this.height);
        return;
      }
      if (this.effective.dof) {
        this.setPostFlags({ dof: false });
        return;
      }
      if (this.effective.gtao) {
        this.setPostFlags({ gtao: false });
        return;
      }
      if (this.bloomPass) this.bloomPass.strength = Math.max(0.08, this.bloomPass.strength * 0.8);
    } else if (this.highSamples >= 8) {
      this.highSamples = 0;
      this.adaptiveCooldown = 2.0;
      if (this.renderScale < this.profile.maxScale - 0.01) {
        this.renderScale = clamp(this.renderScale + 0.04, this.profile.minScale, this.profile.maxScale);
        this.resize(this.width, this.height);
      }
    }
  }

  getMetrics() {
    const memory = this.renderer.info.memory;
    const render = this.renderer.info.render;
    const width = Math.floor(this.width * this.pixelRatio);
    const height = Math.floor(this.height * this.pixelRatio);
    const postBytes =
      width * height * 4 * 8 +
      (this.outlinePass ? width * height * 4 * 4 : 0) +
      (this.gtaoPass && this.gtaoPass.enabled ? width * height * 4 * 3 : 0) +
      (this.bokehPass && this.bokehPass.enabled ? width * height * 4 * 2 : 0);
    const vram = this.model.geometryBytes + (this.model.estimateMaterialsBytes?.() ?? 0) + postBytes;
    return {
      fps: this.stats.fps,
      averageFps: this.stats.averageFps,
      cpuMs: this.stats.cpuMs,
      gpuMs: this.stats.gpuMs,
      gpuTimer: this.gpuTimer.supported,
      drawCalls: render.calls,
      triangles: render.triangles,
      geometries: memory.geometries,
      textures: memory.textures,
      width,
      height,
      dpr: this.pixelRatio,
      renderScale: this.renderScale,
      vram,
      quality: this.quality,
      effective: { ...this.effective },
      msaa: this.profile.msaa,
    };
  }

  render(dt) {
    if (this.contextLost) return;
    this.time += dt;
    const start = performance.now();
    this.renderer.info.reset();
    this.gpuTimer.begin();
    if (this.finishPass) {
      this.finishPass.uniforms.uTime.value = this.time;
      this.finishPass.uniforms.uGrain.value = this.state.values.grain ? 0.018 : 0;
    }
    this.composer.render(dt);
    this.gpuTimer.end();
    const gpu = this.gpuTimer.poll();
    const cpu = performance.now() - start;
    this.stats.tick(dt, cpu, gpu);
  }

  async capture({ filename = 'pistol-lab-pl01.png', download = false } = {}) {
    // Render an extra fresh frame and read it synchronously before the browser
    // composites and clears the default framebuffer.
    this.render(0);
    const dataUrl = this.canvas.toDataURL('image/png');
    if (download) {
      const anchor = document.createElement('a');
      anchor.href = dataUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    }
    return dataUrl;
  }

  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this._onLost);
    this.canvas.removeEventListener('webglcontextrestored', this._onRestored);
    this.gpuTimer.dispose();
    this._disposeComposer();
    this.renderer.dispose();
  }
}

export { QUALITY_PROFILES };
