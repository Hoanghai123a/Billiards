import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../pocketbase/pb_hooks/print_bridge.pb.js', import.meta.url), 'utf8');

function isolatedHandler() {
  let handler;
  vm.runInNewContext(source, {
    routerAdd(_method, _path, callback) {
      handler = callback;
    },
  });

  return vm.runInNewContext(`(${handler.toString()})`, {
    BadRequestError: Error,
    ForbiddenError: Error,
    UnauthorizedError: Error,
  });
}

test('print bridge rejects unauthenticated requests from its isolated callback', () => {
  const handler = isolatedHandler();
  assert.throws(
    () => handler({ requestInfo: () => ({ body: { action: 'enqueue' } }) }),
    /Cần đăng nhập/,
  );
});

test('print bridge validates enqueue input without losing its callback helpers', () => {
  const handler = isolatedHandler();
  const auth = { id: 'admin1', get: (field) => ({ role: 'admin', store: 'store1' })[field] };

  assert.throws(
    () => handler({ requestInfo: () => ({ auth, body: { action: 'enqueue' } }) }),
    /Thông tin lệnh in không hợp lệ/,
  );
});

test('print bridge validates print-station roles inside the isolated callback', () => {
  const handler = isolatedHandler();
  const auth = { id: 'staff1', get: (field) => ({ role: 'staff', store: 'store1' })[field] };

  assert.throws(
    () => handler({ requestInfo: () => ({ auth, body: { action: 'claim', stationId: 'station1' } }) }),
    /Tài khoản này không phải trạm in/,
  );
});
