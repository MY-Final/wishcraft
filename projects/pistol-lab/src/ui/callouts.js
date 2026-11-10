/**
 * Projected callout labels and SVG leader lines. Positions are computed from the
 * real world centres of the parts, so labels track the model through orbit,
 * explosion, inspection and cinematic camera moves.
 */

import * as THREE from 'three';
import { clamp } from '../core/utils.js';
import { FEATURED_IDS, LAYERS } from '../model/part-specs.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export class CalloutLayer {
  constructor({ svg, container, camera, model, state }) {
    this.svg = svg;
    this.container = container;
    this.camera = camera;
    this.model = model;
    this.state = state;
    this.cache = new Map();
    this.projected = new THREE.Vector3();
    this.anchor = new THREE.Vector3();
    this.enabled = true;
    this.lastUpdate = 0;
    this.layoutWidth = 0;
    this.layoutHeight = 0;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this._clear();
  }

  _safeArea() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const mobile = width <= 960;
    const leftOpen = document.documentElement.dataset.panelLeft !== 'closed' && !mobile;
    const rightOpen = document.documentElement.dataset.panelRight !== 'closed' && !mobile;
    const left = leftOpen ? (width > 1180 ? 316 : 282) : 42;
    const right = rightOpen ? width - (width > 1180 ? 336 : 302) : width - 42;
    return {
      left: Math.max(36, left),
      right: Math.min(width - 36, right),
      top: 104,
      bottom: height - 150,
    };
  }

  _chooseIds(selectedId, explosion) {
    if (!this.enabled) return [];
    if (this.state.values.ids) {
      return [...this.model.parts.keys()].filter((id) => {
        const part = this.model.getPart(id);
        return part && !part.hidden;
      });
    }
    if (selectedId) return [selectedId];
    if (explosion < 0.16) return [];
    const featured = [
      ...FEATURED_IDS,
      'opticPlate',
      'gripBase',
      'frameChassis',
    ];
    return [...new Set(featured)].filter((id) => {
      const part = this.model.getPart(id);
      return part && !part.hidden;
    }).slice(0, 8);
  }

  _create(id) {
    const el = document.createElement('div');
    el.className = 'callout';
    el.dataset.partId = id;
    el.innerHTML = '<span class="callout__index mono"></span><span class="callout__name"></span>';
    this.container.appendChild(el);
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', 'callout__leader');
    this.svg.appendChild(path);
    const entry = {
      el,
      path,
      index: el.querySelector('.callout__index'),
      name: el.querySelector('.callout__name'),
    };
    this.cache.set(id, entry);
    return entry;
  }

  _clear() {
    for (const entry of this.cache.values()) {
      entry.el.remove();
      entry.path.remove();
    }
    this.cache.clear();
  }

  update({ explosion = 0, selectedId = null, width = window.innerWidth, height = window.innerHeight } = {}) {
    if (!this.enabled) {
      this._clear();
      return;
    }
    if (width !== this.layoutWidth || height !== this.layoutHeight) {
      this.layoutWidth = width;
      this.layoutHeight = height;
      this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      this.svg.setAttribute('width', String(width));
      this.svg.setAttribute('height', String(height));
    }
    const ids = this._chooseIds(selectedId, explosion);
    const safe = this._safeArea();
    const candidates = [];
    const idsMode = Boolean(this.state.values.ids);
    const seen = new Set();

    for (const id of ids) {
      const part = this.model.getPart(id);
      if (!part || part.hidden) continue;
      const center = this.model.getPartWorldCenter(id, this.anchor);
      center.y += Math.max(0.06, part.size.y * 0.24);
      this.projected.copy(center).project(this.camera);
      if (this.projected.z < -1 || this.projected.z > 1) continue;
      const screenX = (this.projected.x * 0.5 + 0.5) * width;
      const screenY = (-this.projected.y * 0.5 + 0.5) * height;
      if (screenX < -40 || screenX > width + 40 || screenY < 20 || screenY > height - 20) continue;
      const debug = idsMode && id !== selectedId;
      candidates.push({
        id,
        part,
        anchorX: screenX,
        anchorY: screenY,
        debug,
        selected: id === selectedId,
      });
      seen.add(id);
    }

    for (const [id, entry] of this.cache.entries()) {
      if (seen.has(id)) continue;
      entry.el.remove();
      entry.path.remove();
      this.cache.delete(id);
    }

    const centerX = (safe.left + safe.right) * 0.5;
    for (const candidate of candidates) {
      candidate.side = candidate.anchorX < centerX ? 'left' : 'right';
      candidate.width = candidate.debug ? 76 : candidate.selected ? 188 : 158;
    }

    for (const side of ['left', 'right']) {
      const group = candidates.filter((candidate) => candidate.side === side).sort((a, b) => a.anchorY - b.anchorY);
      let cursor = safe.top;
      for (const candidate of group) {
        let labelY = Math.max(safe.top, candidate.anchorY - 14);
        if (labelY < cursor) labelY = cursor;
        candidate.labelY = labelY;
        cursor = labelY + (candidate.debug ? 22 : 28);
      }
      const overflow = cursor - 20 - safe.bottom;
      if (overflow > 0) {
        for (const candidate of group) candidate.labelY -= overflow;
      }
    }

    for (const candidate of candidates) {
      const entry = this.cache.get(candidate.id) ?? this._create(candidate.id);
      const dir = candidate.side === 'left' ? -1 : 1;
      const labelAnchorX = candidate.anchorX + dir * (candidate.debug ? 34 : 64);
      let left = dir === 1 ? labelAnchorX : labelAnchorX - candidate.width;
      left = clamp(left, safe.left, safe.right - candidate.width);
      const finalAnchorX = dir === 1 ? left : left + candidate.width;
      const top = clamp(candidate.labelY, safe.top, safe.bottom - 18);
      const elbowX = candidate.anchorX + dir * (candidate.debug ? 18 : 26);
      const pathY = top + 9;

      entry.el.classList.toggle('is-left', candidate.side === 'left');
      entry.el.classList.toggle('is-right', candidate.side === 'right');
      entry.el.classList.toggle('is-active', candidate.selected);
      entry.el.classList.toggle('callout--debug', candidate.debug);
      entry.el.style.left = `${left}px`;
      entry.el.style.top = `${top}px`;
      entry.el.style.width = `${candidate.width}px`;
      entry.index.textContent = candidate.debug
        ? candidate.part.spec.code.replace('PL01-', '')
        : String(candidate.part.spec.index).padStart(2, '0');
      entry.name.textContent = candidate.debug ? LAYERS[candidate.part.spec.layer].label : candidate.part.spec.name;
      entry.el.setAttribute('aria-hidden', 'true');
      entry.path.setAttribute(
        'd',
        `M ${candidate.anchorX.toFixed(1)} ${candidate.anchorY.toFixed(1)} L ${elbowX.toFixed(1)} ${candidate.anchorY.toFixed(1)} L ${finalAnchorX.toFixed(1)} ${pathY.toFixed(1)}`,
      );
      entry.path.classList.toggle('is-active', candidate.selected);
      entry.path.style.opacity = candidate.selected ? '0.9' : candidate.debug ? '0.28' : '0.5';
    }
  }
}
