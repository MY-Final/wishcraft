/** Inline SVG icons used by the dynamically generated tree and inspector. */

export const ICONS = {
  eye: `<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2.2 9s2.4-4.1 6.8-4.1S15.8 9 15.8 9s-2.4 4.1-6.8 4.1S2.2 9 2.2 9Z"/><circle cx="9" cy="9" r="1.9"/></svg>`,
  eyeOff: `<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2.2 9s2.4-4.1 6.8-4.1c1.2 0 2.2.3 3.1.8M15.8 9s-2.4 4.1-6.8 4.1c-1.2 0-2.2-.3-3.1-.8"/><path d="m3 15 12-12"/></svg>`,
  chevron: `<svg viewBox="0 0 14 14" aria-hidden="true"><path d="m5 3 4 4-4 4"/></svg>`,
  dot: `<svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="2.2"/></svg>`,
};

export const eyeMarkup = (visible) => (visible ? ICONS.eye : ICONS.eyeOff);
