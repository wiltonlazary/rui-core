# TODO

- **A panel that is mounted before it opens lies under its backdrop.** The
  backdrop of a Popover, Menu or Select is built each time it opens, after
  a panel already in the overlay layer and at the same `zIndex`: a press on
  the panel then closes it. So a `persistent` one takes no press at all,
  and one opened again while it is still closing takes none until it closes.
  The backdrop should be built with the panel and let presses through while
  closed (`Panel` in `src/core/overlays/popover.jsx`).
- **A panel as wide as the page sticks out of it.** Longer than the viewport
  less its clearance on both sides, a panel keeps the clearance at its start
  and goes past the far edge, so the page scrolls sideways while it is open.
  The clearance should give way first (`collide` in
  `src/core/overlays/collide.js`).
- **A field with a `start` is measured at each step of a scroll.** Its
  probe tells which side its text is inset on, and ren-dom observes the
  probe again wherever a scroll takes it: 30 such fields add 0.5 ms to each
  frame of a page's scroll, 100 add 1.3 ms and 300 add 3.2 ms (headless
  Chrome's task time, median of 7 scrolls of 3000 px, against the same fields
  with the probes left where they were; measured at ren-dom 3508535). A Lead
  after the field (`src/core/flow.jsx`) says the same side without
  measuring, once a press on it reaches the field.
- **Bare text on both sides of an open overlay stands on two lines.** Its
  probe (`src/core/flow.jsx`) is a box where the overlay is written, and a
  box between two strings of a View makes each a part of its own:
  `<Card>one <Modal /> two</Card>` is a line taller while the Modal is
  open, and always around a Pin or a Floater. Text in a Text, or an overlay
  before or after the text, keeps its line.
- **An overlay in a filled Row takes an empty share of it.** A Modal, a
  Drawer, a Dialog, an ActionBar or a component of two overlays written in a
  `Row fill` (or in Breadcrumbs or a Button.Group) is a part that may show
  something, open or closed: `shows` in `src/core/shown.js` leaves out a
  lone probe only. Written after the row, it takes none.
- **With a canvas's layout in a worker, a tooltip at the pointer is a frame
  off after a resize.** Where it reaches left (right to left, a centered one
  too) it stands from the right edge of its layer, whose new size comes only
  with the worker's answer: one frame at the old width, at the first hover
  after the canvas changed width or as it changes under an open one
  (`TooltipFollow` in `src/core/overlays/popover.jsx`). Laid out in the
  page's own thread, it is right before the browser shows it.
- **Two style names are not portable.** `alignSelf` in `src/core/overlays/modal.jsx`
  (the scroller of a tall Modal) and in `src/core/combobox/tags.jsx` (the
  button that closes the options) is CSS, which the canvases ignore; the
  portable name is `self`.
- **In worker mode a press in an open panel only closes it.** A
  worker's node cannot be measured, so a Popover, Menu, Select or DateSelect
  lies in its trigger; its backdrop still goes to the portal layer, over it,
  and takes the press on an option, an item or a day (`Panel` in
  `src/core/overlays/popover.jsx`). With `portal={false}` the press is heard
  and closes it too: a worker gives each handler an event of its own, so
  `store.inside` never matches.
- **In worker mode a Modal or Drawer closes by its Close button only.**
  A worker's event has no `currentTarget`, so `onBackdrop` takes each press
  for one in the dialog, and the focus does not move into it, so its layer
  hears no Escape (`$dialog` in `src/core/overlays/modal.jsx`).
