import type { NightOrder, Task } from "../types";

export const nightOrderStatuses = {
  pending: "pending-accept",
  delivering: "delivering",
  done: "completed",
  history: "all",
} as const;
export type NightOrderSection = keyof typeof nightOrderStatuses;
export type OrderSection = "day" | NightOrderSection;
export const nightOrderSections = Object.keys(nightOrderStatuses) as NightOrderSection[];
export const orderPageSize = 20;

interface Group<T> {
  items: T[];
  total: number | null;
  page: number;
  failed: boolean;
}
function group<T>(): Group<T> {
  return { items: [], total: null, page: 0, failed: false };
}
export function emptyOrderGroups() {
  return {
    day: group<Task>(),
    pending: group<NightOrder>(),
    delivering: group<NightOrder>(),
    done: group<NightOrder>(),
    history: group<NightOrder>(),
  };
}
type Groups = ReturnType<typeof emptyOrderGroups>;

// 自绘底栏会重建页面，只保留最近一次离开时的各组首页，数据仅存于内存。
let previous: { scope: string; groups: Groups; active: OrderSection; savedAt: number } | undefined;
function firstPage<T>(source: Group<T>): Group<T> {
  return { ...source, items: source.items.slice(0, orderPageSize), page: Math.min(source.page, 1) };
}
export function rememberOrderGroups(scope: string, groups: Groups, active: OrderSection) {
  previous = {
    scope, active, savedAt: Date.now(),
    groups: {
      day: firstPage(groups.day),
      pending: firstPage(groups.pending),
      delivering: firstPage(groups.delivering),
      done: firstPage(groups.done),
      history: firstPage(groups.history),
    },
  };
}
export function takeOrderGroups(scope: string) {
  const saved = previous;
  previous = undefined;
  if (saved?.scope === scope && Date.now() - saved.savedAt < 30_000) return saved;
}
export function forgetOrderGroups(scope: string) {
  if (previous?.scope === scope) previous = undefined;
}
