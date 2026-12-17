import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
}
function compile(source) {
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}
function fixture(kind) {
  const state = {
    ctx: { staffId: "lee", staffRole: "building-manager", campusId: "campus",
      buildingId: "A", nightStoreId: null, dayDuty: true, hasNightStore: false },
    token: "first", guest: false,
  };
  const callbacks = {}, handlers = new Map(), requests = [];
  const api = {
    profile: async () => ({ id: "lee", name: "李", building: state.ctx.buildingId }),
    performance: async () => ({ completed: 3 }),
    tasksPage: async (status, page) => {
      requests.push([status, page]);
      return { items: [{ id: state.ctx.buildingId }], total: 2 };
    },
    availableTasks: async () => [{ id: "pool" }],
    taskBuildings: async () => [{ id: "building", name: "测试楼栋" }],
  };
  const uni = {
    getStorageSync: () => state.token,
    $on: (name, fn) => handlers.set(name, fn),
    $off: name => handlers.delete(name),
    hideTabBar() {}, showTabBar() {}, setNavigationBarColor() {}, stopPullDownRefresh() {},
  };
  const scope = {}, pagination = {}, confirmMod = {};
  vm.runInNewContext(compile(readFileSync(new URL("../src/utils/workspaceScope.ts", import.meta.url), "utf8")), { exports: scope, uni });
  vm.runInNewContext(compile(readFileSync(new URL("../src/utils/pagination.ts", import.meta.url), "utf8")), { exports: pagination });
  vm.runInNewContext(compile(readFileSync(new URL("../src/utils/confirm.ts", import.meta.url), "utf8")), { exports: confirmMod, uni });
  const life = {};
  for (const name of ["onShow", "onHide", "onUnload", "onReachBottom", "onPullDownRefresh"])
    life[name] = fn => { callbacks[name] = fn; };
  const session = { role: state.ctx.staffRole, ensure: async () => {
    if (state.guest) throw new Error("未绑定");
  } };
  const deps = {
    vue: { ref: value => ({ value }), computed: fn => ({ get value() { return fn(); } }),
      onMounted: fn => fn(), onUnmounted: fn => { callbacks.onUnmounted = fn; } },
    "@dcloudio/uni-app": life,
    "../../stores/session": { useSessionStore: () => session, isBindRequired: e => e.message === "未绑定" },
    "../../utils/nightMode": {
      currentBizContext: () => state.ctx, fetchBizContext: async () => state.ctx,
      canManageNightStore: ctx => !!ctx?.hasNightStore,
      canViewNightHistory: () => false, workspaceOf: () => "day",
      dayTabGuard: async () => state.ctx?.dayDuty ? "day" : "night",
    },
    "../../utils/workspaceScope": scope,
    "../../utils/pagination": pagination,
    "../../utils/confirm": confirmMod,
    "../../api": { api },
    "../../api/request": { isRetryable: e => e.message === "网络异常" },
    "../../types": { isManagerRole: role => role.includes("manager") },
    "../../utils/notifyQuota": { setNotifyTemplateId() {}, fetchQuota: async () => ({ quota: 4 }) },
  };
  const page = {};
  const names = kind === "tasks"
    ? "items, active, loading, load, guest, buildings, error"
    : "profile, performance, loading, dayDuty, guest, error, performanceError";
  const sfc = readFileSync(new URL("../src/pages/" + kind + "/index.vue", import.meta.url), "utf8");
  const source = sfc.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(compile(source + "\nexport { " + names + " };"), {
    require: name => deps[name] || {}, exports: page, uni,
  });
  return { state, page, api, callbacks, handlers, requests };
}

test("白天任务回访后台刷新，隐藏页面不因新单重拉", async () => {
  const f = fixture("tasks");
  await f.callbacks.onShow();
  f.callbacks.onHide();
  f.handlers.get("ikdnvw:new-orders")();
  assert.equal(f.requests.length, 1);
  const pending = deferred();
  f.api.tasksPage = () => pending.promise;
  const refresh = f.callbacks.onShow();
  await tick();
  assert.equal(f.page.loading.value, false);
  assert.equal(f.page.items.value[0].id, "A");
  pending.resolve({ items: [{ id: "new" }], total: 1 });
  await refresh;
  assert.equal(f.page.items.value[0].id, "new");
});

test("分页期间切筛选或调楼后，迟到的列表不能写回", async () => {
  const f = fixture("tasks");
  await f.callbacks.onShow();
  const old = deferred(), waiting = deferred();
  f.api.tasksPage = (status, page) => page === 2 ? old.promise :
    (status === "waiting" ? waiting.promise : Promise.resolve({ items: [{ id: f.state.ctx.buildingId }], total: 1 }));
  const pagination = f.callbacks.onReachBottom();
  const change = f.page.load("waiting");
  assert.equal(f.page.loading.value, true);
  old.resolve({ items: [{ id: "旧分页" }], total: 2 });
  await pagination;
  assert.equal(f.page.items.value.length, 0);
  f.state.ctx = { ...f.state.ctx, buildingId: "B" };
  f.handlers.get("business:context")(f.state.ctx);
  await tick();
  waiting.resolve({ items: [{ id: "旧楼栋" }], total: 1 });
  await change;
  assert.equal(f.page.items.value[0].id, "B");
});

test("骑手沿用抢单池与楼栋筛选；旧版服务端回访不复用归属不明的任务", async () => {
  const f = fixture("tasks");
  f.state.ctx = { ...f.state.ctx, staffRole: "fulltime-rider", buildingId: undefined };
  await f.callbacks.onShow();
  assert.equal(f.page.active.value, "pool");
  assert.equal(f.page.buildings.value.length, 1);
  f.callbacks.onHide();
  const pool = deferred();
  f.api.availableTasks = () => pool.promise;
  const visit = f.callbacks.onShow();
  await tick();
  assert.equal(f.page.loading.value, true);
  assert.equal(f.page.items.value.length, 0);
  pool.resolve([]);
  await visit;
});

test("个人资料先显示，绩效慢或失败只影响绩效；回访保留资料", async () => {
  const f = fixture("profile");
  const stats = deferred();
  f.api.performance = () => stats.promise;
  await f.callbacks.onShow();
  assert.equal(f.page.profile.value.name, "李");
  assert.equal(f.page.loading.value, false);
  assert.equal(f.page.performance.value, undefined);
  stats.resolve({ completed: 5 });
  await tick();
  assert.equal(f.page.performance.value.completed, 5);
  f.callbacks.onHide();
  const profile = deferred();
  f.api.profile = () => profile.promise;
  f.api.performance = async () => { throw new Error("网络异常"); };
  const visit = f.callbacks.onShow();
  await tick();
  assert.equal(f.page.loading.value, false);
  assert.equal(f.page.profile.value.name, "李");
  assert.equal(f.page.performanceError.value, true);
  profile.resolve({ id: "lee", name: "李二" });
  await visit;
  assert.equal(f.page.profile.value.name, "李二");
});

test("同一账号撤销白天职责，旧绩效回包不会写入新页面", async () => {
  const f = fixture("profile");
  const old = deferred();
  f.api.performance = () => old.promise;
  await f.callbacks.onShow();
  f.state.ctx = { ...f.state.ctx, dayDuty: false };
  f.handlers.get("business:context")(f.state.ctx);
  assert.equal(f.page.profile.value, undefined);
  await tick();
  old.resolve({ completed: 999 });
  await tick();
  assert.equal(f.page.profile.value.name, "李");
  assert.equal(f.page.dayDuty.value, false);
  assert.equal(f.page.performance.value, undefined);
});

test("退出后任务和我的切为游客引导", async () => {
  for (const kind of ["tasks", "profile"]) {
    const f = fixture(kind);
    await f.callbacks.onShow();
    f.state.token = "";
    f.state.ctx = undefined;
    f.state.guest = true;
    await f.callbacks.onShow();
    assert.equal(f.page.guest.value, true);
    if (kind === "tasks") assert.equal(f.page.items.value.length, 0);
    else assert.equal(f.page.profile.value, undefined);
  }
});
