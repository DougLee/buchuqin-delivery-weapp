import type { BizContext } from "./nightMode";

/** 页面数据只属于取得它的登录会话和业务范围。营业时间变化不改变数据归属。 */
export function businessScopeKey(ctx: BizContext | undefined): string {
  const token = uni.getStorageSync("staffToken");
  if (!token || !ctx?.staffId) return "";
  return JSON.stringify([
    token, ctx.staffId, ctx.staffRole, ctx.campusId ?? ctx.campusName,
    ctx.buildingId, ctx.nightStoreId, ctx.dayDuty !== false,
    ctx.nightEnabled, ctx.hasNightStore, ctx.canManageNightStore ?? ctx.canSwitchWorkspace,
    ctx.hasNightHistory === true,
  ]);
}
