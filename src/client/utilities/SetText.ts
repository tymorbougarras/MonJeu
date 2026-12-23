/**
 * Writes what an element says, in place, and only when it changed. To set
 * `textContent` puts a new node there, and any node that comes or goes makes
 * the browser look again at every `:has()` rule, all over the page: too much
 * for a figure that moves at each frame.
 */
export function setText(el: Element, text: string): void {
  const node = el.firstChild;
  if (!(node instanceof Text) || node.nextSibling !== null) {
    if (el.textContent !== text) el.textContent = text;
  } else if (node.data !== text) node.data = text;
}
