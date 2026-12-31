// Views served from a worker, on Skia and on the DOM: they do what the same
// view does in direct mode, press by press and key by key.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { View } from 'ren-core';
import {
  Rui, Button, Text,
  Popover, Menu, Menubar, Modal, Drawer, Dialog,
  Combobox, $combobox, Select, MultiSelect, Autocomplete, TreeSelect, Cascader, Picker, Floater,
} from 'rui-core';
import { ContextMenu, Gantt, Window as Pane } from 'rui-core/more';
import { DateSelect, DatePanel, DayStrip, TimeSlots } from 'rui-core/dates';
import { $outside } from 'rui-core/hooks';
import { disposeAfter } from './harness.jsx';
import { HOSTS, direct, same, served } from './worker-harness.jsx';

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

    for (const [what, { view, press = 'Two' }] of Object.entries(PANELS))
      it(`${what} closes by a press elsewhere, which its backdrop takes, and by one on its trigger`, { timeout: 30000 }, async t => {
        const seen = await same(t, on, log => app(log, () => view(log, {})), async (ui, log) => {
          const out = [];
          for (const at of ['Open', 'Away', 'Away', 'Open', 'Open']) {
            await ui.press(at);
            out.push([ui.shows(press), ...log.splice(0)]);
          }
          return out;
        });
        assert.deepEqual(seen, [[true], [false], [false, 'away'], [true], [false]]);
      });

    for (const [what, { view, press = 'Two' }] of Object.entries(PANELS))
      it(`${what} closes by a press on a field elsewhere, which the next one opens`, { timeout: 30000 }, async t => {
        const fields = (/** @type {string[]} */ log) => () => (
          <Rui motion={false}>
            <View style={{ direction: 'row', gap: 20, padding: 10 }}>
              <View>
                <Select w={150} placeholder="A select" data={['Red']} popover={{ motion: still }} />
                <Autocomplete w={150} placeholder="A field" data={['Green']} popover={{ motion: still }} />
              </View>
              {view(log, {})}
            </View>
          </Rui>
        );
        for (const [field, option] of [['A select', 'Red'], ['A field', 'Green']]) {
          const seen = await same(t, on, fields, async ui => {
            const out = [];
            for (const at of ['Open', field, field]) {
              await ui.press(at);
              out.push([press, option].filter(ui.shows).join());
            }
            return out;
          });
          assert.deepEqual(seen, [press, '', option], field);
        }
      });

    it('closes one panel by each press elsewhere, the one inside first; a press in the outer one closes the inner one', { timeout: 30000 }, async t => {
      const seen = await same(t, on, log => app(log, () => (
        <Popover motion={still}>
          <Popover.Trigger><Button>Open</Button></Popover.Trigger>
          <Popover.Panel>
            <Button onPress={() => log.push('outer')}>Outer</Button>
            <Popover motion={still} at="right">
              <Popover.Trigger><Button>More</Button></Popover.Trigger>
              <Popover.Panel><Button onPress={() => log.push('inner')}>Inner</Button></Popover.Panel>
            </Popover>
          </Popover.Panel>
        </Popover>
      )), async (ui, log) => {
        const out = [];
        for (const at of ['Open', 'More', 'Inner', 'Outer', 'Outer', 'More', 'Away', 'Away', 'Away']) {
          await ui.press(at);
          out.push([['Outer', 'Inner'].filter(ui.shows).join(), ...log.splice(0)].join());
        }
        return out;
      });
      assert.deepEqual(seen, ['Outer', 'Outer,Inner', 'Outer,Inner,inner', 'Outer', 'Outer,outer', 'Outer,Inner', 'Outer', '', ',away']);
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
            // Its backdrop takes the first press.
            await ui.press('A field');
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
      const seen = await same(t, on, log => app(log, () => (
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
      )), async (ui, log) => {
        const out = [];
        for (const [at, button] of /** @type {[string, number?][]} */ ([['Region', 2], ['Copy'], ['Region', 2], ['Away'], ['File'], ['Save'], ['File'], ['Edit'], ['Edit']])) {
          await ui.press(at, button);
          out.push([...['Copy', 'Save', 'Undo'].filter(ui.shows), ...log.splice(0)].join());
        }
        return out;
      });
      assert.deepEqual(seen, ['Copy', 'copy', 'Copy', '', 'Save', 'save', 'Save', 'Undo', '']);
    });

    it('a menu opens at the point of the press, where the page is scrolled and padded', { timeout: 30000 }, async t => {
      const seen = await same(t, on, log => app(log, () => (
        <ContextMenu style={{ height: 120 }} popover={{ motion: still }} menu={<Menu.Item>Copy</Menu.Item>} onOpenChange={(/** @type {boolean} */ v, /** @type {any} */ p) => log.push(`${v} ${p?.x} ${p?.y}`)}><Text>Region</Text></ContextMenu>
      )), async (ui, log) => {
        await ui.press('Region', 2);
        return [ui.shows('Copy'), ...log];
      });
      assert.match(String(seen[1]), /^true \d+ \d+$/);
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
        it(`${what} drags nothing around it`, { timeout: 30000 }, async t => {
          /** @param {any} mode */
          const dragged = async mode => {
            /** @type {string[]} */
            const log = [];
            const ui = await mode(app([], () => <><Select w={150} placeholder="Open" data={['One']} popover={{ motion: still }} />{view(log)}</>), on);
            disposeAfter(t, ui.close);
            await ui.drag(selector, 80);
            return log;
          };
          const expected = await dragged(direct);
          assert.deepEqual(await dragged(served), expected);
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
        await ui.press('@');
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
          await ui.press('Words');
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
      it(`${what} answers any press on its backdrop, whatever its button, and what comes after it`, { timeout: 30000 }, async t => {
        // A right press, a middle one, and one let go of outside the window (a canvas keeps its pointer).
        for (const [button, gone] of /** @type {[number, boolean][]} */ ([[2, false], [1, false], ...(on === 'the DOM' ? [[0, true]] : [])]))
          await same(t, on, log => () => (
            <Rui motion={false}>
              <Button onPress={() => log.push('under')}>Under</Button>
              {view({ defaultOpen: true, motion: still, onOpenChange: (/** @type {boolean} */ v) => log.push(String(v)) }, <Button onPress={() => log.push('save')}>Save</Button>)}
            </Rui>
          ), async (ui, log) => {
            await ui.press('Save');
            await ui.backdrop(button, gone);
            const out = [ui.shows('Save'), ...log.splice(0)];
            await ui.press(ui.shows('Save') ? 'Save' : 'Under');
            return [...out, ...log];
          });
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
      const seen = await same(t, on, log => app(log, () => (
        <Dialog defaultOpen at={{ top: 100, left: 160 }} size={220} motion={still} dismiss={{ outside: true }} onOpenChange={(/** @type {boolean} */ v) => log.push(String(v))}>
          <Button onPress={() => log.push('inside')}>Inside</Button>
          <Select w={150} placeholder="Pick" data={['One']} popover={{ motion: still }} />
        </Dialog>
      )), async (ui, log) => {
        const out = [];
        for (const at of ['Inside', 'Pick', 'Away', 'Away']) {
          await ui.press(at);
          out.push([ui.shows('One'), ...log.splice(0)]);
        }
        return out;
      });
      assert.deepEqual(seen, [[false, 'inside'], [true], [false], [false, 'false']], 'the panel alone, then the dialog');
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
