import { api } from "../api";
import { businessScopeKey } from "./workspaceScope";
import { useSessionStore } from "../stores/session";
import { isManagerRole } from "../types";
import { canViewNightHistory, currentBizContext, refreshBizContext, syncWorkspaceMode } from "./nightMode";

/**
 * 新单轮询（IKDNVW 方案A，2026-09-07 道哥）：前台期间每 30s 拉一次
 * 「待处理量」，数量增加时震动并广播任务页重拉（角标已移除，2026-09-08 道哥）。
 * - 骑手（rider）：抢单池条数（availableTasks，仅配送员角色可调）
 * - 楼长（building-manager / intern-building-manager）：有包裹到楼待接货（waiting-handover）
 * onHide 停表省流量；请求失败/未登录静默跳过（网络差不打扰）。
 * 与后续 E 离线推送（liveActivity 状态卡片，等类目审核）互补：
 * A 管前台即时感，E 管离线触达。
 */
const INTERVAL_MS = 30_000;
let timer: ReturnType<typeof setInterval> | undefined;
let lastCount = -1;
let lastNightCount = -1;
let generation = 0;
let lastToken = '';
let lastScope = '';
type PollRun = { generation: number; token: string; scope?: string };
let dayRun: PollRun | undefined;
let nightRun: PollRun | undefined;
let contextRun: PollRun | undefined;

function isCurrent(run: PollRun, active: PollRun | undefined) {
  return run === active && run.generation === generation && run.token === uni.getStorageSync('staffToken')
    && (run.scope === undefined || run.scope === businessScopeKey(currentBizContext()));
}

async function pollDay(run: PollRun, manager: boolean) {
  try {
    let count: number;
    if (manager) count = (await api.tasksPage("waiting-handover", 1, 1)).total ?? 0;
    else {
      const list = await api.availableTasks();
      count = Array.isArray(list) ? list.length : 0;
    }
    if (!isCurrent(run, dayRun)) return;
    if (lastCount >= 0 && count > lastCount) {
      uni.vibrateShort({ fail: () => {} });
      uni.$emit("ikdnvw:new-orders");
    }
    lastCount = count;
  } catch {
    /* 白天失败只等待白天下轮重试，不阻塞夜宵。 */
  } finally { if (dayRun === run) dayRun = undefined; }
}

async function pollNight(run: PollRun) {
  try {
    const night = await api.nightOrders('pending-accept', 1, 1);
    if (!isCurrent(run, nightRun)) return;
    if (lastNightCount >= 0 && night.total > lastNightCount) {
      uni.vibrateShort({ fail: () => {} });
      uni.showToast({ title: `夜宵店有 ${night.total} 单待接单`, icon: 'none' });
      uni.$emit('night:new-orders');
    }
    lastNightCount = night.total;
  } catch {
    /* 夜宵失败不改变工作台或白天提醒，下轮独立重试。 */
  } finally { if (nightRun === run) nightRun = undefined; }
}

function startDayPoll(run: PollRun, manager: boolean) {
  if (dayRun) return;
  dayRun = { ...run, scope: businessScopeKey(currentBizContext()) };
  void pollDay(dayRun, manager);
}

async function pollManagerContext(run: PollRun) {
  try {
    const context = await refreshBizContext();
    if (!context || !isCurrent(run, contextRun)) return;
    const scope = businessScopeKey(context);
    if (lastScope && lastScope !== scope) {
      lastCount = -1; lastNightCount = -1;
      dayRun = undefined; nightRun = undefined;
    }
    lastScope = scope;
    syncWorkspaceMode(context);
    if (context.dayDuty === false) {
      dayRun = undefined;
      lastCount = -1;
    } else {
      startDayPoll(run, true);
    }
    if (!canViewNightHistory(context)) {
      nightRun = undefined;
      lastNightCount = -1;
    } else if (!nightRun) {
      nightRun = { ...run, scope };
      void pollNight(nightRun);
    }
  } catch {
    if (isCurrent(run, contextRun)) pollVerifiedDay(run);
  } finally {
    if (contextRun === run) contextRun = undefined;
  }
}

/** 夜宵上下文暂时不可用时，仅延续同一会话已核实的白天职责。 */
function pollVerifiedDay(run: PollRun) {
  const last = currentBizContext();
  if (last?.staffId && last.dayDuty !== false) startDayPoll(run, true);
}

function poll(current: number) {
  if (current !== generation) return;
  const token = uni.getStorageSync("staffToken") as string;
  if (!token) return;
  if (token !== lastToken) {
    lastCount = -1; lastNightCount = -1; lastToken = token;
    dayRun = undefined; nightRun = undefined; contextRun = undefined;
  }
  const run = { generation: current, token };
  if (!isManagerRole(useSessionStore().role)) {
    startDayPoll(run, false);
    return;
  }
  if (contextRun) {
    pollVerifiedDay(run);
    return;
  }
  contextRun = run;
  void pollManagerContext(run);
}

/** 回前台/启动时开启（幂等）：立即首拍 + 周期轮询。 */
export function startPolling() {
  if (timer) return;
  const current = ++generation;
  dayRun = undefined; nightRun = undefined; contextRun = undefined;
  lastCount = -1;
  lastNightCount = -1;
  void poll(current);
  timer = setInterval(() => void poll(current), INTERVAL_MS);
}

/** 切后台/退出时停表。 */
export function stopPolling() {
  generation++;
  dayRun = undefined; nightRun = undefined; contextRun = undefined;
  lastToken = ''; lastScope = '';
  if (timer) clearInterval(timer);
  timer = undefined;
}
