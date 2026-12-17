import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { computed, ref, watch } from "vue";

const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
const compile = code => ts.transpileModule(code, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const flush = () => new Promise(resolve => setImmediate(resolve));

function deferred() {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
}
function fixture(name, legacy = false, saveThreshold) {
  const full = { staffId: "manager", staffRole: "building-manager", hasNightStore: true,
    nightEnabled: true, canManageNightStore: true, dayDuty: false, campusName: "校区" };
  if (!legacy) Object.assign(full, { campusId: "campus", buildingId: "A", nightStoreId: "store-A" });
  let ctx = full, token = "first";
  const hooks = {}, events = new Map(), requests = [];
  const products = deferred();
  let openCalls = 0;
  const uni = {
    getStorageSync: key => key === "staffToken" ? token : "",
    getSystemInfoSync: () => ({ statusBarHeight: 20 }),
    $on: (event, fn) => events.set(event, fn), $off: event => events.delete(event),
    stopPullDownRefresh() {}, showToast() {},
  };
  const request = () => {
    const next = deferred();
    requests.push(next);
    return next.promise;
  };
  const scope = {}, pagination = {}, confirmMod = {}, countdown = {};
  const vueMod = { computed, ref, watch, onUnmounted: fn => { hooks.unmount = fn; } };
  vm.runInNewContext(compile(read("utils/workspaceScope.ts")), { exports: scope, uni });
  vm.runInNewContext(compile(read("utils/pagination.ts")), { exports: pagination });
  vm.runInNewContext(compile(read("utils/confirm.ts")), { exports: confirmMod, uni });
  vm.runInNewContext(compile(read("composables/useCountdown.ts")), { exports: countdown, require: id => id === "vue" ? vueMod : {}, Date, setInterval: () => 1, clearInterval() {} });
  const deps = {
    vue: vueMod,
    "@dcloudio/uni-app": { onShow: fn => { hooks.show = fn; }, onHide: fn => { hooks.hide = fn; },
      onPullDownRefresh: fn => { hooks.pull = fn; } },
    "../../api": { api: { nightDashboard: request, nightIncome: request, nightProducts: () => products.promise,
      nightSetDeliveryThreshold: saveThreshold,
      profile: async () => ({}), nightOrders: async () => ({ items: [] }), nightOpen: async () => { openCalls++; } } },
    "../../stores/session": { useSessionStore: () => ({ ensure: async () => {} }), isBindRequired: () => false },
    "../../utils/workspaceScope": scope,
    "../../utils/pagination": pagination,
    "../../utils/confirm": confirmMod,
    "../../composables/useCountdown": countdown,
    "../../utils/nightMode": { currentBizContext: () => ctx, ensureNightCampus: async () => !!ctx?.hasNightStore,
      nightHistoryContext: async () => ctx, nightTabGuard() {}, canManageNightStore: c => !!c?.hasNightStore,
      canViewNightHistory: c => !!c?.hasNightStore },
  };
  const source = read("pages/night/" + name + ".vue").match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1];
  const fields = name === "home" ? "dash as data, loading, act, inventoryCounts, thresholdDraft, savingThreshold, saveThreshold" : "income as data, loading";
  const page = {};
  vm.runInNewContext(compile(source + "\nexport { " + fields + " };"), {
    exports: page, require: id => deps[id] || {}, uni, setInterval: () => 1, clearInterval() {},
  });
  const response = deposit => name === "home"
    ? { store: { id: "store-" + deposit, status: "closed" }, deposit }
    : { deposit, page: 1, items: [], month: "2026-11" };
  return { page, hooks, requests, products, response, openCalls: () => openCalls,
    expire() { ctx = undefined; events.get("business:context")?.({}); },
    renew() { token = "renewed"; ctx = full; events.get("business:context")?.(ctx); } };
}

for (const name of ["home", "income-tab"]) {
  test(name + " 续期时立即清屏，新权限返回后自动加载，旧请求迟到也不覆盖", async () => {
    const f = fixture(name);
    f.hooks.show();
    await flush();
    f.requests[0].resolve(f.response(10));
    await flush();
    assert.equal(f.page.data.value.deposit, 10);
    const oldRefresh = f.hooks.pull();
    await flush();
    f.expire();
    assert.equal(f.page.data.value, undefined);
    f.renew();
    await flush();
    assert.equal(f.requests.length, 3);
    f.requests[2].resolve(f.response(20));
    f.requests[1].resolve(f.response(11));
    await oldRefresh;
    await flush();
    assert.equal(f.page.data.value.deposit, 20);
    assert.equal(f.page.loading.value, false);
  });

  test(name + " 旧 API 不能识别门店时，回访清掉前店数据，最新响应后才可操作", async () => {
    const f = fixture(name, true);
    f.hooks.show();
    await flush();
    f.requests[0].resolve(f.response(10));
    await flush();
    f.hooks.hide();
    f.hooks.show();
    await flush();
    assert.equal(f.page.data.value, undefined);
    if (name === "home") {
      await f.page.act("open");
      assert.equal(f.openCalls(), 0);
    }
    f.requests[1].resolve(f.response(20));
    await flush();
    assert.equal(f.page.data.value.deposit, 20);
  });
}

test("夜宵首页概览不等商品明细，慢返回的库存统计可独立显示", async () => {
  const f = fixture("home");
  f.hooks.show();
  await flush();
  f.requests[0].resolve(f.response(10));
  await flush();
  assert.equal(f.page.loading.value, false);
  assert.equal(f.page.data.value.deposit, 10);
  assert.equal(f.page.inventoryCounts.value, undefined);
  f.products.resolve([{ stock: 1 }, { stock: 0 }]);
  await flush();
  assert.equal(f.page.inventoryCounts.value.kinds, 2);
  assert.equal(f.page.inventoryCounts.value.soldOut, 1);
});

test("楼长可重试保存起送价，支持精确到分与零元，不提交非法金额", async () => {
  const writes = [];
  const f = fixture("home", false, async (storeId, nightDeliveryThreshold) => {
    writes.push([storeId, nightDeliveryThreshold]);
    if (writes.length === 1) throw new Error("连接失败");
    return { nightDeliveryThreshold };
  });
  f.hooks.show();
  await flush();
  f.requests[0].resolve({ store: { id: "store-A", nightDeliveryThreshold: 800 } });
  await flush();
  for (const input of ["", "-1", "1.001", "21474836.48"]) {
    f.page.thresholdDraft.value = input;
    await f.page.saveThreshold();
  }
  assert.equal(writes.length, 0);
  f.page.thresholdDraft.value = "10.01";
  await f.page.saveThreshold();
  assert.equal(f.page.data.value.store.nightDeliveryThreshold, 800);
  assert.equal(f.page.thresholdDraft.value, "10.01");
  assert.equal(f.page.savingThreshold.value, false);
  await f.page.saveThreshold();
  assert.equal(f.page.data.value.store.nightDeliveryThreshold, 1001);
  assert.equal(f.page.thresholdDraft.value, null);
  f.page.thresholdDraft.value = "0";
  await f.page.saveThreshold();
  assert.deepEqual(writes, [["store-A", 1001], ["store-A", 1001], ["store-A", 0]]);
  assert.equal(f.page.data.value.store.nightDeliveryThreshold, 0);
});
