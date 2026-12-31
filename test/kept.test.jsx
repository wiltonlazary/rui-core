// A part shown on a condition of values that change often (a scroll, a
// resize, options that arrive) stays the node it is while the condition
// holds: the focus, a press and a drag on it go on.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { $signal, $read, $write, $flush } from 'rrx-core';
import { View, $active } from 'ren-core';
import { Rui, Clock, manualClock, ScrollRow, Excerpt, Select, MultiSelect, ColorPicker, Text } from 'rui-core';
import { Carousel } from 'rui-core/carousel';
import { onSkia } from './harness.jsx';
import { items, KIND } from './scene.js';

const MANY = Array.from({ length: 14 }, (_, i) => `Option ${i}`);
/** The name an item gives: its text, or the label it was given. @param {string} name */
const named = name => (/** @type {any} */ n) => [n.get?.('aria-label'), n.given, n.text].includes(name);

/**
 * Each with its view of a value, two of its values, which node stays, and
 * what is done first.
 * @type {Record<string, { view: (v: () => any) => any, from: any, to: any, kind: number, node: (n: any) => boolean, first?: (s: any) => void }>}
 */
const PARTS = {
  "a ScrollRow's control, as it scrolls": {
    view: v => <View style={() => ({ width: v() })}><ScrollRow><View style={{ width: 900, height: 30, shrink: 0 }} /></ScrollRow></View>,
    from: 300, to: 340, kind: KIND.View, node: named('Scroll forward'),
  },
  "an Excerpt's toggle, as its content grows": {
    view: v => <Excerpt height={50} moreLabel="Read on">{() => Array.from({ length: v() }, (_, i) => <Text>{`line ${i}`}</Text>)}</Excerpt>,
    from: 8, to: 9, kind: KIND.Action, node: named('Read on'),
  },
  "a Select's filter in its lightbox, as options arrive": {
    view: v => <Select aria-label="S" lightbox data={v} />,
    from: MANY, to: MANY.slice(1), kind: KIND.Edit, node: () => true, first: s => open(s),
  },
  "a MultiSelect's filter in its lightbox, as options arrive": {
    view: v => <MultiSelect aria-label="M" lightbox data={v} />,
    from: MANY, to: MANY.slice(1), kind: KIND.Edit, node: () => true, first: s => open(s),
  },
  "a collapsed ColorPicker's spectrum, as its swatches change": {
    view: v => <ColorPicker aria-label="C" picker="collapsed" swatches={v} />,
    from: ['#ff0000'], to: ['#ff0000', '#00ff00'], kind: KIND.Action, node: n => n.get?.('role') === 'slider',
    first: s => press(s, items(s, KIND.Action).find(named('More colors'))),
  },
  "a Carousel's dots, as it is resized": {
    view: v => <View style={() => ({ width: v() })}><Carousel dots span={200}>{MANY.slice(0, 3).map(t => <Carousel.Slide><Text>{t}</Text></Carousel.Slide>)}</Carousel></View>,
    from: 300, to: 340, kind: KIND.Action, node: named('2 / 3'),
  },
};

const settle = (/** @type {any} */ s) => {
  for (let i = 0; i < 3; i++) {
    $flush(s.root);
    s.skia.present();
  }
};
/** @param {any} s @param {any} node */
const press = (s, node) => {
  const b = node.getBoundingClientRect();
  s.skia.press(b.x + b.width / 2, b.y + b.height / 2);
  s.skia.release(b.x + b.width / 2, b.y + b.height / 2);
  settle(s);
};
const open = (/** @type {any} */ s) => press(s, [...items(s, KIND.Action), ...items(s, KIND.Edit)].find(n => n.get?.('role') === 'combobox'));

describe('a part on a condition stays while it holds', () => {
  for (const [what, { view, from, to, kind, node, first }] of Object.entries(PARTS))
    it(what, () => {
      const clock = manualClock();
      /** @type {any} */
      let value = null;
      const s = onSkia(() => {
        value = $signal($active(), from);
        return <Clock value={clock}><Rui motion={false}>{view(() => $read(value))}</Rui></Clock>;
      }, { width: 600, height: 700 });
      const step = () => {
        settle(s);
        clock.advance(400);
        settle(s);
      };
      step();
      first?.(s);
      step();
      const all = () => items(s, kind).filter(node);
      const before = all();
      assert.ok(before.length > 0, 'it shows');
      $write(value, to);
      step();
      assert.equal(all().length, before.length);
      assert.ok(all().every((n, i) => n === before[i]), 'the same nodes');
      s.dispose();
    });
});
