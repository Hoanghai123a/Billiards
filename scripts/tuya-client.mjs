import { createHash, createHmac } from 'node:crypto';

export function signTuya(clientId, secret, token, timestamp, method, path, body = '') {
  const hash = createHash('sha256').update(body).digest('hex');
  return createHmac('sha256', secret)
    .update(`${clientId}${token}${timestamp}${method}\n${hash}\n\n${path}`)
    .digest('hex').toUpperCase();
}

export function createTuyaClient({ baseUrl, clientId, secret, fetchImpl = fetch, now = Date.now }) {
  let cachedToken;
  let pendingToken;
  async function send(path, method, body, accessToken = '') {
    const t = String(now());
    const headers = {
      client_id: clientId, t, sign_method: 'HMAC-SHA256',
      sign: signTuya(clientId, secret, accessToken, t, method, path, body),
      'Content-Type': 'application/json',
    };
    if (accessToken) headers.access_token = accessToken;
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method, headers, body: method === 'GET' ? undefined : body,
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    if (!response.ok || data.success !== true) {
      const error = new Error(`Tuya ${data.code || response.status}: ${data.msg || 'Không thể kết nối dịch vụ đèn'}`);
      error.code = Number(data.code);
      throw error;
    }
    return data;
  }
  async function getToken() {
    if (cachedToken && cachedToken.expiresAt > now()) return cachedToken;
    if (!pendingToken) {
      pendingToken = (async () => {
        const { result } = await send('/v1.0/token?grant_type=1', 'GET', '');
        if (!result?.access_token || !Number.isFinite(Number(result.expire_time)) || !(Number(result.expire_time) > 60)) throw new Error('Tuya trả token hoặc thời hạn không hợp lệ');
        cachedToken = { value: result.access_token, expiresAt: now() + (Number(result.expire_time) - 60) * 1000 };
        return cachedToken;
      })().finally(() => { pendingToken = undefined; });
    }
    return pendingToken;
  }
  return async function request(path, method = 'GET', body = '') {
    if (!clientId || !secret) throw new Error('Thiếu cấu hình Tuya trên máy chủ');
    const token = await getToken();
    try { return await send(path, method, body, token.value); }
    catch (error) {
      // Chỉ thử lại khi Tuya từ chối token, không lặp lệnh sau lỗi mạng.
      if (![1010, 1011, 1012].includes(error.code)) throw error;
      if (cachedToken === token) cachedToken = undefined;
      const replacement = await getToken();
      return send(path, method, body, replacement.value);
    }
  };
}
