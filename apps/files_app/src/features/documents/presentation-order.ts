/** One presentation order for rendering, drag confirmation and selection ranges. */
export function withConfirmedOrder<T extends { id: string }>(rows: readonly T[], order: readonly string[]): readonly T[] {
  if (!order.length) return rows;
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...rows].sort((a, b) => (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1));
}
