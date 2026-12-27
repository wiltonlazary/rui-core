# TODO

- **Right to left, some looks do not mirror.** Under `dir="rtl"` a Tree's
  and a JsonTree's levels are not indented (their indent is a left padding,
  `src/core/navigation/tree.jsx` and `src/ext/more/json-tree.jsx`;
  TreeSelect's, a spacer in the row, is), and the glyphs that point along a
  row (Pagination's, a calendar's Back and Forward, a closed branch's
  chevron) point the left-to-right way. Presses and keys are right.
- **A fast release moves a looping Carousel of three slides two stops.**
  Without `fling` a release goes one stop at most, but with three stops the
  second one forward is also the one back (`onPointerUp`,
  `src/ext/carousel/carousel.jsx`), so it is let through: seen in Chrome,
  a 220 px drag of a 400 px slide in 100 ms goes from the first to the third.
