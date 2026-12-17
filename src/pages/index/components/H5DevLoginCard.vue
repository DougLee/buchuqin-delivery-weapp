<script lang="ts">
export default {
  options: {
    styleIsolation: "apply-shared",
  },
};
</script>

<script setup lang="ts">
import { setStaffToken } from "../../../api/request";
import type { StaffRole } from "../../../types";

/** H5 联调入口（小程序不包含此代码）；夜宵使用本机独立预览的动态会话。 */
const H5_TEST_ACCOUNTS = {
  rider: {
    token: import.meta.env.DEV ? import.meta.env.VITE_H5_RIDER_TOKEN || "" : "",
    label: "骑手·王99（湖工大）",
  },
  manager: {
    token: import.meta.env.DEV
      ? import.meta.env.VITE_H5_MANAGER_TOKEN || ""
      : "",
    label: "楼长·TS001（北区18栋）",
  },
};

function h5TestLogin(key: keyof typeof H5_TEST_ACCOUNTS | "night") {
  if (!import.meta.env.DEV) return;
  if (key === "night") {
    // 5188 仍连共享测试 API；夜宵新功能使用5192的独立 schema，不能混用令牌。
    const preview = new URL("/__night-preview/start", window.location.href);
    preview.port = "5192";
    window.location.assign(preview.href);
    return;
  }
  const acc = H5_TEST_ACCOUNTS[key];
  if (!acc.token) {
    uni.showToast({ title: "请先配置本机 H5 测试账号", icon: "none" });
    return;
  }
  const role: StaffRole =
    key === "rider" ? "fulltime-rider" : "intern-building-manager";
  setStaffToken(acc.token);
  uni.setStorageSync("staffTokenRole", role);
  uni.setStorageSync("staffRole", role);
  uni.reLaunch({ url: "/pages/index/index" });
}
</script>

<template>
  <view class="card h5-login">
    <text class="h5-login__title">H5 联调登录</text>
    <text class="h5-login__desc">选择测试账号（仅测试环境）</text>
    <button class="h5-login__btn" @tap="h5TestLogin('rider')">
      骑手 · 王99（湖工大）
    </button>
    <button
      class="h5-login__btn h5-login__btn--mgr"
      @tap="h5TestLogin('manager')"
    >
      楼长 · TS001（北区18栋）
    </button>
    <button
      class="h5-login__btn h5-login__btn--night"
      @tap="h5TestLogin('night')"
    >
      夜宵楼长 · 方福宁（西区9栋）
    </button>
  </view>
</template>

<style scoped lang="scss">
/* H5 联调登录卡（仅 H5 产物） */
.h5-login {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  padding: 40rpx;
  margin-top: 30vh;
}
.h5-login__title {
  font-size: 34rpx;
  font-weight: 900;
  color: #10251c;
}
.h5-login__desc {
  font-size: 22rpx;
  color: #617168;
}
.h5-login__btn {
  margin: 0;
  min-height: 84rpx;
  border-radius: 28rpx;
  background: #073f2d;
  color: #fff;
  font-size: 28rpx;
  font-weight: 800;
  line-height: 84rpx;
}
.h5-login__btn--mgr {
  background: #e5f8eb;
  color: #073f2d;
}
.h5-login__btn--night {
  background: #ffd75e;
  color: #302400;
}
</style>
