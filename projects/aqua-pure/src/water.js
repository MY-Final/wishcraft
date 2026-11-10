/**
 * AQUA PURE — water volume, world-horizontal free surface and pour effects.
 *
 * The liquid is a closed solid of revolution that follows the bottle exactly,
 * trimmed every frame by a world-space clipping plane. The free surface is a
 * separate world-space mesh rebuilt from the analytic bottle profile so it is
 * always horizontal (perpendicular to gravity), no matter how the bottle is
 * tilted. That is the core physical cue the brief asks for.
 *
 * Units: millimetres.
 */
import * as THREE from 'three';
import { CONFIG } from './config.js';
import {
  buildWaterProfilePoints,
  circleAreaBelow,
  clamp,
  gripDepth,
  innerRadiusAt,
  lerp,
  MOUTH_INNER_RADIUS,
} from './profile.js';

const B = CONFIG.bottle;
const W = CONFIG.water;

const UP = new THREE.Vector3(0, 1, 0);

function makeCircleTexture(size = 64) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,0.94)');
  gradient.addColorStop(0.32, 'rgba(245,253,255,0.8)');
  gradient.addColorStop(0.68, 'rgba(225,247,255,0.32)');
  gradient.addColorStop(1, 'rgba(200,240,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Irregular alpha silhouette for the puddle, so it never reads as a disc. */
function makePuddleAlphaTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const center = size / 2;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);

  let seed = 0x6d2b79f5;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 14; i += 1) {
    const angle = random() * Math.PI * 2;
    const distance = size * (0.03 + random() * 0.16);
    const radius = size * (0.2 + random() * 0.18);
    const x = center + Math.cos(angle) * distance;
    const y = center + Math.sin(angle) * distance;
    const gradient = ctx.createRadialGradient(x, y, radius * 0.1, x, y, radius);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.62, 'rgba(255,255,255,0.92)');
    gradient.addColorStop(0.86, 'rgba(255,255,255,0.5)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // A few darker cut-outs make the wet edge lobe in and out.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 7; i += 1) {
    const angle = random() * Math.PI * 2;
    const distance = size * (0.2 + random() * 0.22);
    const radius = size * (0.05 + random() * 0.09);
    ctx.beginPath();
    ctx.arc(center + Math.cos(angle) * distance, center + Math.sin(angle) * distance, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * A low-contrast sky/cloud reflection painted into the puddle. Real planar
 * reflection would need a second render pass; at this scale a soft, stretched
 * sky map plus the physical env term reads more like water than a flat tint.
 */
function makePuddleReflectionTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const sky = ctx.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, '#dff4ff');
  sky.addColorStop(0.35, '#a9d8ed');
  sky.addColorStop(0.72, '#6fa9c0');
  sky.addColorStop(1, '#4f8299');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, size, size);

  let seed = 0x3c6ef372;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Soft cloud reflections, stretched horizontally by the water surface.
  for (let i = 0; i < 26; i += 1) {
    const x = random() * size;
    const y = size * (0.08 + random() * 0.52);
    const rx = 22 + random() * 90;
    const ry = 5 + random() * 20;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, rx);
    gradient.addColorStop(0, `rgba(255,255,255,${0.18 + random() * 0.25})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    ctx.translate(-x, -y);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // A distorted dark reflection of the bottle's shoulder.
  const bottleReflection = ctx.createLinearGradient(size * 0.08, 0, size * 0.38, 0);
  bottleReflection.addColorStop(0, 'rgba(33,52,37,0)');
  bottleReflection.addColorStop(0.4, 'rgba(33,52,37,0.2)');
  bottleReflection.addColorStop(0.75, 'rgba(33,52,37,0.08)');
  bottleReflection.addColorStop(1, 'rgba(33,52,37,0)');
  ctx.fillStyle = bottleReflection;
  ctx.fillRect(size * 0.04, size * 0.12, size * 0.4, size * 0.72);

  // A single soft sun glint.
  const glint = ctx.createRadialGradient(size * 0.62, size * 0.3, 0, size * 0.62, size * 0.3, size * 0.2);
  glint.addColorStop(0, 'rgba(255,255,250,0.5)');
  glint.addColorStop(0.3, 'rgba(255,252,235,0.18)');
  glint.addColorStop(1, 'rgba(255,252,235,0)');
  ctx.fillStyle = glint;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** White foam lace used at the impact point and as fine stream spray. */
function makeFoamTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  let seed = 0x9e3779b9;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 80; i += 1) {
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * size * 0.44;
    const x = size / 2 + Math.cos(angle) * radius;
    const y = size / 2 + Math.sin(angle) * radius * 0.66;
    const r = 2 + Math.pow(random(), 1.8) * 13;
    ctx.fillStyle = `rgba(245,253,255,${0.22 + random() * 0.6})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(240,252,255,0.4)');
  gradient.addColorStop(0.7, 'rgba(230,248,255,0.1)');
  gradient.addColorStop(1, 'rgba(230,248,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Vertical streaks used as a scrolling highlight on the falling stream. */
function makeFlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 64, 256);
  let seed = 0x51ee7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 18; i += 1) {
    const x = random() * 64;
    const y = random() * 256;
    const height = 18 + random() * 90;
    const width = 0.8 + random() * 2.6;
    const gradient = ctx.createLinearGradient(0, y, 0, y + height);
    gradient.addColorStop(0, 'rgba(240,252,255,0)');
    gradient.addColorStop(0.24, `rgba(240,252,255,${0.18 + random() * 0.34})`);
    gradient.addColorStop(0.78, `rgba(240,252,255,${0.1 + random() * 0.2})`);
    gradient.addColorStop(1, 'rgba(240,252,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, width, height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 4);
  texture.needsUpdate = true;
  return texture;
}

/** A tube whose radius tapers from mouth to impact, with a travelling wobble. */
function makeTaperedTube(
  curve,
  radius,
  tubularSegments = 48,
  radialSegments = 10,
  endScale = 0.55,
  time = 0,
) {
  const geometry = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const position = geometry.attributes.position;
  const center = new THREE.Vector3();
  const point = new THREE.Vector3();
  const ringCount = tubularSegments + 1;
  const radialCount = radialSegments + 1;
  for (let i = 0; i < ringCount; i += 1) {
    const t = i / tubularSegments;
    curve.getPointAt(t, center);
    const taper = lerp(1, endScale, Math.pow(t, 0.7));
    const wobble = 1 + Math.sin(t * 26 - time * 17) * 0.09 + Math.sin(t * 53 + time * 9) * 0.035;
    const neck = 1 - Math.pow(t, 0.55) * 0.06;
    for (let j = 0; j < radialCount; j += 1) {
      const index = i * radialCount + j;
      point.fromBufferAttribute(position, index);
      const angle = (j / radialSegments) * Math.PI * 2;
      const ridge = 1 + Math.sin(angle * 3 + t * 20 - time * 12) * 0.035;
      point.sub(center).multiplyScalar(taper * wobble * neck * ridge).add(center);
      // A little sideways sway keeps the silhouette from reading as a rod.
      point.x += Math.sin(t * Math.PI) * Math.sin(t * 16 - time * 4.2) * 0.7;
      point.z += Math.sin(t * Math.PI) * Math.cos(t * 13 - time * 3.1) * 0.45;
      position.setXYZ(index, point.x, point.y, point.z);
    }
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

export function createWaterSystem({ scene, bottleRoot, config = CONFIG } = {}) {
  const fullVolume = computeVolumeBelowLocalHeight(B.initialWaterTop);
  let volume = fullVolume * W.initialFraction;
  let poured = 0;
  let levelWorldY = B.initialWaterTop;
  let streamActive = false;
  let puddleTargetScale = 0;
  let surfaceRendered = false;
  let streamTime = 0;

  const foamTexture = makeFoamTexture(256);
  const flowTexture = makeFlowTexture();
  const puddleAlphaTexture = makePuddleAlphaTexture(512);

  // Plane equation: distance = (-1)·y + constant. Everything with y > constant
  // has negative signed distance and is cut away, leaving the water below H.
  const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), B.initialWaterTop);

  // ── water body: closed solid, clipped by the world-horizontal plane ─────
  const bodyPoints = buildWaterProfilePoints().map(([r, y]) => new THREE.Vector2(r, y));
  const bodyGeometry = new THREE.LatheGeometry(bodyPoints, B.radialSegments);
  displaceWaterBody(bodyGeometry);
  bodyGeometry.computeVertexNormals();

  const waterMaterial = new THREE.MeshPhysicalMaterial({
    color: W.color,
    roughness: W.roughness,
    metalness: 0,
    transmission: 1,
    thickness: 26,
    ior: W.ior,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    attenuationColor: new THREE.Color(0xb8e4ff),
    attenuationDistance: 240,
    envMapIntensity: 1.25,
    side: THREE.DoubleSide,
    depthWrite: false,
    clippingPlanes: [clipPlane],
    clipShadows: true,
  });

  const body = new THREE.Mesh(bodyGeometry, waterMaterial);
  body.name = 'water-body';
  body.renderOrder = 4;
  body.castShadow = false;
  body.receiveShadow = false;
  body.frustumCulled = false;
  bottleRoot.add(body);

  // A whisper of blue volume. The physical water surface stays pure
  // transmission; this translucent inner layer gives the liquid a readable
  // body against a bright meadow without turning the bottle milky.
  const tintMaterial = new THREE.MeshBasicMaterial({
    color: 0x9fd4ff,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
    clippingPlanes: [clipPlane],
  });
  const tint = new THREE.Mesh(bodyGeometry, tintMaterial);
  tint.name = 'water-tint';
  tint.renderOrder = 5;
  tint.frustumCulled = false;
  bottleRoot.add(tint);

  // ── world-space free surface + meniscus ────────────────────────────────
  const segments = W.surfaceSegments;
  const surfaceGeometry = new THREE.BufferGeometry();
  const surfacePositions = new Float32Array((segments * 2 + 1) * 3);
  surfaceGeometry.setAttribute('position', new THREE.BufferAttribute(surfacePositions, 3));
  const surfaceIndices = [];
  for (let i = 0; i < segments; i += 1) {
    const next = (i + 1) % segments;
    const b0 = i;
    const b1 = next;
    const i0 = segments + i;
    const i1 = segments + next;
    const c = segments * 2;
    surfaceIndices.push(b0, b1, i1, b0, i1, i0);
    surfaceIndices.push(i0, i1, c);
  }
  surfaceGeometry.setIndex(surfaceIndices);

  const surfaceMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xdff4ff,
    roughness: 0.02,
    metalness: 0,
    transmission: 0,
    opacity: 0.38,
    transparent: true,
    thickness: 1.8,
    ior: W.ior,
    clearcoat: 1,
    clearcoatRoughness: 0.015,
    envMapIntensity: 1.35,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const surface = new THREE.Mesh(surfaceGeometry, surfaceMaterial);
  surface.name = 'water-surface';
  surface.renderOrder = 6;
  surface.frustumCulled = false;
  surface.visible = false;
  scene.add(surface);

  const meniscusPositions = new Float32Array((segments + 1) * 3);
  const meniscusGeometry = new THREE.BufferGeometry();
  meniscusGeometry.setAttribute('position', new THREE.BufferAttribute(meniscusPositions, 3));
  const meniscus = new THREE.LineLoop(
    meniscusGeometry,
    new THREE.LineBasicMaterial({
      color: 0xdff6ff,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  meniscus.name = 'water-meniscus';
  meniscus.renderOrder = 7;
  meniscus.frustumCulled = false;
  meniscus.visible = false;
  scene.add(meniscus);

  // ── pouring stream ─────────────────────────────────────────────────────
  const streamGroup = new THREE.Group();
  streamGroup.name = 'water-stream';
  streamGroup.visible = false;
  scene.add(streamGroup);

  const streamMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xbde9ff,
    roughness: 0.018,
    metalness: 0,
    transmission: 0.5,
    thickness: 6,
    ior: W.ior,
    transparent: true,
    opacity: 0.74,
    clearcoat: 1,
    clearcoatRoughness: 0.012,
    envMapIntensity: 1.55,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const streamCoreMaterial = new THREE.MeshBasicMaterial({
    map: flowTexture,
    color: 0xe9fbff,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const streamFoamMaterial = new THREE.MeshBasicMaterial({
    map: flowTexture,
    color: 0xf2fdff,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  let streamMesh = null;
  let streamCore = null;
  let streamFoam = null;
  let lastStreamGeometry = null;
  let lastStreamCoreGeometry = null;

  // ── fine spray around the falling stream ───────────────────────────────
  const sprayCount = 220;
  const sprayPositions = new Float32Array(sprayCount * 3);
  const sprayVelocities = new Float32Array(sprayCount * 3);
  const sprayLife = new Float32Array(sprayCount);
  for (let i = 0; i < sprayCount; i += 1) sprayPositions[i * 3 + 1] = -1000;
  const sprayGeometry = new THREE.BufferGeometry();
  sprayGeometry.setAttribute('position', new THREE.BufferAttribute(sprayPositions, 3));
  const sprayMaterial = new THREE.PointsMaterial({
    size: 2.4,
    map: makeCircleTexture(64),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.NormalBlending,
    sizeAttenuation: true,
  });
  const spray = new THREE.Points(sprayGeometry, sprayMaterial);
  spray.name = 'water-stream-spray';
  spray.frustumCulled = false;
  scene.add(spray);
  let sprayCursor = 0;

  // ── splash particles ───────────────────────────────────────────────────
  const splashCount = W.splashCount;
  const splashPositions = new Float32Array(splashCount * 3);
  const splashVelocities = new Float32Array(splashCount * 3);
  const splashLife = new Float32Array(splashCount);
  for (let i = 0; i < splashCount; i += 1) splashPositions[i * 3 + 1] = -1000;
  const splashGeometry = new THREE.BufferGeometry();
  splashGeometry.setAttribute('position', new THREE.BufferAttribute(splashPositions, 3));
  const splashMaterial = new THREE.PointsMaterial({
    size: 3.4,
    map: makeCircleTexture(64),
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    blending: THREE.NormalBlending,
    sizeAttenuation: true,
  });
  const splash = new THREE.Points(splashGeometry, splashMaterial);
  splash.name = 'water-splash';
  splash.frustumCulled = false;
  scene.add(splash);
  let splashCursor = 0;

  // Softer, larger mist cloud around the impact; this is what makes a pour
  // read as pressure rather than a perfectly clean glass tube meeting a disc.
  const mistCount = 110;
  const mistPositions = new Float32Array(mistCount * 3);
  const mistVelocities = new Float32Array(mistCount * 3);
  const mistLife = new Float32Array(mistCount);
  for (let i = 0; i < mistCount; i += 1) mistPositions[i * 3 + 1] = -1000;
  const mistGeometry = new THREE.BufferGeometry();
  mistGeometry.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
  const mistMaterial = new THREE.PointsMaterial({
    size: 9,
    map: makeCircleTexture(64),
    color: 0xeafaff,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    blending: THREE.NormalBlending,
    sizeAttenuation: true,
  });
  const mist = new THREE.Points(mistGeometry, mistMaterial);
  mist.name = 'water-impact-mist';
  mist.frustumCulled = false;
  scene.add(mist);
  let mistCursor = 0;

  // ── puddle, wet ground, foam and ripple rings ──────────────────────────
  // A dark wet-soil decal sits under the water so the puddle darkens the turf
  // instead of floating on it as a flat translucent disc.
  const wetPatchMaterial = new THREE.MeshBasicMaterial({
    color: 0x10210f,
    transparent: true,
    opacity: 0.8,
    alphaMap: puddleAlphaTexture,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
  const wetPatch = new THREE.Mesh(new THREE.CircleGeometry(1, 96), wetPatchMaterial);
  wetPatch.name = 'water-wet-ground';
  wetPatch.rotation.set(-Math.PI / 2, 0, 0.32);
  wetPatch.position.set(160, 0.31, 45);
  wetPatch.scale.setScalar(0.001);
  wetPatch.visible = false;
  wetPatch.renderOrder = 1;
  scene.add(wetPatch);

  const puddleMaterial = new THREE.ShaderMaterial({
    name: 'AQUA_PURE_PUDDLE',
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: true,
    uniforms: {
      uAlpha: { value: puddleAlphaTexture },
      uTime: { value: 0 },
      uOpacity: { value: 0.88 },
      uSkyTop: { value: new THREE.Color('#8fd4ff') },
      uSkyHorizon: { value: new THREE.Color('#1679b0') },
      uDeep: { value: new THREE.Color('#04304a') },
      uSunDirection: { value: new THREE.Vector3(0.44, 0.78, 0.34).normalize() },
      uSunColor: { value: new THREE.Color('#fff3d6') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPosition;
      void main() {
        vUv = uv;
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAlpha;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uDeep;
      uniform vec3 uSunDirection;
      uniform vec3 uSunColor;
      varying vec2 vUv;
      varying vec3 vWorldPosition;

      void main() {
        float alphaMask = texture2D(uAlpha, vUv).g;
        vec3 viewDir = normalize(cameraPosition - vWorldPosition);

        // Rippled water normal: a handful of travelling cross-waves.
        float nx = sin(vUv.x * 42.0 + uTime * 1.55) * 0.032
                 + sin(vUv.y * 67.0 - uTime * 1.1) * 0.024;
        float nz = cos(vUv.y * 39.0 + uTime * 1.35) * 0.03
                 + cos(vUv.x * 58.0 - uTime * 0.85) * 0.022;
        vec3 normal = normalize(vec3(nx, 1.0, nz));

        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.2);
        vec3 sky = mix(uSkyHorizon, uSkyTop, clamp(vUv.y * 0.8 + 0.1, 0.0, 1.0));
        float cloud = sin(vUv.x * 13.0 + uTime * 0.18) * sin(vUv.y * 9.0 - uTime * 0.14);
        sky = mix(sky, vec3(1.0), smoothstep(0.15, 0.9, cloud * 0.5 + 0.5) * 0.26);

        vec3 color = mix(uDeep, sky, 0.6 + fresnel * 0.3);

        // Sun glint on the small wave facets.
        vec3 reflected = reflect(-viewDir, normal);
        float glint = pow(max(dot(reflected, normalize(uSunDirection)), 0.0), 80.0);
        color += uSunColor * glint * 1.15;

        // A soft, vertical bottle silhouette in the near-left lobe.
        float bottleReflection = (1.0 - smoothstep(0.0, 0.16, abs(vUv.x - 0.22)))
          * smoothstep(0.08, 0.38, vUv.y)
          * (1.0 - smoothstep(0.58, 0.84, vUv.y));
        color = mix(color, vec3(0.035, 0.075, 0.045), bottleReflection * 0.42);

        // A pair of soft concentric ripples keeps the surface alive.
        vec2 centered = vUv - 0.5;
        float rings = sin(length(centered * vec2(1.0, 0.72)) * 88.0 - uTime * 3.2);
        color += vec3(0.08, 0.12, 0.13) * smoothstep(0.7, 1.0, rings) * 0.22;

        float edge = smoothstep(0.0, 0.32, alphaMask);
        gl_FragColor = vec4(color, edge * uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 96), puddleMaterial);
  puddle.name = 'water-puddle';
  puddle.rotation.set(-Math.PI / 2, 0, 0.32);
  puddle.position.set(160, 0.52, 45);
  puddle.scale.setScalar(0.001);
  puddle.visible = false;
  puddle.renderOrder = 2;
  scene.add(puddle);

  const foamMaterial = new THREE.MeshBasicMaterial({
    map: foamTexture,
    color: 0xf2fdff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
  const impactFoam = new THREE.Mesh(new THREE.CircleGeometry(1, 64), foamMaterial);
  impactFoam.name = 'water-impact-foam';
  impactFoam.rotation.x = -Math.PI / 2;
  impactFoam.position.set(160, 0.66, 45);
  impactFoam.scale.setScalar(0.001);
  impactFoam.visible = false;
  impactFoam.renderOrder = 7;
  scene.add(impactFoam);
  let foamPhase = 0;

  const rippleMaterial = new THREE.MeshBasicMaterial({
    color: 0xdcf6ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ripples = [];
  const rippleCount = 5;
  for (let i = 0; i < rippleCount; i += 1) {
    const ripple = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64), rippleMaterial.clone());
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.set(160, 0.56, 45);
    ripple.visible = false;
    scene.add(ripple);
    ripples.push({ mesh: ripple, phase: i / rippleCount, speed: 0.68 + i * 0.08 });
  }

  // ── volume mathematics ─────────────────────────────────────────────────
  /**
   * Integrate the water volume below a horizontal world plane.
   * The plane is expressed in bottle-local space as n·p + d = 0.
   */
  function volumeBelowWorldPlane(worldY) {
    bottleRoot.updateWorldMatrix(true, false);
    const quaternion = new THREE.Quaternion();
    bottleRoot.getWorldQuaternion(quaternion);
    const n = UP.clone().applyQuaternion(quaternion.invert());
    const rootY = bottleRoot.getWorldPosition(new THREE.Vector3()).y;
    const d = rootY - worldY;
    let total = 0;
    const step = 1.25;
    for (let y = step / 2; y < B.lipTop; y += step) {
      const radius = Math.max(0.35, innerRadiusAt(y, 0));
      const signedDistance = n.y * y + d;
      total += circleAreaBelow(radius, signedDistance) * step;
    }
    return total;
  }

  function computeVolumeBelowLocalHeight(height) {
    let total = 0;
    const step = 1;
    for (let y = step / 2; y < B.lipTop; y += step) {
      const radius = Math.max(0.35, innerRadiusAt(y, 0));
      total += circleAreaBelow(radius, y - height) * step;
    }
    return total;
  }

  /** World height of the lowest point of the mouth rim. */
  function lowestMouthWorldY() {
    bottleRoot.updateWorldMatrix(true, false);
    const quaternion = new THREE.Quaternion();
    bottleRoot.getWorldQuaternion(quaternion);
    const n = UP.clone().applyQuaternion(quaternion.invert());
    const center = bottleRoot.localToWorld(new THREE.Vector3(0, B.lipTop, 0));
    return center.y - MOUTH_INNER_RADIUS * Math.hypot(n.x, n.z);
  }

  /** Invert the monotonic volume(H) curve for the current pose. */
  function heightForVolume(targetVolume) {
    if (targetVolume <= fullVolume * 1e-5) return null;
    bottleRoot.updateWorldMatrix(true, false);
    const rootY = bottleRoot.getWorldPosition(new THREE.Vector3()).y;
    let low = rootY - 180;
    let high = rootY + B.lipTop + 80;
    for (let i = 0; i < 24; i += 1) {
      const mid = (low + high) / 2;
      if (volumeBelowWorldPlane(mid) < targetVolume) low = mid;
      else high = mid;
    }
    return (low + high) / 2;
  }

  function capacityAtMouth() {
    const mouthY = lowestMouthWorldY();
    return Math.max(0, volumeBelowWorldPlane(mouthY - 0.12));
  }

  // ── dynamic free surface ───────────────────────────────────────────────
  const localPoint = new THREE.Vector3();
  const worldPoint = new THREE.Vector3();

  function updateSurface(worldY) {
    if (worldY === null || volume <= fullVolume * 2e-4) {
      surface.visible = false;
      meniscus.visible = false;
      surfaceRendered = false;
      return;
    }
    bottleRoot.updateWorldMatrix(true, false);
    const quaternion = new THREE.Quaternion();
    bottleRoot.getWorldQuaternion(quaternion);
    const n = UP.clone().applyQuaternion(quaternion.invert());
    const rootY = bottleRoot.getWorldPosition(new THREE.Vector3()).y;
    const d = rootY - worldY;

    const boundary = [];
    const cos = Math.cos;
    const sin = Math.sin;
    for (let i = 0; i < segments; i += 1) {
      const theta = (i / segments) * Math.PI * 2;
      const f = (y) => {
        const radius = Math.max(0.3, innerRadiusAt(y, theta));
        return n.x * radius * cos(theta) + n.y * y + n.z * radius * sin(theta) + d;
      };
      const fLow = f(0.05);
      const fHigh = f(B.lipTop - 0.4);
      if (fLow > 0 || fHigh < 0) {
        // The plane does not cut the side wall: clamp to the mouth rim.
        if (fHigh < 0) {
          const radius = Math.max(0.3, innerRadiusAt(B.lipTop - 0.4, theta) - 0.05);
          localPoint.set(radius * cos(theta), B.lipTop - 0.4, radius * sin(theta));
        } else {
          const radius = Math.max(0.3, innerRadiusAt(0.05, theta) - 0.05);
          localPoint.set(radius * cos(theta), 0.05, radius * sin(theta));
        }
        worldPoint.copy(localPoint);
        bottleRoot.localToWorld(worldPoint);
        boundary.push(worldPoint.clone());
        continue;
      }
      let lo = 0.05;
      let hi = B.lipTop - 0.4;
      for (let iteration = 0; iteration < 24; iteration += 1) {
        const midY = (lo + hi) / 2;
        if (f(midY) < 0) lo = midY;
        else hi = midY;
      }
      const y = (lo + hi) / 2;
      const radius = Math.max(0.3, innerRadiusAt(y, theta) - 0.05);
      localPoint.set(radius * cos(theta), y, radius * sin(theta));
      worldPoint.copy(localPoint);
      bottleRoot.localToWorld(worldPoint);
      boundary.push(worldPoint.clone());
    }

    const centroid = new THREE.Vector3();
    for (const point of boundary) centroid.add(point);
    centroid.multiplyScalar(1 / boundary.length);

    for (let i = 0; i < segments; i += 1) {
      const p = boundary[i];
      surfacePositions[i * 3] = p.x;
      surfacePositions[i * 3 + 1] = p.y;
      surfacePositions[i * 3 + 2] = p.z;

      const inner = centroid.clone().addScaledVector(p.clone().sub(centroid), 0.62);
      inner.y += W.meniscusRise * 0.32;
      surfacePositions[(segments + i) * 3] = inner.x;
      surfacePositions[(segments + i) * 3 + 1] = inner.y;
      surfacePositions[(segments + i) * 3 + 2] = inner.z;

      meniscusPositions[i * 3] = p.x;
      meniscusPositions[i * 3 + 1] = p.y + 0.03;
      meniscusPositions[i * 3 + 2] = p.z;
    }
    const centerIndex = segments * 2;
    const raisedCentre = centroid.clone();
    raisedCentre.y += W.meniscusRise;
    surfacePositions[centerIndex * 3] = raisedCentre.x;
    surfacePositions[centerIndex * 3 + 1] = raisedCentre.y;
    surfacePositions[centerIndex * 3 + 2] = raisedCentre.z;
    meniscusPositions[segments * 3] = meniscusPositions[0];
    meniscusPositions[segments * 3 + 1] = meniscusPositions[1];
    meniscusPositions[segments * 3 + 2] = meniscusPositions[2];

    surfaceGeometry.attributes.position.needsUpdate = true;
    surfaceGeometry.computeVertexNormals();
    surfaceGeometry.computeBoundingSphere();
    meniscusGeometry.attributes.position.needsUpdate = true;
    meniscusGeometry.computeBoundingSphere();

    surface.visible = true;
    meniscus.visible = true;
    surfaceRendered = true;
  }

  // ── stream + splash + puddle ───────────────────────────────────────────
  const mouthWorld = new THREE.Vector3();
  const spoutLocal = new THREE.Vector3(MOUTH_INNER_RADIUS * 0.86, B.lipTop - 1.2, 0);
  const landing = new THREE.Vector3();
  const control = new THREE.Vector3();

  function updateStream(dt, tiltAngle) {
    streamTime += dt;
    const active =
      streamActive &&
      volume > fullVolume * 0.0015 &&
      tiltAngle > THREE.MathUtils.degToRad(22);
    streamGroup.visible = active;
    if (!active) return;

    bottleRoot.updateWorldMatrix(true, false);
    mouthWorld.copy(spoutLocal);
    bottleRoot.localToWorld(mouthWorld);
    const spread = clamp(tiltAngle / THREE.MathUtils.degToRad(W.pourTiltDeg), 0, 1);
    landing.set(mouthWorld.x + 25 + 27 * spread, 0.7, mouthWorld.z + 18);
    control.set(
      (mouthWorld.x + landing.x) / 2 + 11,
      Math.max(26, mouthWorld.y * 0.52),
      (mouthWorld.z + landing.z) / 2 + 7,
    );

    const curve = new THREE.QuadraticBezierCurve3(mouthWorld.clone(), control.clone(), landing.clone());
    const geometry = makeTaperedTube(curve, W.streamRadius, 56, 12, 0.5, streamTime);
    const coreGeometry = makeTaperedTube(curve, W.streamRadius * 0.52, 46, 10, 0.42, streamTime);
    const foamGeometry = makeTaperedTube(curve, W.streamRadius * 1.03, 52, 12, 0.52, streamTime);

    if (!streamMesh) {
      streamMesh = new THREE.Mesh(geometry, streamMaterial);
      streamMesh.name = 'water-stream-surface';
      streamMesh.frustumCulled = false;
      streamMesh.renderOrder = 8;
      streamGroup.add(streamMesh);
      streamCore = new THREE.Mesh(coreGeometry, streamCoreMaterial);
      streamCore.name = 'water-stream-core';
      streamCore.frustumCulled = false;
      streamCore.renderOrder = 9;
      streamGroup.add(streamCore);
      streamFoam = new THREE.Mesh(foamGeometry, streamFoamMaterial);
      streamFoam.name = 'water-stream-foam';
      streamFoam.frustumCulled = false;
      streamFoam.renderOrder = 10;
      streamGroup.add(streamFoam);
    } else {
      streamMesh.geometry.dispose();
      streamMesh.geometry = geometry;
      streamCore.geometry.dispose();
      streamCore.geometry = coreGeometry;
      streamFoam.geometry.dispose();
      streamFoam.geometry = foamGeometry;
    }
    lastStreamGeometry = geometry;
    lastStreamCoreGeometry = coreGeometry;

    flowTexture.offset.y = -streamTime * 1.8;
    spawnSplash(dt);
    spawnSpray(curve, dt);
    spawnMist(dt);
    updatePuddleTarget();
  }

  const sprayPoint = new THREE.Vector3();

  function spawnSpray(curve, dt) {
    let budget = Math.max(0, Math.round(dt * 190));
    while (budget > 0) {
      const index = sprayCursor % sprayCount;
      sprayCursor += 1;
      const t = 0.12 + Math.random() * 0.8;
      curve.getPointAt(t, sprayPoint);
      const angle = Math.random() * Math.PI * 2;
      const radius = 1 + Math.random() * 4.5;
      sprayPositions[index * 3] = sprayPoint.x + Math.cos(angle) * radius;
      sprayPositions[index * 3 + 1] = sprayPoint.y + (Math.random() - 0.5) * 2;
      sprayPositions[index * 3 + 2] = sprayPoint.z + Math.sin(angle) * radius;
      sprayVelocities[index * 3] = Math.cos(angle) * (8 + Math.random() * 26);
      sprayVelocities[index * 3 + 1] = -8 + Math.random() * 26;
      sprayVelocities[index * 3 + 2] = Math.sin(angle) * (8 + Math.random() * 26);
      sprayLife[index] = 0.28 + Math.random() * 0.62;
      budget -= 1;
    }
  }

  function spawnMist(dt) {
    let budget = Math.max(0, Math.round(dt * 90));
    while (budget > 0) {
      const index = mistCursor % mistCount;
      mistCursor += 1;
      const angle = Math.random() * Math.PI * 2;
      mistPositions[index * 3] = landing.x + (Math.random() - 0.5) * 12;
      mistPositions[index * 3 + 1] = landing.y + 2 + Math.random() * 6;
      mistPositions[index * 3 + 2] = landing.z + (Math.random() - 0.5) * 12;
      mistVelocities[index * 3] = Math.cos(angle) * (6 + Math.random() * 16);
      mistVelocities[index * 3 + 1] = 4 + Math.random() * 18;
      mistVelocities[index * 3 + 2] = Math.sin(angle) * (6 + Math.random() * 16);
      mistLife[index] = 0.35 + Math.random() * 0.5;
      budget -= 1;
    }
  }

  function updateMist(dt) {
    for (let i = 0; i < mistCount; i += 1) {
      if (mistLife[i] <= 0) continue;
      mistLife[i] -= dt;
      mistVelocities[i * 3 + 1] -= 55 * dt;
      mistPositions[i * 3] += mistVelocities[i * 3] * dt;
      mistPositions[i * 3 + 1] += mistVelocities[i * 3 + 1] * dt;
      mistPositions[i * 3 + 2] += mistVelocities[i * 3 + 2] * dt;
      if (mistLife[i] <= 0) mistPositions[i * 3 + 1] = -1000;
    }
    mistGeometry.attributes.position.needsUpdate = true;
  }

  function updateSpray(dt) {
    for (let i = 0; i < sprayCount; i += 1) {
      if (sprayLife[i] <= 0) continue;
      sprayLife[i] -= dt;
      sprayVelocities[i * 3 + 1] -= 360 * dt;
      sprayPositions[i * 3] += sprayVelocities[i * 3] * dt;
      sprayPositions[i * 3 + 1] += sprayVelocities[i * 3 + 1] * dt;
      sprayPositions[i * 3 + 2] += sprayVelocities[i * 3 + 2] * dt;
      if (sprayPositions[i * 3 + 1] < 0.35 || sprayLife[i] <= 0) {
        sprayPositions[i * 3 + 1] = -1000;
        sprayLife[i] = 0;
      }
    }
    sprayGeometry.attributes.position.needsUpdate = true;
  }

  function spawnSplash(dt) {
    let budget = Math.max(1, Math.round(dt * 760));
    while (budget > 0) {
      const index = splashCursor % splashCount;
      splashCursor += 1;
      const angle = Math.random() * Math.PI * 2;
      const speed = 25 + Math.random() * 135;
      splashPositions[index * 3] = landing.x + (Math.random() - 0.5) * 11;
      splashPositions[index * 3 + 1] = landing.y + 1;
      splashPositions[index * 3 + 2] = landing.z + (Math.random() - 0.5) * 11;
      splashVelocities[index * 3] = Math.cos(angle) * speed * 0.7;
      splashVelocities[index * 3 + 1] = 28 + Math.random() * 150;
      splashVelocities[index * 3 + 2] = Math.sin(angle) * speed * 0.7;
      splashLife[index] = 0.32 + Math.random() * 0.58;
      budget -= 1;
    }
  }

  function updateSplash(dt) {
    for (let i = 0; i < splashCount; i += 1) {
      if (splashLife[i] <= 0) continue;
      splashLife[i] -= dt;
      splashVelocities[i * 3 + 1] -= 620 * dt;
      splashPositions[i * 3] += splashVelocities[i * 3] * dt;
      splashPositions[i * 3 + 1] += splashVelocities[i * 3 + 1] * dt;
      splashPositions[i * 3 + 2] += splashVelocities[i * 3 + 2] * dt;
      if (splashPositions[i * 3 + 1] < 0.4 || splashLife[i] <= 0) {
        splashPositions[i * 3 + 1] = -1000;
        splashLife[i] = 0;
      }
    }
    splashGeometry.attributes.position.needsUpdate = true;
  }

  function updatePuddleTarget() {
    const fraction = clamp(poured / fullVolume, 0, 1);
    puddleTargetScale = 42 + 150 * Math.sqrt(fraction);
    puddle.position.set(landing.x, 0.52, landing.z);
    wetPatch.position.set(landing.x, 0.3, landing.z);
    impactFoam.position.set(landing.x, 0.68, landing.z);
    for (const ripple of ripples) ripple.mesh.position.set(landing.x, 0.58, landing.z);
  }

  function updatePuddle(dt) {
    puddleMaterial.uniforms.uTime.value += dt;
    const streaming = streamGroup.visible;
    if (puddleTargetScale > 1) {
      puddle.visible = true;
      wetPatch.visible = true;
      const rate = streaming ? 2.2 : 1.3;
      const scale = Math.max(0.001, lerp(puddle.scale.x, puddleTargetScale, Math.min(1, dt * rate)));
      puddle.scale.set(scale, scale * 0.7, 1);
      wetPatch.scale.set(scale * 1.34, scale * 1.08, 1);
      puddleMaterial.uniforms.uOpacity.value = lerp(
        puddleMaterial.uniforms.uOpacity.value,
        streaming ? 0.82 : 0.74,
        Math.min(1, dt * 2),
      );
      wetPatchMaterial.opacity = lerp(
        wetPatchMaterial.opacity,
        streaming ? 0.8 : 0.52,
        Math.min(1, dt * 1.5),
      );
    } else {
      puddle.visible = false;
      wetPatch.visible = false;
    }

    if (streaming) {
      foamPhase += dt * 2.1;
      impactFoam.visible = true;
      const foamScale = 22 + Math.sin(foamPhase * 0.7) * 6 + Math.min(24, puddleTargetScale * 0.08);
      impactFoam.scale.setScalar(foamScale);
      impactFoam.rotation.z += dt * 0.45;
      foamMaterial.opacity = lerp(foamMaterial.opacity, 0.78, Math.min(1, dt * 4));
    } else {
      foamMaterial.opacity = lerp(foamMaterial.opacity, 0, Math.min(1, dt * 2.5));
      if (foamMaterial.opacity < 0.01) impactFoam.visible = false;
    }

    for (const ripple of ripples) {
      if (!streaming) {
        ripple.mesh.visible = false;
        continue;
      }
      ripple.phase = (ripple.phase + dt * ripple.speed) % 1;
      const scale = 4 + ripple.phase * puddleTargetScale * 1.45;
      ripple.mesh.visible = true;
      ripple.mesh.scale.set(scale, scale * 0.82, 1);
      ripple.mesh.material.opacity = 0.36 * (1 - ripple.phase);
    }
  }

  function displaceWaterBody(geometry) {
    const position = geometry.attributes.position;
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i);
      const radius = Math.hypot(point.x, point.z);
      if (radius < 1e-3) continue;
      const theta = Math.atan2(point.z, point.x);
      const shrink = gripDepth(point.y, theta);
      point.x *= (radius - shrink) / radius;
      point.z *= (radius - shrink) / radius;
      position.setXYZ(i, point.x, point.y, point.z);
    }
    position.needsUpdate = true;
  }

  function setFillFraction(fraction) {
    const clamped = clamp(fraction, 0, 1);
    volume = fullVolume * clamped;
    poured = Math.max(0, fullVolume - volume);
    if (volume <= 0) {
      puddleTargetScale = 186;
      puddle.position.set(160, 0.52, 45);
      puddle.scale.set(186, 130, 1);
      puddleMaterial.uniforms.uOpacity.value = 0.76;
      puddle.visible = true;
      wetPatch.position.set(160, 0.3, 45);
      wetPatch.scale.set(249, 202, 1);
      wetPatch.visible = true;
      wetPatchMaterial.opacity = 0.32;
    }
  }

  function reset() {
    volume = fullVolume * W.initialFraction;
    poured = 0;
    streamActive = false;
    streamGroup.visible = false;
    puddle.visible = false;
    wetPatch.visible = false;
    impactFoam.visible = false;
    puddle.scale.setScalar(0.001);
    wetPatch.scale.setScalar(0.001);
    puddleTargetScale = 0;
    foamMaterial.opacity = 0;
    for (const ripple of ripples) {
      ripple.mesh.visible = false;
      ripple.phase = 0;
    }
    for (let i = 0; i < splashCount; i += 1) {
      splashLife[i] = 0;
      splashPositions[i * 3 + 1] = -1000;
    }
    splashGeometry.attributes.position.needsUpdate = true;
    for (let i = 0; i < sprayCount; i += 1) {
      sprayLife[i] = 0;
      sprayPositions[i * 3 + 1] = -1000;
    }
    sprayGeometry.attributes.position.needsUpdate = true;
    for (let i = 0; i < mistCount; i += 1) {
      mistLife[i] = 0;
      mistPositions[i * 3 + 1] = -1000;
    }
    mistGeometry.attributes.position.needsUpdate = true;
  }

  function update(dt, { tiltAngle = 0, pouring = false } = {}) {
    streamActive = Boolean(pouring);
    bottleRoot.updateWorldMatrix(true, false);

    if (tiltAngle > 0.02) {
      const capacity = capacityAtMouth();
      if (volume > capacity) {
        poured += volume - capacity;
        volume = capacity;
      }
    }

    if (pouring && tiltAngle > THREE.MathUtils.degToRad(12)) {
      const drain = fullVolume * W.drainPerSecond * dt;
      const actual = Math.min(drain, volume);
      volume -= actual;
      poured += actual;
      if (volume < fullVolume * W.residualFraction) {
        volume = 0;
      }
    }

    const height = heightForVolume(volume);
    levelWorldY = height;
    if (height !== null) clipPlane.constant = height;
    else clipPlane.constant = -1000;
    updateSurface(height);
    updateStream(dt, tiltAngle);
    updateSplash(dt);
    updateSpray(dt);
    updateMist(dt);
    updatePuddle(dt);

    return {
      fill: fullVolume > 0 ? volume / fullVolume : 0,
      volumeMl: (fullVolume > 0 ? volume / fullVolume : 0) * 500,
      pouredMl: (fullVolume > 0 ? poured / fullVolume : 0) * 500,
      levelWorldY,
      streaming: streamGroup.visible,
      surfaceRendered,
    };
  }

  return {
    body,
    surface,
    meniscus,
    stream: streamGroup,
    puddle,
    update,
    reset,
    setFillFraction,
    getFillFraction: () => (fullVolume > 0 ? volume / fullVolume : 0),
    getVolumeMl: () => (fullVolume > 0 ? volume / fullVolume : 0) * 500,
    getPouredMl: () => (fullVolume > 0 ? poured / fullVolume : 0) * 500,
    getLevelWorldY: () => levelWorldY,
    getFullVolume: () => fullVolume,
    dispose() {
      bodyGeometry.dispose();
      waterMaterial.dispose();
      tintMaterial.dispose();
      surfaceGeometry.dispose();
      surfaceMaterial.dispose();
      meniscusGeometry.dispose();
      meniscus.material.dispose();
      if (streamMesh) {
        streamMesh.geometry.dispose();
        streamCore.geometry.dispose();
        streamFoam.geometry.dispose();
      }
      streamMaterial.dispose();
      streamCoreMaterial.dispose();
      streamFoamMaterial.dispose();
      splashGeometry.dispose();
      splashMaterial.map?.dispose();
      splashMaterial.dispose();
      sprayGeometry.dispose();
      sprayMaterial.map?.dispose();
      sprayMaterial.dispose();
      mistGeometry.dispose();
      mistMaterial.map?.dispose();
      mistMaterial.dispose();
      puddleAlphaTexture.dispose();
      puddle.geometry.dispose();
      puddleMaterial.dispose();
      wetPatch.geometry.dispose();
      wetPatchMaterial.alphaMap?.dispose();
      wetPatchMaterial.dispose();
      impactFoam.geometry.dispose();
      foamMaterial.map?.dispose();
      foamMaterial.dispose();
      foamTexture.dispose();
      flowTexture.dispose();
      for (const ripple of ripples) {
        ripple.mesh.geometry.dispose();
        ripple.mesh.material.dispose();
      }
    },
  };
}







