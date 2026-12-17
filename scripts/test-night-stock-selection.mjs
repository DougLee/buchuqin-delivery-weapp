import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { computed, nextTick, ref, shallowRef, watch } from "vue";

const page = readFileSync(new URL("../src/pages/night/stock.vue", import.meta.url), "utf8");
const source = page.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1];
const code = ts.transpileModule(
  source + "\nexport { load, pool, category, keyword, filteredPool, visiblePool, pickedCount, orderValue, rowLimit, setQty, qtyOf, quantityInputs, onQtyInput, submit };",
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
).outputText;

class ApiError extends Error {
  constructor(message, kind, status) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

function fixture() {
  const stock = (id, warehouseAvailable, warehouseProductId) => ({
    catalogProductId: id, warehouseAvailable, warehouseProductId, price: 500, canStock: true,
  });
  const state = { pool: [stock("drink", 4), stock("snack", 8)], quota: 50000, failure: null };
  const submissions = [];
  const api = {
    nightStockPool: async () => state.loadPool ? state.loadPool() : state.pool,
    nightStockQuota: async () => ({ usableQuota: state.quota }),
    nightStockOrder: async (items, requestId) => {
      submissions.push({ items: JSON.parse(JSON.stringify(items)), requestId });
      if (state.failure) throw state.failure;
    },
  };
  let reachBottom;
  const uniMock = { showToast() {}, showModal: opts => opts.success({ confirm: true }) };
  const confirmMod = {};
  const confirmSrc = readFileSync(new URL("../src/utils/confirm.ts", import.meta.url), "utf8");
  vm.runInNewContext(
    ts.transpileModule(confirmSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
    { exports: confirmMod, uni: uniMock },
  );
  const imports = {
    vue: { computed, nextTick, ref, shallowRef, watch },
    "@dcloudio/uni-app": { onShow() {}, onReachBottom: fn => { reachBottom = fn; } },
    "../../api": { api },
    "../../api/request": { ApiError },
    "../../utils/nightMode": { ensureNightCampus: async () => true },
    "../../utils/night": { isDepositGapError: () => false },
    "../../utils/money": { fenToYuan: n => n / 100 },
    "../../utils/confirm": confirmMod,
    "../../stores/session": { useSessionStore: () => ({ ensure: async () => {} }), isBindRequired: () => false },
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: name => imports[name],
    uni: uniMock,
  });
  return { page: exports, stock, state, submissions, reachBottom: () => reachBottom() };
}

test("滚动追加商品，搜索覆盖未渲染商品，隐藏的选择仍占用共享库存和额度", async () => {
  const f = fixture();
  f.state.pool = Array.from({ length: 85 }, (_, i) => ({
    ...f.stock(String(i), 8, "shared"), name: `商品${i}`, barcode: `BC${i}`,
    categoryName: i % 2 ? "饮品" : "零食",
  }));
  await f.page.load();
  const firstBatch = f.page.visiblePool.value.length;
  assert.ok(firstBatch > 0 && firstBatch < f.state.pool.length);
  f.page.setQty(f.page.visiblePool.value[0], 3);
  f.reachBottom();
  assert.ok(f.page.visiblePool.value.length > firstBatch);
  f.page.keyword.value = "bc83";
  await nextTick();
  const match = f.page.visiblePool.value[0];
  assert.equal(match.catalogProductId, "83");
  assert.equal(f.page.rowLimit(match), 5);
  f.page.setQty(match, 6);
  f.page.keyword.value = "";
  f.page.category.value = "零食";
  await nextTick();
  assert.equal(f.page.filteredPool.value.length, 43);
  assert.equal(f.page.visiblePool.value.length, firstBatch);
  assert.equal(f.page.pickedCount.value, 8);
  assert.equal(f.page.orderValue.value, 4000);
});

test("仓库可用 4 件时步进和输入最多选择 4 件", async () => {
  const f = fixture();
  await f.page.load();
  const drink = f.page.pool.value[0];
  f.page.setQty(drink, 5);
  assert.equal(f.page.qtyOf("drink"), 4);
  assert.equal(f.page.onQtyInput(drink, { detail: { value: "7" } }), "4");
  await Promise.resolve();
  assert.equal(f.page.quantityInputs.value.drink, "4");
  assert.equal(f.page.onQtyInput(drink, { detail: { value: "" } }), "");
  assert.equal(f.page.qtyOf("drink"), 0);
});

test("收到库存冲突后按新库存调整，保留仍有库存的其他选择", async () => {
  const f = fixture();
  await f.page.load();
  f.page.setQty(f.page.pool.value[0], 4);
  f.page.setQty(f.page.pool.value[1], 3);
  f.state.pool = [f.stock("drink", 2), f.stock("snack", 8)];
  f.state.failure = new ApiError("仓库可用库存不足", "business", 409);
  await f.page.submit();
  assert.equal(f.page.qtyOf("drink"), 2);
  assert.equal(f.page.qtyOf("snack"), 3);
  assert.equal(f.submissions.length, 1);
  f.state.failure = null;
  await f.page.submit();
  assert.notEqual(f.submissions[1].requestId, f.submissions[0].requestId);
  assert.deepEqual(f.submissions[1].items, [
    { catalogProductId: "drink", quantity: 2 },
    { catalogProductId: "snack", quantity: 3 },
  ]);
});

test("同一实物在两条夜宵商品中共用可选数量", async () => {
  const f = fixture();
  f.state.pool = [f.stock("drink", 4, "shared"), f.stock("other", 4, "shared")];
  await f.page.load();
  f.page.setQty(f.page.pool.value[0], 3);
  f.page.setQty(f.page.pool.value[1], 2);
  assert.equal(f.page.qtyOf("drink"), 3);
  assert.equal(f.page.qtyOf("other"), 1);

  f.state.pool = [f.stock("drink", 3, "shared"), f.stock("other", 3, "shared")];
  f.state.failure = new ApiError("仓库可用库存不足", "business", 409);
  await f.page.submit();
  assert.equal(f.page.qtyOf("drink"), 3);
  assert.equal(f.page.qtyOf("other"), 0);
});

test("迟到的库存刷新不能覆盖较新的可选数量", async () => {
  const f = fixture();
  await f.page.load();
  f.page.setQty(f.page.pool.value[0], 4);
  let resolveOlder;
  f.state.loadPool = () => new Promise(resolve => { resolveOlder = resolve; });
  const older = f.page.load();
  await new Promise(resolve => setImmediate(resolve));

  f.state.loadPool = null;
  f.state.pool = [f.stock("drink", 3)];
  await f.page.load();
  resolveOlder([f.stock("drink", 1)]);
  await older;
  assert.equal(f.page.pool.value[0].warehouseAvailable, 3);
  assert.equal(f.page.qtyOf("drink"), 3);
});

test("响应丢失时刷新库存和额度后仍用原请求号及原数量重试", async () => {
  const f = fixture();
  await f.page.load();
  f.page.setQty(f.page.pool.value[0], 4);
  f.state.failure = new ApiError("网络请求超时", "network");
  await f.page.submit();
  f.state.pool = [f.stock("drink", 0), f.stock("snack", 8)];
  f.state.quota = 0;
  await f.page.load();
  f.state.failure = null;
  await f.page.submit();
  assert.deepEqual(f.submissions[1], f.submissions[0]);
  assert.equal(f.page.qtyOf("drink"), 0);
});
