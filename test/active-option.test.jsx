// The option the keyboard is on stays in sight: every list that walks its
// options from a field (Select, Autocomplete, MultiSelect, TreeSelect,
// Cascader, a Combobox of its own, the Launcher) scrolls to it on the DOM
// and on Skia, opened on a value and walked by its keys; a pointer scrolls none.
// So do the TimePicker's columns, to the time, and all of them in a view
// served from a worker, whose nodes have no boxes.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { $flush, $signal, $read, $write, $root, $dispose } from 'rrx-core';
import { View, Action, For, $active } from 'ren-core';
import { Rui, Clock, manualClock, ScrollBox, Combobox, $combobox, Select, Autocomplete, MultiSelect, Cascader, TreeSelect } from 'rui-core';
import { Launcher, $launcher } from 'rui-core/launcher';
import { TimePicker } from 'rui-core/dates';
import { serve } from 'ren-core/worker';
import { connect } from 'ren-core/remote';
import { $dom } from 'ren-dom';
import { $skia } from 'ren-skia';
import { both, closeWindow, disposeAfter } from './harness.jsx';

const font = readFileSync(fileURLToPath(import.meta.resolve('ren-skia/font.ttf')));
const kit = await (await import('canvaskit-wasm')).default();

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

/** The items drawn on a canvas, in order, those over the page last. @param {any} skia @returns {any[]} */
function itemsOf(skia) {
  skia.present();
  /** @type {any[]} */
  const out = [];
  const walk = (/** @type {any} */ n) => {
    for (let c = n.first; c !== null; c = c.next) out.push(c), walk(c);
  };
  walk(skia.root);
  walk(skia.overlay);
  return out;
}

/** Gives a DOM window's lists and their rows the boxes above. @param {any} window */
function layOut(window) {
  const rows = (/** @type {any} */ scroller) => [...scroller.querySelectorAll('[role="option"], [role="treeitem"]')];
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    const scroller = this.closest('[data-ren="Scroll"]');
    const box = (/** @type {number} */ y, /** @type {number} */ height) => ({ x: 0, y, left: 0, top: y, width: 200, height, right: 200, bottom: y + height });
    if (scroller === null || rows(scroller).length === 0) return box(0, 0);
    if (this === scroller) return box(TOP, HEIGHT);
    const at = rows(scroller).indexOf(this);
    return at < 0 ? box(0, 0) : box(TOP + at * ROW - scroller.scrollTop, ROW);
  };
}

/**
 * A view on both renderers, in the theme on a clock, driven by keys.
 * @param {() => any} view
 */
function setup(view) {
  const clock = manualClock();
  const { dom, skia, dispose } = both(() => <Clock value={clock}><Rui><View style={{ padding: 20, width: 340 }}>{view()}</View></Rui></Clock>, { width: 480, height: 600 });
  const body = dom.document.body;
  layOut(dom.window);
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
  const items = () => itemsOf(skia.skia);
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

/**
 * A TimePicker on both renderers, its panel opened by a press on its hours.
 * @param {Record<string, any>} props
 */
function picker(props) {
  /** @type {any[]} */
  const times = [];
  const t = setup(() => {
    const time = $signal($active(), props.value ?? '');
    times.push(time);
    return <TimePicker panel {...props} value={time} onChange={(/** @type {string} */ v) => $write(time, v)} />;
  });
  const body = t.dom.document.body;
  /** What a press on a name lands on, on Skia: a segment, an option or a preset. @param {string} label */
  const drawn = label => t.items().find(i => i.focusable !== false && (i.label === label || i.text === label) && i.get?.('role') !== 'listbox');
  const press = (/** @type {string} */ label) => {
    [...body.querySelectorAll('[data-ren="Action"]')].find(n => n.getAttribute('aria-label') === label || n.textContent === label).click();
    const { x, y, width, height } = drawn(label).getBoundingClientRect();
    t.skia.skia.press(x + width / 2, y + height / 2);
    t.skia.skia.release(x + width / 2, y + height / 2);
    t.settle();
  };
  const segment = (/** @type {string} */ name) => {
    body.querySelector(`[role="spinbutton"][aria-label="${name}"]`).focus();
    t.items().find(i => i.get?.('role') === 'spinbutton' && i.label === name).focus();
    t.settle();
  };
  /** Each renderer's column of a name. @param {string} name @returns {any[]} */
  const columns = name => [body.querySelector(`[role="listbox"][aria-label="${name}"]`), t.items().find(i => i.get?.('role') === 'listbox' && i.get('aria-label') === name)];
  segment('hours');
  press('hours');
  return {
    ...t, press, segment, columns,
    /** Sets the time from outside. @param {string} v */
    set(v) {
      for (const time of times) $write(time, v);
      t.settle();
    },
    values: () => times.map(time => $read(time)),
    /** Asserts that an option is whole in its column, on both. @param {string} label @param {string} why */
    shows(label, why) {
      const [el, item] = [body.querySelector(`[role="option"][aria-label="${label}"]`), t.items().find(i => i.get?.('role') === 'option' && i.label === label)];
      assert.ok(el && item, `${why}: ${label} is an option on both`);
      for (const [on, node, box] of [['the DOM', el, el.closest('[data-ren="Scroll"]')], ['Skia', item, scrollerOf(item)]]) {
        const [b, s] = [node.getBoundingClientRect(), box.getBoundingClientRect()];
        assert.ok(b.height > 0 && b.y >= s.y - 0.5 && b.y + b.height <= s.y + s.height + 0.5, `${why}: on ${on} ${label} is at ${b.y}, ${b.height} high, in a column at ${s.y}, ${s.height} high`);
      }
    },
  };
}

describe("the TimePicker's columns at the time", () => {
  it('open with the time in sight in each', () => {
    const t = picker({ value: '22:47:38', seconds: true });
    for (const label of ['hours 22', 'minutes 47', 'seconds 38']) t.shows(label, 'opened');
    t.dispose();
  });

  it('in 12 hours too', () => {
    const t = picker({ value: '23:05', format: '12h' });
    for (const label of ['hours 11', 'minutes 05', 'am/pm PM']) t.shows(label, 'opened');
    t.dispose();
  });

  it('follow the arrows, Home, End and the digits typed, and scroll only the column stepped', () => {
    const t = picker({ value: '10:00' });
    t.segment('minutes');
    t.key('ArrowUp', 20);
    t.shows('minutes 20', 'twenty up');
    const at = t.columns('minutes').map(c => c.scrollTop);
    t.key('ArrowDown');
    t.shows('minutes 19', 'one back');
    assert.deepEqual(t.columns('minutes').map(c => c.scrollTop), at, 'an option in sight already scrolls nothing');
    t.key('End');
    t.shows('minutes 59', 'End');
    t.key('ArrowUp');
    t.shows('minutes 00', 'around');
    const hours = t.columns('hours').map(c => c.scrollTop);
    t.key('4');
    t.key('5');
    t.shows('minutes 45', 'typed');
    assert.deepEqual(t.columns('hours').map(c => c.scrollTop), hours, 'the hours stay where they were');
    t.segment('minutes');
    t.key('Home');
    t.shows('minutes 00', 'Home');
    t.dispose();
  });

  it('follow a preset, and a time set from outside', () => {
    const t = picker({ value: '01:00', presets: ['23:55'] });
    t.press('23:55');
    for (const label of ['hours 23', 'minutes 55']) t.shows(label, 'the preset');
    t.set('00:30');
    for (const label of ['hours 00', 'minutes 30']) t.shows(label, 'set');
    t.dispose();
  });

  it('follow a time kept within its bounds', () => {
    const t = picker({ value: '18:30', max: '20:00' });
    t.segment('hours');
    t.key('End');
    assert.deepEqual(t.values(), ['20:00', '20:00']);
    for (const label of ['hours 20', 'minutes 00']) t.shows(label, 'clamped');
    t.dispose();
  });

  it('show the step before a time between two steps, none of them selected', () => {
    const t = picker({ value: '10:58', minuteStep: 5 });
    t.shows('minutes 55', 'opened');
    assert.equal(t.columns('minutes')[0].querySelector('[aria-selected="true"]'), null);
    t.dispose();
  });

  it('open again on a time changed while closed', () => {
    const t = picker({ value: '01:00' });
    t.key('Escape');
    assert.deepEqual(t.columns('hours').map(c => c ?? null), [null, null], 'closed');
    t.set('21:40');
    t.press('hours');
    for (const label of ['hours 21', 'minutes 40']) t.shows(label, 'opened again');
    t.dispose();
  });

  it('stay where they are scrolled by hand until the time changes, and at the top with no time', () => {
    const t = picker({ value: '' });
    assert.deepEqual(t.columns('hours').map(c => c.scrollTop), [0, 0], 'no time');
    t.set('22:00');
    t.shows('hours 22', 'set');
    for (const c of t.columns('hours')) c.scrollTop = 0;
    t.settle();
    assert.deepEqual(t.columns('hours').map(c => c.scrollTop), [0, 0], 'left where they were scrolled');
    t.segment('minutes');
    t.key('ArrowUp');
    assert.deepEqual(t.columns('hours').map(c => c.scrollTop), [0, 0], 'the minutes alone changed');
    t.segment('hours');
    t.key('ArrowUp');
    t.shows('hours 23', 'the next key');
    t.dispose();
  });
});

/**
 * A view served from a worker (a root of its own behind a port) to a
 * document or a canvas, its field focused, driven by keys.
 * @param {import('node:test').TestContext} t @param {'the DOM' | 'Skia'} on @param {() => any} view @param {string} role the field's
 */
async function fromWorker(t, on, view, role) {
  const SIZE = { width: 480, height: 600 };
  const clock = manualClock();
  const window = on === 'the DOM' ? /** @type {any} */ (new Window({ url: 'http://localhost/', ...SIZE })) : null;
  if (window !== null) layOut(window);
  const skia = window === null ? /** @type {any} */ ($skia(kit, { font, ...SIZE })) : null;
  const body = window?.document.body;
  const root = $root('worker');
  const { port1, port2 } = new MessageChannel();
  const connection = connect(port2, window === null ? skia : $dom(window.document), window === null ? skia.root : body.appendChild(window.document.createElement('main')), { schedule: 'now' });
  const session = serve(() => <Clock value={clock}><Rui><View style={{ padding: 20, width: 340 }}>{view()}</View></Rui></Clock>, { port: port1, root });
  disposeAfter(t, () => {
    session.close();
    connection.close();
    port1.close();
    port2.close();
    $dispose(root);
    skia?.close();
    if (window !== null) closeWindow(window);
  });
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await connection.idle();
      skia?.present();
      clock.advance(150);
    }
    await connection.idle();
    skia?.present();
  };
  const all = () => (window === null ? itemsOf(skia) : [...body.querySelectorAll('[data-ren]')]);
  const of = (/** @type {any} */ n, /** @type {string} */ name) => (window === null ? n.get?.(name) : n.getAttribute(name));
  const scrollerAt = (/** @type {any} */ n) => (window === null ? scrollerOf(n) : n.closest('[data-ren="Scroll"]'));
  const options = () => all().filter(n => of(n, 'role') === 'option' || of(n, 'role') === 'treeitem');
  const field = () => all().find(n => of(n, 'role') === role);
  await settle();
  field()?.focus();
  return {
    settle, field, options, scrollerAt,
    /** @param {string} key @param {number} [times] */
    async key(key, times = 1) {
      for (let i = 0; i < times; i++) {
        if (window === null) skia.key(key);
        else window.document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await connection.idle();
        clock.advance(16);
      }
      await settle();
    },
    /** The index of the option the field says is active. */
    active: () => options().findIndex(n => of(n, 'id') === of(field(), 'aria-activedescendant')),
    /** Asserts that an option is whole in its list. @param {any} option @param {string} why */
    sees(option, why) {
      const [b, s] = [option.getBoundingClientRect(), scrollerAt(option).getBoundingClientRect()];
      assert.ok(b.height > 0 && b.y >= s.y - 0.5 && b.y + b.height <= s.y + s.height + 0.5, `${why}: at ${b.y}, ${b.height} high, in a list at ${s.y}, ${s.height} high`);
    },
    press: async () => {
      const node = field();
      if (window !== null) node.click();
      else {
        const { x, y, width, height } = node.getBoundingClientRect();
        skia.press(x + width / 2, y + height / 2);
        await connection.idle();
        skia.release(x + width / 2, y + height / 2);
      }
      await settle();
    },
  };
}

for (const on of /** @type {('the DOM' | 'Skia')[]} */ (['the DOM', 'Skia']))
  describe(`in a worker's view, on ${on}`, () => {
    for (const [name, field] of FIELDS)
      it(`${name}: the arrows bring the option they reach into sight, down, back up and around`, async t => {
        const ui = await fromWorker(t, on, field, 'combobox');
        await ui.key('ArrowDown');
        await ui.key('ArrowDown', 20);
        const active = ui.active();
        assert.ok(active >= 18 && active <= 20, `twenty down: at ${active}`);
        ui.sees(ui.options()[active], 'twenty down');
        const at = ui.scrollerAt(ui.options()[active]).scrollTop;
        await ui.key('ArrowUp');
        assert.equal(ui.scrollerAt(ui.options()[active]).scrollTop, at, 'an option in sight already scrolls nothing');
        await ui.key('ArrowUp', active);
        assert.equal(ui.active(), COUNT - 1);
        ui.sees(ui.options()[COUNT - 1], 'around, to the last');
        await ui.key('ArrowDown');
        ui.sees(ui.options()[0], 'around, to the first');
      });

    it('Select: opens with its value in sight', async t => {
      const ui = await fromWorker(t, on, () => <Select data={labels} defaultValue="Item 30" />, 'combobox');
      await ui.key('ArrowDown');
      assert.equal(ui.active(), 30);
      ui.sees(ui.options()[30], 'opened');
    });

    it('Launcher: the arrows bring the action they reach into sight', async t => {
      /** @type {any[]} */
      const stores = [];
      const Seat = () => (stores.push($launcher()), null);
      const Opened = () => <Launcher height={200} actions={labels.map(label => ({ label }))}><Seat /></Launcher>;
      const ui = await fromWorker(t, on, () => <Opened />, 'combobox');
      stores[0].open();
      await ui.settle();
      ui.field().focus();
      await ui.key('ArrowDown', 21);
      assert.equal(ui.active(), 20);
      ui.sees(ui.options()[20], 'twenty one down');
    });

    it('TimePicker: its columns open with the time in sight, and follow it', async t => {
      const ui = await fromWorker(t, on, () => <TimePicker panel defaultValue="22:47" />, 'spinbutton');
      await ui.press();
      ui.sees(ui.options()[22], 'the hours, opened');
      ui.sees(ui.options()[24 + 47], 'the minutes, opened');
      await ui.key('Home');
      ui.sees(ui.options()[0], 'the first hour');
      await ui.key('ArrowDown');
      ui.sees(ui.options()[23], 'around, to the last');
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
