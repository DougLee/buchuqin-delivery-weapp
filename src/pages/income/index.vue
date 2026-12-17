<script setup lang="ts">
import { computed, ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import { api } from "../../api";
import { isRetryable } from "../../api/request";
import { useSessionStore, isBindRequired } from "../../stores/session";
import { formatShort } from "../../utils/datetime";
import { fenToYuan } from "../../utils/money";
import type { CommissionBill, Dashboard } from "../../types";
/* V4 夜宵模式守卫：night 模式 reLaunch 夜宵收入页（接口异常兜底 day 不影响本页） */
import { dayTabGuard } from "../../utils/nightMode";
import IncomeTrendCard from "../../components/IncomeTrendCard.vue";
const session = useSessionStore(),
  bill = ref<CommissionBill & { total?: number }>(),
  /** IK8W5V：加载失败标记，展示重试入口避免页面永久空白 */
  /** 访客态（IKC4IN）：未绑定员工先浏览引导，登录自主点击 */
  guest = ref(false),
  error = ref(false),
  /** 首屏/切换加载中（IK9AWY）：驱动骨架屏 */
  loading = ref(false),
  /** 查看月份（IK9AWZ）：YYYY-MM，缺省当月，picker 切换后按月重查 */
  month = ref("");
function nowMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
const isCurrent = computed(() => month.value === nowMonth());
/** #112 计酬模式（dashboard 根级下发；commissions 若带同名字段以它兜底）：
 *  rate=按销售额抽成，per-order/未下发=按单计酬 */
const commissionMode = ref<Dashboard["commissionMode"]>();
const commissionRate = ref(0);
/** 「配送提成」格副行：rate 显示「按销售额 ×X.X%」（万分比→百分比，1 位小数） */
const commissionHint = computed(() =>
  commissionMode.value === "rate" && commissionRate.value > 0
    ? `按销售额 ×${(commissionRate.value / 100).toFixed(1)}%`
    : "按单计酬",
);
async function load(m?: string) {
  const targetMonth = typeof m === "string" ? m : month.value;
  guest.value = false;
  error.value = false;
  loading.value = !bill.value;
  try {
    await session.ensure();
    // #112：主数据是佣金账单；计酬模式顺带从 dashboard 根级取（宽位断言，
    // 拉失败不影响账单展示，缺省「按单计酬」）
    const [billData, dash] = await Promise.all([
      api.commissions(targetMonth || undefined),
      api.dashboard().catch(() => null),
    ]);
    bill.value = billData;
    const billExtra = billData as unknown as {
      commissionMode?: Dashboard["commissionMode"];
      commissionRate?: number;
    };
    commissionMode.value = billExtra.commissionMode ?? dash?.commissionMode;
    commissionRate.value = Number(
      billExtra.commissionRate ?? dash?.commissionRate ?? 0,
    );
    if (!targetMonth) month.value = nowMonth();
  } catch (e) {
    // IKC4IN：游客进引导态；ADR-0005(IKA00R)：网络/服务故障进整页错误态
    if (isBindRequired(e)) {
      bill.value = undefined;
      guest.value = true;
    } else if (isRetryable(e) && !bill.value) error.value = true;
  } finally {
    loading.value = false;
  }
}
/* V4 夜宵模式守卫（骨架门）：night → reLaunch 夜宵收入页（本页只出骨架防闪屏）；
   已有数据时走 stale-while-revalidate 静默刷新，不再闪全屏骨架 */
onShow(async () => {
  if (!bill.value) loading.value = true;
  const mode = await dayTabGuard("income");
  if (mode !== "day") return;
  void load();
});
/** 访客登录入口（IKC4IN）：用户自主点击后进登录页 */
const goLogin = () => uni.navigateTo({ url: "/pages/login/index" });
/** 月份切换（IK9AWZ）：picker fields=month，回调即按月重查 */
function onMonthChange(value: string) {
  month.value = value;
  void load(value);
}
/** IK8W5V 去演示化：柱状图由 records 真实数据驱动（近 7 天单量），无数据显示空态文案 */
const week = computed(() => {
  const records = bill.value?.records ?? [];
  const days: Array<{ label: string; count: number; height: number }> = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - i);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const count = records.filter((r) => {
      const t = new Date(r.createdAt).getTime();
      return t >= start.getTime() && t < end.getTime();
    }).length;
    days.push({
      label: `${String(start.getMonth() + 1).padStart(2, "0")}-${String(
        start.getDate(),
      ).padStart(2, "0")}`,
      count,
      height: 0,
    });
  }
  const max = Math.max(0, ...days.map((d) => d.count));
  // 高度用 px（内联 rpx 在 H5 不换算）：无数据 3px 底点，有数据 4~22px
  days.forEach((d) => {
    d.height =
      d.count === 0
        ? 3
        : Math.max(4, Math.round((d.count / (max || 1)) * 22));
  });
  return { days, total: days.reduce((s, d) => s + d.count, 0) };
});
</script>
<template>
  <view v-if="error" class="page income-page"
    ><view class="retry card" role="button" @tap="load()"
      ><text class="retry__title">加载失败</text
      ><text class="retry__sub">网络异常或服务暂不可用，点击重试</text></view
    ></view
  >
  <view v-else-if="loading" class="page income-page"
    ><!-- 加载骨架（IK9AWY） -->
<view class="income-skeleton__hero" /><view
      class="income-skeleton__break"
    /><view v-for="n in 3" :key="n" class="income-skeleton__record" />
  </view>
  <view v-else-if="guest" class="page income-page">
    <view class="retry card" role="button" @tap="goLogin">
      <text class="retry__title">员工专用 · 收入与结算</text>
      <text class="retry__sub">工号绑定后可查看佣金与月度结算，点击登录</text>
    </view>
  </view>
  <view v-else-if="bill" class="page income-page"
    ><IncomeTrendCard
      kicker="INCOME"
      :label="isCurrent ? '本月已得 · 待结算' : '当月收入'"
      :amount="fenToYuan(bill.payable)"
      :month="month"
      :bars="isCurrent ? week.days : []"
      :trend-text="
        isCurrent
          ? week.total
            ? `近 7 日完成 ${week.total} 单`
            : '近 7 日暂无提成记录'
          : `该月共 ${bill.total ?? bill.records.length} 笔提成`
      "
      @month-change="onMonthChange"
    /><view class="breakdown card"
      ><view
        ><text>社群底薪</text
        ><strong>¥{{ fenToYuan(bill.baseSalary) }}</strong></view
      ><view
        ><text>配送提成</text
        ><strong>¥{{ fenToYuan(bill.deliveryIncome) }}</strong
        ><!-- #112 计酬模式副行 --><text class="breakdown__hint">{{
          commissionHint
        }}</text></view
      ><view
        ><text>跨期调整</text
        ><strong>¥{{ fenToYuan(bill.adjustment) }}</strong></view
      ></view
    ><view class="section-title"
      ><view
        ><text class="kicker green">DETAILS</text
        ><text class="section-title__main">提成明细</text></view
      ><!-- 笔数用信封 total（IK9AWX）：records 上限 100，超了不再少报 -->
<text class="section-title__sub"
        >共 {{ bill.total ?? bill.records.length }} 笔</text
      ></view
    ><view class="records card"
      ><view v-for="r in bill.records" :key="r.id" class="record"
        ><view class="record__icon" :class="{ 'record__icon--neg': r.amount < 0 }"></view
        ><view class="record__content"
          ><text class="record__title">{{ r.amount < 0 ? "退款冲回" : `${r.building} 配送` }}</text
          ><text class="muted"
            >{{ r.orderNo }} · {{ formatShort(r.createdAt) }}</text
          ></view
        ><text class="money" :class="{ 'money--neg': r.amount < 0 }">{{
          r.amount < 0
            ? `-¥${fenToYuan(-r.amount)}`
            : `+¥${fenToYuan(r.amount)}`
        }}</text></view
      ><view v-if="!bill.records.length" class="records__empty"
        >本月暂无提成记录</view
      ></view
    ></view
  >
</template>
<style scoped lang="scss">
@import "../../styles/theme.scss";
.income-page {
  background:
    radial-gradient(circle at 90% 7%, rgba(185, 242, 39, 0.2), transparent 25%),
    $paper;
}
.kicker {
  /* IK9W4V 补充：与履约设置一致，kicker 独占一行（DETAILS 在上、提成明细在下） */
  display: block;
  font-size: 20rpx;
  letter-spacing: 3rpx;
  color: $lime;
  font-weight: 900;
}
/* 主标题独立成行（同首页/我的页写法） */
.section-title__main {
  display: block;
}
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
  border-left: 2rpx solid $line;
}
.breakdown text,
.breakdown strong {
  display: block;
}
.breakdown text {
  font-size: 20rpx;
  color: $muted;
}
.breakdown strong {
  font-size: 26rpx;
  margin-top: 5rpx;
}
/* #112 计酬模式小字（配送提成格内副行） */
.breakdown__hint {
  margin-top: 4rpx;
  font-size: 18rpx;
}
.green {
  color: $primary;
}
.income-skeleton__hero,
.income-skeleton__break,
.income-skeleton__record {
  border-radius: 38rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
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
