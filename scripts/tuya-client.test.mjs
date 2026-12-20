import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createTuyaClient, signTuya } from './tuya-client.mjs';

const reply = (data) => ({ ok: true, json: async () => data });
function fixture(handler) {
  let time = 1000000;
  const calls = [];
  const request = createTuyaClient({ baseUrl: 'https://example.invalid', clientId: 'id', secret: 'secret', now: () => time,
    fetchImpl: async (url, options) => {
      calls.push({ url, ...options });
      return handler(url, options, calls);
    } });
  return { request, calls, advance: (ms) => { time += ms; } };
}
const token = (value = 'token') => reply({ success: true, result: { access_token: value, expire_time: 7200 } });
const success = () => reply({ success: true, result: true });

test('token signature includes canonical request, business signature includes token', () => {
  const canonical = 'GET\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\n\n/v1.0/token?grant_type=1';
  const expected = createHmac('sha256', 'secret').update(`id123${canonical}`).digest('hex').toUpperCase();
  assert.equal(signTuya('id', 'secret', '', '123', 'GET', '/v1.0/token?grant_type=1'), expected);
  assert.notEqual(signTuya('id', 'secret', 'access', '123', 'GET', '/v1.0/token?grant_type=1'), expected);
});

test('concurrent requests share token; renewal occurs 60 seconds before expiry', async () => {
  let issued = 0;
  const f = fixture((url) => url.includes('/token?') ? token(`token-${++issued}`) : success());
  await Promise.all(Array.from({ length: 8 }, () => f.request('/status')));
  assert.equal(issued, 1);
  f.advance(7139000);
  await f.request('/status');
  assert.equal(issued, 1);
  f.advance(1000);
  await f.request('/status');
  assert.equal(issued, 2);
  assert.equal(f.calls.at(-1).headers.access_token, 'token-2');
});

for (const code of [1010, 1011, 1012]) {
  test(`rejected token ${code} obtains replacement and retries once`, async () => {
    let issued = 0;
    const f = fixture((url, options) => url.includes('/token?') ? token(`token-${++issued}`)
      : options.headers.access_token === 'token-1' ? reply({ success: false, code, msg: 'invalid token' }) : success());
    assert.equal((await f.request('/commands', 'POST', '{"commands":[]}')).success, true);
    assert.equal(issued, 2);
    assert.equal(f.calls.length, 4);
    assert.equal(f.calls[1].body, f.calls[3].body);
  });
}

test('persistent invalid token stops after one retry', async () => {
  const f = fixture((url) => url.includes('/token?') ? token() : reply({ success: false, code: 1010, msg: 'expired' }));
  await assert.rejects(f.request('/status'), /1010/);
  assert.equal(f.calls.length, 4);
});

for (const failure of ['network', 'signature', 'permission']) {
  test(`${failure} failure does not repeat command`, async () => {
    const f = fixture((url) => {
      if (url.includes('/token?')) return token();
      if (failure === 'network') throw new Error('network');
      return reply({ success: false, code: failure === 'signature' ? 1004 : 28841105, msg: failure });
    });
    await assert.rejects(f.request('/commands', 'POST', '{}'));
    assert.equal(f.calls.length, 2);
  });
}

test('failed token acquisition can recover on next request', async () => {
  let issued = 0;
  const f = fixture((url) => {
    if (!url.includes('/token?')) return success();
    if (++issued === 1) throw new Error('offline');
    return token();
  });
  await assert.rejects(f.request('/status'), /offline/);
  assert.equal((await f.request('/status')).success, true);
});

test('fresh client acquires token without persisted access or refresh token', async () => {
  for (let restart = 0; restart < 2; restart++) {
    const f = fixture((url) => url.includes('/token?') ? token() : success());
    await f.request('/status');
    assert.equal(f.calls.length, 2);
    assert.equal(f.calls[0].headers.access_token, undefined);
  }
});
