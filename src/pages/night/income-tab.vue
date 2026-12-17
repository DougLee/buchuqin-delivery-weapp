<script setup lang="ts">
import { canViewNightHistory, currentBizContext, nightHistoryContext, nightTabGuard } from "../../utils/nightMode";
import { businessScopeKey } from "../../utils/workspaceScope";
import { computed, onUnmounted, ref } from "vue";
import { onHide, onPullDownRefresh, onShow } from "@dcloudio/uni-app";
import { api } from "../../api";
import { useSessionStore, isBindRequired } from "../../stores/session";
import { fenToYuan } from "../../utils/money";
import { formatShort } from "../../utils/datetime";
import { mergeById } from "../../utils/pagination";
import IncomeTrendCard from "../../components/IncomeTrendCard.vue";
import NightTabBar from "../../components/NightTabBar.vue";
import type { NightIncome } from "../../types";

/**
 * 夜宵收入（夜宵模式第三 tab）——白天收入页（pages/income/index.vue）逐块复刻，
 * 数据换源 nightApi、深色主题取 night.scss token：
 * income-hero（NIGHT INCOME kicker/月份 picker/大金额待结算口径金黄/近 7 日柱状）→
 * breakdown 三列明细卡（佣金/配送费/退款冲回橙红）→ section-title（DETAILS/
 * 夜宵流水/共 N 笔）→ records 流水列表（record 同骨架，按单合并佣金+配送费）→
 * 同款空态。接口按营业日归属月份、收入状态分页，汇总和趋势使用全月账本。
 * 大金额展示本月「待结算」佣金与配送费的 pending 桶合计。
 */
const session = useSessionStore();
const campusEnabled = ref(false);
const income = ref<NightIncome>();
const loading = ref(false);
const error = ref(false);
const guest = ref(false);
/** 按场次营业日归属月份，数据与分页明细分开汇总。 */
const month = ref("");
const statusFilter = ref("all");
const moreLoading = ref(false);
let generation = 0;
let scope = "";
let visible = false;
let awaitingContext = false;
function clearIncome() {
  scope = "";
  income.value = undefined;
  campusEnabled.value = false;
  moreLoading.value = false;
  month.value = "";
  statusFilter.value = "all";
}
function scopeChanged() {
  const ctx = currentBizContext();
  const next = businessScopeKey(ctx);
  if (next && (scope === next || (!scope && !awaitingContext))) return;
  ++generation;
  clearIncome();
  awaitingContext = !next;
  if (visible && canViewNightHistory(ctx)) void load();
}
const nowMonth = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 7);
const isCurrent = computed(() => !month.value || month.value === (income.value?.businessDate?.slice(0, 7) || nowMonth()));
/** 大金额：待结算口径（pending 桶两列合计） */
const pendingAmount = computed(() => {
  const s = income.value?.summary;
  if (!s) return 0;
  return s.commission.pending + s.deliveryFee.pending;
});
const refundTotal = computed(() => income.value?.refundTotal ?? 0);
const settledAmount = computed(() => (income.value?.summary.commission.settled ?? 0) + (income.value?.summary.deliveryFee.settled ?? 0));
const estimatedAmount = computed(() => (income.value?.summary.commission.estimated ?? 0) + (income.value?.summary.deliveryFee.estimated ?? 0));
const confirmedCommission = computed(() => (income.value?.summary.commission.pending ?? 0) + (income.value?.summary.commission.settled ?? 0));
const confirmedDeliveryFee = computed(() => (income.value?.summary.deliveryFee.pending ?? 0) + (income.value?.summary.deliveryFee.settled ?? 0));
/** 全月聚合日序列，不从当前已加载20条流水推算趋势。 */
const week = computed(() => {
  const selected = month.value || income.value?.month || nowMonth();
  const today = income.value?.businessDate || new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const endpoint = isCurrent.value ? Number(today.slice(8, 10)) : new Date(Date.UTC(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)), 0)).getUTCDate();
  const days = [];
  for (let n = Math.max(1, endpoint - 6); n <= endpoint; n++) {
    const day = selected + '-' + String(n).padStart(2, '0');
    const value = income.value?.days?.find(d => d.day === day);
    days.push({ label: day.slice(5), count: value?.orderCount ?? 0, commission: value?.commission ?? 0, deliveryFee: value?.deliveryFee ?? 0, height: 4 });
  }
  const max = Math.max(1, ...days.map(d => Math.abs(d.commission + d.deliveryFee)));
  for (const d of days) d.height = d.count ? Math.max(8, Math.round(Math.abs(d.commission + d.deliveryFee) / max * 44)) : 4;
  return { days, total: days.reduce((sum, d) => sum + d.count, 0) };
});
const weekLine = computed(() => (isCurrent.value ? '本月' : '所选月份') + '近7日 · 佣金 ¥' + fenToYuan(week.value.days.reduce((n,d) => n+d.commission,0)) + ' + 配送费 ¥' + fenToYuan(week.value.days.reduce((n,d) => n+d.deliveryFee,0)));

async function load(append = false) {
  let isAppend = append === true;
  if (isAppend && (loading.value || moreLoading.value || !income.value)) return;
  const current = ++generation;
  if (isAppend) moreLoading.value = true; else loading.value = true;
  guest.value = false; error.value = false;
  try {
    await session.ensure();
    const ctx = await nightHistoryContext("tab");
    if (current !== generation) return;
    if (!ctx) {
      clearIncome();
      awaitingContext = !currentBizContext();
      error.value = true;
      return;
    }
    const selectedScope = businessScopeKey(ctx);
    if (scope && scope !== selectedScope) { clearIncome(); isAppend = false; }
    scope = selectedScope;
    awaitingContext = false;
    campusEnabled.value = ctx.nightEnabled === true;
    const result = await api.nightIncome(month.value || undefined, statusFilter.value, isAppend ? (income.value?.page ?? 0) + 1 : 1);
    if (current !== generation || scope !== businessScopeKey(currentBizContext())) return;
    if (isAppend && income.value) result.items = mergeById(income.value.items, result.items);
    income.value = result;
    month.value = result.month;
  } catch (e) {
    if (current !== generation) return;
    if (isBindRequired(e)) guest.value = true;
    else if (!isAppend) error.value = true;
  } finally { if (current === generation) { loading.value = false; moreLoading.value = false; } }
}
onPullDownRefresh(async () => { await load(); uni.stopPullDownRefresh(); });
function onMonthChange(value: string) { month.value = value; void load(); }
function changeStatus(value: string) { statusFilter.value = value; void load(); }

/* ---------- 账本逐笔展示，佣金与配送费分列，退款冲回单独留痕 ---------- */
interface RecordRow {
  status: string;
  key: string;
  orderNo: string;
  time: string;
  /** 佣金（可为负=冲回） */
  commission: number | null;
  /** 配送费 */
  deliveryFee: number | null;
  /** 合计金额 */
  total: number;
  /** 退款冲回行（橙红展示） */
  refund: boolean;
}
const records = computed<RecordRow[]>(() => (income.value?.items ?? []).map(r => ({
  status: r.status, key: r.id, orderNo: r.orderNo || "—", time: r.createdAt,
  commission: r.type === 'commission' ? r.amount : null,
  deliveryFee: r.type === 'deliveryFee' ? r.amount : null,
  total: r.amount, refund: r.amount < 0,
})));
/** 副行文案：佣金 ¥X + 配送费 ¥Y（缺失类型不显示该段） */
function rowSub(r: RecordRow): string {
  const parts: string[] = [];
  if (r.commission != null)
    parts.push(
      r.commission < 0
        ? `佣金冲回 ¥${fenToYuan(-r.commission)}`
        : `佣金 ¥${fenToYuan(r.commission)}`,
    );
  if (r.deliveryFee != null) parts.push(r.deliveryFee < 0 ? `配送费冲回 ¥${fenToYuan(-r.deliveryFee)}` : `配送费 ¥${fenToYuan(r.deliveryFee)}`);
  const status = ({ estimated: '预计收入', pending: '待结算', settled: '已结算', reversed: '已冲销' } as Record<string, string>)[r.status] || r.status;
  return `${status} · ${formatShort(r.time)} · ${parts.join(" + ") || "—"}`;
}
/** 金额行：退款负数橙红 */
function amountLine(r: RecordRow): string {
  return `${r.total < 0 ? "-" : "+"}¥${fenToYuan(Math.abs(r.total))}`;
}

onShow(() => {
  visible = true;
  const ctx = currentBizContext();
  if (scope && (scope !== businessScopeKey(ctx) || !ctx?.campusId || !ctx.nightStoreId)) clearIncome();
  uni.$off("business:context", scopeChanged);
  uni.$on("business:context", scopeChanged);
  nightTabGuard();
  load();
});
onHide(() => { visible = false; });
onUnmounted(() => { ++generation; uni.$off("business:context", scopeChanged); });
</script>

<template>
  <view v-if="error" class="page income-page"
    ><view class="retry card" role="button" @tap="load()"
      ><text class="retry__title">加载失败</text
      ><text class="retry__sub">网络异常或服务暂不可用，点击重试</text></view
    ></view
  >
  <view v-else-if="loading && !income" class="page income-page"
    ><!-- 加载骨架（白天 income-skeleton 同构，深色） -->
<view class="income-skeleton__hero" /><view
      class="income-skeleton__break"
    /><view v-for="n in 3" :key="n" class="income-skeleton__record" />
  </view>
  <view v-else-if="guest" class="page income-page">
    <view class="retry card" role="button" @tap="load()">
      <text class="retry__title">员工专用 · 夜宵收入</text>
      <text class="retry__sub">楼长登录后可查看夜宵收入，点击登录</text>
    </view>
  </view>
  <view v-else-if="income" class="page income-page"
    ><IncomeTrendCard
      theme="night"
      show-orbit
      kicker="NIGHT INCOME"
      :label="isCurrent ? '夜宵收入 · 本月待结算' : '夜宵收入 · 所选月待结算'"
      :amount="fenToYuan(pendingAmount)"
      :month="month"
      :month-end="nowMonth()"
      :bars="week.days"
      :trend-text="week.total ? weekLine : '所选月份近7日暂无确认收入'"
      @month-change="onMonthChange"
    /><!-- breakdown 明细卡（白天三列同构）：佣金/配送费分列，退款冲回橙红 -->
    <view class="breakdown card"
      ><view
        ><text>确认佣金</text
        ><strong>¥{{ fenToYuan(confirmedCommission) }}</strong></view
      ><view
        ><text>确认配送费</text
        ><strong>¥{{ fenToYuan(confirmedDeliveryFee) }}</strong></view
      ><view
        ><text>冲销调整</text
        ><strong class="breakdown__neg"
          >{{ refundTotal < 0 ? '-¥' : '¥' }}{{ fenToYuan(Math.abs(refundTotal)) }}</strong
        ></view
      ></view
    >
    <view class="income-buckets"><text>已结算 ¥{{ fenToYuan(settledAmount) }}</text><text>预计 ¥{{ fenToYuan(estimatedAmount) }}</text></view>
    <text class="income-note">按营业日归属月份。预计收入在订单完成且无进行中售后后转待结算；跨期冲回计入调整月份。</text>
    <view class="income-filters"><button v-for="option in [{ key: 'all', label: '全部' }, { key: 'pending', label: '待结算' }, { key: 'settled', label: '已结算' }, { key: 'estimated', label: '预计' }]" :key="option.key" :class="{ active: statusFilter === option.key }" @tap="changeStatus(option.key)">{{ option.label }}</button></view>
    <text v-if="loading" class="income-note">正在加载所选月份与状态…</text>
    <view class="section-title"
      ><view
        ><text class="kicker green">DETAILS</text
        ><text class="section-title__main">夜宵流水</text></view
      ><!-- 全部符合筛选的流水数，独立于当前分页 -->
<text class="section-title__sub"
        >{{ loading ? '正在核对流水…' : `共 ${income.total} 条流水` }}</text
      ></view
    ><!-- 逐笔流水，退款负数冲回单独显示 -->
    <view class="records card" :style="loading ? 'opacity: .5' : ''"
      ><view v-for="r in records" :key="r.key" class="record"
        ><view class="record__icon" :class="{ 'record__icon--neg': r.refund }"></view
        ><view class="record__content"
          ><text class="record__title">{{ r.refund ? `冲销调整 ${r.orderNo}` : `${r.commission != null ? "商品佣金" : "配送费"} ${r.orderNo}` }}</text
          ><text class="muted"
            >{{ rowSub(r) }}</text
          ></view
        ><text class="money" :class="{ 'money--neg': r.refund }">{{
          amountLine(r)
        }}</text></view
      ><view v-if="!records.length" class="records__empty">所选月份和状态暂无流水</view>
    </view>
    <button v-if="income.items.length < income.total" class="load-more" :disabled="loading || moreLoading" @tap="load(true)">{{ moreLoading ? '加载中…' : '加载更多流水' }}</button>
  </view>
  <!-- 夜宵自绘 TabBar（error/loading/guest 态也常驻，模式锚点） -->
  <NightTabBar v-if="campusEnabled" active="income" />
</template>

<style scoped lang="scss">
@import "../../styles/night.scss";
.income-buckets { display: flex; justify-content: space-between; gap: 16rpx; margin: 20rpx 8rpx; color: #d5e4c7; font-size: 25rpx; }
.income-note { display: block; color: #a6b9a7; font-size: 22rpx; line-height: 1.7; margin: 12rpx 8rpx 24rpx; }
.income-filters { display: flex; gap: 12rpx; margin: 22rpx 0; }
.income-filters button, .load-more { flex: 1; min-height: 44px; margin: 0; padding: 0 16rpx; display: flex; align-items: center; justify-content: center; background: #19352a; color: #bcd0bc; border: 1px solid #365643; border-radius: 22rpx; font-size: 25rpx; line-height: 1.2; }
.income-filters button.active { background: #e7d99a; color: #213b2b; border-color: #e7d99a; font-weight: 750; }
.load-more { width: 100%; margin: 24rpx 0; }
.income-filters button::after, .load-more::after { border: none; }
/* 夜宵收入：白天 income-page 布局复用全局 .page，页内覆盖深色 */
.income-page {
  @include nb-page;
  padding-bottom: calc(170rpx + env(safe-area-inset-bottom, 0px));
}
.income-page .card {
  @include nb-card;
}
.income-page .muted {
  color: $nb-text-sub;
}
.kicker {
  /* 白天同构：kicker 独占一行（DETAILS 在上、夜宵流水在下） */
  display: block;
  font-size: 20rpx;
  letter-spacing: 3rpx;
  color: $nb-success;
  font-weight: 900;
}
/* 主标题独立成行（同白天写法） */
.section-title__main {
  display: block;
}
/* breakdown 三列（白天同构）：佣金/配送费/退款冲回 */
.breakdown {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin-top: 22rpx;
  padding: 24rpx 10rpx;
}
.breakdown > view {
  text-align: center;
}
.breakdown > view + view {
  border-left: 1px solid rgba(255, 255, 255, 0.06);
}
.breakdown text,
.breakdown strong {
  display: block;
}
.breakdown text {
  font-size: 20rpx;
  color: $nb-text-sub;
}
.breakdown strong {
  font-size: 26rpx;
  margin-top: 5rpx;
  font-variant-numeric: tabular-nums;
}
/* 退款冲回列：橙红弱化观感，零值灰化 */
.breakdown__neg {
  color: #fb923c;
}
/* section-title kicker 绿 → 夜宵金黄变体 */
.green {
  color: $nb-gold;
}
.income-page .section-title__sub {
  color: $nb-text-sub;
}
/* 骨架（白天 income-skeleton 同构，深色 shimmer） */
.income-skeleton__hero,
.income-skeleton__break,
.income-skeleton__record {
  border-radius: 38rpx;
  background: linear-gradient(90deg, #121a15, #1a241d, #121a15);
  animation: shimmer-pulse 1.2s infinite;
}
.income-skeleton__hero {
  height: 300rpx;
}
.income-skeleton__break {
  height: 130rpx;
  margin-top: 22rpx;
  border-radius: 28rpx;
}
.income-skeleton__record {
  height: 102rpx;
  margin-top: 16rpx;
  border-radius: 28rpx;
}
</style>
