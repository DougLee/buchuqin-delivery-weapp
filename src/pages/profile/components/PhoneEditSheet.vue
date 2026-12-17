<script setup lang="ts">
import { ref, watch } from "vue";

const props = withDefaults(
  defineProps<{
    visible: boolean;
    currentPhone?: string;
    saving: boolean;
    nightMode?: boolean;
  }>(),
  {
    currentPhone: "",
    nightMode: false,
  },
);

const emit = defineEmits<{
  (e: "close"): void;
  (e: "submit-phone", phone: string): void;
  (e: "wechat-phone", event: { detail: { code?: string; errMsg?: string } }): void;
}>();

const phoneInput = ref("");

watch(
  () => props.visible,
  (open) => {
    if (open) phoneInput.value = "";
  },
);

/** 手动输入提交：同后端正则 /^[0-9-]{3,20}$/ 校验 */
function submitPhoneInput() {
  const phone = phoneInput.value.trim();
  if (props.saving) return;
  if (!/^[0-9-]{3,20}$/.test(phone)) {
    uni.showToast({ title: "请输入正确的手机号或座机", icon: "none" });
    return;
  }
  emit("submit-phone", phone);
}

function onWechatPhone(e: { detail: { code?: string; errMsg?: string } }) {
  emit("wechat-phone", e);
}
</script>

<template>
  <!-- 修改联系电话弹层（道哥 2026-10-20）：底部弹出，一键获取本机号
       （微信原生授权）与手动输入双通道 -->
  <view
    v-if="visible"
    class="phone-sheet-mask"
    :class="{ 'phone-sheet-mask--night': nightMode }"
    @tap="emit('close')"
    ><view class="phone-sheet" @tap.stop
      ><view class="phone-sheet__head"
        ><text class="phone-sheet__title">修改联系电话</text
        ><text
          class="phone-sheet__close"
          role="button"
          @tap="emit('close')"
          >✕</text
        ></view
      ><text class="phone-sheet__current"
        >当前：{{ currentPhone || "未设置" }}</text
      ><button
        class="phone-sheet__wechat"
        open-type="getPhoneNumber"
        :disabled="saving"
        @getphonenumber="onWechatPhone"
        ><view class="phone-sheet__wechat-icon"></view
        >一键获取本机手机号</button
      ><view class="phone-sheet__divider"><text>或手动输入</text></view
      ><input
        v-model="phoneInput"
        class="phone-sheet__input"
        type="text"
        maxlength="20"
        placeholder="手机号或座机，如 138xxxx5678"
        placeholder-class="phone-sheet__ph"
      /><button
        class="phone-sheet__submit"
        :disabled="saving || !phoneInput.trim()"
        @tap="submitPhoneInput"
        >{{ saving ? "保存中…" : "保存" }}</button
      ></view
    ></view
  >
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";
@import "../../../styles/night.scss";

.phone-sheet-mask {
  --pf-sheet-mask: rgba(6, 46, 35, 0.45);
  --pf-sheet-bg: #fff;
  --pf-sheet-border: none;
  --pf-sheet-shadow: none;
  --pf-sheet-title: #153628;
  --pf-sheet-sub: #8a978f;
  --pf-sheet-div: #b9c4bd;
  --pf-sheet-div-line: #eef3ef;
  --pf-sheet-input-bg: #fafbfa;
  --pf-sheet-input-border: 2rpx solid #e8ece8;
  --pf-sheet-input-fg: #{$ink};
  --pf-sheet-submit-bg: #f0f5f1;
  --pf-sheet-submit-fg: #0b4b36;

  position: fixed;
  inset: 0;
  z-index: 90;
  background: var(--pf-sheet-mask);
  display: flex;
  align-items: flex-end;
}
.phone-sheet-mask--night {
  --pf-sheet-mask: rgba(0, 0, 0, 0.6);
  --pf-sheet-bg: #{$nb-surface};
  --pf-sheet-border: 1px solid #{$nb-border};
  --pf-sheet-shadow: #{$nb-card-highlight}, #{$nb-shadow};
  --pf-sheet-title: #eef4ef;
  --pf-sheet-sub: #{$nb-text-sub};
  --pf-sheet-div: #5d6f63;
  --pf-sheet-div-line: rgba(255, 255, 255, 0.08);
  --pf-sheet-input-bg: #{$nb-bg};
  --pf-sheet-input-border: 1px solid rgba(255, 255, 255, 0.1);
  --pf-sheet-input-fg: #eef4ef;
  --pf-sheet-submit-bg: rgba(255, 215, 94, 0.14);
  --pf-sheet-submit-fg: #ffd75e;
}
.phone-sheet {
  width: 100%;
  background: var(--pf-sheet-bg);
  border: var(--pf-sheet-border);
  box-shadow: var(--pf-sheet-shadow);
  border-radius: 34rpx 34rpx 0 0;
  padding: 34rpx 34rpx calc(40rpx + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
}
.phone-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.phone-sheet__title {
  font-size: 32rpx;
  font-weight: 800;
  color: var(--pf-sheet-title);
}
.phone-sheet__close {
  padding: 8rpx;
  font-size: 28rpx;
  color: var(--pf-sheet-sub);
}
.phone-sheet__current {
  margin-top: 10rpx;
  font-size: 23rpx;
  color: var(--pf-sheet-sub);
}
.phone-sheet__wechat {
  margin-top: 28rpx;
  height: 92rpx;
  border-radius: 46rpx;
  background: linear-gradient(135deg, #07883b, #25b95a);
  color: #fff;
  font-size: 30rpx;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12rpx;
  border: none;
  box-shadow: 0 10rpx 24rpx rgba(7, 136, 59, 0.18);
}
.phone-sheet__wechat::after {
  border: none;
}
.phone-sheet__wechat[disabled] {
  opacity: 0.6;
  color: #fff;
  background: linear-gradient(135deg, #07883b, #25b95a);
}
/* 纯 CSS 手机图标（对齐项目 icon 语言，不用 emoji） */
.phone-sheet__wechat-icon {
  width: 20rpx;
  height: 30rpx;
  border: 3rpx solid #fff;
  border-radius: 6rpx;
  position: relative;
}
.phone-sheet__wechat-icon::after {
  content: "";
  position: absolute;
  bottom: 3rpx;
  left: 50%;
  width: 6rpx;
  height: 4rpx;
  background: #fff;
  border-radius: 1rpx;
  transform: translateX(-50%);
}
.phone-sheet__divider {
  display: flex;
  align-items: center;
  gap: 18rpx;
  margin: 30rpx 0;
  color: var(--pf-sheet-div);
  font-size: 22rpx;
}
.phone-sheet__divider::before,
.phone-sheet__divider::after {
  content: "";
  flex: 1;
  height: 1rpx;
  background: var(--pf-sheet-div-line);
}
.phone-sheet__input {
  height: 88rpx;
  border: var(--pf-sheet-input-border);
  border-radius: 20rpx;
  padding: 0 28rpx;
  font-size: 28rpx;
  background: var(--pf-sheet-input-bg);
  color: var(--pf-sheet-input-fg);
}
.phone-sheet__ph {
  color: var(--pf-sheet-div);
}
.phone-sheet__submit {
  margin-top: 24rpx;
  height: 88rpx;
  border-radius: 44rpx;
  background: var(--pf-sheet-submit-bg);
  color: var(--pf-sheet-submit-fg);
  font-size: 30rpx;
  font-weight: 700;
  border: none;
}
.phone-sheet__submit::after {
  border: none;
}
.phone-sheet__submit[disabled] {
  opacity: 0.45;
  color: var(--pf-sheet-submit-fg);
  background: var(--pf-sheet-submit-bg);
}
</style>
