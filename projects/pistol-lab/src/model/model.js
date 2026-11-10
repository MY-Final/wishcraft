/**
 * PL-01 Meridian assembly.
 *
 * Every component is a pivot group containing its own geometry. The pivot sits at
 * the component's measured centre, so local rotation, drag offsets and explosion
 * translation compose correctly in any state. Geometry is authored in model space
 * and offset inside the pivot, which keeps all transforms real (no scaling tricks).
 */

import * as THREE from 'three';
import { smoothstep } from '../core/utils.js';
import { PART_SPECS, GROUPS, LAYERS } from './part-specs.js';
import { buildPartGeometry } from './part-builders.js';
import {
  applyFinish,
  applyFinishToLibrary,
  cloneRoleMaterial,
  createMaterialLibrary,
  disposeMaterialLibrary,
  roleLabel,
} from './materials.js';

const MODEL_Y = 0.14;

/**
 * Collapse the many small display meshes of a component into one static mesh per
 * material role. Geometry, normals and indices are preserved; instanced detail
 * meshes (checkering, fasteners, serrations) stay instanced. This keeps the
 * component selectable as a single real 3D object while cutting draw calls.
 */
function mergeStaticPartMeshes(group) {
  const byRole = new Map();
  const instanced = [];
  for (const child of [...group.children]) {
    if (child.isInstancedMesh) {
      instanced.push(child);
      continue;
    }
    if (!child.isMesh) continue;
    const role = child.userData.materialRole ?? child.material?.userData?.role ?? 'default';
    if (!byRole.has(role)) byRole.set(role, []);
    byRole.get(role).push(child);
  }

  for (const [role, meshes] of byRole.entries()) {
    if (meshes.length < 2) continue;
    const positions = [];
    const normals = [];
    const indices = [];
    let vertexOffset = 0;
    for (const mesh of meshes) {
      mesh.updateMatrix();
      const geometry = mesh.geometry.clone();
      geometry.applyMatrix4(mesh.matrix);
      const position = geometry.getAttribute('position');
      const normal = geometry.getAttribute('normal');
      for (let index = 0; index < position.count; index += 1) {
        positions.push(position.getX(index), position.getY(index), position.getZ(index));
        if (normal) normals.push(normal.getX(index), normal.getY(index), normal.getZ(index));
      }
      if (geometry.index) {
        for (let index = 0; index < geometry.index.count; index += 1) {
          indices.push(geometry.index.getX(index) + vertexOffset);
        }
      } else {
        for (let index = 0; index < position.count; index += 1) indices.push(index + vertexOffset);
      }
      vertexOffset += position.count;
      geometry.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (normals.length) merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    else merged.computeVertexNormals();
    merged.setIndex(indices);
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    const material = meshes[0].material;
    const mergedMesh = new THREE.Mesh(merged, material);
    mergedMesh.name = `${role}_merged`;
    mergedMesh.userData.materialRole = role;
    mergedMesh.castShadow = meshes.some((mesh) => mesh.castShadow);
    mergedMesh.receiveShadow = meshes.some((mesh) => mesh.receiveShadow);
    mergedMesh.renderOrder = meshes[0].renderOrder;
    for (const mesh of meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    group.add(mergedMesh);
  }
  return { instanced };
}

export class PistolModel {
  constructor({ scene, state, finish = 'graphite' }) {
    this.scene = scene;
    this.state = state;
    this.finish = finish;
    this.library = createMaterialLibrary();
    applyFinishToLibrary(this.library, finish);
    this.root = new THREE.Group();
    this.root.name = 'PL01_MERIDIAN';
    this.root.position.set(0, MODEL_Y, 0);
    this.assemblyGroups = new Map();
    this.parts = new Map();
    this.pickables = [];
    this.normalMaterial = new THREE.MeshNormalMaterial({ flatShading: false });
    this._savedMaterials = new Map();
    this._normalMode = false;
    this._sectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.06);
    this._sectionActive = false;
    this._wireframe = false;
    this._time = 0;
    this.spread = 1;
    this.totalTriangles = 0;
    this.totalVertices = 0;
    this.geometryBytes = 0;
    this.bounds = new THREE.Box3();
    this._build();
    scene.add(this.root);
  }

  _build() {
    for (const groupSpec of GROUPS) {
      const group = new THREE.Group();
      group.name = groupSpec.label;
      group.userData.groupId = groupSpec.id;
      this.root.add(group);
      this.assemblyGroups.set(groupSpec.id, group);
    }

    for (const spec of PART_SPECS) {
      const { group: content, materials } = buildPartGeometry(spec.id, this.library, this.finish);
      mergeStaticPartMeshes(content);
      const shadowCaster =
        spec.layer !== 'core' &&
        !['fasteners', 'takedownPin', 'slideStop', 'sensorStack'].includes(spec.id);
      content.traverse((child) => {
        if (child.isMesh) child.castShadow = shadowCaster;
      });
      const pivot = new THREE.Group();
      pivot.name = `PL01_${spec.id}`;
      pivot.userData.partId = spec.id;
      pivot.userData.pickable = true;

      const localBounds = new THREE.Box3().setFromObject(content);
      const center = localBounds.getCenter(new THREE.Vector3());
      const size = localBounds.getSize(new THREE.Vector3());
      content.position.sub(center);
      pivot.add(content);
      pivot.position.copy(center);
      pivot.userData.baseCenter = center.clone();

      const assembly = this.assemblyGroups.get(spec.group);
      assembly.add(pivot);

      const materialList = [...materials.values()];
      const part = {
        id: spec.id,
        spec,
        pivot,
        content,
        materials: materialList,
        materialMap: materials,
        center: center.clone(),
        size,
        localBounds,
        homePosition: center.clone(),
        explodeOffset: new THREE.Vector3(...spec.explode),
        userOffset: new THREE.Vector3(),
        userQuaternion: new THREE.Quaternion(),
        userScale: 1,
        userOpacity: 1,
        ghosted: false,
        hidden: false,
        docked: false,
        dockTarget: new THREE.Vector3(),
        dockBlend: 0,
        dockBlendTarget: 0,
        floatPhase: Math.random() * Math.PI * 2,
        stats: this._measureObject(content),
      };
      pivot.traverse((child) => {
        if (child.isMesh) {
          child.userData.partId = spec.id;
          this.pickables.push(child);
        }
      });
      this.parts.set(spec.id, part);
      this.totalTriangles += part.stats.triangles;
      this.totalVertices += part.stats.vertices;
      this.geometryBytes += part.stats.bytes;
    }

    this.bounds.setFromObject(this.root);
    this.root.userData.parts = this.parts.size;
    this.root.userData.nonFunctional = true;
  }

  _measureObject(object) {
    let triangles = 0;
    let vertices = 0;
    let bytes = 0;
    const geometries = new Set();
    object.traverse((child) => {
      if (!child.isMesh || !child.geometry) return;
      if (geometries.has(child.geometry)) return;
      geometries.add(child.geometry);
      const geometry = child.geometry;
      const position = geometry.getAttribute('position');
      const index = geometry.index;
      const instanceCount = child.isInstancedMesh ? child.count : 1;
      const tris = index ? index.count / 3 : position ? position.count / 3 : 0;
      triangles += tris * instanceCount;
      vertices += (position?.count ?? 0) * instanceCount;
      for (const attribute of Object.values(geometry.attributes)) {
        if (attribute?.array?.byteLength) bytes += attribute.array.byteLength;
      }
      if (index?.array?.byteLength) bytes += index.array.byteLength;
    });
    return { triangles: Math.round(triangles), vertices: Math.round(vertices), bytes };
  }

  getPart(id) {
    return this.parts.get(id) ?? null;
  }

  getPickables() {
    return this.pickables;
  }

  getPartByObject(object) {
    let current = object;
    while (current) {
      if (current.userData?.partId) return this.parts.get(current.userData.partId) ?? null;
      current = current.parent;
    }
    return null;
  }

  getPartWorldCenter(id, target = new THREE.Vector3()) {
    const part = this.parts.get(id);
    if (!part) return target.set(0, 0, 0);
    part.pivot.updateWorldMatrix(true, false);
    return part.pivot.getWorldPosition(target);
  }

  getPartWorldBounds(id, target = new THREE.Box3()) {
    const part = this.parts.get(id);
    if (!part) return target.makeEmpty();
    part.pivot.updateWorldMatrix(true, true);
    return target.setFromObject(part.content);
  }

  getModelCenter(target = new THREE.Vector3()) {
    return this.root.getWorldPosition(target).add(new THREE.Vector3(0, 0.05, 0));
  }

  getStats() {
    return {
      triangles: this.totalTriangles,
      vertices: this.totalVertices,
      bytes: this.geometryBytes,
      parts: this.parts.size,
      materials: [...this.parts.values()].reduce((sum, part) => sum + part.materials.length, 0),
    };
  }

  getSurface(partId) {
    const part = this.parts.get(partId);
    if (!part) return null;
    const material =
      part.materialMap.get(part.spec.role) ??
      part.materials.find((entry) => entry.userData.role !== 'glass') ??
      part.materials[0];
    if (!material) return null;
    return {
      role: material.userData.role,
      label: roleLabel(material.userData.role),
      metalness: material.metalness ?? 0,
      roughness: material.roughness ?? 0,
      opacity: material.opacity,
      color: material.color?.getHexString?.() ?? 'ffffff',
      size: part.size,
      boundsText: `${part.size.x.toFixed(2)} × ${part.size.y.toFixed(2)} × ${part.size.z.toFixed(2)}`,
    };
  }

  setFinish(finishName) {
    this.finish = finishName;
    applyFinishToLibrary(this.library, finishName);
    for (const part of this.parts.values()) {
      for (const material of part.materials) {
        applyFinish(material, material.userData.role, finishName);
      }
    }
    if (this._normalMode) this.setNormals(false);
    this.applyVisualState();
  }

  setExplosion(progress, { time = 0, cinema = false, dt = 0 } = {}) {
    this._time = time;
    for (const part of this.parts.values()) {
      const [start, end] = part.spec.window;
      const t = smoothstep(start, end, progress);
      part.pivot.position
        .copy(part.homePosition)
        .addScaledVector(part.explodeOffset, t * this.spread)
        .add(part.userOffset);
      if (cinema && part.spec.layer === 'core' && progress > 0.3) {
        const float = Math.sin(time * 0.7 + part.floatPhase) * 0.012 * t;
        part.pivot.position.y += float;
      }
      if (part.docked || part.dockBlend > 0.001) {
        part.dockBlend = THREE.MathUtils.damp(part.dockBlend, part.dockBlendTarget, 8.5, Math.max(dt, 0.0001));
        part.pivot.position.lerp(part.dockTarget, smoothstep(0, 1, part.dockBlend));
        if (!part.docked && part.dockBlend < 0.01) {
          part.dockBlend = 0;
          part.dockBlendTarget = 0;
        }
      }
      part.pivot.quaternion.copy(part.userQuaternion);
      part.content.scale.setScalar(part.userScale);
    }
    this.root.updateMatrixWorld(true);
  }

  setDock(id, localTarget) {
    const part = this.parts.get(id);
    if (!part) return;
    // Only one component occupies the floating inspection bay at a time.
    for (const entry of this.parts.values()) {
      if (entry.id !== id && (entry.docked || entry.dockBlendTarget > 0)) {
        entry.dockBlendTarget = 0;
        entry.docked = false;
      }
    }
    part.docked = true;
    part.dockBlendTarget = 1;
    part.dockTarget.copy(localTarget);
    part.userOffset.set(0, 0, 0);
  }

  clearDock(id) {
    const part = this.parts.get(id);
    if (!part) return;
    part.dockBlendTarget = 0;
    part.docked = false;
  }

  setPartOffset(id, offset) {
    const part = this.parts.get(id);
    if (!part) return;
    part.userOffset.copy(offset);
  }

  addPartOffset(id, delta) {
    const part = this.parts.get(id);
    if (!part) return;
    part.userOffset.add(delta);
  }

  setPartPosition(id, position) {
    const part = this.parts.get(id);
    if (!part) return;
    part.userOffset.copy(position).sub(part.homePosition).sub(
      part.explodeOffset.clone().multiplyScalar(part._lastT ?? 0),
    );
  }

  rotatePart(id, axis, angle) {
    const part = this.parts.get(id);
    if (!part) return;
    const delta = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0),
      angle,
    );
    part.userQuaternion.premultiply(delta);
    part.pivot.quaternion.copy(part.userQuaternion);
  }

  setPartScale(id, scale) {
    const part = this.parts.get(id);
    if (!part) return;
    part.userScale = THREE.MathUtils.clamp(scale, 0.6, 1.6);
    part.content.scale.setScalar(part.userScale);
  }

  setPartOpacity(id, factor) {
    const part = this.parts.get(id);
    if (!part) return;
    part.userOpacity = THREE.MathUtils.clamp(factor, 0.1, 1);
    this.applyVisualState();
  }

  setPartGhost(id, ghosted) {
    const part = this.parts.get(id);
    if (!part) return;
    part.ghosted = Boolean(ghosted);
    this.applyVisualState();
  }

  setPartVisible(id, visible) {
    const part = this.parts.get(id);
    if (!part) return;
    part.hidden = !visible;
    part.pivot.visible = visible;
    this.pickables = [];
    for (const entry of this.parts.values()) {
      entry.pivot.traverse((child) => {
        if (child.isMesh) this.pickables.push(child);
      });
    }
  }

  togglePartVisible(id) {
    const part = this.parts.get(id);
    if (!part) return;
    this.setPartVisible(id, part.hidden);
  }

  setAllVisible(visible = true) {
    for (const part of this.parts.values()) {
      part.hidden = !visible;
      part.pivot.visible = visible;
    }
    this.pickables = [];
    for (const part of this.parts.values()) {
      part.pivot.traverse((child) => {
        if (child.isMesh) this.pickables.push(child);
      });
    }
  }

  setGroupVisible(groupId, visible) {
    for (const part of this.parts.values()) {
      if (part.spec.group === groupId) this.setPartVisible(part.id, visible);
    }
  }

  resetPart(id) {
    const part = this.parts.get(id);
    if (!part) return;
    part.userOffset.set(0, 0, 0);
    part.userQuaternion.identity();
    part.userScale = 1;
    part.userOpacity = 1;
    part.ghosted = false;
    part.docked = false;
    part.dockBlendTarget = 0;
    part.content.scale.setScalar(1);
    part.pivot.quaternion.identity();
    this.applyVisualState();
  }

  resetAllTransforms() {
    for (const part of this.parts.values()) {
      part.userOffset.set(0, 0, 0);
      part.userQuaternion.identity();
      part.userScale = 1;
      part.userOpacity = 1;
      part.ghosted = false;
      part.docked = false;
      part.dockBlendTarget = 0;
      part.content.scale.setScalar(1);
      part.pivot.quaternion.identity();
    }
    this.applyVisualState();
  }

  applyVisualState() {
    const { isolated, selectedId, xray } = this.state.values;
    for (const part of this.parts.values()) {
      let factor = part.userOpacity;
      if (xray) {
        if (part.spec.layer === 'shell') factor *= 0.2;
        else if (part.spec.layer === 'detail') factor *= 0.55;
      }
      if (isolated && selectedId && part.id !== selectedId) factor *= 0.12;
      if (part.ghosted) factor *= 0.35;
      this._applyPartOpacity(part, factor);
      part.pivot.visible = !part.hidden;
    }
  }

  _applyPartOpacity(part, factor) {
    for (const material of part.materials) {
      const baseOpacity = material.userData.baseOpacity ?? 1;
      const isGlass = material.userData.role === 'glass';
      const opacity = THREE.MathUtils.clamp(baseOpacity * factor, 0.02, 1);
      const shouldBeTransparent = isGlass || opacity < 0.995;
      if (material.transparent !== shouldBeTransparent) {
        material.transparent = shouldBeTransparent;
        material.needsUpdate = true;
      }
      material.opacity = opacity;
      material.depthWrite = !isGlass && opacity > 0.58;
      material.envMapIntensity =
        (material.userData.baseEnvIntensity ??= material.envMapIntensity ?? 1) *
        (opacity < 0.5 ? 0.8 : 1);
    }
  }

  setSection(active, planeConstant = 0.06) {
    this._sectionActive = Boolean(active);
    this._sectionPlane.constant = planeConstant;
    const planes = active ? [this._sectionPlane] : [];
    for (const part of this.parts.values()) {
      for (const material of part.materials) {
        material.clippingPlanes = planes;
        material.clipShadows = false;
        material.needsUpdate = true;
      }
    }
  }

  setWireframe(active) {
    this._wireframe = Boolean(active);
    for (const part of this.parts.values()) {
      for (const material of part.materials) {
        material.wireframe = this._wireframe;
      }
    }
  }

  setNormals(active) {
    const enabled = Boolean(active);
    if (enabled === this._normalMode) return;
    this._normalMode = enabled;
    if (enabled) {
      this._savedMaterials.clear();
      for (const part of this.parts.values()) {
        part.content.traverse((child) => {
          if (!child.isMesh) return;
          this._savedMaterials.set(child, child.material);
          child.material = this.normalMaterial;
        });
      }
    } else {
      for (const [mesh, material] of this._savedMaterials.entries()) {
        if (mesh) mesh.material = material;
      }
      this._savedMaterials.clear();
      this.applyVisualState();
    }
  }

  setTime(time) {
    this._time = time;
  }

  setSpread(spread) {
    this.spread = THREE.MathUtils.clamp(spread, 0.6, 1.6);
  }

  getGuideData(spread = this.spread) {
    const data = [];
    const origin = this.root.position;
    for (const part of this.parts.values()) {
      const from = part.homePosition.clone().add(origin);
      const to = from.clone().add(part.explodeOffset.clone().multiplyScalar(spread));
      data.push({
        id: part.id,
        layer: part.spec.layer,
        from,
        to,
      });
    }
    return data;
  }

  getGroupVisibility(groupId) {
    const parts = [...this.parts.values()].filter((part) => part.spec.group === groupId);
    const visible = parts.filter((part) => !part.hidden).length;
    return { total: parts.length, visible };
  }

  getLayerCounts() {
    const counts = { shell: 0, detail: 0, core: 0 };
    for (const part of this.parts.values()) counts[part.spec.layer] += 1;
    return counts;
  }

  estimateMaterialsBytes() {
    let bytes = 0;
    for (const part of this.parts.values()) {
      for (const material of part.materials) bytes += 1024;
    }
    return bytes;
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((child) => {
      if (child.isMesh) child.geometry?.dispose();
      if (child.isInstancedMesh) child.dispose?.();
    });
    for (const part of this.parts.values()) {
      for (const material of part.materials) material.dispose();
    }
    this.normalMaterial.dispose();
    disposeMaterialLibrary(this.library);
    this.parts.clear();
    this.pickables.length = 0;
  }
}
