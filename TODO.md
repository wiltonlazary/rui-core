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
