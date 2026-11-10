/**
 * A 40-second looping film sequence: slow hero orbit, upper-shell close-up,
 * lower-shell close-up, full exploded drift, high exploded orbit and reassembly.
 * Camera motion is sampled from Catmull-Rom curves so the loop has no seams.
 */

import * as THREE from 'three';
import { clamp, easeInOutCubic, smootherstep } from './core/utils.js';

const DURATION = 40;

const KEYFRAMES = [
  {
    position: [3.65, 2.22, 4.7],
    target: [0.02, 0.08, 0],
    fov: 31,
    explosion: 0,
    phase: 'HERO / SLOW ORBIT',
  },
  {
    position: [4.8, 2.15, 4.15],
    target: [0.02, 0.1, 0],
    fov: 31,
    explosion: 0,
    phase: 'HERO / DRIFT',
  },
  {
    position: [3.0, 1.8, 3.7],
    target: [0.2, 0.52, 0],
    fov: 27,
    explosion: 0.12,
    phase: 'DETAIL / UPPER SHELL',
  },
  {
    position: [-2.5, 1.3, 4.0],
    target: [-0.55, -0.02, 0],
    fov: 28,
    explosion: 0.18,
    phase: 'DETAIL / GRIP MASS',
  },
  {
    position: [6.9, 4.7, 8.15],
    target: [0, 0.72, 0],
    fov: 33,
    explosion: 1,
    phase: 'EXPLODED / FULL FIELD',
  },
  {
    position: [4.8, 4.8, 8.2],
    target: [0, 0.6, 0],
    fov: 33,
    explosion: 1,
    phase: 'EXPLODED / DRIFT',
  },
  {
    position: [1.5, 5.6, 7.6],
    target: [0, 0.55, 0],
    fov: 33,
    explosion: 0.94,
    phase: 'EXPLODED / SUSPENSION',
  },
  {
    position: [4.1, 2.5, 5.4],
    target: [0, 0.15, 0],
    fov: 31,
    explosion: 0,
    phase: 'REASSEMBLY / RETURN',
  },
];

const PHASE_LABELS = KEYFRAMES.map((frame) => frame.phase);

export class CinemaSequence {
  constructor({ cameraDirector, state, onExplosion, onPhase, onEnd, onStart }) {
    this.cameraDirector = cameraDirector;
    this.state = state;
    this.onExplosion = onExplosion;
    this.onPhase = onPhase;
    this.onEnd = onEnd;
    this.onStart = onStart;
    this.active = false;
    this.playing = false;
    this.time = 0;
    this.intro = 0;
    this.lastPhase = -1;
    this.fromPosition = new THREE.Vector3();
    this.fromTarget = new THREE.Vector3();
    this.fromFov = 32;
    this.fromExplosion = 0;
    this._buildCurves();
  }

  _buildCurves() {
    this.positionCurve = new THREE.CatmullRomCurve3(
      KEYFRAMES.map((frame) => new THREE.Vector3(...frame.position)),
      true,
      'catmullrom',
      0.28,
    );
    this.targetCurve = new THREE.CatmullRomCurve3(
      KEYFRAMES.map((frame) => new THREE.Vector3(...frame.target)),
      true,
      'catmullrom',
      0.22,
    );
  }

  _scalarAt(t) {
    const scaled = ((t % 1) + 1) % 1;
    const index = Math.floor(scaled * KEYFRAMES.length);
    const next = (index + 1) % KEYFRAMES.length;
    const local = scaled * KEYFRAMES.length - index;
    const eased = smootherstep(0, 1, local);
    const current = KEYFRAMES[index];
    const following = KEYFRAMES[next];
    return {
      fov: THREE.MathUtils.lerp(current.fov, following.fov, eased),
      explosion: THREE.MathUtils.lerp(current.explosion, following.explosion, eased),
      phaseIndex: index,
      phase: current.phase,
    };
  }

  start() {
    if (this.active) {
      this.resume();
      return;
    }
    this.active = true;
    this.playing = true;
    this.time = 0;
    this.intro = 0;
    this.lastPhase = -1;
    this.fromPosition.copy(this.cameraDirector.camera.position);
    this.fromTarget.copy(this.cameraDirector.controls.target);
    this.fromFov = this.cameraDirector.camera.fov;
    this.fromExplosion = this.state.values.explosion;
    this.cameraDirector.cancelTween();
    this.cameraDirector.setCinemaActive(true);
    this.onStart?.();
    this._apply(0);
  }

  pause() {
    if (!this.active) return;
    this.playing = false;
  }

  resume() {
    if (!this.active) return;
    this.playing = true;
  }

  stop({ ended = false } = {}) {
    if (!this.active) return;
    this.active = false;
    this.playing = false;
    this.cameraDirector.setCinemaActive(false);
    this.onEnd?.({ ended });
  }

  update(dt) {
    if (!this.active) return;
    if (!this.playing) return;
    const speed = clamp(this.state.values.speed ?? 1, 0.25, 2);
    this.time += dt * speed;
    if (this.time >= DURATION) {
      if (this.state.values.loop) {
        this.time %= DURATION;
      } else {
        this.time = DURATION;
        this._apply(1, true);
        this.stop({ ended: true });
        return;
      }
    }
    this.intro = Math.min(1, this.intro + dt / 1.35);
    this._apply(this.time / DURATION);
  }

  _apply(t, atEnd = false) {
    const normalized = atEnd ? 0.99999 : t;
    const position = this.positionCurve.getPoint(normalized);
    const target = this.targetCurve.getPoint(normalized);
    const scalar = this._scalarAt(normalized);
    const blend = easeInOutCubic(this.intro);
    if (blend < 1) {
      position.lerpVectors(this.fromPosition, position, blend);
      target.lerpVectors(this.fromTarget, target, blend);
      scalar.fov = THREE.MathUtils.lerp(this.fromFov, scalar.fov, blend);
      scalar.explosion = THREE.MathUtils.lerp(this.fromExplosion, scalar.explosion, blend);
    }
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const responsive = aspect < 0.72 ? 1.7 : aspect < 1.02 ? 1.35 : aspect < 1.28 ? 1.12 : 1;
    const fovBoost = aspect < 0.72 ? 6 : aspect < 1.02 ? 3 : 0;
    position.sub(target).multiplyScalar(responsive).add(target);
    this.cameraDirector.setPose(position, target, scalar.fov + fovBoost);
    this.onExplosion?.(clamp(scalar.explosion, 0, 1));
    if (scalar.phaseIndex !== this.lastPhase) {
      this.lastPhase = scalar.phaseIndex;
      this.onPhase?.(scalar.phase, scalar.phaseIndex);
    }
  }

  get phase() {
    return this.lastPhase >= 0 ? PHASE_LABELS[this.lastPhase] : 'STANDBY';
  }
}

export { DURATION as CINEMA_DURATION, PHASE_LABELS as CINEMA_PHASES };

