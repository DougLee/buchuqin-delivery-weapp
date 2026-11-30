import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createPinia, defineStore } from "pinia";
import { shallowRef } from "vue";

function compile(path) {
  return ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
}
const compiled = compile("../src/utils/nightMode.ts");
const compiledStore = compile("../src/stores/businessContext.ts");
const context = (overrides = {}) => ({ staffId: "manager-a", staffRole: "building-manager", canSwitchWorkspace: true, hasNightStore: true, nightEnabled: true, mode: "night", campusName: "测试校区", nightStartAt: "20:00", nightEndAt: "03:00", reason: "", ...overrides });
function fixture() {
  const storage = new Map([["staffToken", "session-a"]]), navigation = [], toasts = [], events = [];
  let current = context(), route = "pages/night/home", failNavigation = false, response;
  const api = { businessContext: async () => response ? response() : current };
  const navigate = method => options => {
    navigation.push({ method, url: options.url });
    if (failNavigation) options.fail?.(new Error("导航失败"));
    else { route = options.url.slice(1); options.success?.(); }
  };
  const uni = {
    getStorageSync: key => storage.get(key) || "", setStorageSync: (key, value) => storage.set(key, value), removeStorageSync: key => storage.delete(key),
    reLaunch: navigate("reLaunch"), switchTab: navigate("switchTab"), hideTabBar() {}, showTabBar() {}, hideHomeButton() {},
    showToast: value => toasts.push(value), $emit: (...args) => events.push(args),
  };
  const pinia = createPinia(), store = {};
  vm.runInNewContext(compiledStore, { exports: store, require(name) {
    if (name === "pinia") return { defineStore: (...args) => { const use = defineStore(...args); return () => use(pinia); } };
    if (name === "vue") return { shallowRef };
    if (name === "../api") return { api };
    throw Error(name);
  }, uni, Date, Promise });
  const exports = {};
  vm.runInNewContext(compiled, { exports, require(name) { if (name === "../stores/businessContext") return store; if (name === "../stores/session") return { useSessionStore: () => ({ ensure: async () => {} }) }; throw new Error(name); }, uni, getCurrentPages: () => [{ route }], Date, Promise });
  return { module: exports, storage, navigation, toasts, events, setContext: value => current = value, setRoute: value => route = value, failNavigation: () => failNavigation = true, setResponse: value => response = value };
}

test("只有服务端核验的正式楼长且已绑定夜宵店时有切换入口", () => {
  const f = fixture(), can = f.module.canSwitchWorkspace;
  assert.equal(can(context()), true);
  for (const role of ["intern-building-manager", "fulltime-rider", "parttime-rider"]) assert.equal(can(context({ staffRole: role })), false);
  for (const patch of [{ hasNightStore: false }, { canSwitchWorkspace: false }, { staffId: undefined }, { staffRole: undefined }, { canSwitchWorkspace: undefined }]) assert.equal(can(context(patch)), false);
  f.storage.delete("staffToken"); assert.equal(can(context()), false);
});
test("夜间手动回白天，轮询、首页、订单和收入守卫保持白天", async () => {
  const f = fixture();
  assert.equal(await f.module.switchWorkspace("day"), true);
  assert.equal(f.navigation[0].method, "switchTab");
  for (const section of ["home", "orders", "income"]) assert.equal(await f.module.dayTabGuard(section), "day");
  f.module.syncWorkspaceMode(context());
  assert.equal(f.module.workspaceOf(context()), "day");
  assert.equal(f.navigation.length, 1);
  assert.equal(f.storage.get("staffWorkspace:manager-a"), "day");
});
test("白天手动进入夜宵准备页，在刷新、夜宵守卫和轮询后保留选择", async () => {
  const f = fixture(), c = context({ mode: "day" }); f.setContext(c);
  assert.equal(await f.module.switchWorkspace("night"), true);
  f.module.nightTabGuard(); await Promise.resolve(); await Promise.resolve();
  f.module.syncWorkspaceMode(c);
  assert.equal(f.module.workspaceOf(await f.module.fetchBizContext()), "night");
  assert.equal(f.navigation.length, 1);
  assert.equal(f.navigation[0].url, "/pages/night/home");
});
test("选择按服务端员工ID隔离，换登录会话不会复用其他账号的网络缓存", async () => {
  const f = fixture(); await f.module.switchWorkspace("day");
  f.storage.set("staffToken", "session-b"); const b = context({ staffId: "manager-b" }); f.setContext(b);
  assert.equal(f.module.workspaceOf(await f.module.fetchBizContext()), "night");
  f.setResponse(() => Promise.reject(new Error("离线")));
  f.storage.set("staffToken", "session-c");
  assert.equal((await f.module.fetchBizContext()).hasNightStore, false);
  assert.equal(f.storage.get("staffWorkspace:manager-a"), "day");
});
test("解绑或降为实习楼长后清理手动选择，不显示入口且不能手动切换", async () => {
  const f = fixture(); await f.module.switchWorkspace("day");
  const revoked = context({ staffRole: "intern-building-manager", canSwitchWorkspace: false }); f.setContext(revoked);
  await f.module.refreshBizContext();
  assert.equal(f.storage.has("staffWorkspace:manager-a"), false);
  assert.equal(await f.module.switchWorkspace("night"), false);
  assert.equal(f.navigation.length, 1);
  assert.match(f.toasts.at(-1).title, /正式楼长/);
});
test("跳转失败回滚选择；再次点击可重试", async () => {
  const f = fixture(); f.failNavigation();
  assert.equal(await f.module.switchWorkspace("day"), false);
  assert.equal(f.storage.has("staffWorkspace:manager-a"), false);
  assert.equal(f.module.workspaceOf(context()), "night");
  assert.equal(await f.module.switchWorkspace("day"), false);
  assert.equal(f.navigation.length, 2);
  f.storage.set("staffWorkspace:manager-a", "day");
  assert.equal(await f.module.switchWorkspace("night"), false);
  assert.equal(f.storage.get("staffWorkspace:manager-a"), "day");
});
test("重复点击只发起一次导航；等待核验期间换账号不会导航", async () => {
  const f = fixture(); let complete; f.setResponse(() => new Promise(resolve => complete = resolve));
  const first = f.module.switchWorkspace("day");
  assert.equal(await f.module.switchWorkspace("day"), false);
  f.storage.set("staffToken", "session-b"); complete(context());
  assert.equal(await first, false); assert.equal(f.navigation.length, 0);
});
test("同会话临时断网保留选择，退出时清理当前账号选择", async () => {
  const f = fixture(); await f.module.switchWorkspace("day");
  f.setResponse(() => Promise.reject(new Error("离线")));
  assert.equal(f.module.workspaceOf(await f.module.fetchBizContext()), "day");
  f.module.clearWorkspaceSelection(); assert.equal(f.storage.has("staffWorkspace:manager-a"), false);
});
test("有手动选择时不抢走二级操作页；无选择时保留原自动时段入口", () => {
  const f = fixture(); f.setRoute("pages/night/inventory"); f.module.syncWorkspaceMode(context({ mode: "day" }));
  assert.equal(f.navigation.length, 0);
  f.setRoute("pages/index/index"); f.module.syncWorkspaceMode(context());
  assert.equal(f.navigation[0].url, "/pages/night/home");
});


test("校区关闭隐藏入口、撤销旧选择，直达经营页也回白天；已开通白天可提前备货", async () => {
  const f = fixture();
  f.storage.set("staffWorkspace:manager-a", "night");
  const disabled = context({ nightEnabled: false, mode: "rest" });
  f.setContext(disabled);
  assert.equal(f.module.canSwitchWorkspace(disabled), false);
  await f.module.fetchBizContext();
  assert.equal(f.storage.has("staffWorkspace:manager-a"), false);
  assert.equal(f.module.workspaceOf(disabled), "day");
  assert.equal(await f.module.switchWorkspace("night"), false);
  assert.equal(await f.module.ensureNightCampus(), false);
  assert.equal(f.navigation.at(-1).url, "/pages/index/index");
  f.setContext(context({ mode: "day" }));
  assert.equal(await f.module.ensureNightCampus(), true);
});

test("经营页实时核验失败时不复用过期资格，换账号晚到响应不授权", async () => {
  const f = fixture();
  await f.module.fetchBizContext();
  f.setResponse(() => Promise.reject(new Error("offline")));
  assert.equal(await f.module.ensureNightCampus(), false);
  let complete;
  f.setResponse(() => new Promise(resolve => complete = resolve));
  const check = f.module.ensureNightCampus();
  f.storage.set("staffToken", "another-session");
  complete(context());
  assert.equal(await check, false);
});

test("实习楼长无资格时不被时段默认值反复导航到夜宵工作台", async () => {
  const f = fixture();
  const intern = context({ staffRole: "intern-building-manager", canSwitchWorkspace: false });
  f.setContext(intern);
  assert.equal(f.module.workspaceOf(intern), "day");
  assert.equal(await f.module.dayTabGuard("home"), "day");
  assert.equal(f.navigation.length, 0);
});

test('校区关闭仍可处理既有历史，不能重新进入经营或显示切换',async()=>{const f=fixture();const c=context({nightEnabled:false,canSwitchWorkspace:false,hasNightHistory:true});f.setContext(c);assert.equal(f.module.canSwitchWorkspace(c),false);assert.equal(f.module.canViewNightHistory(c),true);const access=await f.module.nightHistoryContext();assert.equal(access.nightEnabled,false);assert.equal(f.navigation.length,0);assert.equal(await f.module.ensureNightCampus(),false);assert.equal(f.navigation.at(-1).url,'/pages/index/index');});

test('轮询保留已授权的夜宵历史页，校区关闭仍将经营首页切回白天', () => {
  for (const state of [{ nightEnabled: false, canSwitchWorkspace: false, hasNightHistory: true, mode: 'rest' }, { mode: 'day' }]) {
    for (const route of ['pages/night/orders-tab', 'pages/night/income-tab']) {
      const f = fixture(); f.setRoute(route);
      f.module.syncWorkspaceMode(context(state));
      assert.equal(f.navigation.length, 0);
    }
  }
  const closed = fixture(); closed.setRoute('pages/night/home');
  closed.module.syncWorkspaceMode(context({ nightEnabled: false, canSwitchWorkspace: false }));
  assert.equal(closed.navigation[0].url, '/pages/index/index');
  const revoked = fixture(); revoked.setRoute('pages/night/orders-tab');
  revoked.module.syncWorkspaceMode(context({ staffRole: 'intern-building-manager', canSwitchWorkspace: false }));
  assert.equal(revoked.navigation[0].url, '/pages/index/index');
});

test('空店在未开通时不提供历史入口，不能使用旧本地选择进入夜宵', () => {
  const f=fixture(),c=context({nightEnabled:false,hasNightHistory:false,canSwitchWorkspace:false});
  assert.equal(f.module.canViewNightHistory(c),false);assert.equal(f.module.canSwitchWorkspace(c),false);
  assert.equal(f.module.workspaceOf(c),'day');
});

test('仅夜店楼长在打烊时仍可进货，不受旧白天选择影响，不能手工切到白天', async () => {
  const f = fixture();
  const ctx = context({ dayDuty: false, canManageNightStore: true, canSwitchWorkspace: false, mode: 'night' });
  f.setContext(ctx);
  f.storage.set('staffWorkspace:manager-a', 'day');
  assert.equal(await f.module.dayTabGuard('home'), 'night');
  assert.equal(f.navigation.at(-1).url, '/pages/night/home');
  assert.equal(await f.module.ensureNightCampus(), true);
  assert.equal(await f.module.switchWorkspace('day'), false);
  assert.equal(f.storage.has('staffWorkspace:manager-a'), false);
});

test('仅夜店楼长停办后从首页进入我的，仍能打开既有历史', async () => {
  const f = fixture();
  f.setContext(context({ dayDuty: false, canManageNightStore: false, canSwitchWorkspace: false, nightEnabled: false, hasNightHistory: true, mode: 'rest' }));
  assert.equal(await f.module.dayTabGuard('home'), 'profile');
  assert.equal(f.navigation.at(-1).url, '/pages/profile/index');
  assert.ok(await f.module.nightHistoryContext());
});

test('收回职责后退出正在操作的二级页，已授权的备货收尾页仍可访问', () => {
  const c = context({ dayDuty: true, canManageNightStore: false, canSwitchWorkspace: false, hasNightStore: false });
  const day = fixture(); day.setRoute('pages/night/stock'); day.module.syncWorkspaceMode(c);
  assert.equal(day.navigation.at(-1).url, '/pages/index/index');
  const night = fixture(); night.setRoute('pages/task/detail');
  night.module.syncWorkspaceMode(context({ dayDuty: false, canManageNightStore: true, canSwitchWorkspace: false }));
  assert.equal(night.navigation.at(-1).url, '/pages/night/home');
  const closed = fixture(); closed.setRoute('pages/night/stock-orders');
  closed.module.syncWorkspaceMode(context({ dayDuty: false, canManageNightStore: false, nightEnabled: false, hasNightHistory: true }));
  assert.equal(closed.navigation.length, 0);
});

test("已登录但首次核验断网时留在可重试的个人中心，不加载白天业务", async () => {
  const f = fixture();
  f.setResponse(() => Promise.reject(new Error("offline")));
  assert.equal(await f.module.dayTabGuard("home"), "profile");
  assert.equal(await f.module.ensureDayDuty(), false);
  assert.equal(f.navigation[0].url, "/pages/profile/index");
});

test("首页、底栏和首拍共用一次请求，再次切页可立即使用相同会话的权限", async () => {
  const f = fixture();
  let calls = 0, finish;
  f.setResponse(() => { calls++; return new Promise(resolve => { finish = resolve; }); });
  const reads = [f.module.fetchBizContext(), f.module.refreshBizContext(), f.module.nightHistoryContext("tab")];
  assert.equal(calls, 1);
  finish(context());
  assert.ok((await Promise.all(reads)).every(ctx => ctx.staffId === "manager-a"));
  const pending = f.module.refreshBizContext();
  assert.equal((await f.module.fetchBizContext()).staffId, "manager-a");
  assert.equal(await f.module.ensureNightCampus("tab"), true);
  assert.equal(calls, 2);
  finish(context({ canSwitchWorkspace: false, hasNightStore: false }));
  await pending;
  assert.equal(await f.module.ensureNightCampus("tab"), false);
  assert.equal(calls, 2);
});

test("换账号或清除会话后，不采纳更晚返回的旧权限", async () => {
  const f = fixture(), resolvers = [];
  f.setResponse(() => new Promise(resolve => resolvers.push(resolve)));
  const first = f.module.refreshBizContext();
  f.module.clearWorkspaceSelection();
  const replacement = f.module.refreshBizContext();
  f.storage.set("staffToken", "session-b");
  const second = f.module.refreshBizContext();
  resolvers[2](context({ staffId: "manager-b" })); await second;
  resolvers[0](context()); resolvers[1](context());
  assert.equal(await first, undefined); assert.equal(await replacement, undefined);
  assert.equal(f.module.currentBizContext().staffId, "manager-b");
  assert.equal(f.events.filter(([name]) => name === "business:context").length, 1);
});

test("权限接口明确拒绝后立即清空，首次离线不会获得旧夜店资料", async () => {
  const f = fixture();
  await f.module.fetchBizContext();
  f.setResponse(() => Promise.reject(Object.assign(Error("denied"), { status: 403 })));
  await assert.rejects(f.module.refreshBizContext());
  assert.equal(f.module.currentBizContext(), undefined);
  assert.equal(f.events.filter(([name]) => name === "business:context").at(-1)[1].dayDuty, false);
  assert.equal(await f.module.ensureNightCampus("tab"), false);
});

test("同角色调楼或换店时退出原详情，仅营业时段更新保留正在操作的详情", () => {
  const f = fixture(), previous = context({ campusId: "c", buildingId: "b1", nightStoreId: "s1" });
  f.setRoute("pages/night/stock");
  f.module.onBusinessContextChange({ ...previous, mode: "day" }, previous);
  assert.equal(f.navigation.length, 0);
  f.module.onBusinessContextChange({ ...previous, nightStoreId: "s2" }, previous);
  assert.equal(f.navigation.at(-1).url, "/pages/night/home");
  f.setRoute("pages/task/detail");
  f.module.onBusinessContextChange({ ...previous, mode: "day", buildingId: "b2" }, previous);
  assert.equal(f.navigation.at(-1).url, "/pages/index/index");
});

test("同一楼长调楼后重载当前白天工作台或收入，普通页面刷新不会重启", () => {
  for (const route of ["pages/index/index", "pages/income/index"]) {
    const f = fixture(), original = context({ mode: "day", buildingId: "a" });
    f.setRoute(route);
    f.module.onBusinessContextChange({ ...original }, original);
    assert.equal(f.navigation.length, 0);
    f.module.onBusinessContextChange({ ...original, buildingId: "b" }, original);
    assert.equal(f.navigation.at(-1).url, "/" + route);
  }
});
