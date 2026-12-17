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
import type { NightOrder } from "../../../types";

const props = defineProps<{
  order?: NightOrder;
  loading: boolean;
  countdown: string;
  accepting: boolean;
}>();

const emit = defineEmits<{
  (e: "open-orders"): void;
  (e: "accept"): void;
}>();

/** 预览卡商品件数合计 */
const itemCount = computed(() =>
  props.order ? props.order.items.reduce((s, i) => s + i.quantity, 0) : 0,
);
</script>

<template>
  <!-- 最新待接单预览卡（task card 同白天骨架）：整卡进订单 tab，
       行内金黄 quick-btn 一键接单（同订单页 accept 口径） -->
  <view
    v-if="order"
    class="task card"
    role="button"
    @tap="emit('open-orders')"
  >
    <view class="task__accent"></view>
    <view class="task__head"
      ><text class="package">{{ order.orderNo }}</text
      ><text class="status">{{ order.statusText }}</text></view
    >
    <view class="task__destination"
      ><view class="floor"
        ><text>{{ order.address.room }}</text></view
      ><view
        ><text class="building">{{ order.address.buildingName }}</text
        ><text class="contact"
          >{{ order.address.contactName }} {{ order.address.phone }}</text
        ></view
      ></view
    >
    <view class="task__meta"
      ><text>{{ itemCount }} 件</text
      ><text
        v-if="countdown"
        class="task__cd"
        :class="{ 'task__cd--timeout': countdown === '已超时' }"
        >剩余 {{ countdown }}</text
      ><text class="commission">¥{{ fenToYuan(order.payableAmount) }}</text></view
    >
    <view class="task__action"
      ><button
        class="quick-btn"
        :disabled="accepting"
        @tap.stop="emit('accept')"
      >
        {{ accepting ? "接单中…" : "接 单" }}
      </button></view
    >
  </view>
  <!-- 待接单空态（对齐白天空态引导）：去订单 tab 看看 -->
  <view
    v-else-if="!loading"
    class="empty card"
    role="button"
    @tap="emit('open-orders')"
  >
    <view class="empty__illustration" aria-hidden="true">
      <view class="empty__bag"></view>
      <view class="empty__spark"></view>
    </view>
    <text class="empty__title">暂无待接订单</text>
    <text class="empty__description">去订单页查看配送进度</text>
  </view>
</template>

<style scoped lang="scss">
@import "../../../styles/night.scss";

.card {
  background: $nb-home-surface;
  border: 1px solid $nb-home-outline;
  border-radius: 32rpx;
  box-shadow:
    inset 0 1px 0 rgba(237, 248, 216, 0.06),
    $nb-home-shadow;
}
.task__head,
.task__meta,
.task__action {
  display: flex;
  align-items: center;
}
.task {
  position: relative;
  overflow: hidden;
  padding: 28rpx;
  margin-bottom: 20rpx;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: opacity 180ms ease;
}
.task:active {
  background: #1a241d;
  opacity: 0.82;
}
.task__accent {
  position: absolute;
  left: 0;
  top: 26rpx;
  width: 7rpx;
  height: 70rpx;
  border-radius: 0 8rpx 8rpx 0;
  background: $nb-gold;
}
.task__head {
  justify-content: space-between;
}
.package {
  font-size: 22rpx;
  color: $nb-text-sub;
  font-weight: 700;
}
.status {
  background: rgba(255, 255, 255, 0.06);
  color: $nb-text-soft;
}
.task__destination {
  display: flex;
  align-items: center;
  gap: 18rpx;
  margin: 24rpx 0;
}
/* floor 格（白天同构）：夜宵语境放寝室号 */
.floor {
  min-width: 76rpx;
  height: 76rpx;
  padding: 0 10rpx;
  border-radius: 20rpx;
  background: #1a241d;
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: $nb-gold;
  display: flex;
  align-items: center;
  justify-content: center;
}
.floor text {
  font-size: 28rpx;
  font-weight: 900;
}
.building {
  display: block;
  font-size: 34rpx;
  font-weight: 900;
}
.contact {
  display: block;
  font-size: 20rpx;
  color: $nb-text-sub;
  margin-top: 4rpx;
}
.task__meta {
  gap: 14rpx;
  color: $nb-text-sub;
  font-size: 20rpx;
}
/* meta 倒计时徽章格：金黄弱底（同订单页 cd 口径） */
.task__cd {
  color: $nb-warn;
  background: rgba(251, 191, 36, 0.1);
  border-radius: 10rpx;
  padding: 3rpx 12rpx;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.task__cd--timeout {
  color: $nb-danger;
  background: rgba(248, 113, 113, 0.1);
}
.commission {
  margin-left: auto;
  color: $nb-text;
  font-size: 25rpx;
  font-weight: 900;
}
.task__action {
  justify-content: flex-end;
  border-top: 1px dashed rgba(255, 255, 255, 0.08);
  margin-top: 22rpx;
  padding-top: 18rpx;
}
/* 行内快捷接单（白天 quick-btn 同构）：金黄胶囊 */
.quick-btn {
  min-height: 44px;
  margin: 0;
  padding: 0 36rpx;
  border-radius: 999rpx;
  background: linear-gradient(135deg, #ffd75e, #ffc93c);
  color: $nb-gold-ink;
  font-size: 24rpx;
  font-weight: 900;
  display: flex;
  align-items: center;
}
.quick-btn[disabled] {
  opacity: 0.6;
}
.empty {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 6rpx;
  flex-direction: column;
  padding: 38rpx 24rpx;
  background: linear-gradient(
    135deg,
    rgba(32, 57, 40, 0.92),
    rgba(30, 43, 30, 0.94)
  );
  color: $nb-home-muted;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: opacity 180ms ease;
}
.empty:active {
  opacity: 0.82;
}
.empty__illustration {
  position: relative;
  display: grid;
  place-items: center;
  width: 92rpx;
  height: 92rpx;
  margin-bottom: 8rpx;
  border-radius: 50%;
  background: radial-gradient(
    circle,
    rgba(255, 226, 160, 0.12),
    transparent 72%
  );
}
.empty__bag {
  position: relative;
  width: 42rpx;
  height: 40rpx;
  border-radius: 9rpx 9rpx 13rpx 13rpx;
  border: 2rpx solid $nb-home-gold;
  transform: rotate(-9deg);
}
.empty__bag:before {
  content: "";
  position: absolute;
  width: 18rpx;
  height: 16rpx;
  top: -12rpx;
  left: 10rpx;
  border: 2rpx solid $nb-home-gold;
  border-bottom: none;
  border-radius: 12rpx 12rpx 0 0;
}
.empty__bag:after {
  content: "";
  position: absolute;
  width: 14rpx;
  height: 7rpx;
  top: 15rpx;
  left: 12rpx;
  border-bottom: 2rpx solid $nb-home-gold;
  border-radius: 50%;
}
.empty__spark {
  position: absolute;
  top: 13rpx;
  right: 14rpx;
  width: 8rpx;
  height: 8rpx;
  background: $nb-home-jade;
  transform: rotate(45deg);
}
.empty__title {
  font-size: 30rpx;
  font-weight: 600;
  color: $nb-home-text;
}
.empty__description {
  font-size: 24rpx;
  line-height: 1.7;
  color: $nb-home-muted;
}
.task:focus-visible,
.empty:focus-visible,
.quick-btn:focus-visible {
  outline: 2px solid $nb-home-gold;
  outline-offset: 4px;
}
@media (hover: hover) {
  .task:hover,
  .empty:hover {
    opacity: 0.86;
  }
}
@media (prefers-reduced-motion: reduce) {
  .task,
  .empty {
    transition: none;
  }
}
</style>
