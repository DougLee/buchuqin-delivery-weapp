<script lang="ts">
export default {
  options: {
    styleIsolation: "apply-shared",
  },
};
</script>

<script setup lang="ts">
import { computed } from "vue";
import { fenToYuan } from "../utils/money";
import type { NightOrder, Task } from "../types";

const props = withDefaults(
  defineProps<{
    index: number;
    theme?: "day" | "night";
    task?: Task;
    order?: NightOrder;
    showGender?: boolean;
    countdown?: string;
    actionLabel?: string;
    actionDisabled?: boolean;
    fallbackLinkLabel?: string;
  }>(),
  {
    theme: "day",
    showGender: true,
    actionDisabled: false,
    fallbackLinkLabel: "查看任务",
  },
);

const emit = defineEmits<{
  (e: "open"): void;
  (e: "action"): void;
}>();

const genderLabels: Record<string, string> = {
  male: "男生",
  female: "女生",
};

function itemsLine(o: NightOrder): string {
  const lines = o.items
    .slice(0, 2)
    .map((i) => `${i.name}×${i.quantity}`)
    .join(" · ");
  const rest = o.items.length - 2;
  return rest > 0 ? `${lines} 等 ${o.items.length} 件` : lines;
}

const seqText = computed(() => String(props.index + 1).padStart(2, "0"));
const orderNo = computed(() => props.task?.orderNo ?? props.order?.orderNo ?? "");
const statusText = computed(
  () => props.task?.statusText ?? props.order?.statusText ?? "",
);
const genderKey = computed(() => props.task?.buildingGender || "mixed");
const genderText = computed(() => genderLabels[genderKey.value] || "混合");
const secondTag = computed(() => (props.task ? "取" : "货"));
const secondLine = computed(() =>
  props.task ? props.task.warehouse : props.order ? itemsLine(props.order) : "",
);
const metaItems = computed(() => {
  if (props.task) {
    return [
      {
        label: "货量",
        value: `${props.task.itemCount} 件 / ${props.task.weight}kg`,
        money: false,
      },
      { label: "模式", value: props.task.modeText, money: false },
      {
        label: "预计收入",
        value: `¥${fenToYuan(props.task.commission)}`,
        money: true,
      },
    ];
  }
  if (props.order) {
    return [
      {
        label: "商品款",
        value: `¥${fenToYuan(props.order.productAmount)}`,
        money: false,
      },
      {
        label: "配送费",
        value: `¥${fenToYuan(props.order.deliveryFee)}`,
        money: false,
      },
      {
        label: "应付",
        value: `¥${fenToYuan(props.order.payableAmount)}`,
        money: true,
      },
    ];
  }
  return [];
});
const riderName = computed(() => props.task?.rider?.name ?? "");
</script>

<template>
  <view
    class="task-card"
    :class="{ 'task-card--night': theme === 'night' }"
    role="button"
    @tap="emit('open')"
  >
    <view class="task__top"
      ><view class="sequence">{{ seqText }}</view
      ><view class="head"
        ><text class="package">{{ orderNo }}</text
        ><text class="tc-status">{{ statusText }}</text></view
      ></view
    >
    <view class="route-row"
      ><view class="pin"><view></view></view
      ><view class="route"
        ><view class="route__leg"
          ><text class="route__tag route__tag--to">送</text
          ><text v-if="task" class="address"
            >{{ task.building
            }}<text
              v-if="showGender"
              class="gender-tag"
              :class="`gender-tag--${genderKey}`"
              >{{ genderText }}</text
            >
            · {{ task.floor }} 楼 · {{ task.room }}</text
          ><text v-else-if="order" class="address"
            >{{ order.address.buildingName }} {{ order.address.room }} ·
            {{ order.address.contactName }} {{ order.address.phone }}</text
          ></view
        ><view class="route__leg"
          ><text class="route__tag">{{ secondTag }}</text
          ><text class="warehouse">{{ secondLine }}</text></view
        ></view
      ></view
    >
    <view class="meta"
      ><view v-for="m in metaItems" :key="m.label"
        ><text>{{ m.label }}</text
        ><strong :class="{ money: m.money }">{{ m.value }}</strong></view
      ></view
    >
    <view v-if="riderName" class="rider-row"
      ><text>配送员</text><strong>{{ riderName }}</strong></view
    >
    <view class="footer"
      ><text
        v-if="countdown"
        class="cd"
        :class="{ 'cd--timeout': countdown === '已超时' }"
        >{{ countdown === "已超时" ? "接单已超时" : `剩余 ${countdown}` }}</text
      ><button
        v-if="actionLabel"
        class="grab-btn"
        :disabled="actionDisabled"
        @tap.stop="emit('action')"
      >
        {{ actionLabel }}
      </button><text v-else class="tc-link-chip">{{
        fallbackLinkLabel
      }}</text></view
    >
  </view>
</template>

<style scoped lang="scss">
@import "../styles/theme.scss";
@import "../styles/night.scss";

.task-card {
  --tc-bg: rgba(255, 255, 255, 0.96);
  --tc-border: 2rpx solid rgba(7, 63, 45, 0.07);
  --tc-radius: 30rpx;
  --tc-shadow: 0 12rpx 36rpx rgba(7, 63, 45, 0.07);
  --tc-active-bg: rgba(255, 255, 255, 0.96);
  --tc-top-border: 2rpx solid #{$line};
  --tc-seq-bg: #{$primary-dark};
  --tc-seq-color: #{$lime};
  --tc-muted: #{$muted};
  --tc-ink: #{$ink};
  --tc-status-bg: #{$soft};
  --tc-status-color: #{$primary-dark};
  --tc-pin-bg: #{$soft};
  --tc-pin-color: #{$primary};
  --tc-tag-bg: #{$soft};
  --tc-tag-color: #{$muted};
  --tc-tag-to-bg: #{$primary};
  --tc-tag-to-color: #fff;
  --tc-meta-bg: #f5f8f5;
  --tc-meta-border: 2rpx solid #{$line};
  --tc-money-color: #{$primary-dark};
  --tc-btn-height: 62rpx;
  --tc-btn-bg: #{$primary-dark};
  --tc-btn-color: #{$lime};
  --tc-chip-bg: rgba(24, 169, 87, 0.12);
  --tc-chip-color: #{$primary-dark};

  padding: 0;
  margin-bottom: 22rpx;
  overflow: hidden;
  background: var(--tc-bg);
  border: var(--tc-border);
  border-radius: var(--tc-radius);
  box-shadow: var(--tc-shadow);
}
.task-card--night {
  --tc-bg: #{$nb-surface};
  --tc-border: 1px solid #{$nb-border};
  --tc-radius: 32rpx;
  --tc-shadow: #{$nb-card-highlight}, #{$nb-shadow};
  --tc-active-bg: #1a241d;
  --tc-top-border: 1px solid rgba(255, 255, 255, 0.07);
  --tc-seq-bg: #1a241d;
  --tc-seq-color: #{$nb-gold};
  --tc-muted: #{$nb-text-sub};
  --tc-ink: #{$nb-text};
  --tc-status-bg: rgba(74, 222, 128, 0.1);
  --tc-status-color: #{$nb-success};
  --tc-pin-bg: rgba(255, 255, 255, 0.05);
  --tc-pin-color: #{$nb-gold};
  --tc-tag-bg: rgba(255, 255, 255, 0.05);
  --tc-tag-color: #{$nb-text-sub};
  --tc-tag-to-bg: #{$nb-gold};
  --tc-tag-to-color: #{$nb-gold-ink};
  --tc-meta-bg: rgba(255, 255, 255, 0.04);
  --tc-meta-border: 1px solid rgba(255, 255, 255, 0.06);
  --tc-money-color: #{$nb-gold};
  --tc-btn-height: 44px;
  --tc-btn-bg: #{$nb-cta-gradient};
  --tc-btn-color: #{$nb-gold-ink};
  --tc-chip-bg: rgba(255, 215, 94, 0.12);
  --tc-chip-color: #{$nb-gold};
}
.task-card--night:active {
  background: var(--tc-active-bg);
}
.task__top {
  display: grid;
  grid-template-columns: 80rpx 1fr;
  align-items: center;
  border-bottom: var(--tc-top-border);
}
.sequence {
  height: 78rpx;
  background: var(--tc-seq-bg);
  color: var(--tc-seq-color);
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
  color: var(--tc-muted);
  font-weight: 700;
}
.tc-status {
  padding: 7rpx 16rpx;
  border-radius: 999rpx;
  background: var(--tc-status-bg);
  color: var(--tc-status-color);
  font-size: 21rpx;
  font-weight: 800;
}
.route-row {
  display: flex;
  gap: 20rpx;
  align-items: center;
  padding: 28rpx;
}
.pin {
  flex: none;
  width: 64rpx;
  height: 64rpx;
  border-radius: 20rpx;
  background: var(--tc-pin-bg);
  display: grid;
  place-items: center;
}
.pin view {
  width: 20rpx;
  height: 20rpx;
  border: 6rpx solid var(--tc-pin-color);
  border-radius: 50%;
  position: relative;
}
.pin view:after {
  content: "";
  position: absolute;
  bottom: -13rpx;
  left: 2rpx;
  border: 5rpx solid transparent;
  border-top-color: var(--tc-pin-color);
}
.route {
  min-width: 0;
  flex: 1;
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
  color: var(--tc-tag-color);
  background: var(--tc-tag-bg);
  border-radius: 10rpx;
  padding: 2rpx 12rpx;
}
.route__tag--to {
  color: var(--tc-tag-to-color);
  background: var(--tc-tag-to-bg);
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
.warehouse {
  font-size: 21rpx;
  color: var(--tc-muted);
}
.meta {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: 0 28rpx;
  padding: 20rpx 0;
  background: var(--tc-meta-bg);
  border-radius: 20rpx;
}
.meta view {
  text-align: center;
}
.meta view + view {
  border-left: var(--tc-meta-border);
}
.meta text,
.meta strong {
  display: block;
}
.meta text {
  font-size: 20rpx;
  color: var(--tc-muted);
}
.meta strong {
  font-size: 22rpx;
  margin-top: 3rpx;
}
.meta .money {
  color: var(--tc-money-color);
  font-size: 26rpx;
}
.rider-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin: 16rpx 28rpx 0;
  padding: 14rpx 20rpx;
  background: var(--tc-meta-bg);
  border-radius: 16rpx;
}
.rider-row text {
  font-size: 20rpx;
  color: var(--tc-muted);
}
.rider-row strong {
  font-size: 22rpx;
  color: var(--tc-ink);
}
.footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 14rpx;
  padding: 22rpx 28rpx;
}
.cd {
  margin-right: auto;
  font-size: 21rpx;
  font-weight: 800;
  color: $nb-warn;
  background: rgba(251, 191, 36, 0.1);
  border-radius: 14rpx;
  padding: 7rpx 16rpx;
  font-variant-numeric: tabular-nums;
}
.cd--timeout {
  color: $nb-danger;
  background: rgba(248, 113, 113, 0.1);
}
.grab-btn {
  min-height: var(--tc-btn-height);
  margin: 0;
  padding: 0 36rpx;
  border-radius: 999rpx;
  background: var(--tc-btn-bg);
  color: var(--tc-btn-color);
  font-size: 24rpx;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
}
.grab-btn[disabled] {
  opacity: 0.6;
}
.tc-link-chip {
  display: inline-flex;
  align-items: center;
  padding: 8rpx 20rpx;
  border-radius: 999rpx;
  background: var(--tc-chip-bg);
  color: var(--tc-chip-color);
  font-size: 22rpx;
  font-weight: 800;
}
</style>
