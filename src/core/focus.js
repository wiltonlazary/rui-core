// A node's `focus()`, as a component calls it on a ref: a DOM element's, a
// canvas item's. Internal, not an entry.

/**
 * The DOM's focus options that leave every scrolling box where it is. An
 * overlay or a trap takes the focus with them as it opens: its motion may
 * still hold it outside its box (a Drawer off its edge), and a plain focus
 * has the browser scroll the boxes around to reach it. A canvas scrolls
 * nothing on a focus.
 */
export const STILL = Object.freeze({ preventScroll: true });

/** Focuses a node when it can take focus; the boxes around scroll to it, as on any focus. @param {any} node */
export const focus = node => void (node != null && typeof node.focus === 'function' && node.focus());

/** Focuses a node when it can take focus, no box scrolling to it (`STILL`): the focus taken on opening. @param {any} node */
export const focusStill = node => void (node != null && typeof node.focus === 'function' && node.focus(STILL));
