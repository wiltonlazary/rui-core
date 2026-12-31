// The way a row runs. `dir` (ren-core's) is inherited from anywhere above a
// component, and the rows under it mirror by themselves; what a component
// works out in px or by an arrow key (a drag, a strip's inset, the neighbor
// asked for) mirrors with them. The way is read from the layout, the same on
// every renderer: the items of a row, in their order, lie to the left or to
// the right of each other. Prefer a row that mirrors by itself where one can
// say it: a Lead before a part (not a padding on one side), an Edge (not a
// `left` or a side's border), an Onward glyph (not a turned one). Internal,
// not an entry.

import { View, Shape, Portal, Show, read, $active, $surface, $lookup, $owner, $scope, $stop, $commit, $signal, $read, $write, $untrack, $watch, $moves } from 'ren-core';
import { DECOR } from '../theme/meaning.js';
import { boxOf } from './misc/tween.js';
import { kidsOf, PROBES } from './shown.js';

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

/** Whether a node says itself which way it reads: a worker's Handle, as the main thread told it (its boxes come one by one, each when it is asked for). @param {any} node */
export const tells = node => node != null && 'rtl' in node;

/** Whether a row runs right to left as it is laid out now (`from`: its node, or its items' nodes in order). @param {any} from */
export const mirrored = from => {
  const node = Array.isArray(from) ? from.find(n => n != null) : from;
  return tells(node) ? node.rtl === true : wayOf(from) < 0;
};

/**
 * An arrow key along a row: 'ArrowRight' for the key that points to the
 * row's end and 'ArrowLeft' for the one to its start, so the two change
 * places right to left; any other key as it is.
 * @param {string} key @param {() => any} from the row's node, or its items' nodes in order
 */
export const alongRow = (key, from) => (key !== 'ArrowLeft' && key !== 'ArrowRight') || !mirrored(from()) ? key : key === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';

/** Room of `by()` px along a row, before a part or after it. @param {{ by: () => any }} props */
export function Lead(props) {
  return <View {...DECOR} style={() => ({ width: props.by(), shrink: 0 })} />;
}

/** Its children in a column, `by()` px in from the start of the row. @param {{ by: () => any, children?: any }} props */
export function Indent(props) {
  return (
    <View style={{ direction: 'row', align: 'stretch' }}>
      <Lead by={props.by} />
      <View style={{ direction: 'column', align: 'stretch', grow: 1, minWidth: 0 }}>{props.children}</View>
    </View>
  );
}

/**
 * A strip along the start or the end edge (`at()`) of the box it is in, over
 * its full height: `look()` gives its width and color, and `top` and
 * `bottom` where it stops short.
 * @param {{ at: () => 'start' | 'end', look: () => Record<string, any> }} props
 */
export function Edge(props) {
  const place = () => {
    const { top = 0, bottom = 0 } = props.look();
    return { position: 'absolute', top, bottom, left: 0, right: 0, direction: 'row', align: 'stretch', justify: props.at(), pointerEvents: 'none' };
  };
  const strip = () => {
    const { top: _, bottom: __, ...look } = props.look();
    return { shrink: 0, ...look };
  };
  return (
    <View {...DECOR} style={/** @type {any} */ (place)}>
      <View style={strip} />
    </View>
  );
}

/**
 * Points (x, y pairs, 0 to 1 of the box) turned `degrees` clockwise about
 * the center and scaled to `size`.
 * @param {readonly number[]} unit @param {number} size @param {number} degrees
 */
export function turned(unit, size, degrees) {
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const out = new Array(unit.length);
  for (let i = 0; i < unit.length; i += 2) {
    const x = unit[i] - 0.5;
    const y = unit[i + 1] - 0.5;
    out[i] = (x * cos - y * sin + 0.5) * size;
    out[i + 1] = (x * sin + y * cos + 0.5) * size;
  }
  return out;
}

/** A figure drawn as seen in a mirror standing at `x`. @param {Record<string, any>} f @param {number} x */
const reflected = (f, x) =>
  f.points !== undefined
    ? { ...f, points: f.points.map((/** @type {number} */ v, /** @type {number} */ i) => (i % 2 === 0 ? 2 * x - v : v)) }
    : f.kind === 'line'
      ? { ...f, x: 2 * x - f.x, right: 2 * x - f.right }
      : { ...f, x: 2 * x - f.right, right: 2 * x - f.x };

/**
 * A glyph that points along its row, in a `size()` square: `shapes()` draws
 * it for a row that runs left to right. The drawing is twice as wide as the
 * square that shows it, its mirror image in the second half, and lies in it
 * as a row's part does: from the left it shows the first half, from the
 * right the second.
 * @param {{ size: () => number, shapes: () => Record<string, any>[], style?: () => Record<string, any> }} props
 */
export function Onward(props) {
  const shapes = () => {
    const own = props.shapes();
    const s = props.size();
    return [...own, ...own.map(f => reflected(f, s))];
  };
  return (
    <View {...DECOR} style={() => ({ width: props.size(), height: props.size(), shrink: 0, ...props.style?.(), direction: 'row', align: 'start', justify: 'start', overflow: 'hidden' })}>
      <Shape shapes={/** @type {any} */ (shapes)} style={() => ({ width: 2 * props.size(), height: props.size(), shrink: 0 })} />
    </View>
  );
}

/** A probe's point, px: a box a host can watch move (one of no size it cannot). */
const POINT = 2; // count: whole pixels, so the move shows at any device scale

/** Where the probe of a box's own rows stands: in that box, at its top. @type {Record<string, any>} */
const HERE = { position: 'absolute', top: 0 };

/**
 * Where the probe of what opens over the page stands: at the viewport's
 * corner, out of the regions around it, so none hides it from a host that
 * watches it move and none scrolls further for it.
 * @type {Record<string, any>}
 */
export const AWAY = { position: 'fixed', top: POINT, left: 2 * POINT, margin: [-POINT, 0, 0, -2 * POINT] };

/**
 * Two unseen points in a row of their own, the first at the row's start and
 * the second at its left: on one spot left to right, apart right to left,
 * however the page turns or scales them. `at` is given the row, and
 * `measure` called when it is laid out and when the first point moves.
 * @param {{ at: (node: any) => void, measure: () => void, place: Record<string, any> }} props
 */
function Probe(props) {
  const row = (/** @type {any} */ n) => {
    PROBES.add(n);
    props.at(n);
  };
  // Heard from the ref: it runs as the probe is built, where a listener has its root and its owner (an effect
  // run by a write from outside the view, a timer's or a store's, has no view being built). Not where it cannot be
  // measured (a view rendered once, to HTML).
  const first = (/** @type {any} */ n) => {
    if (typeof n.getBoundingClientRect === 'function') $moves(n, props.measure);
  };
  return (
    <View {...DECOR} ref={row} onResize={props.measure} style={{ ...props.place, width: 2 * POINT, height: POINT, direction: 'row', pointerEvents: 'none' }}>
      <View ref={first} style={{ width: POINT, height: POINT, shrink: 0 }} />
      <View style={{ position: 'absolute', left: 0, top: 0, width: POINT, height: POINT }} />
    </View>
  );
}

/**
 * The way of a component's rows as a signal, for what its style needs:
 * `rtl()` (tracked), read from two unseen points in a row of their own,
 * the `probe` (one at a time, in a box whose rows run that way; `AWAY` for
 * what opens over the page), when it is laid out, at each `measure()`, and
 * when the first point moves: a `dir` changed above it takes that point to
 * the row's other end. `dir()` (tracked) is that way for a box laid out
 * elsewhere (`Over`): undefined until it was read.
 */
export function $flow() {
  const R = $active();
  const on = $signal(R, false);
  const told = $signal(R, false);
  /** @type {any} */
  let node = null;
  const rtl = () => /** @type {boolean} */ ($read(on));
  // Unset, a box inherits the layer's way.
  const dir = () => /** @type {'ltr' | 'rtl'} */ ($read(told) ? (rtl() ? 'rtl' : 'ltr') : undefined);
  const measure = () => {
    if (node === null) return;
    let apart;
    if (tells(node)) {
      if (node.rtl === undefined) return;
      apart = node.rtl;
    } else {
      const [start, left] = kidsOf(node).map(boxOf);
      // Gone, not laid out, or scaled to nothing on an axis, they do not say.
      if (!(start?.width > 0 && start.height > 0)) return;
      apart = start.x !== left.x || start.y !== left.y;
    }
    if (apart !== $untrack(R, rtl)) $write(on, apart);
    if (!$untrack(R, () => $read(told))) $write(told, true);
  };
  const probe = (place = HERE) => <Probe at={(/** @type {any} */ n) => (node = n)} measure={measure} place={place} />;
  return { rtl, dir, measure, probe };
}

/**
 * A place in the view with no box in it: a `mark` to put there, the host's
 * own (as it bounds a region with), which leaves the text on both sides of it
 * on one line and is no part among children laid out one by one; `node()`
 * (tracked) is the element it is in, null until it is in one (under a Pending
 * that waits).
 * @returns {{ mark: any, node: () => any }}
 */
export function $place() {
  const R = $active();
  const H = $surface();
  const mark = H.marker();
  PROBES.add(mark);
  const placed = $signal(R, false);
  // Looked for after each round of updates until it is there.
  const looking = $scope(R, $owner(R));
  $commit(R, looking, () => {
    if (H.parent(mark) === null) return;
    $stop(looking);
    $write(placed, true);
  });
  return { mark, node: () => ($read(placed) ? H.parent(mark) : null) };
}

/**
 * The probe of what opens over the page from a place (`$place`), at the end
 * of the element the place is in: between two texts it would part them.
 * @param {{ flow: ReturnType<typeof $flow>, place: ReturnType<typeof $place> }} props
 */
function Away(props) {
  const R = $active();
  return <Show when={() => props.place.node() !== null}>{() => <Portal into={$untrack(R, props.place.node)}>{props.flow.probe(AWAY)}</Portal>}</Show>;
}

/** `flow` read where this stands, for what opens over the page: a mark, no box (`$place`). @param {{ flow: ReturnType<typeof $flow> }} props */
export function Here(props) {
  const place = $place();
  return [
    place.mark,
    <Portal>
      <Away flow={props.flow} place={place} />
    </Portal>,
  ];
}

/**
 * What opens over the page from where it stands, while `when()`: its
 * children put themselves in the portal layer (a Portal, a Layer), later
 * than what is open there. The layer is outside any `dir` above this place,
 * so `flow` reads the way here, and the outermost boxes among the children
 * take `flow.dir`. Here it leaves a mark alone, open or closed
 * (`$place`). Where `portal` is false as it opens, the children stand in
 * place. `at` is given the element this is in.
 * @param {{ flow: ReturnType<typeof $flow>, when?: () => boolean, portal?: any, at?: (node: any) => void, children?: any }} props
 */
export function Standing(props) {
  const R = $active();
  const place = $place();
  const when = props.when ?? (() => true);
  const over = () => $untrack(R, () => read(props.portal) !== false);
  if (props.at !== undefined) $watch(R, place.node, node => node !== null && props.at?.(node));
  const body = () => (
    <>
      {/* Before the children: heard first, so what opens inside with them (a Popover) reads its way at once. */}
      <Away flow={props.flow} place={place} />
      {props.children}
    </>
  );
  const portal = props.portal;
  return [
    place.mark,
    <Portal>
      <Show when={() => when() && over()}>{body}</Show>
    </Portal>,
    portal === undefined || portal === true ? null : (
      <Show when={() => when() && !over()}>
        {() => (
          <>
            {props.flow.probe(AWAY)}
            {props.children}
          </>
        )}
      </Show>
    ),
  ];
}

/**
 * Its children over the page (a Portal) from where it stands, while `when()`
 * (`Standing`).
 * @param {{ flow: ReturnType<typeof $flow>, when?: () => boolean, at?: (node: any) => void, children?: any }} props
 */
export function Over(props) {
  return (
    <Standing flow={props.flow} when={props.when} at={props.at}>
      <Portal>{props.children}</Portal>
    </Standing>
  );
}
