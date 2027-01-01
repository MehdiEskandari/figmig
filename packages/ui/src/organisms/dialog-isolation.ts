// Multiple modal roots can overlap when an async result opens a child dialog.
// Only the top modal is interactive; retiring an older root cannot unmask it.
const stack: HTMLElement[] = [];
const previous = new Map<HTMLElement, boolean>();
function sync() {
  const top = stack.at(-1);
  if (!top) { previous.forEach((inert, node) => { node.inert = inert; }); previous.clear(); return; }
  for (const node of document.body.children) {
    if (!(node instanceof HTMLElement) || ['SCRIPT', 'STYLE', 'LINK'].includes(node.tagName)) continue;
    if (!previous.has(node)) previous.set(node, node.inert);
    node.inert = !node.contains(top);
  }
}
export function isolateDialog(element: HTMLElement) {
  stack.push(element); sync();
  return () => { const index = stack.indexOf(element); if (index >= 0) stack.splice(index, 1); sync(); };
}
