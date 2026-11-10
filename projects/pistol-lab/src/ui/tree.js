/** The assembly hierarchy tree, generated from the PL-01 component dossier. */

import { GROUPS, LAYERS, PART_SPECS } from '../model/part-specs.js';
import { ICONS, eyeMarkup } from './icons.js';

const normalise = (value) => value.toLowerCase().replaceAll(/[\s\-_/]+/g, ' ').trim();

export class TreeView {
  constructor({ container, statusEl, callbacks = {} }) {
    this.container = container;
    this.statusEl = statusEl;
    this.callbacks = callbacks;
    this.groups = new Map();
    this.items = new Map();
    this.collapsed = new Set();
    this.query = '';
    this.selectedId = null;
    this.hoveredId = null;
    this._build();
    this._bind();
  }

  _build() {
    const fragment = document.createDocumentFragment();
    for (const group of GROUPS) {
      const parts = PART_SPECS.filter((part) => part.group === group.id);
      const groupEl = document.createElement('section');
      groupEl.className = 'tree-group';
      groupEl.dataset.group = group.id;
      groupEl.setAttribute('role', 'group');

      const head = document.createElement('div');
      head.className = 'tree-group__head';
      head.setAttribute('role', 'treeitem');
      head.setAttribute('aria-expanded', 'true');
      head.setAttribute('aria-label', `${group.label}, ${parts.length} components`);
      head.tabIndex = 0;
      head.innerHTML = `
        <button type="button" class="tree-group__toggle" aria-label="Collapse ${group.label}" aria-expanded="true">
          ${ICONS.chevron}
        </button>
        <span class="tree-group__title">${group.label}</span>
        <span class="tree-group__count mono">${String(parts.length).padStart(2, '0')}</span>
        <button type="button" class="tree-group__eye" data-group-eye="${group.id}" aria-label="Hide ${group.label}" aria-pressed="true">
          ${eyeMarkup(true)}
        </button>
      `;

      const children = document.createElement('div');
      children.className = 'tree-group__children';
      children.setAttribute('role', 'group');

      for (const part of parts) {
        const item = document.createElement('div');
        item.className = 'tree-item';
        item.dataset.partId = part.id;
        item.setAttribute('role', 'treeitem');
        item.setAttribute('aria-selected', 'false');
        item.setAttribute('aria-label', `${part.name}, ${part.code}, ${LAYERS[part.layer].label}`);
        item.tabIndex = 0;
        item.innerHTML = `
          <span class="tree-item__index mono">${String(part.index).padStart(2, '0')}</span>
          <span class="tree-item__body">
            <span class="tree-item__name">${part.name}</span>
            <span class="tree-item__meta mono">${part.code.replace('PL01-', '')} · ${LAYERS[part.layer].label}</span>
          </span>
          <button type="button" class="tree-item__eye" data-part-eye="${part.id}" aria-label="Hide ${part.name}" aria-pressed="true">
            ${eyeMarkup(true)}
          </button>
        `;
        children.appendChild(item);
        this.items.set(part.id, {
          el: item,
          spec: part,
          eye: item.querySelector('.tree-item__eye'),
          name: normalise(`${part.name} ${part.nameZh} ${part.code} ${part.id} ${part.finishLabel} ${LAYERS[part.layer].label} ${group.label}`),
        });
      }

      groupEl.append(head, children);
      fragment.appendChild(groupEl);
      this.groups.set(group.id, {
        el: groupEl,
        head,
        children,
        toggle: head.querySelector('.tree-group__toggle'),
        eye: head.querySelector('.tree-group__eye'),
        spec: group,
        parts,
      });
    }

    const empty = document.createElement('div');
    empty.className = 'tree-empty mono';
    empty.hidden = true;
    empty.textContent = 'NO COMPONENTS MATCH THIS QUERY';
    fragment.appendChild(empty);
    this.emptyEl = empty;
    this.container.appendChild(fragment);
    this._updateSearchStatus();
  }

  _bind() {
    this.container.addEventListener('click', (event) => {
      const eye = event.target.closest('[data-part-eye]');
      if (eye) {
        event.preventDefault();
        event.stopPropagation();
        this.callbacks.onToggleVisibility?.(eye.dataset.partEye);
        return;
      }
      const groupEye = event.target.closest('[data-group-eye]');
      if (groupEye) {
        event.preventDefault();
        event.stopPropagation();
        this.callbacks.onToggleGroupVisibility?.(groupEye.dataset.groupEye);
        return;
      }
      const toggle = event.target.closest('.tree-group__toggle');
      if (toggle) {
        event.preventDefault();
        event.stopPropagation();
        const group = toggle.closest('.tree-group');
        this._toggleCollapse(group.dataset.group);
        return;
      }
      const head = event.target.closest('.tree-group__head');
      if (head) {
        const group = head.closest('.tree-group');
        this._toggleCollapse(group.dataset.group);
        return;
      }
      const item = event.target.closest('.tree-item');
      if (item) {
        this.callbacks.onSelect?.(item.dataset.partId, 'tree');
      }
    });

    this.container.addEventListener('keydown', (event) => {
      const item = event.target.closest('.tree-item');
      const head = event.target.closest('.tree-group__head');
      if (item) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          this.callbacks.onSelect?.(item.dataset.partId, 'tree-keyboard');
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          this._moveFocus(item, event.key === 'ArrowDown' ? 1 : -1);
        } else if (event.key === 'ArrowLeft') {
          const group = item.closest('.tree-group');
          if (group) this._toggleCollapse(group.dataset.group, true);
        } else if (event.key === 'ArrowRight') {
          const group = item.closest('.tree-group');
          if (group) this._toggleCollapse(group.dataset.group, false);
        }
        return;
      }
      if (head) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          this._toggleCollapse(head.closest('.tree-group').dataset.group);
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          this._moveFocus(head, event.key === 'ArrowDown' ? 1 : -1);
        } else if (event.key === 'ArrowLeft') {
          this._toggleCollapse(head.closest('.tree-group').dataset.group, true);
        } else if (event.key === 'ArrowRight') {
          this._toggleCollapse(head.closest('.tree-group').dataset.group, false);
        }
      }
    });

    this.container.addEventListener('pointerover', (event) => {
      const item = event.target.closest('.tree-item');
      if (item) this.callbacks.onHover?.(item.dataset.partId);
    });
    this.container.addEventListener('pointerleave', () => this.callbacks.onHover?.(null));
    this.container.addEventListener('pointerout', (event) => {
      if (event.relatedTarget && this.container.contains(event.relatedTarget)) return;
      this.callbacks.onHover?.(null);
    });
  }

  _toggleCollapse(groupId, forceCollapsed) {
    const group = this.groups.get(groupId);
    if (!group) return;
    const collapsed = forceCollapsed === undefined ? !this.collapsed.has(groupId) : forceCollapsed;
    if (collapsed) this.collapsed.add(groupId);
    else this.collapsed.delete(groupId);
    group.el.classList.toggle('is-collapsed', collapsed);
    group.head.setAttribute('aria-expanded', String(!collapsed));
    group.toggle.setAttribute('aria-expanded', String(!collapsed));
    group.toggle.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} ${group.spec.label}`);
  }

  _moveFocus(current, direction) {
    const focusable = [...this.container.querySelectorAll('.tree-group__head, .tree-item')].filter(
      (element) => !element.hidden && !element.closest('[hidden]'),
    );
    const index = focusable.indexOf(current);
    const next = focusable[(index + direction + focusable.length) % focusable.length];
    next?.focus();
  }

  _updateSearchStatus() {
    if (!this.statusEl) return;
    if (!this.query) {
      this.statusEl.textContent = '';
      this.statusEl.hidden = true;
      return;
    }
    const count = [...this.items.values()].filter((item) => !item.el.hidden).length;
    this.statusEl.hidden = false;
    this.statusEl.textContent = `${String(count).padStart(2, '0')} MATCH${count === 1 ? '' : 'ES'} / PL-01`;
  }

  setSearch(rawQuery) {
    this.query = normalise(rawQuery ?? '');
    let visible = 0;
    for (const item of this.items.values()) {
      const match = !this.query || item.name.includes(this.query);
      item.el.hidden = !match;
      if (match) visible += 1;
    }
    for (const group of this.groups.values()) {
      const hasVisible = [...group.children.querySelectorAll('.tree-item')].some((item) => !item.hidden);
      group.el.hidden = !hasVisible;
      if (this.query && hasVisible) {
        group.el.classList.remove('is-collapsed');
        group.head.setAttribute('aria-expanded', 'true');
        group.toggle.setAttribute('aria-expanded', 'true');
      } else if (!this.query && this.collapsed.has(group.spec.id)) {
        group.el.classList.add('is-collapsed');
      }
    }
    this.emptyEl.hidden = visible > 0;
    this._updateSearchStatus();
  }

  setHovered(id) {
    if (this.hoveredId === id) return;
    if (this.hoveredId) this.items.get(this.hoveredId)?.el.classList.remove('is-hovered');
    this.hoveredId = id;
    if (id) this.items.get(id)?.el.classList.add('is-hovered');
  }

  setSelected(id, { scroll = true } = {}) {
    if (this.selectedId && this.selectedId !== id) {
      const previous = this.items.get(this.selectedId);
      previous?.el.classList.remove('is-selected');
      previous?.el.setAttribute('aria-selected', 'false');
    }
    this.selectedId = id;
    if (!id) return;
    const item = this.items.get(id);
    if (!item) return;
    item.el.classList.add('is-selected');
    item.el.setAttribute('aria-selected', 'true');
    if (scroll) item.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  updateVisibility(model) {
    const groupStates = new Map();
    for (const [id, item] of this.items.entries()) {
      const part = model.getPart(id);
      const visible = part ? !part.hidden : true;
      item.el.classList.toggle('is-hidden', !visible);
      item.eye.innerHTML = eyeMarkup(visible);
      item.eye.setAttribute('aria-pressed', String(visible));
      item.eye.setAttribute('aria-label', `${visible ? 'Hide' : 'Show'} ${item.spec.name}`);
      const state = groupStates.get(item.spec.group) ?? { total: 0, visible: 0 };
      state.total += 1;
      state.visible += visible ? 1 : 0;
      groupStates.set(item.spec.group, state);
    }
    for (const [groupId, group] of this.groups.entries()) {
      const state = groupStates.get(groupId) ?? { total: 0, visible: 0 };
      const allVisible = state.visible === state.total;
      const noneVisible = state.visible === 0;
      group.el.classList.toggle('is-off', noneVisible);
      group.el.classList.toggle('is-partial', !allVisible && !noneVisible);
      group.eye.innerHTML = eyeMarkup(!noneVisible);
      group.eye.setAttribute('aria-pressed', String(allVisible));
      group.eye.setAttribute('aria-label', `${allVisible ? 'Hide' : 'Show'} ${group.spec.label}`);
    }
  }

  updateDimming({ isolated, selectedId, xray }) {
    for (const [id, item] of this.items.entries()) {
      const dimmed = (isolated && selectedId && id !== selectedId) || (xray && item.spec.layer === 'shell');
      item.el.classList.toggle('is-dimmed', Boolean(dimmed));
    }
  }

  dispose() {
    this.container.replaceChildren();
    this.items.clear();
    this.groups.clear();
  }
}

