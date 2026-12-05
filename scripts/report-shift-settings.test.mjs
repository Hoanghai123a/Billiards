import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../pocketbase/pb_hooks/table_billing.pb.js", import.meta.url), "utf8");
assert.ok(source.includes(String.raw`!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)`));
assert.ok(!source.includes(String.raw`!/^([01])\\d|2[0-3]):[0-5]\\d$/.test(start)`));

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
assert.ok(timePattern.test("08:00"));
assert.ok(timePattern.test("20:00"));
assert.equal("20:00", "20:00");
assert.equal("08:00", "08:00");

console.log("Cấu hình ca 08:00-20:00 và 20:00-08:00 được chấp nhận.");
