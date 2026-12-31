// The keys a component takes leave the page where it is: the arrows, Home,
// End, PageUp, PageDown and Space scroll a page unless they are prevented.
// In a view served from a worker a handler prevents nothing, so each part
// names its keys in `prevent`, and the main thread cancels them. Every
// component that takes such keys is pressed here on the DOM and on Skia, in
// this thread and from a worker: what one prevents the other does.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { $root, $dispose, $flush } from 'rrx-core';
import { View, Label, Edit, For } from 'ren-core';
import { Rui, Clock, manualClock, Select, Autocomplete, MultiSelect, Cascader, TreeSelect, Picker, SegmentedControl, Slider, RangeSlider, AngleSlider, Rating, HueSlider, AlphaSlider, ColorPicker, Pagination, Tabs, Tree, Panes, Menu, Menubar, Popover, Floater, Button, Text } from 'rui-core';
import { TimePicker, TimeSlots, DatePanel, YearPanel, DayStrip, DateSelect, DateInput } from 'rui-core/dates';
import { BarChart } from 'rui-core/charts';
import { Carousel } from 'rui-core/carousel';
import { Compare, JsonTree, Sortable } from 'rui-core/more';
import { serve } from 'ren-core/worker';
import { connect } from 'ren-core/remote';
import { render, $dom } from 'ren-dom';
import { $skia, render as renderSkia } from 'ren-skia';
import { closeWindow, disposeAfter } from './harness.jsx';

const font = readFileSync(fileURLToPath(import.meta.resolve('ren-skia/font.ttf')));
const kit = await (await import('canvaskit-wasm')).default();
const SIZE = { width: 480, height: 600 };

/** The keys that scroll a page, in the order pressed. */
const KEYS = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'End', 'Home', 'PageDown', 'PageUp'];
const UP_DOWN = ['ArrowDown', 'ArrowUp'];
const ACROSS = ['ArrowRight', 'ArrowLeft'];
const ENDS = ['End', 'Home'];
const MOVES = [...UP_DOWN, ...ACROSS, ...ENDS];

/**
 * A view on the DOM or on Skia, rendered here or served from a worker (a
 * root of its own behind a port), driven by keys.
 * @param {import('node:test').TestContext} t @param {'the DOM' | 'Skia'} on @param {boolean} worker @param {() => any} view
 */
async function open(t, on, worker, view) {
  const clock = manualClock();
  const window = on === 'the DOM' ? /** @type {any} */ (new Window({ url: 'http://localhost/', ...SIZE })) : null;
  const skia = window === null ? /** @type {any} */ ($skia(kit, { font, ...SIZE })) : null;
  const root = $root('view');
  const host = window === null ? skia.root : window.document.body.appendChild(window.document.createElement('main'));
  const app = () => <Clock value={clock}><Rui><View style={{ padding: 20, width: 400 }}>{view()}</View></Rui></Clock>;
  /** @type {any} */
  let connection = null;
  /** @type {() => void} */
  let stop;
  if (worker) {
    const { port1, port2 } = new MessageChannel();
    connection = connect(port2, window === null ? skia : $dom(window.document), host, { schedule: 'now' });
    const session = serve(app, { port: port1, root });
    stop = () => {
      session.close();
      connection.close();
      port1.close();
      port2.close();
    };
  } else stop = window === null ? renderSkia(app, skia, { root }) : render(app, host, { root });
  disposeAfter(t, () => {
    stop();
    $dispose(root);
    skia?.close();
    if (window !== null) closeWindow(window);
  });
  const flush = async () => {
    if (connection === null) $flush(root);
    else await connection.idle();
    skia?.present();
  };
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await flush();
      clock.advance(150);
    }
    await flush();
  };
  /** Every node or item, in order, those over the page last. */
  const all = () => {
    if (window !== null) return [...window.document.body.querySelectorAll('[data-ren]')];
    /** @type {any[]} */
    const out = [];
    const walk = (/** @type {any} */ n) => {
      for (let c = n.first; c !== null; c = c.next) out.push(c), walk(c);
    };
    walk(skia.root);
    walk(skia.overlay);
    return out;
  };
  /** @type {Record<string, number>} */
  const KINDS = { Edit: 4, Action: 5 };
  const roleOf = (/** @type {any} */ n) => (window === null ? n.get?.('role') : n.getAttribute('role'));
  await settle();
  return {
    settle,
    /** Focuses the first node of a role, or an Action or Edit by its place ('Action 1' the second). @param {string} role @param {string} why */
    async focus(role, why) {
      const [kind, at = 0] = role.split(' ');
      const node = all().filter(n => (kind in KINDS ? (window === null ? n.kind === KINDS[kind] : n.getAttribute('data-ren') === kind) : roleOf(n) === kind))[Number(at)];
      assert.ok(node, `${why}: a ${role} to focus`);
      node.focus();
      await settle();
    },
    /** Presses a key where the focus is: whether the page keeps from acting on it. @param {string} key @returns {Promise<boolean>} */
    async key(key) {
      let kept;
      if (window === null) kept = skia.key(key);
      else {
        const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        (window.document.activeElement ?? window.document.body).dispatchEvent(event);
        kept = event.defaultPrevented;
      }
      await settle();
      return kept;
    },
  };
}

const items = ['a', 'b', 'c', 'd'];
const nodes = [{ value: 'x', label: 'X', children: [{ value: 'x1', label: 'X1' }] }, { value: 'y', label: 'Y' }];
const cups = [{ day: 'Mon', a: 3 }, { day: 'Tue', a: 5 }, { day: 'Wed', a: 2 }];
const box = { width: 60, height: 40 };

/**
 * Each component, the role of what takes the focus in it, the keys pressed
 * first (to open it; `@role` focuses another part), and the scrolling keys
 * it takes then.
 * @type {[string, string, string[], string[], () => any][]}
 */
const PARTS = [
  ['Select', 'combobox', [], UP_DOWN, () => <Select data={items} />],
  ['Select, open', 'combobox', ['ArrowDown'], UP_DOWN, () => <Select data={items} />],
  ['MultiSelect', 'combobox', [], UP_DOWN, () => <MultiSelect data={items} />],
  ['Autocomplete', 'combobox', [], UP_DOWN, () => <Autocomplete data={items} />],
  ['Picker', 'button', [], UP_DOWN, () => <Picker data={items}><Picker.Trigger><Button role="button">Pick</Button></Picker.Trigger></Picker>],
  ['TreeSelect, open', 'combobox', ['ArrowDown'], [...UP_DOWN, ...ACROSS], () => <TreeSelect data={nodes} />],
  ['Cascader, open', 'combobox', ['ArrowDown'], MOVES, () => <Cascader data={nodes} />],
  ['Cascader, as a list, open', 'combobox', ['ArrowDown'], UP_DOWN, () => <Cascader layout="list" data={nodes} />],
  ['SegmentedControl', 'radio', [], MOVES, () => <SegmentedControl data={items} defaultValue="a" />],
  ['Slider', 'slider', [], MOVES, () => <Slider defaultValue={40} />],
  ['Slider, disabled', 'slider', [], [], () => <Slider disabled defaultValue={40} />],
  ['RangeSlider', 'slider', [], MOVES, () => <RangeSlider defaultValue={[20, 60]} />],
  ['AngleSlider', 'slider', [], MOVES, () => <AngleSlider defaultValue={40} />],
  ['Rating', 'slider', [], MOVES, () => <Rating defaultValue={2} />],
  ['Rating, read only', 'slider', [], [], () => <Rating readOnly defaultValue={2} />],
  ['HueSlider', 'slider', [], MOVES, () => <HueSlider defaultValue={40} />],
  ['AlphaSlider', 'slider', [], MOVES, () => <AlphaSlider defaultValue={0.4} />],
  ['ColorPicker', 'slider', [], KEYS, () => <ColorPicker defaultValue="#336699" />],
  ['Tabs', 'tab', [], [...ACROSS, ...ENDS], () => <Tabs defaultValue="a"><Tabs.List><For each={items}>{(/** @type {() => string} */ v) => <Tabs.Tab value={v()}>{v()}</Tabs.Tab>}</For></Tabs.List></Tabs>],
  ['Tabs, vertical', 'tab', [], [...UP_DOWN, ...ENDS], () => <Tabs orientation="vertical" defaultValue="a"><Tabs.List><For each={items}>{(/** @type {() => string} */ v) => <Tabs.Tab value={v()}>{v()}</Tabs.Tab>}</For></Tabs.List></Tabs>],
  ['Tree', 'treeitem', [], MOVES, () => <Tree data={nodes} />],
  ['Panes', 'separator', [], [...ACROSS, ...ENDS], () => <Panes w={400} h={60} defaultSizes={[50, 50]}><Panes.Pane><Label text="1" /></Panes.Pane><Panes.Pane><Label text="2" /></Panes.Pane></Panes>],
  ['Panes, one over another', 'separator', [], [...UP_DOWN, ...ENDS], () => <Panes orientation="vertical" w={400} h={200} defaultSizes={[50, 50]}><Panes.Pane><Label text="1" /></Panes.Pane><Panes.Pane><Label text="2" /></Panes.Pane></Panes>],
  ['Popover', 'button', [], ['ArrowDown'], () => <Popover><Popover.Trigger><Button role="button">Open</Button></Popover.Trigger><Popover.Panel><Label text="in it" /></Popover.Panel></Popover>],
  ['Menu, its trigger, open', 'button', ['ArrowDown', '@button'], UP_DOWN, () => <Menu loop={false}><Menu.Trigger><Button role="button">Open</Button></Menu.Trigger><Menu.Panel><Label text="none" /></Menu.Panel></Menu>],
  ['Menu, an item', 'button', ['ArrowDown', '@menuitem'], [...UP_DOWN, ...ENDS], () => <Menu><Menu.Trigger><Button role="button">Open</Button></Menu.Trigger><Menu.Panel><Menu.Item>One</Menu.Item><Menu.Item>Two</Menu.Item></Menu.Panel></Menu>],
  ['Menubar', 'menuitem', [], MOVES, () => <Menubar><For each={items}>{(/** @type {() => string} */ v) => <Menubar.Menu><Menubar.Trigger>{v()}</Menubar.Trigger><Menubar.Panel><Menu.Item>One</Menu.Item></Menubar.Panel></Menubar.Menu>}</For></Menubar>],
  ['Menubar, open', 'menuitem', ['ArrowDown'], MOVES, () => <Menubar><For each={items}>{(/** @type {() => string} */ v) => <Menubar.Menu><Menubar.Trigger>{v()}</Menubar.Trigger><Menubar.Panel><Menu.Item>One</Menu.Item></Menubar.Panel></Menubar.Menu>}</For></Menubar>],
  ['TimePicker', 'spinbutton', [], MOVES, () => <TimePicker defaultValue="10:20" />],
  ['TimeSlots', 'Action', [], [...UP_DOWN, ...ACROSS], () => <TimeSlots data={['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00']} />],
  ['DatePanel', 'gridcell', [], KEYS, () => <DatePanel defaultDate="2025-03-01" />],
  ['YearPanel', 'gridcell', [], KEYS, () => <YearPanel defaultDate="2025-03-01" />],
  ['DayStrip', 'Action 1', [], [...ACROSS, ...ENDS], () => <DayStrip defaultValue="2025-03-01" />],
  ['BarChart, selecting', 'img', [], MOVES, () => <BarChart w={400} h={200} data={cups} category="day" series={[{ key: 'a' }]} onSelect={() => {}} />],
  ['Carousel', 'button', [], ACROSS, () => <Carousel h={80}><For each={items}>{(/** @type {() => string} */ v) => <Carousel.Slide><Button role="button">{v()}</Button></Carousel.Slide>}</For></Carousel>],
  ['Carousel, vertical', 'button', [], UP_DOWN, () => <Carousel orientation="vertical" h={80}><For each={items}>{(/** @type {() => string} */ v) => <Carousel.Slide><Button role="button">{v()}</Button></Carousel.Slide>}</For></Carousel>],
  ['Carousel, its keys off', 'button', [], [], () => <Carousel keys={false} h={80}><For each={items}>{(/** @type {() => string} */ v) => <Carousel.Slide><Button role="button">{v()}</Button></Carousel.Slide>}</For></Carousel>],
  ['Compare', 'slider', [], [...ACROSS, ...ENDS], () => <Compare w={400} h={100} before={<View style={box} />} after={<View style={box} />} />],
  ['DateSelect', 'Action', [], ['ArrowDown'], () => <DateSelect popup="modal" />],
  ['Floater.Grip', 'Action', [], [...UP_DOWN, ...ACROSS], () => <Floater defaultOpen w={200} h={100} portal={false}><Text>in it</Text><Floater.Grip /></Floater>],
  ['Sortable, an item lifted', 'Action', [' '], [...UP_DOWN, ...ENDS], () => <Sortable defaultValue={items}>{(/** @type {() => string} */ v) => <Sortable.Item><Sortable.Handle label={v} /></Sortable.Item>}</Sortable>],
  ['Sortable', 'Action', [], [], () => <Sortable defaultValue={items}>{(/** @type {() => string} */ v) => <Sortable.Item><Sortable.Handle label={v} /></Sortable.Item>}</Sortable>],
  ['JsonTree', 'treeitem', [], ACROSS, () => <JsonTree data={{ list: [1] }} defaultDepth={0} />],
];

for (const on of /** @type {('the DOM' | 'Skia')[]} */ (['the DOM', 'Skia']))
  describe(`the keys a component takes scroll no page, on ${on}`, () => {
    for (const [name, role, first, takes, view] of PARTS)
      it(name, async t => {
        /** @type {string[][]} */
        const kept = [];
        for (const worker of [false, true]) {
          const why = `${name}, ${worker ? 'from a worker' : 'here'}`;
          const ui = await open(t, on, worker, view);
          await ui.focus(role, why);
          for (const key of first) await (key.startsWith('@') ? ui.focus(key.slice(1), why) : ui.key(key));
          const out = [];
          for (const key of KEYS) if (await ui.key(key)) out.push(key);
          kept.push(out);
        }
        const [here, there] = kept;
        // A canvas's own field keeps the keys that move its caret, too.
        if (on === 'the DOM') assert.deepEqual(here.filter(k => !takes.includes(k)), [], 'here it takes no other');
        assert.deepEqual(there, KEYS.filter(k => takes.includes(k) || here.includes(k)), `from a worker it takes its own (here: ${here.join(' ')})`);
      });

    it('a DateInput closed takes the ArrowDown that opens it, and open leaves it to the caret', async t => {
      for (const worker of [false, true]) {
        const why = worker ? 'from a worker' : 'here';
        const ui = await open(t, on, worker, () => <DateInput aria-label="D" defaultValue="2026-03-02" />);
        await ui.focus('Edit', why);
        await ui.key('Escape');
        assert.equal(await ui.key('ArrowDown'), true, `${why}: closed`);
        if (on === 'the DOM') assert.equal(await ui.key('ArrowDown'), false, `${why}: open`);
      }
    });

    it("a submenu's item takes ArrowRight, and a chart Space on its category", async t => {
      for (const worker of [false, true]) {
        const why = worker ? 'from a worker' : 'here';
        const menu = await open(t, on, worker, () => <Menu><Menu.Trigger><Button role="button">Open</Button></Menu.Trigger><Menu.Panel><Menu.Branch label="More"><Edit role="searchbox" value="ab" /></Menu.Branch></Menu.Panel></Menu>);
        await menu.focus('button', why);
        await menu.key('ArrowDown');
        await menu.focus('menuitem', why);
        assert.equal(await menu.key('ArrowRight'), true, `${why}: it opens its branch`);
        if (on === 'the DOM') {
          await menu.focus('searchbox', why);
          assert.equal(await menu.key('ArrowRight'), false, `${why}: a field in the branch keeps it for its caret`);
        }
        const chart = await open(t, on, worker, () => <BarChart w={400} h={200} data={cups} category="day" series={[{ key: 'a' }]} onSelect={() => {}} />);
        await chart.focus('img', why);
        assert.equal(await chart.key(' '), false, `${why}: no category yet`);
        await chart.key('ArrowRight');
        assert.equal(await chart.key(' '), true, `${why}: it chooses the category`);
      }
    });
  });
