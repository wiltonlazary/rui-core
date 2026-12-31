// What opens over the page lies in the order it opened: a sheet or a panel
// opened later over those open already, whichever kind each is, and a press
// on it is its own. On the DOM the order is what its z-index and its place
// in the document say; on Skia a press goes to what is on top.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { $signal, $write } from 'rrx-core';
import { $active, Show } from 'ren-core';
import { manualClock, Button, Text, Popover, Menu, Modal, Dialog, ActionBar, Floater, $modalStack, LAYERS } from 'rui-core';
import { Window } from 'rui-core/more';
import { Modals, $modals } from 'rui-core/modals';
import { pair, states, app } from './overlay-harness.jsx';

/** The outermost box with a z-index around a DOM node: where its layer stands on the page. @param {any} node */
const layerOf = node => {
  let out = null;
  for (let n = node; n?.style !== undefined; n = n.parentElement) if (n.style.zIndex !== '') out = n;
  assert.ok(out !== null, `${node.textContent} is in a layer`);
  return out;
};
/** The layer's number. @param {any} d @param {string} text */
const zOf = (d, text) => Number(layerOf(d.find(text)).style.zIndex);
/** Whether `upper` lies over `lower` on the DOM: the higher layer, or the later of equal ones. @param {any} d @param {string} upper @param {string} lower */
const over = (d, upper, lower) => {
  const [a, b] = [layerOf(d.find(upper)), layerOf(d.find(lower))];
  const [za, zb] = [Number(a.style.zIndex), Number(b.style.zIndex)];
  return za > zb || (za === zb && (b.compareDocumentPosition(a) & 4) !== 0);
};

/**
 * A view with signals of its own on each root, all false at first.
 * @param {string[]} names @param {(on: Record<string, any>, hit: (name: string) => () => void) => any} view
 */
function opened(names, view) {
  const clock = manualClock();
  const hooks = states();
  /** @type {string[][]} */
  const hits = [];
  const p = pair(
    app(clock, () => {
      const R = $active();
      /** @type {string[]} */
      const own = [];
      hits.push(own);
      return view(hooks.add(Object.fromEntries(names.map(n => [n, $signal(R, false)]))), name => () => void own.push(name));
    }),
    { width: 480, height: 360 },
  );
  const settle = () => {
    clock.advance(400);
    p.flush();
  };
  return {
    ...p,
    clock,
    hits,
    settle,
    on: /** @type {any[]} */ (hooks.list),
    /** Sets one on both roots. @param {string} name @param {boolean} [to] */
    set(name, to = true) {
      for (const on of hooks.list) $write(on[name], to);
      p.flush();
      settle();
    },
  };
}

const at = { top: 20, left: 20 };
const box = { width: 300, height: 200 };
/** What may be open already. @type {Record<string, (on: any) => any>} */
const UNDER = {
  Modal: on => <Modal open={on.under}><Text>under</Text></Modal>,
  'a Modal with a layer of its own': on => <Modal open={on.under} layer={64}><Text>under</Text></Modal>,
  Dialog: on => <Dialog open={on.under} at={at}><Text>under</Text></Dialog>,
  Popover: on => <Popover open={on.under}><Popover.Trigger><Button>trigger</Button></Popover.Trigger><Popover.Panel><Text>under</Text></Popover.Panel></Popover>,
  'a persistent Popover': on => <Popover persistent open={on.under}><Popover.Trigger><Button>trigger</Button></Popover.Trigger><Popover.Panel><Text>under</Text></Popover.Panel></Popover>,
  ActionBar: on => <ActionBar open={on.under}><Text>under</Text></ActionBar>,
  Floater: on => <Show when={on.under}><Floater><Text>under</Text></Floater></Show>,
  Window: on => <Window open={on.under} title="w" defaultPosition={{ x: 0, y: 0 }} defaultSize={box}><Text>under</Text></Window>,
  'a portaled Window': on => <Window portal open={on.under} title="w" defaultPosition={{ x: 0, y: 0 }} defaultSize={box}><Text>under</Text></Window>,
};
/** What opens last. @type {Record<string, (on: any, hit: () => void) => any>} */
const LAST = {
  Modal: (on, hit) => <Modal open={on.last}><Button onPress={hit}>last</Button></Modal>,
  Dialog: (on, hit) => <Dialog open={on.last} at={at}><Button onPress={hit}>last</Button></Dialog>,
  'a persistent Popover': (on, hit) => <Popover persistent open={on.last}><Popover.Trigger><Button>opener</Button></Popover.Trigger><Popover.Panel><Button onPress={hit}>last</Button></Popover.Panel></Popover>,
};

describe('What opens over the page', () => {
  for (const [under, below] of Object.entries(UNDER))
    for (const [last, above] of Object.entries(LAST))
      it(`${last} opened last, from earlier in the view, lies over ${under} and takes its press; opened in turn, under it`, () => {
        const t = opened(['under', 'last'], (on, hit) => (
          <>
            {above(on, hit('last'))}
            {below(on)}
          </>
        ));
        t.set('under');
        t.set('last');
        assert.ok(over(t.d, 'last', 'under'), `on the DOM: ${zOf(t.d, 'last')} over ${zOf(t.d, 'under')}`);
        t.s.press('last');
        assert.deepEqual(t.hits[1], ['last'], 'on Skia the press is its own');
        t.set('last', false);
        t.set('under', false);
        t.set('last');
        t.set('under');
        assert.ok(over(t.d, 'under', 'last'), `in turn: ${zOf(t.d, 'under')} over ${zOf(t.d, 'last')}`);
        t.dispose();
      });

  it('a question asked from the second of two stacked Modals lies over both', () => {
    const clock = manualClock();
    const hooks = states();
    const view = app(clock, () => {
      const Asked = () => {
        const modals = $modals();
        const stack = hooks.add({ ...$modalStack(['one', 'two']), ask: () => modals.ask({ title: 'Sure?', text: 'question' }) });
        return (
          <Modal.Stack>
            <Modal {...stack.bind('one')}><Text>first</Text></Modal>
            <Modal {...stack.bind('two')}><Button onPress={stack.ask}>second</Button></Modal>
          </Modal.Stack>
        );
      };
      return <Modals><Asked /></Modals>;
    });
    const t = pair(view, { width: 480, height: 360 });
    const each = (/** @type {(h: any) => void} */ fn) => {
      for (const h of hooks.list) fn(h);
      t.flush();
      clock.advance(400);
      t.flush();
    };
    each(h => h.open('one'));
    each(h => h.open('two'));
    t.d.press('second');
    t.s.press('second');
    each(() => {});
    assert.ok(over(t.d, 'question', 'second'), `${zOf(t.d, 'question')} over ${zOf(t.d, 'second')}`);
    t.s.press('Yes');
    each(() => {});
    assert.ok(!t.s.text().includes('question'), 'its press answers it');
    assert.ok(t.s.text().includes('second'), 'what asked stays');
    t.dispose();
  });

  it("a Modal opened from a Popover's panel lies over it, and what opens in the Modal over that", () => {
    const t = opened(['modal'], (on, hit) => (
      <Popover>
        <Popover.Trigger><Button>menu</Button></Popover.Trigger>
        <Popover.Panel>
          <Button onPress={() => $write(on.modal, true)}>more</Button>
          <Modal open={on.modal} onOpenChange={(/** @type {boolean} */ v) => $write(on.modal, v)}>
            <Button onPress={hit('modal')}>inner</Button>
            <Menu>
              <Menu.Trigger><Button>fruit</Button></Menu.Trigger>
              <Menu.Panel><Menu.Item onPress={hit('item')}>Pear</Menu.Item></Menu.Panel>
            </Menu>
          </Modal>
        </Popover.Panel>
      </Popover>
    ));
    for (const text of ['menu', 'more']) {
      t.d.press(text);
      t.s.press(text);
      t.settle();
    }
    assert.ok(over(t.d, 'inner', 'more'), `${zOf(t.d, 'inner')} over ${zOf(t.d, 'more')}`);
    t.s.press('inner');
    assert.deepEqual(t.hits[1], ['modal'], 'the first press is on the Modal');
    t.d.press('fruit');
    t.s.press('fruit');
    t.settle();
    assert.ok(over(t.d, 'Pear', 'inner'), `${zOf(t.d, 'Pear')} over ${zOf(t.d, 'inner')}`);
    t.s.press('Pear');
    assert.deepEqual(t.hits[1], ['modal', 'item']);
    t.dispose();
  });

  it('a raised member of a Modal.Stack lies over the others, while it closes too', () => {
    const clock = manualClock();
    const hooks = states();
    const t = pair(
      app(clock, () => {
        const stack = hooks.add($modalStack(['one', 'two']));
        return (
          <Modal.Stack>
            <Modal {...stack.bind('one')}><Text>first</Text></Modal>
            <Modal {...stack.bind('two')}><Text>second</Text></Modal>
          </Modal.Stack>
        );
      }),
    );
    const each = (/** @type {(h: any) => void} */ fn, ms = 400) => {
      for (const h of hooks.list) fn(h);
      t.flush();
      clock.advance(ms);
      t.flush();
    };
    each(h => h.open('one'));
    each(h => h.open('two'));
    each(h => h.open('one'));
    assert.ok(over(t.d, 'first', 'second'), `raised: ${zOf(t.d, 'first')} over ${zOf(t.d, 'second')}`);
    each(h => h.close('two'), 20);
    assert.ok(over(t.d, 'first', 'second'), `the lower one closing: ${zOf(t.d, 'first')} over ${zOf(t.d, 'second')}`);
    t.dispose();
  });

  it('a persistent Popover keeps its nodes, and the scroll they hold, as it rises over a panel opened before it', () => {
    const t = opened(['under', 'last'], (on, hit) => (
      <>
        {LAST['a persistent Popover'](on, hit('last'))}
        {UNDER.Popover(on)}
      </>
    ));
    t.set('last');
    const node = t.d.find('last');
    const item = t.s.find('last');
    t.set('last', false);
    t.set('under');
    t.set('last');
    assert.ok(over(t.d, 'last', 'under'));
    assert.equal(t.d.find('last'), node, 'the same nodes on the DOM');
    assert.equal(t.s.find('last'), item, 'and on Skia');
    t.dispose();
  });

  it('a Floater with a layer of its own keeps it, over what opens later', () => {
    const t = opened(['last'], (on, hit) => (
      <>
        <Floater layer={LAYERS.top}><Text>under</Text></Floater>
        {LAST.Modal(on, hit('last'))}
      </>
    ));
    t.set('last');
    assert.equal(zOf(t.d, 'under'), LAYERS.top);
    assert.equal(zOf(t.d, 'last'), LAYERS.sheet, 'a sheet keeps its own');
    t.dispose();
  });
});
