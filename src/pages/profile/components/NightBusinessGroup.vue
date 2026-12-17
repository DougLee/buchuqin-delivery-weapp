<script lang="ts">
export default {
  options: {
    styleIsolation: "apply-shared",
  },
};
</script>

<script setup lang="ts">
import { computed } from "vue";
import { fenToYuan } from "../../../utils/money";
import { nightStoreStatusText } from "../../../utils/night";
import type { NightDashboard } from "../../../types";

const props = withDefaults(
  defineProps<{
    hasNightStore: boolean;
    hasNightHistory: boolean;
    nightDash?: NightDashboard;
    nightProductCount?: number;
    aftersalePending: number;
    nightMode?: boolean;
  }>(),
  {
    nightMode: false,
  },
);

const emit = defineEmits<{
  (e: "navigate", url: string): void;
}>();

/** 夜宵经营分组摘要行 */
const nightDepositLine = computed(() =>
  props.nightDash
    ? `¥${fenToYuan(props.nightDash.deposit)} · 可进货额度 ¥${fenToYuan(Math.max(0, props.nightDash.deposit - props.nightDash.stockValue))}`
    : "押金与进货额度",
);

const nightStockLine = computed(() => {
  const d = props.nightDash;
  const kinds = props.nightProductCount;
  if (!d) return "库存货值与商品";
  const count = kinds === undefined ? "-- 种商品" : `${kinds} 种商品`;
  return `库存货值 ¥${fenToYuan(d.stockValue)} · ${count}`;
});

const aftersaleLine = computed(() =>
  props.aftersalePending
    ? `${props.aftersalePending} 单待处理`
    : "同意 · 拒绝 · 转交平台",
);
</script>

<template>
  <!-- V4 夜宵经营分组（画面④）：与白天分组同款白卡行，仅月牙小标识别；
       仅「有夜宵店（楼长资格）」渲染，配送员不渲染；三行带实时数据摘要 -->
  <view
    v-if="hasNightHistory"
    class="menu card night-group"
    :class="{ 'night-group--night': nightMode }"
  >
    <view class="night-group__head"
      ><text class="night-group__title">夜宵历史与待办</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/orders-tab')"
      ><view class="menu__body"><text>历史订单与配送收尾</text></view
      ><text class="link-chip">查看</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/stock-orders')"
      ><view class="menu__body"><text>备货进度与待收货</text></view
      ><text class="link-chip">核对</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/deposit')"
      ><view class="menu__body"><text>押金记录</text></view
      ><text class="link-chip">查看</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/income-tab')"
      ><view class="menu__body"><text>历史收入</text></view
      ><text class="link-chip">查看</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/inventory')"
      ><view class="menu__body"><text>盘点审核记录与库存流水</text></view
      ><text class="link-chip">查看</text></view
    >
  </view>
  <view
    v-if="hasNightStore"
    class="menu card night-group"
    :class="{ 'night-group--night': nightMode }"
  >
    <view class="night-group__head">
      <view class="night-group__moon"></view>
      <text class="night-group__title"
        >夜宵经营{{
          nightDash?.store.buildingName
            ? ` · ${nightDash.store.buildingName}店`
            : ""
        }}</text
      >
      <text
        v-if="nightDash"
        class="night-group__chip"
        :class="{ 'night-group__chip--on': nightDash.store.status === 'open' }"
        >{{ nightStoreStatusText(nightDash.store.status) }}</text
      >
    </view>
    <view role="button" @tap="emit('navigate', '/pages/night/deposit')"
      ><view class="menu__icon night-ic-deposit"></view
      ><view class="menu__body"
        ><text>押金</text><text>{{ nightDepositLine }}</text></view
      ><text class="link-chip">进入</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/stock')"
      ><view class="menu__icon night-ic-stock"></view
      ><view class="menu__body"
        ><text>进货备货</text><text>{{ nightStockLine }}</text></view
      ><text class="link-chip">进入</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/aftersales')"
      ><view class="menu__icon night-ic-goods"></view
      ><view class="menu__body"
        ><text>售后处理</text><text>{{ aftersaleLine }}</text></view
      ><text v-if="aftersalePending" class="night-group__badge">{{
        aftersalePending > 99 ? "99+" : aftersalePending
      }}</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/products')"
      ><view class="menu__icon night-ic-goods"></view
      ><view class="menu__body"
        ><text>商品管理</text><text>上下架 · 停售以后台为准</text></view
      ><text class="link-chip">进入</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/stock-orders')"
      ><view class="menu__icon night-ic-stock"></view
      ><view class="menu__body"
        ><text>备货进度与收货</text><text>审核进度 · 核对实收数量</text></view
      ><text class="link-chip">进入</text></view
    >
    <view role="button" @tap="emit('navigate', '/pages/night/inventory')"
      ><view class="menu__icon night-ic-goods"></view
      ><view class="menu__body"
        ><text>库存盘点与报损</text><text>申报差异 · 审核记录 · 库存流水</text></view
      ><text class="link-chip">进入</text></view
    >
  </view>
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";
@import "../../../styles/night.scss";

.menu {
  padding: 2rpx 24rpx;
}
.night-group--night {
  @include nb-card;
}
.menu > view {
  min-height: 124rpx;
  display: flex;
  align-items: center;
  gap: 18rpx;
  border-bottom: var(--pf-line, 2rpx solid #{$line});
}
.menu > view:last-child {
  border-bottom: none;
}
.menu__icon {
  width: 64rpx;
  height: 64rpx;
  border-radius: 19rpx;
  background: var(--pf-icon-bg, #{$soft});
  position: relative;
}
.menu__body {
  flex: 1;
}
.menu__body text {
  display: block;
}
.menu__body text:first-child {
  font-weight: 800;
  color: var(--pf-ink, #{$ink});
}
.menu__body text:last-child {
  font-size: 20rpx;
  color: var(--pf-muted, #{$muted});
  margin-top: 3rpx;
}
.night-group .link-chip {
  background: var(--pf-chip-bg, rgba(24, 169, 87, 0.12));
  color: var(--pf-chip-fg, #{$primary-dark});
}
.night-group__head {
  display: flex;
  align-items: center;
  gap: 14rpx;
  min-height: 88rpx;
  border-bottom: var(--pf-line, 2rpx solid #{$line});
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
  background: var(--pf-moon-cut, #fff);
}
.night-group__title {
  flex: 1;
  font-size: 27rpx;
  font-weight: 900;
  color: var(--pf-ink, #{$ink});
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
.night-group__chip--on {
  background: #ffd75e;
  color: #6b4a00;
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
/* 分组行图标（复用 menu__icon 底 + CSS 字形）：押金 ¥ 金 / 备货 袋 绿 / 商品 列表 蓝 */
.night-ic-deposit:before {
  content: "¥";
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 30rpx;
  font-weight: 900;
  color: var(--pf-ic-deposit, #b07800);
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
  border: 4rpx solid var(--pf-ic-stock, #0d6b3a);
  border-radius: 8rpx;
}
.night-ic-stock:after {
  content: "";
  position: absolute;
  left: 24rpx;
  right: 24rpx;
  top: 8rpx;
  height: 14rpx;
  border: 4rpx solid var(--pf-ic-stock, #0d6b3a);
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
  background: var(--pf-ic-goods, #2563eb);
}
.night-ic-goods:before {
  top: 18rpx;
  box-shadow: 0 11rpx 0 var(--pf-ic-goods, #2563eb);
}
.night-ic-goods:after {
  top: 40rpx;
}
</style>
