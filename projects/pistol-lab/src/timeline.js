/**
 * Explosion timeline: scrubbable progress, one-click explode/assemble tweens,
 * ping-pong playback, direction, loop and speed.
 */

import { clamp, easeInOutCubic, smoothstep } from './core/utils.js';

export const LAYER_TARGETS = {
  assembled: 0,
  shell: 0.44,
  module: 0.74,
  full: 1,
};

const PLAY_DURATION = 7.5;

export class TimelineController {
  constructor({ state, model, onProgress }) {
    this.state = state;
    this.model = model;
    this.onProgress = onProgress;
    this.progress = clamp(state.values.explosion ?? 0, 0, 1);
    this.tween = null;
    this.playing = false;
    this.direction = 1;
    this.speed = state.values.speed ?? 1;
    this.loop = state.values.loop ?? true;
    this.lastSource = 'init';
    this._stateApplied = false;
    this.model.setExplosion(this.progress);
    this._publish(this.progress, 'init', { silent: true });
  }

  _publish(value, source, { silent = false } = {}) {
    this.progress = clamp(value, 0, 1);
    this.lastSource = source;
    this.onProgress?.(this.progress, source);
    if (!silent) {
      this.state.set({ explosion: this.progress }, { source: 'timeline' });
    }
  }

  setProgress(value, { source = 'ui', pause = true } = {}) {
    if (pause && source !== 'cinema') {
      this.tween = null;
      if (this.playing) {
        this.playing = false;
        this.state.set({ playing: false });
      }
    }
    this._publish(value, source);
  }

  animateTo(value, { duration = 1.8, source = 'ui' } = {}) {
    const target = clamp(value, 0, 1);
    if (Math.abs(target - this.progress) < 0.0005) {
      this.setProgress(target, { source });
      return;
    }
    this.playing = false;
    this.state.set({ playing: false });
    this.tween = {
      from: this.progress,
      to: target,
      elapsed: 0,
      duration: Math.max(0.2, duration),
      source,
    };
  }

  play(direction = this.direction) {
    if (this.state.values.cinema) return;
    this.direction = direction >= 0 ? 1 : -1;
    this.tween = null;
    if (this.loop) {
      // Nothing special; ping-pong handles boundaries.
    } else if (this.direction > 0 && this.progress >= 0.999) {
      this._publish(0, 'play');
    } else if (this.direction < 0 && this.progress <= 0.001) {
      this._publish(1, 'play');
    }
    this.playing = true;
    this.state.set({ playing: true, direction: this.direction });
  }

  pause() {
    this.playing = false;
    this.state.set({ playing: false });
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  setDirection(direction) {
    this.direction = direction >= 0 ? 1 : -1;
    this.state.set({ direction: this.direction });
  }

  reverse() {
    this.direction *= -1;
    this.state.set({ direction: this.direction });
  }

  setSpeed(speed) {
    this.speed = clamp(Number(speed) || 1, 0.25, 2);
    this.state.set({ speed: this.speed });
  }

  setLoop(loop) {
    this.loop = Boolean(loop);
    this.state.set({ loop: this.loop });
  }

  explode() {
    this.animateTo(1, { duration: 2.6, source: 'explode' });
  }

  assemble() {
    this.animateTo(0, { duration: 2.3, source: 'assemble' });
  }

  setLayerMode(mode) {
    const target = LAYER_TARGETS[mode];
    if (target === undefined) return;
    this.animateTo(target, {
      duration: mode === 'assembled' ? 1.9 : 1.45,
      source: 'layer',
    });
  }

  update(dt) {
    if (this.state.values.cinema) return;
    if (this.tween) {
      const tween = this.tween;
      tween.elapsed += dt;
      const t = clamp(tween.elapsed / tween.duration, 0, 1);
      const eased = easeInOutCubic(t);
      this._publish(tween.from + (tween.to - tween.from) * eased, tween.source);
      if (t >= 1) this.tween = null;
      return;
    }
    if (!this.playing) return;
    const delta = (dt / PLAY_DURATION) * this.speed * this.direction;
    let next = this.progress + delta;
    if (next >= 1) {
      next = 1;
      if (this.loop) {
        this.direction = -1;
        this.state.set({ direction: this.direction });
      } else {
        this.playing = false;
        this.state.set({ playing: false });
      }
    } else if (next <= 0) {
      next = 0;
      if (this.loop) {
        this.direction = 1;
        this.state.set({ direction: this.direction });
      } else {
        this.playing = false;
        this.state.set({ playing: false });
      }
    }
    this._publish(next, 'play');
  }

  getMode() {
    if (this.progress <= 0.02) return 'assembled';
    if (this.progress < 0.55) return 'shell';
    if (this.progress < 0.85) return 'module';
    return 'full';
  }

  getStatus() {
    const mode = this.getMode();
    if (this.state.values.cinema) return 'CINEMATIC';
    if (mode === 'assembled') return 'ASSEMBLED';
    if (mode === 'full') return this.playing ? 'DISASSEMBLING' : 'EXPLODED';
    return mode === 'shell' ? 'SHELL OPEN' : 'MODULE OPEN';
  }

  syncFromState() {
    this.progress = clamp(this.state.values.explosion ?? this.progress, 0, 1);
    this.speed = this.state.values.speed ?? this.speed;
    this.loop = this.state.values.loop ?? this.loop;
    this._publish(this.progress, 'state', { silent: true });
  }
}
