import { defineStore } from "pinia";
import { shallowRef } from "vue";
import { api } from "../api";
import type { StaffRole } from "../types";

export interface BizContext {
  staffId?: string;
  staffRole?: StaffRole;
  campusId?: string;
  buildingId?: string | null;
  nightStoreId?: string | null;
  dayDuty?: boolean;
  canManageNightStore?: boolean;
  canSwitchWorkspace?: boolean;
  nightEnabled: boolean;
  hasNightHistory?: boolean;
  mode: "day" | "night" | "rest";
  hasNightStore: boolean;
  campusName: string;
  nightStartAt: string | null;
  nightEndAt: string | null;
  reason: string;
}
export const SELECTION_PREFIX = "staffWorkspace:";

export function fallbackContext(): BizContext {
  return {
    mode: "rest",
    dayDuty: false,
    hasNightStore: false,
    nightEnabled: false,
    campusName: "",
    nightStartAt: null,
    nightEndAt: null,
    reason: "",
  };
}
/** 实际角色与绑定资格由服务端核验，不使用前端默认角色推断权限。 */
export function canManageNightStore(ctx?: BizContext): boolean {
  return Boolean(
    uni.getStorageSync("staffToken") &&
    ctx?.staffId &&
    ctx.nightEnabled === true &&
    ctx.staffRole === "building-manager" &&
    ctx.hasNightStore &&
    (ctx.canManageNightStore ?? ctx.canSwitchWorkspace) === true,
  );
}
export function canSwitchWorkspace(ctx?: BizContext): boolean {
  return canManageNightStore(ctx) && ctx?.dayDuty !== false && ctx?.canSwitchWorkspace === true;
}

/** 前台楼长轮询每 30 秒核验一次；其他角色在缓存过期后访问也会刷新。 */
const FRESH_MS = 30_000;
export const useBusinessContextStore = defineStore("staff-business-context", () => {
  const verified = shallowRef<{ token: string; context: BizContext; at: number }>();
  let pending: { token: string; result: Promise<BizContext | undefined> } | undefined;

  function current(): BizContext | undefined {
    const token = uni.getStorageSync("staffToken");
    const entry = verified.value;
    return entry && token && entry.token === token ? entry.context : undefined;
  }

  let renewed: { from: string; to: string } | undefined;
  function clear(denied = false) {
    renewed = undefined;
    pending = undefined;
    const previous = verified.value?.context;
    verified.value = undefined;
    if (previous) {
      const ctx = fallbackContext();
      uni.$emit("business:context", ctx);
      if (denied) uni.$emit("business:reconciled", { ctx, previous, denied });
    }
  }

  function renew(from: string, to: string, sameStaff: boolean) {
    if (to !== uni.getStorageSync("staffToken")) return;
    clear();
    if (sameStaff) renewed = { from, to };
  }
  function isRenewed(token: string) {
    return !!renewed && renewed.from !== renewed.to && renewed.from === token && renewed.to === uni.getStorageSync("staffToken");
  }
  function refresh(): Promise<BizContext | undefined> {
    const token = uni.getStorageSync("staffToken") as string;
    if (!token) return Promise.resolve(undefined);
    if (pending?.token === token) return pending.result;
    const result: Promise<BizContext | undefined> = api.businessContext().then(ctx => {
      // 即使退出后重新使用同一 token，已失效的请求也不能写回新会话。
      if (pending?.result !== result || token !== uni.getStorageSync("staffToken"))
        return isRenewed(token) ? read() : undefined;
      const previous = current();
      verified.value = { token, context: ctx, at: Date.now() };
      if (ctx.staffId && !canSwitchWorkspace(ctx)) uni.removeStorageSync(SELECTION_PREFIX + ctx.staffId);
      uni.$emit("business:context", ctx);
      uni.$emit("business:reconciled", { ctx, previous });
      return ctx;
    }).catch(error => {
      if (isRenewed(token)) return read();
      if (pending?.result === result && token === uni.getStorageSync("staffToken")
        && [401, 403, 404].includes(error?.status)) clear(true);
      throw error;
    }).finally(() => {
      if (pending?.result === result) pending = undefined;
    });
    pending = { token, result };
    return result;
  }

  /** 拒绝可能发生在既有查询发出之后；让该响应结束，再用最新权限核实。 */
  function recheckAfterDenial(): Promise<BizContext | undefined> {
    const token = uni.getStorageSync("staffToken");
    if (!pending || pending.token !== token) return refresh();
    return pending.result.catch(() => undefined).then(() =>
      token === uni.getStorageSync("staffToken") ? refresh() : undefined);
  }

  function read(): Promise<BizContext | undefined> {
    const context = current();
    if (!context) return refresh();
    if (Date.now() - verified.value!.at >= FRESH_MS) void refresh().catch(() => {});
    return Promise.resolve(context);
  }

  return { verified, current, clear, renew, refresh, recheckAfterDenial, read };
});
