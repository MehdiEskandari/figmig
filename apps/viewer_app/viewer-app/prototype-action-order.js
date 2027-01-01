export function prototypeReorderedActions(actions, sourceIndex, destinationIndex) {
  if (!Array.isArray(actions)) return null;
  const source = Number(sourceIndex);
  const destination = Number(destinationIndex);
  if (
    !Number.isInteger(source)
    || !Number.isInteger(destination)
    || source < 0
    || destination < 0
    || source >= actions.length
    || destination >= actions.length
    || source === destination
  ) {
    return null;
  }
  const reordered = actions.slice();
  const [movedAction] = reordered.splice(source, 1);
  reordered.splice(destination, 0, movedAction);
  return reordered;
}
