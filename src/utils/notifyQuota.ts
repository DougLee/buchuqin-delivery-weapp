import { api } from "../api";
import { getStaffToken } from "../api/request";
import { useSessionStore } from "../stores/session";
import { isManagerRole } from "../types";
import type { NotifyQuotaInfo } from "../types";

/**
 * 订阅消息额度工具（IKDQP9，2026-09 道哥定稿）：
 * 「新订单提醒」授权一次攒一条推送额度，可累积。核心策略——
 * - 只有结果为 accept 才计数并继续下一次授权；
 * - 一旦 reject/ban/filter（用户拒绝或被屏蔽）立即停止，防连环弹窗骚扰；
 * - 「总是保持 + 允许」的用户全程无弹窗静默累积；
 * - 首次弹窗被拒则本次停止，下次 onShow 再试。
 * 真机已验证全链路（开发者工具会假报错，忽略）。
 */

/** 「新订单提醒」订阅消息模板（履约端私有库，IKDQP9 真机已验证）——
 *  org-a 默认值：仅作组织未配置时的回落。**授权弹窗必须用本组织小程序
 *  名下的模板**（模板跟 AppID 走，跨名直接 fail「未开启成功」），实际值
 *  由 profile.notifyTemplateId 下发（道哥 2026-11-02 大雄推送修复）。 */
export const NOTIFY_TMPL_ID = "uqDmjNXOnCQH-QCfLE6ch8vTaDfXtiIxfklqmVv026M";

let notifyTemplateId = "";
let templateOwner = "";
/** profile 下发组织模板后调用（profile 页/首页 ensure 时） */
export const setNotifyTemplateId = (v?: string | null) => {
  const owner = getStaffToken();
  notifyTemplateId = v?.trim() || "";
  // 记录已针对当前会话完成过模板同步（即使服务端返回空模板，也不重复拉 profile）
  templateOwner = owner;
};
const currentTemplateId = () => notifyTemplateId;

/**
 * 平台组织兜底二维码（IKI3ZP 配置，IKP34J 更名）：组织未配置自己的
 * 服务号二维码时回落到它。空串 = 未配置，不展示「关注服务号」引导
 * （优雅降级）。关注后派单走服务号模板消息（无额度概念），
 * 订阅消息作为兜底通道保留。
 */
export const GZH_QRCODE_FALLBACK_URL =
  "https://static.buchuqin.com/uploads/2026/09/5baac03f-0cb7-42ad-a499-066ae779b85e.jpg";

/**
 * 解析员工应展示的服务号二维码（IKP34J）：优先取 profile.gzhQrcodeUrl
 * （员工所属组织的服务号，空串=组织未配置），未配置回落平台兜底——
 * 行为保持现状：平台组织未配置时仍显示原二维码。两者皆空返回空串，
 * 调用方对空串不展示「关注服务号」引导（降级语义不变）。
 */
export function gzhQrcodeOf(
  profile?: { gzhQrcodeUrl?: string } | null,
): string {
  return profile?.gzhQrcodeUrl || GZH_QRCODE_FALLBACK_URL;
}

/** 上岗引导半屏只弹一次的 storage 标记（IKDQP9） */
const GUIDE_SHOWN_KEY = "notifyGuideShown";
export const isGuideShown = () => !!uni.getStorageSync(GUIDE_SHOWN_KEY);
export const markGuideShown = () => uni.setStorageSync(GUIDE_SHOWN_KEY, "1");

/** 额度缓存（IKDQP9）：页面先渲染缓存值再异步刷新，卡片/提示条不闪空 */
let cachedQuota: number | null = null;
export const getCachedQuota = () => cachedQuota;

/** 拉取服务端额度并刷新缓存（IKDQP9） */
export async function fetchQuota(): Promise<NotifyQuotaInfo> {
  const info = await api.notifyQuota();
  cachedQuota = info.quota;
  return info;
}

/** 单次授权请求：accept → true；reject/ban/filter/fail（无手势调用、
 *  开发者工具假报错、环境不支持）一律 → false 视为本次终止 */
function askOnce(): Promise<boolean> {
  return new Promise((resolve) => {
    const tmpl = currentTemplateId();
    try { uni.requestSubscribeMessage({
      tmplIds: [tmpl],
      success: (r) => {
        // @dcloudio/types 未给 success 结果加模板 ID 索引签名，这里断言取值
        const st = (r as unknown as Record<string, string>)[tmpl];
        // 授权结果诊断（道哥 2026-11-02 大雄推送排查）：非 accept 打印原因
        console.error("[notify] subscribe result:", tmpl, st ?? JSON.stringify(r));
        resolve(st === "accept");
      },
      fail: (e) => {
        console.error("[notify] subscribe fail:", JSON.stringify(e));
        resolve(false);
      },
    });
    } catch { resolve(false); }
  });
}

/** 攒额度互斥（IKDQP9）：串行循环期间禁止重入——「＋补充」连点 /
 *  onShow 静默攒与引导开启并发时会叠弹窗 */
let granting = false;

/**
 * 串行攒 n 次授权额度（IKDQP9）：
 * 逐次 requestSubscribeMessage，accept 才继续；被拒即停。
 * 结束后：成功次数 >0 则 POST grant 上报；无论成败都 GET quota 刷新缓存
 * （0 次也查，把服务端被推送消耗后的真实额度拿回来）。返回成功次数。
 */
export async function grantTimes(n: number): Promise<number> {
  // H5 等无订阅消息 API 的环境 / 上一轮还在跑：直接不弹
  if (granting || typeof uni.requestSubscribeMessage !== "function") return 0;
  const owner = getStaffToken();
  if (!owner || templateOwner !== owner || !notifyTemplateId) return 0;
  granting = true;
  let ok = 0;
  try {
    // 授权前确保模板为本组织下发值（道哥 2026-11-02）：所有点击入口
    // （首页引导/我的页补充）统一在此换模板，不再依赖 onShow 时序
    for (let i = 0; i < n; i++) {
      if (owner !== getStaffToken() || !(await askOnce())) break;
      ok++;
    }
    if (owner !== getStaffToken()) return 0;
    if (ok > 0) {
      // 上报失败不回滚（用户已真实授权，额度以服务端记账为准，request 层已 toast）
      let refreshed = false;
      try {
        const res = await api.notifyGrant(ok);
        if (typeof res?.quota === "number") {
          cachedQuota = res.quota;
          refreshed = true;
        }
      } catch {
        /* 静默 */
      }
      if (!refreshed) {
        try {
          cachedQuota = (await api.notifyQuota()).quota;
        } catch {
          /* 静默刷新缓存 */
        }
      }
    }
  } finally {
    granting = false;
  }
  return ok;
}

/**
 * onShow 静默攒（IKDQP9）：进入小程序前台时补额度——
 * quota < 5 攒 3 条，否则攒 1 条；失败静默不打扰。
 * 未登录（游客/登录页阶段）不打接口。「总是保持+允许」用户全程无弹窗；
 * 其余用户无手势调用 requestSubscribeMessage 会直接 fail，循环自然终止。
 */
/** 模板 ensure（道哥 2026-11-02）：授权动作前拉一次 profile，把组织下发
 *  模板换进来——否则冷启动直进首页时仍用 org-a 默认值，他组织授权
 *  20001「模板不存在」（本次 DX001 实测）。**成功才置位**，失败允许
 *  下次授权动作重试（一次 profile 请求成本可接受）。
 *  IKXLWS 导出：首页 load/上岗引导弹出时提前预热，消灭首次点击
 *  「通知配置加载中」竞态（微信授权要求手势内同步调用，不能点击时等网络） */
export async function ensureTemplate(): Promise<void> {
  const owner = getStaffToken();
  if (!owner || templateOwner === owner) return;
  try {
    const p = await api.profile(useSessionStore().role);
    if (owner === getStaffToken()) setNotifyTemplateId(p.notifyTemplateId);
  } catch { /* 保留未就绪状态，下一次预载可重试。 */ }
}
/** 点击必须使用已预载的本组织模板，不能先等网络再调用微信授权。 */
export function notifyAuthReady(): boolean {
  const owner = getStaffToken();
  if (owner && templateOwner === owner) {
    if (notifyTemplateId) return true;
    uni.showToast({ title: "当前组织未配置通知模板", icon: "none" });
    return false;
  }
  void ensureTemplate();
  uni.showToast({ title: '通知配置加载中，请稍后再次点击', icon: 'none' });
  return false;
}

export async function silentTopUp(): Promise<void> {
  // 道哥 2026-09-09：楼长（含实习）也收到楼下推送，额度体系全员放开——
  // 推送受众 = 骑手两角色 + 楼长系（出库推骑手、到楼下推楼长）
  const role = useSessionStore().role;
  if (
    role !== "fulltime-rider" &&
    role !== "parttime-rider" &&
    !isManagerRole(role)
  )
    return;
  if (!getStaffToken() || granting) return;
  try {
    await ensureTemplate();
    const { quota } = await fetchQuota();
    await grantTimes(quota < 5 ? 3 : 1);
  } catch {
    /* 静默：网络差不打扰（request 层的网络 toast 是全局既有口径） */
  }
}
