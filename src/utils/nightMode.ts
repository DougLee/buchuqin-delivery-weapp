import {
  canManageNightStore, canSwitchWorkspace, fallbackContext, SELECTION_PREFIX,
  useBusinessContextStore, type BizContext,
} from "../stores/businessContext";
export { canManageNightStore, canSwitchWorkspace, fallbackContext, type BizContext } from "../stores/businessContext";
import { useSessionStore } from "../stores/session";

export type Workspace = "day" | "night";
export type NightSection = "home" | "orders" | "income" | "profile";
const NIGHT_PAGE_OF: Record<string, string> = {
  home: "/pages/night/home",
  orders: "/pages/night/orders-tab",
  income: "/pages/night/income-tab",
};
const DAY_SECTIONS: Record<string, string> = {
  "pages/index/index": "home",
  "pages/tasks/index": "orders",
  "pages/income/index": "income",
};
const NIGHT_HISTORY_PAGES = new Set([
  "pages/night/orders-tab", "pages/night/income-tab", "pages/night/order-detail",
  "pages/night/aftersales", "pages/night/stock-orders", "pages/night/deposit", "pages/night/inventory",
]);
const DAY_DETAIL_PAGES = new Set(["pages/task/detail", "pages/arrive/scan", "pages/leave/index"]);
let lastSwitchAt = 0;
let switching = false;
export function currentBizContext(): BizContext | undefined {
  return useBusinessContextStore().current();
}
/** 普通页面共用已核验的会话上下文；首次读取失败使用无经营权限的展示态。 */
export async function fetchBizContext(): Promise<BizContext> {
  try {
    return await useBusinessContextStore().read() ?? fallbackContext();
  } catch {
    return fallbackContext();
  }
}
export function refreshBizContext() {
  return useBusinessContextStore().refresh();
}
/** 手动选择优先，无选择时沿用服务端营业时段默认工作台。 */
export function workspaceOf(ctx: BizContext): Workspace {
  if (canSwitchWorkspace(ctx)) {
    const selected = uni.getStorageSync(SELECTION_PREFIX + ctx.staffId);
    if (selected === "day" || selected === "night") return selected;
  }
  return canManageNightStore(ctx) && (ctx.dayDuty === false || ctx.mode === "night") ? "night" : "day";
}

/** 历史读取与收尾不授予新增经营资格。 */
export function canViewNightHistory(ctx?: BizContext): boolean {
  return Boolean(uni.getStorageSync('staffToken') && ctx?.staffId && ctx.staffRole === 'building-manager' && ctx.hasNightStore && (ctx.nightEnabled || ctx.hasNightHistory === true));
}
async function loadNightAccess(history: boolean, tab?: "tab"): Promise<BizContext | undefined> {
  const token = uni.getStorageSync('staffToken') as string;
  if (!token) return;
  try {
    const store = useBusinessContextStore();
    const ctx = await (tab ? store.read() : store.refresh());
    if (!ctx || ctx !== store.current()) return;
    if (canManageNightStore(ctx) || (history && canViewNightHistory(ctx))) return ctx;
    uni.showToast({ title: ctx.nightEnabled ? '暂无夜宵经营资格' : '本校区未开通夜宵服务', icon: 'none' });
    uni.reLaunch({ url: ctx.dayDuty === false ? '/pages/profile/index' : '/pages/index/index' });
  } catch { uni.showToast({ title: '夜宵经营资格校验失败，请重试', icon: 'none' }); }
}
export async function ensureNightCampus(tab?: "tab"): Promise<boolean> { return !!await loadNightAccess(false, tab); }
export async function nightHistoryContext(tab?: "tab"): Promise<BizContext | undefined> { return loadNightAccess(true, tab); }
export function clearWorkspaceSelection() {
  const ctx = currentBizContext();
  if (ctx?.staffId) uni.removeStorageSync(SELECTION_PREFIX + ctx.staffId);
  useBusinessContextStore().clear();
  lastSwitchAt = 0;
}
function switchGuarded(url: string) {
  if (switching || Date.now() - lastSwitchAt < 3000) return;
  lastSwitchAt = Date.now();
  uni.reLaunch({
    url,
    fail: () => {
      lastSwitchAt = 0;
    },
  });
}
/** 只切换页面；重新核验权限，跳转失败恢复选择，不调用营业操作接口。 */
export async function switchWorkspace(target: Workspace): Promise<boolean> {
  if (switching) return false;
  const token = uni.getStorageSync("staffToken") as string;
  if (!token) return false;
  switching = true;
  try {
    const ctx = await refreshBizContext();
    if (!ctx || token !== uni.getStorageSync("staffToken")) return false;
    if (!canSwitchWorkspace(ctx)) {
      uni.showToast({ title: ctx.nightEnabled ? "仅已绑定夜宵店的正式楼长可切换" : "本校区未开通夜宵服务", icon: "none" });
      return false;
    }
    const key = SELECTION_PREFIX + ctx.staffId,
      previous = uni.getStorageSync(key);
    uni.setStorageSync(key, target);
    lastSwitchAt = Date.now();
    try {
      await new Promise<void>((resolve, reject) => {
        const options = {
          url: target === "night" ? NIGHT_PAGE_OF.home : "/pages/index/index",
          success: () => resolve(),
          fail: reject,
        };
        if (target === "night") uni.reLaunch(options);
        else uni.switchTab(options);
      });
    } catch (e) {
      if (token === uni.getStorageSync("staffToken")) {
        if (previous === "day" || previous === "night")
          uni.setStorageSync(key, previous);
        else uni.removeStorageSync(key);
        uni.$emit("business:context", ctx);
      }
      lastSwitchAt = 0;
      throw e;
    }
    uni.$emit("business:context", ctx);
    return true;
  } catch {
    uni.showToast({ title: "切换失败，请重试", icon: "none" });
    return false;
  } finally {
    switching = false;
  }
}
/** 白天详情和扫码链接可能从消息或二维码直接打开。 */
export async function ensureDayDuty(): Promise<boolean> {
  const token = uni.getStorageSync("staffToken");
  const ctx = await refreshBizContext().catch(currentBizContext) ?? fallbackContext();
  if (!ctx.staffId && token !== uni.getStorageSync("staffToken")) return false;
  if (ctx.dayDuty !== false) return true;
  switchGuarded(canManageNightStore(ctx) ? NIGHT_PAGE_OF.home : "/pages/profile/index");
  return false;
}

export async function dayTabGuard(
  section: "home" | "orders" | "income",
): Promise<Workspace | "profile"> {
  try {
    await useSessionStore().ensure();
  } catch {
    uni.showTabBar({ fail: () => {} });
    return "day";
  }
  const token = uni.getStorageSync("staffToken");
  const ctx = await fetchBizContext();
  if (!ctx.staffId && token !== uni.getStorageSync("staffToken")) return "profile";
  if (workspaceOf(ctx) === "night") {
    switchGuarded(NIGHT_PAGE_OF[section]);
    return "night";
  }
  if (ctx.dayDuty === false) {
    switchGuarded("/pages/profile/index");
    return "profile";
  }
  uni.showTabBar({ fail: () => {} });
  return "day";
}
export function nightTabGuard(): void {
  uni.hideTabBar({ fail: () => {} });
  try {
    uni.hideHomeButton?.();
  } catch {
    /* 兼容旧基础库 */
  }
  // 经营资格由各页 load 中的 ensureNightCampus 实时校验，避免并行导航。
}
export function switchNightTab(target: NightSection): void {
  if (target === "profile") uni.switchTab({ url: "/pages/profile/index" });
  else if (NIGHT_PAGE_OF[target]) uni.reLaunch({ url: NIGHT_PAGE_OF[target] });
}
/** 已打开的业务详情属于原楼栋/门店，后台重新指派后应重新选择订单或商品。 */
export function onBusinessContextChange(ctx: BizContext, previous?: BizContext, denied = false) {
  if (ctx.staffRole) {
    const session = useSessionStore();
    if (session.role !== ctx.staffRole) {
      session.role = ctx.staffRole;
      uni.setStorageSync("staffTokenRole", ctx.staffRole);
      uni.setStorageSync("staffRole", ctx.staffRole);
    }
  }
  if (!previous) return;
  const pages = getCurrentPages();
  const route = pages[pages.length - 1]?.route;
  if (!route || route === "pages/login/index") return;
  if (denied) {
    if (route !== "pages/profile/index") uni.reLaunch({ url: "/pages/profile/index" });
    return;
  }
  if (!ctx.staffId) return;
  const rebound = ctx.staffId !== previous.staffId || ctx.campusId !== previous.campusId
    || ctx.campusName !== previous.campusName || ctx.buildingId !== previous.buildingId
    || ctx.nightStoreId !== previous.nightStoreId || ctx.staffRole !== previous.staffRole;
  const nightDetail = route.startsWith("pages/night/") && !Object.values(NIGHT_PAGE_OF).includes("/" + route);
  if (rebound && (route === "pages/index/index" || route === "pages/income/index") &&
      ctx.dayDuty !== false && workspaceOf(ctx) === "day") {
    uni.reLaunch({ url: "/" + route });
    return;
  }
  if (rebound && (DAY_DETAIL_PAGES.has(route) || nightDetail)) {
    const url = workspaceOf(ctx) === "night" ? NIGHT_PAGE_OF.home
      : ctx.dayDuty === false ? "/pages/profile/index" : "/pages/index/index";
    uni.reLaunch({ url });
    return;
  }
  if (rebound || ctx.dayDuty !== previous.dayDuty || canManageNightStore(ctx) !== canManageNightStore(previous)
      || canViewNightHistory(ctx) !== canViewNightHistory(previous)) syncWorkspaceMode(ctx);
}

let checkingDenied: { token: string; result: Promise<unknown> } | undefined;
/** 业务接口明确拒绝权限后只核验一次，不自动重试原始业务操作。 */
export function recheckDeniedContext(token: string) {
  if (!token || token !== uni.getStorageSync("staffToken") || checkingDenied?.token === token) return;
  const store = useBusinessContextStore();
  const result = store.recheckAfterDenial().then(ctx => {
    if (ctx && token === uni.getStorageSync("staffToken")) syncWorkspaceMode(ctx);
  }).catch(() => {
    if (token === uni.getStorageSync("staffToken")) store.clear(true);
  }).finally(() => {
    if (checkingDenied?.result === result) checkingDenied = undefined;
  });
  checkingDenied = { token, result };
}

/** 轮询不覆盖用户选择，也不打断收货、盘点等二级页。 */
export function syncWorkspaceMode(ctx: BizContext): void {
  if (!uni.getStorageSync("staffToken")) return;
  const pages = getCurrentPages(),
    route = pages[pages.length - 1]?.route ?? "";
  const workspace = workspaceOf(ctx);
  const landingPage = ctx.dayDuty === false ? "/pages/profile/index" : "/pages/index/index";
  if (route.startsWith("pages/night/") && !canManageNightStore(ctx)) {
    if (!(NIGHT_HISTORY_PAGES.has(route) && canViewNightHistory(ctx))) switchGuarded(landingPage);
    return;
  }
  if (ctx.dayDuty === false && (DAY_DETAIL_PAGES.has(route) || (!canManageNightStore(ctx) && DAY_SECTIONS[route]))) {
    switchGuarded(canManageNightStore(ctx) ? NIGHT_PAGE_OF.home : landingPage);
    return;
  }
  if (workspace === "night" && DAY_SECTIONS[route])
    switchGuarded(NIGHT_PAGE_OF[DAY_SECTIONS[route]]);
  if (
    workspace === "day" &&
    Object.values(NIGHT_PAGE_OF).some((url) => url.slice(1) === route)
  ) {
    if (canViewNightHistory(ctx) && NIGHT_HISTORY_PAGES.has(route)) return;
    switchGuarded(landingPage);
  }
}
