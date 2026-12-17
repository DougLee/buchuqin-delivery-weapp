import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";
import { createPinia, defineStore } from "pinia";
import * as vue from "vue";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const tick = () => new Promise(resolve => setImmediate(resolve));
const context = { staffId: "a", staffRole: "building-manager", campusId: "c", buildingId: "b",
  nightStoreId: "s", dayDuty: true, mode: "day", nightEnabled: true, hasNightStore: true, canManageNightStore: true };
const compiled = new Map();
function compile(file) {
  if (!compiled.has(file)) {
    let source = fs.readFileSync(file, "utf8");
    if (file.endsWith(".vue")) source = source.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1];
    source = source.replaceAll("import.meta.env.VITE_API_BASE_URL", '""').replaceAll("import.meta.env.VITE_WECHAT_APP_ID", '"test"');
    compiled.set(file, ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText);
  }
  return compiled.get(file);
}
function fixture() {
  const storage = new Map([["staffToken", "old"]]), requests = [], events = new Map(), modules = new Map();
  const navigation = [], pinia = createPinia();
  const uni = {
    getStorageSync: key => storage.get(key) ?? "", setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key), showToast() {}, showTabBar() {},
    login: options => options.success({ code: "wechat" }), reLaunch: options => navigation.push(options.url),
    request: options => requests.push({ options, path: new URL(options.url).pathname.replace("/api/v1", "") }),
    $on: (key, cb) => events.set(key, [...events.get(key) ?? [], cb]),
    $emit: (key, value) => events.get(key)?.forEach(cb => cb(value)),
  };
  function load(file) {
    if (modules.has(file)) return modules.get(file);
    const exports = {};
    modules.set(file, exports);
    vm.runInNewContext(compile(file), {
      exports, uni, Date, Promise, Error, console, getCurrentPages: () => [{ route: "pages/tasks/index" }],
      require(name) {
        if (name === "vue") return vue;
        if (name === "pinia") return { defineStore: (...args) => { const use = defineStore(...args); return () => use(pinia); } };
        if (name === "@dcloudio/uni-app") return { onLaunch: fn => fn(), onShow() {}, onHide() {} };
        if (["./utils/newOrderPoller", "./utils/notifyQuota"].includes(name)) return {};
        const target = path.resolve(path.dirname(file), name);
        return load(fs.existsSync(target + ".ts") ? target + ".ts" : path.join(target, "index.ts"));
      }
    });
    return exports;
  }
  load(path.join(src, "App.vue"));
  const store = load(path.join(src, "stores/businessContext.ts")).useBusinessContextStore();
  const { request, setStaffToken } = load(path.join(src, "api/request.ts"));
  const businessPath = "/fulfillment/business-context";
  function respond(endpoint, status, data) {
    const req = requests.find(r => !r.replied && r.path === endpoint);
    assert.ok(req, "missing pending " + endpoint);
    req.replied = true;
    req.options.success({ statusCode: status, data: status === 200 ? { code: 0, data } : { message: "denied" } });
  }
  async function prime() {
    const cold = store.read(); respond(businessPath, 200, context); await cold;
  }
  return { request, setStaffToken, store, prime, storage, respond, requests, businessPath, navigation };
}

test("权限请求中途 401，续登后所有等待页面拿到新 token 的同一份核验结果", async () => {
  const f = fixture();
  await f.prime();
  const old = f.store.refresh();
  f.respond(f.businessPath, 401); await tick();
  f.respond("/auth/wechat-login", 200, { token: "new", user: { role: "building-manager", id: "a" } }); await tick();
  const another = f.store.read();
  f.respond(f.businessPath, 200, context);
  assert.equal((await old).staffId, "a"); assert.equal((await another).staffId, "a");
  assert.equal(f.store.current().staffId, "a");
  assert.equal(f.requests.filter(r => r.path === f.businessPath && r.options.header.Authorization === "Bearer new").length, 1);
});

test("写请求续登后只在同一员工、校区、楼栋、门店和职责下自动重试", async () => {
  for (const [staffId, buildingId, allowed] of [["a", "b", true], ["b", "b", false], ["a", "changed", false]]) {
    const f = fixture(); await f.prime();
    const write = f.request("/command", { method: "POST" });
    const completed = write.then(() => true, () => false);
    f.respond("/command", 401); await tick();
    f.respond("/auth/wechat-login", 200, { token: "new", user: { role: "building-manager", id: staffId } }); await tick();
    f.respond(f.businessPath, 200, { ...context, staffId, buildingId }); await tick();
    if (allowed) f.respond("/command", 200, true);
    assert.equal(await completed, allowed);
    assert.equal(f.requests.filter(r => r.path === "/command").length, allowed ? 2 : 1);
  }
});

test("续登未返回时切换账号，旧响应不能覆盖新 token 或再次提交原业务", async () => {
  const f = fixture(); await f.prime();
  const write = f.request("/command", { method: "POST" });
  const failed = assert.rejects(write, /会话已变更/);
  f.respond("/command", 401); await tick();
  f.setStaffToken("someone-else");
  f.respond("/auth/wechat-login", 200, { token: "old-renewed", user: { role: "building-manager", id: "a" } });
  await failed;
  assert.equal(f.storage.get("staffToken"), "someone-else");
  assert.equal(f.requests.filter(r => r.path === "/command").length, 1);
});

test("写请求发出后才调楼，即使续登时已经读到新楼栋，也不会把旧动作提交到新楼", async () => {
  const f = fixture(); await f.prime();
  const write = f.request("/command", { method: "POST" });
  const denied = assert.rejects(write, /业务范围已变更/);
  const newer = { ...context, buildingId: "new-building" };
  const update = f.store.refresh(); f.respond(f.businessPath, 200, newer); await update;
  f.respond("/command", 401); await tick();
  f.respond("/auth/wechat-login", 200, { token: "new", user: { role: "building-manager", id: "a" } }); await tick();
  f.respond(f.businessPath, 200, newer); await denied;
  assert.equal(f.requests.filter(r => r.path === "/command").length, 1);
});

test("在途权限已过时，角色拒绝后合并多次 403，重新读取并收回已撤销的权限", async () => {
  const f = fixture(); await f.prime();
  const early = f.store.refresh();
  const denied = Promise.all([1,2].map(n => assert.rejects(f.request("/access/" + n))));
  f.respond("/access/1", 403); f.respond("/access/2", 403); await denied;
  f.respond(f.businessPath, 200, context); await early; await tick();
  f.respond(f.businessPath, 200, { ...context, canManageNightStore: false }); await tick();
  assert.equal(f.store.current().canManageNightStore, false);
  assert.equal(f.requests.filter(r => r.path === f.businessPath).length, 3);
});
