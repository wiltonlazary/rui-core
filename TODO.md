# TODO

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
