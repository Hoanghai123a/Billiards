import assert from "node:assert/strict";
import { test } from "node:test";

import { combineSessionBills } from "../src/utils/session-bill.ts";

const item = (id, quantity, lineTotal) => ({ id, product: "nuoc", name: "Nước suối", billingUnit: "quantity", unitLabel: "chai", unitPrice: 10000, quantity, startedAt: "", lineTotal });
const bill = (id, items, grossAmount, discountAmount, totalAmount, paymentMethod, paidAt) => ({ id, table: "ban-1", tableName: "Bàn 1", customer: "", status: "paid", sessionId: "phien-1", paymentMethod, totalAmount, requestedAmount: totalAmount, grossAmount, discountAmount, paymentError: "", startedAt: "", paidAt, items });

test("gộp các bill trong cùng phiên thành một bill tổng", () => {
  const combined = combineSessionBills({
    sessionId: "phien-1",
    totalAmount: 28000,
    outstandingAmount: 0,
    bills: [
      bill("bill-1", [item("item-1", 1, 10000)], 10000, 0, 10000, "cash", "2026-12-13T10:00:00Z"),
      bill("bill-2", [item("item-2", 2, 20000)], 20000, 2000, 18000, "transfer", "2026-12-13T11:00:00Z"),
    ],
  });

  assert.equal(combined.items.length, 1);
  assert.equal(combined.items[0].quantity, 3);
  assert.equal(combined.items[0].lineTotal, 30000);
  assert.equal(combined.grossAmount, 30000);
  assert.equal(combined.discountAmount, 2000);
  assert.equal(combined.totalAmount, 28000);
  assert.deepEqual(combined.paymentMethods, ["cash", "transfer"]);
});

test("chặn in thiếu mặt hàng nếu dữ liệu phiên chưa đầy đủ", () => {
  const oldSummary = {
    sessionId: "phien-cu",
    totalAmount: 10000,
    outstandingAmount: 0,
    bills: [{ id: "bill-cu", tableName: "Bàn 1", totalAmount: 10000, paymentMethod: "cash", paidAt: "2026-12-13T10:00:00Z" }],
  };

  assert.throws(() => combineSessionBills(oldSummary), /Chưa tải đủ mặt hàng/);
});
