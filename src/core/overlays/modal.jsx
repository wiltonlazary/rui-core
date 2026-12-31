// Modal, Drawer and Dialog: content in the portal layer over a backdrop,
// closed by the backdrop, Escape or the close button, with focus moved into
// them and kept there (the primitives' `trap`), given back where it was on
// close, and a motion on the Clock. Modal and Drawer are built from their
// compound parts (Modal.Frame, Backdrop, Content, Header, Title, Close,
// Body), which compose one by hand too; Modal.Stack (modal-stack.jsx)
// layers several. Placed against the viewport, they stand clear of the
// room notices take at its edges (notice-room.js).

import { View, Label, Action, Show, Portal, read, $active, $context, $lookup, $owner, $cleanup, $watch, $untrack, $focus, $signal, $read, $write, $batch, $after } from 'ren-core';
import { Clock } from '../../theme/motion.js';
import { styled } from '../../theme/style.js';
import { $ui } from '../../theme/theme.jsx';
import { pageColors, radiusOf, shadowOf, spacing, colorOf } from '../../theme/resolve.js';
import { alpha } from '../../theme/colors.js';
import { LAYERS } from '../../theme/layers.js';
import { Layer, $controlled, $presence, timingOf, motionOf, moved, Close, focus, focusStill, STILL, keyOf, activeOf, partOf, dismissOf, shadeColor, shadeOpacity, handled, remote, inWorker, isUncovered } from './shared.jsx';
import { DECOR } from '../../theme/meaning.js';
import { ModalStack, StackContext, seat } from './modal-stack.jsx';
import { tables } from '../../own.js';
import { PROBES } from '../shown.js';
import { $flow, Standing } from '../flow.jsx';
import { $order } from './order.js';
import { ScrollBox } from '../misc/misc.jsx';
import { labelsIn } from '../../theme/labels.js';
import { $noticeRoom } from './notice-room.js';



/** A node's parent on every renderer: a DOM node's `parentNode`, a canvas item's `parent`. @param {any} n @returns {any} */
const up = n => n.parentNode ?? n.parent ?? null;

/** A canvas item's kinds are the primitives' first, then a text's and that of the marker a region keeps its place with (the DOM's text and comment nodes). */
const PRIMITIVES = 8; // count: the primitives' kinds, 0 to 7

/**
 * A node's children on every renderer: a DOM element's elements, a canvas
 * item's primitives. What is there only while a dialog is open (its probe,
 * its regions' markers) counts in no place.
 * @param {any} n @returns {any[]}
 */
const kids = n => {
  const out = n.children != null ? [...n.children] : [];
  if (n.children == null) for (let c = n.first ?? null; c != null; c = c.next) if (!(c.kind >= PRIMITIVES)) out.push(c);
  return out.filter(c => !PROBES.has(c));
};

/**
 * Where a node stands: each of its ancestors, nearest first, with the place
 * among its children of the one below it.
 * @param {any} node @returns {{ parent: any, index: number }[]}
 */
const placeOf = node => {
  const out = [];
  for (let n = node, p = up(node); p !== null; n = p, p = up(p)) out.push({ parent: p, index: kids(p).indexOf(n) });
  return out;
};

/** Whether a node still hangs from `top`. @param {any} node @param {any} top */
const under = (node, top) => {
  let n = node;
  for (let p = up(n); p !== null; p = up(p)) n = p;
  return n === top;
};

/** Focuses a node; whether it took the focus. @param {any} node */
const took = node => (focus(node), activeOf(node) === node);

/**
 * The focus given back to an opener gone from the page, from where it
 * stood (`placeOf`): to the node standing in its place now (the same places
 * down from its nearest ancestor still there: the opener built anew, or the
 * next row's), else to the nearest of those ancestors that takes the focus.
 * @param {{ parent: any, index: number }[]} place
 */
function refocusFrom(place) {
  if (place.length === 0) return;
  const top = place[place.length - 1].parent;
  const k = place.findIndex(p => under(p.parent, top));
  if (k < 0) return;
  let n = place[k].parent;
  for (let j = k; j >= 0 && n != null; j--) n = kids(n)[place[j].index];
  if (n != null && took(n)) return;
  for (let a = place[k].parent; a !== null; a = up(a)) if (took(a)) return;
}

/** A size: a scale step, pixels or a percent string. @param {Record<string, number>} scale @param {any} size */
const sizeOf = (scale, size) => (typeof size === 'number' ? size : typeof size === 'string' && size.endsWith('%') ? size : (scale[size ?? 'md'] ?? scale.md));

/**
 * What Modal and Drawer share: the open state (`open` with
 * `onOpenChange`, or its own from `defaultOpen`), presence (a Modal's
 * 'base' motion, a Drawer's 'calm'), closing, and focus in and out.
 * @param {Record<string, any>} props @param {'modal' | 'drawer'} kind
 */
function $dialog(props, kind) {
  const R = $active();
  const clock = /** @type {import('../../theme/motion.js').ClockValue} */ ($lookup(Clock));
  const state = $controlled(props, 'open', 'defaultOpen', false, value => props.onOpenChange?.(value));
  const isOpen = () => state.get() === true;
  const close = () => state.set(false);
  const motion = () => motionOf(read(props.motion));
  const dismiss = () => dismissOf(read(props.dismiss));
  /** The content while it is mounted (open, or on its way out), null once it has gone. @type {any} */
  let content = null;
  const presence = $presence(isOpen, () => timingOf(read(props.motion), kind === 'drawer' ? 'calm' : 'base'), {
    exited: () => {
      content = null;
      props.onExited?.();
    },
    entered: () => props.onEntered?.(),
  });
  /** @type {any} */
  let closer = null;
  /** @type {any} */
  let holder = null;
  /** Whether the dialog has nothing else to focus: then the holder is built and takes the focus. */
  const needHolder = $signal(R, false);
  const first = () => closer ?? holder;
  /** @type {(() => void) | null} */
  let cancel = null;
  /** The element focused before it opens, to give the focus back to, and where it stood. @type {any} */
  let before = null;
  /** @type {{ parent: any, index: number }[]} */
  let place = [];
  /** Notes the element focused now, in the content's document. @param {any} node */
  const note = node => {
    before = activeOf(node);
    place = before === null ? [] : placeOf(before);
  };
  /**
   * Moves focus in once the content is laid out (the next frame), noting
   * where it was: to its first focusable (ren-core's `$focus`: the close
   * button, a field), the holder last of all. Nothing scrolls to it
   * (`STILL`): the content is still on its way in, a Drawer off its edge.
   * @param {any} node the content
   */
  const enter = node => {
    content = node;
    if (read(props.trap) === false) {
      // Untrapped, the focus stays where the content puts it (a Launcher's search), but `refocus` still
      // gives it back on close: note it once the flush that shows the content attaches it, before any frame.
      $after(R, () => {
        if (isOpen()) note(node);
      });
      return;
    }
    cancel?.();
    cancel = clock.frame(() => { // timer: feature, the focus once the modal's content is laid out (a measurement's frame)
      cancel = null;
      note(node);
      // The holder of an earlier opening goes first, so the search below never lands on it (and
      // never loses the focus as it goes).
      $batch(R, () => $write(needHolder, false));
      if ($focus(node, false, STILL)) return;
      // Nothing focusable inside: build the holder (a focusable in the Tab cycle only then) and focus it.
      $batch(R, () => $write(needHolder, true));
      focusStill(first());
    });
  };
  /** Gives the focus back where it was on open (`refocus`); with that element gone, to what stands in its place. */
  const giveBack = () => {
    const to = before;
    const from = place;
    before = null;
    place = [];
    if (to === null || read(props.refocus) === false) return;
    if (from.length === 0 || under(to, from[from.length - 1].parent)) focus(to);
    else refocusFrom(from);
  };
  // Opened again on its way out, its content stays mounted (no `enter` from a new one): it moves the focus in as then.
  $watch(R, isOpen, open => (open ? content !== null && enter(content) : giveBack()));
  const owner = $owner(R);
  if (owner != null)
    $cleanup(/** @type {any} */ (owner), () => {
      cancel?.();
      // Removed while open, with the part of the page it was built in: once the flush has built what replaces that
      // part, the focus goes back as on close, unless it went somewhere meanwhile.
      if (before === null || place.length === 0) return;
      const top = place[place.length - 1].parent;
      $after(R, () => {
        const active = activeOf(top);
        if (active == null || active === active.ownerDocument?.body) giveBack();
      });
    });
  const onKey = (/** @type {any} */ e) => {
    if (keyOf(e) === 'Escape' && dismiss().escape) {
      handled(e);
      close();
    }
  };
  // A mouse's press on the backdrop closes it on pointerdown, and the focus goes back at once; the press's default
  // (a browser's mousedown, a canvas's press) would then focus what is under the pointer, the backdrop still
  // there on its way out, and drop the focus to nothing. Prevented, it leaves the focus where it went back.
  // A finger's or a pen's closes it once its tap is over, on the tap's own press (the DOM's click): closed at its
  // pointerdown, the rest of that tap would land on what the backdrop covered (a field under it, opening again);
  // a touch the browser takes for a scroll (pointercancel) closes nothing.
  // The backdrop's parts nest (the layer, the box around the content): the press that armed one bubbles through the
  // others, which leave it armed; a press that began anywhere else (in the dialog) disarms it.
  // A worker's event says neither what pointed nor its target: the content marks its own (`hears`), what else a frame
  // holds arms nothing (`onFrame`), and a main press on the backdrop closes the dialog once it is over. A panel open
  // over the dialog with no backdrop takes it first.
  /** @type {unknown} */
  let armed = null;
  /** The last event of a press in the content. @type {unknown} */
  let inside = null;
  const hear = (/** @type {any} */ e) => void (inside = e);
  const onBackdrop = {
    onPointerDown: (/** @type {any} */ e) => {
      if (e == null) return;
      if (remote(e)) {
        if (e !== armed) armed = (e.button ?? 0) !== 0 || e === inside || isUncovered(R) ? null : e;
        return;
      }
      if (e.target !== e.currentTarget || !dismiss().outside) {
        if (e.target !== armed) armed = null;
        return;
      }
      armed = null;
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        armed = e.target;
        return;
      }
      e.preventDefault?.();
      close();
    },
    onPointerCancel: () => void (armed = null),
    onPress: (/** @type {any} */ e) => {
      if (armed === null || e == null || (remote(e) ? e === inside : e.target !== e.currentTarget || e.target !== armed)) return;
      armed = null;
      if (dismiss().outside) close();
    },
  };
  return {
    isOpen,
    presence,
    close,
    onKey,
    onBackdrop,
    /** The layer around all a frame holds. */
    onFrame: {
      ...onBackdrop,
      onPointerDown: (/** @type {any} */ e) => {
        if (!remote(e)) onBackdrop.onPointerDown(e);
        else if (e !== armed) armed = null;
      },
    },
    /** What the content hears in a worker, to mark it. */
    hears: inWorker() ? { onPointerDown: hear, onPress: hear } : null,
    /** Tab stays inside while it traps the focus. */
    trap: () => read(props.trap) !== false,
    motion,
    enter,
    /** @param {any} n */
    closer: n => (closer = n),
    /** @param {any} n */
    holder: n => (holder = n),
    needHolder: () => /** @type {boolean} */ ($read(needHolder)),
    first,
  };
}

/**
 * @typedef {object} DialogValue what the compound parts of a Modal or Drawer share
 * @property {ReturnType<typeof $dialog>} d
 * @property {Record<string, any>} props the root's props (with the stack's say)
 * @property {'modal' | 'drawer'} kind
 * @property {any} named the Modal.Title's text, for the focus holder's name
 * @property {boolean} header a Header was built (the Body then starts under it)
 * @property {ReturnType<typeof $flow>} flow the way rows run where it is opened, which its layer takes
 */

/** The Modal or Drawer a part belongs to. */
const DialogContext = $context(/** @type {DialogValue | null} */ (null));

/** The part's dialog. @returns {DialogValue} */
function $part() {
  const c = /** @type {DialogValue | null} */ ($lookup(DialogContext));
  if (c === null) throw new Error('RUI: Modal and Drawer parts go inside a Modal.Frame or Drawer.Frame');
  return c;
}

/**
 * A Modal's (or Drawer's) frame for its compound parts
 * (Modal.Frame): the state, closing and focus of Modal's props (`open`,
 * `defaultOpen`, `onOpenChange`, `trap`, `refocus`, `dismiss`, `motion`,
 * `portal`, `layer`, and the look: `size`, `at`, `full`, `radius`,
 * `shadow`, `padding`, `offset`; a Drawer's `at` and `offset`), holding
 * `Modal.Backdrop` and `Modal.Content` with `Modal.Header`
 * (`Modal.Title`, `Modal.Close`) and `Modal.Body`. The layer takes Escape
 * and a press outside the content.
 * @param {Record<string, any>} props
 */
export function ModalFrame(props) {
  return Frame(props, 'modal');
}

/** A Drawer's frame for its compound parts (Drawer.Frame): ModalFrame's, the content sliding from its edge. @param {Record<string, any>} props */
export function DrawerFrame(props) {
  return Frame(props, 'drawer');
}

/** @param {Record<string, any>} given @param {'modal' | 'drawer'} kind */
function Frame(given, kind) {
  const stack = /** @type {import('./modal-stack.jsx').Stacking | null} */ ($lookup(StackContext));
  const id = given.stack;
  const member = stack === null || id == null ? null : seat(stack, id, given);
  const props = member?.props ?? given;
  const d = $dialog(props, kind);
  const order = $order({ kind: 'sheet', isOpen: d.isOpen, mounted: d.presence.mounted, layer: () => read(props.layer), floor: () => LAYERS.sheet + (member?.depth() ?? 0) });
  member?.join(d.isOpen, order.raise);
  /** @type {DialogValue} */
  const ctx = { d, props, kind, named: undefined, header: false, flow: $flow() };
  return (
    <DialogContext value={ctx}>
      <Standing flow={ctx.flow} when={d.presence.mounted} portal={props.portal}>
        <Layer built={order.built} layer={order.z} dir={ctx.flow.dir} portal={props.portal} onKey={d.onKey} {...d.onFrame}>
          {given.children}
        </Layer>
      </Standing>
    </DialogContext>
  );
}

/**
 * The backdrop (Modal.Backdrop): the frame's `backdrop` options or its
 * own `color` (night.9) at `opacity` (the theme's `opacity.disabled`; `opacity.muted` in the dark scheme),
 * fading with the content; a press on it closes (`dismiss.outside`).
 * @param {Record<string, any>} props
 */
export function ModalBackdrop(props) {
  const { d, props: root } = $part();
  const style = styled(props, (theme, scheme) => {
    const o = partOf(read(root.backdrop));
    const color = colorOf(theme, scheme, read(props.color) ?? o?.color ?? shadeColor(theme));
    const opacity = read(props.opacity) ?? o?.opacity ?? shadeOpacity(theme, scheme);
    return { position: 'absolute', inset: 0, background: o !== null ? alpha(color, opacity * d.presence.t()) : 'transparent' };
  });
  return <View {...DECOR} style={style} {...d.onBackdrop} />;
}

/** The drawer effects by edge. */
const SLIDES = tables(/** @type {const} */ ({ left: 'slide-start', right: 'slide-end', top: 'slide-top', bottom: 'slide-bottom' }));

/** A Drawer's `at` as its edge: 'start' and 'end' ('end' for any other) are the inline ends, left and right where rows run left to right. @param {string} at @param {boolean} rtl @returns {'left' | 'right' | 'top' | 'bottom'} */
const edgeOf = (at, rtl) => (at === 'top' || at === 'bottom' ? at : (at === 'start') !== rtl ? 'left' : 'right');

/**
 * The content box (Modal.Content): placed by the frame's look (a
 * Modal's size, offset, `at` or full; a Drawer's edge, size and
 * offset), moving in by the frame's motion, holding the focus
 * (Tab stays inside while it traps it). Its own style props and `style`
 * add to its look.
 * @param {Record<string, any>} props
 */
export function ModalContent(props) {
  const ui = $ui();
  const c = $part();
  const { d, props: root } = c;
  // The focus holder, named by the title (a Modal.Title's text is known
  // once built): the dialog itself, after its parts, so a focusable of
  // theirs takes the focus first.
  const early = root.title !== undefined;
  const title = () => {
    const t = read(early ? root.title : c.named);
    return typeof t === 'string' ? t : labelsIn().dialog;
  };
  // The content means a modal `dialog`, named by its `title` (a Modal.Title
  // is known only once built: its heading names it then); the holder only
  // holds the focus.
  const dialog = { role: 'dialog', 'aria-modal': 'true', ...(early ? { 'aria-label': title } : null) };
  // Built only when the dialog has nothing else to focus (ren-core's Action cannot leave the Tab order).
  const holder = () => (
    <Show when={d.needHolder}>
      <Action
        ref={d.holder}
        role="none"
        label={title}
        style={{ position: 'absolute', width: 0, height: 0, minHeight: 0, minWidth: 0, padding: 0, border: 0, opacity: 0 }}
      />
    </Show>
  );
  // In the portal layer the content stands clear of the notices' room at the viewport's edges (notice-room.js);
  // placed in its own box (`portal` false), it is not against the viewport.
  const portaled = () => read(root.portal) !== false;
  const notices = $noticeRoom();
  const room = () => (portaled() ? { top: notices.top(), bottom: notices.bottom() } : { top: 0, bottom: 0 });
  if (c.kind === 'drawer') {
    // Until the place it is opened from has told its way (a Pending above that shows its fallback keeps that place
    // back, but not the layer), its layer's own rows do: the page's.
    const own = $flow();
    const side = () => edgeOf(read(root.at), (c.flow.dir() === undefined ? own : c.flow).rtl());
    /** The edge box: along its edge at least the layer's length (its content's where the layer has none), the gap as padding. @returns {Record<string, any>} */
    const edge = () => {
      const s = side();
      const size = sizeOf(ui.theme().sizes.modal, read(root.size) ?? ui.theme().sizes.drawer);
      const across = s === 'left' || s === 'right';
      const clear = room();
      return {
        position: 'absolute',
        // as long as the layer along its edge, less the notices' room: a body longer than that scrolls inside it (Modal.Body)
        ...(across ? { top: clear.top, bottom: clear.bottom, width: size, maxWidth: '100%' } : { left: 0, right: 0, height: size, maxHeight: '100%' }),
        [s]: s === 'top' || s === 'bottom' ? clear[s] : 0,
        padding: read(root.offset) ?? 0,
        direction: across ? 'column' : 'row',
        // Slides in from its edge: its own size off it, by a transform.
        ...moved(d.presence.t(), d.motion().effect ?? SLIDES[s]),
      };
    };
    const panel = styled(props, (theme, scheme) => {
      const page = pageColors(theme, scheme);
      return {
        grow: 1,
        background: page.raised,
        color: page.text,
        radius: (read(root.offset) ?? 0) > 0 ? radiusOf(theme, read(root.radius)) : 0,
        shadow: shadowOf(theme, read(root.shadow) ?? 'xl'),
        direction: 'column',
        overflow: 'hidden',
      };
    });
    return (
      <>
        {own.probe()}
        <View style={edge} {...d.onBackdrop}>
          <View ref={d.enter} trap={d.trap} {...dialog} {...d.hears} style={panel}>
            {props.children}
            {holder()}
          </View>
        </View>
      </>
    );
  }
  const full = () => read(root.full) === true;
  /** @returns {Record<string, any>} */
  const inner = () => {
    const centered = read(root.at) === 'center';
    // `offset`: one gap for both, or `{ x, y }`: `sizes.box.modalTop` from the top, md from the sides.
    const offset = read(root.offset);
    const apart = offset != null && typeof offset === 'object';
    const y = (apart ? offset.y : offset) ?? ui.theme().sizes.box.modalTop;
    const x = (apart ? offset.x : offset) ?? ui.theme().spacing.md;
    // In the portal, at least the layer's height, the gaps as padding (from the sides below it too): the box keeps its
    // content's height where that is more than the layer's (the viewport), and the layer's scroller scrolls it, as a
    // page would. Inline (`portal` false) it is placed in the box it is in, as high as its content, the box's to scroll.
    if (!portaled()) {
      return full()
        ? { position: 'absolute', top: 0, left: 0, right: 0, minHeight: '100%', direction: 'column' }
        : { position: 'absolute', top: centered ? 0 : y, left: x, right: x, minHeight: centered ? '100%' : 0, direction: 'column', align: 'center', justify: centered ? 'center' : 'start' };
    }
    return full()
      ? { minHeight: '100%', direction: 'column' }
      : { minHeight: '100%', padding: [centered ? x : y, x, x, x], direction: 'column', align: 'center', justify: centered ? 'center' : 'start' };
  };
  // The layer's scroller: the layer's whole box (its child filling it, not a region's fixed height) less the notices'
  // room, a content taller than it (a long form on a phone) scrolling in it; no room kept for bars, so the content
  // keeps the layer's width.
  const scroller = () => {
    const clear = room();
    return { grow: 1, shrink: 1, minHeight: 0, self: 'stretch', margin: [clear.top, 0, clear.bottom, 0] };
  };
  const content = styled(props, (theme, scheme) => {
    const page = pageColors(theme, scheme);
    const f = full();
    return {
      width: f ? '100%' : sizeOf(theme.sizes.modal, read(root.size)),
      maxWidth: '100%',
      ...(f ? { height: '100%' } : null),
      // never shorter than its content: the box around grows, and the layer's scroller scrolls it
      shrink: 0,
      background: page.raised,
      color: page.text,
      radius: f ? 0 : radiusOf(theme, read(root.radius)),
      shadow: shadowOf(theme, read(root.shadow) ?? 'lg'),
      direction: 'column',
      overflow: 'hidden',
      ...moved(d.presence.t(), d.motion().effect ?? 'grow'),
    };
  });
  const placed = (
    <View style={inner} {...d.onBackdrop}>
      <View ref={d.enter} trap={d.trap} {...dialog} {...d.hears} style={content}>
        {props.children}
        {holder()}
      </View>
    </View>
  );
  if (!portaled()) return placed;
  // What lies next to the bottom room stays in view: as that room grows the content scrolls up as much (as far as it
  // goes), and back down as it shrinks, so a bottom action seen above a notice's place stays seen above the notice.
  const R = $active();
  /** @type {any} */
  let scroll = null;
  let below = $untrack(R, () => room().bottom);
  $watch(R, () => room().bottom, px => {
    const by = px - below;
    below = px;
    if (scroll !== null && by !== 0) scroll.scrollTop += by;
  });
  return (
    <ScrollBox ref={(/** @type {any} */ n) => (scroll = n)} bars={false} style={scroller}>
      {placed}
    </ScrollBox>
  );
}

/**
 * The header row (Modal.Header): its children (a Modal.Title
 * and a Modal.Close) apart in one row, the frame's padding around,
 * at least 56 high (`sizes.control.lg` and `spacing.sm`: a large control
 * with room, as Shell's header).
 * @param {Record<string, any>} props
 */
export function ModalHeader(props) {
  const c = $part();
  c.header = true;
  const style = styled(props, theme => ({ direction: 'row', align: 'center', justify: 'between', gap: theme.spacing.md, padding: spacing(theme, read(c.props.padding), 'lg'), minHeight: theme.sizes.control.lg + theme.spacing.sm }));
  return <View style={style}>{props.children}</View>;
}

/**
 * The title (Modal.Title): large and bold, filling the header's
 * row beside the close button and wrapping within it, a `heading`
 * (level 2); its text also names the content.
 * @param {Record<string, any>} props
 */
export function ModalTitle(props) {
  const c = $part();
  c.named = props.children;
  const style = styled(props, theme => ({ fontSize: theme.fontSizes.lg, fontWeight: theme.headings.weight, lineHeight: theme.lineHeights.xs, grow: 1, minWidth: 0, wrap: true }));
  return typeof props.children === 'string' || typeof props.children === 'function' || typeof props.children === 'number' ? (
    <Label role="heading" aria-level={2} text={props.children} style={style} />
  ) : (
    <View role="heading" aria-level={2} style={style}>
      {props.children}
    </View>
  );
}

/**
 * The close button (Modal.Close): closes the frame (or calls
 * `onPress`), and takes the focus as it opens; `size` ('md'), `label`
 * ('Close').
 * @param {Record<string, any>} props
 */
export function ModalClose(props) {
  const { d } = $part();
  return <Close ref={d.closer} size={props.size ?? 'md'} label={props.label} onPress={props.onPress ?? d.close} />;
}

/**
 * The content's body (Modal.Body): the frame's padding around
 * its children; under a header, spacing xs above them (the header's own
 * padding already sets it off).
 * @param {Record<string, any>} props
 */
export function ModalBody(props) {
  const c = $part();
  const style = styled(props, theme => {
    const p = spacing(theme, read(c.props.padding), 'lg');
    return { padding: [c.header ? theme.spacing.xs : p, p, p, p], direction: 'column' };
  });
  if (c.kind !== 'drawer') return <View style={style}>{props.children}</View>;
  // A drawer's body fills the panel under its header and scrolls what is longer (a modal's scrolls with its layer).
  return (
    <ScrollBox bars={{ thin: true }} style={{ grow: 1, height: 0, minHeight: 0 }}>
      <View style={style}>{props.children}</View>
    </ScrollBox>
  );
}

/**
 * The parts Modal and Drawer build from their props: the backdrop, the
 * content with its header (the title and the close button) and its body.
 * @param {Record<string, any>} props
 */
function Composed(props) {
  const root = $part().props;
  const closable = () => partOf(read(props.closable));
  return (
    <>
      <Show when={() => partOf(read(root.backdrop)) !== null}>
        <ModalBackdrop />
      </Show>
      <ModalContent>
        <Show when={() => props.title !== undefined || closable() !== null}>
          <ModalHeader>
            {typeof props.title === 'string' || typeof props.title === 'function' ? <ModalTitle>{props.title}</ModalTitle> : <View style={{ grow: 1 }}>{props.title}</View>}
            {() => {
              const c = closable();
              if (c === null) return null;
              return c.node !== undefined ? c.node : <ModalClose size={c.size ?? 'md'} label={c.label} />;
            }}
          </ModalHeader>
        </Show>
        <ModalBody>{props.children}</ModalBody>
      </ModalContent>
    </>
  );
}

/**
 * A modal dialog: `open` with `onOpenChange(open)` (or `defaultOpen`),
 * `title`, `closable` (true; `{ size, label }`, or a node of your own),
 * `at` ('top'; 'center' centers it in the layer), `size` (xs to xl, the theme's
 * `sizes.modal`: 560 at md; px or '100%'), `full`, `padding` ('lg'), `radius`, `shadow`
 * ('lg'), `backdrop` (true; `{ color, opacity }`: night.9 at the theme's
 * `opacity.disabled`, `opacity.muted` in the dark scheme), `dismiss` (`{ escape, outside }`, both true; false
 * for neither), `trap` (true: focus moves into it and Tab stays in it),
 * `refocus` (true: on close the focus goes back to the element that had
 * it on open, trapped or not; that one gone from the page, to the one
 * standing in its place, else to the nearest element around where it was
 * that takes the focus), `motion` ('base', a grow; a preset's name or `{ effect, duration,
 * exit, easing }`), `portal` (true), `layer` (`LAYERS.sheet`), `offset`
 * (`sizes.box.modalTop` from the top, md from the sides; or `{ x, y }`), `onEntered`,
 * `onExited`, `stack` (an id
 * in a `Modal.Stack`). In the portal layer its scroller ends at the
 * notices' room (notice-room.js: on a narrow viewport, where notices
 * stand at its top or bottom edge), its content scrolling up as the room
 * below grows, so what stood above the notices stays in view; its backdrop
 * still covers the whole layer. Its parts, for composing one: `Modal.Frame`,
 * `Modal.Backdrop`, `Modal.Content`, `Modal.Header`, `Modal.Title`,
 * `Modal.Close`, `Modal.Body`.
 * @param {Record<string, any>} props
 */
export function Modal(props) {
  return (
    <ModalFrame {...props}>
      <Composed {...props} />
    </ModalFrame>
  );
}

/**
 * A panel sliding from an edge: `at` ('end': the inline end, the right in
 * left-to-right text; 'start', 'top', 'bottom'), `size` (360; xs to xl, the
 * theme's `sizes.modal`; px or '100%'), `offset` (0: a gap from the edges), `radius`, and
 * Modal's `open`, `defaultOpen`, `onOpenChange`, `title`, `closable`,
 * `backdrop`, `dismiss`, `trap`, `refocus`, `padding`, `shadow`,
 * `motion` ('calm': a slide from its edge), `portal`, `layer`, `stack`
 * (in a `Drawer.Stack`). In the portal layer its edge box stands clear of
 * the notices' room at the viewport's top and bottom. Its parts: `Drawer.Frame` and
 * Modal's others (`Drawer.Backdrop`, `Drawer.Content`, …).
 * @param {Record<string, any>} props
 */
export function Drawer(props) {
  return (
    <DrawerFrame {...props}>
      <Composed {...props} />
    </DrawerFrame>
  );
}

Modal.Frame = ModalFrame;
Modal.Backdrop = ModalBackdrop;
Modal.Content = ModalContent;
Modal.Header = ModalHeader;
Modal.Title = ModalTitle;
Modal.Close = ModalClose;
Modal.Body = ModalBody;
Modal.Stack = ModalStack;
Drawer.Frame = DrawerFrame;
Drawer.Backdrop = ModalBackdrop;
Drawer.Content = ModalContent;
Drawer.Header = ModalHeader;
Drawer.Title = ModalTitle;
Drawer.Close = ModalClose;
Drawer.Body = ModalBody;
Drawer.Stack = ModalStack;

/**
 * A small window fixed in a corner of the viewport
 * (`position: fixed`), not modal: `open` with `onOpenChange(open)` (or
 * `defaultOpen`), `dismiss` (`{ escape, outside }`: Escape inside it
 * closes it and a press outside does not, as the page stays in use;
 * `outside: true` lays a transparent layer under it that takes such a
 * press and closes it (with `portal` false there is none); `true` for
 * both, false for neither), `closable` (false; true, `{ size,
 * label }` or a node), `at` ({ bottom: 'lg', right: 'lg' } by default;
 * any of top, right, bottom, left, in px or spacing steps), `size` (xs
 * to xl, the theme's `sizes.dialog`, or px; a top or bottom inset counts
 * from the notices' room there, notice-room.js), `bordered`, `shadow` ('lg'), `radius`, `p` ('lg'),
 * `motion` ('base', a rise; or `{ effect, duration, exit, easing }`),
 * `portal`, `layer` (`LAYERS.sheet`). Its children stand in a column;
 * the close is no corner overlay but a part of the first row: at the
 * row's end, level with the content's top, `theme.control.iconGap` from
 * it, inside the dialog's padding. It means a `dialog`.
 * @param {Record<string, any>} props
 */
export function Dialog(props) {
  const R = $active();
  const state = $controlled(props, 'open', 'defaultOpen', false, value => props.onOpenChange?.(value));
  const isOpen = () => state.get() === true;
  const close = () => state.set(false);
  const motion = () => motionOf(read(props.motion));
  const presence = $presence(isOpen, () => timingOf(read(props.motion), 'base'));
  /** Not modal: a press outside closes it only when asked. @returns {{ escape: boolean, outside: boolean }} */
  const dismiss = () => {
    const d = read(props.dismiss);
    if (d == null) return { escape: true, outside: false };
    return typeof d === 'object' ? { escape: d.escape !== false, outside: d.outside === true } : dismissOf(d);
  };
  const portal = () => read(props.portal) !== false;
  const order = $order({ kind: 'sheet', isOpen, mounted: presence.mounted, layer: () => read(props.layer) });
  const flow = $flow();
  const notices = $noticeRoom();
  const style = styled(props, (theme, scheme) => {
    const page = pageColors(theme, scheme);
    const at = read(props.at) ?? { bottom: 'lg', right: 'lg' };
    /** An inset: px, or a spacing step. @param {any} v */
    const inset = v => (v == null ? undefined : spacing(theme, v));
    const pad = props.p === undefined ? { padding: theme.spacing.lg } : null;
    return {
      position: 'fixed',
      // Fixed against the viewport: a top or bottom inset counts from the notices' room there (notice-room.js).
      top: at.top == null ? undefined : spacing(theme, at.top) + notices.top(),
      right: inset(at.right),
      bottom: at.bottom == null ? undefined : spacing(theme, at.bottom) + notices.bottom(),
      left: inset(at.left),
      zIndex: order.z(),
      width: sizeOf(theme.sizes.dialog, read(props.size)),
      maxWidth: '100%',
      background: page.raised,
      color: page.text,
      radius: radiusOf(theme, read(props.radius)),
      shadow: shadowOf(theme, read(props.shadow) ?? 'lg'),
      ...(read(props.bordered) ? { border: 1, borderColor: page.rule } : null),
      ...pad,
      // The content's column, then the close in the first row at its end.
      direction: 'row',
      align: 'start',
      gap: theme.control.iconGap,
      ...moved(presence.t(), motion().effect ?? 'rise'),
    };
  });
  const body = styled({}, () => ({ direction: 'column', align: 'stretch', grow: 1, shrink: 1, minWidth: 0 }));
  const closable = () => partOf(read(props.closable), false);
  const content = (
    <View ref={props.ref} role="dialog" aria-label={props['aria-label']} dir={/** @type {any} */ (() => (portal() ? flow.dir() : undefined))} style={style} onKey={(/** @type {any} */ e) => keyOf(e) === 'Escape' && dismiss().escape && (handled(e), close())}>
      <View style={body}>{props.children}</View>
      {() => {
        const c = closable();
        if (c === null) return null;
        return <View style={{ shrink: 0 }}>{c.node !== undefined ? c.node : <Close size={c.size ?? 'sm'} label={c.label} onPress={close} />}</View>;
      }}
    </View>
  );
  return (
    <Standing flow={flow} when={presence.mounted} portal={props.portal}>
      {() => {
        const over = $untrack(R, portal);
        order.built(!over);
        return over ? (
          <>
            <Layer when={() => dismiss().outside && isOpen()} layer={order.z} onPointerDown={() => void (isUncovered(R) || close())} />
            <Portal>{content}</Portal>
          </>
        ) : (
          content
        );
      }}
    </Standing>
  );
}
