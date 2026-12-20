import { createTuyaClient } from './tuya-client.mjs';

// Chỉ đọc trạng thái; không gửi lệnh bật/tắt và không in thông tin bí mật.
try {
  const deviceId = process.env.TUYA_DEVICE_ID;
  if (!deviceId) throw new Error('Thiếu TUYA_DEVICE_ID');
  const request = createTuyaClient({
    baseUrl: process.env.TUYA_API_BASE_URL || 'https://openapi-sg.iotbing.com',
    clientId: process.env.TUYA_CLIENT_ID,
    secret: process.env.TUYA_CLIENT_SECRET,
  });
  const path = `/v2.0/cloud/thing/${encodeURIComponent(deviceId)}/shadow/properties?codes=switch_1,switch_2,switch_3,switch_4`;
  for (let check = 1; check <= 2; check++) {
    const data = await request(path);
    console.log(JSON.stringify({ check, success: data.success, properties: data.result?.properties?.map(({ code, value }) => ({ code, value })) }));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
