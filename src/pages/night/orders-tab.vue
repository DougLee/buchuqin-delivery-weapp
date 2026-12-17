<script setup lang="ts">
import { canViewNightHistory, currentBizContext, nightHistoryContext, nightTabGuard, type BizContext } from "../../utils/nightMode";
import { businessScopeKey } from "../../utils/workspaceScope";
import {
  emptyOrderGroups, forgetOrderGroups, nightOrderSections, nightOrderStatuses, orderPageSize,
  rememberOrderGroups, takeOrderGroups, type NightOrderSection, type OrderSection,
} from "../../utils/nightOrderGroups";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { onHide, onPullDownRefresh, onReachBottom, onShow } from "@dcloudio/uni-app";
import { api } from "../../api";
import { useSessionStore, isBindRequired } from "../../stores/session";
import { useOrderCountdowns } from "../../composables/useCountdown";
import { mergeById } from "../../utils/pagination";
import DayTaskCard from "../../components/DayTaskCard.vue";
import NightTabBar from "../../components/NightTabBar.vue";
import type { NightOrder } from "../../types";

/**
 * 夜宵订单（夜宵模式第二 tab）——白天任务页（pages/tasks/index.vue）逐块复刻，
 * 数据换源 nightApi、深色主题取 night.scss token：
 * overview（NIGHT ORDERS kicker/夜宵订单/时效排序 sub/右侧大数字=活跃单数）→
 * 横滑 tabs 状态分段（首段「白天未完 N」有单才显示且默认选中，warn 金黄）→
 * 订单卡（task card 同骨架：sequence 编号/task__top/route-row 送·货两 leg/
 * meta 三列/footer 倒计时徽章+金黄接单钮）→ list-foot 分页 → 同款空态。
 * 业务逻辑全部沿用既有实现：接单与取消并发防重/接单倒计时/已完成上拉分页/
 * 白天未完段「继续配送」跳任务详情/新单轮询静默重拉。
 */
const session = useSessionStore();
const campusEnabled = ref(false);
const groups = ref(emptyOrderGroups());
const active = ref<OrderSection>("pending");
const currentGroup = computed(() => groups.value[active.value]);
const dayTasks = computed(() => groups.value.day.items);
const pendingTotal = computed(() => groups.value.pending.total ?? 0);
const activeCount = computed(() => {
  const { day, pending, delivering } = groups.value;
  if (day.total == null || pending.total == null || delivering.total == null) return "—";
  return day.total + pending.total + delivering.total;
});
const checking = ref(true);
const initialDay = ref(true);
const loading = computed(() => checking.value || initialDay.value || !currentGroup.value.page);
const loadingMore = ref(false);
const accessError = ref(false);
const guest = ref(false);
let scope = "";
let canRemember = false;
let visible = false;
let generation = 0;
let dayLoaded = 0;
let invalidated = false;
const fresh = new Set<NightOrderSection>();
const flights = new Map<NightOrderSection, { size: number; promise: Promise<void> }>();
function resetScope() {
  forgetOrderGroups(scope);
  generation++;
  scope = "";
  canRemember = false;
  groups.value = emptyOrderGroups();
  campusEnabled.value = false;
  active.value = "pending";
  initialDay.value = true;
  checking.value = true;
  loadingMore.value = false;
  flights.clear();
  fresh.clear();
}
function isCurrent(run: number) {
  return generation === run && !!scope && scope === businessScopeKey(currentBizContext());
}
/** 待接单按时效排序（timeoutAt 早的在前，无 timeoutAt 保持在后） */
function sortByUrgency(list: NightOrder[]): NightOrder[] {
  return [...list].sort((a, b) => {
    const ta = a.timeoutAt ? new Date(a.timeoutAt).getTime() : Infinity;
    const tb = b.timeoutAt ? new Date(b.timeoutAt).getTime() : Infinity;
    return ta - tb;
  });
}

function loadNightGroup(key: NightOrderSection, size: number, run: number): Promise<void> {
  const existing = flights.get(key);
  if (existing && existing.size >= size) return existing.promise;
  const flight = { size, promise: Promise.resolve() };
  flights.set(key, flight);
  flight.promise = (async () => {
    const group = groups.value[key];
    if (size === orderPageSize) group.failed = false;
    try {
      const result = await api.nightOrders(nightOrderStatuses[key], 1, size);
      if (!isCurrent(run) || flights.get(key) !== flight) return;
      group.total = result.total;
      if (size === orderPageSize || result.total <= size) {
        group.items = key === "pending" ? sortByUrgency(result.items) : result.items;
        group.page = 1;
        group.failed = false;
        fresh.add(key);
      }
    } catch {
      if (isCurrent(run) && flights.get(key) === flight && size === orderPageSize) group.failed = true;
    } finally {
      if (flights.get(key) === flight) flights.delete(key);
    }
  })();
  return flight.promise;
}
async function loadDay(run: number, hasDayDuty: boolean) {
  const group = groups.value.day;
  try {
    const result = hasDayDuty
      ? await api.tasksPage("unfinished", 1, orderPageSize)
      : { items: [], total: 0 };
    if (!isCurrent(run)) return;
    dayLoaded = run;
    group.items = result.items;
    group.total = result.total;
    group.page = 1;
    group.failed = false;
    if (initialDay.value && result.total > 0) active.value = "day";
  } catch {
    if (!isCurrent(run)) return;
    group.failed = true;
  }
  if (active.value === "day" && !group.total) {
    active.value = "pending";
    void loadNightGroup("pending", orderPageSize, run);
  }
  initialDay.value = false;
}

async function load() {
  if (scope && businessScopeKey(currentBizContext()) !== scope) resetScope();
  const run = ++generation;
  invalidated = false;
  checking.value = !scope;
  loadingMore.value = false;
  accessError.value = false;
  guest.value = false;
  flights.clear();
  fresh.clear();
  try {
    await session.ensure();
    if (run !== generation) return;
    const ctx = await nightHistoryContext("tab");
    if (run !== generation) return;
    if (!ctx || businessScopeKey(ctx) !== businessScopeKey(currentBizContext())) {
      resetScope();
      checking.value = false;
      accessError.value = true;
      return;
    }
    scope = businessScopeKey(ctx);
    // 老版 API 没有门店/楼栋 ID 时，仅使用本次页面实时取得的数据。
    canRemember = !!(ctx.campusId && ctx.nightStoreId && (ctx.dayDuty === false || ctx.buildingId));
    if (checking.value) {
      const saved = takeOrderGroups(scope);
      if (saved && canRemember) {
        groups.value = saved.groups;
        if (initialDay.value) active.value = saved.active;
        initialDay.value = false;
      }
    }
    campusEnabled.value = ctx.nightEnabled === true;
    checking.value = false;
    const day = loadDay(run, ctx.dayDuty !== false);
    // 接单按钮与下拉刷新等待当前列表，其他分组独立填充。
    const visibleRequests: Promise<void>[] = initialDay.value || active.value === "day" ? [day] : [];
    for (const key of nightOrderSections) {
      // 其余分组只取总数，用户打开时再取完整首页。
      const size = key === active.value ? orderPageSize : 1;
      const request = loadNightGroup(key, size, run);
      if (size === orderPageSize) visibleRequests.push(request);
    }
    await Promise.all(visibleRequests);
  } catch (e) {
    if (run !== generation) return;
    resetScope();
    checking.value = false;
    if (isBindRequired(e)) guest.value = true;
    else accessError.value = true;
  }
}
/** 白天未完仅在有单时展示；用户点选分组后，慢返回的白天单不抢焦点。 */
const sections = computed(() => {
  const { day, pending, delivering, done, history } = groups.value;
  const result: Array<{ key: OrderSection; label: string; count: number | null; warn?: boolean }> = [];
  if (day.total) result.push({ key: "day", label: "白天未完", count: day.total, warn: true });
  result.push(
    { key: "pending", label: "待接单", count: pending.total },
    { key: "delivering", label: "配送中", count: delivering.total },
    { key: "done", label: "已完成", count: done.total },
    { key: "history", label: "全部记录", count: history.total },
  );
  return result;
});
function switchSection(key: OrderSection) {
  initialDay.value = false;
  active.value = key;
  if (key !== "day" && !checking.value && isCurrent(generation) && !fresh.has(key))
    void loadNightGroup(key, orderPageSize, generation);
}
const currentList = computed(() => active.value === "day" ? [] : groups.value[active.value].items);
const currentTotal = computed(() => currentGroup.value.total ?? 0);
const currentCount = computed(() => currentGroup.value.items.length);
/** 空态文案（分段差异化，对齐白天空态主/副行结构） */
const emptyText = computed(() => {
  if (active.value === "day")
    return { main: "白天订单已全部处理完毕", sub: "切换到夜宵分段处理今晚新单" };
  if (active.value === "pending")
    return { main: "没有待接订单", sub: "学生下单后会自动出现在这里" };
  if (active.value === "delivering")
    return { main: "没有配送中的订单", sub: "接单后订单会进入这里" };
  return { main: "还没有已完成订单", sub: "送达上传凭证后订单归档到这里" };
});

/* ---------- 接单（沿用 M2：pending-accept → delivering） ---------- */
const accepting = ref<string | null>(null);
async function accept(o: NightOrder) {
  if (accepting.value) return;
  const owner = scope;
  if (!owner || !isCurrent(generation)) return;
  accepting.value = o.id;
  forgetOrderGroups(owner);
  try {
    await api.nightAccept(o.id);
    if (!visible || scope !== owner || !isCurrent(generation)) return;
    uni.showToast({ title: "已接单", icon: "success" });
    await load();
  } finally {
    accepting.value = null;
  }
}

/* ---------- 当前分组上拉分页 ---------- */
onReachBottom(async () => {
  const run = generation, key = active.value;
  if (!isCurrent(run) || loading.value || loadingMore.value || currentCount.value >= currentTotal.value) return;
  if (key === "day" ? dayLoaded !== run : !fresh.has(key)) return;
  loadingMore.value = true;
  const next = currentGroup.value.page + 1;
  try {
    if (key === "day") {
      const more = await api.tasksPage("unfinished", next, orderPageSize);
      if (!isCurrent(run)) return;
      appendPage(groups.value.day, more, next);
    } else {
      const more = await api.nightOrders(nightOrderStatuses[key], next, orderPageSize);
      if (!isCurrent(run)) return;
      appendPage(groups.value[key], more, next);
    }
  } catch {
    /* request 层已 toast，下次触底重试 */
  } finally {
    if (run === generation) loadingMore.value = false;
  }
});
function appendPage<T extends { id: string }>(
  group: { items: T[]; total: number | null; page: number }, result: { items: T[]; total: number }, page: number,
) {
  group.items = mergeById(group.items, result.items);
  group.total = result.total;
  group.page = page;
}
onPullDownRefresh(async () => {
  try { await load(); } finally { uni.stopPullDownRefresh(); }
});

function onNewOrders() {
  if (visible && !guest.value) void load();
}
function onContext(ctx: BizContext) {
  if (scope && scope !== businessScopeKey(ctx)) {
    resetScope();
    invalidated = true;
    accessError.value = true;
  }
  if (invalidated && visible && canViewNightHistory(ctx)) void load();
}
onMounted(() => {
  uni.$on("night:new-orders", onNewOrders);
  uni.$on("business:context", onContext);
});
onUnmounted(() => {
  if (visible) rememberPage();
  visible = false;
  scope = "";
  generation++;
  uni.$off("night:new-orders", onNewOrders);
  uni.$off("business:context", onContext);
});

const openNightOrder = (id: string) =>
  uni.navigateTo({ url: `/pages/night/order-detail?id=${id}` });
const openDayTask = (id: string) =>
  uni.navigateTo({ url: `/pages/task/detail?id=${id}` });

function nightActionLabel(o: NightOrder): string | undefined {
  if (o.status === "pending-accept")
    return accepting.value === o.id ? "接单中…" : "接 单";
  if (o.status === "delivering") return "送达上传凭证";
  return undefined;
}
function onNightCardAction(o: NightOrder) {
  if (o.status === "pending-accept") void accept(o);
  else if (o.status === "delivering") openNightOrder(o.id);
}

/* ---------- 接单倒计时（沿用 M2）：仅当前列表存在待接单且带 timeoutAt 时启用计时 ---------- */
const pageVisible = ref(false);
const { countdownById, sync: syncTick, stop: stopTick } = useOrderCountdowns(
  currentList,
  pageVisible,
);

onShow(() => {
  visible = true;
  pageVisible.value = true;
  nightTabGuard();
  syncTick();
  load();
});
function rememberPage() {
  if (canRemember && !accepting.value && isCurrent(generation) && currentGroup.value.page)
    rememberOrderGroups(scope, groups.value, active.value);
}
onHide(() => {
  visible = false;
  pageVisible.value = false;
  stopTick();
  rememberPage();
  if (!canRemember) resetScope();
});
onUnmounted(() => {
  pageVisible.value = false;
  stopTick();
});
</script>

<template>
  <view class="page tasks-page">
    <!-- overview（对齐白天任务页）：kicker / 标题 / 时效排序 sub / 右侧大数字 -->
    <view class="overview">
      <view
        ><text class="overview__label">NIGHT ORDERS</text
        ><text class="overview__title">夜宵订单</text
        ><text class="overview__sub"
          >按时效排序，优先处理即将超时任务</text
        ></view
      >
      <view class="overview__number"
        ><text>{{ activeCount }}</text
        ><text>单</text></view
      >
    </view>

    <!-- 横滑分段（白天 tabs 同构）：白天未完首段有单才显示且默认选中（warn 金黄） -->
    <scroll-view scroll-x class="tabs" :show-scrollbar="false"
      ><view class="tabs__inner"
        ><view
          v-for="s in sections"
          :key="s.key"
          class="tab"
          :class="{
            'tab--active': active === s.key,
            'tab--warn': s.warn && active !== s.key,
          }"
          role="button"
          @tap="switchSection(s.key)"
          >{{ s.label }} {{ s.count ?? "—" }}</view
        ></view
      ></scroll-view
    >

    <view v-if="accessError || currentGroup.failed" class="empty card" role="button" @tap="load"
      ><view class="empty__mark"></view><text>加载失败</text
      ><text class="empty__sub">点击重试</text></view
    >
    <view v-else-if="guest" class="empty card" role="button" @tap="load"
      ><view class="empty__mark"></view><text>员工专用 · 夜宵订单</text
      ><text class="empty__sub">楼长登录后可处理夜宵订单，点击登录</text></view
    >
    <view v-else-if="loading" class="tasks-skeleton"
      ><view v-for="n in 4" :key="n" class="tasks-skeleton__block" /></view
    >
    <view v-else-if="active === 'day' ? !dayTasks.length : !currentList.length" class="empty card"
      ><view class="empty__mark"></view><text>{{ emptyText.main }}</text
      ><text class="empty__sub">{{ emptyText.sub }}</text></view
    >
    <template v-else>
      <!-- 白天未完单卡（复用 DayTaskCard）：继续配送 → 任务详情走既有流程 -->
      <template v-if="active === 'day'">
        <DayTaskCard
          v-for="(task, index) in dayTasks"
          :key="task.id"
          theme="night"
          :index="index"
          :task="task"
          :show-gender="false"
          action-label="继续配送"
          @open="openDayTask(task.id)"
          @action="openDayTask(task.id)"
        />
      </template>

      <!-- 夜宵单卡（复用 DayTaskCard 同构）：送=地址联系人 · 货=商品摘要 / 倒计时 + 金黄按钮 -->
      <template v-else>
        <DayTaskCard
          v-for="(o, index) in currentList"
          :key="o.id"
          theme="night"
          :index="index"
          :order="o"
          :countdown="countdownById[o.id]"
          :action-label="nightActionLabel(o)"
          :action-disabled="o.status === 'pending-accept' && accepting === o.id"
          fallback-link-label="查看详情"
          @open="openNightOrder(o.id)"
          @action="onNightCardAction(o)"
        />
        <!-- 分页脚标（白天 list-foot 同构）：已完成段上拉加载 -->
        <view
          v-if="currentCount < currentTotal"
          class="list-foot"
          >{{ loadingMore ? "加载中…" : "上拉加载更多" }}</view
        >
        <view v-else class="list-foot">没有更多了</view>
      </template>
    </template>

    <!-- 夜宵自绘 TabBar：订单角标=待接单数 -->
    <NightTabBar v-if="campusEnabled" active="orders" :badge="pendingTotal" />
  </view>
</template>

<style scoped lang="scss">
@import "../../styles/night.scss";
/* 夜宵订单：白天 tasks-page 布局复用全局 .page，页内覆盖深色 */
.tasks-page {
  @include nb-page;
  padding-bottom: calc(170rpx + env(safe-area-inset-bottom, 0px));
}
.tasks-page .card {
  @include nb-card;
}
.tasks-page .empty {
  color: $nb-text-sub;
}
/* overview（白天同构）：右侧大数字深底格 → 夜宵金黄字 */
.overview {
  @include nb-hero;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  padding: 32rpx;
  margin-bottom: 26rpx;
}
.overview text {
  display: block;
}
.overview__label {
  font-size: 20rpx;
  letter-spacing: 3rpx;
  color: $nb-success;
  font-weight: 900;
}
.overview__title {
  font-size: 42rpx;
  font-weight: 900;
  margin-top: 3rpx;
  color: $nb-text;
}
.overview__sub {
  font-size: 23rpx;
  color: $nb-text-sub;
  margin-top: 6rpx;
}
.overview__number {
  width: 92rpx;
  height: 92rpx;
  border-radius: 28rpx;
  background: rgba(255, 215, 94, 0.1);
  border: 1px solid rgba(255, 215, 94, 0.22);
  color: $nb-gold;
  display: flex;
  align-items: baseline;
  justify-content: center;
}
.overview__number text:first-child {
  font-size: 46rpx;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
}
.overview__number text:last-child {
  font-size: 20rpx;
}
/* 横滑分段（白天 tabs 同构）：深色胶囊，选中金黄 */
.tabs {
  white-space: nowrap;
  margin-bottom: 24rpx;
}
.tabs__inner {
  display: flex;
  gap: 12rpx;
}
.tab {
  min-height: 44px;
  padding: 0 27rpx;
  border-radius: 999rpx;
  background: $nb-surface;
  border: 1px solid $nb-border;
  display: flex;
  align-items: center;
  font-size: 23rpx;
  color: $nb-text-sub;
  font-weight: 600;
}
.tab--warn {
  color: $nb-warn;
}
.tab--active {
  background: $nb-cta-gradient;
  border-color: $nb-gold;
  color: $nb-gold-ink;
  font-weight: 800;
}
/* 空态（白天 empty 同构，深色） */
.tasks-page .empty text {
  display: block;
}
.empty__mark {
  width: 50rpx;
  height: 50rpx;
  border: 2rpx solid rgba(255, 226, 160, 0.6);
  border-top-color: transparent;
  background: radial-gradient(circle at 25% 30%, rgba(255, 226, 160, 0.2), transparent 70%);
  box-shadow: 8rpx -5rpx 0 -4rpx rgba(255, 226, 160, 0.12);
  border-radius: 50%;
  margin: 0 auto 20rpx;
}
.empty__sub {
  font-size: 21rpx;
  margin-top: 7rpx;
}
/* 分页脚标（白天 list-foot 同构） */
.list-foot {
  text-align: center;
  color: $nb-text-sub;
  font-size: 22rpx;
  padding: 20rpx 0 10rpx;
}
/* 骨架（白天 tasks-skeleton 同构，深色 shimmer） */
.tasks-skeleton__block {
  height: 250rpx;
  border-radius: 28rpx;
  margin-bottom: 22rpx;
  background: linear-gradient(90deg, #121a15, #1a241d, #121a15);
  animation: shimmer-pulse 1.2s infinite;
}
</style>

<style lang="scss">
@import "../../styles/night.scss";
page {
  background: $nb-bg;
}
</style>
