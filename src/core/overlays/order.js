// What is open over the page, in the order it opened: a sheet or a floating
// panel opened later lies over those open already, whichever kind each is. The
// layers go by kind (theme/layers.js), a panel over a sheet: a Modal opened
// from a panel, or from a Modal raised in its stack, takes the layer of what
// it is opened over. Equal layers go by their place in the portal layer, the
// later over the earlier; one that opens again in an earlier place (a
// persistent panel, a raised Modal, a pressed Window) goes one step above.
// A sheet raised among the open ones goes over the sheets, and stays under the
// panels opened from it. A layer of its own is kept as given; on what stays
// beside the page (a bar, a Floater, a Window) it raises nothing opened later.
// Internal, not an entry.

import { $active, $signal, $writable, $unowned, $read, $write, $untrack, $watch, $owner, $cleanup, read } from 'ren-core';
import { LAYERS } from '../../theme/layers.js';

/**
 * One of them: `own`, the layer it was given (it keeps that one), or null;
 * `floor`, its kind's; whether it is a `sheet`, and one that stays `beside`
 * the page; and `place`, when it was put in the portal layer (0 in place,
 * under what is there).
 * @typedef {{ own: () => number | null, floor: () => number, sheet: boolean, beside: boolean, place: number }} Opened
 */

/** Per root, what is open, the last opened last. @type {WeakMap<object, import('ren-core').Writable<Opened[]>>} */
const opened = new WeakMap();

let places = 0;

/**
 * An overlay's place among what is open. It joins as it opens (`isOpen`) and
 * leaves once it is gone (`mounted` false, its closing motion over). `z()`
 * (tracked) is its layer: the one given (`layer`), else its kind's (or
 * `floor()`) and at least that of what it opened over; `built(inPlace)` is
 * called as its nodes are made; `raise()` puts an open sheet over the others.
 * @param {{ kind: 'sheet' | 'float', beside?: boolean, isOpen: () => boolean, mounted?: () => boolean, layer?: any, floor?: () => number }} what `layer`: a value, an accessor or a signal, null for none
 * @returns {{ z: () => number, built: (inPlace?: boolean) => void, raise: () => void }}
 */
export function $order({ kind, beside = false, isOpen, mounted = isOpen, layer, floor = () => LAYERS[kind] }) {
  const R = $active();
  // One list per root, made outside the asking scope (it outlives the first of them), which one built or gone inside a computation writes.
  let list = /** @type {import('ren-core').Writable<Opened[]>} */ (opened.get(R));
  if (list === undefined) opened.set(R, (list = $unowned(R, () => $writable($signal(R, /** @type {Opened[]} */ ([]))))));
  const now = () => /** @type {Opened[]} */ ($untrack(R, () => $read(list)));
  /** @type {Opened} */
  const me = { own: () => read(layer) ?? null, floor, sheet: kind === 'sheet', beside, place: 0 };
  const others = () => now().filter(o => o !== me);
  const leave = () => {
    if (now().includes(me)) $write(list, others());
  };
  $watch(R, isOpen, open => open && now().at(-1) !== me && $write(list, [...others(), me]));
  $watch(R, () => isOpen() || mounted(), there => there || leave());
  const owner = $owner(R);
  if (owner != null) $cleanup(/** @type {any} */ (owner), leave);
  return {
    raise() {
      const all = now();
      const at = all.findLastIndex(o => o.sheet);
      if (all.includes(me) && all[at] !== me) $write(list, [...all.slice(0, at + 1).filter(o => o !== me), me, ...all.slice(at + 1)]);
    },
    built(inPlace = false) {
      me.place = inPlace ? 0 : ++places;
      $write(list, [...others(), me]);
    },
    z() {
      const given = me.own();
      if (given !== null) return Number(given);
      /** The highest layer so far, and the latest place in it. */
      let top = -Infinity;
      let last = 0;
      for (const o of /** @type {Opened[]} */ ($read(list))) {
        const set = o.own();
        const z = set !== null ? Number(set) : Math.max(o.floor(), o.place > last ? top : top + 1);
        if (o === me) return z;
        if (set !== null && o.beside) continue;
        if (z > top) [top, last] = [z, o.place];
        else if (z === top) last = Math.max(last, o.place);
      }
      return floor();
    },
  };
}
