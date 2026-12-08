# TODO

- **A `Drawer` opening scrolls the page behind it sideways.** Found in
  the acoustic workbench (`sdk/laz/acoustic`), 2026-12-08, in Chrome.

  What is seen: on a press that opens a `Drawer` at the right edge, the
  page behind jumps to the side and comes back while the drawer slides
  in, as if the panel reappeared. Only the drawer and its backdrop
  should move.

  Mechanism: the drawer's content starts outside its layer's box (the
  slide of `SLIDES`, `moved(d.presence.t(), …)` in `ModalContent`,
  `src/core/overlays/modal.jsx`), and one frame into the opening the
  modal takes the focus (`clock.frame` in the same file: `$focus(node)`,
  else `focus(first())`; `focus` in `src/core/overlays/shared.jsx` is
  `node.focus()` with no options). The browser scrolls the focused
  element into view, and since it is still off the edge, the page's
  scrolling box scrolls sideways to reach it. `overflow: hidden` on the
  body does not stop it: hidden still scrolls by script and by focus.

  Repro: an app whose page is as wide as the window, a
  `<Drawer opened position="right">` holding a button, opened from a
  press. During the opening read
  `document.querySelector('[role="banner"]').getBoundingClientRect().x`
  (or `scrollLeft` of the document's scrolling element and of the app's
  root) each frame: it leaves 0 and returns.

  Where to fix, to be decided here: focus with `{ preventScroll: true }`
  wherever an overlay takes the focus (`focus` in `shared.jsx`, the
  focus trap's in `src/core/misc/focus-trap.jsx`, and `$focus` if it is
  ren's and takes no option), or have the layer clip what slides
  (`overflow: clip` on the portal layer's View, `ModalFrame`/
  `DrawerFrame`), so that nothing outside it can be scrolled to. The
  same class: every overlay that enters from outside its box and takes
  the focus (`Modal` with a slide, `Sheet`, notifications).

  Meanwhile the acoustic app clips its own root
  (`[data-ren-root='acoustic'] { position: relative; overflow: clip; }`
  in its `src/app.css`); with that rule removed, the bug shows again,
  and once this is fixed the rule can go.
