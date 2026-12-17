<script setup lang="ts">
import { ref, watch } from "vue";

const props = defineProps<{
  visible: boolean;
  title: string;
  placeholder: string;
}>();

const emit = defineEmits<{
  (e: "cancel"): void;
  (e: "confirm", value: string): void;
}>();

const inputValue = ref("");

watch(
  () => props.visible,
  (open) => {
    if (open) inputValue.value = "";
  },
);

/** 弹层确定（IK9U4I）：trim 后提交，空串按取消语义交给调用方判断 */
function confirm() {
  emit("confirm", inputValue.value.trim());
}
</script>

<template>
  <!-- 自绘输入弹层（IK9AX1）：扫码兜底 / 转单原因 / 异常备注 -->
  <view v-if="visible" class="input-dialog"
    ><view class="input-dialog__mask" @tap="emit('cancel')"></view
    ><view class="input-dialog__panel"
      ><text class="input-dialog__title">{{ title }}</text
      ><input
        v-model="inputValue"
        class="input-dialog__input"
        :placeholder="placeholder"
        placeholder-class="input-dialog__placeholder"
        :focus="visible"
        confirm-type="done"
        @confirm="confirm()"
      /><view class="input-dialog__actions"
      ><button class="input-dialog__btn" @tap="emit('cancel')">取消</button
      ><button
        class="input-dialog__btn input-dialog__btn--primary"
        @tap="confirm()"
      >
        确定
      </button></view
    ></view
  ></view>
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";

.input-dialog__mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 30, 20, 0.5);
  z-index: 998;
}
.input-dialog__panel {
  position: fixed;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 600rpx;
  z-index: 999;
  background: #fff;
  border-radius: 28rpx;
  padding: 40rpx 32rpx 28rpx;
  box-sizing: border-box;
}
.input-dialog__title {
  display: block;
  text-align: center;
  font-size: 34rpx;
  font-weight: 900;
  margin-bottom: 26rpx;
}
.input-dialog__input {
  height: 92rpx;
  border: 2rpx solid $line;
  border-radius: 18rpx;
  background: $paper;
  padding: 0 24rpx;
  font-size: 30rpx;
}
.input-dialog__placeholder {
  color: #8a938d;
}
.input-dialog__actions {
  display: flex;
  gap: 18rpx;
  margin-top: 28rpx;
}
.input-dialog__btn {
  flex: 1;
  min-height: 88rpx;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 44rpx;
  background: $paper;
  color: $ink;
  font-size: 30rpx;
  font-weight: 700;
}
.input-dialog__btn--primary {
  background: $primary-dark;
  color: #fff;
}
</style>
