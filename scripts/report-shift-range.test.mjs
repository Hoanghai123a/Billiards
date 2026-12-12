import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";

const source = readFileSync(new URL("../src/pages/admin-reports.tsx", import.meta.url), "utf8");
const defaults = source.match(/const defaultShifts:[\s\S]*?\n};/)[0];
const dateOffset = source.match(/const dateOffset = [\s\S]*?\n};/)[0];
const handler = source.match(/const setShiftRange = [\s\S]*?\n  };/)[0];
const { code } = transformSync(`${defaults}\n${dateOffset}\n${handler}\nsetShiftRange();`, { loader: "ts" });

for (const day of ["2026-12-12", "2026-12-31", "2028-02-29"]) {
  const nextDay = { "2026-12-12": "2026-12-13", "2026-12-31": "2027-01-01", "2028-02-29": "2028-03-01" }[day];
  for (const shifts of [
    [{ start: "08:00", end: "20:00" }, { start: "20:00", end: "08:00" }],
    [{ start: "08:00", end: "14:00" }, { start: "14:00", end: "20:00" }, { start: "20:00", end: "08:00" }],
    [{ start: "22:30", end: "06:15" }, { start: "08:00", end: "08:00" }],
  ]) {
    for (const [shiftIndex, shift] of shifts.entries()) {
      let from = `${day}T00:00`;
      let to;
      const context = {
        today: () => "2030-01-15", shifts, shiftIndex,
        get from() { return from; },
        setFrom: (value) => { from = value; },
        setTo: (value) => { to = value; },
      };
      for (let click = 0; click < 2; click++) {
        runInNewContext(`{${code}}`, context);
        assert.equal(from, `${day}T${shift.start}`);
        assert.equal(to, `${shift.end <= shift.start ? nextDay : day}T${shift.end}`);
        assert.ok(to > from);
      }
    }
  }
}

console.log("Theo ca dùng ngày ở ô Từ thời điểm, kể cả qua đêm và bấm lại nhiều lần.");
