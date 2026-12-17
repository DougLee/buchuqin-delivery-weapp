<script setup lang="ts">
defineProps<{
  visible: boolean;
  opening: boolean;
}>();

const emit = defineEmits<{
  (e: "dismiss"): void;
  (e: "confirm"): void;
}>();
</script>

<template>
  <!-- IKDQP9 上岗引导半屏：骑手首次切「接单中」弹一次（storage 标记）。
       三轮视觉（道哥 2026-09-07）：回退 0fec881 认可的骨架（左对齐+授权
       示意卡），内容精简——示意卡只留头部与复选框教学行，去「取消/允许」
       按钮与长文案；CSS 铃铛图形废弃（真机渲染崩） -->
  <view v-if="visible" class="notify-guide">
    <view class="notify-guide__mask" @tap="emit('dismiss')"></view>
    <view class="notify-guide__panel">
      <text class="notify-guide__title">新单微信秒通知</text>
      <text class="notify-guide__desc"
        >不用盯着小程序，出了单微信直接提醒你</text
      >
      <view class="notify-guide__actions">
        <button class="notify-guide__btn" @tap="emit('dismiss')">暂不</button>
        <button
          class="notify-guide__btn notify-guide__btn--primary"
          :disabled="opening"
          @tap="emit('confirm')"
        >
          {{ opening ? "开启中…" : "开启通知" }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";

/* 上岗引导半屏：mask + 底部圆角面板（同 input-dialog 层级口径），240ms 上滑 */
.notify-guide {
  position: fixed;
  inset: 0;
  z-index: 1001;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}
.notify-guide__mask {
  position: absolute;
  inset: 0;
  background: rgba(10, 30, 18, 0.55);
  animation: notify-fade 0.2s;
}
.notify-guide__panel {
  position: relative;
  margin-top: auto;
  background: #fff;
  border-radius: 36rpx 36rpx 0 0;
  padding: 48rpx 40rpx calc(36rpx + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  animation: guide-panel-up 0.26s cubic-bezier(0.22, 1, 0.36, 1);
}
@keyframes guide-panel-up {
  from {
    transform: translateY(24%);
    opacity: 0.6;
  }
}
.notify-guide__title {
  font-size: 38rpx;
  font-weight: 900;
  color: $ink;
}
.notify-guide__desc {
  margin-top: 12rpx;
  font-size: 26rpx;
  color: #667069;
}
.notify-guide__actions {
  display: flex;
  gap: 18rpx;
  width: 100%;
  margin-top: 34rpx;
}
.notify-guide__btn {
  flex: 1;
  min-height: 96rpx;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 999rpx;
  background: $paper;
  color: $ink;
  font-size: 30rpx;
  font-weight: 700;
}
.notify-guide__btn--primary {
  background: $primary-dark;
  color: $lime;
  font-weight: 900;
}
.notify-guide__btn--primary[disabled] {
  opacity: 0.6;
}
@keyframes notify-fade {
  from {
    opacity: 0;
  }
}
</style>
