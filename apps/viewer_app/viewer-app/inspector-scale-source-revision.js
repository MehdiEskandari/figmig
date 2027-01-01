/** Observe only the native Scale cohort, without rescanning its whole branch. */
export function scalePublicationTouchesSession(publication, session) {
  if (!session?.baselineSnapshots) return false;
  if (publication.phase === 'start' && ['inspector-document-scale', 'inspector-local-scale'].includes(publication.source)) return false;
  return (publication?.recordChanges || []).some(change => change.owner === session.owner && (
    change.targetId === session.sourceId || session.baselineSnapshots.has(change.targetId)
    || session.baselineSnapshots.has(change.record?.parentId)
    || session.baselineSnapshots.has(change.previousRecord?.parentId)
  ));
}
