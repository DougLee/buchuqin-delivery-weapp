<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";
import { onHide, onPullDownRefresh, onShow } from "@dcloudio/uni-app";
import { api } from "../../api";
import { useSessionStore, isBindRequired } from "../../stores/session";
import { fenToYuan } from "../../utils/money";
import { nightStoreStatusText } from "../../utils/night";
import { confirmModal } from "../../utils/confirm";
import { useOrderCountdown } from "../../composables/useCountdown";
import { canManageNightStore, currentBizContext, ensureNightCampus, nightTabGuard, switchNightTab } from "../../utils/nightMode";
import { businessScopeKey } from "../../utils/workspaceScope";
import NightTabBar from "../../components/NightTabBar.vue";
import WorkspaceSwitch from "../../components/WorkspaceSwitch.vue";
import NightHeroCard from "./components/NightHeroCard.vue";
import NightOrderPreviewCard from "./components/NightOrderPreviewCard.vue";
/* 自定义导航（navigationStyle: custom）：内容避开状态栏+胶囊区 */
const statusBarH = uni.getSystemInfoSync().statusBarHeight || 0;
import type {
  NightDashboard,
  NightOrder,
  StaffProfile,
} from "../../types";

/**
 * 夜宵首页沿用翡翠与暖金：单行身份/经营态/工作台切换 → 紧凑月光主卡
 * → 营业操作 → 经营数据 → 待接订单 → 库存摘要。主卡只展示真实待办数据，
 * 不再使用装饰流程线；无切换资格时仍在主卡保留营业状态。
 * 日夜页面守卫尊重已授权正式楼长的手动选择，订单和库存仍读取夜宵API。
 */
const session = useSessionStore();
const workspaceSwitchVisible = ref(false);
const dash = ref<NightDashboard>();
const inventoryCounts = ref<{ kinds: number; soldOut: number }>();
const profile = ref<StaffProfile>();
/** 最新待接单预览（nightOrders 第一页第一条；无单不渲染预览区） */
const preview = ref<NightOrder>();
const previewLoading = ref(false);
const loading = ref(false);
const error = ref(false);
const guest = ref(false);
const pageVisible = ref(true);
/** 营业动作/预览卡接单防重 */
const acting = ref(false);
const accepting = ref(false);
const thresholdDraft = ref<string | null>(null);
const savingThreshold = ref(false);
let thresholdRevision = 0;

const statusText = computed(() =>
  dash.value ? nightStoreStatusText(dash.value.store.status) : "",
);
const hour = new Date(Date.now() + 8 * 3600000).getUTCHours();
const greeting = computed(
  () =>
    `${hour < 5 || hour >= 23 ? "夜深了" : hour < 11 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好"}${
      profile.value?.name ? `，${profile.value.name}` : ""
    }`,
);
/** 顶部校区行（IKAJT4 对齐白天 campusLine）：夜宵语境显示本店楼栋 */
const buildingLine = computed(
  () => dash.value?.store.buildingName ?? "",
);
let version = 0;
let scope = "";
let awaitingContext = false;
function clearDashboard() {
  dash.value = undefined;
  thresholdDraft.value = null;
  profile.value = undefined;
  inventoryCounts.value = undefined;
  preview.value = undefined;
  previewLoading.value = false;
}
function scopeChanged() {
  const ctx = currentBizContext();
  const next = businessScopeKey(ctx);
  if (next && (scope === next || (!scope && !awaitingContext))) return;
  ++version;
  scope = "";
  clearDashboard();
  awaitingContext = !next;
  if (pageVisible.value && canManageNightStore(ctx)) void load();
}
async function load() {
  const request = ++version;
  guest.value = false;
  error.value = false;
  const cached = currentBizContext();
  if (!cached?.campusId || !cached.nightStoreId || scope !== businessScopeKey(cached)) {
    scope = "";
    clearDashboard();
  }
  loading.value = !dash.value;
  try {
    await session.ensure();
    const allowed = await ensureNightCampus("tab");
    if (request !== version) return;
    if (!allowed) {
      scope = "";
      clearDashboard();
      awaitingContext = !currentBizContext();
      error.value = true;
      return;
    }
    scope = businessScopeKey(currentBizContext());
    awaitingContext = false;
    const active = () => request === version && !!scope && scope === businessScopeKey(currentBizContext());
    // 经营概览先展示。问候、商品种数和订单预览各自更新。
    const readThresholdRevision = thresholdRevision;
    const dashboard = api.nightDashboard();
    void api.profile().then(p => { if (active()) profile.value = p; }).catch(() => {});
    void api.nightProducts().then(items => {
      if (active()) inventoryCounts.value = { kinds: items.length, soldOut: items.filter(p => p.stock <= 0).length };
    }).catch(() => {});
    previewLoading.value = true;
    void api.nightOrders("pending-accept", 1, 1)
      .then(p => { if (active()) preview.value = p.items[0]; })
      .catch(() => { if (active()) preview.value = undefined; })
      .finally(() => { if (active()) previewLoading.value = false; });
    const d = await dashboard;
    if (active()) {
      if (thresholdRevision !== readThresholdRevision && dash.value?.store.id === d.store.id)
        d.store.nightDeliveryThreshold = dash.value.store.nightDeliveryThreshold;
      dash.value = d;
    }
  } catch (e) {
    if (request !== version) return;
    if (isBindRequired(e)) guest.value = true;
    else error.value = true;
  } finally {
    if (request === version) loading.value = false;
  }
}

async function saveThreshold() {
  const store = dash.value?.store;
  const owner = scope;
  if (savingThreshold.value || !store?.id || thresholdDraft.value === null ||
      !owner || owner !== businessScopeKey(currentBizContext())) return;
  const raw = String(thresholdDraft.value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
    uni.showToast({ title: "请输入非负金额，最多两位小数", icon: "none" });
    return;
  }
  const [yuan, cents = ""] = raw.split(".");
  const fen = Number(yuan) * 100 + Number(cents.padEnd(2, "0"));
  if (fen > 2_147_483_647) {
    uni.showToast({ title: "起送价金额过大", icon: "none" });
    return;
  }
  savingThreshold.value = true;
  try {
    const result = await api.nightSetDeliveryThreshold(store.id, fen);
    if (owner !== businessScopeKey(currentBizContext()) || dash.value?.store.id !== store.id) return;
    ++thresholdRevision;
    dash.value.store.nightDeliveryThreshold = result.nightDeliveryThreshold;
    thresholdDraft.value = null;
    uni.showToast({ title: "起送价已保存", icon: "success" });
  } catch {
    // request 层提示失败原因，保留输入供重试。
  } finally {
    savingThreshold.value = false;
  }
}

/* ---------- 营业操作（沿用 M2 已有逻辑：互斥/押金/可售商品校验在后端） ---------- */
async function act(kind: "open" | "pause" | "resume" | "close") {
  const owner = scope;
  if (acting.value || !dash.value || !owner || owner !== businessScopeKey(currentBizContext())) return;
  acting.value = true;
  try {
    if (kind === "close" && !(await confirmClose())) return;
    // 确认框打开期间可能发生门店交接。
    if (owner !== businessScopeKey(currentBizContext())) return;
    if (kind === "open") await api.nightOpen();
    else if (kind === "pause") await api.nightPause();
    else if (kind === "resume") await api.nightResume();
    else await api.nightClose();
    if (owner === businessScopeKey(currentBizContext())) uni.showToast({ title: "操作成功", icon: "success" });
  } catch {
    // request层显示服务端原因，刷新后仍可操作。
  } finally {
    // 成功/失败都重拉纠偏（开店被拒时 request 层已 toast 具体原因）
    if (owner === businessScopeKey(currentBizContext())) await load();
    acting.value = false;
  }
}
/** 打烊确认（提示未完订单）：待办单 >0 时明示数量——已付订单继续履约 */
async function confirmClose(): Promise<boolean> {
  let todo = 0;
  try {
    const page = await api.nightOrders("todo", 1, 1);
    todo = page.total;
  } catch {
    todo = 0; // 查待办失败不拦打烊，仅降级为无单文案
  }
  return confirmModal({
    title: "确认打烊",
    content: todo
      ? `还有 ${todo} 个未完订单，打烊后今晚不再接新单，已付订单请继续配送；剩货留存，次日场次可继续售卖。`
      : "打烊后今晚不再接新单；剩货留存，次日场次可继续售卖。",
    confirmText: "打烊",
    cancelText: "继续营业",
  });
}

/* ---------- 预览卡接单（与订单页 accept 同口径：接完整页重拉纠偏） ---------- */
async function acceptPreview() {
  const o = preview.value;
  const owner = scope;
  if (accepting.value || !o || !owner || owner !== businessScopeKey(currentBizContext())) return;
  accepting.value = true;
  try {
    await api.nightAccept(o.id);
    if (owner !== businessScopeKey(currentBizContext())) return;
    if (preview.value?.id === o.id) preview.value = undefined;
    uni.showToast({ title: "已接单", icon: "success" });
  } catch {
    // 订单可能已经变化，请求层提示后重拉真实待办。
  } finally {
    if (owner === businessScopeKey(currentBizContext())) await load();
    accepting.value = false;
  }
}

/** 接单倒计时徽章（预览卡 meta 格）：同订单页口径，仅待接单且有 timeoutAt 时启用计时 */
const { countdown: previewCountdown, sync: syncTick, stop: stopTick } =
  useOrderCountdown(preview, pageVisible);

/** 二级功能页入口：navigateTo 保留返回栈（tab 主页与二级页的分工） */
const go = (url: string) => uni.navigateTo({ url });

onShow(() => {
  pageVisible.value = true;
  nightTabGuard();
  syncTick();
  uni.$off('business:context', scopeChanged);
  uni.$on('business:context', scopeChanged);
  load();
  uni.$off('night:new-orders', refreshVisible);
  uni.$on('night:new-orders', refreshVisible);
});
function refreshVisible() { if (pageVisible.value) void load(); }
onHide(() => {
  pageVisible.value = false;
  stopTick();
  uni.$off('night:new-orders', refreshVisible);
});
onUnmounted(() => {
  ++version;
  stopTick();
  uni.$off('night:new-orders', refreshVisible);
  uni.$off('business:context', scopeChanged);
});
/** 下拉刷新（对齐白天工作台交互流） */
onPullDownRefresh(async () => {
  await load();
  uni.stopPullDownRefresh();
});
</script>

<template>
  <view class="page night-home" :class="{ 'night-home--paused': !pageVisible }" :style="{ paddingTop: statusBarH + 8 + 'px' }">
    <view class="atmosphere" aria-hidden="true">
      <view class="atmosphere__jade"></view>
      <view class="atmosphere__gold"></view>
      <view class="atmosphere__grain"></view>
    </view>
    <view class="night-home__content">
    <!-- nav 品牌行（对齐白天工作台 identity 结构）：夜宵语境副行=本店楼栋 -->
    <view class="nav">
      <view class="identity">
        <view class="logo"><view class="logo__route"></view></view>
        <view class="identity__text"
          ><text class="brand">夜宵经营台</text
          ><text v-if="buildingLine" class="campus">{{ buildingLine }}</text></view
        >
      </view>
      <WorkspaceSwitch inline current="night" :status="statusText" @visibility-change="workspaceSwitchVisible = $event" />
    </view>

    <view v-if="error" class="retry card" role="button" @tap="load"
      ><text class="retry__title">加载失败</text
      ><text class="retry__sub">网络异常或服务暂不可用，点击重试</text></view
    >
    <!-- 首屏骨架：hero + 统计 + 任务卡占位（对齐白天 home-skeleton 节奏） -->
    <view v-else-if="loading" class="home-skeleton"
      ><view class="home-skeleton__hero" /><view
        class="home-skeleton__stats" /><view class="home-skeleton__task" /><view
        class="home-skeleton__task"
    /></view>
    <view v-else-if="guest" class="retry card" role="button" @tap="load">
      <text class="retry__title">员工专用 · 夜宵店</text>
      <text class="retry__sub">楼长登录后可经营本楼夜宵店，点击登录</text>
    </view>

    <template v-else-if="dash">
      <NightHeroCard
        :greeting="greeting"
        :status-text="statusText"
        :is-open="dash.store.status === 'open'"
        :show-status-badge="!workspaceSwitchVisible"
        :pending-orders="dash.pendingOrders"
        :paused="!pageVisible"
      />

      <!-- 营业单一开关（道哥 2026-11-09：暂停/打烊语义合并简化）——
           营业中=收店；已暂停=恢复营业；已收店=开始营业。后端端点不变。 -->
      <view class="operating-actions">
      <view v-if="dash.store.status === 'closed'" class="night-cta night-cta--open" role="button" :aria-disabled="acting" @tap="act('open')">
        {{ acting ? "处理中…" : "开始营业" }}
      </view>
      <view v-else-if="dash.store.status === 'open'" class="night-cta night-cta--pause" role="button" :aria-disabled="acting" @tap="act('close')">
        {{ acting ? "处理中…" : "打烊收店" }}
      </view>
      <view v-else-if="dash.store.status === 'paused'" class="night-cta night-cta--open" role="button" :aria-disabled="acting" @tap="act('resume')">
        {{ acting ? "处理中…" : "恢复营业" }}
      </view>
      <text v-else-if="dash.store.status === 'suspended'" class="store-hint"
        >店铺已被平台停业，请联系运营</text
      >
      <button v-if="dash.store.status !== 'suspended'" class="opening-entry" @tap="go('/pages/night/opening')">临时营业申请 / 进度</button>
      </view>

      <view v-if="dash.store.id && dash.store.nightDeliveryThreshold != null" class="threshold">
        <view class="threshold__row">
          <text class="threshold__label">本店起送价</text>
          <template v-if="thresholdDraft === null">
            <text>{{ dash.store.nightDeliveryThreshold ? '¥' + fenToYuan(dash.store.nightDeliveryThreshold) : '不限金额' }}</text>
            <button class="threshold__button" @tap="thresholdDraft = fenToYuan(dash.store.nightDeliveryThreshold)">修改</button>
          </template>
          <template v-else>
            <input v-model="thresholdDraft" type="digit" aria-label="本店起送价，单位元" class="threshold__input" :disabled="savingThreshold" @confirm="saveThreshold" />
            <text>元</text>
          </template>
        </view>
        <view v-if="thresholdDraft !== null" class="threshold__row">
          <text class="threshold__hint">0 元表示不限起送金额</text>
          <button class="threshold__button" :disabled="savingThreshold" @tap="thresholdDraft = null">取消</button>
          <button class="threshold__button" :disabled="savingThreshold" @tap="saveThreshold">{{ savingThreshold ? '保存中' : '保存' }}</button>
        </view>
      </view>

      <!-- 商品净销售额与确认收入使用全量账本；预计收入不计入确认收入。 -->
      <view class="stats">
        <view class="stats__tile stats__tile--sales"
          ><text class="stats__label">今日商品净销售额</text
          ><text class="stats__value" :class="{ 'stats__value--zero': !dash.todaySales }">¥{{ fenToYuan(dash.todaySales) }}</text></view
        >
        <view class="stats__tile stats__tile--income"
          ><text class="stats__label">今日夜宵收入</text
          ><text class="stats__value" :class="{ 'stats__value--zero': !dash.todayIncome }">¥{{ fenToYuan(dash.todayIncome) }}</text></view
        >
        <view class="stats__tile"
          ><text class="stats__label">本月商品净销售额</text
          ><text class="stats__value" :class="{ 'stats__value--zero': !dash.monthSales }">¥{{ fenToYuan(dash.monthSales) }}</text></view
        >
        <view class="stats__tile"
          ><text class="stats__label">本月夜宵收入</text
          ><text class="stats__value" :class="{ 'stats__value--zero': !dash.monthIncome }">¥{{ fenToYuan(dash.monthIncome) }}</text></view
        >
      </view>

      <text class="stats-note">销售额不含配送费；收入含佣金与配送费，已扣冲回。</text>

      <view class="section-title"
        ><view
          ><text class="section-kicker">NEXT ORDERS</text
          ><text class="section-title__main">最新待接单</text></view
        ><text class="section-title__sub" @tap="switchNightTab('orders')"
          ><text class="link-chip">全部订单</text></text
        ></view
      >
      <NightOrderPreviewCard
        :order="preview"
        :loading="previewLoading"
        :countdown="previewCountdown"
        :accepting="accepting"
        @open-orders="switchNightTab('orders')"
        @accept="acceptPreview"
      />

      <!-- 库存货值紧凑行卡（V4 已有，保留）：押金行卡按道哥 2026-11 反馈移除，
           押金详情走「我的」夜宵经营分组 -->
      <view class="nkcard" role="button" @tap="go('/pages/night/products')">
        <text class="nkcard__k">库存货值</text>
        <text class="nkcard__v"
          >¥{{ fenToYuan(dash.stockValue) }} ·
          <text class="emb">{{ inventoryCounts ? `${inventoryCounts.kinds} 种商品` : "--" }}</text
          >{{ inventoryCounts?.soldOut ? `（${inventoryCounts.soldOut} 种售罄）` : "" }}</text
        >
      </view>

    </template>
    </view>

    <!-- 夜宵自绘 TabBar：订单角标=待接单数 -->
    <NightTabBar active="home" :badge="dash?.pendingOrders ?? 0" />
  </view>
</template>

<style scoped lang="scss">
.opening-entry { margin-top: 16rpx; color: #ffe1a2; background: rgba(255,225,162,.08); border: 1px solid rgba(255,225,162,.2); font-size: 25rpx; border-radius: 24rpx; min-height: 88rpx; line-height: 88rpx; }
@import "../../styles/night.scss";
/* 翡翠夜色：实色卡面保证文字对比，独立装饰层仅动画 transform。 */
.night-home {
  --retry-title-color: #{$nb-text};
  --retry-sub-color: #{$nb-text-sub};
  position: relative;
  background:
    radial-gradient(ellipse at 0% 0%, rgba(53, 113, 76, 0.34), transparent 54%),
    radial-gradient(ellipse at 100% 68%, rgba(115, 102, 49, 0.15), transparent 48%),
    $nb-home-bg;
  color: $nb-home-text;
  padding-bottom: calc(170rpx + env(safe-area-inset-bottom, 0px));
}
.atmosphere {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.atmosphere__jade {
  position: absolute;
  top: -180rpx;
  left: -320rpx;
  width: 1100rpx;
  height: 1100rpx;
  background: radial-gradient(ellipse, rgba(65, 160, 108, 0.32), transparent 66%);
  animation: jade-drift 18s ease-in-out infinite alternate;
}
.atmosphere__gold {
  position: absolute;
  top: 380rpx;
  right: -400rpx;
  width: 900rpx;
  height: 1100rpx;
  background: radial-gradient(ellipse, rgba(197, 163, 79, 0.18), transparent 65%);
}
.atmosphere__grain {
  position: absolute;
  inset: 0;
  opacity: 0.16;
  background-image: radial-gradient(rgba(197, 222, 190, 0.5) 0.6px, transparent 0.8px);
  background-size: 28px 28px;
}
.night-home__content {
  position: relative;
  z-index: 1;
  max-width: 960rpx;
  margin: 0 auto;
}
/* 深色卡片/胶囊覆盖（同白天 .card/.link-chip 的夜宵等价物） */
.night-home .card {
  background: $nb-home-surface;
  border: 1px solid $nb-home-outline;
  border-radius: 32rpx;
  box-shadow: inset 0 1px 0 rgba(237, 248, 216, 0.06), $nb-home-shadow;
}
.night-home .link-chip {
  min-height: 44px;
  padding: 14rpx 24rpx;
  background: rgba(255, 226, 160, 0.1);
  color: $nb-home-gold;
  border: 1px solid rgba(255, 226, 160, 0.16);
  font-size: 24rpx;
}
.nav,
.identity {
  display: flex;
  align-items: center;
}
.nav {
  justify-content: space-between;
  gap: 16rpx;
  padding: 4rpx 0 18rpx;
}
.identity {
  flex: 1;
  min-width: 0;
  gap: 16rpx;
}
.identity__text { min-width: 0; }
.logo {
  flex: none;
  width: 68rpx;
  height: 68rpx;
  border-radius: 20rpx;
  background: linear-gradient(140deg, rgba(183, 219, 146, 0.2), rgba(30, 70, 47, 0.8));
  border: 1px solid rgba(215, 237, 179, 0.24);
  box-shadow: inset 0 1px 0 rgba(239, 249, 204, 0.12), 0 6rpx 22rpx rgba(3, 18, 10, 0.15);
  display: grid;
  place-items: center;
  transform: rotate(-4deg);
}
.logo__route {
  width: 28rpx;
  height: 28rpx;
  border: 6rpx solid $nb-gold;
  border-left-color: transparent;
  border-radius: 50%;
  position: relative;
}
.logo__route:after {
  content: "";
  position: absolute;
  width: 8rpx;
  height: 8rpx;
  background: $nb-gold;
  border-radius: 50%;
  right: -8rpx;
  top: -3rpx;
}
.brand,
.campus {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.brand {
  font-size: 34rpx;
  font-weight: 900;
  letter-spacing: -1rpx;
  color: $nb-text;
}
.campus {
  font-size: 24rpx;
  color: $nb-home-muted;
  margin-top: 2rpx;
}
/* ---------- 营业开关（hero 下方主操作位，白天胶囊大按钮同构） ---------- */
.operating-actions { display: flex; gap: 12rpx; }
.threshold {
  margin-top: 16rpx;
  padding: 8rpx 24rpx;
  border: 1px solid $nb-home-outline;
  border-radius: 24rpx;
  background: $nb-surface;
}
.threshold__row { display: flex; align-items: center; gap: 16rpx; min-height: 76rpx; font-size: 26rpx; }
.threshold__label { flex: 1; font-weight: 700; }
.threshold__hint { flex: 1; font-size: 23rpx; color: $nb-text-sub; }
.threshold__input { width: 200rpx; padding: 8rpx 16rpx; text-align: right; border-radius: 12rpx; background: $nb-bg; }
.threshold__button { margin: 0; padding: 0 16rpx; background: transparent; color: $nb-gold; font-size: 25rpx; }
.operating-actions .night-cta { flex: 1; min-width: 0; }
.night-cta {
  min-height: 88rpx;
  border-radius: 999rpx;
  margin-top: 16rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12rpx;
  font-size: 28rpx;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 180ms ease, opacity 180ms ease, transform 180ms ease;
}
.night-cta--open {
  background: linear-gradient(135deg, #ffe9a8, #ffd75e 42%, #eda50a);
  color: $nb-gold-ink;
  /* 双层泛光：近影锐 + 远晕柔 */
  box-shadow: 0 10rpx 26rpx rgba(255, 215, 94, 0.32), 0 2rpx 8rpx rgba(255, 215, 94, 0.25);
}
.night-cta--pause { color: $nb-home-gold; background: rgba(255,224,130,.06); border: 1px solid rgba(255,224,130,.22); }
.night-cta[aria-disabled="true"] { opacity: .6; pointer-events: none; }
.night-cta:active {
  opacity: 0.85;
  transform: translateY(2rpx);
}
/* ---------- 两列小卡：今日以翠绿/暖金区分，历史用同源深色 ---------- */
.stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14rpx;
  margin-top: 20rpx;
}
.stats-note { display: block; margin: -4rpx 4rpx 28rpx; color: #a5bba8; font-size: 21rpx; line-height: 1.6; }
.stats__tile {
  position: relative;
  overflow: hidden;
  min-height: 124rpx;
  padding: 18rpx 22rpx;
  border: 1px solid $nb-home-outline;
  border-radius: 26rpx;
  background: linear-gradient(130deg, rgba(37, 60, 44, 0.9), rgba(19, 42, 31, 0.94));
  box-shadow: inset 0 1px 0 rgba(220, 239, 199, 0.05);
}
.stats__tile--sales {
  background: linear-gradient(125deg, rgba(61, 103, 70, 0.94), rgba(27, 60, 40, 0.95));
}
.stats__tile--income {
  background: linear-gradient(125deg, rgba(103, 98, 55, 0.75), rgba(48, 60, 36, 0.94));
  border-color: rgba(224, 216, 159, 0.24);
}
.stats__tile:after {
  content: "";
  position: absolute;
  right: -30rpx;
  bottom: -56rpx;
  width: 144rpx;
  height: 144rpx;
  border: 1px solid rgba(223, 236, 192, 0.08);
  border-radius: 50%;
  pointer-events: none;
}
.stats__value,
.stats__label {
  display: block;
}
.stats__value {
  position: relative;
  margin-top: 10rpx;
  font-size: 38rpx;
  line-height: 1.2;
  font-weight: 700;
  color: $nb-home-gold;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.5rpx;
}
/* 零值保留可读性 */
.stats__value--zero {
  color: $nb-home-text;
}
.stats__label {
  font-size: 24rpx;
  color: $nb-home-label;
  letter-spacing: 0;
}
/* ---------- section-title + 待接单预览（白天 section/task 同构） ---------- */
.section-kicker {
  display: block;
  color: $nb-home-jade;
  font-size: 18rpx;
  font-weight: 900;
  letter-spacing: 2rpx;
}
.section-title__main {
  display: block;
  font-size: 34rpx;
  margin-top: 3rpx;
}
.night-home .section-title__sub {
  color: $nb-text-sub;
}
/* ---------- 库存货值紧凑行卡（V4 已有，保留） ---------- */
.nkcard {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  background: $nb-home-surface;
  border: 1px solid $nb-home-outline;
  border-radius: 30rpx;
  padding: 28rpx 28rpx;
  margin-top: 20rpx;
}
.nkcard:active {
  background: #1a241d;
}
.nkcard__k {
  flex: none;
  font-size: 24rpx;
  font-weight: 800;
  color: #dce6de;
}
.nkcard__v {
  flex: 1;
  min-width: 0;
  text-align: right;
  font-size: 21rpx;
  color: $nb-home-muted;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  /* 强调值用 .emb 类：组件/页面 wxss 不允许 b 标签选择器 */
  .emb {
    color: #ffd75e;
    font-weight: 900;
  }
  white-space: nowrap;
}
.store-hint {
  display: block;
  margin-top: 16rpx;
  font-size: 23rpx;
  line-height: 1.7;
  color: $nb-home-muted;
}
/* ---------- 错误/游客态（复用全局 .retry，微调内边距） ---------- */
.retry {
  padding: 90rpx 30rpx;
}
/* 首屏骨架（白天 home-skeleton 同构，深色 shimmer） */
.home-skeleton__hero,
.home-skeleton__stats,
.home-skeleton__task {
  border-radius: 36rpx;
  background: linear-gradient(90deg, #121a15, #1a241d, #121a15);
  animation: shimmer-pulse 1.2s infinite;
}
.home-skeleton__hero {
  height: 240rpx;
}
.home-skeleton__stats {
  height: 130rpx;
  margin-top: 22rpx;
}
.home-skeleton__task {
  height: 240rpx;
  margin-top: 20rpx;
}
@keyframes jade-drift {
  from { transform: translate3d(-3%, -2%, 0); }
  to { transform: translate3d(8%, 5%, 0); }
}
.night-home--paused .atmosphere__jade {
  animation-play-state: paused;
}
.night-home [role="button"] {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: opacity 180ms ease;
}
.night-home [role="button"]:active {
  opacity: 0.82;
}
.night-home [role="button"]:focus-visible {
  outline: 2px solid $nb-home-gold;
  outline-offset: 4px;
}
@media (hover: hover) {
  .night-home [role="button"]:hover,
  .night-home .section-title__sub:hover {
    opacity: 0.86;
  }
}
@media (prefers-reduced-motion: reduce) {
  .atmosphere__jade,
  .home-skeleton__hero,
  .home-skeleton__stats,
  .home-skeleton__task {
    animation: none;
  }
  .night-home [role="button"],
  .night-cta {
    transition: none;
  }
}
</style>

<style>
/* page 元素深色底（App.vue 全局 page 是浅色 $paper，夜宵页 overscroll 露底会穿帮） */
page {
  background: radial-gradient(1000px 520px at 78% -14%, rgba(16, 150, 80, 0.5), transparent 64%),
    radial-gradient(760px 420px at -14% 22%, rgba(255, 215, 94, 0.16), transparent 60%),
    radial-gradient(680px 380px at 50% 118%, rgba(13, 107, 58, 0.4), transparent 66%),
    #0a0f0d;
}
</style>
