// Bringing a row into sight in the ScrollBox around it, on every renderer.
// Internal, not an entry: the menus scroll to the item they focus with it,
// and the lists walked from a field (the combobox family, the Launcher, the
// TimePicker's columns) to the option the keyboard is on, which takes no focus.

import { $active, $after, $context, $lookup, $untrack, $watch } from 'ren-core';
import { $nextFrame, boxOf } from './tween.js';

/** @typedef {{ to: (on: () => boolean, node: () => any) => void }} Bring scrolls to a row, while it is `on` */

/** The nearest ScrollBox, asked to bring a row into sight; null in none (a combobox's panel starts afresh: the page's is not its own). */
export const ScrollerContext = $context(/** @type {Bring | null} */ (null));

/**
 * Scrolls a node down or up into sight in its scroller, as little as it
 * takes; nothing before either is laid out. Their boxes are as painted: in
 * a panel that grows as it opens, the way to go is scaled back.
 * @param {any} scroller @param {any} node
 */
export function reveal(scroller, node) {
  const box = boxOf(scroller);
  const item = boxOf(node);
  if (box.height === 0 || item.height === 0) return;
  const above = item.y - box.y;
  const below = item.y + item.height - box.y - box.height;
  const by = above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
  if (by !== 0) scroller.scrollTop += by * ((scroller.offsetHeight || scroller.clientHeight || box.height) / box.height);
}

/**
 * A ScrollBox's `Bring`: at once, for what is laid out, and past the next
 * frame, by which a canvas has laid out what this change shows or moves (a
 * panel just opened, a list just narrowed).
 * @param {() => any} scroller @returns {Bring}
 */
export function $bring(scroller) {
  const R = $active();
  const next = $nextFrame();
  return {
    to(on, node) {
      const bring = () => void ($untrack(R, on) && reveal(scroller(), node()));
      $after(R, bring);
      next(() => next(bring));
    },
  };
}

/**
 * The row of a list walked from its field, while it is the active one
 * (`on`): the field's active descendant by its `id`, and in sight in the
 * ScrollBox around it (unless `still()`: the pointer made it active).
 * @param {{ markActive: (id: string) => () => void }} store @param {string} id @param {() => boolean} on @param {() => any} node @param {() => boolean} [still]
 */
export function $activeRow(store, id, on, node, still) {
  const bring = /** @type {Bring | null} */ ($lookup(ScrollerContext));
  $watch($active(), on, now => {
    if (!now) return undefined;
    if (bring !== null && still?.() !== true) bring.to(on, node);
    return store.markActive(id);
  });
}
