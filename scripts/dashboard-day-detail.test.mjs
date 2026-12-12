import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const source = readFileSync(new URL("../pocketbase/pb_hooks/inventory_profit.pb.js", import.meta.url), "utf8");
const record = (id, values) => ({ id, get: (key) => values[key] });

function dashboard(query, role = "admin") {
  let handler;
  const calls = [];
  vm.runInNewContext(source, {
    routerUse: (callback) => { handler = callback; },
    UnauthorizedError: Error, ForbiddenError: Error, BadRequestError: Error,
    $app: {
      findRecordsByFilter(collection, filter, sort, limit, offset, params) {
        calls.push({ collection, filter, params });
        if (collection === "table_bills") return [record("bill1", { paid_at: "2026-12-11 18:00:00.000Z", total_amount: 100000 })];
        if (collection === "table_bill_items") return [record("line1", { bill: "bill1", quantity: 2, line_total: 100000, purchase_price: 10000, product: "p1", product_name: "Nước", unit_label: "chai" })];
        if (collection === "expenses") return Array.from({ length: 55 }, (_, i) => record(`expense${i}`, { amount: 1000, category: "Điện", spent_at: "2026-12-11 18:00:00.000Z" }));
        throw new Error(collection);
      },
    },
  });
  const result = handler({
    request: { method: "GET", url: { path: "/api/admin/dashboard" } },
    requestInfo: () => ({ query, auth: record("admin1", { role, store: "store1" }) }),
    json: (status, body) => body,
  });
  return { result, calls };
}

const range = { from: "2026-12-11T17:00:00.000Z", to: "2026-12-13T16:59:00.000Z" };

test("chi tiết ngày theo giờ Việt Nam, giữ số tổng và đủ hơn 50 khoản chi", () => {
  const { result, calls } = dashboard({ ...range, day: "2026-12-12" });
  assert.equal(result.summary.totalRevenue, 100000);
  assert.equal(result.summary.goodsCost, 20000);
  assert.equal(result.summary.otherExpenses, 55000);
  assert.equal(result.summary.profit, 25000);
  assert.equal(result.summary.paidBills, 1);
  assert.equal(result.expenses.length, 55);
  assert.equal(result.products[0].revenue, 100000);
  assert.equal(result.products[0].cost, 20000);
  assert.equal(result.products[0].profit, 80000);
  assert.equal(result.daily[0].date, "2026-12-12");
  for (const { filter, params } of calls) {
    assert.match(filter, /store = \{:store\}/);
    assert.equal(params.store, "store1");
    assert.equal(params.from, "2026-12-11 17:00:00.000Z");
    assert.equal(params.to, "2026-12-12 17:00:00.000Z");
  }
});

test("chi tiết giao với khoảng giờ đã áp dụng, tính cả phút kết thúc", () => {
  const { calls } = dashboard({ from: "2026-12-12T03:00:00.000Z", to: "2026-12-12T05:30:00.000Z", day: "2026-12-12" });
  assert.equal(calls[0].params.from, "2026-12-12 03:00:00.000Z");
  assert.equal(calls[0].params.to, "2026-12-12 05:31:00.000Z");
});

test("Dashboard trả đủ chi phí để popup xem toàn bộ không bị cắt dữ liệu", () => {
  assert.equal(dashboard(range).result.expenses.length, 55);
});

test("từ chối ngày sai, ngày ngoài khoảng và tài khoản không phải admin", () => {
  for (const day of ["2026-02-30", "2026-12-10", "invalid"]) {
    assert.throws(() => dashboard({ ...range, day }), /Ngày xem chi tiết/);
  }
  assert.throws(() => dashboard({ ...range, day: "2026-12-12" }, "staff"), /Chỉ admin/);
});
