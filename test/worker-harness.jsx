// A view served from a worker beside the same view in direct mode, on Skia
// and on the DOM, pressed and typed in alike.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { $root, $dispose, $flush } from 'rrx-core';
import { serve } from 'ren-core/worker';
import { connect } from 'ren-core/remote';
import { $dom } from 'ren-dom';
import { $skia, loadLayout } from 'ren-skia';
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
    /** The texts painted and where, whole pixels. */
    painted: () => texts().map((/** @type {any[]} */ c) => `${String(c[1]).trim()} ${Math.round(c[2])},${Math.round(c[3])}`),
    /** What has the focus: its role and name. */
    focused: () => {
      const n = skia.root.getRootNode().activeElement;
      return n == null ? '' : `${n.other?.get('role') ?? n.role ?? ''}:${n.other?.get('aria-label') ?? n.label ?? n.text ?? ''}`;
    },
    /** Sends the pointer, a wheel or a text, and lets the view answer. @param {string} what @param {any[]} args */
    async send(what, ...args) {
      skia[what](...args);
      await settle();
    },
    skia,
    settle,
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
export async function served(view, on) {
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
export async function direct(view, on) {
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
export const HOSTS = ['Skia', 'the DOM'];

/**
 * What a view shows after each step of a run, the same in direct mode and
 * from a worker; returned for what the test says of it.
 * @template T @param {import('node:test').TestContext} t @param {'Skia' | 'the DOM'} on @param {(log: string[]) => () => any} view @param {(ui: any, log: string[]) => Promise<T>} run @returns {Promise<T>}
 */
export async function same(t, on, view, run) {
  /** @type {T[]} */
  const seen = [];
  for (const mode of [direct, served]) {
    /** @type {string[]} */
    const log = [];
    const ui = await mode(view(log), on);
    disposeAfter(t, ui.close);
    seen.push(await run(ui, log));
    ui.close();
  }
  assert.deepEqual(seen[1], seen[0], 'from a worker as in direct mode');
  return seen[0];
}

