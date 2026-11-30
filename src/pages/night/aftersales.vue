<script setup lang="ts">
import { ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import { nightHistoryContext } from "../../utils/nightMode";
import { api } from "../../api";
import { useSessionStore } from "../../stores/session";
import { fenToYuan } from "../../utils/money";
import { formatShort } from "../../utils/datetime";
import type { NightAfterSaleItem } from "../../types";

/**
 * 售后处理页（IKXW9K）：夜宵售后单下放正式楼长。
 * 待处理/已处理双 tab；正式楼长可同意（原路退回、不自动回库）/拒绝
 * （理由必填、用户可见），争议单亦可转交平台。申请超 24h 系统自动
 * 升级平台（后台置顶处理）。
 */
const session = useSessionStore();
const tab = ref<"pending" | "handled">("pending");
const items = ref<NightAfterSaleItem[]>([]);
const pendingCount = ref(0);
const loading = ref(false);
const acting = ref("");
let loadSeq = 0;

type ModalMode = "approve" | "reject" | "escalate";
const modal = ref<{
  mode: ModalMode;
  item: NightAfterSaleItem;
} | null>(null);
const rejectReason = ref("");
const REJECT_PRESETS = ["商品核对完好无损", "已与用户协商处理", "凭证不足无法核实", "超出售后受理范围"];

async function load() {
  if (!uni.getStorageSync("staffToken")) return;
  const seq = ++loadSeq;
  const targetTab = tab.value;
  loading.value = true;
  try {
    await session.ensure();
    if (!await nightHistoryContext()) return;
    if (seq !== loadSeq) return;
    if (targetTab === "pending") {
      const summary = await api
        .nightAfterSalesSummary()
        .catch(() => undefined);
      if (seq !== loadSeq) return;
      pendingCount.value = summary?.pending ?? 0;
    }
    const list = await api.nightAfterSales(targetTab);
    if (seq !== loadSeq) return;
    items.value = list;
  } catch {
    /* 静默：下拉重进可恢复 */
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}
onShow(() => {
  load();
});

function switchTab(t: "pending" | "handled") {
  if (tab.value === t) return;
  tab.value = t;
  items.value = [];
  void load();
}

function isOverdue(item: NightAfterSaleItem): boolean {
  return !!item.appliedAt && Date.now() - new Date(item.appliedAt).getTime() > 24 * 60 * 60 * 1000;
}

function statusChip(item: NightAfterSaleItem): string {
  if (item.refund) {
    const s = item.refund.status;
    if (s === "succeeded" || s === "success") return "已退款";
    if (s === "failed") return "退款失败";
    return "退款处理中";
  }
  if (item.afterSaleStatus === "requested") {
    if (isOverdue(item)) return "已超时·平台处理";
    if (item.escalated) return "已转交平台";
    return "待处理";
  }
  return {
    "refund-processing": "退款处理中",
    resolved: "已退款",
    rejected: "已拒绝",
    withdrawn: "用户已撤回",
  }[item.afterSaleStatus ?? ""] ?? "—";
}

function isHotChip(item: NightAfterSaleItem): boolean {
  const chip = statusChip(item);
  return chip === "已超时·平台处理" || chip === "已转交平台" || chip === "退款失败";
}

function preview(urls: string[], current: string) {
  uni.previewImage({ urls, current });
}

function showActionError(err: unknown, fallback: string) {
  const msg = err instanceof Error && err.message ? err.message : fallback;
  uni.showToast({ title: msg.slice(0, 30), icon: "none" });
}

function refundAmountText(item: NightAfterSaleItem): string {
  return fenToYuan(item.refund?.totalAmount ?? item.requestedAmount ?? item.payableAmount);
}

function openModal(mode: ModalMode, item: NightAfterSaleItem) {
  if (acting.value) return;
  rejectReason.value = "";
  modal.value = { mode, item };
}

function closeModal() {
  if (acting.value) return;
  modal.value = null;
  rejectReason.value = "";
}

function pickRejectPreset(text: string) {
  rejectReason.value = text;
}

async function submitModal() {
  if (!modal.value || acting.value) return;
  const { mode, item } = modal.value;
  if (mode === "reject") {
    const reason = rejectReason.value.trim();
    if (!reason) {
      uni.showToast({ title: "请填写拒绝理由", icon: "none" });
      return;
    }
    acting.value = item.id;
    try {
      await api.nightAfterSaleReject(item.id, reason);
      modal.value = null;
      rejectReason.value = "";
      uni.showToast({ title: "已拒绝售后", icon: "none" });
      void load();
    } catch (err) {
      showActionError(err, "拒绝失败，请稍后重试");
    } finally {
      acting.value = "";
    }
    return;
  }

  if (mode === "approve") {
    acting.value = item.id;
    try {
      const ret = await api.nightAfterSaleApprove(item.id);
      modal.value = null;
      uni.showToast({
        title: ret?.afterSaleStatus === "resolved" ? "已同意，退款成功" : "已同意，原路退回中",
        icon: "none",
      });
      void load();
    } catch (err) {
      showActionError(err, "同意退款失败，请稍后重试");
    } finally {
      acting.value = "";
    }
    return;
  }

  acting.value = item.id;
  try {
    await api.nightAfterSaleEscalate(item.id);
    modal.value = null;
    uni.showToast({ title: "已转交平台处理", icon: "none" });
    void load();
  } catch (err) {
    showActionError(err, "转交失败，请稍后重试");
  } finally {
    acting.value = "";
  }
}
</script>

<template>
  <view class="page">
    <view class="tabs">
      <view class="tab" :class="{ 'tab--on': tab === 'pending' }" role="button" @tap="switchTab('pending')">
        <text>待处理</text><text v-if="pendingCount" class="tab__bubble">{{ pendingCount > 99 ? "99+" : pendingCount }}</text>
      </view>
      <view class="tab" :class="{ 'tab--on': tab === 'handled' }" role="button" @tap="switchTab('handled')">
        <text>已处理</text>
      </view>
    </view>

    <view v-if="loading && !items.length" class="loading-tip">
      <text>加载中...</text>
    </view>

    <view v-else-if="!items.length && !loading" class="empty">
      <text class="empty__title">{{ tab === "pending" ? "没有待处理的售后" : "还没有处理记录" }}</text>
      <text class="empty__sub">用户申请售后会出现在这里，并推送提醒您</text>
    </view>

    <view v-for="item in items" :key="item.id" class="card as">
      <view class="as__top">
        <text class="as__no">{{ item.orderNo }}</text>
        <text class="as__chip" :class="{ 'as__chip--hot': isHotChip(item) }">{{ statusChip(item) }}</text>
      </view>
      <view class="as__user">{{ item.contactName }} · {{ item.buildingName }} {{ item.room }}</view>
      <view class="as__type">
        <text class="as__type-tag">{{ item.type }}</text>
        <text class="as__amount">申请退 ¥{{ fenToYuan(item.requestedAmount ?? item.payableAmount) }}</text>
      </view>
      <view v-if="item.requestedItems?.length" class="as__items">
        <text v-for="g in item.requestedItems" :key="g.productId" class="as__item-pill">{{ g.name }} ×{{ g.quantity }}</text>
      </view>
      <view class="as__desc">{{ item.description }}</view>
      <view v-if="item.images?.length" class="as__imgs">
        <image
          v-for="(img, i) in item.images"
          :key="img"
          :src="img"
          mode="aspectFill"
          class="as__img"
          @tap="preview(item.images, item.images[i])"
        />
      </view>
      <view class="as__meta">申请时间 {{ item.appliedAt ? formatShort(item.appliedAt) : "—" }} · 订单金额 ¥{{ fenToYuan(item.payableAmount) }}</view>
      <view v-if="item.refund" class="as__refund">
        退款 ¥{{ fenToYuan(item.refund.totalAmount) }} · {{ statusChip(item) }}
        <text v-if="item.refund.completedAt"> · {{ formatShort(item.refund.completedAt) }}</text>
      </view>
      <view v-if="tab === 'pending' && item.afterSaleStatus === 'requested'" class="as__actions">
        <button class="as__btn" :disabled="acting === item.id" @tap="openModal('reject', item)">拒绝</button>
        <button class="as__btn as__btn--primary" :disabled="acting === item.id" @tap="openModal('approve', item)">同意退款</button>
      </view>
      <view v-if="tab === 'pending' && item.afterSaleStatus === 'requested' && !item.escalated" class="as__sub-action">
        <text class="as__link" role="button" @tap="openModal('escalate', item)">争议单？转交平台处理 ›</text>
      </view>
    </view>

    <!-- 翡翠夜色统一风格审核弹窗（替代原生白底 uni.showModal） -->
    <view v-if="modal" class="sheet-mask" @tap="closeModal">
      <view class="sheet" @tap.stop>
        <view class="sheet__bar" />
        <view class="sheet__head">
          <view class="sheet__title-wrap">
            <text class="sheet__title">
              {{
                modal.mode === "approve"
                  ? "同意售后退款"
                  : modal.mode === "reject"
                    ? "拒绝售后申请"
                    : "转交平台处理"
              }}
            </text>
            <text class="sheet__sub">单号 {{ modal.item.orderNo }} · {{ modal.item.buildingName }} {{ modal.item.room }}</text>
          </view>
          <view class="sheet__close" role="button" @tap="closeModal">×</view>
        </view>

        <!-- 同意退款内容 -->
        <template v-if="modal.mode === 'approve'">
          <view class="sheet__amount-box">
            <text class="sheet__amount-label">将原路退回用户</text>
            <text class="sheet__amount-val">¥{{ refundAmountText(modal.item) }}</text>
          </view>
          <view class="sheet__tips">
            <text class="sheet__tip">• 款项将原路退回用户支付账户，对应商品佣金同步冲减</text>
            <text class="sheet__tip">• 本操作不会自动回库，如需补回商品请到「库存管理」手动调增</text>
          </view>
        </template>

        <!-- 拒绝售后内容 -->
        <template v-else-if="modal.mode === 'reject'">
          <text class="sheet__hint">拒绝理由将直接展示给用户，请如实填写（必填）</text>
          <view class="sheet__presets">
            <text
              v-for="preset in REJECT_PRESETS"
              :key="preset"
              class="sheet__preset"
              :class="{ 'sheet__preset--on': rejectReason === preset }"
              @tap="pickRejectPreset(preset)"
            >{{ preset }}</text>
          </view>
          <view class="sheet__input-wrap">
            <textarea
              v-model="rejectReason"
              class="sheet__textarea"
              :maxlength="120"
              :cursor-spacing="120"
              placeholder="请输入拒绝理由，例如：商品已核对完好、已线下协商补发…"
              placeholder-style="color: rgba(181, 201, 187, 0.55)"
            />
            <text class="sheet__count">{{ rejectReason.length }}/120</text>
          </view>
        </template>

        <!-- 转交平台内容 -->
        <template v-else>
          <view class="sheet__info-box">
            <view class="sheet__info-row">
              <text class="sheet__info-k">售后类型</text>
              <text class="sheet__info-v">{{ modal.item.type }}</text>
            </view>
            <view class="sheet__info-row">
              <text class="sheet__info-k">申请金额</text>
              <text class="sheet__info-v sheet__info-v--gold">¥{{ refundAmountText(modal.item) }}</text>
            </view>
          </view>
          <view class="sheet__tips">
            <text class="sheet__tip">• 转交后将标记为平台介入，由运营团队跟进处理本单售后</text>
            <text class="sheet__tip">• 转交后您无需再对本单执行同意或拒绝操作</text>
          </view>
        </template>

        <view class="sheet__foot">
          <button class="sheet__btn sheet__btn--cancel" :disabled="!!acting" @tap="closeModal">取消</button>
          <button
            class="sheet__btn"
            :class="modal.mode === 'reject' ? 'sheet__btn--danger' : 'sheet__btn--primary'"
            :disabled="!!acting || (modal.mode === 'reject' && !rejectReason.trim())"
            @tap="submitModal"
          >
            {{
              acting
                ? "处理中..."
                : modal.mode === "approve"
                  ? "确认同意退款"
                  : modal.mode === "reject"
                    ? "确认拒绝"
                    : "确认转交平台"
            }}
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import "../../styles/night.scss";

.page {
  @include nb-page;
  min-height: 100vh;
  padding: 20rpx 24rpx 60rpx;
  box-sizing: border-box;
}
.tabs {
  display: flex; gap: 16rpx; margin-bottom: 20rpx;
}
.tab {
  position: relative; flex: 1; min-height: 76rpx; display: flex; align-items: center; justify-content: center; gap: 8rpx;
  border: 1px solid $nb-border; border-radius: 22rpx; color: $nb-text-sub; font-size: 27rpx; background: rgba(255, 255, 255, 0.04);
}
.tab--on { color: $nb-gold; background: rgba(33, 76, 54, 0.92); border-color: rgba(255, 226, 160, 0.36); font-weight: 700; }
.tab__bubble {
  min-width: 34rpx; height: 34rpx; padding: 0 8rpx; border-radius: 34rpx;
  background: #e34d3f; color: #fff; font-size: 20rpx; line-height: 34rpx; text-align: center;
}
.loading-tip { padding: 100rpx 0; text-align: center; color: $nb-text-sub; font-size: 25rpx; }
.empty { display: flex; flex-direction: column; align-items: center; gap: 12rpx; padding: 120rpx 40rpx; text-align: center; color: $nb-text-sub; font-size: 25rpx; }
.empty__title { color: $nb-text; font-size: 31rpx; font-weight: 800; }
.card.as {
  @include nb-card;
  display: flex; flex-direction: column; gap: 10rpx; margin-bottom: 20rpx; padding: 26rpx 24rpx;
}
.as__top { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.as__no { color: $nb-text; font-size: 26rpx; font-weight: 700; }
.as__chip { flex: none; padding: 4rpx 16rpx; border-radius: 999rpx; background: $nb-gold-soft; color: $nb-gold; font-size: 21rpx; font-weight: 600; }
.as__chip--hot { background: rgba(248, 113, 113, 0.16); color: #fca5a5; }
.as__user { color: $nb-text-sub; font-size: 24rpx; }
.as__type { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.as__type-tag { padding: 4rpx 14rpx; border-radius: 10rpx; background: rgba(158, 223, 178, 0.1); color: $nb-text-soft; font-size: 23rpx; }
.as__amount { color: $nb-gold; font-size: 28rpx; font-weight: 800; font-variant-numeric: tabular-nums; }
.as__items { display: flex; flex-wrap: wrap; gap: 8rpx; }
.as__item-pill { padding: 4rpx 12rpx; border-radius: 8rpx; background: rgba(255, 255, 255, 0.06); color: $nb-text-sub; font-size: 22rpx; }
.as__desc { color: $nb-text; font-size: 25rpx; line-height: 1.5; word-break: break-all; }
.as__imgs { display: flex; gap: 12rpx; flex-wrap: wrap; }
.as__img { width: 140rpx; height: 140rpx; border-radius: 14rpx; background: rgba(255, 255, 255, 0.06); }
.as__meta { color: $nb-text-dim; font-size: 21rpx; }
.as__refund { color: $nb-gold; font-size: 22rpx; }
.as__actions { display: flex; gap: 16rpx; margin-top: 8rpx; }
.as__btn {
  flex: 1; min-height: 76rpx; margin: 0; display: flex; align-items: center; justify-content: center;
  border: 1px solid $nb-border; border-radius: 20rpx; background: rgba(255, 255, 255, 0.05);
  color: $nb-text; font-size: 26rpx; font-weight: 600;
}
.as__btn::after { border: 0; }
.as__btn--primary { background: $nb-cta-gradient; border-color: transparent; color: $nb-gold-ink; font-weight: 800; }
.as__btn[disabled] { opacity: 0.48; }
.as__sub-action { display: flex; justify-content: flex-end; margin-top: 2rpx; }
.as__link { color: $nb-text-sub; font-size: 22rpx; padding: 6rpx 4rpx; }

/* 翡翠夜色底部审核弹层 */
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 999;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  background: rgba(5, 14, 10, 0.72);
  backdrop-filter: blur(8px);
}
.sheet {
  background: $nb-hero-gradient;
  border-top: $nb-hero-border;
  border-radius: 40rpx 40rpx 0 0;
  padding: 18rpx 32rpx calc(32rpx + env(safe-area-inset-bottom));
  box-shadow: inset 0 1px 0 rgba(245, 248, 204, 0.18), 0 -16rpx 48rpx rgba(0, 12, 7, 0.45);
  display: flex;
  flex-direction: column;
  gap: 22rpx;
}
.sheet__bar {
  width: 72rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: rgba(255, 226, 160, 0.32);
  align-self: center;
  margin-bottom: 4rpx;
}
.sheet__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16rpx;
}
.sheet__title-wrap {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.sheet__title {
  color: $nb-text;
  font-size: 34rpx;
  font-weight: 800;
}
.sheet__sub {
  color: $nb-text-sub;
  font-size: 23rpx;
}
.sheet__close {
  width: 56rpx;
  height: 56rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid $nb-border;
  color: $nb-text-soft;
  font-size: 36rpx;
  line-height: 52rpx;
  text-align: center;
  flex: none;
}
.sheet__amount-box {
  padding: 28rpx 24rpx;
  border-radius: 26rpx;
  background: rgba(9, 25, 19, 0.52);
  border: 1px solid rgba(255, 226, 160, 0.24);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8rpx;
}
.sheet__amount-label {
  color: $nb-text-sub;
  font-size: 24rpx;
}
.sheet__amount-val {
  color: $nb-gold;
  font-size: 52rpx;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.sheet__info-box {
  padding: 22rpx 24rpx;
  border-radius: 24rpx;
  background: rgba(9, 25, 19, 0.52);
  border: 1px solid $nb-border;
  display: flex;
  flex-direction: column;
  gap: 14rpx;
}
.sheet__info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 26rpx;
}
.sheet__info-k { color: $nb-text-sub; }
.sheet__info-v { color: $nb-text; font-weight: 600; }
.sheet__info-v--gold { color: $nb-gold; font-weight: 800; font-variant-numeric: tabular-nums; }
.sheet__tips {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 18rpx 22rpx;
  border-radius: 20rpx;
  background: rgba(255, 226, 160, 0.06);
  border: 1px solid rgba(255, 226, 160, 0.14);
}
.sheet__tip {
  color: $nb-text-soft;
  font-size: 23rpx;
  line-height: 1.55;
}
.sheet__hint {
  color: $nb-text-sub;
  font-size: 24rpx;
}
.sheet__presets {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
}
.sheet__preset {
  padding: 10rpx 18rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid $nb-border;
  color: $nb-text-soft;
  font-size: 23rpx;
}
.sheet__preset--on {
  background: $nb-gold-soft;
  border-color: rgba(255, 226, 160, 0.45);
  color: $nb-gold;
  font-weight: 600;
}
.sheet__input-wrap {
  position: relative;
  border-radius: 22rpx;
  background: rgba(9, 25, 19, 0.68);
  border: 1px solid rgba(189, 225, 191, 0.24);
  padding: 20rpx 22rpx 44rpx;
}
.sheet__textarea {
  width: 100%;
  height: 156rpx;
  color: $nb-text;
  font-size: 26rpx;
  line-height: 1.5;
}
.sheet__count {
  position: absolute;
  right: 20rpx;
  bottom: 14rpx;
  color: $nb-text-dim;
  font-size: 21rpx;
}
.sheet__foot {
  display: flex;
  gap: 18rpx;
  margin-top: 6rpx;
}
.sheet__btn {
  flex: 1;
  min-height: 86rpx;
  margin: 0;
  border-radius: 24rpx;
  font-size: 28rpx;
  font-weight: 700;
  border: 1px solid transparent;
}
.sheet__btn::after { border: 0; }
.sheet__btn--cancel {
  background: rgba(255, 255, 255, 0.06);
  border-color: $nb-border;
  color: $nb-text-soft;
}
.sheet__btn--primary {
  background: $nb-cta-gradient;
  color: $nb-gold-ink;
  font-weight: 800;
}
.sheet__btn--danger {
  background: linear-gradient(135deg, #f87171, #dc2626);
  color: #fff;
  font-weight: 800;
}
.sheet__btn[disabled] {
  opacity: 0.45;
}
</style>
