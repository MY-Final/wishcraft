/**
 * PBR material roles and finish presets.
 *
 * Every component receives cloned materials so opacity, ghosting and section
 * clipping can be applied per component without leaking into its neighbours.
 */

import * as THREE from 'three';

export const ROLE_LABELS = {
  slide: 'Satin titanium',
  frame: 'Technical polymer',
  grip: 'Vulcanised rubber',
  panel: 'Moulded polymer',
  accent: 'Brushed brass',
  steel: 'Blackened steel',
  black: 'Oxide black',
  copper: 'Copper alloy',
  glass: 'Sapphire glass',
  ceramic: 'Technical ceramic',
  sight: 'Luminous index',
  inner: 'Dark alloy',
  rubber: 'Elastomer',
};

const BASE_ROLES = {
  slide: {
    material: 'physical',
    color: '#7c807f',
    metalness: 0.8,
    roughness: 0.52,
    clearcoat: 0.12,
    clearcoatRoughness: 0.42,
    envMapIntensity: 1.08,
  },
  frame: {
    material: 'physical',
    color: '#3a3e3f',
    metalness: 0.12,
    roughness: 0.5,
    clearcoat: 0.18,
    clearcoatRoughness: 0.55,
    sheen: 0.24,
    sheenColor: '#b7a98d',
    envMapIntensity: 1.0,
  },
  grip: {
    material: 'physical',
    color: '#272a2b',
    metalness: 0.02,
    roughness: 0.8,
    clearcoat: 0.04,
    sheen: 0.5,
    sheenColor: '#8c8171',
    sheenRoughness: 0.7,
    envMapIntensity: 0.72,
  },
  panel: {
    material: 'physical',
    color: '#303435',
    metalness: 0.04,
    roughness: 0.62,
    clearcoat: 0.2,
    clearcoatRoughness: 0.55,
    sheen: 0.25,
    sheenColor: '#9d907a',
    envMapIntensity: 0.82,
  },
  accent: {
    material: 'physical',
    color: '#aa8550',
    metalness: 1,
    roughness: 0.31,
    clearcoat: 0.12,
    clearcoatRoughness: 0.3,
    envMapIntensity: 1.25,
  },
  steel: {
    material: 'physical',
    color: '#3d4142',
    metalness: 0.92,
    roughness: 0.4,
    envMapIntensity: 1.05,
  },
  black: {
    material: 'physical',
    color: '#111314',
    metalness: 0.72,
    roughness: 0.48,
    envMapIntensity: 0.8,
  },
  copper: {
    material: 'physical',
    color: '#956640',
    metalness: 1,
    roughness: 0.36,
    envMapIntensity: 1.2,
  },
  glass: {
    material: 'physical',
    color: '#4b6167',
    metalness: 0.18,
    roughness: 0.08,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
    envMapIntensity: 1.5,
  },
  ceramic: {
    material: 'physical',
    color: '#c9c1b2',
    metalness: 0.02,
    roughness: 0.42,
    clearcoat: 0.32,
    clearcoatRoughness: 0.25,
    envMapIntensity: 0.9,
  },
  sight: {
    material: 'standard',
    color: '#e0b36c',
    metalness: 0.15,
    roughness: 0.35,
    emissive: '#d3a25d',
    emissiveIntensity: 0.85,
    envMapIntensity: 0.8,
  },
  inner: {
    material: 'standard',
    color: '#242729',
    metalness: 0.82,
    roughness: 0.44,
    envMapIntensity: 0.75,
  },
  rubber: {
    material: 'physical',
    color: '#141617',
    metalness: 0,
    roughness: 0.92,
    envMapIntensity: 0.5,
  },
};

export const FINISH_PRESETS = {
  graphite: {
    label: 'Graphite',
    caption: 'Polymer / satin titanium',
    roles: {
      slide: { color: '#7c807f', metalness: 0.8, roughness: 0.52 },
      frame: { color: '#3a3e3f', metalness: 0.12, roughness: 0.5 },
      grip: { color: '#272a2b', metalness: 0.02, roughness: 0.8 },
      panel: { color: '#303435', metalness: 0.05, roughness: 0.62 },
      accent: { color: '#aa8550', metalness: 1, roughness: 0.31 },
      steel: { color: '#3d4142', metalness: 0.92, roughness: 0.4 },
      black: { color: '#111314', metalness: 0.72, roughness: 0.48 },
      ceramic: { color: '#c9c1b2', roughness: 0.42 },
    },
  },
  titanium: {
    label: 'Titanium',
    caption: 'Bead-blasted alloy',
    roles: {
      slide: { color: '#9b9b94', metalness: 1, roughness: 0.24 },
      frame: { color: '#33383a', metalness: 0.14, roughness: 0.5 },
      grip: { color: '#222526', metalness: 0.04, roughness: 0.72 },
      panel: { color: '#2c3031', metalness: 0.08, roughness: 0.58 },
      accent: { color: '#c5a36b', metalness: 1, roughness: 0.27 },
      steel: { color: '#596063', metalness: 0.95, roughness: 0.32 },
      black: { color: '#17191a', metalness: 0.7, roughness: 0.42 },
      ceramic: { color: '#d8d2c7', roughness: 0.34 },
    },
  },
  midnight: {
    label: 'Midnight',
    caption: 'Blackened steel / rubber',
    roles: {
      slide: { color: '#2b2f30', metalness: 0.88, roughness: 0.36 },
      frame: { color: '#151718', metalness: 0.04, roughness: 0.68 },
      grip: { color: '#0e1011', metalness: 0, roughness: 0.9 },
      panel: { color: '#191b1c', metalness: 0.02, roughness: 0.76 },
      accent: { color: '#8d744b', metalness: 0.95, roughness: 0.4 },
      steel: { color: '#2b2e30', metalness: 0.9, roughness: 0.45 },
      black: { color: '#080909', metalness: 0.6, roughness: 0.55 },
      ceramic: { color: '#a79e8d', roughness: 0.5 },
    },
  },
  prototype: {
    label: 'Prototype',
    caption: 'Unfinished brass / tooling',
    roles: {
      slide: { color: '#b5ae9e', metalness: 0.8, roughness: 0.4 },
      frame: { color: '#807c72', metalness: 0.25, roughness: 0.56 },
      grip: { color: '#5e5c55', metalness: 0.08, roughness: 0.78 },
      panel: { color: '#6c685f', metalness: 0.1, roughness: 0.64 },
      accent: { color: '#d1a15e', metalness: 1, roughness: 0.29 },
      steel: { color: '#79766e', metalness: 0.88, roughness: 0.38 },
      black: { color: '#3a3935', metalness: 0.55, roughness: 0.54 },
      ceramic: { color: '#e1d7c1', roughness: 0.4 },
    },
  },
};

export const ENVIRONMENT_PRESETS = {
  neutral: { label: 'Neutral Studio', exposure: 1.04, environmentIntensity: 1.05 },
  hard: { label: 'Hard Light', exposure: 0.98, environmentIntensity: 0.95 },
  warm: { label: 'Warm Gallery', exposure: 1.08, environmentIntensity: 1.02 },
  cool: { label: 'Cool Lab', exposure: 1.0, environmentIntensity: 1.1 },
};

export function createMaterialLibrary() {
  const library = new Map();
  for (const [role, base] of Object.entries(BASE_ROLES)) {
    const options = { ...base };
    delete options.material;
    options.envMapIntensity = base.envMapIntensity ?? 1;
    options.dithering = true;
    if (role === 'glass') options.side = THREE.DoubleSide;
    const material =
      base.material === 'standard'
        ? new THREE.MeshStandardMaterial(options)
        : new THREE.MeshPhysicalMaterial(options);
    material.name = `PL01_${role}`;
    material.userData.role = role;
    library.set(role, material);
  }
  return library;
}

export function cloneRoleMaterial(library, role) {
  const base = library.get(role);
  if (!base) throw new Error(`Unknown material role: ${role}`);
  const material = base.clone();
  material.userData.role = role;
  material.userData.baseOpacity = material.opacity;
  material.name = `${base.name}_instance`;
  return material;
}

export function applyFinish(material, role, finishName) {
  const finish = FINISH_PRESETS[finishName] ?? FINISH_PRESETS.graphite;
  const overrides = finish.roles[role];
  if (!overrides) return;
  if (overrides.color) material.color?.set(overrides.color);
  if (overrides.metalness !== undefined) material.metalness = overrides.metalness;
  if (overrides.roughness !== undefined) material.roughness = overrides.roughness;
  if (overrides.clearcoat !== undefined && 'clearcoat' in material) {
    material.clearcoat = overrides.clearcoat;
  }
  if (overrides.clearcoatRoughness !== undefined && 'clearcoatRoughness' in material) {
    material.clearcoatRoughness = overrides.clearcoatRoughness;
  }
  material.needsUpdate = true;
}

export function applyFinishToLibrary(library, finishName) {
  for (const [role, material] of library.entries()) applyFinish(material, role, finishName);
}

export function roleLabel(role) {
  return ROLE_LABELS[role] ?? role;
}

export function disposeMaterialLibrary(library) {
  for (const material of library.values()) material.dispose();
  library.clear();
}
