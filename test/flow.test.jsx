// Right to left (`dir="rtl"` above a component): the rows mirror, and with
// them what a component works out from them: the pointer's travel, where a
// strip sits, the arrow keys. Each case runs in both directions on Skia,
// which lays the view out; what stays on the DOM's side is that nothing
// laid out reads as left to right.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { $flush, $root, $dispose, $signal, $read, $write } from 'rrx-core';
import { View, $active } from 'ren-core';
import { serve } from 'ren-core/worker';
import { connect } from 'ren-core/remote';
import { $dom } from 'ren-dom';
import { Rui, Clock, manualClock, Popover, Panes, Rating, Tabs, Menubar, Menu, Pagination, SegmentedControl, Tree, TreeSelect, Cascader, ScrollRow, Marquee, Table, Text, TextInput } from 'rui-core';
import { Sortable, JsonTree } from 'rui-core/more';
import { Carousel } from 'rui-core/carousel';
import { Calendar, DayStrip, TimeSlots } from 'rui-core/dates';
import { alongRow, mirrored } from '../src/core/flow.jsx';
import { parentOf } from '../src/core/shown.js';
import { onSkia, closeWindow } from './harness.jsx';
import { primitives } from './more-harness.jsx';

/** @typedef {'ltr' | 'rtl'} Dir */
const DIRS = /** @type {Dir[]} */ (['ltr', 'rtl']);

/**
 * A view under `dir` on Skia, 480 px wide, with its input and its boxes.
 * @param {Dir} dir @param {() => any} view
 */
function open(dir, view) {
  const clock = manualClock();
  const s = onSkia(
    () => (
      <Clock value={clock}>
        <Rui>
          <View dir={dir}>{view()}</View>
        </Rui>
      </Clock>
    ),
    { width: 480, height: 480 },
  );
  const flush = () => {
    $flush(s.root);
    s.skia.present();
    $flush(s.root);
    s.skia.present();
  };
  const wait = (/** @type {number} */ ms) => {
    clock.advance(ms);
    flush();
  };
  wait(16);
  const all = () => primitives(s);
  const ui = {
    ...s,
    flush,
    wait,
    all,
    /** The Action named `label`. @param {string} label */
    action(label) {
      const found = all().find(i => i.kind === 5 && name(i) === label);
      if (found === undefined) throw new Error(`no "${label}" in: ${all().filter(i => i.kind === 5).map(name).join(' | ')}`);
      return found;
    },
    /** Where the text `text` was painted. @param {string} text */
    x(text) {
      flush();
      return s.skia.commands().find((/** @type {any[]} */ c) => c[0] === 'text' && String(c[1]).trim() === text)?.[2] ?? null;
    },
    /** A pointer pressed at `x`, `y` and moved by `dx`, then let go. @param {number} x @param {number} y @param {number} dx */
    drag(x, y, dx) {
      s.skia.press(x, y, 1, false, { button: 0, buttons: 1 });
      flush();
      for (const at of [dx / 2, dx]) {
        s.skia.move(x + at, y, { buttons: 1 });
        flush();
      }
      const held = () => {
        s.skia.release(x + dx, y, { button: 0, buttons: 0 });
        wait(1000);
      };
      return held;
    },
    /** A key on `item`, focused. @param {any} item @param {string} key */
    key(item, key) {
      item.focus();
      flush();
      s.skia.key(key);
      wait(500);
    },
  };
  return ui;
}

/** What an item is named. @param {any} i */
const name = i => String((typeof i.label === 'function' ? i.label() : i.label) || i.text || '');

/** The box's middle. @param {any} item @returns {[number, number]} */
const middle = item => {
  const b = item.getBoundingClientRect();
  return [b.x + b.width / 2, b.y + b.height / 2];
};
/** The arrow that points to the end of a row (or its start). @param {Dir} dir */
const onward = dir => (dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
const backward = (/** @type {Dir} */ dir) => (dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft');

describe('the way of a row', () => {
  it('is what it shows, whatever else measures in it: the probe of a panel open from its only item', () => {
    for (const dir of DIRS) {
      /** @type {any} */
      let row = null;
      const ui = open(dir, () => (
        <View ref={(/** @type {any} */ n) => (row = n)} style={{ direction: 'row' }}>
          <Popover defaultOpen>
            <Popover.Trigger>
              <View style={{ direction: 'row' }}>
                <View style={{ width: 40, height: 20 }} />
                <View style={{ width: 40, height: 20 }} />
              </View>
            </Popover.Trigger>
            <Popover.Panel>
              <Text>panel</Text>
            </Popover.Panel>
          </Popover>
        </View>
      ));
      assert.equal(mirrored(row), dir === 'rtl', dir);
      ui.dispose();
    }
  });

  it('is not asked for in a worker, which cannot measure: no move of it crosses, scroll as the page may', { timeout: 30000 }, async t => {
    const window = new Window();
    const container = window.document.body.appendChild(window.document.createElement('main'));
    const host = /** @type {any} */ ($dom(/** @type {any} */ (window.document)));
    /** What the worker's view listens to. @type {string[]} */
    const heard = [];
    const listen = host.listen;
    host.listen = (/** @type {any} */ node, /** @type {string} */ type, /** @type {any[]} */ ...rest) => {
      heard.push(type);
      return listen.call(host, node, type, ...rest);
    };
    const root = $root('worker');
    const { port1, port2 } = new MessageChannel();
    const connection = connect(port2, host, container, { schedule: 'now' });
    const session = serve(() => (
      <Rui>
        <TextInput start={<Text>x</Text>} defaultValue="v" />
        <Table lines="columns"><Table.Body><Table.Row><Table.Cell>cell</Table.Cell></Table.Row></Table.Body></Table>
        <Popover defaultOpen><Popover.Trigger><Text>open</Text></Popover.Trigger><Popover.Panel><Text>inside</Text></Popover.Panel></Popover>
      </Rui>
    ), { port: port1, root });
    t.after(() => {
      session.close();
      connection.close();
      port1.close();
      port2.close();
      $dispose(root);
      closeWindow(window);
    });
    await connection.idle();
    assert.ok(window.document.body.textContent.includes('inside'), 'shown');
    assert.ok(heard.length > 0, 'listened to');
    assert.ok(!heard.includes('move'), `listens to ${[...new Set(heard)].join(', ')}`);
  });

  it('is left to right where nothing says: no node, nothing laid out, one item', () => {
    const at = (/** @type {number} */ x, /** @type {number} */ y = 0) => ({ getBoundingClientRect: () => ({ x, y, width: 10, height: 10 }) });
    assert.equal(alongRow('ArrowLeft', () => parentOf(undefined)), 'ArrowLeft');
    for (const from of [null, {}, [], [at(0)], [at(20, 0), at(0, 50)]]) assert.equal(mirrored(from), false);
    assert.equal(mirrored([at(0), at(20)]), false);
    assert.equal(mirrored([at(20), at(0)]), true);
    assert.equal(mirrored([at(0, 0), at(20, 50), at(0, 50)]), true, 'the first two on one line tell');
    assert.deepEqual(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'Home'].map(k => alongRow(k, () => [at(20), at(0)])), ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'Home']);
  });
});

for (const dir of DIRS)
  describe(`a component under dir="${dir}"`, () => {
    const rtl = dir === 'rtl';
    /** A distance toward the row's end. */
    const toEnd = (/** @type {number} */ d) => (rtl ? -d : d);

    it('Panes: the handle follows the pointer, and the arrows move it their way', () => {
      /** @type {number[][]} */
      const sizes = [];
      const ui = open(dir, () => (
        <Panes w={400} h={60} defaultSizes={[100]} onSizesChange={(/** @type {any[]} */ s) => sizes.push(s)}>
          <Panes.Pane>
            <Text>A</Text>
          </Panes.Pane>
          <Panes.Pane>
            <Text>B</Text>
          </Panes.Pane>
        </Panes>
      ));
      const handle = ui.all().find(i => i.kind === 5);
      const [x, y] = middle(handle);
      ui.drag(x, y, 40)();
      assert.equal(Math.round(middle(handle)[0] - x), 40, 'dragged 40 px right, it is 40 px right');
      assert.deepEqual(sizes.at(-1), [rtl ? 60 : 140]);
      const from = middle(handle)[0];
      ui.key(handle, 'ArrowRight');
      assert.ok(middle(handle)[0] > from, 'ArrowRight moves it right');
      ui.key(handle, 'ArrowLeft');
      assert.equal(Math.round(middle(handle)[0]), Math.round(from));
      ui.dispose();
    });

    it('Sortable across: an item follows the pointer over its neighbor and changes places with it', () => {
      /** @type {string[]} */
      const orders = [];
      const ui = open(dir, () => (
        <Sortable orientation="horizontal" w={400} defaultValue={['a', 'b', 'c', 'd']} onChange={(/** @type {string[]} */ v) => orders.push(v.join(''))}>
          {(/** @type {() => string} */ item) => (
            <Sortable.Item>
              <View style={{ width: 60, height: 30 }}>
                <Sortable.Handle label={() => `Move ${item()}`} />
              </View>
            </Sortable.Item>
          )}
        </Sortable>
      ));
      const at = (/** @type {string} */ v) => Math.round(middle(ui.action(`Move ${v}`))[0]);
      const [a, b] = [at('a'), at('b')];
      const drop = ui.drag(a, middle(ui.action('Move a'))[1], toEnd(70));
      assert.equal(at('a'), a + toEnd(70), 'it is under the pointer');
      ui.wait(300);
      assert.equal(at('b'), a, 'the neighbor stands in its place');
      drop();
      assert.deepEqual(orders, ['bacd']);
      assert.equal(at('a'), b);
      const c = ui.action('Move c');
      ui.key(c, ' ');
      ui.key(c, onward(dir));
      ui.key(c, ' ');
      assert.equal(orders.at(-1), 'badc', 'a lifted item moves the way the arrow points');
      ui.dispose();
    });

    it('Carousel: the next slide comes into the frame, by its store, a drag, the arrows and the controls', () => {
      /** @type {any} */
      let handle;
      const ui = open(dir, () => (
        <Carousel w={400} h={80} loop={false} getHandle={(/** @type {any} */ h) => (handle = h)}>
          {['one', 'two', 'three'].map(t => (
            <Carousel.Slide>
              <Text>{t}</Text>
            </Carousel.Slide>
          ))}
        </Carousel>
      ));
      const home = ui.x('two');
      const start = ui.x('one');
      assert.ok(rtl ? home < start : home > start);
      const frame = { x: rtl ? 80 : 0, y: 0, width: 400 };
      /** Which slide is wholly in the frame. */
      const inView = () => ['one', 'two', 'three'].filter(t => ui.x(t) >= frame.x && ui.x(t) < frame.x + frame.width);
      assert.deepEqual(inView(), ['one']);
      handle.next();
      ui.wait(1000);
      assert.deepEqual(inView(), ['two']);
      const y = frame.y + 10;
      const x = frame.x + frame.width / 2;
      const drop = ui.drag(x, y, toEnd(-250));
      assert.ok(Math.abs(ui.x('two') - (start + toEnd(-250))) < 30, `the strip is under the pointer: ${ui.x('two')}`);
      drop();
      assert.deepEqual(inView(), ['three']);
      const [back, forth] = [ui.action('Back'), ui.action('Forward')];
      assert.equal(middle(forth)[0] > middle(back)[0], !rtl, 'the forward control is at the end');
      ui.key(back, backward(dir));
      assert.deepEqual(inView(), ['two']);
      ui.key(back, onward(dir));
      assert.deepEqual(inView(), ['three']);
      ui.dispose();
    });

    it('a looping Carousel shows its first slide after its last', () => {
      /** @type {any} */
      let handle;
      const ui = open(dir, () => (
        <Carousel w={400} h={80} loop controls={false} getHandle={(/** @type {any} */ h) => (handle = h)}>
          {['one', 'two', 'three'].map(t => (
            <Carousel.Slide>
              <Text>{t}</Text>
            </Carousel.Slide>
          ))}
        </Carousel>
      ));
      const start = ui.x('one');
      for (const t of ['two', 'three', 'one']) {
        handle.next();
        ui.wait(1000);
        assert.ok(Math.abs(ui.x(t) - start) < 60, `${t} in the frame at ${ui.x(t)}`);
      }
      ui.dispose();
    });

    it('Rating: a press takes the star under it, half of one from the start, and the arrows go its way', () => {
      /** @type {number[]} */
      const values = [];
      const ui = open(dir, () => <Rating divisions={2} onChange={(/** @type {number} */ v) => values.push(v)} />);
      const rating = ui.all().find(i => i.kind === 5);
      const box = rating.getBoundingClientRect();
      const star = box.width / 5;
      const press = (/** @type {number} */ stars) => {
        ui.drag(rtl ? box.right - stars * star : box.x + stars * star, box.y + box.height / 2, 0)();
        return values.at(-1);
      };
      assert.equal(press(0.9), 1);
      assert.equal(press(2.2), 2.5);
      ui.skia.move(470, 470);
      ui.flush();
      // The third star's full half lies at its start.
      const third = { from: rtl ? box.right - 3 * star : box.x + 2 * star };
      const half = ui
        .all()
        .filter(i => i.kind === 1 || i.kind === 0)
        .map(i => i.getBoundingClientRect())
        .find(b => Math.abs(b.width - star / 2) < 0.6 && b.x >= third.from - 0.6 && b.right <= third.from + star + 0.6);
      assert.ok(half, 'a half star is drawn');
      assert.ok(Math.abs(rtl ? half.right - (third.from + star) : half.x - third.from) < 0.6, 'at the star’s start');
      ui.key(rating, onward(dir));
      assert.equal(values.at(-1), 3);
      ui.key(rating, backward(dir));
      assert.equal(values.at(-1), 2.5);
      ui.dispose();
    });

    it('SegmentedControl: the indicator lies under the checked segment, and the arrows check the next one their way', () => {
      /** @type {string[]} */
      const values = [];
      const ui = open(dir, () => <SegmentedControl data={['a', 'b', 'c']} w={300} defaultValue="a" onChange={(/** @type {string} */ v) => values.push(v)} />);
      const segments = () => ui.all().filter(i => i.kind === 5);
      /** The raised box drawn, by its place among the segments. */
      const marked = () => {
        const [first] = segments();
        const w = first.getBoundingClientRect().width;
        const box = ui
          .all()
          .filter(i => i.kind !== 5 && i.first === null)
          .map(i => i.getBoundingClientRect())
          .findLast(b => Math.abs(b.width - w) < 1 && b.height > 10);
        return segments().findIndex(s => box !== undefined && Math.abs(s.getBoundingClientRect().x - box.x) < 1);
      };
      assert.equal(marked(), 0);
      ui.key(segments()[0], onward(dir));
      assert.deepEqual(values, ['b']);
      assert.equal(marked(), 1);
      ui.key(segments()[1], onward(dir));
      assert.equal(marked(), 2);
      ui.key(segments()[2], backward(dir));
      assert.deepEqual(values, ['b', 'c', 'b']);
      ui.dispose();
    });

    it('Tabs, Pagination and Menubar: an arrow goes to the neighbor it points to', () => {
      /** @type {any[]} */
      const log = [];
      const ui = open(dir, () => (
        <>
          <Tabs defaultValue="a" onChange={(/** @type {string} */ v) => log.push(v)}>
            <Tabs.List>
              {['a', 'b', 'c'].map(v => (
                <Tabs.Tab value={v}>{`tab-${v}`}</Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs>
          <Pagination total={5} defaultValue={3} onChange={(/** @type {number} */ p) => log.push(p)} />
          <Menubar defaultValue={null} onChange={(/** @type {number | null} */ i) => log.push(i)}>
            {['File', 'Edit', 'View'].map(t => (
              <Menubar.Menu>
                <Menubar.Trigger>{t}</Menubar.Trigger>
                <Menubar.Panel>
                  <Menu.Item>{`${t} item`}</Menu.Item>
                </Menubar.Panel>
              </Menubar.Menu>
            ))}
          </Menubar>
        </>
      ));
      const take = () => log.splice(0);
      const actions = () => ui.all().filter(i => i.kind === 5);
      ui.key(actions()[0], onward(dir));
      assert.deepEqual(take(), ['b']);
      ui.key(actions()[1], backward(dir));
      assert.deepEqual(take(), ['a']);
      const page = ui.action('4');
      ui.key(page, onward(dir));
      assert.deepEqual(take(), [4]);
      ui.key(page, backward(dir));
      assert.deepEqual(take(), [3]);
      // In the bar the arrows move the focus; inside an open menu they open its neighbor.
      const file = ui.all().find(i => (i.text ?? '') === 'File');
      let trigger = file;
      while (trigger.kind !== 5) trigger = trigger.parent;
      ui.key(trigger, 'ArrowDown');
      assert.deepEqual(take(), [0]);
      ui.skia.key(onward(dir));
      ui.wait(500);
      assert.equal(take().at(-1), 1, 'the menu beside opens');
      ui.dispose();
    });

    it('trees: the arrow toward the end opens a branch, the other closes it', () => {
      const data = [{ value: 'src', label: 'src', children: [{ value: 'app', label: 'app' }] }];
      const ui = open(dir, () => (
        <>
          <Tree data={data} />
          <JsonTree data={{ list: [1] }} defaultDepth={0} />
        </>
      ));
      const items = () => ui.all().filter(i => i.kind === 5);
      const shows = (/** @type {string} */ t) => ui.x(t) !== null;
      const src = items()[0];
      assert.equal(shows('app'), false);
      ui.key(src, onward(dir));
      assert.equal(shows('app'), true);
      ui.key(src, backward(dir));
      assert.equal(shows('app'), false);
      const root = items().at(-1);
      ui.key(root, backward(dir));
      const closed = ui.text();
      ui.key(root, onward(dir));
      const opened = ui.text();
      assert.notEqual(opened, closed);
      ui.key(root, backward(dir));
      assert.equal(ui.text(), closed);
      ui.dispose();
    });

    it('TreeSelect and Cascader: the arrows open a branch and go back, their way', () => {
      const data = [{ value: 'fruit', label: 'Fruit', children: [{ value: 'fig', label: 'Fig' }] }];
      for (const [name, view] of /** @type {[string, () => any][]} */ ([
        ['TreeSelect', () => <TreeSelect data={data} placeholder="Pick" />],
        ['Cascader', () => <Cascader data={data} placeholder="Pick" />],
      ])) {
        const ui = open(dir, view);
        const field = ui.all().find(i => i.kind === 5);
        ui.key(field, 'ArrowDown');
        ui.key(field, 'ArrowDown');
        assert.equal(ui.x('Fig'), null, name);
        ui.skia.key(backward(dir));
        ui.wait(300);
        assert.equal(ui.x('Fig'), null, `${name}: back from a closed branch opens nothing`);
        ui.skia.key(onward(dir));
        ui.wait(300);
        assert.notEqual(ui.x('Fig'), null, `${name}: it opens`);
        ui.dispose();
      }
    });

    it('calendars and times: an arrow goes to the day, or the time, beside', () => {
      /** @type {string[]} */
      const pressed = [];
      const ui = open(dir, () => (
        <>
          <Calendar defaultPeriod="2025-03-01" onDayPress={(/** @type {string} */ d) => pressed.push(d)} />
          <DayStrip defaultValue="2025-03-01" onChange={(/** @type {string} */ d) => pressed.push(d)} />
          <TimeSlots data={['09:00', '10:00', '11:00']} onChange={(/** @type {string} */ t) => pressed.push(t)} />
        </>
      ));
      const press = () => {
        ui.skia.key('Enter');
        ui.wait(100);
        return pressed.splice(0);
      };
      const day = (/** @type {string} */ d) => ui.all().filter(i => i.kind === 5 && name(i) === d);
      ui.key(day('Wednesday, 5 March 2025')[0], onward(dir));
      assert.deepEqual(press(), ['2025-03-06']);
      ui.key(day('Wednesday, 5 March 2025')[0], backward(dir));
      assert.deepEqual(press(), ['2025-03-04']);
      ui.key(day('Sunday, 2 March 2025').at(-1), onward(dir));
      assert.deepEqual(press(), ['2025-03-03']);
      ui.key(day('10:00')[0], onward(dir));
      assert.deepEqual(press(), ['11:00']);
      ui.key(day('10:00')[0], backward(dir));
      assert.deepEqual(press(), ['09:00']);
      ui.dispose();
    });

    it('ScrollRow: its controls and a drag bring what is past its end', () => {
      const ui = open(dir, () => (
        <ScrollRow w={300} step={100} draggable>
          <View style={{ width: 900, height: 40, shrink: 0 }}>
            <Text>row</Text>
          </View>
        </ScrollRow>
      ));
      ui.flush();
      const scroll = ui.all().find(i => typeof i.scrollWidth === 'number' && i.scrollWidth > 800);
      const named = (/** @type {string} */ t) => ui.all().find(i => String((typeof i.label === 'function' ? i.label() : i.label) ?? '') === t);
      assert.equal(named('Scroll back'), undefined, 'at its start there is nothing back');
      const box = scroll.getBoundingClientRect();
      const more = named('Scroll forward');
      assert.equal(middle(more)[0] > box.x + box.width / 2, !rtl, 'the way on is at the end');
      ui.drag(...middle(more), 0)();
      assert.equal(Math.round(scroll.scrollLeft), toEnd(100));
      assert.notEqual(named('Scroll back'), undefined);
      ui.drag(box.x + 150, box.y + 10, toEnd(-50))();
      assert.equal(Math.round(scroll.scrollLeft), toEnd(150), 'the content follows the pointer');
      ui.dispose();
    });

    /** A strip 300 px wide of ten boxes of 90 px, `chosen` kept in sight; its controls 28 px (`sizes.icon.md`). */
    const kept = () => {
      /** @type {any[]} */
      const nodes = [];
      /** @type {any} */
      let chosen;
      /** @type {any} */
      let first;
      const ui = open(dir, () => {
        chosen = $signal($active(), 7);
        first = $signal($active(), 90);
        return (
          <ScrollRow w={300} step={100} draggable inView={() => nodes[$read(chosen)]}>
            <View style={{ direction: 'row' }}>
              {Array.from({ length: 10 }, (_, i) => (
                <View ref={(/** @type {any} */ n) => (nodes[i] = n)} style={() => ({ width: i === 0 ? $read(first) : 90, height: 40, shrink: 0 })} />
              ))}
            </View>
          </ScrollRow>
        );
      });
      ui.flush();
      const scroll = ui.all().find(i => typeof i.scrollWidth === 'number' && i.scrollWidth > 800);
      /** How far the box `i` stands from the strip's start and end, along the row. @param {number} i */
      const room = i => {
        const [s, b] = [scroll.getBoundingClientRect(), nodes[i].getBoundingClientRect()];
        const sides = [b.x - s.x, s.x + s.width - b.x - b.width].map(Math.round);
        return rtl ? sides.reverse() : sides;
      };
      const write = (/** @type {any} */ node, /** @type {any} */ to) => {
        $write(node, to);
        ui.flush();
      };
      return { ui, scroll, room, at: () => Math.round(scroll.scrollLeft), choose: (/** @type {any} */ i) => write(chosen, i), widen: (/** @type {number} */ w) => write(first, w) };
    };

    it('ScrollRow: inView opens it at a child past its end, and brings another by the least that shows it clear of the controls', () => {
      const { ui, room, at, choose } = kept();
      assert.deepEqual(room(7), [182, 28], 'there as it opens, clear of the control at its end');
      const opened = at();
      choose(6);
      ui.wait(300);
      assert.equal(at(), opened, 'one in sight moves nothing');
      choose(3);
      ui.wait(80);
      assert.ok(Math.abs(at()) < Math.abs(opened) && room(3)[0] < 28, 'on its way');
      ui.wait(300);
      assert.deepEqual(room(3), [28, 182], 'clear of the control at its start');
      choose(9);
      ui.wait(300);
      assert.equal(at(), toEnd(600), 'the last: at its end, where no control is');
      choose(0);
      ui.wait(300);
      assert.equal(at(), 0, 'the first: at its start');
      choose(-1);
      ui.wait(300);
      assert.equal(at(), 0, 'none given: it stays');
      ui.dispose();
    });

    it('ScrollRow: dragged or wheeled while it moves, it stays where that took it', () => {
      const { ui, scroll, at, choose } = kept();
      const box = scroll.getBoundingClientRect();
      choose(2);
      ui.wait(80);
      let from = at();
      ui.drag(box.x + 150, box.y + 10, toEnd(-40))();
      assert.equal(at(), from + toEnd(40), 'dragged');
      choose(9);
      ui.wait(80);
      from = at();
      ui.skia.wheel(box.x + 150, box.y + 10, -30);
      ui.wait(1000);
      assert.equal(at(), from - toEnd(30), 'wheeled');
      ui.dispose();
    });

    it('ScrollRow: resized, it keeps inView in sight, unless the user scrolled it elsewhere', () => {
      const { ui, scroll, room, at, choose, widen } = kept();
      widen(190);
      assert.deepEqual(room(7), [182, 28], 'its content wider before the child: it follows at once');
      choose(2);
      ui.wait(80);
      widen(90);
      assert.ok(room(2)[0] < 28, 'no jump');
      ui.wait(300);
      assert.deepEqual(room(2), [28, 182], 'resized on its way: it goes on to where the child is now');
      const box = scroll.getBoundingClientRect();
      ui.drag(box.x + 150, box.y + 10, toEnd(-200))();
      const dragged = at();
      widen(140);
      assert.equal(at(), dragged, 'dragged away, it stays');
      choose(3);
      ui.wait(300);
      const more = ui.all().find(i => String((typeof i.label === 'function' ? i.label() : i.label) ?? '') === 'Scroll forward');
      const before = at();
      ui.skia.press(...middle(more));
      ui.skia.release(...middle(more));
      ui.wait(80);
      widen(90);
      ui.wait(300);
      assert.equal(at(), before + toEnd(100), 'a control goes on, resized on its way');
      widen(140);
      assert.equal(at(), before + toEnd(100), 'and taken away by it, it stays');
      ui.dispose();
    });

    it('Marquee: a copy is always in view as it loops', () => {
      const ui = open(dir, () => (
        <Marquee w={300} duration={1000} repeat={2} gap={0}>
          <View style={{ width: 300, height: 20, shrink: 0 }}>
            <Text>news</Text>
          </View>
        </Marquee>
      ));
      const boxes = () => ui.all().filter(i => (i.text ?? '') === 'news').map(i => i.parent.getBoundingClientRect());
      ui.wait(16);
      for (let i = 0; i < 4; i++) {
        ui.wait(230);
        const seen = boxes();
        const left = rtl ? 180 : 0;
        const covered = [left + 5, left + 295].every(x => seen.some(b => x >= b.x && x <= b.x + b.width));
        assert.ok(covered, `the strip fills its region: ${JSON.stringify(seen.map(b => [b.x, b.width]))}`);
      }
      ui.dispose();
    });
  });
