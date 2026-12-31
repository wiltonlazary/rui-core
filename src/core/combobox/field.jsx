// The field box the combobox inputs draw (the Input look: a bordered box
// at the input heights, the start and end slots at its sides) and Outer,
// the inputs' Field (label, description, field and error), on the one
// Field and prop split of inputs/field.jsx.

import { View, Shape, Action, read, $active, $signal, $read, $write } from 'ren-core';
import { styled, pressLook } from '../../theme/style.js';
import { $ui } from '../../theme/theme.jsx';
import { pageColors, radiusOf, sized, colorOf } from '../../theme/resolve.js';
import { chevronFigures, crossFigures, keep, takes } from '../overlays/shared.jsx';
import { flag, named, state } from '../../theme/meaning.js';
import { Lead } from '../flow.jsx';
import { insetOf, disabledLook, sizeOf } from '../inputs/shared.js';
import { Field, outerOf, invalidOf, $nameOf } from '../inputs/field.jsx';
import { labelsIn } from '../../theme/labels.js';
import { parentOf } from '../shown.js';

export { sizeOf };

/** The border color of a field: the error's red, the focus's accent, else the page's. @param {any} theme @param {'light' | 'dark'} scheme @param {{ error: boolean, focused: boolean }} state */
function borderOf(theme, scheme, state) {
  if (state.error) return colorOf(theme, scheme, 'red');
  if (state.focused) return colorOf(theme, scheme, theme.accent);
  return pageColors(theme, scheme).border;
}

/**
 * The field box: `size`, `radius`, `error` and `invalid` (the invalid
 * look, as `invalidOf`), `disabled`, `variant`
 * ('outline', 'soft', 'bare'), `start`, `end`, `focused` (an accessor),
 * `onPointerDown`, `onPointerCancel`, `onPress` (`boxPress`'s), `onKey`; children in between. `multiline` lets it grow
 * (tags). `pressed`: it is pressed, not typed in, so all of it shows the
 * theme's hand; opening on a press (`onPointerDown`), its end (the
 * chevron) shows it always.
 * @param {Record<string, any>} props
 */
export function FieldBox(props) {
  const ui = $ui();
  const size = () => sizeOf(read(props.size));
  const style = styled(props, (theme, scheme) => {
    const page = pageColors(theme, scheme);
    const h = theme.sizes.control[size()];
    const variant = read(props.variant) ?? 'outline';
    const error = invalidOf(read(props.error), read(props.invalid));
    return {
      direction: 'row',
      align: 'center',
      ...(read(props.multiline) ? { minHeight: h, wrap: true } : { height: h, minHeight: h }),
      radius: radiusOf(theme, read(props.radius)),
      // The field draws the focus ring of the Edit or the press target inside it, along its corners.
      ring: 'inner',
      border: variant === 'bare' ? 0 : 1,
      borderColor: variant === 'soft' && !error ? 'transparent' : borderOf(theme, scheme, { error, focused: props.focused?.() === true }),
      background: variant === 'soft' ? page.sunken : variant === 'bare' ? 'transparent' : page.field,
      color: error ? colorOf(theme, scheme, 'red') : page.text,
      fontSize: sized(theme.fontSizes, size()),
      // Typed in, it keeps the platform's cursors (its Edit's text one): its `onPress` (a finger's tap opening it) shows no hand.
      ...(read(props.disabled) ? { ...disabledLook(theme), background: page.disabled } : read(props.pressed) ? pressLook(theme) : { cursor: null }),
    };
  });
  const section = (/** @type {any} */ content, /** @type {boolean} */ opens) => {
    const s = styled({}, (theme, scheme) => ({
      ...(opens ? pressLook(theme, read(props.disabled) === true) : null),
      width: theme.sizes.control[size()],
      height: '100%',
      shrink: 0,
      align: 'center',
      justify: 'center',
      color: pageColors(theme, scheme).quiet,
    }));
    return <View style={s}>{content}</View>;
  };
  /** The text's inset from an edge with no section at it. */
  const inset = () => insetOf(ui.theme(), ui.theme().sizes.control[size()]);
  const inner = styled({}, theme => {
    const h = theme.sizes.control[size()];
    // Tags wrap `control.labelGap / 2` apart, the same inside the field's edge.
    const gap = read(props.multiline) ? theme.control.labelGap / 2 : 0;
    return {
      grow: 1,
      shrink: 1,
      width: 0,
      minWidth: 0,
      direction: 'row',
      align: 'center',
      wrap: read(props.multiline) === true,
      gap,
      padding: [gap, 0],
      ...(read(props.multiline) ? { minHeight: h - 2 } : { height: '100%' }),
    };
  });
  return (
    <View ref={props.ref} style={style} prevent={props.prevent} onPointerDown={props.onPointerDown} onPointerUp={props.onPointerUp} onPointerCancel={props.onPointerCancel} onPress={props.onPress} onKey={props.onKey}>
      {props.start === undefined ? <Lead by={inset} /> : section(props.start, false)}
      <View style={inner}>{props.children}</View>
      {props.end === undefined ? <Lead by={inset} /> : section(props.end, props.onPointerDown !== undefined)}
    </View>
  );
}

/** A FieldBox's row, from the field in it (its Edit or its Action). @param {any} node */
export const boxOfField = node => parentOf(parentOf(node));

/** A press of a finger or a pen, as the pointer's `pointerType` says (a mouse's, or one that says nothing, is not). @param {any} e */
const touched = e => e?.pointerType === 'touch' || e?.pointerType === 'pen';

/**
 * A field box's press: it opens the panel from all of the box, its padding
 * and chevron too, the focus on the field so its keys work. A mouse opens
 * it on pointerdown (the press prevented, as a DOM mousedown: no focus
 * moves away). A finger or a pen opens it only once its tap is over, on the
 * tap's own press (`onPress`, the DOM's click): opened at its pointerdown,
 * the rest of that tap (its pointerup, its click) would land on the panel
 * or the lightbox that just showed under it, picking an option there or
 * pressing its backdrop; and a touch the browser takes for a scroll
 * (`pointercancel`) opens nothing. A press that started in a part keeping
 * its pointerdown (`keep`: a clear button, a tag's remove, the trigger) arms
 * nothing, so its press, bubbling here, opens nothing either. Nothing while
 * `locked`, nor for another button than the main one (a right press is a
 * menu's). The box's `onPointerDown`, `onPointerCancel` and `onPress`, and
 * the press it prevents, named for a worker (the Edit in it keeps its own).
 * @param {{ open: () => void, focus: () => void }} store @param {() => boolean} locked
 */
export function boxPress(store, locked) {
  let armed = false;
  return {
    ...takes(() => !locked() && 'pointerdown'),
    onPointerDown: (/** @type {any} */ e) => {
      armed = false;
      if (locked() || (e?.button ?? 0) !== 0) return;
      if (touched(e)) {
        armed = true;
        return;
      }
      e?.preventDefault?.();
      store.focus();
      store.open();
    },
    onPointerCancel: () => void (armed = false),
    onPress: () => {
      if (!armed) return;
      armed = false;
      if (locked()) return;
      store.focus();
      store.open();
    },
  };
}

/**
 * The press of an Edit inside a field box: its own (the caret goes where it
 * is pressed, not the box's), and it opens the panel: a mouse's at its
 * pointerdown, a finger's or a pen's once its tap is over, on its press, as
 * the box's (`boxPress`). Another button than the main one opens nothing
 * and goes on: a right press is the field's menu's (rui's, the platform's
 * or a ContextMenu's around). The Edit's `onPointerDown`, `onPointerCancel`
 * and `onPress`.
 * @param {{ open: () => void }} store @param {() => boolean} locked
 */
export function editPress(store, locked) {
  let armed = false;
  return {
    onPointerDown: (/** @type {any} */ e) => {
      armed = false;
      if ((e?.button ?? 0) !== 0) return;
      keep(e);
      if (touched(e)) armed = true;
      else if (!locked()) store.open();
    },
    onPointerCancel: () => void (armed = false),
    onPress: () => {
      if (!armed) return;
      armed = false;
      if (!locked()) store.open();
    },
  };
}

/**
 * The style of an Edit inside a FieldBox: no box of its own, the field's
 * text; the field draws its focus ring. Among tags (`multiline`) it fills the wrapped row's room (the
 * control's height less its border and the row's `control.labelGap`
 * padding) and keeps at least two control heights to type in.
 * @param {Record<string, any>} props
 */
export function editStyle(props) {
  return styled({}, (theme, scheme) => {
    const s = sizeOf(read(props.size));
    return {
      grow: 1,
      shrink: 1,
      width: read(props.multiline) ? undefined : 0,
      minWidth: read(props.multiline) ? theme.sizes.control[s] * 2 : 0,
      minHeight: 0,
      height: read(props.multiline) ? theme.sizes.control[s] - 2 - theme.control.labelGap : '100%',
      border: 0,
      radius: 0,
      ring: false,
      padding: 0,
      background: 'transparent',
      color: pageColors(theme, scheme).text,
      fontSize: sized(theme.fontSizes, s),
    };
  });
}

/**
 * What a combobox's trigger means: a `combobox` named by its field's label
 * (`aria-label`; inside a Field without one, the Field's label),
 * `aria-disabled` (`disabled`), `aria-activedescendant` (the option the
 * keyboard is on, while open), `aria-expanded` while its panel is open,
 * `aria-required` (`required`), `aria-invalid` (`error` or `invalid`).
 * @param {Record<string, any>} props the input's @param {{ isOpen: () => boolean, activeId?: () => string | undefined }} store
 * @returns {Record<string, any>}
 */
export function comboOf(props, store) {
  const label = props['aria-label'] ?? (props.label === undefined ? undefined : named(props.label));
  return { role: 'combobox', 'aria-expanded': state(store.isOpen), 'aria-activedescendant': () => (store.isOpen() ? store.activeId?.() : undefined), 'aria-disabled': flag(props.disabled), 'aria-required': flag(props.required), 'aria-invalid': flag(() => invalidOf(read(props.error), read(props.invalid))), ...$nameOf(props, label) };
}

/**
 * A combobox's store as its trigger says it (`comboOf`): open only while its panel has something to show.
 * @param {{ isOpen: () => boolean, activeId?: () => string | undefined }} store @param {() => boolean} shown
 */
export const showing = (store, shown) => ({ isOpen: () => store.isOpen() && shown(), activeId: store.activeId });

/**
 * The Field around a combobox input: the input's Field props
 * (`outerOf`: `label`, `description`, `error`, `asterisk`, `size`, the
 * layout props, `style`, `outerStyle`, `outerRef`); the input carries the
 * label as its name.
 * @param {Record<string, any>} props the input's
 */
export function Outer(props) {
  return <Field {...outerOf(props)}>{props.children}</Field>;
}

/** The opener (Combobox.Opener): a chevron in a field's end slot, telling the field opens a panel; `size` (px) and `color` (the page's quiet text by default). @param {{ size?: any, color?: any }} props */
export function Opener(props) {
  const ui = $ui();
  const px = () => Number(read(props.size) ?? ui.theme().sizes.glyph.md);
  // Its `color` when given (a theme name or a CSS color), else the page's quiet text.
  const ink = () => (read(props.color) == null ? pageColors(ui.theme(), ui.scheme()).quiet : colorOf(ui.theme(), ui.scheme(), read(props.color)));
  return <Shape shapes={() => chevronFigures(px(), ink())} style={() => ({ width: px(), height: px(), shrink: 0 })} />;
}

/**
 * A small clear button (an X) for a field's end slot: a square of
 * `theme.sizes.icon.xs` (a CloseButton's side at xs), its cross `size`
 * (px or a `theme.sizes.closeIcon` step; sm, 14, by default).
 * @param {{ onPress: () => void, size?: any, label?: any }} props
 */
export function Clear(props) {
  const ui = $ui();
  const px = () => sized(ui.theme().sizes.closeIcon, read(props.size), 'sm');
  const style = styled({}, (theme, scheme) => ({
    width: theme.sizes.icon.xs,
    height: theme.sizes.icon.xs,
    minHeight: theme.sizes.icon.xs,
    padding: 0,
    border: 0,
    radius: theme.radius.sm,
    background: 'transparent',
    align: 'center',
    justify: 'center',
    ...pressLook(theme),
    hover: { background: pageColors(theme, scheme).hover },
  }));
  return (
    // Its pointerdown is its own (a clear button keeps its pointerdown): the field's opens the panel, whose backdrop would take the press.
    <Action label={() => read(props.label) ?? labelsIn().clear} onPointerDown={keep} onPress={props.onPress} style={style}>
      <Shape shapes={() => crossFigures(px(), pageColors(ui.theme(), ui.scheme()).quiet)} style={() => ({ width: px(), height: px(), shrink: 0 })} />
    </Action>
  );
}

/** Whether a field has the focus, for its border: the accessor and the handlers to put on its Edit or Action. */
export function $focused() {
  const on = $signal($active(), false);
  return {
    get: () => /** @type {boolean} */ ($read(on)),
    onFocus: () => $write(on, true),
    onBlur: () => $write(on, false),
  };
}
