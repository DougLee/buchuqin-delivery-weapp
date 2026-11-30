<script setup lang="ts">
import { computed, ref } from "vue";
import {
  onHide,
  onPullDownRefresh,
  onReachBottom,
  onShow,
  onUnload,
} from "@dcloudio/uni-app";
import { api } from "../../api";
import { isRetryable } from "../../api/request";
import { useSessionStore, isBindRequired } from "../../stores/session";
import { fenToYuan } from "../../utils/money";
import { quickAction } from "../../utils/task-actions";
import { isManagerRole, type Task } from "../../types";
/* V4 夜宵模式守卫：night 模式 reLaunch 夜宵订单页（接口异常兜底 day 不影响本页） */
import { currentBizContext, dayTabGuard } from "../../utils/nightMode";
import { businessScopeKey } from "../../utils/workspaceScope";
const session = useSessionStore(),
  items = ref<Task[]>([]),
  // 默认选中抢单池（道哥 2026-09-08）：骑手最关心待抢单；楼长无池回退全部
  active = ref(isManagerRole(session.role) ? "all" : "pool"),
  /** 抢单防重：当前正在抢的任务 id（IK8W5U） */
  grabbing = ref<string | null>(null),
  /** 列表行快捷操作防重（IKBW0H） */
  acting = ref<string | null>(null),
  /** 访客态（IKC4IN）：未绑定员工先浏览引导，登录自主点击 */
  guest = ref(false),
  /** IK8W5V：加载失败标记，展示重试入口避免页面永久空白 */
  error = ref(false),
  /** 首屏加载中（IK9AWY）：驱动骨架屏 */
  loading = ref(false),
  /** 滚动分页（IK9AWX）：页码 / 总数 / 加载更多中 */
  page = ref(1),
  total = ref(0),
  loadingMore = ref(false);
// 抢单池仅骑手角色可见（IK8W5U，后端对楼长返回 403）
// IKEAGE：实习楼长同楼长（非骑手）视角
const isRider = computed(() => !isManagerRole(currentBizContext()?.staffRole ?? session.role));
/** 骑手 tab（IKAFP5 保持不变）：待处理/待接单/进行中沿用骑手派生状态 */
const riderTabs: Array<[string, string]> = [
  ["all", "全部"],
  ["waiting", "待处理"],
  ["available", "待接单"],
  ["delivering", "进行中"],
  ["completed", "已完成"],
];
/** 楼长专属 tab（IKAFP5）：与后端楼长派生状态一一对应——
 *  待接货=已到楼下、待送到寝室=已接货在送、异常单可单独筛出；
 *  骑手在途的「待到楼」单归「全部」可见，不单独设 tab */
const managerTabs: Array<[string, string]> = [
  ["all", "全部"],
  ["waiting", "待接货"],
  ["delivering", "待送到寝室"],
  ["completed", "已完成"],
  ["exception", "异常"],
];
const tabs = computed<Array<[string, string]>>(() =>
  isRider.value ? [["pool", "抢单池"], ...riderTabs] : managerTabs,
);
/* ---------- IKRMQF（道哥 2026-10-30）：楼栋筛选（仅骑手显示） ---------- */
const buildingId = ref("");
const buildings = ref<Array<{ id: string; name: string }>>([]);
async function loadBuildings(scope: string) {
  if (!isRider.value || buildings.value.length) return;
  try {
    const result = await api.taskBuildings();
    if (scope === businessScopeKey(currentBizContext())) buildings.value = result;
  } catch {
    // 楼栋筛选失败不打断任务列表，回访时重试。
  }
}
const bfOpen = ref(false);
const buildingName = computed(
  () => buildings.value.find((b) => b.id === buildingId.value)?.name ?? "",
);
function pickBuilding(id: string) {
  bfOpen.value = false;
  if (buildingId.value === id) return;
  buildingId.value = id;
  void load(active.value);
}
// 切回同一范围保留首屏；每次重新查询都会作废旧筛选和旧分页的在途回包。
let scope = "";
let requestId = 0;
let visit = 0;
let visible = false;
let refreshing = false;
let loadedBuilding: string | undefined;
const hasList = ref(false);

function clearList() {
  requestId++;
  items.value = [];
  total.value = 0;
  page.value = 1;
  hasList.value = false;
  refreshing = false;
  loading.value = false;
  loadingMore.value = false;
}
function bindScope(next: string) {
  if (scope === next) return;
  scope = next;
  clearList();
  buildings.value = [];
  buildingId.value = "";
  bfOpen.value = false;
  grabbing.value = null;
  acting.value = null;
  active.value = isRider.value ? "pool" : "all";
}
function currentRequest(id: number) {
  return id === requestId && !!scope && scope === businessScopeKey(currentBizContext());
}
async function load(status = active.value) {
  if (!scope || scope !== businessScopeKey(currentBizContext())) return;
  if (status === "pool" && !isRider.value) status = "all";
  if (status !== active.value || loadedBuilding !== buildingId.value) clearList();
  const id = ++requestId;
  active.value = status;
  refreshing = true;
  loadingMore.value = false;
  loading.value = !hasList.value;
  error.value = false;
  try {
    if (status === "pool") {
      const result = await api.availableTasks(buildingId.value);
      if (!currentRequest(id)) return;
      items.value = result;
      total.value = result.length;
    } else {
      const result = await api.tasksPage(status, 1, 20, buildingId.value);
      if (!currentRequest(id)) return;
      items.value = result.items;
      total.value = result.total;
    }
    page.value = 1;
    loadedBuilding = buildingId.value;
    hasList.value = true;
  } catch (e) {
    if (currentRequest(id)) {
      if (!isRetryable(e)) clearList(); // 业务拒绝时收起先前可以操作的任务卡。
      error.value = true;
    }
  } finally {
    if (id === requestId) {
      loading.value = false;
      refreshing = false;
    }
  }
}
onReachBottom(async () => {
  if (active.value === "pool" || refreshing || error.value || loadingMore.value ||
      !hasList.value || items.value.length >= total.value) return;
  const id = requestId;
  if (!currentRequest(id)) return;
  loadingMore.value = true;
  try {
    const result = await api.tasksPage(active.value, page.value + 1, 20, buildingId.value);
    if (!currentRequest(id)) return;
    items.value = [...items.value, ...result.items];
    total.value = result.total;
    page.value++;
  } catch {
    // 未成功追加时保留原页码，下次触底重试。
  } finally {
    if (id === requestId) loadingMore.value = false;
  }
});
async function enter() {
  const currentVisit = ++visit;
  const cached = currentBizContext();
  bindScope(businessScopeKey(cached));
  // 与尚未返回归属标识的旧 API 兼容，回访必须重取当前楼栋的任务。
  if (cached?.buildingId === undefined || !cached.campusId || cached.dayDuty === false) clearList();
  error.value = false;
  guest.value = false;
  loading.value = !hasList.value;
  try {
    await session.ensure();
    if (currentVisit !== visit) return;
    const mode = await dayTabGuard("orders");
    if (currentVisit !== visit || mode !== "day") return;
    bindScope(businessScopeKey(currentBizContext()));
    if (!scope) {
      error.value = true;
      loading.value = false;
      return;
    }
    void loadBuildings(scope);
    await load();
  } catch (e) {
    if (currentVisit !== visit) return;
    guest.value = isBindRequired(e);
    error.value = !guest.value && isRetryable(e);
    loading.value = false;
  }
}
function onScopeChange() {
  const next = businessScopeKey(currentBizContext());
  if (scope === next) return;
  const reload = !!scope || error.value || guest.value;
  bindScope(next);
  if (!reload) {
    // 首次核验的调用方还在等待结果，保持骨架直到任务加载完成。
    loading.value = visible;
    return;
  }
  visit++;
  if (visible && next) void enter();
  else { loading.value = false; error.value = visible; }
}
function onNewOrders() {
  if (visible && !refreshing && !loading.value && !guest.value && !error.value) void load();
}
uni.$on("business:context", onScopeChange);
uni.$on("ikdnvw:new-orders", onNewOrders);
onShow(() => { visible = true; return enter(); });
onHide(() => { visible = false; visit++; });
onUnload(() => {
  visible = false;
  visit++;
  requestId++;
  uni.$off("business:context", onScopeChange);
  uni.$off("ikdnvw:new-orders", onNewOrders);
});
onPullDownRefresh(async () => {
  try { await enter(); } finally { uni.stopPullDownRefresh(); }
});
/** 抢单（IK8W5U）：成功跳详情；被抢走时提示并刷新列表 */
async function grab(task: Task) {
  const owner = scope;
  if (grabbing.value || !owner || owner !== businessScopeKey(currentBizContext())) return;
  grabbing.value = task.id;
  try {
    const t = await api.grab(task.id);
    if (owner !== businessScopeKey(currentBizContext())) return;
    uni.showToast({ title: "抢单成功", icon: "success" });
    uni.navigateTo({ url: `/pages/task/detail?id=${t.id}` });
  } catch (e) {
    // IK9AWV 错误分流：只有「已被抢」类冲突才提示被抢并刷新；
    // 网络/服务异常由 request 层 toast 真实原因，不再误报「被抢」
    const msg = e instanceof Error ? e.message : "";
    if (owner === businessScopeKey(currentBizContext()) && /抢|已被|接单|冲突|conflict/i.test(msg)) {
      uni.showToast({ title: "手慢了，任务已被抢", icon: "none" });
      load("pool").catch(() => {});
    }
  } finally {
    if (owner === scope) grabbing.value = null;
  }
}
/** 列表行快捷操作（IKBW0H）：标准下一步一键完成；需拍照/弹窗的（交接/送达）
 *  跳详情走既有流程。抢单池已有 grab 流程，不在此覆盖。 */
const qaOf = (task: Task) => quickAction(task);
async function runAction(task: Task) {
  const qa = quickAction(task);
  const owner = scope;
  if (!qa || acting.value || !owner || owner !== businessScopeKey(currentBizContext())) return;
  if (qa.kind === "detail") {
    uni.navigateTo({ url: `/pages/task/detail?id=${task.id}` });
    return;
  }
  acting.value = task.id;
  try {
    await api.action(session.role, task.id, qa.key, {});
    if (owner !== businessScopeKey(currentBizContext())) return;
    uni.showToast({ title: "操作成功", icon: "success" });
  } finally {
    if (owner === businessScopeKey(currentBizContext())) {
      acting.value = null;
      if (visible) void load();
    }
  }
}
/** 访客登录入口（IKC4IN）：用户自主点击后进登录页 */
const goLogin = () => uni.navigateTo({ url: "/pages/login/index" });
</script>
<template>
  <view class="page tasks-page">
    <view class="overview">
      <view
        ><text class="overview__label">TASK BOARD</text
        ><text class="overview__title">今日任务看板</text
        ><text class="overview__sub"
          >按时效排序，优先处理即将超时任务</text
        ></view
      >
      <view class="overview__number"
        ><text>{{ total }}</text
        ><text>单</text></view
      >
    </view>
    <!-- IKRMQF（道哥 2026-10-30 定稿）：楼栋筛选改底部弹层网格（仅骑手）——
         楼栋多时横滑难找，弹层一屏看全；按钮常显当前选中 -->
    <view
      v-if="isRider && buildings.length"
      class="bfilter"
      role="button"
      @tap="bfOpen = true"
      ><text class="bfilter__icon">◉</text
      ><text class="bfilter__text"
        >楼栋：{{ buildingName || "全部" }}</text
      ><text class="bfilter__caret">▾</text></view
    >
    <view v-if="bfOpen" class="bf-sheet" @tap="bfOpen = false"
      ><view class="bf-sheet__panel" @tap.stop
        ><view class="bf-sheet__head"
          ><text class="bf-sheet__title">按楼栋筛选</text
          ><text
            v-if="buildingId"
            class="bf-sheet__clear"
            role="button"
            @tap="pickBuilding('')"
            >清除</text
          ></view
        ><view class="bf-sheet__grid"
          ><view
            v-for="b in [{ id: '', name: '全部楼栋' }, ...buildings]"
            :key="b.id || 'all'"
            class="bf-sheet__cell"
            :class="{ 'bf-sheet__cell--active': buildingId === b.id }"
            role="button"
            @tap="pickBuilding(b.id)"
            >{{ b.name }}</view
          ></view
        ></view
      ></view
    >
    <scroll-view scroll-x class="tabs" :show-scrollbar="false"
      ><view class="tabs__inner"
        ><view
          v-for="t in tabs"
          :key="t[0]"
          class="tab"
          :class="{ 'tab--active': active === t[0] }"
          role="button"
          @tap="load(t[0])"
          >{{ t[1] }}</view
        ></view
      ></scroll-view
    >
    <view v-if="error && hasList" role="button" class="muted" @tap="enter()">刷新失败，点击重试</view>
    <view v-if="error && !hasList" class="empty card" role="button" @tap="enter()"
      ><view class="empty__mark"></view><text>加载失败</text
      ><text class="empty__sub">点击重试</text></view
    >
    <view v-else-if="loading" class="tasks-skeleton"
      ><view v-for="n in 4" :key="n" class="tasks-skeleton__block" /></view
    >
    <view
      v-else-if="guest"
      class="empty card"
      role="button"
      @tap="goLogin"
      ><view class="empty__mark"></view><text>员工专用 · 任务看板</text
      ><text class="empty__sub">工号绑定后可查看今日任务并接单，点击登录</text></view
    >
    <view v-else-if="!items.length" class="empty card"
      ><view class="empty__mark"></view><text>当前分类没有任务</text
      ><text class="empty__sub">新任务会自动出现在这里</text></view
    >
    <template v-else>
      <view
        v-for="(task, index) in items"
        :key="task.id"
        class="task card"
        role="button"
        @tap="uni.navigateTo({ url: `/pages/task/detail?id=${task.id}` })"
      >
        <view class="task__top"
          ><view class="sequence">{{
            String(index + 1).padStart(2, "0")
          }}</view
          ><view class="head"
            ><!-- IKA57O：配送单号概念移除，改显订单号 -->
            <text class="package">{{ task.orderNo }}</text
            ><text class="status">{{ task.statusText }}</text></view
          ></view
        >
        <view class="route-row"
          ><!-- 路线点语义：取/送两段显式标注，单图钉不再歧义 -->
<view class="pin"><view></view></view
          ><view class="route"
            ><view class="route__leg"
              ><text class="route__tag route__tag--to">送</text
              ><text class="address"
                >{{ task.building }}<text
                  class="gender-tag"
                  :class="`gender-tag--${task.buildingGender || 'mixed'}`"
                >{{ { male: '男生', female: '女生' }[task.buildingGender || 'mixed'] || '混合' }}</text> · {{ task.floor }} 楼 · {{ task.room }}</text
              ></view
            ><view class="route__leg"
              ><text class="route__tag">取</text
              ><text class="warehouse">{{ task.warehouse }}</text></view
            ></view
          ></view
        >
        <view class="meta"
          ><view
            ><text>货量</text
            ><strong>{{ task.itemCount }} 件 / {{ task.weight }}kg</strong></view
          ><view
            ><text>模式</text><strong>{{ task.modeText }}</strong></view
          ><view
            ><text>预计收入</text
            ><strong class="money"
              >¥{{ fenToYuan(task.commission) }}</strong
            ></view
          ></view
        >
        <!-- IKRSIZ #78：任务卡显示配送员（楼长交接场景可直接知道上家是谁，
             详情页可拨号） -->
        <view v-if="task.rider" class="rider-row"
          ><text>配送员</text><strong>{{ task.rider.name }}</strong></view
        >
        <view class="footer"
          ><!-- 2026-09-07 道哥：时效文案与「模式」格重复（同派生自
             deliveryMode），删除；footer 只留操作按钮 --><button
            v-if="active === 'pool'"
            class="grab-btn"
            :disabled="grabbing === task.id"
            @tap.stop="grab(task)"
          >
            {{ grabbing === task.id ? "开始配送中…" : "开始配送" }}
          </button><button
            v-else-if="qaOf(task)"
            class="grab-btn"
            :disabled="acting === task.id"
            @tap.stop="runAction(task)"
          >
            {{ acting === task.id ? "处理中…" : qaOf(task)?.label }}
          </button><text v-else class="link-chip">查看任务</text></view
        >
      </view>
      <!-- 分页脚标（IK9AWX）：抢单池不分页不显示 -->
      <view
        v-if="active !== 'pool' && items.length < total"
        class="list-foot"
        >{{ loadingMore ? "加载中…" : "上拉加载更多" }}</view
      >
      <view v-else-if="active !== 'pool'" class="list-foot">没有更多了</view>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "../../styles/theme.scss";
.tasks-page {
  background: linear-gradient(180deg, #e5f4e9 0, $paper 340rpx);
}
.overview {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  padding: 16rpx 4rpx 30rpx;
}
.overview text {
  display: block;
}
.overview__label {
  font-size: 20rpx;
  letter-spacing: 3rpx;
  color: $primary;
  font-weight: 900;
}
.overview__title {
  font-size: 42rpx;
  font-weight: 900;
  margin-top: 3rpx;
}
.overview__sub {
  font-size: 21rpx;
  color: $muted;
  margin-top: 6rpx;
}
.overview__number {
  width: 92rpx;
  height: 92rpx;
  border-radius: 28rpx;
  background: $primary-dark;
  color: #fff;
  display: flex;
  align-items: baseline;
  justify-content: center;
}
.overview__number text:first-child {
  font-size: 46rpx;
  font-weight: 900;
}
.overview__number text:last-child {
  font-size: 20rpx;
}
.tabs {
  white-space: nowrap;
  margin-bottom: 24rpx;
}
.tabs__inner {
  display: flex;
  gap: 12rpx;
}
.tab {
  min-height: 64rpx;
  padding: 0 27rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.75);
  border: 2rpx solid $line;
  display: flex;
  align-items: center;
  font-size: 23rpx;
}
.tab--active {
  background: $primary-dark;
  border-color: $primary-dark;
  color: #fff;
  font-weight: 800;
}
.task {
  padding: 0;
  margin-bottom: 22rpx;
  overflow: hidden;
}
.task__top {
  display: grid;
  grid-template-columns: 80rpx 1fr;
  align-items: center;
  border-bottom: 2rpx solid $line;
}
.sequence {
  height: 78rpx;
  background: $primary-dark;
  color: $lime;
  font-size: 28rpx;
  font-weight: 900;
  display: grid;
  place-items: center;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 24rpx;
}
.package {
  font-size: 22rpx;
  color: $muted;
  font-weight: 700;
}
.route-row {
  display: flex;
  gap: 20rpx;
  align-items: center;
  padding: 28rpx;
}
.pin {
  width: 64rpx;
  height: 64rpx;
  border-radius: 20rpx;
  background: $soft;
  display: grid;
  place-items: center;
}
.pin view {
  width: 20rpx;
  height: 20rpx;
  border: 6rpx solid $primary;
  border-radius: 50%;
  position: relative;
}
.pin view:after {
  content: "";
  position: absolute;
  bottom: -13rpx;
  left: 2rpx;
  border: 5rpx solid transparent;
  border-top-color: $primary;
}
.route {
  min-width: 0;
}
.route__leg {
  display: flex;
  align-items: center;
  gap: 12rpx;
  min-width: 0;
}
.route__leg + .route__leg {
  margin-top: 8rpx;
}
.route__tag {
  flex: 0 0 auto;
  font-size: 20rpx;
  font-weight: 800;
  color: $muted;
  background: $soft;
  border-radius: 10rpx;
  padding: 2rpx 12rpx;
}
.route__tag--to {
  color: #fff;
  background: $primary;
}
.address,
.warehouse {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.address {
  font-size: 32rpx;
  font-weight: 900;
}
/* IKRMQF：楼栋性别徽标——男寝蓝/女寝粉，mixed 不显示 */
.gender-tag {
  display: inline-block;
  margin-left: 8rpx;
  padding: 2rpx 12rpx;
  border-radius: 8rpx;
  font-size: 20rpx;
  font-weight: 700;
  vertical-align: middle;
}
.gender-tag--male {
  background: #e8f1fd;
  color: #2563eb;
}
.gender-tag--female {
  background: #fdeef3;
  color: #db2777;
}
.gender-tag--mixed {
  background: #eef1ef;
  color: #667069;
}
.warehouse {
  font-size: 21rpx;
  color: $muted;
}
.meta {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: 0 28rpx;
  padding: 20rpx 0;
  background: #f5f8f5;
  border-radius: 20rpx;
}
/* IKRSIZ #78：配送员一行（楼长交接场景看上家是谁） */
.rider-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 16rpx 28rpx 0;
  padding: 14rpx 20rpx;
  background: #f5f8f5;
  border-radius: 16rpx;
}
.rider-row text {
  font-size: 20rpx;
  color: $muted;
}
.rider-row strong {
  font-size: 22rpx;
  color: $ink;
}
.meta view {
  text-align: center;
}
.meta view + view {
  border-left: 2rpx solid $line;
}
.meta text,
.meta strong {
  display: block;
}
.meta text {
  font-size: 20rpx;
  color: $muted;
}
.meta strong {
  font-size: 22rpx;
  margin-top: 3rpx;
}
.meta .money {
  color: $primary-dark;
  font-size: 26rpx;
}
.footer {
  /* 2026-09-07 道哥：操作按钮移到右下角（左侧时效文案已删，无左内容） */
  display: flex;
  justify-content: flex-end;
  align-items: center;
  padding: 22rpx 28rpx;
}
.grab-btn {
  min-height: 62rpx;
  margin: 0;
  padding: 0 36rpx;
  border-radius: 999rpx;
  background: $primary-dark;
  color: $lime;
  font-size: 24rpx;
  font-weight: 900;
  display: flex;
  align-items: center;
}
.grab-btn[disabled] {
  opacity: 0.6;
}
.empty text {
  display: block;
}
.empty__mark {
  width: 50rpx;
  height: 50rpx;
  border: 6rpx solid $line;
  border-radius: 50%;
  margin: 0 auto 20rpx;
}
.empty__sub {
  font-size: 21rpx;
  margin-top: 7rpx;
}
.list-foot {
  text-align: center;
  color: $muted;
  font-size: 22rpx;
  padding: 20rpx 0 10rpx;
}
.tasks-skeleton__block {
  height: 250rpx;
  border-radius: 28rpx;
  margin-bottom: 22rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: tasks-pulse 1.2s infinite;
}
@keyframes tasks-pulse {
  50% {
    opacity: 0.55;
  }
}

/* IKRMQF（道哥定稿）：楼栋筛选——按钮常显当前选中，弹层网格一屏看全 */
.bfilter {
  margin-top: 16rpx;
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 10rpx;
  padding: 14rpx 26rpx;
  border-radius: 999rpx;
  background: #fff;
  border: 2rpx solid $line;
  flex-shrink: 0;
}
.bfilter__icon {
  font-size: 20rpx;
  color: var(--brand, #159c55);
}
.bfilter__text {
  font-size: 24rpx;
  font-weight: 700;
  color: #12241c;
}
.bfilter__caret {
  font-size: 20rpx;
  color: #8a948e;
}
.bf-sheet {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(10, 30, 18, 0.5);
  display: flex;
  align-items: flex-end;
}
.bf-sheet__panel {
  width: 100%;
  background: #fff;
  border-radius: 32rpx 32rpx 0 0;
  padding: 32rpx 30rpx calc(30rpx + env(safe-area-inset-bottom, 0px));
}
.bf-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24rpx;
}
.bf-sheet__title {
  font-size: 30rpx;
  font-weight: 900;
  color: #12241c;
}
.bf-sheet__clear {
  font-size: 24rpx;
  color: var(--brand, #159c55);
  font-weight: 700;
}
.bf-sheet__grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16rpx;
  max-height: 52vh;
  overflow-y: auto;
}
.bf-sheet__cell {
  padding: 20rpx 10rpx;
  border-radius: 14rpx;
  background: #f4f7f4;
  border: 2rpx solid transparent;
  text-align: center;
  font-size: 25rpx;
  font-weight: 600;
  color: #3d4a42;
  word-break: break-all;
}
.bf-sheet__cell--active {
  background: #eaf4ee;
  border-color: var(--brand, #159c55);
  color: var(--brand, #159c55);
  font-weight: 800;
}
</style>
