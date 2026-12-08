// The focus an overlay or a trap takes as it opens scrolls nothing on the
// DOM (`focus({ preventScroll: true })`): its motion may still hold it
// outside its box (a Drawer off its edge), where a plain focus has the
// browser scroll the boxes around to reach it. A focus the keys move
// inside an open menu scrolls to its item as any focus.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { $signal, $write } from 'rrx-core';
import { $active, View, Action, Label } from 'ren-core';
import { Clock, manualClock, Button, Text, TextInput, Modal, Drawer, Popover, Menu, FocusTrap } from 'rui-core';
import { $trap } from 'rui-core/hooks';
import { Launcher, $launcher } from 'rui-core/launcher';
import { both } from './harness.jsx';
import { pair, states, app } from './overlay-harness.jsx';

/** The options of a focus that scrolls nothing. */
const STILL = { preventScroll: true };

/**
 * Every focus the DOM is asked for from here on: the element's text (its
 * label without one) and the options given.
 * The elements' own `focus` is back once the test is over.
 * @param {import('node:test').TestContext} t @param {any} dom @returns {[string, any][]}
 */
function focuses(t, dom) {
  /** @type {[string, any][]} */
  const log = [];
  const proto = dom.window.HTMLElement.prototype;
  const base = proto.focus;
  proto.focus = function (/** @type {any[]} */ ...given) {
    log.push([this.textContent || this.getAttribute('aria-label'), given[0]]);
    return base.apply(this, given);
  };
  t.after(() => void (proto.focus = base));
  return log;
}

describe('the focus taken on opening scrolls nothing on the DOM', () => {
  for (const Dialog of [Modal, Drawer]) {
    it(`${Dialog.name}: its first focusable, its close button, or its holder`, t => {
      const clock = manualClock();
      const opens = states();
      const p = pair(app(clock, () => {
        const inside = opens.add($signal($active(), false));
        const closing = opens.add($signal($active(), false));
        const bare = opens.add($signal($active(), false));
        return (
          <>
            <Dialog open={inside} title="Inside" closable={false}>
              <Button>First</Button>
            </Dialog>
            <Dialog open={closing} title="Closing">
              <Text>Only text</Text>
            </Dialog>
            <Dialog open={bare} title="Bare" closable={false}>
              <Text>Only text</Text>
            </Dialog>
          </>
        );
      }));
      const log = focuses(t, p.dom);
      const settle = () => {
        p.flush();
        // One frame into the opening, its content still on its way in.
        clock.advance(16);
        p.flush();
      };
      for (const [i, expected] of [[0, 'First'], [1, 'Close'], [2, 'Bare']].entries()) {
        log.length = 0;
        for (const [k, open] of opens.list.entries()) if (k % 3 === i) $write(open, true);
        settle();
        assert.deepEqual(log, [[expected[1], STILL]], `${Dialog.name} ${expected[1]}`);
        assert.equal(p.d.focused()?.textContent || p.d.focused()?.getAttribute('aria-label'), expected[1]);
        for (const open of opens.list) $write(open, false);
        clock.advance(1000);
        p.flush();
      }
      p.dispose();
    });
  }

  it('FocusTrap: its FocusTrap.Start, or its first focusable', t => {
    const clock = manualClock();
    const { dom, skia, dispose } = both(() => (
      <Clock value={clock}>
        <FocusTrap>
          <Button>A</Button>
          <FocusTrap.Start label="Start" />
        </FocusTrap>
        <FocusTrap>
          <Button>B</Button>
        </FocusTrap>
      </Clock>
    ));
    const log = focuses(t, dom);
    clock.advance(16);
    assert.deepEqual(log, [['Start', STILL], ['B', STILL]]);
    void skia;
    dispose();
  });

  it('$trap: the element given to `start`, or its first focusable', t => {
    const clock = manualClock();
    const Trapped = (/** @type {{ start: boolean, name: string }} */ props) => {
      const trap = $trap(true);
      return (
        <View {...trap.props}>
          <Label>title</Label>
          <Action>{`${props.name} first`}</Action>
          <Action ref={props.start ? trap.start : undefined}>{`${props.name} second`}</Action>
        </View>
      );
    };
    const { dom, skia, dispose } = both(() => (
      <Clock value={clock}>
        <Trapped start name="started" />
        <Trapped start={false} name="plain" />
      </Clock>
    ));
    const log = focuses(t, dom);
    clock.advance(16);
    assert.deepEqual(log, [['started second', STILL], ['plain first', STILL]]);
    void skia;
    dispose();
  });

  it('a trapping Popover: its first focusable', t => {
    const clock = manualClock();
    const p = pair(app(clock, () => (
      <Popover trap portal={false}>
        <Popover.Trigger>
          <Button>Toggle</Button>
        </Popover.Trigger>
        <Popover.Panel>
          <Button>Drop</Button>
        </Popover.Panel>
      </Popover>
    )));
    const log = focuses(t, p.dom);
    p.d.press('Toggle');
    p.s.press('Toggle');
    clock.advance(32);
    p.flush();
    assert.deepEqual(log, [['Drop', STILL]]);
    p.dispose();
  });

  it('a Menu opened by a key: its first item; the keys then walk it with a focus that scrolls to each', t => {
    const clock = manualClock();
    const p = pair(app(clock, () => (
      <Menu>
        <Menu.Trigger>
          <Button>Open</Button>
        </Menu.Trigger>
        <Menu.Panel>
          <Menu.Item>Copy</Menu.Item>
          <Menu.Item>Cut</Menu.Item>
        </Menu.Panel>
      </Menu>
    )));
    p.d.find('Open').focus();
    p.s.find('Open').focus();
    const log = focuses(t, p.dom);
    p.d.key('ArrowDown');
    p.s.key('ArrowDown');
    clock.advance(32);
    p.flush();
    assert.deepEqual(log, [['Copy', STILL]]);
    log.length = 0;
    p.d.key('ArrowDown');
    p.flush();
    assert.deepEqual(log, [['Cut', undefined]], 'a long menu scrolls to the item the keys reach');
    p.dispose();
  });

  it("a field's menu opened by the ContextMenu key: its first item", t => {
    const clock = manualClock();
    const p = pair(app(clock, () => <TextInput label="Name" defaultValue="Ada" editMenu="app" />));
    const edit = p.d.nodes('Edit')[0];
    edit.focus();
    const log = focuses(t, p.dom);
    p.d.key('ContextMenu');
    clock.advance(32);
    p.flush();
    assert.equal(log.length, 1, JSON.stringify(log));
    assert.deepEqual(log[0][1], STILL);
    assert.equal(p.d.focused()?.getAttribute('role'), 'menuitem');
    p.dispose();
  });

  it('a Launcher: its search', t => {
    const clock = manualClock();
    /** @type {import('rui-core/launcher').LauncherStore[]} */
    const stores = [];
    const Page = () => {
      stores.push($launcher());
      return <Text>page</Text>;
    };
    const p = pair(() => (
      <Clock value={clock}>
        <Launcher actions={[{ id: 'home', label: 'Home', onPress: () => {} }]}>
          <Page />
        </Launcher>
      </Clock>
    ), { width: 480, height: 720 });
    const log = focuses(t, p.dom);
    for (const store of stores) store.open();
    p.flush();
    clock.advance(32);
    p.flush();
    assert.deepEqual(log, [['Find an action', STILL]]);
    p.dispose();
  });
});
