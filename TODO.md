# TODO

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
- **A sheet opened last may lie under what was there.** The layers go by
  kind (`src/theme/layers.js`), not by what opened what: a Modal opened from
  the second of two stacked ones (`$modals().ask()`, a Launcher) lies under
  that one, whose place in the stack raises it (`seat` in
  `src/core/overlays/modal-stack.jsx`); one opened from a Popover's panel
  lies under the panel, and the first press only closes the popover; a
  Window (portaled, or in place on the DOM) lies over every Modal, Drawer
  and Launcher (`src/ext/more/window.jsx`). In a Modal.Stack whose order a
  raise changed, a lower member shows over the top one while it closes.
- **A persistent Popover opened from another panel lies under it.** Its
  place in the portal layer is the one it was built at, before that panel
  and its backdrop, so the first press closes the other panel (`Panel` in
  `src/core/overlays/popover.jsx`). Moving it would lose the scroll it keeps:
  while open, its layer should rise over the panels already open.
- **A submenu gone back to at once opens under its neighbor.** Two branches
  stay open together for the close delay; the one opened last lies on top,
  and the pointer on its way into the other's panel lands on its items
  (`MenuBranch` in `src/core/overlays/menu.jsx`). Entering a branch should
  close its open siblings.
- **A narrow Shell's nav is seen through.** It has the `zIndex` of a
  Table's sticky header and of a Dot's mark, which come after it in the
  view: those in Shell.Main show over it and take the presses there
  (`src/core/layout/shell.jsx`).
- **In worker mode what needs a node's box, focus or pointer capture falls
  short.** ren-core would have to carry them (its `Handle` and `Input`):
  - a press on a Slider or a RangeSlider sets its minimum (`ratioAt` in
    `src/core/inputs/slider.jsx`), and one on an AngleSlider, a HueSlider, a
    ColorPicker or a Rating sets nothing;
  - a drag (`$move`, Panes) is lost once the pointer leaves what it began
    on, and a Sortable's items move by the keys only;
  - a ContextMenu opens as far from the pointer as its region is from the
    page's corner, and tells that point; `longPress="touch"` never opens it;
  - code moves no focus: the arrow keys reach no item in a menu, a tab list,
    a tree or a calendar, a press on a field beside its text leaves it
    without the focus (one open with nothing to show closes), and a Modal or
    a Drawer takes no focus as it opens, so Escape closes it only once
    something in it was pressed;
  - Enter or Space on the Button of a `Combobox.Trigger kind="button"` acts
    twice: as the trigger's key and as the button's press;
  - a panel opened in a Modal is cut where the Modal's content ends.
