<script setup lang="ts">
import { ref, watch } from "vue";
import ProofImagePicker from "../../../components/ProofImagePicker.vue";

const props = defineProps<{
  visible: boolean;
  title: string;
  customerPickup: boolean;
  submitting: boolean;
}>();

const emit = defineEmits<{
  (e: "cancel"): void;
  (e: "confirm", payload: { images: string[]; remark: string }): void;
}>();

const proofImages = ref<string[]>([]);
const remark = ref("");
const uploading = ref(false);

watch(
  () => props.visible,
  (open) => {
    if (open) {
      proofImages.value = [];
      remark.value = "";
      uploading.value = false;
    }
  },
);

function removeProof(index: number) {
  proofImages.value = proofImages.value.filter((_, i) => i !== index);
}

/** 送达确认弹窗提交（IKA580）：凭证或备注二选一（自提单必须上传照片） */
function confirm() {
  if (props.submitting || uploading.value) return;
  if (props.customerPickup && !proofImages.value.length) {
    uni.showToast({ title: "请上传楼下送达凭证照片", icon: "none" });
    return;
  }
  if (!proofImages.value.length && !remark.value.trim()) {
    uni.showToast({ title: "请上传凭证照片或填写备注", icon: "none" });
    return;
  }
  emit("confirm", {
    images: [...proofImages.value],
    remark: remark.value.trim(),
  });
}
</script>

<template>
  <!-- 送达确认弹窗（IKA580）：凭证照片 + 备注，二选一 -->
  <view v-if="visible" class="input-dialog"
    ><view class="input-dialog__mask"></view
    ><view class="input-dialog__panel deliver-panel"
      ><text class="input-dialog__title">{{ title }}</text
      ><text class="deliver-hint"
        >{{
          customerPickup
            ? "请上传楼下送达凭证照片，提交后将通知用户确认取货"
            : "上传凭证照片或填写备注（用户不在、放某地等情况留证），至少完成一项"
        }}</text
      ><view class="deliver-photos"
        ><view
          v-for="(img, i) in proofImages"
          :key="img"
          class="deliver-photo"
          ><image :src="img" mode="aspectFill" @tap="removeProof(i)"
        /></view
        ><ProofImagePicker
          v-if="proofImages.length < 3"
          v-model="proofImages"
          :max="3"
          :disabled="submitting"
          theme="day"
          label="＋ 凭证"
          @busy="uploading = $event"
        /></view
      ><input
        v-model="remark"
        class="input-dialog__input"
        maxlength="100"
        placeholder="备注（选填）：如放门口 / 用户不在"
        placeholder-class="input-dialog__placeholder"
      /><view class="input-dialog__actions"
      ><button class="input-dialog__btn" @tap="emit('cancel')">取消</button
      ><button
        class="input-dialog__btn input-dialog__btn--primary"
        :disabled="submitting || uploading"
        @tap="confirm"
      >
        确认送达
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
/* 送达确认弹窗（IKA580）：凭证缩略图 + 备注 */
.deliver-panel {
  width: 640rpx;
}
.deliver-hint {
  display: block;
  font-size: 22rpx;
  color: $muted;
  margin-bottom: 20rpx;
}
.deliver-photos {
  display: flex;
  gap: 16rpx;
  margin-bottom: 22rpx;
}
.deliver-photo {
  width: 140rpx;
  height: 140rpx;
  border-radius: 18rpx;
  overflow: hidden;
  background: $soft;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 900;
  color: $primary-dark;
  font-size: 40rpx;
}
.deliver-photo image {
  width: 100%;
  height: 100%;
}
</style>
