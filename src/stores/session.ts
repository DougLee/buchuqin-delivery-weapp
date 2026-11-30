import { defineStore } from "pinia";
import { ref } from "vue";
import { api } from "../api";
import type { StaffRole } from "../types";
/** 微信登录失败但可通过工号绑定自救（后端 404：openid 未绑定 Staff） */
export class StaffBindRequiredError extends Error {
  constructor(message = "该微信未绑定员工账号，请用工号绑定") {
    super(message);
  }
}
export const isBindRequired = (e: unknown): boolean => {
  const message = e instanceof Error ? e.message : String(e);
  return e instanceof StaffBindRequiredError || message.includes("未绑定");
};
/** wx.login 取 code（仅小程序环境） */
function wxLoginCode(): Promise<string> {
  return new Promise((resolve, reject) =>
    uni.login({
      provider: "weixin",
      success(res) {
        if (res.code) resolve(res.code);
        else reject(new Error("uni.login 未返回 code"));
      },
      fail: reject,
    }),
  );
}
/** 游客标记（IKC4IN 追加）：未绑定判定一次后本会话不再重复静默登录——
 *  切 tab/回页每次 onShow 都打 wechat-login 会把 10 次/分 限流烧光，
 *  用户侧表现为「操作太频繁，请一分钟后再试」。进登录页即清除（主动登录意图）。 */
const GUEST_FLAG = "staffGuestMode";
export function clearGuestFlag() {
  uni.removeStorageSync(GUEST_FLAG);
}
/**
 * 员工会话（IK8W5Q 正式通道）：微信直登，openid 未绑定 Staff 时由登录页
 * 承接工号绑定表单。H5 演示通道（test-login）已随 IK9JHP 后端端点删除
 * 而清除，本端只保留微信小程序一个端。
 */
export const useSessionStore = defineStore("staff-session", () => {
  const role = ref<StaffRole>(
    (uni.getStorageSync("staffRole") as StaffRole) || "building-manager",
  );
  type Login = Awaited<ReturnType<typeof api.wechatStaffLogin>>;
  let loginInFlight: { token: string; result: Promise<Login> } | undefined;
  let lastLogin: { token: string; staffId: string } | undefined;
  let attempt = 0;
  function applyLogin(r: Login) {
    lastLogin = { token: r.token, staffId: r.user.id };
    uni.setStorageSync("staffToken", r.token);
    uni.setStorageSync("staffTokenRole", r.user.role);
    role.value = r.user.role;
    uni.setStorageSync("staffRole", r.user.role);
  }
  /** 微信正式通道：微信直登；openid 未绑定时抛 StaffBindRequiredError 由登录页承接 */
  function loginByWechat(): Promise<Login> {
    const token = uni.getStorageSync("staffToken") as string;
    if (loginInFlight?.token === token) return loginInFlight.result;
    const version = ++attempt;
    const validAttempt = () => version === attempt && token === uni.getStorageSync("staffToken");
    const result = (async () => {
      try {
        const code = await wxLoginCode();
        const r = await api.wechatStaffLogin(code);
        if (!validAttempt()) throw new Error("登录会话已变更");
        applyLogin(r);
        clearGuestFlag();
        return r;
      } catch (e) {
        if (validAttempt() && isBindRequired(e)) {
          uni.setStorageSync(GUEST_FLAG, "1");
          throw new StaffBindRequiredError();
        }
        throw e;
      }
    })().finally(() => {
      if (loginInFlight?.result === result) loginInFlight = undefined;
    });
    loginInFlight = { token, result };
    return result;
  }
  async function renew(expired: string, verifiedId?: string) {
    if (uni.getStorageSync("staffToken") !== expired) throw new Error("登录会话已变更");
    const staffId = verifiedId ?? (lastLogin?.token === expired ? lastLogin.staffId : undefined);
    const r = await loginByWechat();
    if (r.token !== uni.getStorageSync("staffToken")) throw new Error("登录会话已变更");
    return { token: r.token, sameStaff: !!staffId && staffId === r.user.id };
  }
  /** 首次绑定：工号+姓名换绑 openid，绑定即登录 */
  async function bindByWechat(staffNo: string, name: string) {
    const version = ++attempt;
    const token = uni.getStorageSync("staffToken");
    const code = await wxLoginCode();
    const r = await api.staffBind(code, staffNo, name);
    if (attempt !== version || token !== uni.getStorageSync("staffToken")) throw new Error("登录会话已变更");
    applyLogin(r);
    clearGuestFlag();
  }
  /**
   * 确保已登录（IKC4IN 微信审核整改）：去掉「未登录强制 reLaunch 登录页」
   * 副作用——打开小程序必须先可浏览（游客可看功能引导），登录改为用户
   * 自主点击「员工登录」后进登录页。未登录/未绑定时静默尝试直登一次，
   * 失败仅抛错，由各页面展示各自的访客态；游客标记存在时不再重复请求。
   */
  async function ensure() {
    const token = uni.getStorageSync("staffToken");
    if (token) {
      role.value = (uni.getStorageSync("staffTokenRole") as StaffRole) || role.value;
      return;
    }
    if (uni.getStorageSync(GUEST_FLAG)) throw new StaffBindRequiredError();
    try {
      await loginByWechat();
    } catch (e) {
      // 未绑定（游客）或其他失败：不再跳登录页，交页面 guest 态承接
      throw e;
    }
  }
  return {
    role,
    renew,
    loginByWechat,
    bindByWechat,
    ensure,
  };
});
