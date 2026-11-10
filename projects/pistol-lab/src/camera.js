/**
 * Camera direction, six studio presets, smooth fly-to transitions, orbit controls
 * and autofocus distance for the depth-of-field pass.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { easeInOutCubic, clamp, smoothstep } from './core/utils.js';

const PRESETS = {
  hero: {
    label: 'HERO',
    position: [3.65, 2.22, 4.7],
    target: [0.02, 0.08, 0],
    fov: 31,
  },
  side: {
    label: 'SIDE',
    position: [0.05, 0.95, 7.5],
    target: [0, 0.1, 0],
    fov: 30,
  },
  top: {
    label: 'TOP',
    position: [0.015, 7.2, 0.12],
    target: [0, 0, 0],
    fov: 31,
  },
  front: {
    label: 'FRONT',
    position: [6.5, 0.95, 0.4],
    target: [0, 0.12, 0],
    fov: 30,
  },
  exploded: {
    label: 'EXPLODED',
    position: [6.9, 4.7, 8.15],
    target: [0, 0.72, 0],
    fov: 33,
  },
  inspection: {
    label: 'INSPECTION',
    position: [3.75, 1.6, 4.3],
    target: [0, 0.14, 0],
    fov: 29,
  },
};

export class CameraDirector {
  constructor({ camera, renderer, model, state }) {
    this.camera = camera;
    this.renderer = renderer;
    this.model = model;
    this.state = state;
    this.controls = new OrbitControls(camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.rotateSpeed = 0.65;
    this.controls.zoomSpeed = 0.85;
    this.controls.panSpeed = 0.65;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 14;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(0, 0.06, 0);
    this.controls.autoRotateSpeed = 0.38;
    this.controls.enabled = true;

    this.tween = null;
    this.cinemaActive = false;
    this.lastInteraction = 0;
    this.onUserStart = null;
    this.onUserEnd = null;

    this.controls.addEventListener('start', () => {
      this.lastInteraction = performance.now();
      this.cancelTween();
      this.onUserStart?.();
    });
    this.controls.addEventListener('end', () => {
      this.lastInteraction = performance.now();
      this.onUserEnd?.();
    });

    const heroPose = this.getResponsivePose('hero');
    this.applyPose(heroPose.position, heroPose.target, heroPose.fov);
  }

  getPreset(name) {
    return PRESETS[name] ?? PRESETS.hero;
  }

  _responsiveScale() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (aspect < 0.72) return { scale: 1.8, fov: 7 };
    if (aspect < 1.02) return { scale: 1.42, fov: 4 };
    if (aspect < 1.28) return { scale: 1.16, fov: 2 };
    return { scale: 1, fov: 0 };
  }

  getResponsivePose(name) {
    const preset = this.getPreset(name);
    const target = new THREE.Vector3(...preset.target);
    const position = new THREE.Vector3(...preset.position);
    const { scale, fov } = this._responsiveScale();
    position.sub(target).multiplyScalar(scale).add(target);
    return { position, target, fov: preset.fov + fov };
  }

  applyPose(position, target, fov = this.camera.fov) {
    this.camera.position.copy(position);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(target);
    this.camera.lookAt(target);
    this.controls.update();
  }

  setPose(position, target, fov) {
    this.camera.position.copy(position);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(target);
    this.camera.lookAt(target);
  }

  goToPreset(name, { immediate = false, duration = 1.35 } = {}) {
    this.state.set({ camera: name });
    const pose = this.getResponsivePose(name);
    if (immediate) {
      this.cancelTween();
      this.applyPose(pose.position, pose.target, pose.fov);
      return;
    }
    this.startTween(pose.position, pose.target, pose.fov, duration);
  }

  startTween(position, target, fov, duration = 1.35) {
    this.tween = {
      fromPosition: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      fromFov: this.camera.fov,
      toPosition: position.clone(),
      toTarget: target.clone(),
      toFov: fov,
      duration: Math.max(0.001, duration),
      elapsed: 0,
    };
    this.controls.enabled = false;
    this.controls.autoRotate = false;
  }

  cancelTween() {
    if (!this.tween) return;
    this.tween = null;
    this.controls.enabled = true;
    this.controls.autoRotate = Boolean(this.state.values.autoRotate) && !this.cinemaActive;
  }

  /**
   * Distance required to fit a component's real world bounds into a chosen safe
   * fraction of the viewport. Using projected box extents (not a bounding sphere)
   * keeps long parts such as the slide from being cropped in inspection view.
   */
  fitPartDistance(id, { safeX = 0.62, safeY = 0.7, fov = this.camera.fov, padding = 1.08 } = {}) {
    const box = this.model.getPartWorldBounds(id);
    if (box.isEmpty()) return 3;
    const center = box.getCenter(new THREE.Vector3());
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    let maxX = 0;
    let maxY = 0;
    for (let index = 0; index < 8; index += 1) {
      const corner = new THREE.Vector3(
        index & 1 ? box.max.x : box.min.x,
        index & 2 ? box.max.y : box.min.y,
        index & 4 ? box.max.z : box.min.z,
      ).sub(center);
      maxX = Math.max(maxX, Math.abs(corner.dot(right)));
      maxY = Math.max(maxY, Math.abs(corner.dot(up)));
    }
    const aspect = Math.max(0.3, this.camera.aspect);
    const tanV = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const tanH = tanV * aspect;
    const distanceX = maxX / Math.max(0.001, tanH * safeX * 0.5);
    const distanceY = maxY / Math.max(0.001, tanV * safeY * 0.5);
    return clamp(Math.max(distanceX, distanceY, 1.8) * padding, 1.8, 26);
  }

  focusPart(id, { immediate = false, distanceScale = 3.4 } = {}) {
    const part = this.model.getPart(id);
    if (!part) return;
    const bounds = this.model.getPartWorldBounds(id);
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new THREE.Vector3());
    const direction = this.camera.position.clone().sub(center);
    if (direction.lengthSq() < 0.0001) direction.set(1, 0.35, 1);
    direction.normalize();
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const fov = clamp(this.camera.fov - 2 + (aspect < 0.8 ? 7 : 0), 24, 42);
    const distance = this.fitPartDistance(id, {
      safeX: aspect < 0.8 ? 0.82 : 0.62,
      safeY: aspect < 0.8 ? 0.72 : 0.7,
      fov,
      padding: 1.06,
    });
    const position = center.clone().addScaledVector(direction, distance);
    if (immediate) {
      this.cancelTween();
      this.applyPose(position, center, fov);
    } else {
      this.startTween(position, center, fov, 1.15);
    }
  }

  frameModel({ immediate = false } = {}) {
    this.goToPreset('hero', { immediate, duration: 1.2 });
  }

  getFocusDistance() {
    const selectedId = this.state.values.selectedId;
    let point = this.controls.target;
    if (selectedId) {
      const center = this.model.getPartWorldCenter(selectedId, new THREE.Vector3());
      if (center.lengthSq() > 0) point = center;
    }
    return clamp(this.camera.position.distanceTo(point), 0.5, 30);
  }

  getCameraDistance() {
    return this.camera.position.distanceTo(this.controls.target);
  }

  setAutoRotate(enabled) {
    this.controls.autoRotate = Boolean(enabled) && !this.cinemaActive;
    if (enabled) this.controls.autoRotateSpeed = 0.38;
  }

  setCinemaActive(active) {
    this.cinemaActive = Boolean(active);
    this.controls.enabled = !this.cinemaActive;
    if (this.cinemaActive) this.controls.autoRotate = false;
    else this.controls.autoRotate = Boolean(this.state.values.autoRotate);
  }

  update(dt) {
    if (this.tween) {
      const tween = this.tween;
      tween.elapsed += dt;
      const t = clamp(tween.elapsed / tween.duration, 0, 1);
      const eased = easeInOutCubic(t);
      this.camera.position.lerpVectors(tween.fromPosition, tween.toPosition, eased);
      this.controls.target.lerpVectors(tween.fromTarget, tween.toTarget, eased);
      this.camera.fov = THREE.MathUtils.lerp(tween.fromFov, tween.toFov, eased);
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(this.controls.target);
      if (t >= 1) {
        this.camera.position.copy(tween.toPosition);
        this.controls.target.copy(tween.toTarget);
        this.camera.fov = tween.toFov;
        this.camera.updateProjectionMatrix();
        this.camera.lookAt(this.controls.target);
        this.tween = null;
        this.controls.enabled = !this.cinemaActive;
        this.controls.autoRotate = Boolean(this.state.values.autoRotate) && !this.cinemaActive;
      }
      return;
    }
    if (!this.cinemaActive) this.controls.update();
  }

  dispose() {
    this.controls.dispose();
  }
}

export { PRESETS };

