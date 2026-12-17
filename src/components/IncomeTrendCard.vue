<script setup lang="ts">
export interface TrendBar {
  label: string;
  count: number;
  height: number;
}

withDefaults(
  defineProps<{
    theme?: "day" | "night";
    kicker: string;
    label: string;
    amount: string;
    month?: string;
    monthEnd?: string;
    bars?: TrendBar[];
    trendText?: string;
    showOrbit?: boolean;
  }>(),
  {
    theme: "day",
    showOrbit: false,
  },
);

const emit = defineEmits<{
  (e: "month-change", value: string): void;
}>();

function onMonthChange(e: { detail: { value: string } }) {
  emit("month-change", e.detail.value);
}
</script>

<template>
  <view
    class="income-hero"
    :class="{
      'income-hero--night': theme === 'night',
      'income-hero--orbit': showOrbit,
    }"
  >
    <view class="income-hero__top"
      ><view
        ><text class="kicker">{{ kicker }}</text
        ><text class="label">{{ label }}</text></view
      ><picker
        v-if="month !== undefined"
        class="month-picker"
        mode="date"
        fields="month"
        :value="month"
        :end="monthEnd || undefined"
        aria-label="选择收入月份"
        @change="onMonthChange"
        ><view class="bill-tag"
          ><text class="bill-tag__month">{{ month }}</text
          ><view class="bill-tag__chevron" aria-hidden="true"></view></view
      ></picker>
    </view>
    <text class="amount"><small>¥</small>{{ amount }}</text>
    <view v-if="(bars && bars.length) || trendText" class="trend"
      ><view v-if="bars && bars.length" class="trend__bars"
        ><view
          v-for="d in bars"
          :key="d.label"
          class="trend__bar"
          :class="{ 'trend__bar--dim': !d.count }"
          :style="{ height: d.height + 'px' }"
        ></view></view
      ><text v-if="trendText" class="trend__text">{{ trendText }}</text></view
    >
  </view>
</template>

<style scoped lang="scss">
@import "../styles/theme.scss";
@import "../styles/night.scss";

.income-hero {
  position: relative;
  overflow: hidden;
  padding: 36rpx;
  border-radius: 38rpx;
  background: linear-gradient(145deg, $primary-deep, $primary-dark);
  color: #fff;
  box-shadow: 0 18rpx 42rpx rgba(3, 45, 34, 0.22);
}
.income-hero:after {
  content: "";
  position: absolute;
  width: 230rpx;
  height: 230rpx;
  border-radius: 50%;
  right: -80rpx;
  bottom: -110rpx;
  background: rgba(185, 242, 39, 0.1);
  pointer-events: none;
}
.income-hero--night {
  @include nb-hero;
  border-radius: 38rpx;
}
.income-hero--night:after {
  @include nb-halo;
}
.income-hero--orbit:before {
  content: "";
  position: absolute;
  right: -60rpx;
  bottom: -100rpx;
  width: 350rpx;
  height: 230rpx;
  border: 1px solid rgba(223, 228, 162, 0.14);
  border-radius: 50%;
  transform: rotate(-32deg);
  pointer-events: none;
}
.income-hero text {
  display: block;
}
.income-hero__top {
  position: relative;
  display: flex;
  justify-content: space-between;
}
.kicker {
  font-size: 20rpx;
  letter-spacing: 3rpx;
  color: $lime;
  font-weight: 900;
}
.income-hero--night .kicker {
  color: $nb-success;
}
.label {
  font-size: 24rpx;
  margin-top: 8rpx;
  opacity: 0.78;
}
.month-picker {
  flex: none;
  display: flex;
  align-items: center;
  align-self: flex-start;
  min-height: 44px;
  cursor: pointer;
}
.bill-tag {
  min-height: 48rpx;
  padding: 6rpx 18rpx;
  gap: 12rpx;
  border: 2rpx solid rgba(255, 255, 255, 0.24);
  border-radius: 999rpx;
  font-size: 20rpx;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}
.income-hero--night .bill-tag {
  min-height: 64rpx;
  padding: 10rpx 20rpx;
  gap: 16rpx;
  border: 1px solid rgba(210, 235, 171, 0.22);
  background: rgba(210, 235, 171, 0.06);
  font-size: 22rpx;
  color: $nb-text-soft;
}
.bill-tag__month {
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
}
.bill-tag__chevron {
  flex: none;
  width: 10rpx;
  height: 10rpx;
  margin-top: -5rpx;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  border-radius: 1px;
  transform: rotate(45deg);
  opacity: 0.75;
}
.amount {
  position: relative;
  font-size: 76rpx;
  line-height: 1.1;
  font-weight: 900;
  margin: 22rpx 0;
  font-variant-numeric: tabular-nums;
}
.income-hero--night .amount {
  font-weight: 600;
  color: $nb-gold;
}
.amount small {
  font-size: 32rpx;
  margin-right: 8rpx;
}
.trend {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  font-size: 20rpx;
  opacity: 0.76;
}
.income-hero--night .trend {
  opacity: 0.86;
}
.income-hero--night .trend__text {
  color: $nb-text-sub;
}
.trend__bars {
  height: 48rpx;
  display: flex;
  align-items: flex-end;
  gap: 7rpx;
  flex: none;
}
.income-hero--night .trend__bars {
  height: 48px;
  gap: 12rpx;
  margin-right: 20rpx;
}
.trend__bar {
  width: 8rpx;
  border-radius: 8rpx;
  background: $lime;
}
.income-hero--night .trend__bar {
  width: 12rpx;
  background: $nb-gold;
}
.trend__bar--dim {
  opacity: 0.35;
}
.income-hero--night .trend__bar--dim {
  opacity: 0.3;
}
</style>
