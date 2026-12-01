import assert from "node:assert/strict";
import test from "node:test";

import { calculateInventoryForecast } from "../src/utils/inventory-forecast.ts";

test("dự báo kho dùng trung bình theo số ngày có bán", () => {
  assert.deepEqual(calculateInventoryForecast(20, 40, 4), {
    daysLeft: 2,
    suggested: 57,
  });
});

test("dự báo kho báo chưa đủ dữ liệu khi chưa có ngày bán", () => {
  assert.deepEqual(calculateInventoryForecast(20, 0, 0), {
    daysLeft: null,
    suggested: null,
  });
});
