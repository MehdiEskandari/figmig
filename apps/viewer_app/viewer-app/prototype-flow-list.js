import { prototypeFlowPreviewSession } from './prototype-flow-preview.js';

export function orderedPrototypeFlowStartingPoints(nodes = []) {
  return (Array.isArray(nodes) ? nodes : [])
    .map((node, inputIndex) => ({
      inputIndex,
      node,
      position: String(node?.prototypeStartingPoint?.position || ''),
    }))
    .sort((left, right) => {
      if (left.position && right.position && left.position !== right.position) {
        return left.position < right.position ? -1 : 1;
      }
      if (left.position !== right.position) {
        return left.position ? -1 : 1;
      }
      return left.inputIndex - right.inputIndex;
    })
    .map((entry) => entry.node);
}

export function prototypeFlowDeepLink(href, node) {
  return prototypeFlowPreviewSession(href, node)?.presentHref || '';
}
