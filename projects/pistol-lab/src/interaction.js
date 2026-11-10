/**
 * Pointer interaction: hover raycasting, component selection, physical dragging,
 * magnetic snap-back and the floating inspection bay.
 *
 * Part dragging is a true world-space translation on a camera-facing plane. The
 * pivot is never scaled to fake motion; the same userOffset composes with the
 * explosion timeline at any progress.
 */

import * as THREE from 'three';
import { clamp, easeOutCubic } from './core/utils.js';

const DRAG_THRESHOLD = 6;

export class InteractionSystem {
  constructor({ canvas, camera, model, state, cameraDirector, callbacks = {} }) {
    this.canvas = canvas;
    this.camera = camera;
    this.model = model;
    this.state = state;
    this.cameraDirector = cameraDirector;
    this.callbacks = callbacks;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.dragPlane = new THREE.Plane();
    this.dragPoint = new THREE.Vector3();
    this.dragStartPoint = new THREE.Vector3();
    this.dragStartOffset = new THREE.Vector3();
    this.activePartId = null;
    this.hoveredId = null;
    this.pointerDown = null;
    this.dragState = null;
    this.snap = null;
    this.enabled = true;
    this._hoverRaf = 0;
    this._lastHoverPoint = { x: 0, y: 0 };
    this._dropZone = document.getElementById('drop-zone');
    this._bind();
  }

  _bind() {
    this._onPointerDown = (event) => this._handlePointerDown(event);
    this._onPointerMove = (event) => this._handlePointerMove(event);
    this._onPointerUp = (event) => this._handlePointerUp(event);
    this._onPointerCancel = (event) => this._handlePointerUp(event, true);
    this._onPointerLeave = () => {
      if (!this.dragState) this.setHovered(null);
    };
    this._onDoubleClick = (event) => this._handleDoubleClick(event);
    this._onWheel = () => this._interruptCinema();
    this._onContextMenu = (event) => {
      // OrbitControls owns the right button; avoid the browser menu over the model.
      if (event.target === this.canvas) event.preventDefault();
    };
    this.canvas.addEventListener('pointerdown', this._onPointerDown, { capture: true });
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerCancel);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    this.canvas.addEventListener('dblclick', this._onDoubleClick);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: true, capture: true });
    this.canvas.addEventListener('contextmenu', this._onContextMenu);
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this.setHovered(null);
  }

  _interruptCinema() {
    if (this.state.values.cinema) this.callbacks.onInterruptCinema?.();
  }

  _setPointer(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _raycastPart(event) {
    this._setPointer(event);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const pickables = this.model.getPickables();
    const intersections = this.raycaster.intersectObjects(pickables, false);
    for (const intersection of intersections) {
      const part = this.model.getPartByObject(intersection.object);
      if (part && !part.hidden && part.pivot.visible) {
        return { part, intersection };
      }
    }
    return null;
  }

  _handlePointerDown(event) {
    if (!this.enabled) return;
    this._interruptCinema();
    if (event.button !== 0) return;
    const hit = this._raycastPart(event);
    const point = { x: event.clientX, y: event.clientY };
    this.pointerDown = {
      point,
      time: performance.now(),
      partId: hit?.part.id ?? null,
      moved: false,
    };
    if (!hit) return;

    event.stopImmediatePropagation();
    event.preventDefault();
    this.canvas.setPointerCapture?.(event.pointerId);
    this.cameraDirector.cancelTween();
    this.cameraDirector.controls.enabled = false;
    this.activePartId = hit.part.id;
    this.callbacks.onSelect?.(hit.part.id, { focus: false, source: 'viewport-down' });
    this._prepareDrag(hit.part, hit.intersection.point);
  }

  _prepareDrag(part, hitPoint) {
    const direction = new THREE.Vector3();
    this.camera.getWorldDirection(direction);
    const center = this.model.getPartWorldCenter(part.id, new THREE.Vector3());
    this.dragPlane.setFromNormalAndCoplanarPoint(direction, hitPoint);
    this.dragStartPoint.copy(hitPoint);
    this.dragStartOffset.copy(part.userOffset);
    this.dragState = {
      partId: part.id,
      startScreen: this.pointerDown?.point ?? { x: 0, y: 0 },
      lastScreen: this.pointerDown?.point ?? { x: 0, y: 0 },
      started: false,
      pointerId: null,
      center,
    };
    this.snap = null;
  }

  _handlePointerMove(event) {
    if (!this.enabled) return;
    if (this.pointerDown && !this.dragState) {
      // Empty-space drags belong to OrbitControls; only update hover state when idle.
      if (event.buttons === 0) this._scheduleHover(event);
      return;
    }
    if (!this.dragState) {
      this._scheduleHover(event);
      return;
    }
    const drag = this.dragState;
    const dx = event.clientX - drag.startScreen.x;
    const dy = event.clientY - drag.startScreen.y;
    if (!drag.started && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      drag.started = true;
      this.state.set({ dragging: true, dropActive: true });
      this._showDropZone(true);
      this.canvas.style.cursor = 'grabbing';
    }
    if (!drag.started) return;
    drag.lastScreen = { x: event.clientX, y: event.clientY };
    this._setPointer(event);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.dragPlane, hit)) return;
    const delta = hit.clone().sub(this.dragStartPoint);
    const part = this.model.getPart(drag.partId);
    if (!part) return;
    if (part.docked) {
      part.docked = false;
      part.dockBlend = 0;
      part.dockBlendTarget = 0;
    }
    part.userOffset.copy(this.dragStartOffset).add(delta);
    this._updateDropZoneHover(event);
  }

  _handlePointerUp(event, cancelled = false) {
    if (!this.enabled && !this.pointerDown) return;
    const pointerDown = this.pointerDown;
    const drag = this.dragState;
    if (drag && drag.started) {
      const wasOver = this._isOverDropZone(event);
      const part = this.model.getPart(drag.partId);
      if (wasOver && !cancelled) {
        this._dockPart(part, event);
      } else if (part) {
        this._snapHome(part);
      }
      this.state.set({ dragging: false, dropActive: false, dropHover: false });
      this._showDropZone(false);
      this.callbacks.onDragEnd?.(drag.partId, wasOver);
    } else if (pointerDown && pointerDown.partId && !cancelled) {
      const elapsed = performance.now() - pointerDown.time;
      const part = this.model.getPart(pointerDown.partId);
      if (part) {
        this.callbacks.onSelect?.(part.id, { focus: true, source: 'viewport-click' });
      }
      if (elapsed > 900) {
        // Long press on touch selects without focus; still a deliberate inspection.
        this.callbacks.onSelect?.(pointerDown.partId, { focus: false, source: 'viewport-longpress' });
      }
    } else if (pointerDown && !pointerDown.partId && !pointerDown.moved && !cancelled) {
      this.callbacks.onClearSelection?.('viewport-background');
    }

    if (this.canvas.hasPointerCapture?.(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
    this.pointerDown = null;
    this.dragState = null;
    this.activePartId = null;
    this.canvas.style.cursor = '';
    if (!this.state.values.cinema) this.cameraDirector.controls.enabled = true;
  }

  _snapHome(part) {
    this.snap = {
      partId: part.id,
      from: part.userOffset.clone(),
      elapsed: 0,
      duration: 0.5,
    };
  }

  _dockPart(part, event) {
    if (!part) return;
    this._setPointer(event);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const distance = clamp(this.camera.position.distanceTo(this.model.getPartWorldCenter(part.id)), 2.4, 4.8);
    const worldTarget = this.raycaster.ray.at(distance, new THREE.Vector3());
    const localTarget = this.model.root.worldToLocal(worldTarget.clone());
    this.model.setDock(part.id, localTarget);
    this.state.set({ isolated: true, selectedId: part.id });
    this.callbacks.onDock?.(part.id, worldTarget);
    this.callbacks.onSelect?.(part.id, { focus: false, source: 'dock', docked: true });
    this._showDropZone(false);
    this.snap = null;
  }

  _handleDoubleClick(event) {
    if (!this.enabled) return;
    const hit = this._raycastPart(event);
    if (hit) {
      this.callbacks.onSelect?.(hit.part.id, { focus: true, source: 'double-click' });
      this.cameraDirector.focusPart(hit.part.id, { distanceScale: 2.1 });
    } else {
      this.callbacks.onClearSelection?.('double-click-empty');
      this.cameraDirector.frameModel();
    }
  }

  _scheduleHover(event) {
    this._lastHoverPoint = { x: event.clientX, y: event.clientY };
    if (this._hoverRaf) return;
    this._hoverRaf = requestAnimationFrame(() => {
      this._hoverRaf = 0;
      const synthetic = {
        clientX: this._lastHoverPoint.x,
        clientY: this._lastHoverPoint.y,
      };
      const hit = this._raycastPart(synthetic);
      this.setHovered(hit?.part.id ?? null);
    });
  }

  setHovered(id) {
    if (this.hoveredId === id) return;
    this.hoveredId = id;
    this.state.set({ hoveredId: id });
    this.callbacks.onHover?.(id);
    if (!this.state.values.dragging) {
      this.canvas.style.cursor = id ? 'grab' : '';
    }
  }

  _showDropZone(show) {
    if (!this._dropZone) return;
    this._dropZone.hidden = !show;
    this._dropZone.classList.remove('is-over');
    this.state.set({ dropHover: false });
  }

  _updateDropZoneHover(event) {
    if (!this._dropZone) return;
    const over = this._isOverDropZone(event);
    this._dropZone.classList.toggle('is-over', over);
    this.state.set({ dropHover: over });
    if (over) this.canvas.style.cursor = 'copy';
    else this.canvas.style.cursor = 'grabbing';
  }

  _isOverDropZone(event) {
    if (!this._dropZone || this._dropZone.hidden) return false;
    const rect = this._dropZone.getBoundingClientRect();
    return (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    );
  }

  update(dt) {
    if (this.snap) {
      const snap = this.snap;
      snap.elapsed += dt;
      const t = clamp(snap.elapsed / snap.duration, 0, 1);
      const part = this.model.getPart(snap.partId);
      if (part) {
        const eased = easeOutCubic(t);
        part.userOffset.copy(snap.from).multiplyScalar(1 - eased);
      }
      if (t >= 1) {
        if (part) part.userOffset.set(0, 0, 0);
        this.snap = null;
      }
    }
    if (this.dragState?.started) {
      this.state.set({ dropHover: this._isOverDropZone({ clientX: this.dragState.lastScreen.x, clientY: this.dragState.lastScreen.y }) });
    }
  }

  dispose() {
    this.canvas.removeEventListener('pointerdown', this._onPointerDown, { capture: true });
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerCancel);
    this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    this.canvas.removeEventListener('dblclick', this._onDoubleClick);
    this.canvas.removeEventListener('wheel', this._onWheel, { capture: true });
    this.canvas.removeEventListener('contextmenu', this._onContextMenu);
    cancelAnimationFrame(this._hoverRaf);
  }
}
