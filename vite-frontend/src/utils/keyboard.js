const STEPS = {
  vertical: { ArrowDown: 1, ArrowUp: -1 },
  horizontal: { ArrowRight: 1, ArrowLeft: -1 }
};

/**
 * Arrow-key, Home and End movement inside a composite widget (menu, tabs, radio group).
 * Moves focus with wrap-around and returns the newly focused element, or null when the key
 * isn't a movement key. Horizontal arrows follow the reading direction.
 * @param {{ key: string, preventDefault: () => void }} event
 * @param {HTMLElement[]} items
 * @param {'vertical' | 'horizontal'} [orientation]
 */
export function moveFocus(event, items, orientation = 'vertical') {
  if (!items.length) return null;
  const current = items.findIndex((item) => item === document.activeElement);
  /** @type {Record<string, number>} */
  const steps = STEPS[orientation];
  let index;
  if (event.key === 'Home') index = 0;
  else if (event.key === 'End') index = items.length - 1;
  else if (steps[event.key]) {
    const rtl = orientation === 'horizontal' && getComputedStyle(items[0]).direction === 'rtl';
    const step = rtl ? -steps[event.key] : steps[event.key];
    index = current === -1 ? (step > 0 ? 0 : items.length - 1) : (current + step + items.length) % items.length;
  } else return null;
  event.preventDefault();
  items[index].focus();
  return items[index];
}
