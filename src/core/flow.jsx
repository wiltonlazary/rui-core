// The way a row runs. `dir` (ren-core's) is inherited from anywhere above a
// component, and the rows under it mirror by themselves; what a component
// works out in px or by an arrow key (a drag, a strip's inset, the neighbor
// asked for) mirrors with them. The way is read from the layout, the same on
// every renderer: the items of a row, in their order, lie to the left or to
// the right of each other. Prefer a row that mirrors by itself (a spacer
// before a part, not a `left`) where one can say it. Internal, not an entry.

import { View, $active, $signal, $read, $write, $untrack } from 'ren-core';
import { DECOR } from '../theme/meaning.js';
import { boxOf } from './misc/tween.js';
import { kidsOf } from './shown.js';

/** A node's laid-out box, or null: not laid out, or not an element. @param {any} node */
const laid = node => {
  const b = boxOf(node);
  return b.width > 0 || b.height > 0 ? b : null;
};

/** The boxes of a list of nodes, or of what a node holds: its children, down through wrappers of one. @param {any} from */
function boxesOf(from) {
  if (Array.isArray(from)) return from.map(laid).filter(b => b !== null);
  for (let at = from; at != null; ) {
    const kids = kidsOf(at).filter(n => laid(n) !== null);
    if (kids.length !== 1) return kids.map(boxOf);
    at = kids[0];
  }
  return [];
}

/**
 * 1 for a row that runs left to right, -1 right to left, 0 where the layout
 * does not say (nothing laid out, or no two items on one line): the first
 * two neighbors on one line tell, by their middles.
 * @param {any} from the row's node, or its items' nodes in order
 * @returns {-1 | 0 | 1}
 */
function wayOf(from) {
  const boxes = boxesOf(from);
  for (let i = 1; i < boxes.length; i++) {
    const [a, b] = [boxes[i - 1], boxes[i]];
    const by = b.x + b.width / 2 - (a.x + a.width / 2);
    if (by !== 0 && Math.max(a.y, b.y) <= Math.min(a.y + a.height, b.y + b.height)) return by < 0 ? -1 : 1;
  }
  return 0;
}

/** Whether a row runs right to left as it is laid out now (`from`: its node, or its items' nodes in order). @param {any} from */
export const mirrored = from => wayOf(from) < 0;

/**
 * An arrow key along a row: 'ArrowRight' for the key that points to the
 * row's end and 'ArrowLeft' for the one to its start, so the two change
 * places right to left; any other key as it is.
 * @param {string} key @param {() => any} from the row's node, or its items' nodes in order
 */
export const alongRow = (key, from) => (key !== 'ArrowLeft' && key !== 'ArrowRight') || !mirrored(from()) ? key : key === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';

/**
 * The way of a component's rows as a signal, for what its style needs:
 * `rtl()` (tracked), read from two unseen points in a row of their own,
 * the `probe` (rendered once in a positioned box of the component), when it
 * is laid out and at each `measure()`.
 */
export function $flow() {
  const R = $active();
  const on = $signal(R, false);
  /** @type {any} */
  let node = null;
  const rtl = () => /** @type {boolean} */ ($read(on));
  const measure = () => {
    const way = wayOf(node);
    if (way !== 0 && way < 0 !== $untrack(R, rtl)) $write(on, way < 0);
  };
  const probe = () => (
    <View {...DECOR} ref={(/** @type {any} */ n) => (node = n)} onResize={measure} style={{ position: 'absolute', top: 0, width: 2, height: 0, direction: 'row', pointerEvents: 'none' }}>
      <View style={{ width: 1, shrink: 0 }} />
      <View style={{ width: 1, shrink: 0 }} />
    </View>
  );
  return { rtl, measure, probe };
}
