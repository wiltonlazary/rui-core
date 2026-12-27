# TODO

- **An open panel does not take the `dir` above its trigger.** A panel
  (Popover, Select, Menu, Modal) is laid out in the root's overlay layer, so
  `dir="rtl"` on a View inside the root reaches the trigger and not the
  panel, which reads left to right; one given on the document reaches both on
  the DOM. The panel should be given its trigger's direction
  (`src/core/overlays/`).
