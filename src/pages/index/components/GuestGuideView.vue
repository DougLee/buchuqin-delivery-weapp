<script lang="ts">
export default {
  options: {
    styleIsolation: "apply-shared",
  },
};
</script>

<script setup lang="ts">
defineProps<{
  appName: string;
}>();

const emit = defineEmits<{
  (e: "login"): void;
}>();
</script>

<template>
  <!-- 访客引导态（IKC4IN 审核整改）：先浏览平台介绍，登录由用户自主点击 -->
  <view class="card guest__hero">
    <text class="guest__brand">{{ appName }}</text>
    <text class="guest__title">校园寝售 · 配送工作台</text>
    <text class="guest__desc"
      >零食饮料寝室直达的校园电商平台。本端为履约工作人员（配送员/楼长）专用工作台，员工工号绑定后即可上岗接单。</text
    >
  </view>
  <view class="card guest__feats"
    ><text class="guest__head">平台功能一览</text>
    <view class="guest__feat"
      ><text class="guest__no">01</text
      ><view
        ><text class="guest__ft">工作台 · 任务看板</text
        ><text class="guest__fd"
          >待处理任务按时效排序，行内一键接单、开始配送、确认送达</text
        ></view
      ></view
    >
    <view class="guest__feat"
      ><text class="guest__no">02</text
      ><view
        ><text class="guest__ft">两段接力配送</text
        ><text class="guest__fd"
          >配送员仓到楼、楼长楼到寝，拍照交接全程留痕</text
        ></view
      ></view
    >
    <view class="guest__feat"
      ><text class="guest__no">03</text
      ><view
        ><text class="guest__ft">收入与绩效</text
        ><text class="guest__fd"
          >每单佣金、准时率与月度结算，清晰可查</text
        ></view
      ></view
    ></view
  >
  <button class="guest__login" @tap="emit('login')">员工登录</button>
  <text class="guest__tip"
    >仅限合作品牌在职员工使用 ·
    登录为微信静默授权，首次使用填写工号与姓名绑定</text
  >
</template>

<style scoped lang="scss">
@import "../../../styles/theme.scss";

/* 访客引导态（IKC4IN）：品牌介绍 + 功能一览 + 自主登录入口 */
.guest__hero,
.guest__feats {
  padding: 34rpx;
  margin-bottom: 20rpx;
}
.guest__brand {
  display: block;
  font-size: 20rpx;
  font-weight: 800;
  letter-spacing: 2rpx;
  color: $primary;
}
.guest__title {
  display: block;
  font-size: 40rpx;
  font-weight: 900;
  color: $ink;
  margin-top: 10rpx;
}
.guest__desc,
.guest__fd {
  display: block;
  font-size: 22rpx;
  line-height: 1.7;
  color: $muted;
}
.guest__desc {
  margin-top: 12rpx;
}
.guest__head {
  display: block;
  font-size: 26rpx;
  font-weight: 900;
  color: $ink;
  margin-bottom: 18rpx;
}
.guest__feat {
  display: flex;
  gap: 18rpx;
  align-items: flex-start;
  padding: 14rpx 0;
}
.guest__no {
  font-size: 26rpx;
  font-weight: 900;
  color: $primary;
  opacity: 0.55;
}
.guest__ft {
  display: block;
  font-size: 25rpx;
  font-weight: 800;
  color: $ink;
}
.guest__fd {
  margin-top: 4rpx;
}
.guest__login {
  min-height: 88rpx;
  margin: 6rpx 0 16rpx;
  border-radius: 999rpx;
  background: $primary-dark;
  color: $lime;
  font-size: 28rpx;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
}
.guest__tip {
  display: block;
  text-align: center;
  font-size: 19rpx;
  color: $muted;
  padding-bottom: 30rpx;
}
</style>
