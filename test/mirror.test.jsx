// Right to left, every component is the mirror image of itself left to right:
// each box, side border and corner, and the ink of every glyph that points
// along a row. Each case is laid out in both directions on Skia and compared
// item by item, so an offset written for one physical side shows. What is
// physical by design is not listed: a Slider's track, a chart, a Window's
// place, and code, which reads left to right anywhere. An open panel is laid
// out in the overlay layer, outside the `dir` it is opened under, and takes it.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { $flush, $signal, $read, $write, $task } from 'rrx-core';
import { $active, View, Label, Show, Pending } from 'ren-core';
import {
  Rui, Clock, manualClock, Text, $treeState, Tree, TreeSelect, NavItem, Outline, List, Accordion, Checkbox, Radio, Switch, Chip, TextInput, PasswordInput, NumberInput,
  Select, MultiSelect, Autocomplete, TagInput, Tag, FileInput, FieldGroup, Avatar, Timeline, Stepper, Pagination, Tabs, Table, Shell, Dot, ScrollBox, ScrollRow, Alert, Button, BackIcon,
  ForwardIcon, SegmentedControl, Rating, ChevronIcon, Cascader, Popover, HoverCard, Tooltip, Menu, Modal, Drawer, Dialog, ActionBar, Floater, Pin,
} from 'rui-core';
import { JsonTree, Onboarding, Window } from 'rui-core/more';
import { Calendar, DayStrip, DateInput, DateSelect, TimeInput } from 'rui-core/dates';
import { Editor, $editor } from 'rui-core/editor';
import { Carousel } from 'rui-core/carousel';
import { Notifications, $notifications } from 'rui-core/notifications';
import { LoadBar, $loadBar } from 'rui-core/load-bar';
import { Launcher, $launcher } from 'rui-core/launcher';
import { Dropzone } from 'rui-core/dropzone';
import { Document, render, remoteLayout, serveLayout } from 'ren-canv';
import { PROBES } from '../src/core/shown.js';
import { onDom, onSkia } from './harness.jsx';
import { primitives } from './more-harness.jsx';

const W = 480;
const HIDDEN = 1;
/** The kinds of a drawn Edit and a drawn Action. */
const [EDIT, ACTION] = [4, 5];

/** What to do once the view being opened is built. @type {((ui: any) => void)[]} */
let built = [];

/** A view on Skia under a `dir` that can change. @param {'ltr' | 'rtl'} dir @param {() => any} view */
function open(dir, view) {
  const clock = manualClock();
  /** @type {any} */
  let way;
  const s = onSkia(
    () => {
      way = $signal($active(), dir);
      return (
        <Clock value={clock}>
          <Rui>
            <View dir={() => $read(way)} style={{ width: W, align: 'stretch' }}>
              {view()}
            </View>
          </Rui>
        </Clock>
      );
    },
    { width: W, height: 900 },
  );
  const settle = () => {
    for (const ms of [0, 16, 1000]) {
      if (ms > 0) clock.advance(ms);
      for (let i = 0; i < 2; i++) {
        $flush(s.root);
        s.skia.present();
      }
    }
  };
  settle();
  const acts = built;
  built = [];
  for (const act of acts) act(s);
  if (acts.length > 0) settle();
  return { ...s, settle, turn: (/** @type {'ltr' | 'rtl'} */ to) => ($write(way, to), settle()) };
}

const near = (/** @type {number} */ v) => Math.round(v * 2) / 2;

/** What a view shows on Skia, in tree order: its probes only measure, and stand where they do it best. @param {any} ui */
const shownOf = ui => primitives(ui).filter(i => !PROBES.has(i) && !PROBES.has(i.parent));

/** What an item shows of itself: its box, its side borders, its corners, and the points of its figures where its parent does not clip them (a checkmark is the same in any row, so of a figure drawn once only in `pointers`). @param {any} item @param {boolean} reflect as in a mirror across the page @param {boolean} pointers */
function seen(item, reflect, pointers) {
  const b = item.getBoundingClientRect();
  const st = item.style;
  // A box that is only its border (a dashed line) shows the same whichever side it is on.
  const edges = b.width > 0 && b.width === st.borderLeft ? [] : [st.borderLeft, st.borderRight];
  const corners = [st.radiusTopLeft, st.radiusTopRight, st.radiusBottomRight, st.radiusBottomLeft];
  const out = { x: b.x, w: b.width, edges, corners, ink: /** @type {string[]} */ ([]) };
  const around = item.parent?.style.overflow === HIDDEN ? item.parent.getBoundingClientRect() : null;
  const twice = around !== null && Math.abs(b.width - 2 * around.width) < 0.01;
  const clip = twice ? around : b;
  if (Array.isArray(item.shapes) && (twice || pointers)) {
    const [w, h, turn] = [st.width / 2, st.height / 2, ((st.rotate || 0) * Math.PI) / 180];
    const [mx, my] = [b.x + b.width / 2, b.y + b.height / 2];
    for (const f of item.shapes)
      for (let i = 0; i < (f.points?.length ?? 0); i += 2) {
        const [dx, dy] = [f.points[i] - w, f.points[i + 1] - h];
        const x = mx + dx * Math.cos(turn) - dy * Math.sin(turn);
        const y = my + dx * Math.sin(turn) + dy * Math.cos(turn);
        if (x > clip.x && x < clip.x + clip.width) out.ink.push(`${near(reflect ? W - x : x)},${near(y)}`);
      }
  }
  if (reflect) {
    out.x = W - b.x - b.width;
    edges.reverse();
    out.corners = [corners[1], corners[0], corners[3], corners[2]];
  }
  out.ink.sort();
  return out;
}

/** The cases whose every figure points along the row. */
const POINTERS = /Pagination|calendar|pointer icons/;

/** Fails where `rtl` is not `ltr` in a mirror. @param {any} ltr @param {any} rtl @param {string} what */
function mirrors(ltr, rtl, what) {
  const pointers = POINTERS.test(what);
  const [a, b] = [shownOf(ltr), shownOf(rtl)];
  assert.equal(b.length, a.length, `${what}: the same items`);
  a.forEach((item, i) => {
    const [want, got] = [seen(item, true, pointers), seen(b[i], false, pointers)];
    const label = `${what}: item ${i} (kind ${item.kind}${item.text ? `, "${item.text}"` : ''})`;
    if (want.w > 0) assert.ok(Math.abs(want.x - got.x) <= 1.1, `${label} is at ${got.x}, not ${want.x}`);
    assert.deepEqual(got.edges, want.edges, `${label}: its side borders`);
    assert.deepEqual(got.corners, want.corners, `${label}: its corners`);
    assert.deepEqual(got.ink, want.ink, `${label}: its glyph`);
  });
}

const branches = [{ value: 'a', label: 'aa', children: [{ value: 'b', label: 'bb', children: [{ value: 'c', label: 'cc' }] }] }];
const T = () => <Text>x</Text>;
const slides = () => ['one', 'two', 'three'].map(t => <Carousel.Slide><Text>{t}</Text></Carousel.Slide>);
const tabs = (/** @type {Record<string, any>} */ props) => (
  <Tabs defaultValue="a" orientation="vertical" {...props}>
    <Tabs.List>
      <Tabs.Tab value="a">first</Tabs.Tab>
      <Tabs.Tab value="b">second</Tabs.Tab>
    </Tabs.List>
    <Tabs.Panel value="a">panel</Tabs.Panel>
  </Tabs>
);
const table = () => (
  <Table lines="both">
    <Table.Body>
      <Table.Row>
        <Table.Cell>a</Table.Cell>
        <Table.Cell>bb</Table.Cell>
        <Table.Cell>c</Table.Cell>
      </Table.Row>
    </Table.Body>
  </Table>
);
const shell = () => (
  <View style={{ height: 200 }}>
    <Shell nav={80} side={60} header={30}>
      <Shell.Header>top</Shell.Header>
      <Shell.Nav>nav</Shell.Nav>
      <Shell.Main>main</Shell.Main>
      <Shell.Side>side</Shell.Side>
    </Shell>
  </View>
);

/** @type {Record<string, () => any>} */
const CASES = {
  'Tree, its levels and chevrons': () => {
    const store = $treeState();
    store.expand('a');
    return <Tree data={branches} store={store} />;
  },
  'JsonTree, its levels and chevrons': () => <JsonTree data={{ list: [1, { a: 2 }], deep: { shut: 1 } }} maxDepth={2} defaultExpanded />,
  'NavItem, nested and active': () => (
    <NavItem label="one" start={<T />} description="d" defaultOpen active>
      <NavItem label="two">
        <NavItem label="three" />
      </NavItem>
    </NavItem>
  ),
  Outline: () => <Outline data={[{ label: 'a', level: 1 }, { label: 'b', level: 2 }, { label: 'c', level: 3 }]} />,
  'List, indented and nested': () => (
    <List indented>
      <List.Item>
        one
        <List ordered>
          <List.Item>in</List.Item>
        </List>
      </List.Item>
    </List>
  ),
  'Accordion, its chevron at either end': () =>
    ['start', 'end'].map(at => (
      <Accordion defaultValue="a" chevronAt={at}>
        <Accordion.Item value="a">
          <Accordion.Trigger icon={<T />}>open</Accordion.Trigger>
          <Accordion.Panel>panel</Accordion.Panel>
        </Accordion.Item>
        <Accordion.Item value="b">
          <Accordion.Trigger>shut</Accordion.Trigger>
          <Accordion.Panel>panel</Accordion.Panel>
        </Accordion.Item>
      </Accordion>
    )),
  'Checkbox, Radio, Switch and Chip': () => [
    <Checkbox label="l" description="d" defaultChecked />, <Checkbox label="l" labelAt="start" />, <Radio label="l" value="a" />, <Switch label="off" labels={{ on: 'I', off: 'O' }} />,
    <Switch label="on" labels={{ on: 'I', off: 'O' }} defaultChecked size="lg" />, <Chip defaultChecked>chip</Chip>,
  ],
  'text fields with a section at one end, both or none': () => [
    <TextInput defaultValue="v" />, <TextInput defaultValue="v" start={<T />} />, <TextInput defaultValue="v" end={<T />} />, <TextInput defaultValue="v" start={<T />} end={<T />} />, <PasswordInput defaultValue="v" />, <NumberInput defaultValue={1} />,
  ],
  'choice fields and their tags': () => [
    <Select data={['a']} defaultValue="a" clearable />, <Select data={['a']} start={<T />} />, <MultiSelect data={['a', 'b']} defaultValue={['a', 'b']} />, <Autocomplete data={['a']} defaultValue="a" />, <TagInput defaultValue={['a', 'b']} />,
    <Tag removable>tag</Tag>, <Tag>tag</Tag>, <FileInput placeholder="p" />, <FileInput placeholder="p" start={<T />} />,
  ],
  'date and time fields': () => [<DateInput defaultValue="2025-03-01" clearable />, <TimeInput defaultValue="10:00" />],
  'a calendar and a strip of days, their Back and Forward': () => [<Calendar defaultPeriod="2025-03-01" />, <DayStrip defaultValue="2025-03-01" />],
  'Pagination, its four controls': () => <Pagination total={9} defaultValue={4} edges />,
  'the pointer icons': () => <View style={{ direction: 'row' }}><BackIcon /><ForwardIcon size={20} /></View>,
  FieldGroup: () => <FieldGroup legend="legend"><T /></FieldGroup>,
  'Avatar.Group': () => <Avatar.Group>{['A', 'B', 'C'].map(name => <Avatar name={name} />)}</Avatar.Group>,
  'Timeline, at either end': () => ['start', 'end'].map(align => <Timeline align={align} value={0}><Timeline.Item title="a">x</Timeline.Item><Timeline.Item title="b">y</Timeline.Item></Timeline>),
  'Stepper, across and down': () => ['horizontal', 'vertical'].map(orientation => <Stepper value={1} orientation={orientation}><Stepper.Stage label="a">q</Stepper.Stage><Stepper.Stage label="b" /></Stepper>),
  'vertical Tabs, their list at either end': () => ['line', 'outline', 'pill'].flatMap(variant => [tabs({ variant }), tabs({ variant, listAt: 'end' })]),
  'Table, its column lines': table,
  'Shell, its nav and side': shell,
  'Dot, its anchor and offset': () => [{}, { offset: 4 }, { offset: 4, anchor: { x: 0.25, y: 1 } }, { label: '5' }].map(p => <Dot inline {...p}><View style={{ width: 40, height: 40 }} /></Dot>),
  'ScrollBox, its gutter': () => <ScrollBox gutter h={80}><T /></ScrollBox>,
  'ScrollRow, its control': () => <ScrollRow w={300}><View style={{ width: 900, height: 40, shrink: 0 }}><T /></View></ScrollRow>,
  'Editor, its lists and quotes': () => {
    const store = $editor({ content: '<ul><li>one<ul><li>two</li></ul></li></ul><blockquote>q</blockquote><p>p</p>' });
    return <Editor store={store}><Editor.Content /></Editor>;
  },
  'Alert, Button, SegmentedControl and Rating': () => [<Alert title="t" icon={<T />} closable>x</Alert>, <Button start={<T />}>button</Button>, <SegmentedControl data={['a', 'b']} defaultValue="b" />, <Rating defaultValue={2} />],
  'a TreeSelect and a Cascader': () => [<TreeSelect data={branches} />, <Cascader data={branches} defaultValue={['a', 'b', 'c']} />],
  Carousel: () => <Carousel w={400} h={80} loop={false} defaultValue={1} dots>{slides()}</Carousel>,
};

describe('a component right to left is its own mirror image', () => {
  for (const [what, view] of Object.entries(CASES))
    it(what, () => {
      const [ltr, rtl] = [open('ltr', view), open('rtl', view)];
      mirrors(ltr, rtl, what);
      ltr.dispose();
      rtl.dispose();
    });

  it('ChevronIcon turns as it is told, in any row', () => {
    const at = (/** @type {'ltr' | 'rtl'} */ dir) => {
      const s = open(dir, () => <ChevronIcon rotate={-90} />);
      const turn = primitives(s).find(i => Array.isArray(i.shapes)).style.rotate;
      s.dispose();
      return turn;
    };
    assert.deepEqual([at('ltr'), at('rtl')], [-90, -90]);
  });
});

describe('dir changed under a component', () => {
  /** @type {Record<string, () => any>} */
  const LIVE = {
    'Carousel resting on its second slide': CASES.Carousel,
    'a looping Carousel on its last slide': () => <Carousel w={400} h={80} defaultValue={2}>{slides()}</Carousel>,
    'ScrollRow, its control': CASES['ScrollRow, its control'],
    'a TextInput with a section at its start': () => <TextInput defaultValue="v" start={<T />} />,
    'vertical Tabs': () => tabs({ variant: 'outline' }),
    'Table lines': table,
    Shell: shell,
    'Tree and Pagination': () => [CASES['Tree, its levels and chevrons'](), <Pagination total={9} edges />],
  };
  for (const [what, view] of Object.entries(LIVE))
    it(`${what}: it turns at once, and back`, () => {
      const [live, ltr, rtl] = [open('ltr', view), open('ltr', view), open('rtl', view)];
      live.turn('rtl');
      mirrors(ltr, live, what);
      live.turn('ltr');
      mirrors(rtl, live, `${what}, back`);
      for (const s of [live, ltr, rtl]) s.dispose();
    });
});

/** A row of two parts of different widths: it shows which way it runs. */
const pairOf = () => (
  <View style={{ direction: 'row', gap: 4 }}>
    <View style={{ width: 10, height: 10 }} />
    <View style={{ width: 30, height: 10 }} />
  </View>
);
/** A Popover open at `at`, its panel `w` px wide. @param {string} at @param {Record<string, any>} [props] @param {number} [w] */
const popover = (at, props, w = 160) => (
  <View style={{ padding: [100, 0, 100, 0], align: 'start' }}>
    <Popover defaultOpen at={at} width={w} {...props}>
      <Popover.Trigger><View style={{ width: 80, height: 20 }} /></Popover.Trigger>
      <Popover.Panel>{pairOf()}</Popover.Panel>
    </Popover>
  </View>
);
/** Runs `act` once the view it is in is built (`open`), with what `of` gives there (a store) and the view. @param {{ act: (of: any, ui: any) => void, of?: () => any }} props */
function Then(props) {
  const store = props.of?.();
  built.push(ui => props.act(store, ui));
  return <T />;
}

/** Presses the first Action of a view, as a pointer does. @param {any} ui */
function pressFirst(ui) {
  if (ui.skia === undefined) {
    const at = { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1 };
    const node = ui.nodes('Action')[0];
    for (const type of ['pointerdown', 'pointerup']) node.dispatchEvent(new ui.window.PointerEvent(type, at));
    return;
  }
  const box = primitives(ui).find(i => i.kind === ACTION).getBoundingClientRect();
  ui.skia.press(box.x + box.width / 2, box.y + box.height / 2);
  ui.skia.release(box.x + box.width / 2, box.y + box.height / 2);
}

/** Presses the first Edit of a view with the right button: its menu. @param {any} ui */
function rightPress(ui) {
  const at = { bubbles: true, cancelable: true, button: 2, buttons: 2, pointerId: 1 };
  if (ui.skia === undefined) return void ui.nodes('Edit')[0].dispatchEvent(new ui.window.PointerEvent('pointerdown', at));
  const box = primitives(ui).find(i => i.kind === EDIT).getBoundingClientRect();
  ui.skia.secondary(box.x + box.width / 2, box.y + box.height / 2, { button: 2, buttons: 2 });
}

/** happy-dom lays nothing out: until the returned call, the points of the probes in the page get the places a browser gives them. @param {any} ui */
function probesLaidOut(ui) {
  // The prototype is every window's.
  const proto = ui.window.HTMLElement.prototype;
  const base = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function () {
    const point = (/** @type {any} */ n) => n?.style?.width === '2px' && n.style.height === '2px';
    const probe = !this.isConnected ? null : point(this) ? this.parentElement : point(this.firstElementChild) ? this : null;
    if (probe === null) return base.call(this);
    // A row's children from its start, but for one placed at its left.
    const start = 2 * [...probe.children].indexOf(this);
    const x = this === probe || this.style.position === 'absolute' ? 0 : probe.closest('[dir]').getAttribute('dir') === 'rtl' ? 2 - start : start;
    const [width, height] = this === probe ? [4, 2] : [2, 2];
    return /** @type {any} */ ({ x, y: 0, left: x, top: 0, width, height, right: x + width, bottom: height });
  };
  return () => void (proto.getBoundingClientRect = base);
}

/** Each open over the page, from inside the View whose `dir` it takes. @type {Record<string, () => any>} */
const PANELS = {
  'Popover, aligned to its trigger': () => ['bottom-start', 'bottom', 'top-end'].map(at => popover(at)),
  'Popover with an arrow': () => ['bottom-start', 'top'].map(at => popover(at, { arrow: true })),
  'Popover wider than the room there, slid into it': () => popover('bottom-end', { arrow: true }, 300),
  'Popover in place, slid too': () => popover('bottom-end', { portal: false }, 300),
  HoverCard: () => <HoverCard open at="bottom-start"><HoverCard.Trigger><View style={{ width: 80, height: 20 }} /></HoverCard.Trigger><HoverCard.Panel>{pairOf()}</HoverCard.Panel></HoverCard>,
  Tooltip: () => <Tooltip open at="bottom-start" label={pairOf()}><View style={{ width: 80, height: 20 }} /></Tooltip>,
  'Select and MultiSelect': () => [<Select data={['a', 'bb']} defaultValue="a" defaultOpen />, <MultiSelect data={['a', 'bb']} defaultValue={['a']} defaultOpen />],
  'DateSelect and its calendar': () => [<DateSelect defaultValue="2025-03-01" />, <Then act={(_, ui) => pressFirst(ui)} />],
  Menu: () => (
    <Menu defaultOpen at="bottom-start">
      <Menu.Trigger><Button>open</Button></Menu.Trigger>
      <Menu.Panel>
        <Menu.Item start={<T />} end={<T />}>item</Menu.Item>
        <Menu.Label>label</Menu.Label>
      </Menu.Panel>
    </Menu>
  ),
  Modal: () => <Modal defaultOpen title="title" size={300}>{pairOf()}</Modal>,
  'a Popover open in a Modal': () => <Modal defaultOpen title="title" size={300}>{popover('bottom-start')}</Modal>,
  'Drawer, from either end': () => ['start', 'end'].map(at => <Drawer defaultOpen at={at} title="title" size={200}>{pairOf()}</Drawer>),
  'Drawer in place': () => <View style={{ height: 300 }}><Drawer defaultOpen portal={false} title="title" size={200}>{pairOf()}</Drawer></View>,
  Dialog: () => <Dialog defaultOpen at={{ top: 20, left: 40 }} size={W - 80} closable>{pairOf()}</Dialog>,
  ActionBar: () => <ActionBar defaultOpen>{pairOf()}<ActionBar.Close /></ActionBar>,
  Floater: () => <Floater defaultPosition={{ top: 20, left: 40 }} w={W - 80}>{pairOf()}</Floater>,
  Window: () => <Window portal title="title" defaultPosition={{ x: 40, y: 20 }} defaultSize={{ width: W - 80, height: 200 }} resizable={false}>{pairOf()}</Window>,
  Notifications: () => ['top-start', 'bottom-end'].map(at => <Notifications at={at} timeout={false}><Then of={$notifications} act={n => n.show({ title: 'title', message: 'message' })} /></Notifications>),
  LoadBar: () => <LoadBar><Then of={$loadBar} act={b => b.to(40)} /></LoadBar>,
  Launcher: () => <Launcher actions={[{ id: 'a', label: 'action', start: <T />, hint: 'hint' }]}><Then of={$launcher} act={l => l.open()} /></Launcher>,
  Pin: () => <Pin at={{ top: 0, left: 0, right: 0 }}>{pairOf()}</Pin>,
  "a field's own menu, at the pointer": () => [<TextInput defaultValue="v" editMenu="app" />, <Then act={(_, ui) => rightPress(ui)} />],
};

/** What a browser alone opens: files dragged over the page show it. @type {Record<string, () => any>} */
const DRAGGED = {
  'Dropzone.Screen': () => [<Dropzone.Screen><Text>drop</Text></Dropzone.Screen>, <Then act={(_, ui) => ui.document.dispatchEvent(new ui.window.Event('dragenter'))} />],
};

describe('an open panel takes the dir it is opened under', () => {
  for (const [what, view] of Object.entries(PANELS))
    it(what, () => {
      const [ltr, rtl] = [open('ltr', view), open('rtl', view)];
      mirrors(ltr, rtl, what);
      ltr.dispose();
      rtl.dispose();
    });

  for (const what of ['Popover, aligned to its trigger', 'Popover with an arrow', 'Select and MultiSelect', 'Menu', 'Modal', 'Drawer, from either end', 'ActionBar'])
    it(`${what}: it turns at once while open, and back`, () => {
      const [live, ltr, rtl] = [open('ltr', PANELS[what]), open('ltr', PANELS[what]), open('rtl', PANELS[what])];
      live.turn('rtl');
      mirrors(ltr, live, what);
      live.turn('ltr');
      mirrors(rtl, live, `${what}, back`);
      for (const s of [live, ltr, rtl]) s.dispose();
    });

  it('on the DOM all of it reads that way, whichever way the page does: no dir of its own until the layout says, then the one it is opened under', () => {
    for (const [what, view] of Object.entries({ ...PANELS, ...DRAGGED }))
    for (const way of ['rtl', 'ltr']) {
      const clock = manualClock();
      const ui = onDom(() => <Clock value={clock}><Rui><View dir={way} style={{ width: W }}>{view()}</View></Rui></Clock>);
      ui.document.documentElement.dir = way === 'rtl' ? 'ltr' : 'rtl';
      const settle = () => {
        $flush(ui.root);
        ui.report();
        clock.advance(1000);
        $flush(ui.root);
      };
      settle();
      const acts = built;
      built = [];
      for (const act of acts) act(ui);
      settle();
      const all = () => [...ui.document.body.querySelectorAll('[data-ren]')];
      assert.ok(all().every(n => [way, null].includes(n.getAttribute('dir'))), `${what}: no other dir`);
      const done = probesLaidOut(ui);
      settle();
      done();
      const texts = all().filter(n => ['Label', 'Action', 'Edit'].includes(n.getAttribute('data-ren')));
      const out = texts.filter(n => n.closest('[dir]')?.getAttribute('dir') !== way);
      assert.deepEqual(out.map(n => n.textContent), [], `${what}: every text and control under dir="${way}"`);
      if (what in DRAGGED) assert.ok(texts.length > 0, `${what}: shown`);
      ui.dispose();
    }
  });

  it("a Drawer whose content waits for its data opens with it, at its end of the page's rows", () => {
    for (const [at, edge] of [['start', 'right'], ['end', 'left']]) {
      const clock = manualClock();
      /** @type {any} */
      let open;
      /** @type {(answer: any) => void} */
      let answer = () => {};
      const ui = onDom(() => {
        const R = $active();
        open = $signal(R, false);
        const data = $task(R, () => 1, (_, complete) => void (answer = complete));
        return (
          <Clock value={clock}>
            <Rui>
              <Pending fallback={<Text>loading</Text>}>
                <Drawer open={() => $read(open)} at={at} title="title"><Label text={() => $read(data)} /></Drawer>
              </Pending>
            </Rui>
          </Clock>
        );
      });
      ui.document.documentElement.dir = 'rtl';
      const done = probesLaidOut(ui);
      const settle = () => {
        for (let i = 0; i < 2; i++) {
          $flush(ui.root);
          ui.report();
          clock.advance(1000);
        }
        $flush(ui.root);
      };
      /** The edges its box is placed against, along the row. */
      const edges = () => ['left', 'right'].filter(side => ui.document.querySelector('[role="dialog"]').parentElement.style[side] === '0px');
      settle();
      $write(open, true);
      settle();
      assert.equal(ui.document.querySelector('[role="dialog"]'), null, `${at}: the page as it was while it waits`);
      answer({ ok: true, value: 'data' });
      // Laid out once, as before its first paint.
      $flush(ui.root);
      ui.report();
      assert.deepEqual([edges(), ui.document.body.textContent.includes('data')], [[edge], true], `${at}: as it opens`);
      settle();
      assert.deepEqual([edges(), ui.document.body.textContent.includes('data')], [[edge], true], `${at}: with its data`);
      done();
      ui.dispose();
    }
  });

  it("a tour's card starts where its spot does, within the page", () => {
    for (const lead of [120, 340, 0]) {
      const place = (/** @type {'ltr' | 'rtl'} */ dir) => {
        const s = open(dir, () => (
          <Onboarding started steps={[{ spot: 'a', title: 'title', content: 'content' }]} cardWidth={200}>
            <View style={{ direction: 'row', height: 300 }}>
              <View style={{ width: lead }} />
              <Onboarding.Spot id="a"><View style={{ width: 80, height: 20 }} /></Onboarding.Spot>
            </View>
          </Onboarding>
        ));
        // Its title and content, and the card that holds them.
        const held = primitives(s).filter(i => i.text === 'title' || i.text === 'content');
        const boxes = [held[0].parent, ...held].map(i => i.getBoundingClientRect());
        s.dispose();
        return boxes;
      };
      const [ltr, rtl] = [place('ltr'), place('rtl')];
      assert.equal(ltr[0].width, 200, 'the card');
      ltr.forEach((a, i) => assert.ok(Math.abs(rtl[i].x - (W - a.x - a.width)) < 1, `the spot ${lead} px from the start: part ${i} at ${rtl[i].x}, not ${W - a.x - a.width}`));
    }
  });

  it('Tooltip.Follow stays at the pointer in every frame as the canvas changes width, its layout in a worker', { timeout: 30000 }, async t => {
    for (const [dir, at] of /** @type {['ltr' | 'rtl', string][]} */ ([['rtl', 'bottom-end'], ['rtl', 'bottom'], ['ltr', 'left'], ['ltr', 'bottom-end']])) {
      const channel = new MessageChannel();
      const stop = serveLayout(channel.port2);
      const layout = remoteLayout(channel.port1);
      const font = { width: (/** @type {string} */ text, /** @type {number} */ size) => (text.length * size) / 2, metrics: (/** @type {number} */ size) => ({ ascent: size * 0.8, descent: size * 0.2 }), close() {} };
      const doc = /** @type {any} */ (new Document(font, { width: W, height: 300, layout }));
      const close = render(() => <Clock value={manualClock()}><Rui><View dir={dir}><Tooltip.Follow at={at} label="tip" offset={0}><View style={{ width: W, height: 200 }} /></Tooltip.Follow></View></Rui></Clock>, doc);
      let done = () => {
        close();
        doc.close();
        layout.close();
        stop();
        channel.port1.close();
      };
      t.after(() => done());
      /** The tip's edges along the row in each frame painted. @type {number[][]} */
      const frames = [];
      const settled = async () => {
        while (doc.boxes.engine.busy || doc.damage) await new Promise(resolve => (doc.framed = resolve));
      };
      const tip = () => primitives({ skia: { present() {}, root: doc.overlay } }).findLast(i => i.get?.('role') === 'tooltip');
      await settled();
      const x = dir === 'rtl' ? W - 60 : 60;
      doc.move(x, 50);
      await settled();
      for (const width of [300, W]) {
        doc.resize(width, 300);
        doc.present();
        while (doc.boxes.engine.busy || doc.damage) {
          await new Promise(resolve => (doc.framed = resolve));
          const b = tip()?.getBoundingClientRect();
          if (b != null) frames.push([b.x, b.x + b.width]);
        }
      }
      const edge = (/** @type {number[]} */ [a, b]) => (at === 'bottom' ? (a + b) / 2 : at === 'left' || dir === 'rtl' ? b : a);
      assert.ok(frames.length >= 2, 'painted at each width');
      for (const f of frames) assert.ok(Math.abs(edge(f) - x) <= 1, `${dir} ${at}: ${f} in one of ${JSON.stringify(frames)}, the pointer at ${x}`);
      done();
      done = () => {};
    }
  });

  it('Tooltip.Follow reaches toward the end of its row from the pointer, and wraps in the room there', () => {
    /** @type {Record<string, () => any>} */
    const LABELS = { 'a word': () => 'tip', 'a row': pairOf, 'a text that wraps': () => <Text size="xs">A label of more than one line beside a pointer near either end of the page, and of one in none of them at all.</Text> };
    for (const [label, of] of Object.entries(LABELS))
      for (const at of [undefined, 'bottom-start', 'top-end', 'bottom', 'left', 'left-start', 'right-end'])
        for (const from of [40, W / 2, W - 40]) {
          const what = `${label}, ${at ?? 'bottom-end'}, the pointer ${from} px from the start`;
          // A side is where it says; what goes along the row turns with it.
          const beside = at !== undefined && /^(left|right)/.test(at);
          const place = (/** @type {'ltr' | 'rtl'} */ dir) => {
            const s = open(dir, () => <Tooltip.Follow at={at} label={of()}><View style={{ width: W, height: 300 }} /></Tooltip.Follow>);
            s.skia.move(beside || dir === 'ltr' ? from : W - from, 150);
            s.settle();
            const tip = s.skia.overlay.last.first;
            const boxes = [tip, ...(label === 'a row' ? [tip.first.first, tip.first.last] : [])].map(i => i.getBoundingClientRect());
            s.dispose();
            return boxes;
          };
          const [[a, ...held], [b, ...turned]] = [place('ltr'), place('rtl')];
          const x = beside ? a.x : W - a.x - a.width;
          assert.ok(Math.abs(b.x - x) < 1 && Math.abs(b.width - a.width) < 1, `${what}: ${b.width} px wide at ${b.x}, not ${a.width} at ${x}`);
          assert.ok(Math.abs(b.y - a.y) < 1 && Math.abs(b.height - a.height) < 1, `${what}: ${b.height} px high at ${b.y}, not ${a.height} at ${a.y}`);
          held.forEach((h, i) => assert.ok(Math.abs(turned[i].x - b.x - (a.x + a.width - h.x - h.width)) < 1, `${what}: part ${i} is not in a mirror`));
        }
  });
});

// A write from outside the view (a timer, an answer, a store's method) runs with no view being built: what a
// component listens to must be asked for as it is built, never from an effect such a write runs.
describe('shown later, by code outside the view', () => {
  for (const [what, view] of Object.entries({ ...CASES, ...PANELS }))
    it(what, () => {
      for (const on of [onDom, onSkia]) {
        /** @type {any} */
        let shown;
        const clock = manualClock();
        const ui = on(() => {
          shown = $signal($active(), false);
          return <Clock value={clock}><Rui><View style={{ width: W }}><Show when={() => $read(shown)}>{() => view()}</Show></View></Rui></Clock>;
        });
        const settle = () => {
          $flush(ui.root);
          clock.advance(1000);
          $flush(ui.root);
        };
        settle();
        const before = ui.text();
        $write(shown, true);
        settle();
        const acts = built;
        built = [];
        for (const act of acts) act(ui);
        settle();
        assert.equal(before, '', 'nothing before');
        ui.dispose();
      }
    });
});
