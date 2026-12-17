import { computed, onUnmounted, ref, watch, type Ref } from "vue";
import type { NightOrder } from "../types";

/** 格式化剩余倒计时（MM:SS；已超时返回 timeoutText；无效时间返回空串） */
export function formatCountdown(
  timeoutAt: string | null | undefined,
  now: number,
  options?: { prefix?: string; timeoutText?: string },
): string {
  if (!timeoutAt) return "";
  const rest = new Date(timeoutAt).getTime() - now;
  if (Number.isNaN(rest)) return "";
  if (rest <= 0) return options?.timeoutText ?? "已超时";
  const m = Math.floor(rest / 60000);
  const s = Math.floor((rest % 60000) / 1000);
  const mmss = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return options?.prefix ? `${options.prefix}${mmss}` : mmss;
}

/**
 * 可见性门控的 1s 倒计时时钟：仅在页面可见且 active=true 时运行 setInterval，
 * 隐藏/卸载/无倒计时项时立即停表，避免后台空转与定时器泄漏。
 */
export function useCountdownClock(active: Ref<boolean>, visible: Ref<boolean>) {
  const now = ref(Date.now());
  let timer: ReturnType<typeof setInterval> | undefined;

  function start() {
    now.value = Date.now();
    if (!timer) {
      timer = setInterval(() => {
        now.value = Date.now();
      }, 1000);
    }
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
  }

  function sync() {
    if (visible.value && active.value) start();
    else stop();
  }

  watch([visible, active], sync);
  onUnmounted(stop);

  return { now, sync, stop };
}

/** 单订单接单倒计时（night/home 预览卡、night/order-detail 状态头复用） */
export function useOrderCountdown(
  order: Ref<NightOrder | undefined>,
  visible: Ref<boolean>,
  options?: { prefix?: string; timeoutText?: string },
) {
  const active = computed(
    () => order.value?.status === "pending-accept" && Boolean(order.value.timeoutAt),
  );
  const { now, sync, stop } = useCountdownClock(active, visible);
  const countdown = computed(() => {
    const o = order.value;
    if (!o || o.status !== "pending-accept" || !o.timeoutAt) return "";
    return formatCountdown(o.timeoutAt, now.value, options);
  });
  return { countdown, sync, stop };
}

/** 列表订单单遍倒计时映射（night/orders-tab 复用：每 tick 只遍历一次列表） */
export function useOrderCountdowns(
  orders: Ref<NightOrder[]>,
  visible: Ref<boolean>,
) {
  const active = computed(() =>
    orders.value.some((o) => o.status === "pending-accept" && Boolean(o.timeoutAt)),
  );
  const { now, sync, stop } = useCountdownClock(active, visible);
  const countdownById = computed<Record<string, string>>(() => {
    if (!active.value) return {};
    const currentNow = now.value;
    const map: Record<string, string> = {};
    for (const o of orders.value) {
      if (o.status !== "pending-accept" || !o.timeoutAt) continue;
      const text = formatCountdown(o.timeoutAt, currentNow);
      if (text) map[o.id] = text;
    }
    return map;
  });
  return { countdownById, sync, stop };
}
