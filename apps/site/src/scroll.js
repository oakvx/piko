/* Turns the scroll position into a place on the desk.
   `blocks` are the sections in page order, as { top, bottom } in document pixels. While the middle of the
   screen is inside a block the camera stays there; between two blocks it walks from one to the other. */
export function stationAt(middle, blocks) {
  if (!blocks.length || middle <= blocks[0].bottom) return 0;
  for (let i = 0; i < blocks.length - 1; i++) {
    const a = blocks[i].bottom,
      b = Math.max(a + 1, blocks[i + 1].top);
    if (middle < b) return i + Math.max(0, (middle - a) / (b - a));
    if (middle <= blocks[i + 1].bottom) return i + 1;
  }
  return blocks.length - 1;
}

/** Index of the block whose centre is closest to `middle`. */
export function nearest(middle, blocks) {
  let best = 0,
    gap = Infinity;
  blocks.forEach((b, i) => {
    const d = Math.abs((b.top + b.bottom) / 2 - middle);
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  return best;
}
