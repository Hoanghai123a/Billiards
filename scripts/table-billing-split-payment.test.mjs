import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

function fixture() {
  let sequence = 0;
  let records = [];
  class Record {
    constructor(collection, id = `record${++sequence}`, fields = {}) { this.collection = collection; this.id = id; this.fields = { ...fields }; }
    get(key) { return key === 'id' ? this.id : this.fields[key] ?? ''; }
    getString(key) { return String(this.get(key)); }
    getBool(key) { return !!this.get(key); }
    set(key, value) { this.fields[key] = value; }
    publicExport() { return { id: this.id, ...this.fields }; }
  }
  const add = (collection, id, fields) => { const row = new Record(collection, id, { store: 'store1', created: new Date(Date.now() + sequence++).toISOString(), ...fields }); records.push(row); return row; };
  const value = (row, field) => field.startsWith('bill.') ? app.findRecordById('table_bills', row.get('bill')).get(field.slice(5)) : row.get(field);
  const app = {
    findCollectionByNameOrId: name => name,
    findRecordById(collection, id) { const row = records.find(r => r.collection === collection && r.id === id); if (!row) throw Error(`Missing ${collection}/${id}`); return row; },
    findRecordsByFilter(collection, filter, sort = '', limit = -1, offset = 0, params = {}) {
      const literals = [];
      const expression = filter.replace(/'[^']*'|\{:\w+\}/g, token => { literals.push(token.startsWith('{:') ? params[token.slice(2, -1)] : token.slice(1, -1)); return `@${literals.length - 1}@`; })
        .replace(/\b[a-zA-Z_]\w*(?:\.\w+)?\b/g, field => `value(row, '${field}')`)
        .replace(/(?<![!<>=])=(?!=)/g, '===').replace(/@(\d+)@/g, (_, index) => `literals[${index}]`);
      let rows = records.filter(row => row.collection === collection && Function('row', 'value', 'literals', `return ${expression}`)(row, value, literals));
      for (const field of sort.split(',').reverse().filter(Boolean)) rows.sort((a, b) => String(a.get(field.replace(/^-/, ''))).localeCompare(String(b.get(field.replace(/^-/, '')))) * (field.startsWith('-') ? -1 : 1));
      return rows.slice(offset, limit < 0 ? undefined : offset + limit);
    },
    findFirstRecordByFilter(collection, filter, params) { const row = this.findRecordsByFilter(collection, filter, '', 1, 0, params)[0]; if (!row) throw Error('Not found'); return row; },
    save(row) { if (!records.includes(row)) records.push(row); },
    delete(row) { records = records.filter(r => r !== row); },
    db() { return { newQuery(sql) { let params; return { bind(input) { params = input; return this; }, one(result) {
      const field = sql.includes('AND ingredient') ? 'ingredient' : 'product';
      result.quantity = records.filter(r => r.collection === 'inventory_movements' && r.get(field) === params.id).reduce((n, r) => n + r.get('quantity_delta'), 0);
    } }; } }; },
    runInTransaction(callback) { const snapshot = records.map(r => new Record(r.collection, r.id, r.fields)); try { callback(this); } catch (e) { records = snapshot; throw e; } },
  };
  const routes = new Map();
  const globals = { $app: app, Record, console, __hooks: '', require: () => ({ signalStaffQueue() {} }),
    BadRequestError: Error, ForbiddenError: Error, UnauthorizedError: Error,
    routerAdd: (method, path, fn) => routes.set(`${method} ${path}`, fn),
    onRecordAfterCreateSuccess() {}, onRecordAfterUpdateSuccess() {}, onRecordAfterDeleteSuccess() {},
  };
  vm.runInNewContext(readFileSync('pocketbase/pb_hooks/table_billing.pb.js', 'utf8'), globals);
  let inventory;
  vm.runInNewContext(readFileSync('pocketbase/pb_hooks/inventory_profit.pb.js', 'utf8'), { ...globals, routerUse: fn => { inventory = fn; }, DynamicModel: class { constructor(fields) { Object.assign(this, fields); } } });
  const auth = add('users', 'admin', { role: 'admin', fullname: 'Quản trị' });
  add('stores', 'store1', { inventory_required: true });
  add('tables', 'table00000000001', { name: 'Bàn 1', status: 'occupied', row_number: 1, position: 1 });
  add('products', 'water', { name: 'Nước suối', billing_unit: 'quantity', price: 10000, kind: 'drink', is_active: true });
  add('products', 'coffee', { name: 'Cà phê', billing_unit: 'quantity', price: 20000, kind: 'drink', uses_ingredients: true, is_active: true });
  add('ingredients', 'beans', { name: 'Cà phê hạt', purchase_price: 100 });
  add('product_recipes', 'recipe', { product: 'coffee', ingredient: 'beans', quantity: 2 });
  add('inventory_movements', 'initial-water', { product: 'water', quantity_delta: 10 });
  add('inventory_movements', 'initial-beans', { ingredient: 'beans', quantity_delta: 20 });
  add('table_bills', 'bill1', { table: 'table00000000001', status: 'open', started_at: new Date().toISOString() });
  const call = (method, path, body = {}) => routes.get(`${method} ${path}`)({ requestInfo: () => ({ auth, body }), json: (_, data) => data });
  return { app, add, records: () => records,
    act: (action, billId = 'bill1', input = {}) => call('POST', '/api/table-billing/action', { action, billId, ...input }),
    map: () => call('GET', '/api/table-billing/map'),
    inventoryMovement: body => inventory({ request: { method: 'POST', url: { path: '/api/admin/inventory/movement' } }, requestInfo: () => ({ auth, body }), json: (_, data) => data }),
  };
}

for (const order of [[2, 0, 1], [0, 1, 2], [1, 2, 0]]) test(`three split bills, pay order ${order.join(',')}: table and stock remain consistent`, () => {
  const state = fixture();
  const ids = ['bill1'];
  for (let i = 0; i < 3; i++) {
    state.act('add_item', ids[i], { productId: 'water', quantity: 1 });
    state.act('add_item', ids[i], { productId: 'coffee', quantity: 1 });
    if (i < 2) ids.push(state.act('split_session', ids[i], { keepCustomer: false }).bill.id);
  }
  assert.equal(state.map().activeBills.length, 1);
  const adjustment = (stockType, itemId, quantity) => state.inventoryMovement({ stockType, itemId, movementType: 'adjustment', quantity });
  assert.throws(() => state.act('add_item', ids[2], { productId: 'water', quantity: 8 }), /khả dụng/);
  assert.throws(() => state.act('add_item', ids[2], { productId: 'coffee', quantity: 8 }), /nguyên liệu/);
  assert.throws(() => adjustment('product', 'water', -8), /đang giữ/);
  assert.throws(() => adjustment('ingredient', 'beans', -15), /đang giữ/);
  const quantities = ids.map(id => state.act('detail', id).bill.items.length);
  for (let i = 0; i < 3; i++) {
    const id = ids[order[i]];
    state.act('pay_manual', id, { paymentMethod: 'cash', cashReceived: 1000000 });
    state.act('pay_manual', id, { paymentMethod: 'cash', cashReceived: 1000000 });
    const table = state.app.findRecordById('tables', 'table00000000001');
    assert.equal(table.get('status'), i === 2 ? 'available' : 'occupied');
    const map = state.map();
    for (const [stockType, itemId, expectedReserved, available] of [['product', 'water', 2 - i, 7], ['ingredient', 'beans', (2 - i) * 2, 14]]) {
      const probe = adjustment(stockType, itemId, 1);
      assert.equal(probe.reserved, expectedReserved);
      assert.equal(probe.available, available + 1);
      adjustment(stockType, itemId, -1);
    }
    // onHand falls only for the paid bill; outstanding splits retain their reservations.
    assert.throws(() => adjustment('product', 'water', -8), /đang giữ/);
    assert.throws(() => adjustment('ingredient', 'beans', -15), /đang giữ/);
    assert.equal(map.activeBills.length, i === 2 ? 0 : 1);
    if (i < 2) {
      const active = state.act('get_active_bill', id, { tableId: table.id });
      assert.ok(active.billId);
      assert.equal(state.act('session_summary', active.billId).bills.length, 3);
      assert.equal(state.act('public_detail', id, { tableId: table.id }).unpaidBills.length, 2 - i);
    }
    assert.deepEqual(ids.map(id => state.act('detail', id).bill.items.length), quantities);
    const sales = state.records().filter(r => r.collection === 'inventory_movements' && r.get('movement_type') === 'sale');
    assert.equal(sales.length, (i + 1) * 2);
    assert.equal(sales.filter(r => r.get('product') === 'water').reduce((n, r) => n + r.get('quantity_delta'), 0), -(i + 1));
    assert.equal(sales.filter(r => r.get('ingredient') === 'beans').reduce((n, r) => n + r.get('quantity_delta'), 0), -(i + 1) * 2);
  }
});


test('preparation queue survives splitting and payment without changing quantities or stock twice', () => {
  const state = fixture();
  const product = state.app.findRecordById('products', 'coffee');
  product.set('requires_preparation', true);
  state.act('add_item', 'bill1', { productId: 'coffee', quantity: 1 });
  const item = state.records().find(r => r.collection === 'table_bill_items');
  assert.equal(item.get('queue_status'), 'pending');
  state.act('split_session', 'bill1', { keepCustomer: false });
  assert.ok(state.act('queue_list').items.some(r => r.id === item.id));
  state.act('pay_manual', 'bill1', { paymentMethod: 'transfer' });
  assert.ok(state.act('queue_list').items.some(r => r.id === item.id));
  state.act('queue_done', 'bill1', { itemId: item.id });
  assert.equal(item.get('queue_status'), 'done');
  assert.equal(state.act('queue_list').items.length, 0);
  assert.equal(state.records().filter(r => r.collection === 'inventory_movements' && r.get('movement_type') === 'sale').length, 1);
});

test('split rejects unapproved orders instead of stranding them on a frozen bill', () => {
  const state = fixture();
  state.add('table_bill_items', 'unapproved', { bill: 'bill1', queue_status: 'approval_pending' });
  assert.throws(() => state.act('split_session', 'bill1', { keepCustomer: false }), /xử lý yêu cầu món/);
  assert.equal(state.app.findRecordById('table_bills', 'bill1').get('status'), 'open');
});

test('old available table with an unpaid stopped bill remains accessible and cannot be reopened', () => {
  const state = fixture();
  const table = state.app.findRecordById('tables', 'table00000000001');
  table.set('status', 'available');
  state.app.findRecordById('table_bills', 'bill1').set('status', 'stopped');
  const map = state.map();
  assert.equal(map.tables[0].status, 'occupied');
  assert.equal(map.tables[0].playingSince, '');
  assert.equal(map.activeBills[0].id, 'bill1');
  assert.equal(state.act('get_active_bill', 'bill1', { tableId: table.id }).billId, 'bill1');
  assert.throws(() => state.act('start', 'bill1', { tableId: table.id }), /Bàn không còn trống/);
});
