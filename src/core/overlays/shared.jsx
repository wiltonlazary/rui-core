// What the overlays and the combobox share: controlled or uncontrolled
// state, time on the Clock (a presence with its transition, on
// misc/tween.js's tween; a delay), measurement, the layer a Portal opens over the page, a close
// button, and the placement of a panel against its trigger.
//
// Placement is portable: the panel sits in an "anchor box", an absolute
// View exactly over its trigger, and inside it in a "placement box" whose
// percent insets put it on a side of the anchor (`top: '100%'` is below) and
// whose flex alignment gives the -start, center and -end alignments (a
// centered child wider than its box overflows both sides, as CSS's). In a
// Portal the anchor box is placed at the trigger's getBoundingClientRect()
// less the origin of the portal's container (measured the same way, so the
// page's scroll and a positioned container cancel out; `overPage`, for a
// trigger in a panel of a three.js scene); inline (`portal`
// false, or where a node cannot be measured, as a worker's Handle) the
// placement box is a child of the trigger's wrapper, which is its anchor.

import { View, Shape, Action, Portal, Show, read, $active, $signal, $read, $write, $untrack, $watch, $lookup, $owner, $cleanup, $batch, $scrolls, $moves, $presses, Runtime } from 'ren-core';
import { Clock, MOTION } from '../../theme/motion.js';
import { LAYERS } from '../../theme/layers.js';
import { $ui } from '../../theme/theme.jsx';
import { pageColors, colorOf } from '../../theme/resolve.js';
import { styled, pressLook } from '../../theme/style.js';
import { transitionStyle, presetOf } from '../misc/collapse.jsx';
import { $tween } from '../misc/tween.js';
import { collide, heightOn } from './collide.js';
import { labelsIn } from '../../theme/labels.js';
import { AWAY, $flow } from '../flow.jsx';

// ---------------------------------------------------------------------------
// State

/**
 * A value that is controlled (`props[name]` given: read from it, `change`
 * told) or uncontrolled (its own signal from `props[initial]` or
 * `fallback`, per root).
 * @template T
 * @param {Record<string, any>} props @param {string} name @param {string | null} initial @param {T} fallback @param {((value: T) => void)} [change]
 * @returns {{ get: () => T, set: (value: T) => void }}
 */
export function $controlled(props, name, initial, fallback, change) {
  const R = $active();
  const start = initial === null ? undefined : $untrack(R, () => read(props[initial]));
  const own = $signal(R, /** @type {T} */ (start === undefined ? fallback : start));
  const controlled = () => props[name] !== undefined;
  return {
    get: () => (controlled() ? /** @type {T} */ (read(props[name]) ?? fallback) : $read(own)),
    set(value) {
      if (!controlled()) $write(own, value);
      change?.(value);
    },
  };
}

/**
 * A part prop in its four forms as the built-in part's options: `false`
 * (or null) no part, `true` the built-in part, an options object as it
 * is, and a node (your own part) as `{ node }`. `fallback` stands for an
 * unset prop.
 * @param {any} value @param {any} [fallback]
 * @returns {Record<string, any> | null}
 */
export function partOf(value, fallback = true) {
  const v = value === undefined ? fallback : value;
  if (v === false || v == null) return null;
  if (v === true) return {};
  return typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype ? v : { node: v };
}

/**
 * What closes an overlay (`dismiss`): `{ escape, outside }`, both true by
 * default; `false` for neither.
 * @param {any} value
 * @returns {{ escape: boolean, outside: boolean }}
 */
export function dismissOf(value) {
  if (value === false) return { escape: false, outside: false };
  if (value == null || value === true) return { escape: true, outside: true };
  return { escape: value.escape !== false, outside: value.outside !== false };
}

/**
 * A backdrop's color: the deepest ground of the dark page (its `sunken`
 * role), in both schemes, so a shade over the page reads as dusk.
 * @param {any} theme
 */
export const shadeColor = theme => pageColors(theme, 'dark').sunken;

/**
 * A backdrop's opacity: the disabled step in the light scheme, the muted
 * one in the dark (a dark page needs more shade to set the content off);
 * the opacity steps are the nearest tokens until the theme has a shade one.
 * @param {any} theme @param {'light' | 'dark'} scheme
 */
export const shadeOpacity = (theme, scheme) => (scheme === 'dark' ? theme.opacity.muted : theme.opacity.disabled);

// ---------------------------------------------------------------------------
// Time

/** @typedef {import('../../theme/motion.js').ClockValue} ClockValue */

/**
 * A delay on the Clock, owned by the calling component: `run(ms, fn)` calls
 * `fn` in a batch after `ms` (at once for 0), replacing a pending one;
 * `cancel()` drops it.
 */
export function $delay() {
  const R = $active();
  const clock = /** @type {ClockValue} */ ($lookup(Clock));
  /** @type {(() => void) | null} */
  let cancel = null;
  const drop = () => {
    if (cancel !== null) cancel();
    cancel = null;
  };
  const owner = $owner(R);
  if (owner != null) $cleanup(/** @type {any} */ (owner), drop);
  return {
    /** @param {number} ms @param {() => void} fn */
    run(ms, fn) {
      drop();
      if (!(ms > 0)) return void fn();
      const end = clock.now() + ms;
      const tick = (/** @type {number} */ now) => {
        cancel = null;
        if (now >= end) $batch(R, fn);
        else cancel = clock.frame(tick); // timer: feature, a delay counted on the Clock's frames
      };
      cancel = clock.frame(tick); // timer: feature, a delay counted on the Clock's frames
    },
    cancel: drop,
    pending: () => cancel !== null,
  };
}

/**
 * @typedef {object} Timing a motion's timing: the `motion` prop's
 * `duration` (ms), `exit` (the closing's ms; the duration by default) and
 * `easing` (a curve's name, 'ease-out' by default, or a function)
 * @property {number} duration
 * @property {number=} exit
 * @property {(string | ((t: number) => number))=} easing
 */

/** A duration in ms: a number as it is, or a `MOTION` preset's name ('quick', 'base', 'calm'). @param {any} v @returns {number | undefined} */
const msOf = v => {
  if (v == null || typeof v === 'number') return v ?? undefined;
  const p = /** @type {any} */ (MOTION)[v];
  return typeof p === 'number' ? p : p?.duration;
};

/**
 * A `motion` prop as its options: a preset's name (`motion="quick"`) is
 * `{ duration }`; an object is as it is (`{ effect, duration, exit,
 * easing }`, its durations in ms or preset names).
 * @param {any} motion
 * @returns {Record<string, any>}
 */
export const motionOf = motion => (typeof motion === 'string' ? { duration: msOf(motion) } : (motion ?? {}));

/**
 * A `motion` prop's timing, `fallback` the overlay's own default (ms or a
 * preset's name).
 * @param {any} motion @param {number | string} fallback
 * @returns {Timing}
 */
export const timingOf = (motion, fallback) => {
  const m = motionOf(motion);
  return { duration: msOf(m.duration) ?? /** @type {number} */ (msOf(fallback)), exit: msOf(m.exit), easing: m.easing };
};

/**
 * Presence with a transition: `mounted()` is true while `open()` is or while
 * it closes; `t()` goes 0 to 1 as it opens (over the timing's `duration` on
 * the Clock, by its `easing`) and back as it closes (over its `exit`).
 * `exited` is called once it has closed.
 * @param {() => boolean} open @param {() => Timing} timing @param {{ entered?: () => void, exited?: () => void }} [on]
 */
export function $presence(open, timing, on = {}) {
  const R = $active();
  const first = $untrack(R, open);
  const t = $tween(first ? 1 : 0);
  const mounted = $signal(R, first);
  let seen = first;
  $watch(R, open, value => {
    if (value === seen) return;
    seen = value;
    const { duration, exit, easing } = $untrack(R, timing);
    if (value) {
      $write(mounted, true);
      t.to(1, duration, on.entered, easing);
    } else
      t.to(
        0,
        exit ?? duration,
        () => {
          $write(mounted, false);
          on.exited?.();
        },
        easing,
      );
  });
  return { mounted: () => /** @type {boolean} */ ($read(mounted)), t: () => /** @type {number} */ ($read(t.value)) };
}

/**
 * The style of content at motion progress `t` (1 in place): an
 * `effect` (a name or a Preset) as opacity and transforms, painted and
 * never laid out.
 * @param {number} t @param {string | import('../misc/collapse.jsx').Preset | undefined} effect
 */
export const moved = (t, effect) => transitionStyle(t, presetOf(effect));

// ---------------------------------------------------------------------------
// Measurement

/**
 * A node's border box in the surface's space, as getBoundingClientRect()
 * gives it on ren-dom and ren-canv; null where the node cannot say (a
 * worker's Handle).
 * @param {any} node
 * @returns {{ x: number, y: number, width: number, height: number } | null}
 */
export function rectOf(node) {
  if (node == null || typeof node.getBoundingClientRect !== 'function') return null;
  const r = node.getBoundingClientRect();
  return { x: r.x ?? r.left ?? 0, y: r.y ?? r.top ?? 0, width: r.width ?? 0, height: r.height ?? 0 };
}

/**
 * A box of a node's surface (its point, with no size) where it shows in the
 * portal layer's: the same, but for a node in a panel of a three.js scene,
 * whose boxes and points are in the panel's own pixels, which its surface
 * (`getRootNode()`) places on the canvas.
 * @param {any} node @param {{ x: number, y: number, width?: number, height?: number }} box
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function overPage(node, { x, y, width = 0, height = 0 }) {
  const surface = typeof node?.getRootNode === 'function' ? node.getRootNode() : null;
  if (surface?.panel !== true || typeof surface.screen !== 'function') return { x, y, width, height };
  const [left, top, w, h] = surface.screen(null, x, y, x + width, y + height);
  return { x: left, y: top, width: w, height: h };
}

/**
 * The room a portal's content has: the viewport (`screen`, a fixed View
 * over it) within the portal layer's own box (`layer`, an absolute View
 * over it), which on ren-dom is a nested root's host's (a frame around
 * it clips it). A layer measured empty or off the viewport leaves the
 * viewport; null when the viewport cannot be measured.
 * @param {any} screen @param {any} layer
 */
export function roomOf(screen, layer) {
  const v = rectOf(screen);
  if (v === null || v.width <= 0 || v.height <= 0) return null;
  const l = rectOf(layer);
  if (l === null) return v;
  const x = Math.max(v.x, l.x);
  const y = Math.max(v.y, l.y);
  const width = Math.min(v.x + v.width, l.x + l.width) - x;
  const height = Math.min(v.y + v.height, l.y + l.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : v;
}

/** True when a node can be measured (not a worker's Handle). @param {any} node */
export const measurable = node => node != null && typeof node.getBoundingClientRect === 'function';

export { focus, focusStill, STILL } from '../focus.js';

/**
 * The element with the focus in a node's document, on every renderer (the
 * DOM's document or shadow root, a canvas item's Document); null where the
 * node cannot say (a worker's Handle).
 * @param {any} node
 */
export const activeOf = node => (node != null && typeof node.getRootNode === 'function' ? (node.getRootNode()?.activeElement ?? null) : null);

// ---------------------------------------------------------------------------
// The layer

/**
 * Content over the page: a Portal (the renderer's portal layer, or
 * `into`) holding a View over the whole layer (`position: 'absolute'`,
 * `inset: 0`) at `layer`. With `portal` false it renders in place,
 * covering its parent instead.
 *
 * On ren-dom the portal's container is the root's host element (the
 * page's body without one), so the layer covers that element's
 * positioned ancestor: the viewport for an application's root, a frame's
 * box for a root nested in one; on ren-canv the portal layer is as wide
 * and as high as the viewport. `prevent` cancels those default actions
 * on it (a menu's backdrop: the browser's context menu); `dir` is the way
 * its content reads there (`$flow`'s, from where it is opened; in place it
 * inherits it). `when` (an accessor) brings it and takes it away, its place
 * in the portal layer kept: built before the panel it belongs under, it is
 * under it whenever it comes. `built` is called as it is made, with whether
 * it is in place (`$order`).
 * @param {{ built?: (inPlace: boolean) => void, layer?: any, dir?: any, portal?: any, into?: any, when?: () => boolean, style?: any, children?: any, onPointerDown?: any, onPointerCancel?: any, onPress?: any, onKey?: any, ref?: any, prevent?: any }} props
 */
export function Layer(props) {
  const style = () => ({ position: 'absolute', inset: 0, zIndex: read(props.layer) ?? LAYERS.sheet, ...read(props.style) });
  const inPlace = read(props.portal) === false;
  props.built?.(inPlace);
  const cover = () => (
    <View ref={props.ref} dir={inPlace ? undefined : props.dir} style={style} onKey={props.onKey} onPointerDown={props.onPointerDown} onPointerCancel={props.onPointerCancel} onPress={props.onPress} prevent={props.prevent}>
      {props.children}
    </View>
  );
  const content = props.when === undefined ? cover() : <Show when={props.when}>{cover}</Show>;
  if (inPlace) return content;
  return <Portal into={props.into}>{content}</Portal>;
}

/**
 * True for a worker's event: it says nothing of the node it is on (it is
 * its own `target`, and has no `currentTarget`), and its
 * `preventDefault` does nothing.
 * @param {any} e
 */
export const remote = e => e != null && e.target === e;

/** Whether what is built runs in a worker: its handlers that only mark a worker's events are left out elsewhere, as a canvas gives a touch to what hears it. */
export const inWorker = () => $lookup(Runtime).runtime === 'worker';

/** The keys along a column, along a row, to its ends, and all of them, as `prevent` names them. */
export const UP_DOWN = 'key:ArrowUp key:ArrowDown';
export const LEFT_RIGHT = 'key:ArrowLeft key:ArrowRight';
export const ENDS = 'key:Home key:End';
export const MOVES = `${UP_DOWN} ${LEFT_RIGHT} ${ENDS}`;

/**
 * The scrolling keys a part's `onKey` takes, to spread beside it: in a
 * worker, where the handler prevents nothing, its `prevent` names them, so
 * the main thread keeps the page where it is. Nothing elsewhere: the
 * handler prevents each as it takes it.
 * @param {string | (() => string | false)} keys false while it takes none
 */
export const takes = keys => (inWorker() ? { prevent: keys } : null);

/**
 * What a panel with no backdrop goes by: the last press on its trigger, in
 * whose wrapper it lies (`near`), and the last event in it (`inside`).
 * @typedef {{ close: () => void, near?: any, inside?: any }} Uncovered
 */

/** The panels open with no backdrop (`$elsewhere`), by root, the last opened last. @type {WeakMap<object, Uncovered[]>} */
const uncovered = new WeakMap();

/**
 * Whether a panel with no backdrop is open in the root: a press elsewhere
 * closes it alone, as one on a backdrop, so a dialog around leaves it.
 * @param {object} R
 */
export const isUncovered = R => (uncovered.get(R)?.length ?? 0) > 0;

/**
 * Closes a panel that has no backdrop by a press elsewhere in the root,
 * which goes on to what it is on: the panel lies in its trigger where a
 * node cannot be measured (a worker's), and a backdrop, in the portal
 * layer, would lie over it. Of several open, the last opened closes, as if
 * its backdrop lay over the others; one whose trigger the press is on is
 * passed over, as that press may have just opened it. Runs while the owner
 * lives.
 * @param {Uncovered} panel
 */
export function $elsewhere(panel) {
  const R = $active();
  const panels = uncovered.get(R) ?? [];
  uncovered.set(R, panels);
  // A menu opened at the point of a press: that press is the one on its trigger.
  if (opener !== null) panel.near = opener;
  opener = null;
  panels.push(panel);
  $cleanup(/** @type {any} */ ($owner(R)), () => void panels.splice(panels.indexOf(panel), 1));
  // They hear a press in the order they opened: once the last has closed, none is left to hear it.
  $presses((/** @type {any} */ e) => {
    let i = panels.length - 1;
    while (i >= 0 && panels[i].near === e && panels[i].inside !== e) i--;
    if (panels[i] === panel && panel.inside !== e) panel.close();
  });
}

/** The press in a worker that opens a menu at its point, until the menu stands (`opens`). @type {any} */
let opener = null;

/** Notes the press that opens a menu at its point (a right one). @param {any} e */
export const opens = e => {
  if (remote(e)) opener = e;
};

/** The last press kept in a worker (`keep`). @type {any} */
let kept = null;

/**
 * Keeps a pointerdown to the part it is on: what is around it leaves it
 * alone (a field, whose box would open its panel). It goes no further; in
 * a worker, while a panel has no backdrop, it goes on marked (`isKept`),
 * as that panel closes by it (`$elsewhere`).
 * @param {any} e
 */
export const keep = e => {
  answered = null;
  if (remote(e) && isUncovered($active())) kept = e;
  else e?.stopPropagation?.();
};

/** Whether a part of what hears a pointerdown keeps it (`keep`). @param {any} e */
export const isKept = e => e != null && e === kept;

/** Notes a press a trigger's wrapper hears as one on the trigger (`near`): what a field in the trigger keeps is a press elsewhere. @param {{ near?: any }} store @param {any} e */
export const note = (store, e) => {
  if (!isKept(e)) store.near = e;
};

/** The part that answered a key in a worker, the key's press still to come (`answer`). @type {object | null} */
let answered = null;

/**
 * Keeps Enter or Space on a part's focused Action to what the part does
 * with it: the press it makes is prevented or, in a worker, where nothing
 * prevents it, let go by (`isAnswered`).
 * @param {any} e @param {object} part
 */
export const answer = (e, part) => {
  prevent(e);
  answered = remote(e) ? part : null;
};

/** Whether a press on the part's Action is the one of a key it answered (`answer`): a pointer's starts with one it keeps (`keep`). @param {object} part */
export const isAnswered = part => {
  const own = answered === part;
  if (own) answered = null;
  return own;
};

// ---------------------------------------------------------------------------
// Placement

/** @typedef {'top' | 'right' | 'bottom' | 'left'} Side */
/** @typedef {'start' | 'center' | 'end'} Align */

/** A placement ('bottom-start') as its side and alignment. @param {string | undefined} at @returns {[Side, Align]} */
export function sideOf(at) {
  const [side, align] = (at ?? 'bottom').split('-');
  return [/** @type {Side} */ (['top', 'right', 'bottom', 'left'].includes(side) ? side : 'bottom'), /** @type {Align} */ (align === 'start' || align === 'end' ? align : 'center')];
}

/**
 * The placement box's style: on `side` of its anchor box, `offset` away,
 * its child aligned by `align`; `full` makes the child as wide (or high)
 * as the anchor. The sides are physical: beside the anchor the child keeps
 * to it whichever way rows run (`rtl`: right to left).
 * @param {Side} side @param {Align} align @param {number} offset @param {boolean} full @param {boolean} rtl
 * @returns {Record<string, any>}
 */
export function placement(side, align, offset, full, rtl) {
  const justify = align;
  switch (side) {
    case 'top':
      return { position: 'absolute', bottom: '100%', left: 0, right: 0, padding: [0, 0, offset, 0], direction: 'row', justify, align: full ? 'stretch' : 'end' };
    case 'left':
      return { position: 'absolute', right: '100%', top: 0, bottom: 0, padding: [0, offset, 0, 0], direction: 'column', justify, align: rtl ? 'start' : 'end' };
    case 'right':
      return { position: 'absolute', left: '100%', top: 0, bottom: 0, padding: [0, 0, 0, offset], direction: 'column', justify, align: rtl ? 'end' : 'start' };
    default:
      return { position: 'absolute', top: '100%', left: 0, right: 0, padding: [offset, 0, 0, 0], direction: 'row', justify, align: 'start' };
  }
}

/** @typedef {import('./collide.js').Fit} Fit */

/** Two boxes the same, rounded. @param {Record<string, number> | null} a @param {Record<string, number> | null} b */
const same = (a, b) => a !== null && b !== null && Object.keys(a).every(k => Math.round(a[k]) === Math.round(b[k]));

/**
 * A panel placed against a trigger: in a Portal over the page at the
 * trigger's box (`portal` true and the trigger measurable), else inline in
 * the trigger's wrapper. `anchor()` is the wrapper node (a signal's read);
 * `children` is the panel.
 *
 * Where the nodes can be measured (not a worker's Handle), it handles
 * collisions with the viewport by its `collision` (`flip` and
 * `slide`, both true by default): the viewport is a fixed View over it
 * (`inset: 0`) within the portal layer's box (`roomOf`: a nested DOM
 * root's host), the panel's size its own box. It follows its trigger
 * while `active()`: measured again on every scroll that can move it
 * (ren-core's `$scrolls`: an ancestor's, the page's, answered in the
 * scroll's own frame), on any other move of the trigger (ren-core's
 * `$moves`: a layout shift above it, a transform, an animation), when
 * the viewport or the panel resizes, and when `follow` (given the
 * measure) is called, as the trigger's onResize.
 * The result goes to `fit` (a signal of a Fit, or null before a measure),
 * and to `room`, when given (a signal), how high a panel can be there.
 *
 * It reads the way its trigger does: the portal layer is outside the `dir`
 * above the trigger, so a probe in the trigger's wrapper tells it
 * (`$flow`), and an alignment's start and end are that way's.
 * @param {{ anchor: () => any, portal: () => boolean, at: () => string | undefined, offset: () => number, width: () => any, layer: () => number, children?: any, collision?: () => any, active?: () => boolean, fit?: any, room?: any, follow?: (measure: () => void) => void }} props
 */
export function Placed(props) {
  const R = $active();
  const ui = $ui();
  const node = $untrack(R, props.anchor);
  const can = measurable(node);
  const portal = $untrack(R, props.portal) && can;
  // `own`: the trigger's width in its own surface's pixels, which the panel's are as large as.
  const box = $signal(R, { x: 0, y: 0, width: 0, height: 0, own: 0 });
  const fit = props.fit ?? $signal(R, /** @type {Fit | null} */ (null));
  /** The portal layer's box: an absolute View over it (its corner is the panel's origin). @type {any} */
  let layer = null;
  /** @type {any} */
  let screen = null;
  /** @type {any} */
  let child = null;
  const flow = $flow();
  const collision = () => ({ flip: true, slide: true, ...(props.collision?.() ?? null) });
  const measure = () => {
    const place = rectOf(node);
    if (place === null) return;
    const r = portal ? overPage(node, place) : place;
    if (portal) {
      const o = rectOf(layer) ?? { x: 0, y: 0 };
      const next = { x: r.x - o.x, y: r.y - o.y, width: r.width, height: r.height, own: place.width };
      if (!same(next, $untrack(R, () => $read(box)))) $write(box, next);
    }
    const v = roomOf(screen, portal ? layer : null);
    const d = rectOf(child);
    if (v === null || d === null || (d.width === 0 && d.height === 0)) return;
    const [side, align] = sideOf($untrack(R, props.at));
    const m = $untrack(R, collision);
    const offset = $untrack(R, props.offset);
    const clear = $untrack(R, ui.theme).spacing.xs;
    const next = collide(r, d, v, { side, align, offset, clear, flip: m.flip !== false, slide: m.slide !== false, rtl: $untrack(R, flow.rtl) });
    if (props.room !== undefined) $write(props.room, heightOn(next.side, r, v, { offset, clear }));
    const was = /** @type {Fit | null} */ ($untrack(R, () => $read(fit)));
    if (was === null || was.side !== next.side || was.shift !== next.shift || was.center !== next.center || was.length !== next.length) $write(fit, next);
  };
  const active = () => props.active?.() ?? true;
  /** Measures again while active (a scroll, a resize). */
  const follow = () => {
    if ($untrack(R, active)) $batch(R, measure);
  };
  props.follow?.(follow);
  if (can) {
    if ($untrack(R, active)) measure();
    $watch(R, active, on => {
      if (on) measure();
    });
    $watch(R, flow.rtl, follow);
    $scrolls(follow);
    // Any other move of the trigger: a layout shift above it, a transform, an animation.
    $moves(node, follow);
  }
  /** The side it is on: the fitted one, else the one asked for. @returns {[Side, Align]} */
  const at = () => {
    const [side, align] = sideOf(props.at());
    return [/** @type {Fit | null} */ ($read(fit))?.side ?? side, align];
  };
  const place = () => {
    const [side, align] = at();
    return placement(side, align, props.offset(), props.width() === 'trigger', flow.rtl());
  };
  /** @returns {Record<string, any>} */
  const inner = () => {
    const width = props.width();
    const [side] = at();
    const vertical = side === 'top' || side === 'bottom';
    const shift = /** @type {Fit | null} */ ($read(fit))?.shift ?? 0;
    // Shown smaller in its scene, a trigger's width holds less than it does in the panel's pixels.
    const b = $read(box);
    const own = Math.round(b.own) > Math.round(b.width) ? b.own : 0;
    return {
      shrink: 0,
      ...(width === 'trigger' ? (vertical ? { grow: 1, width: '100%', ...(own > 0 ? { minWidth: own } : null) } : null) : width != null ? { width } : null),
      ...(shift !== 0 ? { position: 'relative', [vertical ? 'left' : 'top']: shift } : null),
    };
  };
  // The anchor box and the placement box lie over the trigger and beside
  // it: they let the pointer through (pointerEvents), the panel takes it.
  const content = (
    <>
      {can ? <View ref={(/** @type {any} */ n) => (screen = n)} style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }} onResize={follow} /> : null}
      <View style={() => ({ ...place(), pointerEvents: 'none' })}>
        <View ref={(/** @type {any} */ n) => (child = n)} style={() => ({ ...inner(), pointerEvents: 'auto' })} onResize={can ? follow : undefined}>
          {props.children}
        </View>
      </View>
    </>
  );
  if (!portal)
    return (
      <Portal into={node}>
        <View style={() => ({ position: 'absolute', inset: 0, zIndex: props.layer(), pointerEvents: 'none' })}>{content}</View>
        {can ? flow.probe(AWAY) : null}
      </Portal>
    );
  return (
    <>
      <Portal into={node}>{flow.probe(AWAY)}</Portal>
      <Portal>
        <View ref={(/** @type {any} */ n) => (layer = n)} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} onResize={follow} />
        <View
          dir={flow.dir}
          style={() => {
            const b = $read(box);
            return { position: 'absolute', left: b.x, top: b.y, width: b.width, height: b.height, zIndex: props.layer(), pointerEvents: 'none' };
          }}
        >
          {content}
        </View>
      </Portal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Drawn pieces

/**
 * An arrow on a panel's `side` facing its trigger: a triangle of the
 * panel's background with its border on the two outer edges; `at` (px
 * from the panel's left, or its top) places it, else `align`
 * (`offset` from the aligned edge, or centered).
 * @param {{ side: Side, align: Align, size: number, offset: number, background: string, border: string | null, at?: number | null }} a
 */
export function Arrow(a) {
  const s = a.size;
  const horizontal = a.side === 'top' || a.side === 'bottom';
  /** The triangle pointing out of the panel, in a box s*2 by s (or s by s*2). */
  const pts =
    a.side === 'bottom'
      ? [0, s, s, 0, 2 * s, s]
      : a.side === 'top'
        ? [0, 0, s, s, 2 * s, 0]
        : a.side === 'right'
          ? [s, 0, 0, s, s, 2 * s]
          : [0, 0, s, s, 0, 2 * s];
  const shapes = [{ kind: 'path', points: pts, color: a.background, closed: true }];
  if (a.border !== null) shapes.push(/** @type {any} */ ({ kind: 'path', points: pts, color: a.border, stroke: 1 }));
  // The panel's side facing the trigger: the arrow sits just outside it.
  const edge = a.side === 'bottom' ? { top: -s } : a.side === 'top' ? { bottom: -s } : a.side === 'right' ? { left: -s } : { right: -s };
  const placed = a.at != null;
  const justify = placed ? 'start' : a.align;
  // Placed, it is `at` px from the panel's left (or top), whichever way its rows run.
  const at = placed && horizontal ? { position: 'absolute', left: Math.max(0, /** @type {number} */ (a.at)), top: 0 } : null;
  const pad = placed ? 0 : [0, a.offset];
  /** @type {Record<string, any>} */
  const along = horizontal
    ? { left: 0, right: 0, height: s, direction: 'row', justify, padding: pad }
    : { top: 0, bottom: 0, width: s, direction: 'column', justify, padding: placed ? [Math.max(0, /** @type {number} */ (a.at)), 0, 0, 0] : [a.offset, 0] };
  return (
    <View aria-hidden="true" style={{ position: 'absolute', ...edge, ...along, pointerEvents: 'none' }}>
      <Shape shapes={shapes} style={/** @type {any} */ ({ width: horizontal ? 2 * s : s, height: horizontal ? s : 2 * s, shrink: 0, ...at })} />
    </View>
  );
}

/** An X of two strokes. @param {number} size @param {string} color */
export const crossFigures = (size, color) => {
  const p = size * 0.25; // geometry: the X's inset from its box's corners
  const q = size - p;
  const stroke = Math.max(1.5, size / 10);
  return [
    { kind: 'path', points: [p, p, q, q], color, stroke },
    { kind: 'path', points: [q, p, p, q], color, stroke },
  ];
};

/** A downward chevron. @param {number} size @param {string} color */
export const chevronFigures = (size, color) => [{ kind: 'path', points: [size * 0.25, size * 0.4, size * 0.5, size * 0.65, size * 0.75, size * 0.4], color, stroke: Math.max(1.5, size / 10) }];

/** A check mark. @param {number} size @param {string} color */
export const checkFigures = (size, color) => [{ kind: 'path', points: [size * 0.2, size * 0.52, size * 0.42, size * 0.72, size * 0.8, size * 0.3], color, stroke: Math.max(1.5, size / 8) }];

/**
 * A close button (ghost): an X in the page's quiet color in a square
 * press area, `size` xs to xl (the box the theme's `sizes.icon`, the X its
 * `sizes.closeIcon`), `label` for assistive technology,
 * `onPress`.
 * @param {Record<string, any>} props
 */
export function Close(props) {
  const ui = $ui();
  const dims = () => {
    const icon = /** @type {Record<string, number>} */ (ui.theme().sizes.icon);
    const closeIcon = /** @type {Record<string, number>} */ (ui.theme().sizes.closeIcon);
    const s = read(props.size) ?? 'md';
    return icon[s] == null ? [icon.md, closeIcon.md] : [icon[s], closeIcon[s]];
  };
  const style = styled(props, (theme, scheme) => {
    const [box] = dims();
    const page = pageColors(theme, scheme);
    return {
      width: box,
      height: box,
      minHeight: box,
      padding: 0,
      radius: theme.radius.sm,
      background: 'transparent',
      border: 0,
      align: 'center',
      justify: 'center',
      shrink: 0,
      ...pressLook(theme),
      hover: { background: pageColors(theme, scheme).hover },
      color: page.quiet,
    };
  });
  const ink = () => (read(props.color) != null ? colorOf(ui.theme(), ui.scheme(), read(props.color)) : pageColors(ui.theme(), ui.scheme()).quiet);
  return (
    <Action ref={props.ref} label={() => read(props.label) ?? labelsIn().close} onPress={props.onPress} onKey={props.onKey} style={style}>
      <Shape shapes={() => crossFigures(dims()[1], ink())} style={() => ({ width: dims()[1], height: dims()[1], shrink: 0 })} />
    </Action>
  );
}

/**
 * A pointer-down handler that runs `fn` only for a press on the node itself
 * (not on its content), as a backdrop's.
 * @param {() => void} fn
 */
export const self = fn => (/** @type {any} */ e) => {
  if (e != null && e.target === e.currentTarget) fn();
};


/** The key of a key event (ren-core's `{ key }`, the DOM's KeyboardEvent). @param {any} e @returns {string} */
export const keyOf = e => (e == null || composing(e) ? '' : String(e.key ?? ''));

/**
 * Whether a key belongs to an input method composing a word (the DOM's
 * `isComposing`, or its keyCode 229): the Enter that confirms it and the
 * arrows among its candidates are its own, never a field's command. The
 * canvases never send one. `keyOf` reads such a key as none.
 * @param {any} e
 */
export const composing = e => e != null && (e.isComposing === true || e.keyCode === 229);

/** Keeps a key from its default action (a field's edit, a button's press). @param {any} e */
export const prevent = e => void e?.preventDefault?.();

/**
 * An Escape that closed an open layer goes no further: the Modal, Drawer or
 * Popover around the layer stays open.
 * @param {any} e
 */
export const handled = e => void e?.stopPropagation?.();

/**
 * An item's content in one row from its start, inside an Action (menu
 * items, combobox options and fields start what they hold): a DOM
 * button is no flex container and centers its text, so the row is a View
 * as wide as the Action, its text started, `gap` apart.
 * @param {{ gap?: any, children?: any }} props
 */
export function ActionRow(props) {
  return <View style={() => ({ direction: 'row', align: 'center', justify: 'start', textAlign: 'start', gap: read(props.gap) ?? 0, grow: 1, shrink: 1, minWidth: 0 })}>{props.children}</View>;
}
