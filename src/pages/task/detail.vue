<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import { ensureDayDuty } from "../../utils/nightMode";
import { api } from "../../api";
import { ApiError, isRetryable } from "../../api/request";
import { uploadImage } from "../../api/upload";
import { useSessionStore } from "../../stores/session";
import { formatShort } from "../../utils/datetime";
import { fenToYuan } from "../../utils/money";
import type { Task } from "../../types";
const session = useSessionStore(),
  task = ref<Task>();
/** 【关键判据】待出发（已接单未到店）：task.status 是状态桶（在途单恒为
 *  "delivering"，2026-10-31 真凶——此前按 status 判断永远为 false），
 *  原始状态语义只能靠后端精确 statusText 区分：
 *  已接单待出发=「已接单，待出发」；已到店=「已到店，待出发」（排除） */
const isWaitDepart = computed(
  () =>
    !!task.value?.statusText?.includes("待出发") &&
    !task.value?.statusText?.includes("已到店"),
);
/** IK8W5V：加载失败标记，展示重试入口避免页面永久空白 */
const error = ref(false);
/** 首屏加载中（IK9VF8）：驱动骨架屏，对齐 tasks/income 标准 */
const loading = ref(false);
const taskId = ref("");
const customerPickup = computed(() => task.value?.lastMileMode === "customer-pickup");
const deliveredLabel = computed(() => (customerPickup.value ? "已送到楼下" : "已送到寝室"));
/** 动作进行中防重复提交 */
const acting = ref(false);
const labels: Record<string, string> = {
  accept: "接收任务",
  // IKA0UM：去扫码取货——按钮直接置「配送中」
  depart: "开始配送",
  arrive: "到达楼下",
  handover: "拍照交接楼长",
  receive: "确认楼下接货",
  // IKA580：去「开始送往寝室」，接货后直接送达（弹窗凭证+备注）
  delivered: "确认送达",
  absent: "用户不在",
  refused: "用户拒收",
  transfer: "申请转单",
};
/** #111（IKRSIY）arrive 双语义：待出发（waiting-first-mile）时=到店取货；
 *  配送中（first-mile）仍是「到达楼下」（后端 spec：老语义不受影响），
 *  按当前任务状态取文案，不能全局替换 */
function actionLabel(action: string): string {
  // 待取货态：arrive 手动兜底叫「手动到店」（与主按钮「扫码到店」区分开）
  if (action === "arrive" && isWaitDepart.value) return "手动到店";
  // 已到店态的 depart（道哥流程第 4 条）：按钮叫「到店取货」——确认货拿到
  // 手、进入配送；「开始配送」留给抢单池（点它=抢到单）
  if (action === "depart" && task.value?.statusText === "已到店，待出发")
    return "到店取货";
  return labels[action] || action;
}
/** 按钮层级：转单/异常=危险描边；待出发态的 depart=次级（兜底路径）；
 *  其余=主操作实底绿（每状态唯一主推路径，顺序由后端状态机门控） */
/** 按钮行动作：剔除 transfer（异常操作统一降为行下文字链）与待取货态的
 *  depart（道哥 2026-10-31 流程定稿：所有单必须到店取货，无跳过通道）——
 *  主行只留流程推进动作 */
const rowActions = computed(() =>
  (task.value?.availableActions ?? []).filter(
    (a) => a !== "transfer" && !(isWaitDepart.value && a === "depart"),
  ),
);
const hasTransfer = computed(
  () => task.value?.availableActions.includes("transfer") ?? false,
);
function actionClass(action: string): string {
  if (action === "transfer" || action === "absent" || action === "refused")
    return "danger";
  if (action === "depart" && isWaitDepart.value) return "secondary-btn";
  return "primary-btn";
}
/** timeline 节点 key → 展示标题（老数据 title 存的是原始 key，IK8W5V） */
const stepTitles: Record<string, string> = {
  paid: "支付成功",
  picking: "仓库出库",
  "first-mile": "送往楼下",
  "waiting-handover": "楼下待交接",
  "ready-to-deliver": "待送到寝室",
  "last-mile": "送到寝室",
};
function stepTitle(key: string, title: string): string {
  return stepTitles[key] ?? title ?? key;
}
async function load(id: string) {
  taskId.value = id;
  error.value = false;
  loading.value = true;
  try {
    await session.ensure();
    if (!await ensureDayDuty()) return;
    task.value = await api.task(session.role, id);
    // 排查标记：status+可用动作一目了然（2026-10-31 按钮样式修复验证）
    console.log(
      "[任务详情] status=",
      task.value.status,
      "actions=",
      JSON.stringify(task.value.availableActions),
    );
  } catch (e) {
    // ADR-0005(IKA00R)：仅网络/服务故障进整页错误态，业务拒绝由 request 层 toast
    if (isRetryable(e)) error.value = true;
  } finally {
    loading.value = false;
  }
}
// 构建版本标记（2026-10-31 按钮样式修复排查）：控制台打印此行=新包在跑
const BUILD_TAG = "detail-btn-fix-1031-v3";
console.log(`[任务详情] build=${BUILD_TAG}`);
onLoad((q) => load(String(q?.id ?? "")));
/**
 * 自绘输入弹层（IK9AX1 → IK9U4I 重构）：uni.showModal 的 editable 仅微信
 * 小程序支持。resolve 存模块级普通变量（响应式对象存函数在部分真机上
 * 会被代理干扰），输入值独立 ref，确定/取消走显式方法。
 */
const dialogVisible = ref(false),
  dialogTitle = ref(""),
  dialogPlaceholder = ref(""),
  dialogInput = ref("");
let dialogResolve: ((v: string | null) => void) | null = null;
function promptDialog(
  title: string,
  placeholder: string,
): Promise<string | null> {
  return new Promise((resolve) => {
    dialogResolve = resolve;
    dialogTitle.value = title;
    dialogPlaceholder.value = placeholder;
    dialogInput.value = "";
    dialogVisible.value = true;
  });
}
function settleDialog(result: string | null) {
  dialogVisible.value = false;
  dialogResolve?.(result);
  dialogResolve = null;
}
/** 弹层确定（IK9U4I）：trim 后提交，空串按取消语义交给调用方判断 */
function confirmDialog() {
  settleDialog(dialogInput.value.trim());
}
/** IKA0UM：扫码取货/交接扫码已随「去扫码」简化移除，包裹/寝室二维码不再使用。 */
/** 弹文本输入框（IK8W5U 异常上报/转单）：确认返回输入值（可为空串），取消返回 null */
function promptText(title: string, placeholder: string): Promise<string | null> {
  return promptDialog(title, placeholder);
}
/**
 * 安全收 loading（2026-09-08 道哥）：微信新版基础库在「无 loading 可收」时
 * hideLoading 直接 fail（toast can't be found）——复用上次照片路径不 showLoading，
 * 旧的裸 hideLoading 会把 fail 抛进 catch，动作还没发就被「操作失败」拦截。
 */
function safeHideLoading() {
  try {
    // uni 类型里 hideLoading 无参，但微信实现接受 {fail}——双保险吞新版基础库的 fail
    (uni.hideLoading as (o?: { fail?: () => void }) => void)({ fail: () => {} });
  } catch {
    /* 忽略：无 loading 属正常态 */
  }
}
/** 收件人联系（IK9AWW）：展示脱敏、拨号用真实号（真实号仅当班员工可见） */
function maskName(name: string): string {
  if (!name) return "—";
  return name.length <= 1
    ? name
    : name[0] + "*".repeat(Math.min(name.length - 1, 2));
}
function maskPhone(phone: string): string {
  return /^1\d{10}$/.test(phone)
    ? phone.slice(0, 3) + "****" + phone.slice(7)
    : "—";
}
const callRecipient = () => {
  if (task.value?.recipientPhone)
    uni.makePhoneCall({ phoneNumber: task.value.recipientPhone });
};
/** 骑手联系（IKP0AP）：楼长看交接单上家骑手/骑手看本单自己——展示同收件人
 *  先例（手机号脱敏，座机等格式原样），点击拨真实号 */
const riderPhoneText = computed(() => {
  const phone = task.value?.rider?.phone ?? "";
  return /^1\d{10}$/.test(phone)
    ? phone.slice(0, 3) + "****" + phone.slice(7)
    : phone;
});
const callRider = () => {
  const phone = task.value?.rider?.phone;
  if (phone) uni.makePhoneCall({ phoneNumber: phone });
};
/**
 * 选图统一入口（2026-09-08 道哥反馈：点拍照无框即报「操作失败」）：
 * chooseImage 是微信隐私 API——后台未配「用户隐私保护指引」时真机直接
 * fail 不弹框。真实 errMsg 抛出去让 toast 可诊断；用户取消转静默语义。
 */
async function pickImages(count: number): Promise<string[]> {
  try {
    const chosen = await uni.chooseImage({ count, sizeType: ["compressed"] });
    const paths = Array.isArray(chosen.tempFilePaths)
      ? chosen.tempFilePaths
      : [chosen.tempFilePaths];
    if (!paths.length) throw new Error("已取消");
    return paths;
  } catch (e) {
    const msg = (e as { errMsg?: string })?.errMsg ?? "";
    if (/cancel|已取消/i.test(msg)) throw new Error("已取消");
    throw new Error(
      msg
        ? `无法选择照片：${msg.replace(/^chooseImage:fail\s*/, "")}`
        : "无法选择照片，请检查相机/相册权限",
    );
  }
}
/** 选图并上传（可选凭证）：用户取消或上传失败时返回 []，不阻断动作 */
async function chooseUploadedImages(count: number): Promise<string[]> {
  try {
    const paths = await pickImages(count);
    if (!paths.length) return [];
    uni.showLoading({ title: "照片上传中", mask: true });
    return await Promise.all(paths.map((p) => uploadImage(p)));
  } catch {
    return [];
  } finally {
    safeHideLoading();
  }
}
/** 交接凭证（IKA0UP）：拍照上传取代扫寝室二维码；距上次成功上传
 *  不超过 1 分钟时先问一句，默认复用上次照片免重复拍（同楼长连续交接场景）。 */
const LAST_PROOF_KEY = "lastHandoverProof";
async function handoverProofPhoto(): Promise<string> {
  const last = uni.getStorageSync(LAST_PROOF_KEY) as
    | { url: string; ts: number }
    | "";
  if (last && last.url && Date.now() - last.ts < 60_000) {
    const reuse = await new Promise<boolean>((resolve) => {
      uni.showModal({
        title: "复用上次照片",
        content: "1 分钟内拍过交接照片，直接用上次那张？",
        confirmText: "用上次",
        cancelText: "重新拍",
        success: (r) => resolve(r.confirm),
        fail: () => resolve(false),
      });
    });
    if (reuse) return last.url;
  }
  const path = (await pickImages(1))[0];
  uni.showLoading({ title: "凭证上传中", mask: true });
  try {
    const url = await uploadImage(path);
    uni.setStorageSync(LAST_PROOF_KEY, { url, ts: Date.now() });
    return url;
  } finally {
    safeHideLoading(); // 自己的 loading 自己收（复用路径根本没 show，靠 act 代收曾是事故源）
  }
}
/** 取真实 gcj02 定位，尽力而为（IKA580：送达不再强制定位，室内 1.5s 超时即降级不阻断） */
function locateQuiet(): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: { latitude: number; longitude: number } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), 1500);
    uni.getLocation({
      type: "gcj02",
      success: (res) => finish({ latitude: res.latitude, longitude: res.longitude }),
      fail: () => finish(null),
    });
  });
}
/* ---------- 送达确认弹窗（IKA580）：凭证照片（选填）+ 备注（选填），二选一 ---------- */
const deliverDialogOpen = ref(false),
  deliverProofImages = ref<string[]>([]),
  deliverRemark = ref(""),
  deliverUploading = ref(false);
async function addDeliverProof() {
  if (deliverUploading.value) return;
  let paths: string[] = [];
  try {
    paths = await pickImages(3);
  } catch (e) {
    // 选图失败透出（2026-10-24 道哥复现「点凭证没框弹出来」排查）：
    // 此前整个 catch 静默吞错——chooseImage fail（权限/基础库）用户看不到
    // 任何反馈。取消仍静默，失败必须可见。
    const msg = e instanceof Error ? e.message : "";
    if (!/已取消/.test(msg))
      uni.showToast({ title: msg || "无法选择照片", icon: "none", duration: 3000 });
    return;
  }
  if (!paths.length) return;
  deliverUploading.value = true;
  uni.showLoading({ title: "照片上传中", mask: true });
  try {
    const urls = await Promise.all(paths.map((p) => uploadImage(p)));
    deliverProofImages.value = [...deliverProofImages.value, ...urls].slice(0, 3);
  } catch {
    /* uploadImage 已 toast 具体原因，这里仅复位状态 */
  } finally {
    deliverUploading.value = false;
    safeHideLoading();
  }
}
function removeDeliverProof(index: number) {
  deliverProofImages.value = deliverProofImages.value.filter((_, i) => i !== index);
}
async function act(action: string) {
  if (!task.value || acting.value) return;
  acting.value = true;
  let payload: Record<string, unknown> = {};
  try {
    // 送达确认（IKA580）：先弹窗收集凭证/备注，确认后由 confirmDeliver 提交
    if (action === "delivered") {
      deliverProofImages.value = [];
      deliverRemark.value = "";
      deliverDialogOpen.value = true;
      return;
    }
    // 交接凭证（IKA0UP）：拍照上传；取消拍照（已取消）走 catch 静默返回
    if (action === "handover")
      payload = { images: [await handoverProofPhoto()] };
    // 转单（IK8W5U）：原因必填
    if (action === "transfer") {
      const reason = await promptText("申请转单", "请填写转单原因（必填）");
      if (reason === null) return;
      if (!reason) {
        uni.showToast({ title: "请填写转单原因", icon: "none" });
        return;
      }
      payload = { reason };
    }
    // 异常上报-用户不在（IK8W5U）：备注 + 可选照片
    if (action === "absent") {
      const remark = await promptText("用户不在", "备注放置位置/联系结果（选填）");
      if (remark === null) return;
      payload = { reason: remark, images: await chooseUploadedImages(3) };
    }
    // 微信端 showLoading 与 showToast 共用单例：必须先收 loading 再弹结果，
    // 否则 toast 被 loading 遮罩吞掉——真机上表现为「点了没反应」（IK9U4I/J）
    safeHideLoading();
    task.value = await api.action(session.role, task.value.id, action, payload);
    uni.showToast({ title: "操作成功", icon: "success" });
  } catch (error) {
    // IKDQP9 后续（道哥 2026-09-07）：状态冲突（他人/后台已推进）时自动
    // 重拉详情纠偏视图，避免「刷新后重试」还要手动下拉
    if (/任务状态已变化/.test(error instanceof Error ? error.message : "")) {
      load(taskId.value).catch(() => {});
    }
    // IK9U4I/J：任何失败都必须可见。request 层的 toast 可能已被 loading
    // 吞掉，这里兜底再弹一次错误信息，宁可重复不可无反馈
    safeHideLoading();
    const msg =
      error instanceof Error && error.message ? error.message : "操作失败，请重试";
    // 用户主动取消（选图/扫码取消 reject「已取消」）不是错误，静默返回（IK9VF8）
    if (/cancel|已取消/i.test(msg)) return;
    console.error("[task action]", action, msg);
    // ADR-0005(IKA00R)：ApiError 调 request 层时已 toast（调 api 前 loading
    // 已收，不会被吞）；这里只兜本地失败（定位/选图等），不再重复弹
    if (!(error instanceof ApiError))
      setTimeout(() => uni.showToast({ title: msg, icon: "none" }), 60);
  } finally {
    acting.value = false;
  }
}
/**
 * #111 扫码到店：扫小票二维码（内容=orderNo）→ POST /fulfillment/scan-arrive。
 * 成功 toast「已确认到店」；409（重复扫码/别处已推进）也提示服务端文案；
 * 成功/失败都重拉详情纠偏视图。扫码取消静默，业务错误 request 层已 toast、
 * 这里按「宁可重复不可无反馈」（IK9U4I/J）再兜一层。
 */
const scanning = ref(false);
async function scanArrive() {
  if (!task.value || scanning.value) return;
  scanning.value = true;
  try {
    const scan = await uni.scanCode({ onlyFromCamera: false });
    // IKSN21：兼容 URL Link——扫到新票（wxaurl.cn/xxx?no=orderNo）提取 no
    // 参数；纯 orderNo（旧票）原样。容错：无参数链接原样传，后端「订单不
    // 存在」话术承接
    const raw = String(scan.result ?? "").trim();
    const urlMatch = raw.includes("/")
      ? raw.match(/[?&]no=([^&]+)/)
      : null;
    const orderNo = urlMatch
      ? decodeURIComponent(urlMatch[1])
      : raw;
    if (!orderNo) {
      uni.showToast({ title: "二维码无有效内容", icon: "none" });
      return;
    }
    try {
      await api.scanArrive(orderNo);
      uni.showToast({ title: "已确认到店", icon: "success" });
    } catch (e) {
      const msg =
        e instanceof Error && e.message ? e.message : "操作失败，请重试";
      if (/cancel|已取消/i.test(msg)) return;
      setTimeout(() => uni.showToast({ title: msg, icon: "none" }), 60);
    } finally {
      load(taskId.value).catch(() => {});
    }
  } catch (e) {
    const msg = (e as { errMsg?: string })?.errMsg ?? "";
    if (!/cancel/i.test(msg))
      uni.showToast({ title: "扫码失败，请重试", icon: "none" });
  } finally {
    scanning.value = false;
  }
}
/** 送达确认弹窗提交（IKA580）：凭证或备注二选一，定位尽力而为 */
async function confirmDeliver() {
  if (!task.value || acting.value) return;
  if (customerPickup.value && !deliverProofImages.value.length) {
    uni.showToast({ title: "请上传楼下送达凭证照片", icon: "none" });
    return;
  }
  if (!deliverProofImages.value.length && !deliverRemark.value.trim()) {
    uni.showToast({ title: "请上传凭证照片或填写备注", icon: "none" });
    return;
  }
  acting.value = true;
  try {
    const coords = await locateQuiet();
    task.value = await api.action(
      session.role,
      task.value.id,
      "delivered",
      {
        images: deliverProofImages.value,
        reason: deliverRemark.value.trim() || undefined,
        ...(coords ?? {}),
      },
    );
    deliverDialogOpen.value = false;
    uni.showToast({ title: deliveredLabel.value, icon: "success" });
  } catch (error) {
    const msg =
      error instanceof Error && error.message ? error.message : "操作失败，请重试";
    if (!/cancel|已取消/i.test(msg)) {
      console.error("[task delivered]", msg);
      if (!(error instanceof ApiError))
        setTimeout(() => uni.showToast({ title: msg, icon: "none" }), 60);
    }
  } finally {
    acting.value = false;
  }
}
</script>
<template>
  <view v-if="error" class="page"
    ><view class="retry card" role="button" @tap="load(taskId)"
      ><text class="retry__title">任务加载失败</text
      ><text class="retry__sub">网络异常或任务不存在，点击重试</text></view
    ></view
  >
  <!-- 首屏骨架（IK9VF8）：摘要 + 商品 + 进度占位 -->
  <view v-else-if="loading" class="page"
    ><view class="detail-skeleton__summary" /><view class="detail-skeleton__block" /><view
      class="detail-skeleton__timeline"
    /></view
  >
  <view v-else-if="task" class="page"
    ><view class="summary"
      ><text class="status-text">{{ task.statusText }}</text
      ><text class="destination"
        >{{ task.building }}<text
          class="gender-tag"
          :class="`gender-tag--${task.buildingGender || 'mixed'}`"
        >{{ { male: '男生', female: '女生' }[task.buildingGender || 'mixed'] || '混合' }}</text> · {{ task.floor }} 楼 · {{ task.room }}</text
      ><text class="muted-light"
        >{{ task.orderNo }}　{{ task.modeText }}</text
      ></view
    ><view class="section-title"
      ><text class="section-title__main">包裹商品</text
      ><text class="section-title__sub"
        >{{ task.itemCount }} 件 / {{ task.weight }}kg</text
      ></view
    ><view class="goods card"
      ><view v-for="item in task.items" :key="item.name" class="goods__line"
        ><image :src="item.image" mode="aspectFit" /><text>{{ item.name }}</text
        ><text>× {{ item.quantity }}</text></view
      ></view
    ><view class="info card"
      ><view
        ><text>取货仓库</text><text>{{ task.warehouse }}</text></view
      ><!-- IKI7LZ：预计时效（纯时段文案跨天歧义）退场，改下单时间+配送类型 -->
      <view
        ><text>下单时间</text><text>{{ task.orderedAt }}</text></view
      ><view
        ><text>配送类型</text><text>{{ task.modeText }}</text></view
      ><view
        ><text>预计收入</text
        ><text class="income">¥{{ fenToYuan(task.commission) }}</text></view
      ></view
    ><!-- 收件人联系（IK9AWW）：脱敏展示 + 一键拨真实号 -->
<view
      v-if="task.recipientName || task.recipientPhone"
      class="contact card"
      ><view
        ><text class="contact__label">收件人</text
        ><text class="contact__value"
        >{{ maskName(task.recipientName) }} · {{ maskPhone(task.recipientPhone) }}</text
      ></view
      ><button
        class="contact__call"
        aria-label="拨打收件人电话"
        @tap="callRecipient"
      >
        联系
      </button></view
    ><!-- IKP0AP 骑手联系：上家骑手（楼长视角交接单）/本单骑手，接单后才有值，null 不渲染 -->
<view v-if="task.rider" class="contact card"
      ><view
        ><text class="contact__label">骑手</text
        ><text class="contact__value"
        >{{ task.rider.name }} · {{ riderPhoneText }}</text
      ></view
      ><button
        class="contact__call"
        aria-label="拨打骑手电话"
        @tap="callRider"
      >
        联系
      </button></view
    ><!-- IK8W5V：渲染后端 Task.timeline（types.ts 已有定义） -->
    <view class="section-title"
      ><text class="section-title__main">履约进度</text
      ><text class="section-title__sub"
        >{{ task.timeline.filter((s) => s.done).length }}/{{
          task.timeline.length
        }}
        节点</text
      ></view
    ><view class="timeline card"
      ><view
        v-for="(step, i) in task.timeline"
        :key="step.key"
        class="step"
        :class="{ 'step--done': step.done }"
      >
        <view class="step__rail"
          ><view class="step__dot"></view
          ><view
            v-if="i < task.timeline.length - 1"
            class="step__line"
          ></view
        ></view>
        <view class="step__body"
          ><text class="step__title">{{ stepTitle(step.key, step.title) }}</text
          ><text v-if="step.description" class="step__desc">{{
            step.description
          }}</text
          ><text v-if="step.time" class="step__time">{{
            formatShort(step.time)
          }}</text
        ></view>
      </view></view
    ><view
      class="actions"
      :class="{
        'actions--dense': isWaitDepart && rowActions.length >= 2,
      }"
      ><!-- #111 扫码到店：待出发时主路径（扫小票码免手填防错单）；手动到店=
          arrive 兜底；跳过到店（depart）降级为行下文字链，不诱导跳过流程 -->
      <button
        v-if="isWaitDepart && task.availableActions.includes('arrive')"
        class="primary-btn"
        :disabled="scanning"
        @tap="scanArrive"
      >
        {{ scanning ? "扫码中…" : "扫码到店" }}</button
      ><button
        v-for="action in rowActions"
        :key="action"
        :class="actionClass(action)"
        @tap="act(action)"
      >
        {{ actionLabel(action) }}</button
      ></view
    ><!-- 异常操作小字链（道哥 2026-10-31）：申请转单——保留入口但不与
        流程主操作抢视觉；到店为必经环节，无跳过通道 -->
    <view v-if="hasTransfer" class="action-links"
      ><text
        class="action-links__item"
        @tap="act('transfer')"
        >申请转单</text
      ></view
    >
  </view>
  <!-- 自绘输入弹层（IK9AX1）：扫码兜底 / 转单原因 / 异常备注 -->
  <view v-if="dialogVisible" class="input-dialog"
    ><view class="input-dialog__mask" @tap="settleDialog(null)"></view
    ><view class="input-dialog__panel"
      ><text class="input-dialog__title">{{ dialogTitle }}</text
      ><input
        v-model="dialogInput"
        class="input-dialog__input"
        :placeholder="dialogPlaceholder"
        placeholder-class="input-dialog__placeholder"
        :focus="dialogVisible"
        confirm-type="done"
        @confirm="confirmDialog()"
      /><view class="input-dialog__actions"
      ><button class="input-dialog__btn" @tap="settleDialog(null)">
        取消
      </button
      ><button
        class="input-dialog__btn input-dialog__btn--primary"
        @tap="confirmDialog()"
      >
        确定
      </button></view
    ></view
  ></view
  >
  <!-- 送达确认弹窗（IKA580）：凭证照片 + 备注，二选一 -->
  <view v-if="deliverDialogOpen" class="input-dialog"
    ><view class="input-dialog__mask"></view
    ><view class="input-dialog__panel deliver-panel"
      ><text class="input-dialog__title">{{ deliveredLabel }}</text
      ><text class="deliver-hint"
        >{{
          customerPickup
            ? "请上传楼下送达凭证照片，提交后将通知用户确认取货"
            : "上传凭证照片或填写备注（用户不在、放某地等情况留证），至少完成一项"
        }}</text
      ><view class="deliver-photos"
        ><view
          v-for="(img, i) in deliverProofImages"
          :key="img"
          class="deliver-photo"
          ><image :src="img" mode="aspectFill" @tap="removeDeliverProof(i)"
        /></view
        ><view
          v-if="deliverProofImages.length < 3"
          class="deliver-photo deliver-photo--add"
          @tap="addDeliverProof"
          ><text>＋<text class="deliver-photo--sub">凭证</text></text></view
        ></view
      ><input
        v-model="deliverRemark"
        class="input-dialog__input"
        maxlength="100"
        placeholder="备注（选填）：如放门口 / 用户不在"
        placeholder-class="input-dialog__placeholder"
      /><view class="input-dialog__actions"
      ><button class="input-dialog__btn" @tap="deliverDialogOpen = false">
        取消
      </button
      ><button
        class="input-dialog__btn input-dialog__btn--primary"
        :disabled="acting"
        @tap="confirmDeliver"
      >
        确认送达
      </button></view
    ></view
  ></view
  >
</template>
<style scoped lang="scss">
@import "../../styles/theme.scss";
.summary {
  padding: 38rpx;
  border-radius: 32rpx;
  background: linear-gradient(135deg, $primary-dark, $primary);
  color: #fff;
}
.status-text,
.destination,
.muted-light {
  display: block;
}
.status-text {
  font-weight: 800;
}
.destination {
  font-size: 42rpx;
  font-weight: 900;
  margin: 18rpx 0;
}
/* IKRMQF：楼栋性别徽标——男寝蓝/女寝粉，mixed 不显示 */
.gender-tag {
  display: inline-block;
  margin-left: 10rpx;
  padding: 4rpx 16rpx;
  border-radius: 10rpx;
  font-size: 24rpx;
  font-weight: 700;
  vertical-align: middle;
}
.gender-tag--male {
  background: #e8f1fd;
  color: #2563eb;
}
.gender-tag--female {
  background: #fdeef3;
  color: #db2777;
}
.gender-tag--mixed {
  background: #eef1ef;
  color: #667069;
}
.muted-light {
  opacity: 0.82;
  font-size: 22rpx;
}
.goods {
  padding: 10rpx 26rpx;
}
.goods__line {
  display: grid;
  grid-template-columns: 90rpx 1fr auto;
  align-items: center;
  gap: 16rpx;
  padding: 16rpx 0;
  border-bottom: 2rpx solid $line;
}
.goods__line image {
  width: 90rpx;
  height: 90rpx;
  background: $soft;
  border-radius: 18rpx;
}
.info {
  margin-top: 22rpx;
  padding: 22rpx 28rpx;
}
.info > view {
  display: flex;
  justify-content: space-between;
  padding: 15rpx 0;
}
.info > view text:first-child {
  color: $muted;
}
.income {
  color: $primary-dark;
  font-weight: 900;
}
.retry {
  text-align: center;
  padding: 120rpx 30rpx;
}
.retry__title,
.retry__sub {
  display: block;
}
.retry__title {
  font-weight: 900;
  color: $primary-dark;
}
.retry__sub {
  font-size: 21rpx;
  color: $muted;
  margin-top: 8rpx;
}
.timeline {
  padding: 26rpx 28rpx;
}
.step {
  display: flex;
  gap: 18rpx;
}
.step__rail {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.step__dot {
  width: 20rpx;
  height: 20rpx;
  border-radius: 50%;
  border: 5rpx solid $line;
  background: #fff;
  margin-top: 6rpx;
}
.step--done .step__dot {
  border-color: $primary;
  background: $primary;
}
.step__line {
  width: 4rpx;
  flex: 1;
  min-height: 34rpx;
  background: $line;
}
.step--done .step__line {
  background: $primary;
}
.step__body {
  flex: 1;
  padding-bottom: 26rpx;
}
.step:last-child .step__body {
  padding-bottom: 0;
}
.step__title,
.step__desc,
.step__time {
  display: block;
}
.step__title {
  font-size: 26rpx;
  font-weight: 800;
  color: $muted;
}
.step--done .step__title {
  color: $primary-dark;
}
.step__desc {
  font-size: 21rpx;
  color: $muted;
  margin-top: 3rpx;
}
.step__time {
  font-size: 20rpx;
  color: $muted;
  margin-top: 3rpx;
}
.contact {
  margin-top: 22rpx;
  padding: 22rpx 28rpx;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 20rpx;
}
.contact__label {
  display: block;
  color: $muted;
  font-size: 20rpx;
  margin-bottom: 4rpx;
}
.contact__value {
  font-weight: 800;
  font-size: 28rpx;
}
.contact__call {
  min-height: 88rpx;
  margin: 0;
  padding: 0 48rpx;
  border-radius: 999rpx;
  background: $primary-dark;
  color: #fff;
  font-size: 26rpx;
  font-weight: 800;
  display: flex;
  align-items: center;
}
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
.actions {
  /* 2026-09-07 道哥二轮：主/次按钮等宽横排（原 1.4:1 视觉不等宽显凌乱）；
     单按钮时通栏，三个及以上自动换行等宽 */
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16rpx;
  margin-top: 26rpx;
}
.actions button:only-child {
  grid-column: 1 / -1;
}
/* 待出发四枚同行（道哥 2026-10-31）：扫码到店/到店取货/直接出发/申请转单，
   收紧字号与内边距保证一行放得下 */
.actions--dense {
  display: flex;
  gap: 16rpx;
}
/* 一行四枚（道哥 /ui-ux-pro-max 2026-10-31）：主操作实底深绿略宽、
   兜底浅绿底、转单浅红底——全部去描边，主从一眼可辨；触控高 88rpx=44px */
.actions--dense button {
  min-height: 88rpx;
  padding: 0 8rpx;
  font-size: 26rpx;
  font-weight: 800;
  border-radius: 28rpx;
  box-shadow: none;
}
.actions--dense .primary-btn {
  flex: 1.4;
  background: $primary-dark;
  box-shadow: 0 8rpx 16rpx rgba(7, 63, 45, 0.14);
}
/* 异常/逃生门小字链区：跳过到店、申请转单（保留但不诱导） */
.action-links {
  display: flex;
  justify-content: center;
  gap: 48rpx;
  margin-top: 18rpx;
}
.action-links__item {
  font-size: 22rpx;
  color: $muted;
  text-decoration: underline;
}
.action-links__item:active {
  opacity: 0.7;
}
.actions--dense .secondary-btn {
  flex: 1;
  background: $soft;
  color: $primary-dark;
}
.actions--dense .danger {
  flex: 1;
  background: #fbf0ed;
  color: #a74432;
}
.actions--dense button:active {
  opacity: 0.85;
  transform: translateY(2rpx);
}
/* 次级按钮（兜底路径）：浅绿底无边框，不与主操作抢视觉 */
.secondary-btn {
  min-height: 88rpx;
  border-radius: 28rpx;
  background: $soft;
  font-weight: 800;
  color: $primary-dark;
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
.deliver-photo--add {
  border: 2rpx dashed $line;
  background: $paper;
}
.deliver-photo--sub {
  font-size: 22rpx;
  margin-left: 6rpx;
}
.danger {
  min-height: 88rpx;
  border-radius: 28rpx;
  background: #fbf0ed;
  font-weight: 800;
  color: #a74432;
}
.danger:active {
  opacity: 0.85;
  transform: translateY(2rpx);
}
/* 首屏骨架（IK9VF8）：shimmer 与 tasks/income 同款 */
.detail-skeleton__summary,
.detail-skeleton__block,
.detail-skeleton__timeline {
  border-radius: 32rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: detail-pulse 1.2s infinite;
}
.detail-skeleton__summary {
  height: 240rpx;
}
.detail-skeleton__block {
  height: 160rpx;
  margin-top: 22rpx;
}
.detail-skeleton__timeline {
  height: 380rpx;
  margin-top: 22rpx;
}
@keyframes detail-pulse {
  50% {
    opacity: 0.55;
  }
}
</style>
