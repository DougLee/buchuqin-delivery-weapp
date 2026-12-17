/** 按 id 去重追加分页数据，保留原数组顺序并过滤重复 id */
export function mergeById<T extends { id: string }>(
  existing: readonly T[],
  incoming: readonly T[],
): T[] {
  if (!incoming.length) return [...existing];
  const seen = new Set(existing.map((item) => item.id));
  return [...existing, ...incoming.filter((item) => !seen.has(item.id))];
}
