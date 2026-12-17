<script lang="ts">
export default {
  options: {
    styleIsolation: "apply-shared",
  },
};
</script>

<script setup lang="ts">
withDefaults(
  defineProps<{
    showQuota: boolean;
    quota: number | null;
    adding: boolean;
    gzhQrcode?: string;
    gzhBound: boolean | null;
    nightMode?: boolean;
  }>(),
  {
    gzhQrcode: "",
    nightMode: false,
  },
);

const emit = defineEmits<{
  (e: "add-quota"): void;
  (e: "show-gzh-qrcode"): void;
}>();
</script>

<template>
  <!-- 道哥 2026-09-09：楼长（含实习）也收到楼下推送，额度卡与骑手一致放开 -->
  <view
    v-if="showQuota"
    class="notify card"
    :class="{ 'notify--night': nightMode }"
    ><view class="notify__icon"></view
    ><text class="notify__title">接单通知</text
    ><view class="notify__quota"
      ><text
        class="notify__num"
        :class="{ 'notify__num--zero': quota === 0 }"
        >{{ quota == null ? "—" : quota }}</text
      ><text class="notify__unit">条</text></view
    ><!-- +1 圆钮：一次攒一条可连点；::after 外扩命中区 --><button
      class="notify__add"
      :disabled="adding"
      :aria-label="adding ? '补充中' : '补充一条通知额度'"
      @tap="emit('add-quota')"
    >
      {{ adding ? "···" : "+1" }}
    </button></view
  ><!-- IKI3ZP 服务号引导：解析后二维码为空不显示（IKP34J 组织级）；已绑定显示状态不引导 -->
  <view
    v-if="gzhQrcode && gzhBound === false"
    class="notify card gzh-guide"
    :class="{ 'notify--night': nightMode }"
    role="button"
    aria-label="关注服务号，新单通知不漏单"
    @tap="emit('show-gzh-qrcode')"
    ><view class="notify__icon"></view
    ><view class="gzh-guide__text"
      ><text class="gzh-guide__title">关注服务号 · 新单通知不漏单</text
      ><text class="gzh-guide__sub">点开二维码，长按识别关注，无需攒额度</text></view
    ><text class="gzh-guide__arrow">›</text></view
  >
  <view
    v-else-if="gzhQrcode && gzhBound"
    class="notify card gzh-guide gzh-guide--done"
    :class="{ 'notify--night': nightMode }"
    ><view class="notify__icon"></view
    ><text class="gzh-guide__title">服务号通知已开启</text></view
  >
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";
@import "../../../styles/night.scss";

.notify {
  display: flex;
  align-items: center;
  gap: 18rpx;
  margin: 0 0 22rpx;
  padding: 24rpx;
}
.notify--night {
  @include nb-card;
}
.notify__quota {
  margin-left: auto;
  display: flex;
  align-items: baseline;
  gap: 4rpx;
}
.notify__unit {
  font-size: 20rpx;
  color: var(--pf-sub, #667069);
}
/* 铃铛图形（CSS 绘制）：与工作台低水位条同语义 */
.notify__icon {
  flex: 0 0 64rpx;
  width: 64rpx;
  height: 64rpx;
  border-radius: 19rpx;
  background: var(--pf-notify-icon-bg, #{$soft});
  position: relative;
}
.notify__icon:before {
  content: "";
  position: absolute;
  left: 15rpx;
  right: 15rpx;
  top: 13rpx;
  height: 24rpx;
  border: 5rpx solid var(--pf-notify-icon-fg, #{$primary-dark});
  border-bottom: none;
  border-radius: 14rpx 14rpx 4rpx 4rpx;
}
.notify__icon:after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: 11rpx;
  width: 12rpx;
  height: 12rpx;
  margin-left: -6rpx;
  border-radius: 50%;
  background: var(--pf-notify-icon-fg, #{$primary-dark});
}
.notify__title {
  font-size: 28rpx;
  font-weight: 800;
  color: var(--pf-ink, #{$ink});
}
.notify__num {
  font-size: 40rpx;
  font-weight: 900;
  color: var(--pf-accent, #{$primary-dark});
  line-height: 1;
}
.notify__num--zero {
  color: $danger;
}
.notify__add {
  position: relative;
  min-height: 60rpx;
  width: 88rpx;
  margin: 0;
  padding: 0;
  border-radius: 999rpx;
  background: var(--pf-add-bg, linear-gradient(150deg, #25b95a, #07883b));
  color: var(--pf-add-fg, #fff);
  font-size: 26rpx;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6rpx 16rpx rgba(7, 136, 59, 0.25);
  transition: transform 0.12s ease;
}
/* 触控外扩（counter 同款）：60rpx 视觉 + 88rpx 命中 */
.notify__add::after {
  content: "";
  position: absolute;
  inset: -14rpx;
}
.notify__add:active {
  transform: scale(0.9);
  opacity: 0.85;
}
.notify__add[disabled] {
  opacity: 0.6;
}
/* IKI3ZP 服务号引导：未绑定引导扫码（点击预览二维码长按识别），已绑定显示完成态 */
.gzh-guide {
  cursor: pointer;
}
.gzh-guide__text {
  flex: 1;
  min-width: 0;
}
.gzh-guide__title {
  display: block;
  font-size: 26rpx;
  font-weight: 800;
  color: var(--pf-ink, #{$ink});
}
.gzh-guide__sub {
  display: block;
  font-size: 21rpx;
  color: var(--pf-sub, #667069);
  margin-top: 6rpx;
}
.gzh-guide__arrow {
  font-size: 40rpx;
  color: var(--pf-dim, #9aa39d);
}
.gzh-guide--done .gzh-guide__title {
  color: var(--pf-accent, #{$primary-dark});
}
</style>
