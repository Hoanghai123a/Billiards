import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const source = readFileSync(new URL("../pocketbase/pb_hooks/table_billing.pb.js", import.meta.url), "utf8");
const start = source.indexOf("  const lightReportEndMs =");
const end = source.indexOf("  const pendingBills =", start);
assert.ok(start >= 0 && end > start);
const calculation = source.slice(start, end) + "\nJSON.stringify({ rows: lightReportRows, total: lightTotal });";
const dateFields = new Set(["started_at", "stopped_at", "paid_at", "wallet_requested_at", "billing_paused_at", "happened_at"]);
// PocketBase date fields are DateTime objects, including empty dates. An empty
// DateTime is truthy even though its string conversion is an empty string.
const record = (fields) => ({
  get(key) {
    const value = fields[key] ?? "";
    return dateFields.has(key) ? { toString: () => value, valueOf: () => value } : value;
  },
  getString: (key) => String(fields[key] ?? ""),
});
const hour = 3600000;
const midnight = Date.parse("2026-12-24T17:00:00Z"); // Midnight in Vietnam.
function report({ nowHours = 3, endHours = 24, onHours = 1, offHours, billEndHours, paymentRequestHours, paidHours, tables = 1 } = {}) {
  const now = midnight + nowHours * hour;
  class Clock extends Date { static now() { return now; } }
  const iso = (hours) => new Date(midnight + hours * hour).toISOString();
  const lights = [];
  const bills = [];
  for (let n = 1; n <= tables; n++) {
    const table_name = `Bàn ${n}`;
    lights.push(record({ table_name, event_type: "light_on", happened_at: iso(onHours) }));
    if (offHours !== undefined) lights.push(record({ table_name, event_type: "light_off", happened_at: iso(offHours) }));
    bills.push(record({ table_name, started_at: iso(onHours), stopped_at: billEndHours === undefined ? "" : iso(billEndHours), wallet_requested_at: paymentRequestHours === undefined ? "" : iso(paymentRequestHours), paid_at: paidHours === undefined ? "" : iso(paidHours) }));
  }
  return JSON.parse(vm.runInNewContext(calculation, {
    Date: Clock, fromDate: new Date(midnight), toDate: new Date(midnight + endHours * hour),
    fromDb: iso(0).replace("T", " "), toDb: iso(endHours).replace("T", " "), store: "fixture",
    $app: { findRecordsByFilter(collection, filter, sort, limit, offset, params) {
      assert.ok(Date.parse(params.to.replace(" ", "T")) <= now);
      return collection === "table_bill_events" ? lights : bills;
    } },
  }));
}

test("Today at 03:00: open relay and session since 01:00 count two hours", () => {
  const result = report();
  assert.equal(result.rows[0].lightMinutes, 120);
  assert.equal(result.rows[0].sessionMinutes, 120);
});
test("A future stop timestamp cannot extend the session past now", () => {
  assert.equal(report({ billEndHours: 22 }).rows[0].sessionMinutes, 120);
});
test("A completed past interval preserves its duration", () => {
  const result = report({ nowHours: 48, offHours: 2, billEndHours: 2 });
  assert.equal(result.rows[0].lightMinutes, 60);
  assert.equal(result.rows[0].sessionMinutes, 60);
});
test("An explicit earlier report end is respected", () => {
  const result = report({ endHours: 2 });
  assert.equal(result.rows[0].lightMinutes, 60);
  assert.equal(result.rows[0].sessionMinutes, 60);
});
test("Future intervals contribute zero minutes", () => {
  const result = report({ onHours: 5 });
  assert.equal(result.rows[0].lightMinutes, 0);
  assert.equal(result.rows[0].sessionMinutes, 0);
});
test("Shop totals add table hours without inflating any individual table", () => {
  const result = report({ onHours: 0, tables: 7 });
  assert.equal(result.total.lightMinutes, 1260);
  assert.equal(result.total.sessionMinutes, 1260);
  for (const row of result.rows) {
    assert.equal(row.lightMinutes, 180);
    assert.equal(row.sessionMinutes, 180);
  }
});

test("An empty PocketBase DateTime is truthy: open bills must use the current clock", () => {
  const bill = record({ started_at: "2026-12-24 18:00:00.000Z", stopped_at: "" });
  assert.equal(Boolean(bill.get("stopped_at")), true);
  assert.equal(bill.getString("stopped_at"), "");
  assert.equal(report().rows[0].sessionMinutes, 120);
});
test("Empty stop date falls back to the payment request, excluding confirmation wait", () => {
  assert.equal(report({ paymentRequestHours: 2, paidHours: 3 }).rows[0].sessionMinutes, 60);
});
test("A paid bill with an empty stop date falls back to paid_at", () => {
  assert.equal(report({ paidHours: 2 }).rows[0].sessionMinutes, 60);
});
