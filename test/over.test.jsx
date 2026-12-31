// What opens over the page leaves the page as it is. It is laid out in the
// portal layer; where it stands in the view there is only what tells which
// way rows run there (flow.jsx's probe), and that shows nowhere: no region
// scrolls further for it, no child laid out one by one makes room for it, a
// turned part does not turn the panel, and it opens in any view of its root.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Window as Browser } from 'happy-dom';
import { $flush, $root, $dispose, $signal, $read, $write, $development } from 'rrx-core';
import { $active, View, Scroll, Show } from 'ren-core';
import { render as renderDom } from 'ren-dom';
import { $skia, render } from 'ren-skia';
import { Rui, Clock, manualClock, Row, Button, Breadcrumbs, Tabs, Text, TextInput, Table, Popover, HoverCard, Tooltip, Menu, Modal, Drawer, Dialog, ActionBar, Floater, Pin } from 'rui-core';
import { ContextMenu, Window } from 'rui-core/more';
import { Notifications } from 'rui-core/notifications';
import { LoadBar } from 'rui-core/load-bar';
import { Dropzone } from 'rui-core/dropzone';
import { PROBES } from '../src/core/shown.js';
import { onDom, onSkia, closeWindow } from './harness.jsx';
import { primitives } from './more-harness.jsx';

/** A child as small as a trigger gets. */
const dot = () => <View style={{ width: 1, height: 1 }} />;
const text = () => <Text>inside</Text>;

/** Opened against a trigger. @type {Record<string, (open: () => boolean) => any>} */
const PLACED = {
  Popover: open => <Popover open={open}><Popover.Trigger>{dot()}</Popover.Trigger><Popover.Panel>{text()}</Popover.Panel></Popover>,
  'Popover in place': open => <Popover open={open} portal={false}><Popover.Trigger>{dot()}</Popover.Trigger><Popover.Panel>{text()}</Popover.Panel></Popover>,
  HoverCard: open => <HoverCard open={open}><HoverCard.Trigger>{dot()}</HoverCard.Trigger><HoverCard.Panel>{text()}</HoverCard.Panel></HoverCard>,
  Tooltip: open => <Tooltip open={open} label="inside">{dot()}</Tooltip>,
  Menu: open => <Menu open={open}><Menu.Trigger>{dot()}</Menu.Trigger><Menu.Panel><Menu.Item>inside</Menu.Item></Menu.Panel></Menu>,
};
/** Shown from its place in the view. @type {Record<string, (open: () => boolean) => any>} */
const STANDING = {
  Modal: open => <Modal open={open} title="title">{text()}</Modal>,
  Drawer: open => <Drawer open={open} title="title">{text()}</Drawer>,
  Dialog: open => <Dialog open={open}>{text()}</Dialog>,
  ActionBar: open => <ActionBar open={open}>{text()}</ActionBar>,
  Pin: open => <Show when={open}><Pin>{text()}</Pin></Show>,
  Floater: open => <Show when={open}><Floater>{text()}</Floater></Show>,
  Window: open => <Show when={open}><Window portal title="title">{text()}</Window></Show>,
  LoadBar: open => <Show when={open}><LoadBar>{text()}</LoadBar></Show>,
  Notifications: open => <Show when={open}><Notifications>{text()}</Notifications></Show>,
};

/** What opens over the page from its place among other children, open and closed. @type {Record<string, () => any>} */
const IN_THE_FLOW = {
  Pin: () => <Pin>{text()}</Pin>,
  Floater: () => <Floater>{text()}</Floater>,
  LoadBar: () => <LoadBar />,
  Notifications: () => <Notifications />,
  'Dropzone.Screen': () => <Dropzone.Screen>{text()}</Dropzone.Screen>,
  ...Object.fromEntries(['Modal', 'Drawer', 'Dialog', 'ActionBar'].flatMap(name => [true, false].map(open => [`${name}, ${open ? 'open' : 'closed'}`, () => STANDING[name](() => open)]))),
  'a persistent ActionBar': () => <ActionBar persistent>{text()}</ActionBar>,
  'Window, open': () => <Window portal title="title">{text()}</Window>,
  'Window, closed': () => <Window portal open={false} title="title">{text()}</Window>,
};
/** A component of an open overlay and a closed one. */
const Two = () => [<Modal open title="title">{text()}</Modal>, <Dialog>{text()}</Dialog>];

/** Settles a view on a clock of the test's. @param {any} ui @param {any} clock */
function settle(ui, clock) {
  for (const ms of [0, 16, 1000]) {
    if (ms > 0) clock.advance(ms);
    for (let i = 0; i < 2; i++) {
      $flush(ui.root);
      ui.skia?.present();
    }
  }
}

describe('what opens over the page', () => {
  it('adds nothing to what a region around it scrolls, wherever it stands in it', () => {
    // Its own room: a panel in place, and what a LoadBar and Notifications hold.
    const { 'Popover in place': _, ...portaled } = PLACED;
    const { LoadBar: __, Notifications: ___, ...alone } = STANDING;
    const cases = { ...portaled, ...alone, 'LoadBar, holding nothing': (/** @type {any} */ open) => <Show when={open}><LoadBar /></Show>, 'Notifications, holding nothing': (/** @type {any} */ open) => <Show when={open}><Notifications /></Show> };
    for (const [what, view] of Object.entries(cases)) {
      const clock = manualClock();
      /** @type {any} */
      let region;
      /** @type {any} */
      let open;
      const ui = onSkia(() => {
        open = $signal($active(), false);
        return (
          <Clock value={clock}>
            <Rui>
              <Scroll ref={(/** @type {any} */ n) => (region = n)} axis="both" style={{ width: 100, height: 100 }}>
                {/* What it holds stands at the last corner of what is scrolled. */}
                <View style={{ width: 200, height: 200, shrink: 0, justify: 'end', align: 'end' }}>
                  <View>{view(() => /** @type {boolean} */ ($read(open)))}</View>
                </View>
              </Scroll>
            </Rui>
          </Clock>
        );
      });
      settle(ui, clock);
      const closed = [region.scrollWidth, region.scrollHeight];
      $write(open, true);
      settle(ui, clock);
      assert.deepEqual([region.scrollWidth, region.scrollHeight], closed, what);
      ui.dispose();
    }
  });

  it("adds nothing for a ContextMenu opened at its region's last row", () => {
    const clock = manualClock();
    /** @type {any} */
    let region;
    const ui = onSkia(() => (
      <Clock value={clock}>
        <Rui>
          <Scroll ref={(/** @type {any} */ n) => (region = n)} style={{ width: 200, height: 100 }}>
            <ContextMenu style={{ height: 200, shrink: 0 }} menu={<Menu.Item>inside</Menu.Item>} />
          </Scroll>
        </Rui>
      </Clock>
    ));
    settle(ui, clock);
    region.scrollTop = 100;
    settle(ui, clock);
    ui.skia.secondary(50, 99, { button: 2, buttons: 2 });
    settle(ui, clock);
    assert.ok(ui.text().includes('inside'), 'open');
    assert.equal(region.scrollHeight, 200);
    ui.dispose();
  });

  it('takes no place among children laid out one by one', t => {
    /** What development says of it. @type {string[]} */
    const said = [];
    $development(true, m => said.push(m));
    t.after(() => $development(false, null));
    /** @type {Record<string, () => any>} */
    const OVER = { ...IN_THE_FLOW, 'two of them': () => <Two /> };
    /** @type {Record<string, (first: any, last: any) => any>} */
    const ROWS = {
      'Row fill': (first, last) => <Row fill>{first}<Button>a</Button><Button>b</Button>{last}</Row>,
      'Button.Group': (first, last) => <Button.Group>{first}<Button>a</Button><Button>b</Button>{last}</Button.Group>,
      Breadcrumbs: (first, last) => <Breadcrumbs>{first}<Text>a</Text><Text>b</Text>{last}</Breadcrumbs>,
      'Tabs.List fill': (first, last) => <Tabs defaultValue="a"><Tabs.List fill>{first}<Tabs.Tab value="a">a</Tabs.Tab><Tabs.Tab value="b">b</Tabs.Tab>{last}</Tabs.List></Tabs>,
    };
    const measures = (/** @type {any} */ n) => PROBES.has(n) || PROBES.has(n.parentElement ?? n.parent);
    for (const [row, view] of Object.entries(ROWS)) {
      /** What the page shows with these at the row's ends: the elements on the DOM, the boxes on Skia. @param {any} first @param {any} last */
      const page = (first, last) => {
        const clock = manualClock();
        const app = () => <Clock value={clock}><Rui>{view(first?.(), last?.())}</Rui></Clock>;
        const [dom, skia] = [onDom(app), onSkia(app)];
        settle(dom, clock);
        settle(skia, clock);
        const elements = [...dom.host.querySelectorAll('*')].filter(n => !measures(n)).map(n => `${n.getAttribute('role') ?? n.tagName} ${n.getAttribute('aria-current') ?? ''}`);
        const layer = skia.skia.overlay;
        const under = (/** @type {any} */ n) => n === layer || (n.parent !== null && under(n.parent));
        const boxes = primitives(skia).filter(n => !measures(n) && !under(n)).map(n => {
          const b = n.getBoundingClientRect();
          return [n.kind, b.x, b.y, b.width, b.height].join(' ');
        });
        dom.dispose();
        skia.dispose();
        return { elements, boxes };
      };
      const alone = page(null, null);
      assert.ok(alone.boxes.length > 3 && alone.elements.length > 3, 'something to compare');
      for (const [what, over] of Object.entries(OVER))
        for (const [at, ends] of /** @type {[string, [any, any]][]} */ ([['first', [over, null]], ['last', [null, over]]])) assert.deepEqual(page(...ends), alone, `${what}, ${at} in ${row}`);
    }
    assert.deepEqual(said, []);
  });

  it('leaves the text around it on its line, open, closed and between', () => {
    for (const [what, over] of Object.entries(IN_THE_FLOW)) {
      const clock = manualClock();
      /** @type {any[]} */
      const cards = [];
      const app = () => (
        <Clock value={clock}>
          <Rui>
            <View ref={(/** @type {any} */ n) => cards.push(n)} style={{ direction: 'column' }}>one {over()} two</View>
          </Rui>
        </Clock>
      );
      const [dom, skia] = [onDom(app), onSkia(app)];
      settle(dom, clock);
      settle(skia, clock);
      const [here, drawn] = cards;
      const nodes = [...here.childNodes];
      const [one, two] = ['one', 'two'].map(t => nodes.findIndex(n => n.nodeType === 3 && n.data.trim() === t));
      assert.ok(one >= 0 && two > one, `${what}: both texts`);
      assert.ok(nodes.slice(one, two).every(n => n.nodeType === 3), `${what}: an element between two texts`);
      assert.ok(drawn.getBoundingClientRect().height < 30, `${what}: ${drawn.getBoundingClientRect().height} px high`);
      dom.dispose();
      skia.dispose();
    }
  });

  it('a closed ActionBar kept built is out of the way', () => {
    const clock = manualClock();
    const app = () => <Clock value={clock}><Rui><ActionBar persistent>{text()}</ActionBar></Rui></Clock>;
    const [dom, skia] = [onDom(app), onSkia(app)];
    settle(dom, clock);
    settle(skia, clock);
    const bar = dom.document.body.querySelector('[role="toolbar"]');
    assert.equal(/** @type {any} */ (bar?.parentElement).style.display, 'none');
    assert.equal(skia.text(), '');
    dom.dispose();
    skia.dispose();
  });

  it('reads the way of the part it is opened in, however that part is turned', () => {
    const pair = () => <View style={{ direction: 'row' }}><View style={{ width: 10, height: 10 }} /><View style={{ width: 30, height: 10 }} /></View>;
    for (const dir of /** @type {const} */ (['ltr', 'rtl']))
      for (const turn of [{}, { rotate: 90 }, { rotate: 180 }, { rotate: 230 }, { scale: [-1, 1] }, { scale: [1, -1] }]) {
        const clock = manualClock();
        const ui = onSkia(() => (
          <Clock value={clock}>
            <Rui>
              <View dir={dir} style={{ padding: 120, align: 'start' }}>
                <View style={/** @type {any} */ (turn)}>
                  <Popover defaultOpen><Popover.Trigger><View style={{ width: 80, height: 20 }} /></Popover.Trigger><Popover.Panel>{pair()}</Popover.Panel></Popover>
                </View>
              </View>
            </Rui>
          </Clock>
        ));
        settle(ui, clock);
        const [short, long] = [10, 30].map(w => primitives(ui).findLast(i => i.getBoundingClientRect().width === w && i.style.height === 10).getBoundingClientRect().x);
        assert.equal(short < long ? 'ltr' : 'rtl', dir, JSON.stringify(turn));
        ui.dispose();
      }
  });

  it('opens in any view of its root: beside a first one on another renderer, and once the first is gone', async () => {
    const kit = await (await import('canvaskit-wasm')).default();
    const font = readFileSync(fileURLToPath(import.meta.resolve('ren-skia/font.ttf')));
    /** What tells its way in place, too. @type {Record<string, (open: () => boolean) => any>} */
    const inPlace = {
      'a TextInput with a start': open => <Show when={open}><TextInput start={text()} defaultValue="v" /></Show>,
      'vertical Tabs': open => <Show when={open}><Tabs defaultValue="a" orientation="vertical"><Tabs.List><Tabs.Tab value="a">inside</Tabs.Tab></Tabs.List></Tabs></Show>,
      'Table lines': open => <Show when={open}><Table lines="columns"><Table.Body><Table.Row><Table.Cell>inside</Table.Cell></Table.Row></Table.Body></Table></Show>,
    };
    // Against a trigger, a panel follows the root's scrolls too, which its first view hears.
    for (const [where, cases] of /** @type {[string, Record<string, (open: () => boolean) => any>][]} */ ([['another renderer', { ...PLACED, ...STANDING, ...inPlace }], ['the first gone', { ...STANDING, ...inPlace }]]))
      for (const [what, view] of Object.entries(cases)) {
        const window = new Browser();
        const body = window.document.body;
        const hosts = [0, 1].map(() => body.appendChild(window.document.createElement('main')));
        const root = $root('views');
        const open = $signal(root, false);
        const app = () => <Clock value={manualClock()}><Rui>{view(() => $read(open))}</Rui></Clock>;
        const first = renderDom(() => <Rui><Text>first</Text></Rui>, hosts[0], { root });
        const skia = where === 'another renderer' ? /** @type {any} */ ($skia(/** @type {any} */ (kit), { font, width: 480, height: 360 })) : null;
        if (skia === null) {
          renderDom(app, hosts[1], { root });
          first();
        } else render(app, skia, { root });
        $write(open, true);
        $flush(root);
        skia?.present();
        const shown = skia === null ? body.textContent : skia.commands().filter((/** @type {any[]} */ c) => c[0] === 'text').map((/** @type {any[]} */ c) => c[1]).join(' ');
        assert.ok(shown.includes('inside'), `${what}, ${where}`);
        $dispose(root);
        skia?.close();
        closeWindow(window);
      }
  });
});
