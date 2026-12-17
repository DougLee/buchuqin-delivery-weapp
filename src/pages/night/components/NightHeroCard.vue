<script setup lang="ts">
withDefaults(
  defineProps<{
    greeting: string;
    statusText: string;
    isOpen: boolean;
    showStatusBadge: boolean;
    pendingOrders: number;
    paused?: boolean;
  }>(),
  {
    paused: false,
  },
);
</script>

<template>
  <!-- 紧凑主卡：问候与真实待接单数；月光轨道仅作低对比背景。 -->
  <view class="hero" :class="{ 'hero--paused': paused }">
    <view class="hero__glow"></view>
    <view class="hero__sky" aria-hidden="true">
      <view class="hero__orbit hero__orbit--outer"></view>
      <view class="hero__orbit hero__orbit--inner"></view>
      <view class="hero__moon"></view>
      <view class="hero__star hero__star--one"></view>
      <view class="hero__star hero__star--two"></view>
    </view>
    <view class="hero__top"
      ><view
        ><text class="eyebrow">TONIGHT · 夜宵经营</text
        ><text class="hello">{{ greeting }}</text></view
      ><!-- 营业状态徽章：营业中金黄实底（shift--on），其余灰 -->
      <text
        v-if="showStatusBadge"
        class="shift"
        :class="{ 'shift--on': isOpen }"
        >{{ statusText }}</text
      ></view
    >
    <view class="hero__metric"
      ><text class="metric__number">{{ pendingOrders }}</text
      ><view><text class="metric__unit">单待接单</text></view></view
    >
  </view>
</template>

<style scoped lang="scss">
@import "../../../styles/night.scss";

.hero__top,
.hero__metric {
  display: flex;
  align-items: center;
}
/* ---------- 月光主卡：轨道装饰与文案分层，月相只作装饰 ---------- */
.hero {
  position: relative;
  overflow: hidden;
  padding: 30rpx 32rpx;
  border-radius: 32rpx;
  background: $nb-home-hero;
  border: 1px solid rgba(210, 235, 171, 0.28);
  box-shadow:
    inset 0 1px 0 rgba(245, 248, 204, 0.16),
    0 20rpx 55rpx rgba(0, 16, 9, 0.23);
  color: $nb-home-text;
}
.hero__glow {
  position: absolute;
  width: 600rpx;
  height: 600rpx;
  border-radius: 50%;
  right: -240rpx;
  top: -200rpx;
  pointer-events: none;
  background: radial-gradient(
    circle,
    rgba(227, 218, 132, 0.24),
    rgba(102, 167, 98, 0.12) 42%,
    transparent 70%
  );
}
.hero__sky {
  position: absolute;
  right: 0;
  top: 42rpx;
  width: 210rpx;
  height: 160rpx;
  opacity: 0.78;
  pointer-events: none;
  animation: moon-float 12s ease-in-out infinite alternate;
}
.hero--paused .hero__sky {
  animation-play-state: paused;
}
.hero__moon {
  position: absolute;
  top: 22rpx;
  right: 60rpx;
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background: linear-gradient(130deg, #fff0bf, #dfcd8e 45%, #9d9c62);
  box-shadow:
    inset -20rpx -12rpx 0 rgba(46, 66, 39, 0.84),
    0 0 55rpx rgba(241, 217, 138, 0.15);
}
.hero__orbit {
  position: absolute;
  width: 200rpx;
  height: 90rpx;
  top: 26rpx;
  left: 0;
  border: 1px solid rgba(223, 228, 162, 0.26);
  border-radius: 50%;
  transform: rotate(-32deg);
}
.hero__orbit--outer {
  width: 218rpx;
  height: 126rpx;
  top: 8rpx;
  left: -4rpx;
  border-color: rgba(207, 229, 173, 0.1);
}
.hero__star {
  position: absolute;
  width: 7rpx;
  height: 7rpx;
  border-radius: 50%;
  background: $nb-home-gold;
  box-shadow: 0 0 12rpx rgba(255, 226, 160, 0.36);
}
.hero__star--one {
  top: 24rpx;
  left: 24rpx;
}
.hero__star--two {
  top: 110rpx;
  right: 24rpx;
  opacity: 0.6;
}
.hero__top {
  position: relative;
  z-index: 1;
  justify-content: space-between;
}
.eyebrow,
.hello {
  display: block;
}
.eyebrow {
  color: $nb-home-gold;
  font-size: 20rpx;
  font-weight: 800;
  letter-spacing: 2rpx;
}
.hello {
  font-size: 30rpx;
  font-weight: 800;
  margin-top: 4rpx;
}
/* 营业徽章：营业中金黄实底（shift--on），其余灰白弱化 */
.shift {
  flex: none;
  margin-left: 12rpx;
  background: rgba(255, 255, 255, 0.08);
  color: $nb-text-sub;
  border-radius: 999rpx;
  padding: 8rpx 18rpx;
  font-size: 20rpx;
  font-weight: 700;
}
.shift--on {
  background: rgba(158, 223, 178, 0.16);
  border: 1px solid rgba(177, 235, 185, 0.3);
  color: #dbf8d0;
  font-weight: 800;
}
.shift--on:before {
  content: "";
  display: inline-block;
  width: 9rpx;
  height: 9rpx;
  margin-right: 10rpx;
  vertical-align: 2rpx;
  background: #bcefa4;
  border-radius: 50%;
  box-shadow: 0 0 0 5rpx rgba(188, 239, 164, 0.08);
}
.hero__metric {
  position: relative;
  z-index: 1;
  gap: 18rpx;
  margin: 20rpx 0 0;
}
.metric__number {
  font-size: 88rpx;
  line-height: 1;
  font-weight: 600;
  letter-spacing: -3rpx;
  color: $nb-home-gold;
  font-variant-numeric: tabular-nums;
}
.metric__unit {
  display: block;
  font-size: 26rpx;
  font-weight: 600;
}
@keyframes moon-float {
  from {
    transform: translate3d(0, 0, 0) rotate(-3deg);
  }
  to {
    transform: translate3d(-6rpx, -12rpx, 0) rotate(3deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .hero__sky {
    animation: none;
  }
}
</style>
