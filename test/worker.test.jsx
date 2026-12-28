// Views served from a worker, on Skia and on the DOM: what opens over the
// page answers the presses it gets in direct mode. A worker's node cannot
// be measured, so a panel lies in its trigger with no backdrop under it,
// and a worker's event says nothing of the node it is on.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { $root, $dispose, $flush } from 'rrx-core';
import { View } from 'ren-core';
import { serve } from 'ren-core/worker';
import { connect } from 'ren-core/remote';
import { $dom } from 'ren-dom';
import { $skia, loadLayout } from 'ren-skia';
import {
  Rui, Button, Text,
  Popover, Menu, Menubar, Modal, Drawer, Dialog,
  Combobox, $combobox, Select, MultiSelect, Autocomplete, TreeSelect, Cascader, Picker, Floater,
} from 'rui-core';
import { ContextMenu, Gantt, Window as Pane } from 'rui-core/more';
import { DateSelect, DatePanel, DayStrip, TimeSlots } from 'rui-core/dates';
import { $outside } from 'rui-core/hooks';
import { closeWindow, disposeAfter, onDom, onSkia } from './harness.jsx';
import { css, hidden } from './overlay-harness.jsx';

await loadLayout();
const font = readFileSync(fileURLToPath(import.meta.resolve('ren-skia/font.ttf')));
const kit = await (await import('canvaskit-wasm')).default();
const SIZE = { width: 480, height: 420 };

/**
 * The presses and reads a test makes, on a canvas or a document. A key that
 * is `held` leaves its button before it is up: no press comes of it; nor of
 * a press on the backdrop `let go` of outside the window; `drag` moves the pointer `by` pixels to the right and down
 * from a part it presses.
 * @typedef {{ press: (text: string, button?: number) => Promise<void>, backdrop: (button?: number, gone?: boolean) => Promise<void>, key: (key: string, held?: boolean) => Promise<void>, shows: (text: string) => boolean, focus?: (text: string) => void, at?: (selector: string) => Promise<void>, drag?: (selector: string, by: number) => Promise<void>, text: () => string, close: () => void }} Driver
 */

/**
 * A canvas, pressed where a text is painted: what lies on top there takes the press.
 * @param {any} skia @param {() => Promise<void>} settle @param {() => void} close @returns {Driver}
 */
function canvas(skia, settle, close) {
  const texts = () => skia.commands().filter((/** @type {any[]} */ c) => c[0] === 'text');
  const at = async (/** @type {number} */ x, /** @type {number} */ y, button = 0, gone = false) => {
    if (button === 0) skia.press(x, y);
    else skia.secondary(x, y, { button, buttons: button });
    await settle();
    if (gone) skia.cancel?.(x, y);
    else skia.release(x, y);
    await settle();
  };
  return {
    async press(text, button) {
      const c = texts().find((/** @type {any[]} */ c) => String(c[1]).trim() === text);
      if (c === undefined) throw new Error(`no "${text}" painted in: ${this.text()}`);
      await at(c[2] + 2, c[3] - 3, button);
    },
    backdrop: (button, gone) => at(3, SIZE.height - 3, button, gone),
    async key(key) {
      skia.key(key);
      await settle();
    },
    shows: text => texts().some((/** @type {any[]} */ c) => String(c[1]).trim() === text),
    text: () => texts().map((/** @type {any[]} */ c) => String(c[1]).trim()).join('|'),
    close,
  };
}

/**
 * A document, pressed as a browser presses: a box that takes the pointer
 * over the whole layer, later in the page than the text's own, takes the
 * press on it.
 * @param {any} window @param {() => Promise<void>} settle @param {() => void} close @returns {Driver}
 */
function page(window, settle, close) {
  const body = window.document.body;
  /** The Action, the Edit, else the Label that shows a text. @param {string} text */
  const find = text => {
    const shown = ['Action', 'Edit', 'Label'].flatMap(role => [...body.querySelectorAll(`[data-ren="${role}"]`)]);
    return shown.find(n => !hidden(n) && (n.textContent.trim() === text || n.placeholder === text));
  };
  const boxes = () => [...body.children];
  /** @param {any} node */
  const top = node => {
    const own = boxes().findIndex(n => n.contains(node));
    const covers = [...body.querySelectorAll('[data-ren="View"]')].filter(n => {
      const c = css(n);
      return !hidden(n) && !n.contains(node) && c.top === '0px' && c.bottom === '0px' && c.left === '0px' && c.right === '0px' && c['pointer-events'] !== 'none' && boxes().findIndex(b => b.contains(n)) > own;
    });
    return covers.at(-1) ?? node;
  };
  /** @param {any} hit @param {number} [button] @param {boolean} [gone] */
  const tap = async (hit, button = 0, gone = false) => {
    const at = { bubbles: true, cancelable: true, composed: true, button, buttons: button === 0 ? 1 : 2, pointerId: 1 };
    // Unless it is prevented, the focus goes to what takes it there, else away.
    if (hit.dispatchEvent(new window.PointerEvent('pointerdown', at)) && hit.dispatchEvent(new window.MouseEvent('mousedown', at))) {
      const to = hit.closest('button, input, textarea, [tabindex]');
      if (to !== null) to.focus();
      else window.document.activeElement?.blur();
    }
    await settle();
    if (gone) return;
    // What the press took away from under the pointer hears no release.
    const last = hit.isConnected ? hit : body;
    last.dispatchEvent(new window.PointerEvent('pointerup', { ...at, buttons: 0 }));
    if (button === 0) last.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
  };
  return {
    async press(text, button) {
      const node = find(text);
      if (node === undefined) throw new Error(`no "${text}" in: ${this.text()}`);
      await tap(top(node), button);
    },
    // The box around a dialog's content lies over the rest of the layer.
    backdrop: (button, gone) => tap(body.querySelector('[aria-modal="true"]').parentElement, button, gone),
    async key(key, held = false) {
      const node = window.document.activeElement ?? body;
      // A button's own press by the key, unless a handler prevented it.
      const went = node.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      if (went && !held && node.tagName === 'BUTTON' && (key === 'Enter' || key === ' ')) node.click();
      await settle();
    },
    shows: text => find(text) !== undefined,
    focus: text => find(text)?.closest('button, input').focus(),
    at: selector => tap(body.querySelector(selector)),
    drag: async (selector, by) => {
      const hit = body.querySelector(selector);
      for (const [type, d] of /** @type {[string, number][]} */ ([['pointerdown', 0], ['pointermove', by / 2], ['pointermove', by], ['pointerup', by]])) {
        hit.dispatchEvent(new window.PointerEvent(type, { bubbles: true, cancelable: true, composed: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, clientX: 100 + d, clientY: 100 + d }));
        await settle();
      }
    },
    text: () => [...body.querySelectorAll('[data-ren="Label"], [data-ren="Action"]')].filter(n => !hidden(n)).map(n => n.textContent.trim()).join('|'),
    close,
  };
}

/** The view from a worker (a root of its own behind a port) on a canvas or a document. @param {() => any} view @param {'Skia' | 'the DOM'} on @returns {Promise<Driver>} */
async function served(view, on) {
  const window = on === 'the DOM' ? new Window({ url: 'http://localhost/', ...SIZE }) : null;
  const skia = window === null ? /** @type {any} */ ($skia(kit, { font, ...SIZE })) : null;
  const host = window === null ? skia : $dom(/** @type {any} */ (window.document));
  const container = window === null ? skia.root : window.document.body.appendChild(window.document.createElement('main'));
  const root = $root('worker');
  const { port1, port2 } = new MessageChannel();
  const connection = connect(port2, host, container, { schedule: 'now' });
  // Between two listeners a browser runs the microtask that posts what the first one heard: each goes in a message of its own.
  if (window !== null) {
    const forward = connection.forward;
    connection.forward = (...heard) => {
      forward.apply(connection, heard);
      connection.flushEvents();
    };
  }
  const session = serve(view, { port: port1, root });
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await connection.idle();
      skia?.present();
    }
  };
  const close = () => {
    session.close();
    connection.close();
    port1.close();
    port2.close();
    $dispose(root);
    skia?.close();
    if (window !== null) closeWindow(window);
  };
  await settle();
  return window === null ? canvas(skia, settle, close) : page(window, settle, close);
}

/** The view in direct mode. @param {() => any} view @param {'Skia' | 'the DOM'} on @returns {Promise<Driver>} */
async function direct(view, on) {
  const ui = /** @type {any} */ (on === 'Skia' ? onSkia(view, SIZE) : onDom(view, SIZE));
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      $flush(ui.root);
      ui.skia?.present();
      await Promise.resolve();
    }
  };
  await settle();
  return on === 'Skia' ? canvas(ui.skia, settle, ui.dispose) : page(ui.window, settle, ui.dispose);
}

/** @type {('Skia' | 'the DOM')[]} */
const HOSTS = ['Skia', 'the DOM'];

/** A page of `content` with something to press elsewhere, its panels still. @param {string[]} log @param {() => any} content */
const app = (log, content) => () => (
  <Rui motion={false}>
    <View style={{ padding: [20, 20, 20, 160], gap: 12, height: 400 }}>
      <Button onPress={() => log.push('away')}>Away</Button>
      {content()}
    </View>
  </Rui>
);
const still = { duration: 0 };

/**
 * What opens against a trigger that reads Open and offers Two (or
 * `press`): what pressing it `gives`, whether the panel `stays` open then
 * (not said: the field shows the pick), and whether the trigger is `typed`
 * in, so that a press on it keeps the panel open.
 * @type {Record<string, { view: (log: string[], props: Record<string, any>) => any, gives: string, stays?: boolean, press?: string, typed?: boolean }>}
 */
const PANELS = {
  Popover: {
    view: (log, props) => <Popover motion={still} {...props}><Popover.Trigger><Button>Open</Button></Popover.Trigger><Popover.Panel><Button onPress={() => log.push('two')}>Two</Button></Popover.Panel></Popover>,
    gives: 'two',
    stays: true,
  },
  'Popover of a function child': {
    view: (log, props) => <Popover motion={still} {...props}><Popover.Trigger>{(/** @type {any} */ t) => <Button {...t}>Open</Button>}</Popover.Trigger><Popover.Panel><Button onPress={() => log.push('two')}>Two</Button></Popover.Panel></Popover>,
    gives: 'two',
    stays: true,
  },
  Menu: {
    view: (log, props) => <Menu motion={still} {...props}><Menu.Trigger><Button>Open</Button></Menu.Trigger><Menu.Panel><Menu.Item>One</Menu.Item><Menu.Item onPress={() => log.push('two')}>Two</Menu.Item></Menu.Panel></Menu>,
    gives: 'two',
    stays: false,
  },
  'Menu of a sticky item': {
    view: (log, props) => <Menu motion={still} {...props}><Menu.Trigger><Button>Open</Button></Menu.Trigger><Menu.Panel><Menu.CheckboxItem onChange={(/** @type {boolean} */ v) => log.push(`two ${v}`)}>Two</Menu.CheckboxItem></Menu.Panel></Menu>,
    gives: 'two true',
    stays: true,
  },
  Select: {
    view: (log, props) => <Select w={150} placeholder="Open" data={['One', 'Two']} onChange={(/** @type {any} */ v) => log.push(String(v))} popover={{ motion: still, ...props }} />,
    gives: 'Two',
  },
  MultiSelect: {
    view: (log, props) => <MultiSelect w={150} placeholder="Open" data={['One', 'Two']} onChange={(/** @type {any} */ v) => log.push(v.join())} popover={{ motion: still, ...props }} />,
    gives: 'Two',
    stays: true,
    typed: true,
  },
  Autocomplete: {
    view: (log, props) => <Autocomplete w={150} placeholder="Open" data={['One', 'Two']} onChange={(/** @type {any} */ v) => log.push(v)} popover={{ motion: still, ...props }} />,
    gives: 'Two',
    typed: true,
  },
  TreeSelect: {
    view: (log, props) => <TreeSelect w={150} placeholder="Open" data={[{ value: 'One' }, { value: 'Two' }]} onChange={(/** @type {any} */ v) => log.push(String(v))} popover={{ motion: still, ...props }} />,
    gives: 'Two',
  },
  Cascader: {
    view: (log, props) => <Cascader w={150} placeholder="Open" data={[{ value: 'One' }, { value: 'Two' }]} onChange={(/** @type {any} */ v) => log.push(String(v))} popover={{ motion: still, ...props }} />,
    gives: 'Two',
  },
  Picker: {
    view: (log, props) => <Picker data={['One', 'Two']} onChange={(/** @type {any} */ v) => log.push(String(v))} popover={{ motion: still, ...props }}><Picker.Trigger><Button>Open</Button></Picker.Trigger></Picker>,
    gives: 'Two',
  },
  DateSelect: {
    view: (log, props) => <DateSelect w={150} placeholder="Open" onChange={(/** @type {any} */ v) => log.push(String(v).slice(-2))} popover={{ motion: still, ...props }} />,
    gives: '17',
    press: '17',
  },
};

for (const on of HOSTS)
  describe(`a panel open in a worker's view, on ${on}`, () => {
    for (const [what, { view, gives, stays, press = 'Two' }] of Object.entries(PANELS))
      for (const props of [{}, { portal: false }])
        it(`${what}${props.portal === false ? ' in place' : ''} takes the press on what it offers`, { timeout: 30000 }, async t => {
          for (const mode of [direct, served]) {
            /** @type {string[]} */
            const log = [];
            const ui = await mode(app(log, () => view(log, props)), on);
            disposeAfter(t, ui.close);
            await ui.press('Open');
            assert.ok(ui.shows(press), `${mode.name}: open`);
            await ui.press(press);
            assert.deepEqual(log, [gives], mode.name);
            if (stays !== undefined) assert.equal(ui.shows(press), stays, `${mode.name}: ${stays ? 'still open' : 'closed'}`);
          }
        });

    for (const [what, { view, press = 'Two', typed = false }] of Object.entries(PANELS))
      it(`${what} closes by a press elsewhere, which goes on to what it is on, and ${typed ? 'not ' : ''}by one on its trigger`, { timeout: 30000 }, async t => {
        /** @type {string[]} */
        const log = [];
        const ui = await served(app(log, () => view(log, {})), on);
        disposeAfter(t, ui.close);
        await ui.press('Open');
        assert.ok(ui.shows(press), 'open');
        await ui.press('Away');
        assert.ok(!ui.shows(press), 'closed by a press elsewhere');
        assert.deepEqual(log, ['away']);
        await ui.press('Open');
        assert.ok(ui.shows(press), 'open again');
        await ui.press('Open');
        assert.equal(ui.shows(press), typed, 'by one on its trigger');
      });

    for (const [what, { view, press = 'Two' }] of Object.entries(PANELS))
      it(`${what} closes as a field elsewhere takes a press to itself`, { timeout: 30000 }, async t => {
        /** @type {string[]} */
        const log = [];
        const fields = () => (
          <>
            <Select w={150} placeholder="A select" data={['Red']} popover={{ motion: still }} />
            <Autocomplete w={150} placeholder="A field" data={['Green']} popover={{ motion: still }} />
            <View style={{ height: 150 }} />
            {view(log, {})}
          </>
        );
        for (const [field, option] of [['A select', 'Red'], ['A field', 'Green']]) {
          const ui = await served(() => <Rui motion={false}><View style={{ padding: [10, 20, 0, 160] }}>{fields()}</View></Rui>, on);
          disposeAfter(t, ui.close);
          await ui.press('Open');
          assert.ok(ui.shows(press), 'open');
          await ui.press(field);
          assert.ok(ui.shows(option), `${field}: open`);
          assert.ok(!ui.shows(press), `${field}: the other closed`);
          await ui.press('Open');
          assert.ok(!ui.shows(option), `${field}: closed by the other's trigger`);
          assert.ok(ui.shows(press), `${field}: which opened it`);
          ui.close();
        }
      });

    it('closes one panel by each press elsewhere, the one inside first; a press in the outer one closes the inner one', { timeout: 30000 }, async t => {
      /** @type {string[]} */
      const log = [];
      const ui = await served(app(log, () => (
        <Popover motion={still}>
          <Popover.Trigger><Button>Open</Button></Popover.Trigger>
          <Popover.Panel>
            <Button onPress={() => log.push('outer')}>Outer</Button>
            <Popover motion={still}>
              <Popover.Trigger><Button>More</Button></Popover.Trigger>
              <Popover.Panel><Button onPress={() => log.push('inner')}>Inner</Button></Popover.Panel>
            </Popover>
          </Popover.Panel>
        </Popover>
      )), on);
      disposeAfter(t, ui.close);
      const shown = () => ['Outer', 'Inner'].filter(ui.shows).join();
      await ui.press('Open');
      await ui.press('More');
      assert.equal(shown(), 'Outer,Inner');
      await ui.press('Inner');
      assert.equal(shown(), 'Outer,Inner', 'a press in the inner one');
      await ui.press('Outer');
      assert.equal(shown(), 'Outer', 'one in the outer one');
      await ui.press('More');
      await ui.press('Away');
      assert.equal(shown(), 'Outer', 'one elsewhere');
      await ui.press('Away');
      assert.equal(shown(), '', 'and another');
      assert.deepEqual(log, ['inner', 'outer', 'away', 'away']);
    });

    it('of two panels open, the last opened answers a press alone', { timeout: 30000 }, async t => {
      for (const mode of [direct, served]) {
        /** @type {string[]} */
        const log = [];
        const ui = await mode(app(log, () => (
          <>
            {['One', 'Two'].map(name => (
              <View style={{ height: 100 }}>
                <Popover motion={still} defaultOpen at="bottom-start">
                  <Popover.Trigger><Button>{`Open ${name}`}</Button></Popover.Trigger>
                  <Popover.Panel><Button onPress={() => log.push(name)}>{name}</Button></Popover.Panel>
                </Popover>
              </View>
            ))}
          </>
        )), on);
        disposeAfter(t, ui.close);
        const shown = () => ['One', 'Two'].filter(ui.shows).join();
        assert.equal(shown(), 'One,Two', mode.name);
        await ui.press('Two');
        assert.deepEqual([shown(), log.join()], ['One,Two', 'Two'], `${mode.name}: in it`);
        await ui.press('Away');
        assert.equal(shown(), 'One', `${mode.name}: elsewhere`);
        await ui.press('Away');
        assert.equal(shown(), '', `${mode.name}: and again`);
      }
    });

    /** Triggers that hold a field of their own beside what opens Two. @type {Record<string, (trigger: any) => any>} */
    const HOLDERS = {
      Popover: trigger => <Popover motion={still}><Popover.Trigger>{trigger({})}</Popover.Trigger><Popover.Panel><Text>Two</Text></Popover.Panel></Popover>,
      'Popover of a function child': trigger => <Popover motion={still}><Popover.Trigger>{(/** @type {any} */ props) => trigger(props)}</Popover.Trigger><Popover.Panel><Text>Two</Text></Popover.Panel></Popover>,
      Picker: trigger => <Picker data={['Two']} popover={{ motion: still }}><Picker.Trigger>{trigger({})}</Picker.Trigger></Picker>,
    };
    for (const [what, holder] of Object.entries(HOLDERS))
      it(`${what}: a press on a field in its trigger is the field's, and closes what is open`, { timeout: 30000 }, async t => {
        for (const mode of [direct, served]) {
          const ui = await mode(app([], () => (
            <>
              <Menu motion={still}><Menu.Trigger><Button>Other</Button></Menu.Trigger><Menu.Panel><Menu.Item>Item</Menu.Item></Menu.Panel></Menu>
              <View style={{ height: 80 }} />
              {holder((/** @type {any} */ props) => (
                <View style={{ gap: 40 }}>
                  <Autocomplete w={150} placeholder="A field" data={['Green']} popover={{ motion: still }} />
                  <Button {...props}>Open</Button>
                </View>
              ))}
            </>
          )), on);
          disposeAfter(t, ui.close);
          const shown = () => ['Item', 'Green', 'Two'].filter(ui.shows).join();
          await ui.press('A field');
          assert.equal(shown(), 'Green', mode.name);
          await ui.press('Away');
          for (const [trigger, text] of [['Other', 'Item'], ['Open', 'Two']]) {
            await ui.press(trigger);
            assert.equal(shown(), text, `${mode.name}: ${trigger}`);
            // In direct mode its backdrop takes the first press.
            if (mode === direct) await ui.press('A field');
            await ui.press('A field');
            assert.equal(shown(), 'Green', `${mode.name}: the field after ${trigger}`);
            await ui.press('Away');
            assert.equal(shown(), '', `${mode.name}: closed`);
          }
        }
      });

    it('a field keeps the press on it from what is around it', { timeout: 30000 }, async t => {
      for (const what of ['Select', 'Autocomplete', 'TreeSelect', 'Cascader'])
        for (const mode of [direct, served]) {
          /** @type {string[]} */
          const log = [];
          const ui = await mode(app(log, () => <View onPointerDown={() => log.push('around')}><Text>Beside</Text>{PANELS[what].view(log, {})}</View>), on);
          disposeAfter(t, ui.close);
          await ui.press('Beside');
          assert.deepEqual(log.splice(0), ['around'], `${what}, ${mode.name}`);
          await ui.press('Open');
          assert.deepEqual([ui.shows('Two'), ...log], [true], `${what}, ${mode.name}: its own`);
        }
    });

    it('a menu of the pointer or of a bar takes the press on an item, open by the press that opens it', { timeout: 30000 }, async t => {
      /** @type {string[]} */
      const log = [];
      const ui = await served(app(log, () => (
        <>
          <ContextMenu style={{ height: 40 }} popover={{ motion: still }} menu={<Menu.Item onPress={() => log.push('copy')}>Copy</Menu.Item>}>
            <Text>Region</Text>
          </ContextMenu>
          <View style={{ height: 80 }} />
          <Menubar>
            <Menubar.Menu motion={still}>
              <Menubar.Trigger>File</Menubar.Trigger>
              <Menubar.Panel><Menu.Item onPress={() => log.push('save')}>Save</Menu.Item></Menubar.Panel>
            </Menubar.Menu>
            <Menubar.Menu motion={still}>
              <Menubar.Trigger>Edit</Menubar.Trigger>
              <Menubar.Panel><Menu.Item>Undo</Menu.Item></Menubar.Panel>
            </Menubar.Menu>
          </Menubar>
        </>
      )), on);
      disposeAfter(t, ui.close);
      await ui.press('Region', 2);
      assert.ok(ui.shows('Copy'), 'open by a right press');
      await ui.press('Copy');
      assert.deepEqual(log.splice(0), ['copy']);
      assert.ok(!ui.shows('Copy'), 'closed by the choice');
      await ui.press('Region', 2);
      await ui.press('Away');
      assert.ok(!ui.shows('Copy'), 'closed by a press elsewhere');
      assert.deepEqual(log.splice(0), ['away']);
      await ui.press('File');
      assert.ok(ui.shows('Save'), 'open from the bar');
      await ui.press('Save');
      assert.deepEqual(log.splice(0), ['save']);
      await ui.press('File');
      await ui.press('Edit');
      assert.deepEqual([ui.shows('Save'), ui.shows('Undo')], [false, true], 'its neighbor');
      await ui.press('Edit');
      assert.ok(!ui.shows('Undo'), 'closed by its trigger');
    });

    it("a menu opened by a right press closes the panel open elsewhere", { timeout: 30000 }, async t => {
      const ui = await served(app([], () => (
        <>
          <Select w={150} placeholder="Open" data={['One']} popover={{ motion: still }} />
          <View style={{ height: 60 }} />
          <ContextMenu style={{ height: 40 }} popover={{ motion: still }} menu={<Menu.Item>Copy</Menu.Item>}><Text>Region</Text></ContextMenu>
        </>
      )), on);
      disposeAfter(t, ui.close);
      await ui.press('Open');
      assert.ok(ui.shows('One'), 'open');
      await ui.press('Region', 2);
      assert.deepEqual([ui.shows('One'), ui.shows('Copy')], [false, true]);
      await ui.press('Away');
      assert.ok(!ui.shows('Copy'), 'closed by a press elsewhere');
    });

    /** Parts that keep the press on them from what is around, each with where it is. @type {Record<string, [string, (log: string[]) => any]>} */
    const KEEPERS = {
      "a Window's minimize button": ['[aria-label="Minimize"]', log => <Pane title="Files" defaultPosition={{ x: 0, y: 220 }} onMove={phase => log.push(`move ${phase}`)} />],
      "a Window's close button": ['[aria-label="Close window"]', log => <Pane title="Files" defaultPosition={{ x: 0, y: 220 }} onMove={phase => log.push(`move ${phase}`)} />],
      "a Gantt bar's end": ['[style*="ew-resize"]', log => <Gantt tasks={[{ id: 'a', name: 'Plan', start: '2026-03-02', end: '2026-03-06' }]} onTaskChange={b => log.push(`${b.start} ${b.end}`)} />],
      "a Floater's grip": ['[style*="nwse-resize"]', log => <Floater defaultPosition={{ top: 200, left: 10 }} onDragStart={() => log.push('drag')} onResize={phase => log.push(`resize ${phase}`)}><Text>Inside</Text><Floater.Grip /></Floater>],
    };
    if (on === 'the DOM')
      for (const [what, [selector, view]] of Object.entries(KEEPERS))
        it(`${what} closes the panel open elsewhere`, { timeout: 30000 }, async t => {
          const ui = await served(app([], () => <><Select w={150} placeholder="Open" data={['One']} popover={{ motion: still }} />{view([])}</>), on);
          disposeAfter(t, ui.close);
          await ui.press('Open');
          assert.ok(ui.shows('One'), 'open');
          await ui.at?.(selector);
          assert.ok(!ui.shows('One'), 'closed');
        });
    if (on === 'the DOM')
      for (const [what, [selector, view]] of Object.entries(KEEPERS))
        it(`${what} drags nothing around it, a panel open elsewhere or not`, { timeout: 30000 }, async t => {
          /** @param {any} mode @param {boolean} open */
          const dragged = async (mode, open) => {
            /** @type {string[]} */
            const log = [];
            const ui = await mode(app([], () => <><Select w={150} placeholder="Open" data={['One']} popover={{ motion: still }} />{view(log)}</>), on);
            disposeAfter(t, ui.close);
            if (open) await ui.press('Open');
            await ui.drag(selector, 80);
            return log;
          };
          const expected = await dragged(direct, false);
          assert.deepEqual(await dragged(served, false), expected);
          assert.deepEqual(await dragged(served, true), expected, 'a panel open');
        });

    for (const what of ['Select', 'TreeSelect', 'Cascader'])
      it(`${what} opens, picks and closes by Enter and Space as in direct mode`, { timeout: 30000 }, async t => {
        /** What is shown and picked after each key, the focus on the field. @param {any} mode */
        const steps = async mode => {
          /** @type {string[]} */
          const log = [];
          const ui = await mode(app(log, () => PANELS[what].view(log, {})), on);
          disposeAfter(t, ui.close);
          await ui.press('Open');
          await ui.key('Escape');
          assert.ok(!ui.shows('Two'), 'closed, the focus on the field');
          const seen = [];
          for (const key of ['Enter', 'ArrowDown', 'Enter', ' ', 'Enter', 'Enter', 'Escape', ' ', ' ']) {
            await ui.key(key);
            seen.push([key, ui.text(), log.join()]);
          }
          return seen;
        };
        const expected = await steps(direct);
        assert.match(expected[0][1], /One.*Two/, 'open by Enter');
        assert.notEqual(expected[2][2], '', 'picked by Enter');
        assert.deepEqual(await steps(served), expected);
      });

    if (on === 'the DOM')
      it("answers a pointer's press after a key whose own never came", { timeout: 30000 }, async t => {
        for (const what of ['Select', 'TreeSelect', 'Cascader'])
          for (const mode of [direct, served]) {
            const ui = await mode(app([], () => PANELS[what].view([], {})), on);
            disposeAfter(t, ui.close);
            await ui.press('Open');
            await ui.key('Escape');
            await ui.key(' ', true);
            assert.ok(ui.shows('Two'), `${what}, ${mode.name}: open by Space`);
            await ui.key('Escape');
            await ui.press('Open');
            assert.ok(ui.shows('Two'), `${what}, ${mode.name}: then by a press`);
          }
      });

    it("opens a bar's menu by Enter or Space on its trigger", { timeout: 30000 }, async t => {
      for (const key of ['Enter', ' '])
        for (const mode of [direct, served]) {
          const ui = await mode(app([], () => (
            <Menubar>
              <Menubar.Menu motion={still}>
                <Menubar.Trigger>File</Menubar.Trigger>
                <Menubar.Panel><Menu.Item>Save</Menu.Item></Menubar.Panel>
              </Menubar.Menu>
            </Menubar>
          )), on);
          disposeAfter(t, ui.close);
          await ui.press('File');
          await ui.press('File');
          assert.ok(!ui.shows('Save'), 'closed, the focus on the trigger');
          await ui.key(key);
          assert.ok(ui.shows('Save'), `${mode.name}: ${key === ' ' ? 'Space' : key}`);
        }
    });

    /** Each with a choice that reads 17, chosen again (and so let go, or heard again) by a key. @type {Record<string, { view: (log: string[]) => any, press: string, gives: string[] }>} */
    const CHOICES = {
      'a menu item': { view: log => PANELS['Menu of a sticky item'].view(log, { defaultOpen: true }), press: 'Two', gives: ['two true', 'two false', 'two true'] },
      'a day': { view: log => <DatePanel deselectable defaultPeriod="2026-03-01" onChange={(/** @type {any} */ v) => log.push(String(v))} />, press: '17', gives: ['2026-03-17', 'null', '2026-03-17'] },
      'a day of a strip': { view: log => <DayStrip defaultPeriod="2026-03-15" dayOf={(/** @type {string} */ d) => ({ onPress: () => log.push(d) })} />, press: '17', gives: ['2026-03-17', '2026-03-17', '2026-03-17'] },
      'a time': { view: log => <TimeSlots deselectable data={['10:00', '17:00']} onChange={(/** @type {any} */ v) => log.push(String(v))} />, press: '17:00', gives: ['17:00', 'null', '17:00'] },
    };
    for (const [what, { view, press, gives }] of Object.entries(CHOICES))
      it(`chooses ${what} once by a key`, { timeout: 30000 }, async t => {
        for (const mode of [direct, served]) {
          /** @type {string[]} */
          const log = [];
          const ui = await mode(app(log, () => view(log)), on);
          disposeAfter(t, ui.close);
          await ui.press(press);
          await ui.key('Enter');
          await ui.key(' ');
          assert.deepEqual(log, gives, mode.name);
        }
      });

    it('leaves a field open with nothing to show for a press on it, and closes it by one elsewhere', { timeout: 30000 }, async t => {
      for (const mode of [direct, served]) {
        /** @type {string[]} */
        const log = [];
        const ui = await mode(app(log, () => <Autocomplete w={150} placeholder="Open" start={<Text>@</Text>} data={[]} onOpenChange={(/** @type {boolean} */ v) => log.push(String(v))} />), on);
        disposeAfter(t, ui.close);
        await ui.press('Open');
        await ui.press('Open');
        // Its box: in a worker nothing keeps the focus from leaving by that press, which closes it.
        if (mode === direct) await ui.press('@');
        assert.deepEqual(log, ['true'], mode.name);
        await ui.press('Away');
        assert.deepEqual(log, ['true', 'false', 'away'], mode.name);
      }
    });

    it('leaves a Combobox open with nothing to show for a press on what is in its trigger', { timeout: 30000 }, async t => {
      for (const mode of [direct, served]) {
        /** @type {string[]} */
        const log = [];
        const ui = await mode(app(log, () => {
          const store = $combobox({ onOpenChange: (/** @type {boolean} */ v) => log.push(String(v)) });
          return (
            <Combobox store={store}>
              <Combobox.Trigger kind="button"><Button onPress={store.open}>Open</Button></Combobox.Trigger>
              <Combobox.Panel shown={false}><Text>None</Text></Combobox.Panel>
            </Combobox>
          );
        }), on);
        disposeAfter(t, ui.close);
        await ui.press('Open');
        await ui.press('Open');
        assert.deepEqual(log, ['true'], mode.name);
        await ui.press('Away');
        assert.deepEqual(log, ['true', 'false', 'away'], mode.name);
      }
    });
  });

for (const on of HOSTS)
  describe(`a dialog open in a worker's view, on ${on}`, () => {
    /** Each open, holding Inside and a Select. @type {Record<string, (props: Record<string, any>, content: any) => any>} */
    const DIALOGS = {
      Modal: (props, content) => <Modal {...props} size={300} title="Title">{content}</Modal>,
      Drawer: (props, content) => <Drawer {...props} size={300} title="Title">{content}</Drawer>,
    };
    for (const [what, view] of Object.entries(DIALOGS)) {
      const open = async (/** @type {any} */ t, /** @type {any} */ mode, /** @type {string[]} */ log, props = {}) => {
        const ui = await mode(() => (
          <Rui motion={false}>
            {view({ defaultOpen: true, motion: still, onOpenChange: (/** @type {boolean} */ v) => log.push(String(v)), ...props }, (
              <>
                <Button onPress={() => log.push('inside')}>Inside</Button>
                <Text>Words</Text>
                <Select w={150} placeholder="Pick" data={['One']} onChange={(/** @type {any} */ v) => log.push(v)} popover={{ motion: still }} />
                <View style={{ height: 80 }} />
              </>
            ))}
          </Rui>
        ), on);
        disposeAfter(t, ui.close);
        return ui;
      };
      it(`${what} closes by a press on its backdrop, not by one in it`, { timeout: 30000 }, async t => {
        for (const mode of [direct, served]) {
          /** @type {string[]} */
          const log = [];
          const ui = await open(t, mode, log);
          await ui.press('Inside');
          await ui.press('Words');
          assert.deepEqual(log, ['inside'], mode.name);
          await ui.backdrop();
          assert.deepEqual(log, ['inside', 'false'], mode.name);
          assert.ok(!ui.shows('Inside'), `${mode.name}: closed`);
        }
      });
      it(`${what} stays while a press on its backdrop closes a panel open in it, and where nothing outside closes it`, { timeout: 30000 }, async t => {
        for (const mode of [direct, served]) {
          /** @type {string[]} */
          const log = [];
          const ui = await open(t, mode, log);
          await ui.press('Pick');
          assert.ok(ui.shows('One'), `${mode.name}: open`);
          if (mode === direct) await ui.press('Words');
          else await ui.backdrop();
          assert.deepEqual([ui.shows('One'), log.join()], [false, ''], `${mode.name}: the panel alone`);
          await ui.press('Pick');
          await ui.press('One');
          assert.deepEqual(log, ['One'], `${mode.name}: its option`);
          await ui.backdrop();
          assert.deepEqual(log, ['One', 'false'], `${mode.name}: then the dialog`);
          const kept = await open(t, mode, log, { dismiss: { outside: false } });
          await kept.backdrop();
          assert.equal(log.length, 2, `${mode.name}: kept`);
        }
      });
    }

    for (const [what, view] of Object.entries(DIALOGS))
      it(`${what} forgets a press on its backdrop that closed nothing`, { timeout: 30000 }, async t => {
        // A right press, a middle one, and one let go of outside the window (a canvas keeps its pointer).
        for (const [button, gone] of /** @type {[number, boolean][]} */ ([[2, false], [1, false], ...(on === 'the DOM' ? [[0, true]] : [])]))
          for (const then of ['key', 'button', 'field']) {
            /** @type {string[]} */
            const log = [];
            const ui = await served(() => (
              <Rui motion={false}>
                {view({ defaultOpen: true, motion: still, onOpenChange: (/** @type {boolean} */ v) => log.push(String(v)) }, (
                  <>
                    <Button onPress={() => log.push('save')}>Save</Button>
                    <Select w={150} placeholder="Pick" data={['One']} popover={{ motion: still }} />
                  </>
                ))}
              </Rui>
            ), on);
            disposeAfter(t, ui.close);
            await ui.press('Save');
            await ui.backdrop(button, gone);
            assert.deepEqual(log.splice(0), ['save'], `button ${button}`);
            if (then === 'key') {
              // The focus, where a press on the backdrop took it.
              await ui.press('Save');
              await ui.backdrop(button, gone);
              if (on === 'the DOM') ui.focus('Save');
              log.length = 0;
              await ui.key('Enter');
            } else await ui.press(then === 'button' ? 'Save' : 'Pick');
            assert.ok(!log.includes('false'), `button ${button}${gone ? ', let go of outside' : ''}, then a ${then}: ${log.join()}`);
            if (then === 'field') assert.ok(ui.shows('One'), 'its options');
          }
      });

    for (const [what, Dialog] of Object.entries({ Modal, Drawer }))
      it(`${what}.Frame stays for a press on what stands beside its content`, { timeout: 30000 }, async t => {
        for (const mode of [direct, served]) {
          /** @type {string[]} */
          const log = [];
          const ui = await mode(() => (
            <Rui motion={false}>
              <Dialog.Frame defaultOpen size={200} motion={still} onOpenChange={(/** @type {boolean} */ v) => log.push(String(v))}>
                <Dialog.Backdrop />
                <Dialog.Content><Text>Words</Text></Dialog.Content>
                <View style={{ position: 'absolute', left: 10, top: 300 }}><Button onPress={() => log.push('next')}>Next</Button></View>
              </Dialog.Frame>
            </Rui>
          ), on);
          disposeAfter(t, ui.close);
          await ui.press('Next');
          assert.deepEqual([log.join(), ui.shows('Words')], ['next', true], mode.name);
          // In a worker, after a press on the backdrop that closed nothing: a right one, or one let go of outside the window.
          for (const [button, gone] of /** @type {[number, boolean][]} */ (mode === direct ? [] : on === 'the DOM' ? [[2, false], [0, true]] : [[2, false]])) {
            await ui.backdrop(button, gone);
            if (button === 2 && on === 'the DOM') {
              ui.focus?.('Next');
              await ui.key('Enter');
            } else await ui.press('Next');
            assert.deepEqual([log.splice(1).join(), ui.shows('Words')], ['next', true], `${mode.name}: after button ${button}`);
          }
          await ui.backdrop();
          assert.deepEqual(log, ['next', 'false'], `${mode.name}: closed by its backdrop`);
        }
      });

    it('a field open in it with nothing to show leaves its backdrop alone', { timeout: 30000 }, async t => {
      for (const mode of [direct, served]) {
        /** @type {string[]} */
        const log = [];
        const ui = await mode(() => (
          <Rui motion={false}>
            <Modal defaultOpen size={300} title="Title" motion={still} onOpenChange={(/** @type {boolean} */ v) => log.push(`dialog ${v}`)}>
              <Autocomplete w={150} placeholder="Pick" data={[]} popover={{ motion: still }} onOpenChange={(/** @type {boolean} */ v) => log.push(`field ${v}`)} />
            </Modal>
          </Rui>
        ), on);
        disposeAfter(t, ui.close);
        await ui.press('Pick');
        assert.deepEqual(log.splice(0), ['field true'], mode.name);
        await ui.backdrop();
        assert.ok(log.includes('dialog false'), `${mode.name}: ${log.join()}`);
      }
    });

    it('Dialog closes by a press outside where asked, a panel open in it first', { timeout: 30000 }, async t => {
      /** @type {string[]} */
      const log = [];
      const ui = await served(app(log, () => (
        <Dialog defaultOpen at={{ top: 100, left: 160 }} size={220} motion={still} dismiss={{ outside: true }} onOpenChange={(/** @type {boolean} */ v) => log.push(String(v))}>
          <Button onPress={() => log.push('inside')}>Inside</Button>
          <Select w={150} placeholder="Pick" data={['One']} popover={{ motion: still }} />
        </Dialog>
      )), on);
      disposeAfter(t, ui.close);
      await ui.press('Inside');
      await ui.press('Pick');
      assert.ok(ui.shows('One'), 'open');
      await ui.press('Away');
      assert.deepEqual([ui.shows('One'), log.join()], [false, 'inside'], 'the panel alone');
      await ui.press('Away');
      assert.deepEqual(log, ['inside', 'false'], 'then the dialog');
    });
  });

describe("$outside in a worker's view", () => {
  for (const on of HOSTS)
    it(`hears a press outside alone, on ${on}`, { timeout: 30000 }, async t => {
      for (const mode of [direct, served]) {
        /** @type {string[]} */
        const log = [];
        const ui = await mode(() => {
          const { inside, outside } = $outside(() => log.push('outside'));
          return (
            <Rui>
              <View style={{ padding: 20 }} {...outside}>
                <View {...inside}><Text>In</Text></View>
                <Text>Out</Text>
              </View>
            </Rui>
          );
        }, on);
        disposeAfter(t, ui.close);
        await ui.press('In');
        assert.deepEqual(log, [], mode.name);
        await ui.press('Out');
        assert.deepEqual(log, ['outside'], mode.name);
      }
    });
});
