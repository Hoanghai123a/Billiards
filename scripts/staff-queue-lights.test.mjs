import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { transformSync } from 'esbuild';

const page = readFileSync(new URL('../src/pages/staff-queue.tsx', import.meta.url), 'utf8');
const handler = page.slice(page.indexOf('  const decidePayment ='), page.indexOf('  return <Page'));
const compiled = transformSync(`${handler}\nglobalThis.decidePayment = decidePayment;`, { loader: 'ts' }).code;

async function confirmPayment({ name = 'Bàn 5', floor = 1, status = 'available', received = true, paymentError = false, lightError = false } = {}) {
  const calls = [];
  const warnings = [];
  const context = {
    setBusyId() {}, setItems() {}, setRewardOffer() {}, load() {},
    messageOf: (error) => error.message,
    openSnackbar: (message) => { if (message.type === 'warning') warnings.push(message.text); },
    tableBillingService: {
      async payManual(billId, method) {
        calls.push(['pay', billId, method]);
        if (paymentError) throw new Error('Payment failed');
        return { bill: { table: 'table-five' } };
      },
      async markTransferUnreceived(billId) { calls.push(['unreceived', billId]); },
    },
    tableService: {
      async getOne(tableId) {
        calls.push(['table', tableId]);
        return { name, row_number: floor, status };
      },
    },
    lightService: {
      async setTable(number, on) {
        calls.push(['light', number, on]);
        if (lightError) throw new Error('Light unavailable');
      },
    },
    luckySpinService: { async prepare() { calls.push(['spin']); return { eligible: false }; } },
  };
  vm.createContext(context);
  vm.runInContext(compiled, context);
  await context.decidePayment({ id: 'bill-five', billId: 'bill-five', tableName: name }, received);
  return { calls, warnings };
}

test('receiving payment for table five on floor one turns off table five', async () => {
  const { calls } = await confirmPayment();
  assert.deepEqual(calls.slice(0, 3), [['pay', 'bill-five', 'transfer'], ['table', 'table-five'], ['light', 5, false]]);
});

test('floor two does not change the light number for table one', async () => {
  const { calls } = await confirmPayment({ name: 'Bàn 1', floor: 2 });
  assert.deepEqual(calls.find(([type]) => type === 'light'), ['light', 1, false]);
});

test('a table with another active bill keeps its light', async () => {
  const { calls } = await confirmPayment({ status: 'occupied' });
  assert.equal(calls.some(([type]) => type === 'light'), false);
});

test('unreceived and failed payments do not send a light command', async () => {
  for (const options of [{ received: false }, { paymentError: true }]) {
    const { calls } = await confirmPayment(options);
    assert.equal(calls.some(([type]) => type === 'light'), false);
  }
});

test('an unnamed light never falls back to the floor number', async () => {
  const { calls } = await confirmPayment({ name: 'Bàn VIP', floor: 1 });
  assert.equal(calls.some(([type]) => type === 'light'), false);
});

test('light failure reports a warning after payment and still prepares the reward', async () => {
  const { calls, warnings } = await confirmPayment({ lightError: true });
  assert.equal(warnings.length, 1);
  assert.equal(calls.some(([type]) => type === 'spin'), true);
});

test('server routes table five and table one to different devices', () => {
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const mapping = server.slice(server.indexOf('const tuyaDeviceIds ='), server.indexOf('const contentTypes ='));
  const context = { process: { env: { TUYA_DEVICE_ID: 'device-a', TUYA_DEVICE_ID_SWITCH_2: 'device-b' } } };
  vm.createContext(context);
  vm.runInContext(`${mapping}\nglobalThis.mapping = tuyaTableMap;`, context);
  assert.equal(context.mapping[1].deviceId, 'device-a');
  assert.equal(context.mapping[5].deviceId, 'device-b');
  assert.equal(context.mapping[5].code, 'switch_1');
});
