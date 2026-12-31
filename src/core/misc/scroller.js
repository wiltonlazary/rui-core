// Bringing a row into sight in the ScrollBox around it as a list changes, on
// every renderer and from a worker (ren-core's `reveal` scrolls it).
// Internal, not an entry: the lists walked from a field (the combobox family,
// the Launcher, the TimePicker's columns) scroll to the option the keyboard
// is on, which takes no focus.

import { $active, $after, $context, $lookup, $untrack, $watch, reveal } from 'ren-core';
import { $nextFrame } from './tween.js';

/** @typedef {{ to: (on: () => boolean, node: () => any) => void }} Bring scrolls to a row, while it is `on` */

/** The nearest ScrollBox, asked to bring a row into sight; null in none (a combobox's panel starts afresh: the page's is not its own). */
export const ScrollerContext = $context(/** @type {Bring | null} */ (null));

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
