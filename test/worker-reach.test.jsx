// What a component measures, drags and moves the focus to, in a view served
// from a worker: on a canvas laid out for real, each run of the pointer and
// the keys paints, tells and focuses what it does in direct mode.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { View, Label, Scroll, $active } from 'ren-core';
import { $signal, $read, $write } from 'rrx-core';
import {
  Rui, Clock, manualClock, SegmentedControl, Button, Text, Slider, RangeSlider, AngleSlider, HueSlider, ColorPicker, ColorInput, Rating, Panes,
  Tabs, Tree, Menu, Menubar, Modal, Drawer, Select, Autocomplete, Combobox, $combobox, NumberInput, MaskInput, Popover, Tooltip,
  ScrollRow, OverflowList, Floater, Pagination, TextInput, Accordion,
} from 'rui-core';
import { ContextMenu, Sortable, Compare, Window as Pane, Gantt, JsonTree } from 'rui-core/more';
import { DatePanel, TimeInput, DateInput } from 'rui-core/dates';
import { Launcher, $launcher } from 'rui-core/launcher';
import { Carousel } from 'rui-core/carousel';
import { Dropzone } from 'rui-core/dropzone';
import { Editor } from 'rui-core/editor';
import { $move } from 'rui-core/hooks';
import { same } from './worker-harness.jsx';

/** The clock of each run, by what it told. @type {WeakMap<string[], ReturnType<typeof manualClock>>} */
const clocks = new WeakMap();

/** @typedef {[string, ...any[]]} Step what the canvas is sent: ['press', x, y], ['move', x, y], ['release', x, y], ['key', 'ArrowDown'], ['type', 'a'], ['wheel', x, y, dy] */

/**
 * Runs the steps in both modes; what is painted, told and focused after
 * each is the same, and returned.
 * @param {any} t @param {(log: string[]) => any} view @param {Step[]} steps
 * @returns {Promise<{ log: string, focused: string, painted: string[] }[]>}
 */
const alike = (t, view, steps) =>
  same(t, 'Skia', log => {
    const clock = manualClock();
    clocks.set(log, clock);
    return () => <Clock value={clock}><Rui motion={false}><View style={{ padding: 20, align: 'start', width: 480, height: 420 }}>{view(log)}</View></Rui></Clock>;
  }, async (ui, log) => {
    /** Two frames: the focus once laid out, and what a first one of a dialog finds nothing in. */
    const frames = async () => {
      for (let i = 0; i < 2; i++) {
        clocks.get(log)?.advance(16);
        await ui.settle();
      }
    };
    await frames();
    const seen = [{ log: log.splice(0).join(), focused: ui.focused(), painted: ui.painted() }];
    for (const [what, ...args] of steps) {
      await ui.send(what, ...args);
      await frames();
      seen.push({ log: log.splice(0).join(), focused: ui.focused(), painted: ui.painted() });
    }
    return seen;
  });

/** A press and its release. @param {number} x @param {number} y @returns {Step[]} */
const tap = (x, y) => [['press', x, y], ['release', x, y]];
/** A drag from a point through others. @param {number[]} from @param {number[][]} to @returns {Step[]} */
const drag = ([x, y], ...to) => [['press', x, y], .../** @type {Step[]} */ (to.map(p => ['move', ...p])), ['release', ...to[to.length - 1]]];
/** @param {string[]} names @returns {Step[]} */
const keys = (...names) => names.map(k => ['key', k]);
const told = (/** @type {any[]} */ seen) => seen.map(s => s.log).filter(s => s !== '');

describe('a press and a drag in a worker', { concurrency: false }, () => {
  /** Each with where it is pressed, where the drag leaves it to, and what it says of it. @type {Record<string, [(say: (v: any) => void) => any, Step[]]>} */
  const PARTS = {
    Slider: [say => <View style={{ width: 300 }}><Slider aria-label="S" onChange={say} onCommit={v => say(`end ${v}`)} /></View>, drag([200, 30], [250, 300], [40, 5])],
    'Slider with marks': [say => <View style={{ width: 300 }}><Slider aria-label="S" snap marks={[{ value: 0 }, { value: 40 }, { value: 100, label: 'All' }]} onChange={say} /></View>, drag([200, 30], [320, 300])],
    RangeSlider: [say => <View style={{ width: 300 }}><RangeSlider aria-label="R" defaultValue={[20, 60]} onChange={say} /></View>, [...drag([60, 30], [90, 200]), ...drag([300, 30], [250, 200])]],
    AngleSlider: [say => <AngleSlider aria-label="A" onChange={say} />, drag([22, 40], [200, 60])],
    HueSlider: [say => <View style={{ width: 300 }}><HueSlider aria-label="H" onChange={(/** @type {any} */ v) => say(Math.round(v))} /></View>, drag([120, 26], [220, 300])],
    ColorPicker: [say => <ColorPicker aria-label="C" onChange={say} />, drag([60, 60], [130, 90])],
    Rating: [say => <Rating aria-label="Stars" onChange={say} />, [['move', 90, 30], ...tap(90, 30)]],
    'the wrapped text of an Editor': [() => <View style={{ width: 150 }}><Editor content="<p>Hello brave world</p><p>Second line</p>"><Editor.Content aria-label="Document" /></Editor></View>, [...tap(80, 45), ['type', '*']]],
    'TextInput beside its text': [say => <TextInput w={200} defaultValue="abc" start={<Text>x</Text>} onChange={say} />, [...tap(213, 38), ['type', 'd'], ...tap(60, 38), ['type', 'e']]],
    Compare: [say => <View style={{ width: 300 }}><Compare before={<Text>B</Text>} after={<Text>A</Text>} onChange={(/** @type {any} */ v) => say(Math.round(v))} /></View>, drag([170, 100], [260, 380])],
    Panes: [say => <View style={{ width: 400, height: 200 }}><Panes onCommit={say}><Panes.Pane><Text>One</Text></Panes.Pane><Panes.Pane><Text>Two</Text></Panes.Pane></Panes></View>, drag([224, 40], [260, 300], [300, 380])],
    Floater: [say => <Floater defaultPosition={{ top: 100, left: 100 }} onPositionChange={(/** @type {any} */ p) => say(`${p.left} ${p.top}`)}><Text>Inside</Text></Floater>, [...drag([105, 105], [200, 200], [900, 900]), ...drag([420, 390], [300, 300])]],
    "a Floater's grip": [say => <Floater defaultPosition={{ top: 100, left: 100 }} width={100} onSizeChange={(/** @type {any} */ p) => say(`${p.width} ${p.height}`)}><Text>Inside</Text><Floater.Grip /></Floater>, []],
    Window: [() => <Pane title="Files" defaultPosition={{ x: 10, y: 10 }}><Text>Inside</Text></Pane>, drag([60, 45], [120, 90], [160, 140])],
    Gantt: [say => <Gantt tasks={[{ id: 'a', name: 'Plan', start: '2026-03-02', end: '2026-03-06' }]} onTaskChange={(/** @type {any} */ b) => say(`${b.start} ${b.end}`)} />, drag([230, 80], [290, 200])],
    Sortable: [say => <Sortable defaultValue={['One', 'Two', 'Three']} onChange={(/** @type {any} */ v) => say(v.join('-'))}>{(/** @type {any} */ item) => <Sortable.Item><View style={{ direction: 'row', height: 40 }}><Sortable.Handle /><Label text={item} /></View></Sortable.Item>}</Sortable>, drag([34, 34], [34, 60], [200, 134])],
    'Sortable down the page': [say => <View style={{ padding: [120, 0, 0, 0] }}><Sortable defaultValue={['One', 'Two', 'Three']} onChange={(/** @type {any} */ v) => say(v.join('-'))}>{(/** @type {any} */ item) => <Sortable.Item><View style={{ direction: 'row', height: 40 }}><Sortable.Handle /><Label text={item} /></View></Sortable.Item>}</Sortable></View>, drag([34, 154], [34, 180], [40, 215])],
  };
  for (const [what, [view, steps]] of Object.entries(PARTS))
    if (steps.length > 0)
      it(`${what} says where the pointer is, out of its box too`, { timeout: 30000 }, async t => {
        const seen = await alike(t, log => view(v => log.push(String(v))), steps);
        assert.ok(told(seen).length > 0 || new Set(seen.map(s => s.painted.join())).size > 1, 'it answered');
      });

  it('$move follows the pointer over what it was put on', { timeout: 30000 }, async t => {
    const seen = await alike(t, log => {
      const pad = $move((/** @type {any} */ p) => void log.push(`${Math.round(p.x * 100)} ${Math.round(p.y * 100)}`));
      return <View {...pad.props} style={{ width: 200, height: 100 }} />;
    }, drag([70, 70], [120, 300], [400, 45]));
    assert.ok(told(seen).length >= 2);
  });

  it('a context menu opens at the pointer, by a held touch too', { timeout: 30000 }, async t => {
    const region = (/** @type {any} */ log, props = {}) => (
      <View style={{ padding: [60, 0, 0, 90] }}>
        <ContextMenu {...props} hold={1} popover={{ motion: { duration: 0 } }} style={{ width: 200, height: 150 }} menu={<Menu.Item>Copy</Menu.Item>} onOpenChange={(/** @type {boolean} */ v, /** @type {any} */ p) => log.push(`${v} ${p?.x} ${p?.y}`)}><Text>Region</Text></ContextMenu>
      </View>
    );
    const seen = await alike(t, log => region(log), [['secondary', 200, 150, { button: 2, buttons: 2 }]]);
    assert.deepEqual(told(seen), ['true 90 70']);
    assert.ok(seen[1].painted.some(p => p.startsWith('Copy ')));
  });
});

describe('the focus in a worker', { concurrency: false }, () => {
  const item = (/** @type {string[]} */ log, /** @type {string} */ name) => <Menu.Item onPress={() => log.push(name)}>{name}</Menu.Item>;
  /** @type {Record<string, [(log: string[]) => any, Step[], string?]>} */
  const WALKS = {
    Menu: [log => <Menu motion={{ duration: 0 }}><Menu.Trigger><Button>Open</Button></Menu.Trigger><Menu.Panel>{item(log, 'One')}{item(log, 'Two')}<Menu.Branch label="More">{item(log, 'Deep')}</Menu.Branch></Menu.Panel></Menu>, [...tap(40, 30), ...keys('Escape', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Home', 'Enter')], 'One'],
    Menubar: [log => <Menubar><Menubar.Menu motion={{ duration: 0 }}><Menubar.Trigger>File</Menubar.Trigger><Menubar.Panel>{item(log, 'Save')}</Menubar.Panel></Menubar.Menu><Menubar.Menu motion={{ duration: 0 }}><Menubar.Trigger>Edit</Menubar.Trigger><Menubar.Panel>{item(log, 'Undo')}</Menubar.Panel></Menubar.Menu></Menubar>, [...tap(40, 30), ...keys('Escape', 'ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Enter')], 'Undo'],
    Tabs: [log => <Tabs defaultValue="a" onChange={(/** @type {any} */ v) => log.push(v)}><Tabs.List><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b">Second</Tabs.Tab><Tabs.Tab value="c">Third</Tabs.Tab></Tabs.List></Tabs>, [...tap(40, 40), ...keys('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'Home')], 'b'],
    'Tabs right to left': [log => <View dir="rtl" style={{ width: 300 }}><Tabs defaultValue="a" onChange={(/** @type {any} */ v) => log.push(v)}><Tabs.List><Tabs.Tab value="a">First</Tabs.Tab><Tabs.Tab value="b">Second</Tabs.Tab><Tabs.Tab value="c">Third</Tabs.Tab></Tabs.List></Tabs></View>, [...tap(300, 40), ...keys('ArrowLeft', 'ArrowLeft', 'ArrowRight')], 'b'],
    Tree: [() => <Tree data={[{ value: 'src', label: 'src', children: [{ value: 'a', label: 'a.js' }, { value: 'b', label: 'b.js' }] }, { value: 'x', label: 'x.js' }]} />, [...tap(60, 32), ...keys('ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowLeft', 'End')]],
    DatePanel: [log => <DatePanel defaultPeriod="2026-03-01" onChange={(/** @type {any} */ v) => log.push(String(v))} />, [...tap(130, 150), ...keys('ArrowRight', 'ArrowDown', 'Home', 'PageDown', 'Enter')]],
    TimeInput: [log => <TimeInput w={150} aria-label="T" onChange={(/** @type {any} */ v) => log.push(String(v))} />, [...tap(40, 40), ...keys('ArrowUp', 'ArrowRight', 'ArrowUp', '3')]],
    SegmentedControl: [log => <SegmentedControl data={['One', 'Two', 'Three']} onChange={(/** @type {any} */ v) => log.push(v)} />, [...tap(40, 36), ...keys('ArrowRight', 'ArrowRight', 'ArrowLeft')]],
    Pagination: [log => <Pagination total={5} onChange={(/** @type {any} */ v) => log.push(String(v))} />, [...tap(80, 36), ...keys('ArrowRight', 'End')]],
    JsonTree: [() => <JsonTree data={{ a: { b: 1 }, c: 2 }} />, [...tap(40, 32), ...keys('ArrowLeft', 'ArrowRight')]],
    Slider: [log => <View style={{ width: 300 }}><Slider aria-label="S" onChange={(/** @type {any} */ v) => log.push(String(v))} /></View>, [...tap(200, 30), ...keys('ArrowRight', 'ArrowDown', 'Home')], '0'],
    Accordion: [() => <Accordion><Accordion.Item value="a"><Accordion.Trigger>One</Accordion.Trigger><Accordion.Panel><Text>Text</Text></Accordion.Panel></Accordion.Item></Accordion>, [...tap(60, 40), ...keys('Enter', ' ')]],
    Launcher: [log => { const store = $launcher(); return <><Button onPress={store.open}>Find</Button><Launcher store={store} actions={['Home', 'Mail'].map(id => ({ id, label: id, onPress: () => log.push(id) }))} motion={{ duration: 0 }} /></>; }, [...tap(40, 30), ...keys('ArrowDown', 'ArrowDown', 'Enter')], 'Mail'],
    NumberInput: [log => <NumberInput w={150} aria-label="N" defaultValue={5} onChange={(/** @type {any} */ v) => log.push(String(v))} />, [...tap(60, 40), ...keys('ArrowUp', 'ArrowUp', 'ArrowDown'), ['type', '7']]],
    MaskInput: [log => <MaskInput w={200} aria-label="M" mask="(99) 999" onChange={(/** @type {any} */ v) => log.push(String(v))} />, [...tap(60, 40), ['type', '1'], ['type', '2'], ['type', '3'], ...keys('ArrowLeft', 'Backspace')]],
    'a dialog': [log => { const open = $signal($active(), false); return <><Button onPress={() => $write(open, true)}>Ask</Button><Modal open={() => $read(open)} onOpenChange={(/** @type {boolean} */ v) => (log.push(String(v)), $write(open, v))} motion={{ duration: 0 }} title="Title"><TextInput placeholder="Name" /></Modal></>; }, [...tap(40, 30), ...keys('Tab', 'Tab', 'Escape', 'Enter', 'Escape')], 'false'],
    'a drawer': [log => { const open = $signal($active(), false); return <><Button onPress={() => $write(open, true)}>Ask</Button><Drawer open={() => $read(open)} onOpenChange={(/** @type {boolean} */ v) => (log.push(String(v)), $write(open, v))} motion={{ duration: 0 }}><Text>Alone</Text></Drawer></>; }, [...tap(40, 30), ...keys('Escape')], 'false'],
    'a trapping panel': [() => <Popover trap motion={{ duration: 0 }}><Popover.Trigger><Button>Open</Button></Popover.Trigger><Popover.Panel><Button>In</Button></Popover.Panel></Popover>, [...tap(40, 30), ...keys('Escape')]],
    "a combobox's button": [log => { const store = $combobox({ onOpenChange: (/** @type {boolean} */ v) => log.push(String(v)) }); return <Combobox store={store}><Combobox.Trigger kind="button"><Button onPress={store.toggle}>Open</Button></Combobox.Trigger><Combobox.Panel><Combobox.List><Combobox.Option value="a">A</Combobox.Option></Combobox.List></Combobox.Panel></Combobox>; }, [...tap(40, 30), ...keys('Enter', ' ', 'Escape', 'ArrowDown')], 'true'],
    "a field's box": [log => <Autocomplete w={150} placeholder="Open" start={<Text>@</Text>} data={[]} onOpenChange={(/** @type {boolean} */ v) => log.push(String(v))} />, [...tap(32, 40), ...tap(32, 40), ['type', 'a']], 'true'],
    ColorInput: [log => <ColorInput w={150} aria-label="C" typing={false} onChange={(/** @type {any} */ v) => log.push(String(v))} />, [...tap(80, 40), ...keys('Escape', 'Enter', 'Escape', ' ')]],
    DateInput: [log => <DateInput w={200} aria-label="D" defaultValue="2026-03-17" onChange={(/** @type {any} */ v) => log.push(String(v))} />, [...tap(80, 40), ...keys('Escape', 'ArrowDown')]],
    Select: [log => <Select w={150} placeholder="Open" data={['One', 'Two']} onChange={(/** @type {any} */ v) => log.push(String(v))} />, [...tap(60, 40), ...keys('ArrowDown', 'ArrowDown', 'Enter', ' ')]],
  };
  for (const [what, [view, steps, first]] of Object.entries(WALKS))
    it(`${what}: goes where its keys and presses take it`, { timeout: 30000 }, async t => {
      const seen = await alike(t, view, steps);
      if (first !== undefined) assert.ok(told(seen).join().split(',').includes(first), told(seen).join());
    });
});

describe('what a worker lays out by what it measures', { concurrency: false }, () => {
  it('a panel of a field in a dialog is as high as its options, past the dialog', { timeout: 30000 }, async t => {
    const seen = await alike(t, () => <Modal defaultOpen size={260} motion={{ duration: 0 }}><Select w={150} placeholder="Pick" data={['One', 'Two', 'Three', 'Four', 'Five']} /></Modal>, tap(200, 165));
    assert.ok(seen.at(-1)?.painted.some(p => p.startsWith('Five ')), seen.at(-1)?.painted.join('|'));
  });
  /** @type {Record<string, [(log: string[]) => any, Step[]]>} */
  const LAID = {
    'a list cut to its room': [() => <View style={{ width: 160 }}><OverflowList data={['One', 'Two', 'Three', 'Four', 'Five', 'Six']}>{(/** @type {any} */ x) => <Label text={x} />}</OverflowList></View>, []],
    'a row that scrolls': [() => <View style={{ width: 200 }}><ScrollRow><View style={{ direction: 'row' }}>{Array.from({ length: 12 }, (_, i) => <View style={{ width: 60, shrink: 0 }}><Text>{`n${i}`}</Text></View>)}</View></ScrollRow></View>, [['move', 100, 30], ['wheel', 100, 30, 80], ['wheel', 100, 30, 80]]],
    'a tooltip': [() => <View style={{ padding: 60 }}><Tooltip label="Told" openDelay={0} motion={{ duration: 0 }}><Button>Over</Button></Tooltip></View>, [['move', 100, 95]]],
    'a carousel': [() => <View style={{ width: 300 }}><Carousel slides={['A', 'B', 'C'].map(x => <Text>{x}</Text>)} /></View>, [...drag([200, 60], [150, 60], [60, 60])]],
  };
  for (const [what, [view, steps]] of Object.entries(LAID))
    it(what, { timeout: 30000 }, async t => void (await alike(t, view, steps)));
});

describe('a ScrollRow kept on what is chosen in it, in a worker', { concurrency: false }, () => {
  it('goes to it from where the strip lies, resized on its way and once there', { timeout: 30000 }, async t => {
    /** Frames enough for a move. */
    const rest = Array.from({ length: 12 }, (_, i) => /** @type {Step} */ (['move', 200 + i, 300]));
    const seen = await alike(t, log => {
      const chosen = $signal($active(), 9);
      /** @type {any[]} */
      const nodes = [];
      return (
        <View style={{ width: 300 }}>
          <ScrollRow bars={false} inView={() => nodes[$read(chosen)]}>
            {Array.from({ length: 14 }, (_, i) => (
              <Button size="sm" ref={(/** @type {any} */ n) => (nodes[i] = n)} style={() => ({ fontWeight: $read(chosen) === i ? 700 : 400, padding: [0, $read(chosen) === i ? 14 : 10] })} onPress={() => (log.push(String(i)), $write(chosen, i))}>{`Tag ${i}`}</Button>
            ))}
          </ScrollRow>
        </View>
      );
    }, [...tap(30, 34), ...rest, ...tap(55, 34), ...rest, ...tap(285, 34), ...rest]);
    assert.ok(told(seen).length > 0, 'one was chosen');
    assert.ok(new Set(seen.map(s => s.painted.join())).size > 4, 'it moved');
  });
});

describe('the way of the rows in a worker', { concurrency: false }, () => {
  it('is that of the page, and turns with it: a panel, a field and a drag', { timeout: 30000 }, async t => {
    /** @type {any[]} */
    const turns = [];
    const seen = await alike(t, log => {
      const dir = $signal($active(), /** @type {'ltr' | 'rtl'} */ ('rtl'));
      turns.push(dir);
      return (
        <View dir={() => $read(dir)} style={{ width: 400, gap: 10 }}>
          <Button onPress={() => $write(dir, 'ltr')}>Turn</Button>
          <TextInput w={200} start={<Text>x</Text>} defaultValue="v" />
          <Rating aria-label="Stars" onChange={(/** @type {any} */ v) => log.push(String(v))} />
          <Popover at="bottom-start" motion={{ duration: 0 }}><Popover.Trigger><View style={{ width: 200 }}><Button>Open</Button></View></Popover.Trigger><Popover.Panel><Text>Inside</Text></Popover.Panel></Popover>
        </View>
      );
    }, [...tap(408, 112), ...tap(400, 148), ...keys('Escape'), ...tap(400, 30), ...tap(32, 112), ...tap(40, 148)]);
    const at = seen.map(s => s.painted.find(p => p.startsWith('Inside '))).filter(p => p !== undefined);
    assert.equal(new Set(at).size, 2, 'the panel at the start of the row, right to left and then left to right');
    assert.equal(told(seen)[0], told(seen).at(-1), 'the first star, from the right and from the left');
    assert.equal(turns.length, 2);
  });
});

describe('the wheel over a ScrollRow in a worker', { concurrency: false }, () => {
  it('turns the strip and, past its ends, the page', { timeout: 30000 }, async t => {
    const seen = await alike(t, () => (
      <Scroll style={{ height: 120 }}>
        <Text>Top</Text>
        <ScrollRow w={200}>{Array.from({ length: 12 }, (_, i) => <Text>{`item ${i}`}</Text>)}</ScrollRow>
        <View style={{ height: 600, shrink: 0 }} />
      </Scroll>
    ), [...[60, 60, 5000, 40, -40, -9000, -20].map(dy => ['wheel', 60, 50, dy])]);
    const tops = seen.map(s => s.painted.find(p => p.startsWith('Top '))?.split(',')[1] ?? 'off');
    assert.ok(new Set(tops).size > 1, 'the page scrolls past an end');
    assert.equal(tops[0], tops[1], 'the strip alone within them');
  });
});

describe('files over a Dropzone in a worker', { concurrency: false }, () => {
  it('say what they are before the drop, and are taken by it', { timeout: 30000 }, async t => {
    const file = (/** @type {string} */ name, type = 'image/png') => new File(['abc'], name, { type });
    const seen = await alike(t, log => (
      <Dropzone accept={['image/png']} onDrop={(/** @type {any[]} */ files) => void log.push(`drop ${files.map(f => `${f.name} ${f.size}`)}`)} onReject={(/** @type {any[]} */ out) => void log.push(`reject ${out.length}`)}>
        <Dropzone.Show when="idle"><Text>Drop here</Text></Dropzone.Show>
        <Dropzone.Show when="valid"><Text>Let go</Text></Dropzone.Show>
        <Dropzone.Show when="invalid"><Text>Not these</Text></Dropzone.Show>
      </Dropzone>
    ), [['dragOver', 60, 45, 1, ['image/png']], ['dragLeave'], ['dragOver', 60, 45, 1, ['text/plain']], ['dropFiles', 60, 45, [file('a.png'), file('b.txt', 'text/plain')]]]);
    assert.deepEqual(seen.map(s => s.painted[0]?.replace(/ [\d,]+$/, '')), ['Drop here', 'Let go', 'Drop here', 'Not these', 'Drop here']);
    assert.match(seen[4].log, /drop a\.png 3/);
    assert.match(seen[4].log, /reject 1/);
  });
});
