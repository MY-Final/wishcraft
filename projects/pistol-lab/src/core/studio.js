/**
 * The PL-01 inspection studio: procedural cyclorama, plinth, lighting rig and
 * measurement guides. The environment is generated as an HDR scene and baked to
 * a PMREM cubemap on the GPU; no external HDR, image or texture assets are used.
 */

import * as THREE from 'three';
import {
  circlePoints,
  cylinder,
  hexPrism,
  lineSegmentsFromPairs,
  radialTickSegments,
  roundedBox,
  torus,
} from '../model/geometry.js';
import { ENVIRONMENT_PRESETS } from '../model/materials.js';
import { clamp, smoothstep } from '../core/utils.js';

const LIGHT_PRESETS = {
  neutral: {
    key: { color: '#fff2df', intensity: 2.7, position: [4.2, 6.2, 4.8] },
    fill: { color: '#c6d2dd', intensity: 0.95, position: [-5.2, 2.8, 2.4] },
    rim: { color: '#e7d5b8', intensity: 1.8, position: [-3.4, 3.6, -5.2] },
  },
  hard: {
    key: { color: '#fff1d8', intensity: 3.8, position: [3.4, 6.8, 3.2] },
    fill: { color: '#aebdca', intensity: 0.36, position: [-5.4, 2.2, 2.8] },
    rim: { color: '#fff0d2', intensity: 2.0, position: [-2.2, 4.4, -4.8] },
  },
  warm: {
    key: { color: '#ffd6a8', intensity: 3.0, position: [4.6, 5.6, 4.2] },
    fill: { color: '#c5a47d', intensity: 0.8, position: [-4.8, 2.6, 3.0] },
    rim: { color: '#ffe3bc', intensity: 1.4, position: [-3.8, 3.2, -5.4] },
  },
  cool: {
    key: { color: '#eaf3ff', intensity: 3.0, position: [4.0, 6.4, 4.0] },
    fill: { color: '#91a9c2', intensity: 1.15, position: [-5.0, 3.2, 2.2] },
    rim: { color: '#d3e4ff', intensity: 1.7, position: [-3.2, 4.0, -5.6] },
  },
};

function createBackdrop() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#050607') },
      horizonColor: { value: new THREE.Color('#171512') },
      bottomColor: { value: new THREE.Color('#070707') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPosition;
      void main() {
        vec3 direction = normalize(vWorldPosition);
        float h = direction.y;
        vec3 color = mix(bottomColor, horizonColor, smoothstep(-0.18, 0.02, h));
        color = mix(color, topColor, smoothstep(0.02, 0.78, h));
        float warmPool = smoothstep(0.6, 0.0, abs(direction.x + 0.32)) *
                         smoothstep(0.35, -0.08, h) * 0.018;
        color += vec3(0.055, 0.041, 0.026) * warmPool;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(28, 64, 40), material);
  mesh.name = 'studio_backdrop';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

function createContactShadow() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {},
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        float distanceToCenter = length((vUv - 0.5) * vec2(1.0, 1.65));
        float alpha = smoothstep(0.52, 0.1, distanceToCenter) * 0.52;
        gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(1.7, 64), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.928;
  mesh.renderOrder = 1;
  mesh.name = 'contact_shadow';
  return mesh;
}

function createSectionPlane() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      color: { value: new THREE.Color('#c8a46a') },
      opacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float opacity;
      varying vec2 vUv;
      void main() {
        vec2 grid = abs(fract(vUv * vec2(12.0, 8.0)) - 0.5);
        float lines = smoothstep(0.49, 0.5, max(grid.x, grid.y));
        float border = smoothstep(0.002, 0.012, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
        float alpha = (0.035 + lines * 0.12 + (1.0 - border) * 0.16) * opacity;
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.85), material);
  mesh.position.set(0, 0.08, 0.06);
  mesh.name = 'section_plane';
  mesh.visible = false;
  mesh.renderOrder = 4;
  return mesh;
}

export class Studio {
  constructor({ scene, renderer, model, state }) {
    this.scene = scene;
    this.renderer = renderer;
    this.model = model;
    this.state = state;
    this.environmentName = state.values.environment;
    this.environment = null;
    this.environmentRT = null;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
    this.disposables = [];
    this.environmentCache = new Map();
    this.sectionActive = false;
    this.selectedGuideId = null;
    this.quality = state.values.quality;

    this.scene.background = new THREE.Color('#070808');
    this.scene.fog = new THREE.FogExp2('#070808', 0.017);

    this.backdrop = createBackdrop();
    this.scene.add(this.backdrop);

    this.floor = this._createFloor();
    this.scene.add(this.floor);

    this.stage = this._createStage();
    this.scene.add(this.stage);

    this.contactShadow = createContactShadow();
    this.scene.add(this.contactShadow);

    this.lights = this._createLights();
    for (const light of Object.values(this.lights)) this.scene.add(light);

    this.guides = this._createGuides();
    this.scene.add(this.guides.group);

    this.sectionPlane = createSectionPlane();
    this.scene.add(this.sectionPlane);

    this.inspectionBay = this._createInspectionBay();
    this.scene.add(this.inspectionBay.group);

    this.dust = this._createDust();
    this.scene.add(this.dust.points);

    this.setEnvironment(this.environmentName, { immediate: true });
    this.setQuality(this.quality);
  }

  _createFloor() {
    // A matte Lambert floor avoids a large grazing-angle softbox reflection that
    // would otherwise turn the cyclorama into a bright beige wall.
    const material = new THREE.MeshLambertMaterial({
      color: '#050606',
    });
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(14, 96), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -1.3;
    mesh.receiveShadow = true;
    mesh.name = 'studio_floor';
    this.disposables.push(material);
    return mesh;
  }

  _createStage() {
    const group = new THREE.Group();
    group.name = 'inspection_plinth';

    const baseMaterial = new THREE.MeshPhysicalMaterial({
      color: '#080a0b',
      metalness: 0.22,
      roughness: 0.72,
      envMapIntensity: 0.08,
    });
    const topMaterial = new THREE.MeshPhysicalMaterial({
      color: '#101213',
      metalness: 0.16,
      roughness: 0.78,
      envMapIntensity: 0.06,
    });
    const insetMaterial = new THREE.MeshPhysicalMaterial({
      color: '#030404',
      metalness: 0.1,
      roughness: 0.84,
      envMapIntensity: 0.04,
    });
    const brassMaterial = new THREE.MeshPhysicalMaterial({
      color: '#9c7c4d',
      metalness: 1,
      roughness: 0.32,
      envMapIntensity: 1.15,
    });
    this.disposables.push(baseMaterial, topMaterial, insetMaterial, brassMaterial);

    const base = new THREE.Mesh(cylinder(1.9, 1.94, 0.26, 96), baseMaterial);
    base.position.y = -1.13;
    base.receiveShadow = true;
    base.castShadow = true;
    group.add(base);

    const top = new THREE.Mesh(cylinder(1.8, 1.84, 0.06, 96), topMaterial);
    top.position.y = -0.975;
    top.receiveShadow = true;
    top.castShadow = true;
    group.add(top);

    const inset = new THREE.Mesh(cylinder(1.64, 1.64, 0.018, 96), insetMaterial);
    inset.position.y = -0.938;
    inset.receiveShadow = true;
    group.add(inset);

    const brassRing = new THREE.Mesh(torus(1.82, 0.008, 6, 120), brassMaterial);
    brassRing.rotation.x = Math.PI / 2;
    brassRing.position.y = -0.941;
    group.add(brassRing);

    const innerRing = new THREE.Mesh(torus(1.65, 0.005, 6, 120), brassMaterial);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = -0.927;
    group.add(innerRing);

    const lineMaterial = new THREE.LineBasicMaterial({
      color: '#c2b296',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.disposables.push(lineMaterial);

    const ticks = radialTickSegments(1.78, 96, 0.04, -0.938);
    const tickLines = lineSegmentsFromPairs(ticks, lineMaterial);
    tickLines.name = 'plinth_ticks';
    group.add(tickLines);

    for (const radius of [0.4, 0.85, 1.3, 1.72]) {
      const points = circlePoints(radius, 160, -0.936);
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const ring = new THREE.Line(geometry, lineMaterial);
      ring.name = `plinth_ring_${radius}`;
      group.add(ring);
    }

    const crossPairs = [
      [new THREE.Vector3(-1.6, -0.936, 0), new THREE.Vector3(1.6, -0.936, 0)],
      [new THREE.Vector3(0, -0.936, -1.6), new THREE.Vector3(0, -0.936, 1.6)],
    ];
    const cross = lineSegmentsFromPairs(crossPairs, lineMaterial);
    group.add(cross);

    const boltGeometry = hexPrism(0.045, 0.018, 6);
    const bolts = new THREE.InstancedMesh(boltGeometry, brassMaterial, 8);
    const dummy = new THREE.Object3D();
    for (let index = 0; index < 8; index += 1) {
      const angle = (index / 8) * Math.PI * 2 + Math.PI / 8;
      dummy.position.set(Math.cos(angle) * 1.76, -0.935, Math.sin(angle) * 1.76);
      dummy.rotation.set(-Math.PI / 2, 0, angle);
      dummy.updateMatrix();
      bolts.setMatrixAt(index, dummy.matrix);
    }
    bolts.instanceMatrix.needsUpdate = true;
    group.add(bolts);

    // Subtle index tabs around the plinth edge.
    for (let index = 0; index < 4; index += 1) {
      const angle = (index / 4) * Math.PI * 2;
      const tab = new THREE.Mesh(roundedBox(0.2, 0.018, 0.055, 0.006, 2), brassMaterial);
      tab.position.set(Math.cos(angle) * 1.86, -1.0, Math.sin(angle) * 1.86);
      tab.rotation.y = -angle;
      group.add(tab);
    }

    group.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = child.name !== 'inspection_plinth';
        child.receiveShadow = true;
      }
    });
    return group;
  }

  _createLights() {
    const key = new THREE.DirectionalLight('#fff2df', 2.7);
    key.position.set(4.2, 6.2, 4.8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -3.8;
    key.shadow.camera.right = 3.8;
    key.shadow.camera.top = 3.4;
    key.shadow.camera.bottom = -2.8;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 18;
    key.shadow.bias = -0.00035;
    key.shadow.normalBias = 0.018;
    key.shadow.radius = 3;
    key.target.position.set(0, 0, 0);
    key.name = 'studio_key';

    const fill = new THREE.DirectionalLight('#c6d2dd', 0.95);
    fill.position.set(-5.2, 2.8, 2.4);
    fill.name = 'studio_fill';

    const rim = new THREE.DirectionalLight('#e7d5b8', 1.8);
    rim.position.set(-3.4, 3.6, -5.2);
    rim.name = 'studio_rim';

    const front = new THREE.DirectionalLight('#f4eee2', 0.7);
    front.position.set(1.8, 3.2, 7.5);
    front.name = 'studio_front';

    const cameraFill = new THREE.DirectionalLight('#ece7dc', 1.2);
    cameraFill.position.set(3.5, 2.5, 6);
    cameraFill.name = 'studio_camera_fill';

    const hemisphere = new THREE.HemisphereLight('#6f6658', '#070808', 0.5);
    hemisphere.name = 'studio_hemisphere';

    this.scene.add(key.target, front.target, cameraFill.target, hemisphere);
    return { key, fill, rim, front, cameraFill, hemisphere };
  }

  _createGuides() {
    const group = new THREE.Group();
    group.name = 'explosion_guides';
    group.visible = false;

    const data = this.model.getGuideData();
    const pairs = [];
    const crossPairs = [];
    for (const entry of data) {
      pairs.push([entry.from, entry.to]);
      const size = 0.028;
      crossPairs.push(
        [entry.to.clone().add(new THREE.Vector3(-size, 0, 0)), entry.to.clone().add(new THREE.Vector3(size, 0, 0))],
        [entry.to.clone().add(new THREE.Vector3(0, -size, 0)), entry.to.clone().add(new THREE.Vector3(0, size, 0))],
        [entry.to.clone().add(new THREE.Vector3(0, 0, -size)), entry.to.clone().add(new THREE.Vector3(0, 0, size))],
      );
    }
    const material = new THREE.LineDashedMaterial({
      color: '#c0ad8c',
      dashSize: 0.04,
      gapSize: 0.055,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const lines = lineSegmentsFromPairs(pairs, material);
    lines.computeLineDistances();
    lines.name = 'guide_paths';
    group.add(lines);

    const crossMaterial = new THREE.LineBasicMaterial({
      color: '#d6b879',
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const crosses = lineSegmentsFromPairs(crossPairs, crossMaterial);
    group.add(crosses);

    const highlightMaterial = new THREE.LineBasicMaterial({
      color: '#d8b77a',
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    const highlightGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const highlight = new THREE.Line(highlightGeometry, highlightMaterial);
    highlight.visible = false;
    highlight.name = 'guide_selected';
    group.add(highlight);

    this.disposables.push(material, crossMaterial, highlightMaterial);
    return {
      group,
      lines,
      crosses,
      highlight,
      lineMaterial: material,
      crossMaterial,
      highlightMaterial,
      data,
    };
  }

  setGuideSpread(spread) {
    if (!this.guides) return;
    const data = this.model.getGuideData(spread);
    this.guides.data = data;
    const linePositions = this.guides.lines.geometry.getAttribute('position');
    const crossPositions = this.guides.crosses.geometry.getAttribute('position');
    for (let index = 0; index < data.length; index += 1) {
      const { from, to } = data[index];
      linePositions.setXYZ(index * 2, from.x, from.y, from.z);
      linePositions.setXYZ(index * 2 + 1, to.x, to.y, to.z);
      const crossOffset = index * 6;
      const size = 0.028;
      const crossPoints = [
        [to.x - size, to.y, to.z, to.x + size, to.y, to.z],
        [to.x, to.y - size, to.z, to.x, to.y + size, to.z],
        [to.x, to.y, to.z - size, to.x, to.y, to.z + size],
      ];
      for (let crossIndex = 0; crossIndex < 3; crossIndex += 1) {
        const [ax, ay, az, bx, by, bz] = crossPoints[crossIndex];
        crossPositions.setXYZ(crossOffset + crossIndex * 2, ax, ay, az);
        crossPositions.setXYZ(crossOffset + crossIndex * 2 + 1, bx, by, bz);
      }
    }
    linePositions.needsUpdate = true;
    crossPositions.needsUpdate = true;
    this.guides.lines.geometry.computeBoundingSphere();
    this.guides.crosses.geometry.computeBoundingSphere();
    if (this.selectedGuideId) this.setSelectedGuide(this.selectedGuideId);
  }

  _createInspectionBay() {
    const group = new THREE.Group();
    group.name = 'inspection_bay';
    group.visible = false;

    const lineMaterial = new THREE.LineBasicMaterial({
      color: '#c8a46a',
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    const faintMaterial = new THREE.LineBasicMaterial({
      color: '#9a8a6c',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });

    const ring = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(circlePoints(1, 96, 0)),
      lineMaterial,
    );
    group.add(ring);
    const innerRing = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(circlePoints(0.92, 96, 0)),
      faintMaterial,
    );
    group.add(innerRing);

    const tickPairs = [];
    for (let index = 0; index < 12; index += 1) {
      const angle = (index / 12) * Math.PI * 2;
      const inner = index % 3 === 0 ? 0.86 : 0.93;
      tickPairs.push([
        new THREE.Vector3(Math.cos(angle) * inner, 0.002, Math.sin(angle) * inner),
        new THREE.Vector3(Math.cos(angle) * 1.04, 0.002, Math.sin(angle) * 1.04),
      ]);
    }
    group.add(lineSegmentsFromPairs(tickPairs, lineMaterial));

    const crossPairs = [
      [new THREE.Vector3(-1.1, 0.002, 0), new THREE.Vector3(1.1, 0.002, 0)],
      [new THREE.Vector3(0, 0.002, -1.1), new THREE.Vector3(0, 0.002, 1.1)],
    ];
    group.add(lineSegmentsFromPairs(crossPairs, faintMaterial));

    const diskMaterial = new THREE.MeshBasicMaterial({
      color: '#c8a46a',
      transparent: true,
      opacity: 0.025,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const disk = new THREE.Mesh(new THREE.CircleGeometry(1, 64), diskMaterial);
    disk.rotation.x = -Math.PI / 2;
    group.add(disk);

    this.disposables.push(lineMaterial, faintMaterial, diskMaterial);
    return { group, lineMaterial, faintMaterial, diskMaterial };
  }

  showInspectionBay(part, worldCenter) {
    if (!this.inspectionBay || !part) return;
    const radius = Math.max(part.size.x, part.size.z, 0.3) * 0.74 + 0.28;
    this.inspectionBay.group.position.set(
      worldCenter.x,
      worldCenter.y - part.size.y * 0.62,
      worldCenter.z,
    );
    this.inspectionBay.group.scale.setScalar(radius);
    this.inspectionBay.group.visible = true;
  }

  hideInspectionBay() {
    if (this.inspectionBay) this.inspectionBay.group.visible = false;
  }

  _createDust() {
    const count = 420;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    let seed = 0x5f3759df;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let index = 0; index < count; index += 1) {
      const angle = random() * Math.PI * 2;
      const radius = 1.0 + Math.pow(random(), 0.7) * 6.4;
      positions[index * 3] = Math.cos(angle) * radius;
      positions[index * 3 + 1] = -0.4 + random() * 4.4;
      positions[index * 3 + 2] = Math.sin(angle) * radius;
      seeds[index] = random();
      sizes[index] = 0.55 + random() * 1.1;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uOpacity: { value: 0.22 },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        attribute float aSize;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vFade;
        void main() {
          vec3 transformed = position;
          float phase = uTime * 0.07 + aSeed * 6.28318;
          transformed.x += sin(phase) * 0.22;
          transformed.z += cos(phase * 0.83) * 0.2;
          transformed.y += sin(phase * 0.47) * 0.16;
          vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = clamp(aSize * uPixelRatio * (36.0 / -mvPosition.z), 0.6, 2.8);
          vFade = 0.35 + 0.65 * (0.5 + 0.5 * sin(phase * 1.7));
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying float vFade;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float alpha = smoothstep(0.5, 0.05, d) * uOpacity * vFade;
          gl_FragColor = vec4(0.82, 0.75, 0.62, alpha);
        }
      `,
    });
    const points = new THREE.Points(geometry, material);
    points.name = 'studio_dust';
    points.frustumCulled = false;
    points.renderOrder = 3;
    this.disposables.push(material);
    return { points, material };
  }

  _buildEnvironmentScene(presetName) {
    const preset = ENVIRONMENT_PRESETS[presetName] ?? ENVIRONMENT_PRESETS.neutral;
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#050505');
    const roomMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#101010'),
      side: THREE.BackSide,
    });
    const room = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 24), roomMaterial);
    room.position.y = 2;
    envScene.add(room);

    const panel = (width, height, color, position, rotation, intensity = 1) => {
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensity),
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
      mesh.position.set(...position);
      mesh.rotation.set(...rotation);
      envScene.add(mesh);
    };

    const palette = {
      neutral: {
        top: '#fff4e4',
        topIntensity: 2.9,
        left: '#d9e4ef',
        leftIntensity: 1.5,
        right: '#ffe3bd',
        rightIntensity: 1.1,
        back: '#b8c4d1',
        backIntensity: 0.55,
      },
      hard: {
        top: '#fff0d4',
        topIntensity: 4.8,
        left: '#c8d4df',
        leftIntensity: 1.0,
        right: '#ffe0b0',
        rightIntensity: 0.8,
        back: '#8c9aa5',
        backIntensity: 0.3,
      },
      warm: {
        top: '#ffe3bd',
        topIntensity: 3.1,
        left: '#d8b184',
        leftIntensity: 1.2,
        right: '#ffcf9a',
        rightIntensity: 1.8,
        back: '#8b6d4f',
        backIntensity: 0.45,
      },
      cool: {
        top: '#e7f1ff',
        topIntensity: 3.7,
        left: '#b7d1e9',
        leftIntensity: 2.1,
        right: '#d4e6f8',
        rightIntensity: 1.4,
        back: '#6c879c',
        backIntensity: 0.6,
      },
    }[presetName] ?? {};

    // Large top softbox and two side strips.
    panel(8, 4.2, palette.top, [0, 7.6, 0], [Math.PI / 2, 0, 0], palette.topIntensity);
    panel(0.7, 6.2, palette.left, [-6.4, 3.4, 1.4], [0, Math.PI / 2, 0], palette.leftIntensity);
    panel(0.7, 6.2, palette.right, [6.4, 3.4, 1.2], [0, -Math.PI / 2, 0], palette.rightIntensity);
    panel(3.2, 1.2, palette.back, [2.0, 2.6, -7.2], [0, 0, 0], palette.backIntensity);
    panel(1.0, 5.0, palette.left, [-4.4, 2.0, -5.8], [0, Math.PI / 4, 0], palette.leftIntensity * 0.6);
    panel(2.8, 0.7, palette.right, [4.8, 1.2, 4.8], [0, -Math.PI / 2, 0], palette.rightIntensity * 0.5);
    // A broad front bounce gives vertical metal surfaces a controlled highlight.
    panel(4.8, 2.8, palette.top, [0, 3.4, 8.2], [0, Math.PI, 0], palette.topIntensity * 0.62);
    panel(2.4, 0.35, palette.left, [0, 0.4, 7.2], [0, Math.PI, 0], palette.leftIntensity * 0.8);

    return { envScene, preset };
  }

  setEnvironment(name, { immediate = false } = {}) {
    const preset = ENVIRONMENT_PRESETS[name] ?? ENVIRONMENT_PRESETS.neutral;
    this.environmentName = name;
    if (this.environmentCache.has(name)) {
      this._applyEnvironment(this.environmentCache.get(name), preset);
      return preset;
    }
    const { envScene } = this._buildEnvironmentScene(name);
    const renderTarget = this.pmrem.fromScene(envScene, 0.02, 0.1, 100);
    envScene.traverse((child) => {
      if (child.isMesh) {
        child.geometry?.dispose();
        child.material?.dispose();
      }
    });
    this.environmentCache.set(name, { renderTarget, preset });
    this._applyEnvironment({ renderTarget, preset }, preset);
    return preset;
  }

  _applyEnvironment(entry, preset) {
    this.environmentRT = entry.renderTarget;
    this.environment = entry.renderTarget.texture;
    this.scene.environment = this.environment;
    this.baseEnvironmentIntensity = preset.environmentIntensity ?? 0.9;
    this.scene.environmentIntensity = this.baseEnvironmentIntensity;
    this.exposure = preset.exposure ?? 1.0;
    const lights = LIGHT_PRESETS[this.environmentName] ?? LIGHT_PRESETS.neutral;
    for (const [name, settings] of Object.entries(lights)) {
      const light = this.lights[name];
      if (!light) continue;
      light.color.set(settings.color);
      light.intensity = settings.intensity;
      light.position.set(...settings.position);
    }
    if (this.state) {
      this.state.set({ environment: this.environmentName });
    }
  }

  rebuildEnvironment() {
    const name = this.environmentName;
    for (const entry of this.environmentCache.values()) entry.renderTarget.dispose();
    this.environmentCache.clear();
    this.environmentRT = null;
    this.setEnvironment(name, { immediate: true });
  }

  setQuality(quality) {
    this.quality = quality;
    const size = quality === 'standard' ? 1024 : 2048;
    const key = this.lights?.key;
    if (key) {
      key.shadow.mapSize.set(size, size);
      key.shadow.map?.dispose();
      key.shadow.map = null;
      key.shadow.needsUpdate = true;
    }
  }

  setSection(active) {
    this.sectionActive = Boolean(active);
    this.sectionPlane.visible = this.sectionActive;
    this.model.setSection(this.sectionActive, 0.06);
    this.sectionPlane.material.uniforms.opacity.value = this.sectionActive ? 1 : 0;
  }

  setSelectedGuide(id) {
    this.selectedGuideId = id;
    const highlight = this.guides.highlight;
    if (!id) {
      highlight.visible = false;
      return;
    }
    const entry = this.guides.data.find((item) => item.id === id);
    if (!entry) {
      highlight.visible = false;
      return;
    }
    const positions = highlight.geometry.getAttribute('position');
    positions.setXYZ(0, entry.from.x, entry.from.y, entry.from.z);
    positions.setXYZ(1, entry.to.x, entry.to.y, entry.to.z);
    positions.needsUpdate = true;
    highlight.geometry.computeBoundingSphere();
    highlight.visible = true;
  }

  update(dt, time, explosion, selectedId, camera = null) {
    if (camera && this.lights.cameraFill) {
      this.lights.cameraFill.position.copy(camera.position);
      this.lights.cameraFill.target.position.set(0, 0.1, 0);
      this.lights.cameraFill.target.updateMatrixWorld();
    }
    const guideVisibility = explosion > 0.02;
    this.guides.group.visible = guideVisibility;
    if (guideVisibility) {
      this.guides.lineMaterial.opacity = smoothstep(0.02, 0.35, explosion) * 0.42;
      this.guides.crossMaterial.opacity = smoothstep(0.05, 0.4, explosion) * 0.6;
      if (this.selectedGuideId) {
        this.guides.highlightMaterial.opacity = 0.62 + Math.sin(time * 2.4) * 0.12;
      }
    }
    if (this.sectionActive) {
      this.sectionPlane.material.uniforms.opacity.value = 0.65;
    }
    if (this.dust) {
      this.dust.material.uniforms.uTime.value = time;
      this.dust.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
    }
    // Separate components need a little more reflected studio energy to remain
    // legible against the black cyclorama. The assembled object stays moodier.
    const lift = 1 + explosion * 0.58;
    if (this.baseEnvironmentIntensity !== undefined) {
      this.scene.environmentIntensity = this.baseEnvironmentIntensity * lift;
    }
    const baseLights = LIGHT_PRESETS[this.environmentName] ?? LIGHT_PRESETS.neutral;
    this.lights.fill.intensity = baseLights.fill.intensity * (1 + explosion * 0.16);
    this.lights.key.intensity = baseLights.key.intensity * (1 + explosion * 0.1);
    this.lights.rim.intensity = baseLights.rim.intensity * (1 + explosion * 0.22);
    if (this.lights.cameraFill) this.lights.cameraFill.intensity = 1.2 + explosion * 0.5;
  }

  estimateRenderTargetBytes() {
    let bytes = 0;
    for (const entry of this.environmentCache.values()) {
      bytes += entry.renderTarget.width * entry.renderTarget.height * 4 * 8;
    }
    return bytes;
  }

  dispose() {
    this.scene.remove(this.backdrop, this.floor, this.stage, this.contactShadow, this.guides.group, this.sectionPlane);
    for (const light of Object.values(this.lights)) {
      this.scene.remove(light);
      light.dispose?.();
    }
    for (const [key, entry] of this.environmentCache.entries()) {
      entry.renderTarget.dispose();
      this.environmentCache.delete(key);
    }
    this.pmrem.dispose();
    this.scene.traverse((child) => {
      if (child.isMesh) {
        child.geometry?.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material?.dispose?.();
      }
    });
    for (const material of this.disposables) material.dispose?.();
    this.disposables.length = 0;
  }
}

