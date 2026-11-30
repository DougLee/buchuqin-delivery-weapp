<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { onHide, onShow } from "@dcloudio/uni-app";
import { api } from "../../api";
import { isRetryable } from "../../api/request";
import { useSessionStore, isBindRequired } from "../../stores/session";
import {
  fetchQuota,
  getCachedQuota,
  grantTimes,
  notifyAuthReady,
  gzhQrcodeOf,
  setNotifyTemplateId,
} from "../../utils/notifyQuota";
import { isManagerRole } from "../../types";
import type { Performance, StaffProfile, StaffStatus } from "../../types";
/* V4 夜宵模式：本页为白天/夜宵共享 tab 页——夜宵模式渲染深色主题变体 +
   夜宵经营分组（楼长资格），白天端渲染零变化 */
import NightTabBar from "../../components/NightTabBar.vue";
import { canManageNightStore, canViewNightHistory, clearWorkspaceSelection, currentBizContext, fetchBizContext, workspaceOf, type BizContext } from "../../utils/nightMode";
import { businessScopeKey } from "../../utils/workspaceScope";
import { nightStoreStatusText } from "../../utils/night";
import { fenToYuan } from "../../utils/money";
import type { NightDashboard } from "../../types";
const session = useSessionStore(),
  profile = ref<StaffProfile>(),
  performance = ref<Performance>(),
  /** IK8W5V：加载失败标记，展示重试入口避免页面永久空白 */
  /** 访客态（IKC4IN）：未绑定员工先浏览引导，登录自主点击 */
  guest = ref(false),
  error = ref(false),
  /** 首屏加载中（IK9VF8）：驱动骨架屏，对齐 tasks/income 标准 */
  loading = ref(false);
const statusDesc: Record<StaffStatus, string> = {
  online: "当前可接收新任务",
  paused: "暂停中，暂不派新单",
  offline: "已下线休息",
};
const statusText: Record<StaffStatus, string> = {
  online: "接单中",
  paused: "暂停接单",
  offline: "已下线",
};
/** IK8W5V：优秀履约员徽章按真实绩效（准时率≥95）显示，不再常亮 */
const excellent = computed(
  () => (performance.value?.onTimeRate ?? 0) >= 95,
);
let scope = "";
let visit = 0;
let profileRevision = 0;
let visible = false;
const performanceError = ref(false);
const staffRole = computed(() => currentBizContext()?.staffRole ?? session.role);
function clearData() {
  profile.value = undefined;
  performance.value = undefined;
  performanceError.value = false;
  quota.value = null;
  gzhBound.value = null;
  nightDash.value = undefined;
  nightProductCount.value = undefined;
  aftersalePending.value = 0;
  phoneSheetOpen.value = false;
}
function isCurrent(run: number) {
  return run === visit && !!scope && scope === businessScopeKey(currentBizContext());
}
async function loadPerformance(run: number) {
  performanceError.value = false;
  try {
    const result = await api.performance(staffRole.value);
    if (isCurrent(run) && dayDuty.value) performance.value = result;
  } catch (e) {
    if (!isCurrent(run)) return;
    performanceError.value = isRetryable(e);
    if (!performanceError.value) performance.value = undefined;
  }
}
async function load() {
  const run = ++visit;
  const cached = currentBizContext();
  bindScope(cached);
  // 旧 API 未带校区/楼栋/门店标识时无法判断调配，回访保守重取。
  if (cached?.buildingId === undefined || !cached.campusId || cached.nightStoreId === undefined) clearData();
  guest.value = false;
  error.value = false;
  loading.value = !profile.value;
  try {
    await session.ensure();
    if (run !== visit) return;
    const ctx = await fetchBizContext();
    if (run !== visit) return;
    bindScope(ctx);
    if (!scope) { error.value = true; return; }
    // 优先发出员工资料请求；绩效和经营摘要各自刷新。
    const revision = profileRevision;
    const profileRequest = api.profile(staffRole.value);
    if (dayDuty.value) void loadPerformance(run);
    if (hasNightStore.value) void loadNightSummary(run);
    const result = await profileRequest;
    if (!isCurrent(run)) return;
    if (revision === profileRevision) profile.value = result;
    setNotifyTemplateId(result.notifyTemplateId);
    void loadQuota(run);
  } catch (e) {
    if (run !== visit) return;
    if (isBindRequired(e)) {
      clearData();
      guest.value = true;
      applyNightChrome(false);
    } else {
      if (!isRetryable(e)) clearData();
      error.value = true;
    }
  } finally {
    if (run === visit) loading.value = false;
  }
}
/* ---------- IKDQP9 接单通知额度卡：常显，「＋补充」一次攒 5 条可连点 ---------- */
const quota = ref<number | null>(null);
const adding = ref(false);
/** IKI3ZP：服务号绑定状态（null=未拉到不显示引导）；二维码未配置则整块不出现 */
const gzhBound = ref<boolean | null>(null);
/** IKP34J：二维码按员工所属组织解析（未配置回落平台兜底），空串不展示引导 */
const gzhQrcode = computed(() => gzhQrcodeOf(profile.value));
async function loadQuota(run: number) {
  try {
    const info = await fetchQuota();
    if (!isCurrent(run)) return;
    quota.value = info.quota;
    gzhBound.value = !!info.gzhBound;
  } catch {
    /* 静默：保留缓存值 */
  }
}
/** 引导关注服务号：长按识别二维码（previewImage 支持保存/识别） */
function showGzhQrcode() {
  if (gzhQrcode.value) uni.previewImage({ urls: [gzhQrcode.value] });
}
async function addQuota() {
  if (!notifyAuthReady()) return;
  if (adding.value) return;
  adding.value = true;
  // 一击一条（道哥反馈弹窗体验）：未勾「总是保持」每次授权必弹窗，
  // 一次攒 1 条由用户节奏自控；勾过的用户无窗可连点速攒
  const owner = scope;
  const ok = await grantTimes(1);
  adding.value = false;
  if (owner !== businessScopeKey(currentBizContext())) return;
  quota.value = getCachedQuota(); // grantTimes 内已刷新缓存，实时更新数字
  if (ok > 0) uni.showToast({ title: `已补充 ${ok} 条`, icon: "none" });
  else
    // C 场景兜底（道哥 2026-09-07）：零成功且没弹窗 = 大概率曾勾「总是保持」+
    // 拒绝，微信从此静默拒绝——app 内无法再弹授权，只能去微信设置里改回来
    uni.showToast({
      title: "未弹出授权窗？请到 微信→设置→订阅消息 开启「新订单提醒」",
      icon: "none",
      duration: 3500,
    });
}
/* ---------- V4 夜宵模式：深色变体 + 夜宵经营分组（纯增量，白天渲染零变化） ---------- */
/** 主题和Tab跟随当前工作台，正式楼长的手动选择优先于营业时段默认值。 */
const nightMode = ref(false);
const dayDuty = ref(true);
/** 夜宵经营入口仅向已绑定夜宵店的正式楼长展示。 */
const hasNightStore = ref(false);
const hasNightHistory = ref(false);
/** 分组实时摘要（押金/库存货值/额度/商品种数），拉不到显示 "--" */
const nightDash = ref<NightDashboard>();
const nightProductCount = ref<number>();
/** 夜宵经营分组摘要行 */
const nightDepositLine = computed(() =>
  nightDash.value ? `¥${fenToYuan(nightDash.value.deposit)} · 可进货额度 ¥${fenToYuan(Math.max(0, nightDash.value.deposit - nightDash.value.stockValue))}` : "押金与进货额度",
);
const nightStockLine = computed(() => {
  const d = nightDash.value;
  const kinds = nightProductCount.value;
  if (!d) return "库存货值与商品";
  const count = kinds === undefined ? "-- 种商品" : `${kinds} 种商品`;
  return `库存货值 ¥${fenToYuan(d.stockValue)} · ${count}`;
});
/** 夜宵售后待处理数（IKXW9K）：入口角标 + 摘要行 */
const aftersalePending = ref(0);
const aftersaleLine = computed(() =>
  aftersalePending.value ? `${aftersalePending.value} 单待处理` : "同意 · 拒绝 · 转交平台",
);
/** 夜宵模式导航栏与原生 tabBar 切换（仅 tab 页有效）：深底白字 / 恢复白天 */
let appliedNightChrome: boolean | undefined;
function applyNightChrome(on: boolean) {
  if (appliedNightChrome === on) return;
  appliedNightChrome = on;
  if (on) {
    uni.hideTabBar({ fail: () => {} });
    uni.setNavigationBarColor({
      frontColor: "#ffffff",
      backgroundColor: "#091913",
      fail: () => {},
    });
  } else {
    uni.showTabBar({ fail: () => {} });
    uni.setNavigationBarColor({
      frontColor: "#000000",
      backgroundColor: "#f8fbf8",
      fail: () => {},
    });
  }
}
async function loadNightSummary(run: number) {
  const [dashboard, products, summary] = await Promise.all([
    api.nightDashboard().catch(() => undefined),
    api.nightProducts().catch(() => undefined),
    api.nightAfterSalesSummary().catch(() => undefined),
  ]);
  if (!isCurrent(run) || !hasNightStore.value) return;
  if (dashboard) nightDash.value = dashboard;
  if (products) nightProductCount.value = products.length;
  if (summary) aftersalePending.value = summary.pending;
}
function bindScope(ctx?: BizContext) {
  const next = businessScopeKey(ctx);
  if (next !== scope) { scope = next; clearData(); }
  dayDuty.value = !!ctx?.staffId && ctx.dayDuty !== false;
  hasNightStore.value = canManageNightStore(ctx);
  hasNightHistory.value = !!ctx && !ctx.nightEnabled && canViewNightHistory(ctx);
  nightMode.value = !!ctx && workspaceOf(ctx) === "night";
  if (visible && ctx) applyNightChrome(nightMode.value || (!!ctx.staffId && !dayDuty.value));
}
function updateBusinessContext(ctx: BizContext) {
  const previous = scope;
  bindScope(ctx);
  if (previous === scope || (!previous && !error.value && !guest.value)) return;
  // 在查看期间调楼、撤销职责或退出账号时，废弃旧资料和所有在途摘要。
  visit++;
  if (visible && scope) void load();
  else { loading.value = false; error.value = visible; }
}
onMounted(() => uni.$on('business:context', updateBusinessContext));
onUnmounted(() => { visit++; uni.$off('business:context', updateBusinessContext); });
/** 夜宵分组行跳转（navigateTo 二级页，保留返回栈） */
const goNightPage = (url: string) => uni.navigateTo({ url });
onShow(() => { visible = true; return load(); });
onHide(() => { visible = false; appliedNightChrome = undefined; });
/** 访客登录入口（IKC4IN）：用户自主点击后进登录页 */
const goLogin = () => uni.navigateTo({ url: "/pages/login/index" });
/** 上下线切换（IKA57R，自首页迁入）：三态 ActionSheet + 确认，真实 staff.status */
const statusBusy = ref(false);
function toggleStatus() {
  if (statusBusy.value || !profile.value) return;
  const owner = scope;
  const options: Array<[StaffStatus, string]> = [
    ["online", "上线接单"],
    ["paused", "暂停接单"],
    ["offline", "下线休息"],
  ];
  uni.showActionSheet({
    itemList: options.map((o) => o[1]),
    success: ({ tapIndex }) => {
      const next = options[tapIndex];
      if (!next || next[0] === profile.value?.status) return;
      uni.showModal({
        title: "切换工作状态",
        content: `确定切换为「${next[1]}」吗？`,
        success: async (m) => {
          if (!m.confirm || statusBusy.value || owner !== businessScopeKey(currentBizContext())) return;
          statusBusy.value = true;
          try {
            const updated = await api.updateStatus(next[0]);
            if (owner !== businessScopeKey(currentBizContext()) || !profile.value) return;
            profileRevision++;
            profile.value = { ...profile.value, ...updated };
            uni.showToast({ title: `已${next[1]}`, icon: "success" });
          } catch {
            // ADR-0005(IKA00R)：失败原因 request 层已 toast，这里只防未处理拒绝
          } finally {
            statusBusy.value = false;
          }
        },
      });
    },
  });
}
/** 联系电话自助修改（道哥 2026-10-20 重设计）：点「修改」弹底部弹层——
 *  ①一键获取本机号（button open-type=getPhoneNumber，code 后端换号）
 *  ②手动输入（input + 同规校验）；双通道复用 applyPhone 回显 */
const phoneSaving = ref(false);
const phoneSheetOpen = ref(false);
const phoneInput = ref("");
function applyPhone(profile0: Partial<StaffProfile> | undefined, owner: string) {
  if (owner !== businessScopeKey(currentBizContext())) return;
  profileRevision++;
  if (profile0 && profile.value)
    profile.value = { ...profile.value, phone: profile0.phone ?? "" };
  phoneSheetOpen.value = false;
  uni.showToast({ title: "联系电话已更新", icon: "success" });
}
function editPhone() {
  if (phoneSaving.value || !profile.value) return;
  phoneInput.value = "";
  phoneSheetOpen.value = true;
}
/** 手动输入提交：同后端正则 /^[0-9-]{3,20}$/ 校验 */
async function submitPhoneInput() {
  const phone = phoneInput.value.trim();
  if (phoneSaving.value) return;
  if (!/^[0-9-]{3,20}$/.test(phone)) {
    uni.showToast({ title: "请输入正确的手机号或座机", icon: "none" });
    return;
  }
  const owner = scope;
  phoneSaving.value = true;
  try {
    applyPhone(await api.updateMyProfilePhone(phone), owner);
  } catch {
    // ADR-0005(IKA00R)：失败原因 request 层已 toast，这里只防未处理拒绝
  } finally {
    phoneSaving.value = false;
  }
}
/** 一键获取本机手机号：button open-type=getPhoneNumber 回调 code →
 *  后端换真实号并落档；用户拒绝授权静默返回 */
async function onWechatPhone(e: { detail: { code?: string; errMsg?: string } }) {
  const code = e.detail.code;
  if (!code || phoneSaving.value || !profile.value) return; // 拒绝授权/fail：静默
  const owner = scope;
  phoneSaving.value = true;
  try {
    applyPhone(await api.fetchMyPhoneByWechat(code), owner);
  } catch {
    uni.showToast({ title: "获取失败，请手动输入", icon: "none" });
  } finally {
    phoneSaving.value = false;
  }
}
/** 履约规范（IK9AX0）：原「帮助」行是带箭头的死菜单，点开真内容 */
function help() {
  uni.showModal({
    title: "履约规范速览",
    content:
      "1. 取货：到仓扫码/输编号，核对件数\n2. 交接：楼下与楼长当面交接确认\n3. 送达：敲门送达，上传凭证照\n4. 请假：至少提前 2 小时提交\n5. 异常：用户不在/拒收及时上报",
    showCancel: false,
    confirmText: "知道了",
  });
}
/** 退出登录（IK9U4H）：清登录态回首页访客引导态（IKC4IN：落地页保持
 *  可浏览内容，登录由用户从首页「员工登录」入口自主进入，规避审核风险）。
 *  IKC4IN 追加：真退出需调后端解绑 openid——只清本地 token 是假退出，
 *  回首页时静默 wx.login 会立即自动登回原账号（表现为「退出后仍有名字」）。 */
async function logout() {
  uni.showModal({
    title: "退出登录",
    content: "确定退出当前账号吗？退出后需重新使用工号绑定登录。",
    confirmColor: "#a74432",
    success: async (m) => {
      if (!m.confirm) return;
      // 解绑失败（网络等）也照常清本地态，避免卡在无法退出
      try {
        await api.wechatUnbind();
      } catch {
        /* request 层已 toast */
      }
      clearWorkspaceSelection();
      uni.removeStorageSync("staffToken");
      uni.reLaunch({ url: "/pages/index/index" });
    },
  });
}
</script>
<template>
  <!-- V4：四个渲染态根节点都带 profile--night 钩子（夜宵模式整页深色变体）；
       NightTabBar 在夜宵模式下常挂（原生 tabBar 已隐藏），白天端不渲染 -->
  <NightTabBar v-if="nightMode" active="profile" />
  <view v-if="error && !profile" class="page profile" :class="{ 'profile--night': nightMode }"
    ><view class="retry card" role="button" @tap="load"
      ><text class="retry__title">加载失败</text
      ><text class="retry__sub">网络异常或服务暂不可用，点击重试</text></view
    ></view
  >
  <!-- 首屏骨架（IK9VF8）：profile 卡 + KPI + 菜单占位 -->
  <view v-else-if="loading" class="page profile" :class="{ 'profile--night': nightMode }"
    ><view class="profile-skeleton__card" /><view class="profile-skeleton__kpi" /><view
      class="profile-skeleton__menu"
    /></view
  >
  <view v-else-if="guest" class="page profile" :class="{ 'profile--night': nightMode }">
    <view class="retry card" role="button" @tap="goLogin">
      <text class="retry__title">员工专用 · 个人中心</text>
      <text class="retry__sub">工号绑定后可查看个人信息与上下线状态，点击登录</text>
    </view>
  </view>
  <view v-else-if="profile" class="page profile" :class="{ 'profile--night': nightMode }"
    ><view v-if="error" class="muted" role="button" @tap="load">资料刷新失败，点击重试</view>
    <view class="profile-card"
      ><view class="person"
        ><view class="avatar"
          ><text>{{ profile.name.slice(0, 1) }}</text
          ><view class="avatar__dot"></view></view
        ><view
          ><text class="name">{{ profile.name }}</text
          ><text class="staff"
            >{{ profile.roleText }} · {{ profile.staffNo }}</text
          ></view
        ></view
      ><!-- IK8W5V：徽章按真实绩效（准时率≥95）显示 -->
<view v-if="dayDuty && excellent" class="badge">优秀履约员</view><view v-if="staffRole === 'intern-building-manager'" class="badge badge--intern">实习</view></view
    ><view v-if="!dayDuty && !hasNightStore" class="notify card"><text>当前没有可经营的夜宵店，请联系校区管理员。</text></view
    ><view v-if="dayDuty" class="kpi card"
      ><view
        ><text>{{ performance ? Math.round(performance.onTimeRate) + "%" : "—" }}</text
        ><text>准时率</text></view
      ><view
        ><text>{{
          performance?.proofRate == null
            ? "—"
            : `${Math.round(performance.proofRate)}%`
        }}</text
        ><text>凭证完整率</text></view
      ><view
        ><text>{{ performance?.completed ?? "—" }}</text
        ><text>今日完成</text></view
      ></view
    ><view v-if="dayDuty && performanceError" class="muted" role="button" @tap="load">绩效刷新失败，点击重试</view>
    <!-- IKIRO6 楼栋销量卡（激励看板）：本月订单数/本月销售额/今日销售额 -->
    <view
      v-if="dayDuty && isManagerRole(staffRole)"
      class="notify card gmv-card"
      ><view class="notify__icon gmv-icon"></view
      ><text class="notify__title">楼栋销量</text
      ><view class="gmv-nums"
        ><view class="gmv-nums__item"
          ><text class="gmv-nums__num">{{ performance ? (performance.monthOrders ?? 0) : "—" }}</text
          ><text class="gmv-nums__unit">本月订单</text></view
        ><view class="gmv-nums__item"
          ><text class="gmv-nums__num gmv-nums__num--gmv">¥{{
            performance ? ((performance.monthGmv ?? 0) / 100).toFixed(2) : "—"
          }}</text
          ><text class="gmv-nums__unit">本月销售额</text></view
        ><view class="gmv-nums__item"
          ><text class="gmv-nums__num">¥{{
            performance ? ((performance.todayGmv ?? 0) / 100).toFixed(2) : "—"
          }}</text
          ><text class="gmv-nums__unit">今日销售额</text></view
        ></view
      ></view
    >
<!-- 道哥 2026-09-09：楼长（含实习）也收到楼下推送，额度卡与骑手一致放开 -->
<view
      v-if="
        session.role === 'fulltime-rider' ||
        session.role === 'parttime-rider' ||
        isManagerRole(session.role)
      "
      class="notify card"
      ><view class="notify__icon"></view
      ><text class="notify__title">接单通知</text
      ><view class="notify__quota"
        ><text
          class="notify__num"
          :class="{ 'notify__num--zero': quota === 0 }"
          >{{ quota == null ? "—" : quota }}</text
        ><text class="notify__unit">条</text></view
      ><!-- +1 圆钮：一次攒一条可连点；::after 外扩命中区 --><button
        class="notify__add"
        :disabled="adding"
        :aria-label="adding ? '补充中' : '补充一条通知额度'"
        @tap="addQuota"
      >
        {{ adding ? "···" : "+1" }}
      </button></view
    ><!-- IKI3ZP 服务号引导：解析后二维码为空不显示（IKP34J 组织级）；已绑定显示状态不引导 -->
    <view
      v-if="gzhQrcode && gzhBound === false"
      class="notify card gzh-guide"
      role="button"
      aria-label="关注服务号，新单通知不漏单"
      @tap="showGzhQrcode"
      ><view class="notify__icon"></view
      ><view class="gzh-guide__text"
        ><text class="gzh-guide__title">关注服务号 · 新单通知不漏单</text
        ><text class="gzh-guide__sub">点开二维码，长按识别关注，无需攒额度</text></view
      ><text class="gzh-guide__arrow">›</text></view
    >
    <view
      v-else-if="gzhQrcode && gzhBound"
      class="notify card gzh-guide gzh-guide--done"
      ><view class="notify__icon"></view
      ><text class="gzh-guide__title">服务号通知已开启</text></view
    >
    <!-- V4 夜宵经营分组（画面④）：与白天分组同款白卡行，仅月牙小标识别；
         仅「有夜宵店（楼长资格）」渲染，配送员不渲染；三行带实时数据摘要 -->
    <view v-if="hasNightHistory" class="menu card night-group">
      <view class="night-group__head"><text class="night-group__title">夜宵历史与待办</text></view>
      <view role="button" @tap="goNightPage('/pages/night/orders-tab')"><view class="menu__body"><text>历史订单与配送收尾</text></view><text class="link-chip">查看</text></view>
      <view role="button" @tap="goNightPage('/pages/night/stock-orders')"><view class="menu__body"><text>备货进度与待收货</text></view><text class="link-chip">核对</text></view>
      <view role="button" @tap="goNightPage('/pages/night/deposit')"><view class="menu__body"><text>押金记录</text></view><text class="link-chip">查看</text></view>
      <view role="button" @tap="goNightPage('/pages/night/income-tab')"><view class="menu__body"><text>历史收入</text></view><text class="link-chip">查看</text></view>
      <view role="button" @tap="goNightPage('/pages/night/inventory')"><view class="menu__body"><text>盘点审核记录与库存流水</text></view><text class="link-chip">查看</text></view>
    </view>
    <view v-if="hasNightStore" class="menu card night-group">
      <view class="night-group__head">
        <view class="night-group__moon"></view>
        <text class="night-group__title">夜宵经营{{ nightDash?.store.buildingName ? ` · ${nightDash.store.buildingName}店` : "" }}</text>
        <text v-if="nightDash" class="night-group__chip" :class="{ 'night-group__chip--on': nightDash.store.status === 'open' }">{{
          nightStoreStatusText(nightDash.store.status)
        }}</text>
      </view>
      <view role="button" @tap="goNightPage('/pages/night/deposit')"
        ><view class="menu__icon night-ic-deposit"></view
        ><view class="menu__body"
          ><text>押金</text><text>{{ nightDepositLine }}</text></view
        ><text class="link-chip">进入</text></view
      >
      <view role="button" @tap="goNightPage('/pages/night/stock')"
        ><view class="menu__icon night-ic-stock"></view
        ><view class="menu__body"
          ><text>进货备货</text><text>{{ nightStockLine }}</text></view
        ><text class="link-chip">进入</text></view
      >
      <view role="button" @tap="goNightPage('/pages/night/aftersales')"
        ><view class="menu__icon night-ic-goods"></view
        ><view class="menu__body"
          ><text>售后处理</text><text>{{ aftersaleLine }}</text></view
        ><text v-if="aftersalePending" class="night-group__badge">{{
          aftersalePending > 99 ? "99+" : aftersalePending
        }}</text></view
      >
      <view role="button" @tap="goNightPage('/pages/night/products')"
        ><view class="menu__icon night-ic-goods"></view
        ><view class="menu__body"
          ><text>商品管理</text><text>上下架 · 停售以后台为准</text></view
        ><text class="link-chip">进入</text></view
      >
      <view role="button" @tap="goNightPage('/pages/night/stock-orders')"><view class="menu__icon night-ic-stock"></view><view class="menu__body"><text>备货进度与收货</text><text>审核进度 · 核对实收数量</text></view><text class="link-chip">进入</text></view>
      <view role="button" @tap="goNightPage('/pages/night/inventory')"><view class="menu__icon night-ic-goods"></view><view class="menu__body"><text>库存盘点与报损</text><text>申报差异 · 审核记录 · 库存流水</text></view><text class="link-chip">进入</text></view>
    </view>
<view class="section-title"
      ><view
        ><text class="kicker">ACCOUNT</text
        ><text class="section-title__main">履约设置</text></view
      ></view
    ><view class="menu card"
      ><view v-if="dayDuty" role="button" @tap="uni.navigateTo({ url: '/pages/leave/index' })"
        ><view class="menu__icon calendar"></view
        ><view class="menu__body"
          ><text>请假与跨楼调配</text
          ><text>排班、请假、接受临时调配</text></view
        ><!-- IK9VQ2：chevron 形状即 >，改 chip 动作暗示 -->
<text class="link-chip">去申请</text></view
      ><!-- IK9AX0：服务楼栋是信息展示行，去掉误导导航的箭头 -->
<!-- IKAJT4：归属校区信息行（接口下发，楼栋归属校区一并可见） -->
<view
        ><view class="menu__icon building"></view
        ><view class="menu__body"
          ><text>归属校区</text
          ><text>{{
            [profile.campusName, profile.campusWarehouseName]
              .filter(Boolean)
              .join(' · ') || '—'
          }}</text></view
        ></view
      >
<view v-if="dayDuty"
        ><view class="menu__icon building"></view
        ><view class="menu__body"
          ><text>服务楼栋</text><text>{{ profile.building }}</text></view
        ></view
      ><!-- IKP0AP：联系电话信息行（空=未设置），点修改弹底部弹层（一键
          获取本机号 + 手动输入双通道，道哥 2026-10-20 重设计） --><view
        role="button"
        @tap="editPhone"
        ><view class="menu__icon phone"></view
        ><view class="menu__body"
          ><text>联系电话</text
          ><text>{{ profile.phone || "未设置" }}</text></view
        ><text class="link-chip">修改</text></view
      ><!-- IKA57R：状态设置入口移到本页，点击直接切换（原首页入口被胶囊遮挡） --><view
        role="button"
        v-if="dayDuty"
        @tap="toggleStatus"
        ><view class="menu__icon pulse"></view
        ><view class="menu__body"
          ><text>工作状态</text
          ><text>{{ statusDesc[profile.status] }}，点击切换</text></view
        ><text class="online-text">{{ statusText[profile.status] }}</text></view
      ><!-- IK9AX0：帮助行接真内容（规范速览弹窗），不再是死箭头 -->
<view role="button" @tap="help"
        ><view class="menu__icon help"></view
        ><view class="menu__body"
          ><text>履约规范与帮助</text><text>标准流程速览</text></view
        ><text class="link-chip">查看</text></view
      ><!-- IK9U4H：退出登录入口 -->
<view role="button" class="menu__logout" @tap="logout"
        ><view class="menu__icon logout"></view
        ><view class="menu__body"
          ><text>退出登录</text><text>清除本机登录态并返回登录页</text></view
        ></view
      ></view
    ><!-- IK9U49：删「履约支持 09:00-22:30」底栏 --></view
  ><!-- 修改联系电话弹层（道哥 2026-10-20）：底部弹出，一键获取本机号
      （微信原生授权）与手动输入双通道 -->
  <view
    v-if="phoneSheetOpen"
    class="phone-sheet-mask"
    @tap="phoneSheetOpen = false"
    ><view class="phone-sheet" @tap.stop
      ><view class="phone-sheet__head"
        ><text class="phone-sheet__title">修改联系电话</text
        ><text
          class="phone-sheet__close"
          role="button"
          @tap="phoneSheetOpen = false">✕</text></view
      ><text class="phone-sheet__current"
        >当前：{{ profile?.phone || "未设置" }}</text
      ><button
        class="phone-sheet__wechat"
        open-type="getPhoneNumber"
        :disabled="phoneSaving"
        @getphonenumber="onWechatPhone"
        ><view class="phone-sheet__wechat-icon"></view
        >一键获取本机手机号</button
      ><view class="phone-sheet__divider"><text>或手动输入</text></view
      ><input
        v-model="phoneInput"
        class="phone-sheet__input"
        type="text"
        maxlength="20"
        placeholder="手机号或座机，如 138xxxx5678"
        placeholder-class="phone-sheet__ph"
      /><button
        class="phone-sheet__submit"
        :disabled="phoneSaving || !phoneInput.trim()"
        @tap="submitPhoneInput"
        >{{ phoneSaving ? "保存中…" : "保存" }}</button
      ></view
    ></view
  >
</template>
<style scoped lang="scss">
/* 修改联系电话弹层（道哥 2026-10-20）：底部弹出卡片，品牌绿语言——
   一键获取大按钮（纯 CSS 手机图标）+ 分隔线 + 手输确认，双通道一屏完成 */
.phone-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(6, 46, 35, 0.45);
  display: flex;
  align-items: flex-end;
}
.phone-sheet {
  width: 100%;
  background: #fff;
  border-radius: 34rpx 34rpx 0 0;
  padding: 34rpx 34rpx calc(40rpx + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
}
.phone-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.phone-sheet__title {
  font-size: 32rpx;
  font-weight: 800;
  color: #153628;
}
.phone-sheet__close {
  padding: 8rpx;
  font-size: 28rpx;
  color: #8a978f;
}
.phone-sheet__current {
  margin-top: 10rpx;
  font-size: 23rpx;
  color: #8a978f;
}
.phone-sheet__wechat {
  margin-top: 28rpx;
  height: 92rpx;
  border-radius: 46rpx;
  background: linear-gradient(135deg, #07883b, #25b95a);
  color: #fff;
  font-size: 30rpx;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12rpx;
  border: none;
  box-shadow: 0 10rpx 24rpx rgba(7, 136, 59, 0.18);
}
.phone-sheet__wechat::after {
  border: none;
}
.phone-sheet__wechat[disabled] {
  opacity: 0.6;
  color: #fff;
  background: linear-gradient(135deg, #07883b, #25b95a);
}
/* 纯 CSS 手机图标（对齐项目 icon 语言，不用 emoji） */
.phone-sheet__wechat-icon {
  width: 20rpx;
  height: 30rpx;
  border: 3rpx solid #fff;
  border-radius: 6rpx;
  position: relative;
}
.phone-sheet__wechat-icon::after {
  content: "";
  position: absolute;
  bottom: 3rpx;
  left: 50%;
  width: 6rpx;
  height: 4rpx;
  background: #fff;
  border-radius: 1rpx;
  transform: translateX(-50%);
}
.phone-sheet__divider {
  display: flex;
  align-items: center;
  gap: 18rpx;
  margin: 30rpx 0;
  color: #b9c4bd;
  font-size: 22rpx;
}
.phone-sheet__divider::before,
.phone-sheet__divider::after {
  content: "";
  flex: 1;
  height: 1rpx;
  background: #eef3ef;
}
.phone-sheet__input {
  height: 88rpx;
  border: 2rpx solid #e8ece8;
  border-radius: 20rpx;
  padding: 0 28rpx;
  font-size: 28rpx;
  background: #fafbfa;
}
.phone-sheet__ph {
  color: #b9c4bd;
}
.phone-sheet__submit {
  margin-top: 24rpx;
  height: 88rpx;
  border-radius: 44rpx;
  background: #f0f5f1;
  color: #0b4b36;
  font-size: 30rpx;
  font-weight: 700;
  border: none;
}
.phone-sheet__submit::after {
  border: none;
}
.phone-sheet__submit[disabled] {
  opacity: 0.45;
  color: #0b4b36;
  background: #f0f5f1;
}
@import "../../styles/theme.scss";
.profile {
  padding-top: 42rpx;
  background:
    radial-gradient(
      circle at 80% 5%,
      rgba(185, 242, 39, 0.27),
      transparent 28%
    ),
    linear-gradient(180deg, #dcefe2 0, $paper 520rpx);
}
.profile-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 32rpx;
  border-radius: 34rpx;
  background: $primary-dark;
  color: #fff;
}
.person {
  display: flex;
  align-items: center;
  gap: 20rpx;
}
.avatar {
  position: relative;
  width: 104rpx;
  height: 104rpx;
  border-radius: 30rpx;
  background: $lime;
  color: $primary-dark;
  display: grid;
  place-items: center;
  font-size: 45rpx;
  font-weight: 900;
}
.avatar__dot {
  position: absolute;
  right: -5rpx;
  bottom: -5rpx;
  width: 23rpx;
  height: 23rpx;
  border: 5rpx solid $primary-dark;
  background: $primary;
  border-radius: 50%;
}
.name,
.staff {
  display: block;
}
.name {
  font-size: 38rpx;
  font-weight: 900;
}
.staff {
  font-size: 20rpx;
  opacity: 0.65;
  margin-top: 3rpx;
}
.badge {
  padding: 8rpx 14rpx;
  border-radius: 999rpx;
  background: rgba(185, 242, 39, 0.14);
  color: $lime;
  font-size: 20rpx;
  font-weight: 800;
}
/* IKEAGE：实习楼长徽章（绿色系区分优秀履约员黄绿） */
.badge--intern {
  background: rgba(37, 185, 90, 0.12);
  color: #07883b;
}
.kpi {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: 22rpx 0;
  padding: 25rpx 6rpx;
  text-align: center;
}
.kpi > view + view {
  border-left: 2rpx solid $line;
}
.kpi text {
  display: block;
}
.kpi text:first-child {
  font-size: 31rpx;
  font-weight: 900;
  color: $primary-dark;
}
.kpi text:last-child {
  font-size: 20rpx;
  color: $muted;
  margin-top: 4rpx;
}
.kicker {
  display: block;
  color: $primary;
  font-size: 20rpx;
  font-weight: 900;
  letter-spacing: 3rpx;
}
.menu {
  padding: 2rpx 24rpx;
}
.menu > view {
  min-height: 124rpx;
  display: flex;
  align-items: center;
  gap: 18rpx;
  border-bottom: 2rpx solid $line;
}
.menu > view:last-child {
  border-bottom: none;
}
.menu__icon {
  width: 64rpx;
  height: 64rpx;
  border-radius: 19rpx;
  background: $soft;
  position: relative;
}
/* 菜单图标 CSS 绘制（IK9VF8）：替代 "31"/"5F"/"ON" 文本假图标 */
/* 日历：圆角外框 + 顶部双穿孔针 */
.calendar:before {
  content: "";
  position: absolute;
  left: 13rpx;
  right: 13rpx;
  top: 17rpx;
  bottom: 9rpx;
  border: 4rpx solid $primary-dark;
  border-radius: 8rpx;
}
.calendar:after {
  content: "";
  position: absolute;
  left: 21rpx;
  right: 21rpx;
  top: 11rpx;
  height: 12rpx;
  border-left: 4rpx solid $primary-dark;
  border-right: 4rpx solid $primary-dark;
  border-radius: 2rpx;
}
/* 楼栋：高矮双楼剪影 */
.building:before {
  content: "";
  position: absolute;
  left: 12rpx;
  top: 12rpx;
  width: 20rpx;
  height: 36rpx;
  border: 4rpx solid $primary-dark;
  border-radius: 6rpx 6rpx 0 0;
}
.building:after {
  content: "";
  position: absolute;
  right: 11rpx;
  bottom: 12rpx;
  width: 14rpx;
  height: 24rpx;
  border: 4rpx solid $primary-dark;
  border-radius: 6rpx 6rpx 0 0;
}
/* 工作状态：实心点 + 扩散环（与首页 online__dot 同语义） */
.pulse:before {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 18rpx;
  height: 18rpx;
  margin: -9rpx 0 0 -9rpx;
  border-radius: 50%;
  background: $primary;
}
.pulse:after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 34rpx;
  height: 34rpx;
  margin: -17rpx 0 0 -17rpx;
  border-radius: 50%;
  border: 4rpx solid rgba(7, 136, 59, 0.28);
}
/* 电话（IKP0AP）：竖机身圆角轮廓 + 底部按键点，同菜单 CSS 图标语言 */
.phone:before {
  content: "";
  position: absolute;
  left: 16rpx;
  top: 11rpx;
  bottom: 11rpx;
  width: 24rpx;
  border: 4rpx solid $primary-dark;
  border-radius: 9rpx;
}
.phone:after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: 17rpx;
  width: 12rpx;
  height: 4rpx;
  margin-left: -6rpx;
  border-radius: 2rpx;
  background: $primary-dark;
}
/* 帮助/退出：ASCII 字形全机型稳定，圆环包裹成 icon 观感 */
.help:before,
.logout:before {
  position: absolute;
  inset: 8rpx;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 4rpx solid $primary-dark;
  font-size: 24rpx;
  font-weight: 900;
  color: $primary-dark;
}
.help:before {
  content: "?";
}
.logout:before {
  content: "×";
  border-color: #a74432;
  color: #a74432;
}
.menu__logout {
  color: #a74432;
}
.menu__logout .menu__body text {
  color: #a74432;
}
.retry {
  text-align: center;
  padding: 120rpx 30rpx;
}
.retry__title,
.retry__sub {
  display: block;
}
.retry__title {
  font-weight: 900;
  color: $primary-dark;
}
.retry__sub {
  font-size: 21rpx;
  color: $muted;
  margin-top: 8rpx;
}
/* 首屏骨架（IK9VF8）：shimmer 与 tasks/income 同款 */
.profile-skeleton__card,
.profile-skeleton__kpi,
.profile-skeleton__menu {
  border-radius: 34rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: profile-pulse 1.2s infinite;
}
.profile-skeleton__card {
  height: 168rpx;
}
.profile-skeleton__kpi {
  height: 150rpx;
  margin-top: 22rpx;
}
.profile-skeleton__menu {
  height: 480rpx;
  margin-top: 22rpx;
  border-radius: 30rpx;
}
@keyframes profile-pulse {
  50% {
    opacity: 0.55;
  }
}
.menu__body {
  flex: 1;
}
.menu__body text {
  display: block;
}
.menu__body text:first-child {
  font-weight: 800;
}
.menu__body text:last-child {
  font-size: 20rpx;
  color: $muted;
  margin-top: 3rpx;
}
.online-text {
  color: $primary;
  font-size: 22rpx;
  font-weight: 900;
}
/* ---------- IKDQP9 接单通知额度卡 ---------- */
.notify {
  display: flex;
  align-items: center;
  gap: 18rpx;
  margin: 0 0 22rpx;
  padding: 24rpx;
}
.notify__quota {
  margin-left: auto;
  display: flex;
  align-items: baseline;
  gap: 4rpx;
}
.notify__unit {
  font-size: 20rpx;
  color: #667069;
}
/* 铃铛图形（CSS 绘制）：与工作台低水位条同语义，绿系 */
.notify__icon {
  flex: 0 0 64rpx;
  width: 64rpx;
  height: 64rpx;
  border-radius: 19rpx;
  background: $soft;
  position: relative;
}
.notify__icon:before {
  content: "";
  position: absolute;
  left: 15rpx;
  right: 15rpx;
  top: 13rpx;
  height: 24rpx;
  border: 5rpx solid $primary-dark;
  border-bottom: none;
  border-radius: 14rpx 14rpx 4rpx 4rpx;
}
.notify__icon:after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: 11rpx;
  width: 12rpx;
  height: 12rpx;
  margin-left: -6rpx;
  border-radius: 50%;
  background: $primary-dark;
}
.notify__title {
  font-size: 28rpx;
  font-weight: 800;
  color: $ink;
}
.notify__num {
  font-size: 40rpx;
  font-weight: 900;
  color: $primary-dark;
  line-height: 1;
}
.notify__num--zero {
  color: $danger;
}
.notify__add {
  position: relative;
  min-height: 60rpx;
  width: 88rpx;
  margin: 0;
  padding: 0;
  border-radius: 999rpx;
  background: linear-gradient(150deg, #25b95a, #07883b);
  color: #fff;
  font-size: 26rpx;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6rpx 16rpx rgba(7, 136, 59, 0.25);
  transition: transform 0.12s ease;
}
/* 触控外扩（counter 同款）：60rpx 视觉 + 88rpx 命中 */
.notify__add::after {
  content: "";
  position: absolute;
  inset: -14rpx;
}
.notify__add:active {
  transform: scale(0.9);
}
.notify__add[disabled] {
  opacity: 0.6;
}
.notify__add:active {
  opacity: 0.85;
}

.gmv-icon {
  background: $primary;
}
.gmv-nums {
  display: flex;
  flex: 1;
  justify-content: space-around;
  align-items: center;
}
.gmv-nums__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4rpx;
}
.gmv-nums__num {
  font-size: 30rpx;
  font-weight: 900;
  color: $ink;
}
.gmv-nums__num--gmv {
  color: $primary-dark;
}
.gmv-nums__unit {
  font-size: 20rpx;
  color: #9aa39d;
}
/* IKI3ZP 服务号引导：未绑定引导扫码（点击预览二维码长按识别），已绑定显示完成态 */
.gzh-guide {
  cursor: pointer;
}
.gzh-guide__text {
  flex: 1;
  min-width: 0;
}
.gzh-guide__title {
  display: block;
  font-size: 26rpx;
  font-weight: 800;
  color: $ink;
}
.gzh-guide__sub {
  display: block;
  font-size: 21rpx;
  color: #667069;
  margin-top: 6rpx;
}
.gzh-guide__arrow {
  font-size: 40rpx;
  color: #9aa39d;
}
.gzh-guide--done .gzh-guide__title {
  color: $primary-dark;
}

/* ========== V4 夜宵模式深色变体（规格 6 token）：仅 .profile--night 生效，
   白天端选择器不受影响；覆盖底色/卡面/文字色，布局与行高零变化 ========== */
@import "../../styles/night.scss";
.profile--night {
  @include nb-page;
}
.profile--night.profile {
  @include nb-page;
}
/* 头卡 → pf-head 暗绿渐变 + 细描边 */
.profile--night .profile-card {
  @include nb-hero;
  position: relative;
  overflow: hidden;
}
.profile--night .profile-card:after {
  content: "";
  position: absolute;
  width: 260rpx;
  height: 180rpx;
  right: -80rpx;
  bottom: -100rpx;
  border: 1px solid rgba(223, 228, 162, 0.18);
  border-radius: 50%;
  transform: rotate(-32deg);
  pointer-events: none;
}
.profile--night .avatar {
  background: $nb-gold;
  color: $nb-gold-ink;
}
.profile--night .avatar__dot {
  border-color: #15241b;
  background: $nb-gold;
}
.profile--night .badge {
  background: rgba(255, 215, 94, 0.14);
  color: $nb-gold;
}
.profile--night .badge--intern {
  background: rgba(74, 222, 128, 0.12);
  color: $nb-success;
}
/* 通用卡 → 深卡 */
.profile--night .kpi,
.profile--night .notify,
.profile--night .menu,
.profile--night .retry {
  @include nb-card;
}
.profile--night .kpi > view + view,
.profile--night .menu > view {
  border-color: rgba(255, 255, 255, 0.06);
}
.profile--night .kpi text:first-child {
  color: $nb-text;
}
.profile--night .kpi text:last-child {
  color: $nb-text-sub;
}
.profile--night .retry__title {
  color: $nb-text;
}
.profile--night .retry__sub {
  color: $nb-text-sub;
}
.profile--night .menu__body text:first-child {
  color: $nb-text;
}
.profile--night .menu__body text:last-child {
  color: $nb-text-sub;
}
.profile--night .menu__icon {
  background: rgba(255, 255, 255, 0.08);
}
.profile--night .notify__num {
  color: $nb-gold;
}
.profile--night .notify__title {
  color: $nb-text;
}
.profile--night .notify__unit {
  color: $nb-text-sub;
}
.profile--night .notify__icon {
  background: rgba(255, 215, 94, 0.12);
}
.profile--night .notify__icon:before,
.profile--night .notify__icon:after {
  background: $nb-gold;
}
.profile--night .notify__icon:before {
  background: transparent;
  border-color: $nb-gold;
}
.profile--night .gmv-nums__num {
  color: $nb-text;
}
.profile--night .gmv-nums__num--gmv {
  color: $nb-gold;
}
.profile--night .gmv-nums__unit {
  color: $nb-text-sub;
}
.profile--night .gmv-icon {
  background: rgba(255, 215, 94, 0.12);
}
.profile--night .gzh-guide__title {
  color: $nb-text;
}
.profile--night .gzh-guide__sub {
  color: $nb-text-sub;
}
.profile--night .gzh-guide__arrow {
  color: $nb-text-dim;
}
.profile--night .online-text {
  color: $nb-success;
}
.profile--night .kicker {
  color: $nb-gold;
}
.profile--night .link-chip {
  background: rgba(255, 215, 94, 0.12);
  color: $nb-gold;
}
.profile--night .menu__logout,
.profile--night .menu__logout .menu__body text {
  color: $nb-danger;
}
.profile--night .help:before {
  border-color: $nb-gold;
  color: $nb-gold;
}
.profile--night .logout:before {
  border-color: $nb-danger;
  color: $nb-danger;
}
/* 白天菜单图标在深色下的描边色（before/after 均用 $primary-dark 画线） */
.profile--night .menu__icon:before,
.profile--night .menu__icon:after {
  border-color: $nb-gold;
}
.profile--night .pulse:before {
  background: $nb-success;
}
.profile--night .pulse:after {
  border-color: rgba(74, 222, 128, 0.28);
}
.profile--night .notify__add {
  background: $nb-gold;
  color: $nb-gold-ink;
}
/* 骨架 shimmer 深色 */
.profile--night .profile-skeleton__card,
.profile--night .profile-skeleton__kpi,
.profile--night .profile-skeleton__menu {
  background: linear-gradient(90deg, #121a15, #1a241d, #121a15);
}
/* 电话弹层深色（夜宵模式下弹出观感一致；白天端不受影响） */
.profile--night ~ .phone-sheet-mask {
  background: rgba(0, 0, 0, 0.6);
}
.profile--night ~ .phone-sheet-mask .phone-sheet {
  @include nb-card;
}
.profile--night ~ .phone-sheet-mask .phone-sheet__title {
  color: #eef4ef;
}
.profile--night ~ .phone-sheet-mask .phone-sheet__close,
.profile--night ~ .phone-sheet-mask .phone-sheet__current {
  color: $nb-text-sub;
}
.profile--night ~ .phone-sheet-mask .phone-sheet__divider {
  color: #5d6f63;
}
.profile--night ~ .phone-sheet-mask .phone-sheet__divider::before,
.profile--night ~ .phone-sheet-mask .phone-sheet__divider::after {
  background: rgba(255, 255, 255, 0.08);
}
.profile--night ~ .phone-sheet-mask .phone-sheet__input {
  background: $nb-bg;
  border-color: rgba(255, 255, 255, 0.1);
  color: #eef4ef;
}
.profile--night ~ .phone-sheet-mask .phone-sheet__ph {
  color: #5d6f63;
}
.profile--night ~ .phone-sheet-mask .phone-sheet__submit {
  background: rgba(255, 215, 94, 0.14);
  color: #ffd75e;
}
.profile--night ~ .phone-sheet-mask .phone-sheet__submit[disabled] {
  opacity: 0.45;
  color: #ffd75e;
  background: rgba(255, 215, 94, 0.14);
}

/* ========== V4 夜宵经营分组（画面④）：白天同款白卡行，仅月牙小标识别 ========== */
.night-group__head {
  display: flex;
  align-items: center;
  gap: 14rpx;
  min-height: 88rpx;
  border-bottom: 2rpx solid $line;
}
/* 月牙：金黄亮面 + 卡面缺口（CSS 圆缺法） */
.night-group__moon {
  flex: none;
  width: 34rpx;
  height: 34rpx;
  border-radius: 50%;
  background: linear-gradient(135deg, #ffd75e, #f5b81e);
  position: relative;
}
.night-group__moon:after {
  content: "";
  position: absolute;
  right: -3rpx;
  top: -4rpx;
  width: 26rpx;
  height: 26rpx;
  border-radius: 50%;
  background: #fff;
}
.profile--night .night-group__moon:after {
  background: $nb-card;
}
.night-group__title {
  flex: 1;
  font-size: 27rpx;
  font-weight: 900;
  color: $ink;
}
.profile--night .night-group__title {
  color: $nb-text;
}
.night-group__chip {
  flex: none;
  font-size: 20rpx;
  font-weight: 800;
  background: #fff2d8;
  color: #b07800;
  border-radius: 999rpx;
  padding: 6rpx 16rpx;
}
/* IKXW9K：售后待处理角标（红泡，压在分组行右缘） */
.night-group__badge {
  flex: none;
  min-width: 34rpx;
  height: 34rpx;
  padding: 0 10rpx;
  border-radius: 999rpx;
  background: #e34d3f;
  color: #fff;
  font-size: 20rpx;
  font-weight: 700;
  line-height: 34rpx;
  text-align: center;
}
.night-group__chip--on {
  background: #ffd75e;
  color: #6b4a00;
}
/* 分组行图标（复用 menu__icon 底 + CSS 字形）：押金 ¥ 金 / 备货 袋 绿 / 商品 列表 蓝 */
.night-ic-deposit:before {
  content: "¥";
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 30rpx;
  font-weight: 900;
  color: #b07800;
}
.night-ic-stock {
  overflow: hidden;
}
.night-ic-stock:before {
  content: "";
  position: absolute;
  left: 17rpx;
  right: 17rpx;
  top: 20rpx;
  bottom: 12rpx;
  border: 4rpx solid #0d6b3a;
  border-radius: 8rpx;
}
.night-ic-stock:after {
  content: "";
  position: absolute;
  left: 24rpx;
  right: 24rpx;
  top: 8rpx;
  height: 14rpx;
  border: 4rpx solid #0d6b3a;
  border-bottom: none;
  border-radius: 10rpx 10rpx 0 0;
}
.night-ic-goods:before,
.night-ic-goods:after {
  content: "";
  position: absolute;
  height: 4rpx;
  left: 14rpx;
  right: 14rpx;
  border-radius: 2rpx;
  background: #2563eb;
}
.night-ic-goods:before {
  top: 18rpx;
  box-shadow: 0 11rpx 0 #2563eb;
}
.night-ic-goods:after {
  top: 40rpx;
}
/* 深色变体下的分组行图标 */
.profile--night .night-ic-deposit:before {
  color: $nb-gold;
}
.profile--night .night-ic-stock:before,
.profile--night .night-ic-stock:after {
  border-color: $nb-success;
}
.profile--night .night-ic-goods:before,
.profile--night .night-ic-goods:after {
  background: #93c5fd;
}
.profile--night .night-ic-goods:before {
  box-shadow: 0 11rpx 0 #93c5fd;
}
</style>
