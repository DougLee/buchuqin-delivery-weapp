import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { computed, ref, watch } from "vue";

const source = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
function compiled(code) {
  return ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}
const orderTab = compiled(source("pages/night/orders-tab.vue").split('<script setup lang="ts">')[1].split("</script>")[0]
  + "\nexports.page = { groups, active, loading, switchSection, accept, accessError };");
const bottomTab = compiled(source("components/NightTabBar.vue").split('<script setup lang="ts">')[1].split("</script>")[0]
  + "\nexports.onTap = onTap;");
const cacheCode = compiled(source("utils/nightOrderGroups.ts"));
const scopeCode = compiled(source("utils/workspaceScope.ts"));
const paginationCode = compiled(source("utils/pagination.ts"));
const countdownCode = compiled(source("composables/useCountdown.ts"));
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(patch = {}) {
  const calls = [], events = new Map();
  let ctx = { staffId: "manager", campusId: "campus", nightStoreId: "store", buildingId: "building",
    staffRole: "building-manager", dayDuty: true, nightEnabled: true, hasNightStore: true, ...patch };
  const uni = {
    getStorageSync: () => "token",
    $on(name, fn) { if (!events.has(name)) events.set(name, new Set()); events.get(name).add(fn); },
    $off(name, fn) { events.get(name)?.delete(fn); },
    showToast() {}, stopPullDownRefresh() {},
  };
  function request(kind, page, size) {
    return new Promise((resolve, reject) => calls.push({ kind, page, size, resolve, reject }));
  }
  function pending(kind, size = 20, page = 1) {
    const call = calls.find(c => !c.finished && c.kind === kind && c.page === page && c.size === size);
    assert.ok(call, 'Missing request ' + [kind, page, size]);
    call.finished = true;
    return call;
  }
  const api = { tasksPage: request, nightOrders: request, nightAccept() { return Promise.resolve(); } };
  const caches = {}, scope = {}, pagination = {};
  vm.runInNewContext(cacheCode, { exports: caches, Date });
  vm.runInNewContext(scopeCode, { exports: scope, uni });
  vm.runInNewContext(paginationCode, { exports: pagination });
  function mount() {
    const hooks = {};
    const on = name => fn => (hooks[name] ??= []).push(fn);
    const vueMod = { computed, ref, watch, onMounted: on("mount"), onUnmounted: on("unmount") };
    const countdown = {};
    vm.runInNewContext(countdownCode, { exports: countdown, require: mod => mod === "vue" ? vueMod : {}, Date, setInterval: () => 1, clearInterval() {} });
    const modules = {
      vue: vueMod,
      "@dcloudio/uni-app": { onShow: on("show"), onHide: on("hide"), onPullDownRefresh: on("pull"), onReachBottom: on("bottom") },
      "../../utils/nightMode": { nightTabGuard() {}, canViewNightHistory: c => !!c.staffId && c.hasNightStore, currentBizContext: () => ctx,
        nightHistoryContext: async tab => { assert.equal(tab, "tab"); return ctx.staffId ? ctx : undefined; } },
      "../../utils/workspaceScope": scope, "../../utils/nightOrderGroups": caches,
      "../../utils/pagination": pagination, "../../composables/useCountdown": countdown,
      "../../stores/session": { useSessionStore: () => ({ ensure: async () => {} }), isBindRequired: () => false },
      "../../api": { api }, "../../utils/money": {}, "../../components/NightTabBar.vue": {}, "../../components/DayTaskCard.vue": {},
    };
    const exports = {};
    vm.runInNewContext(orderTab, { exports, require: mod => modules[mod], uni, setInterval: () => 1, clearInterval() {} });
    const trigger = name => (hooks[name] ?? []).forEach(fn => fn());
    trigger("mount"); trigger("show");
    return Object.assign(exports.page, { trigger });
  }
  function context(change) {
    ctx = { ...ctx, ...change };
    for (const fn of events.get("business:context") ?? []) fn(ctx);
  }
  return { mount, pending, calls, context, emit(name) { for (const fn of events.get(name) ?? []) fn(); } };
}
const page = (id, total = 1) => ({ items: [{ id }], total });

test("默认优先显示白天未完单，当前分组不等待其他分组的角标", async () => {
  const f = fixture(), view = f.mount();
  await flush();
  assert.deepEqual(f.calls.map(r => [r.kind, r.size]), [["unfinished", 20], ["pending-accept", 20], ["delivering", 1], ["completed", 1], ["all", 1]]);
  f.pending("unfinished").resolve(page("day"));
  await flush();
  assert.equal(view.active.value, "day");
  assert.equal(view.loading.value, false);
  f.pending("completed", 1).reject(new Error("offline"));
  await flush();
  assert.equal(view.accessError.value, false);
  assert.equal(view.groups.value.day.items[0].id, "day");
});

test("切换分组可直接看当前页，迟到的白天单和角标查询不能覆盖选择与列表", async () => {
  const f = fixture(), view = f.mount();
  await flush();
  view.switchSection("history"); view.switchSection("history");
  assert.equal(f.calls.filter(r => r.kind === "all" && r.size === 20).length, 1);
  f.pending("all").resolve(page("history", 95));
  await flush();
  assert.equal(view.loading.value, false);
  f.pending("all", 1).resolve(page("obsolete", 100));
  f.pending("unfinished").resolve(page("day"));
  await flush();
  assert.equal(view.active.value, "history");
  assert.equal(view.groups.value.history.total, 95);
  view.trigger("bottom");
  f.pending("all", 20, 2).resolve({ items: [{ id: "history" }, { id: "second" }], total: 95 });
  await flush();
  assert.deepEqual(Array.from(view.groups.value.history.items, row => row.id), ["history", "second"]);
});

test("同一门店返回时可立即显示，门店变更或撤权清空内容并丢弃迟到的响应", async () => {
  const f = fixture({ dayDuty: false }), first = f.mount();
  await flush();
  f.pending("pending-accept").resolve(page("original"));
  await flush();
  first.trigger("hide"); first.trigger("unmount");
  const second = f.mount(); await flush();
  assert.equal(second.loading.value, false);
  assert.equal(second.groups.value.pending.items[0].id, "original");
  const fromOldStore = f.pending("pending-accept");
  f.context({ nightStoreId: "other" });
  await flush();
  assert.equal(second.groups.value.pending.items.length, 0);
  fromOldStore.resolve(page("old response"));
  f.pending("pending-accept").resolve(page("new store"));
  await flush();
  assert.equal(second.groups.value.pending.items[0].id, "new store");
  f.context({ staffId: undefined });
  assert.equal(second.groups.value.pending.items.length, 0);
  assert.equal(second.accessError.value, true);
});

test("旧版接口缺少门店标识时返回页面重新取数；隐藏时新单广播不请求", async () => {
  const f = fixture({ dayDuty: false, nightStoreId: undefined }), view = f.mount();
  await flush();
  assert.equal(f.calls.some(r => r.kind === "unfinished"), false);
  f.pending("pending-accept").resolve(page("order"));
  await flush();
  view.trigger("hide"); const before = f.calls.length;
  f.emit("night:new-orders"); await flush();
  assert.equal(f.calls.length, before);
  view.trigger("unmount");
  const next = f.mount(); await flush();
  assert.equal(next.loading.value, true);
  assert.equal(next.groups.value.pending.items.length, 0);
});

test("夜宵底栏只导航到其他页", () => {
  const exports = {}, tapped = [];
  vm.runInNewContext(bottomTab, { exports, require: () => ({ switchNightTab: key => tapped.push(key) }), defineProps: () => ({ active: "orders" }) });
  exports.onTap("orders"); exports.onTap("profile");
  assert.deepEqual(tapped, ["profile"]);
});

test("接单后刷新当前列表和待接数量，后台慢角标不会延迟下一次操作", async () => {
  const f = fixture({ dayDuty: false }), view = f.mount();
  await flush();
  f.pending("pending-accept").resolve(page("order"));
  await flush();
  const action = view.accept({ id: "order" });
  await flush();
  f.pending("pending-accept").resolve({ items: [], total: 0 });
  await action;
  assert.equal(view.groups.value.pending.total, 0);
  assert.equal(view.groups.value.pending.items.length, 0);
  f.emit("night:new-orders");
  await flush();
  f.pending("pending-accept").resolve(page("new"));
  await flush();
  assert.equal(view.groups.value.pending.items[0].id, "new");
});
