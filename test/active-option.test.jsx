// The option the keyboard is on stays in sight: every list that walks its
// options from a field (Select, Autocomplete, MultiSelect, TreeSelect,
// Cascader, a Combobox of its own, the Launcher) scrolls to it on the DOM
// and on Skia, opened on a value and walked by its keys; a pointer scrolls none.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { $flush } from 'rrx-core';
import { View, Action, For } from 'ren-core';
import { Rui, Clock, manualClock, ScrollBox, Combobox, $combobox, Select, Autocomplete, MultiSelect, Cascader, TreeSelect } from 'rui-core';
import { Launcher, $launcher } from 'rui-core/launcher';
import { both } from './harness.jsx';

const COUNT = 40;
const labels = Array.from({ length: COUNT }, (_, i) => `Item ${i}`);
const nodes = labels.map(l => ({ value: l, label: l }));
/** The boxes the DOM is given (happy-dom lays nothing out): each list's scroller, and its rows one under another. */
const [TOP, HEIGHT, ROW] = [100, 120, 30];

/** @param {any} item @returns {any} the Scroll a scene item is in */
const scrollerOf = item => {
  for (let n = item.parent; n != null; n = n.parent) if (n.kind === 2) return n;
  return null;
};

/**
 * A view on both renderers, in the theme on a clock, driven by keys.
 * @param {() => any} view
 */
function setup(view) {
  const clock = manualClock();
  const { dom, skia, dispose } = both(() => <Clock value={clock}><Rui><View style={{ padding: 20, width: 340 }}>{view()}</View></Rui></Clock>, { width: 480, height: 600 });
  const body = dom.document.body;
  const rows = (/** @type {any} */ scroller) => [...scroller.querySelectorAll('[role="option"], [role="treeitem"]')];
  dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
    const scroller = this.closest('[data-ren="Scroll"]');
    const box = (/** @type {number} */ y, /** @type {number} */ height) => ({ x: 0, y, left: 0, top: y, width: 200, height, right: 200, bottom: y + height });
    if (scroller === null || rows(scroller).length === 0) return box(0, 0);
    if (this === scroller) return box(TOP, HEIGHT);
    const at = rows(scroller).indexOf(this);
    return at < 0 ? box(0, 0) : box(TOP + at * ROW - scroller.scrollTop, ROW);
  };
  const flush = () => {
    $flush(dom.root);
    $flush(skia.root);
    skia.skia.present();
  };
  const settle = () => {
    for (let i = 0; i < 4; i++) {
      flush();
      clock.advance(150);
    }
    flush();
  };
  const items = () => {
    skia.skia.present();
    /** @type {any[]} */
    const out = [];
    const walk = (/** @type {any} */ n) => {
      for (let c = n.first; c !== null; c = c.next) out.push(c), walk(c);
    };
    walk(skia.skia.root);
    walk(skia.skia.overlay);
    return out;
  };
  /** The row of an option on Skia, by its place (one never drawn has no text to find). @param {string} text */
  const row = text => drawnRows(items())[labels.indexOf(text)];
  settle();
  return {
    clock, dom, skia, settle, items, row, dispose,
    /** Focuses the field (its Edit, else its button) on both. */
    focus() {
      (body.querySelector('[role="combobox"]')).focus();
      items().find(i => i.get?.('role') === 'combobox').focus();
      flush();
    },
    /** @param {string} key @param {number} [times] */
    key(key, times = 1) {
      for (let i = 0; i < times; i++) {
        dom.document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        skia.skia.key(key);
        flush();
        clock.advance(16);
      }
      settle();
    },
    /** Asserts that the row `text` is in sight in its list, whole, on both. @param {string} text @param {string} why */
    sees(text, why) {
      const drawn = row(text);
      assert.ok(drawn, `${why}: ${text} is a row on Skia`);
      const [b, s] = [drawn.getBoundingClientRect(), scrollerOf(drawn).getBoundingClientRect()];
      assert.ok(b.height > 0 && b.y >= s.y - 0.5 && b.y + b.height <= s.y + s.height + 0.5, `${why}: on Skia ${text} is at ${b.y}, ${b.height} high, in a list at ${s.y}, ${s.height} high`);
      const el = [...body.querySelectorAll('[role="option"], [role="treeitem"]')].find(n => n.textContent.trim() === text);
      const y = el.getBoundingClientRect().y;
      assert.ok(y >= TOP && y + ROW <= TOP + HEIGHT, `${why}: on the DOM ${text} is at ${y} in a list at ${TOP}, ${HEIGHT} high`);
    },
    /** Where each renderer's list of `text` is scrolled to. @param {string} text */
    scrolled: text => [body.querySelector('[role="option"], [role="treeitem"]').closest('[data-ren="Scroll"]').scrollTop, scrollerOf(row(text)).scrollTop],
  };
}

/** The options' rows among scene items, in order. @param {any[]} items */
const drawnRows = items => items.filter(i => i.get?.('role') === 'option' || i.get?.('role') === 'treeitem');

/** A Combobox made of its parts, its list in a ScrollBox. */
function Own() {
  const store = $combobox();
  return (
    <Combobox store={store}>
      <Combobox.Trigger kind="button"><Action role="combobox" label="Own" aria-activedescendant={() => store.activeId()} /></Combobox.Trigger>
      <Combobox.Panel>
        <ScrollBox.Fit maxHeight={200}>
          <Combobox.List><For each={labels}>{(/** @type {() => string} */ l) => <Combobox.Option value={l()}>{l()}</Combobox.Option>}</For></Combobox.List>
        </ScrollBox.Fit>
      </Combobox.Panel>
    </Combobox>
  );
}

/** Each field, and the option its first ArrowDown on the open list reaches. @type {[string, () => any][]} */
const FIELDS = [
  ['Select', () => <Select data={labels} />],
  ['Select, searchable', () => <Select searchable data={labels} />],
  ['Select, in its lightbox', () => <Select lightbox data={labels} />],
  ['Autocomplete', () => <Autocomplete data={labels} />],
  ['MultiSelect', () => <MultiSelect data={labels} />],
  ['TreeSelect', () => <TreeSelect data={nodes} />],
  ['Cascader', () => <Cascader data={nodes} />],
  ['Cascader, as a list', () => <Cascader layout="list" data={nodes} />],
  ['a Combobox in a ScrollBox', () => <Own />],
];

describe('the active option in sight', () => {
  for (const [name, field] of FIELDS) {
    it(`${name}: the arrows bring the option they reach into sight, down, back up and around`, () => {
      const t = setup(field);
      t.focus();
      t.key('ArrowDown');
      t.key('ArrowDown', 20);
      const active = activeOf(t);
      assert.ok(active >= 18 && active <= 20, `twenty down: at ${active}`);
      t.sees(`Item ${active}`, 'twenty down');
      const [d, s] = t.scrolled(`Item ${active}`);
      t.key('ArrowUp');
      t.sees(`Item ${active - 1}`, 'one back');
      assert.deepEqual(t.scrolled(`Item ${active}`), [d, s], 'an option in sight already scrolls nothing');
      t.key('ArrowUp', 15);
      t.sees(`Item ${active - 16}`, 'back up');
      t.key('ArrowUp', active - 15);
      assert.equal(activeOf(t), COUNT - 1);
      t.sees('Item 39', 'around, to the last');
      t.key('ArrowDown');
      t.sees('Item 0', 'around, to the first');
      t.dispose();
    });
  }

  for (const [name, field] of /** @type {[string, () => any][]} */ ([
    ['Select', () => <Select data={labels} defaultValue="Item 30" />],
    ['Select, in its lightbox', () => <Select lightbox data={labels} defaultValue="Item 30" />],
    ['TreeSelect', () => <TreeSelect data={nodes} defaultValue="Item 30" />],
    ['Cascader', () => <Cascader data={nodes} defaultValue={['Item 30']} />],
    ['Cascader, as a list', () => <Cascader layout="list" data={nodes} defaultValue={['Item 30']} />],
  ])) {
    it(`${name}: opens with its value in sight`, () => {
      const t = setup(field);
      t.focus();
      t.key('ArrowDown');
      assert.equal(activeOf(t), 30);
      t.sees('Item 30', 'opened');
      t.dispose();
    });
  }

  it('Cascader: Home and End, too', () => {
    const t = setup(() => <Cascader data={nodes} />);
    t.focus();
    t.key('ArrowDown');
    t.key('End');
    t.sees('Item 39', 'End');
    t.key('Home');
    t.sees('Item 0', 'Home');
    t.dispose();
  });

  it('Launcher: the arrows bring the action they reach into sight', () => {
    /** @type {any[]} */
    const stores = [];
    const Seat = () => (stores.push($launcher()), null);
    const t = setup(() => <Launcher height={200} actions={labels.map(label => ({ label }))}><Seat /></Launcher>);
    for (const store of stores) store.open();
    t.settle();
    t.focus();
    t.key('ArrowDown', 21);
    t.sees('Item 20', 'twenty one down');
    t.key('ArrowUp', 15);
    t.sees('Item 5', 'back up');
    t.dispose();
  });

  it('a list scrolled away by hand stays there until the next key', () => {
    const t = setup(() => <Select data={labels} />);
    t.focus();
    t.key('ArrowDown');
    t.key('ArrowDown', 20);
    const scroller = scrollerOf(t.row('Item 0'));
    scroller.scrollTop = 0;
    t.settle();
    assert.equal(scroller.scrollTop, 0, 'left where it was scrolled');
    t.key('ArrowDown');
    t.sees('Item 20', 'the next key');
    t.dispose();
  });

  it('Cascader openOn="hover": the pointer scrolls nothing, and a list scrolled under a still pointer keeps the keyboard\'s place', () => {
    const t = setup(() => <Cascader openOn="hover" data={nodes} />);
    t.focus();
    t.key('ArrowDown');
    const list = scrollerOf(t.row('Item 0'));
    const s = list.getBoundingClientRect();
    // the row its lower edge cuts
    const y = s.y + s.height - 2;
    t.skia.skia.move(s.x + 20, y);
    t.settle();
    assert.equal(list.scrollTop, 0, 'hovering a row the edge cuts');
    const from = activeOf(t, 'skia');
    assert.ok(from > 3, `the hovered row is the active one: ${from}`);
    t.key('ArrowDown', 5);
    assert.ok(list.scrollTop > 0);
    assert.equal(activeOf(t, 'skia'), from + 5);
    // the pointer moves again: the row under it
    t.skia.skia.move(s.x + 21, s.y + 5);
    t.settle();
    assert.notEqual(activeOf(t, 'skia'), from + 5);
    t.dispose();
  });

  it('Cascader openOn="hover": a value the pointer chose is in sight as it opens again', () => {
    const t = setup(() => <Cascader openOn="hover" data={nodes} />);
    const field = () => t.items().find(i => i.get?.('role') === 'combobox');
    t.focus();
    t.key('ArrowDown');
    const list = scrollerOf(t.row('Item 0'));
    list.scrollTop = 10_000;
    t.settle();
    const { x, y, height } = t.row('Item 38').getBoundingClientRect();
    t.skia.skia.move(x + 20, y + height / 2);
    t.settle();
    t.skia.skia.press(x + 20, y + height / 2);
    t.skia.skia.release(x + 20, y + height / 2);
    t.settle();
    assert.equal(field().get('aria-expanded'), 'false', 'chosen, closed');
    t.skia.skia.key('ArrowDown');
    t.settle();
    assert.equal(activeOf(t, 'skia'), 38);
    const [row, box] = [t.row('Item 38'), scrollerOf(t.row('Item 38'))].map(i => i.getBoundingClientRect());
    assert.ok(row.y >= box.y && row.y + row.height <= box.y + box.height + 0.5, `at ${row.y} in a list at ${box.y}, ${box.height} high`);
    t.dispose();
  });
});

/** The index of the option the field says is active, the same on both. @param {ReturnType<typeof setup>} t @param {'both' | 'skia'} [on] */
function activeOf(t, on = 'both') {
  const items = t.items();
  const id = items.find(i => i.get?.('role') === 'combobox').get('aria-activedescendant');
  const drawn = drawnRows(items).findIndex(i => i.get('id') === id);
  if (on === 'skia') return drawn;
  const dom = t.dom.document;
  const at = dom.querySelector('[role="combobox"]').getAttribute('aria-activedescendant');
  assert.equal([...dom.querySelectorAll('[role="option"], [role="treeitem"]')].findIndex(n => n.id === at), drawn, 'the same option active on both');
  return drawn;
}
