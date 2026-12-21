# Quy trình Tuya và mở rộng bàn đèn

Tài liệu này dùng cho mô hình mặc định: **mỗi công tắc có 4 kênh**, mỗi kênh điều khiển một bàn. Khi thêm công tắc, chỉ cần liên kết thiết bị vào Tuya Cloud Project, lấy Device ID, thêm cấu hình và ánh xạ 4 kênh vào 4 số bàn kế tiếp.

## 1. Mô hình ánh xạ

| Công tắc | Kênh | Bàn |
| --- | --- | --- |
| 1 | `switch_1` đến `switch_4` | 1 đến 4 |
| 2 | `switch_1` đến `switch_4` | 5 đến 8 |
| 3 | `switch_1` đến `switch_4` | 9 đến 12 |

Công thức:

```text
bàn = (số công tắc - 1) × 4 + số kênh
```

Ví dụ công tắc số 3, kênh `switch_2` điều khiển bàn 10.

Nếu công tắc cuối chưa dùng đủ 4 kênh thì chỉ khai báo những bàn thực tế đang có. Không đổi số bàn đã vận hành.

## 2. Tạo tài khoản và Cloud Project

1. Vào [Tuya IoT Platform](https://iot.tuya.com), đăng ký và xác minh tài khoản.
2. Vào `Cloud → Development → Create Cloud Project`.
3. Chọn ngành `Smart Home` và phương thức `Smart Home`.
4. Chọn `Singapore Data Center` cho tài khoản/thiết bị Việt Nam.
5. Vào `Overview → Authorization Key`, ghi lại `Access ID` và `Access Secret`.

Không đưa Secret vào frontend, biến `VITE_*` hoặc Git.

## 3. Cấp quyền API

Trong project, vào `Service API → Go to Authorize` và cấp tối thiểu:

- `IoT Core`
- `Authorization Token Management`
- `Smart Home Basic Service`
- `Cloud-based Device Activation Service`

Không cần tạo token thủ công. Backend tự xin token bằng Client ID/Secret, lưu token trong bộ nhớ và tự xin lại trước khi hết hạn.

## 4. Liên kết tài khoản App

1. Mở project → `Devices` hoặc `Link App Account`.
2. Chọn đúng `Singapore Data Center`.
3. Chọn `Automatic Link` để liên kết toàn bộ thiết bị trong App Account, hoặc `Custom Link` để chọn thiết bị.
4. Dùng SmartLife/Tuya App quét QR: `Me → Scan`.
5. Xác nhận liên kết.
6. Vào `Cloud → Devices → Refresh`.

Sau Refresh, thiết bị phải có Device ID, trạng thái Online và quyền Controllable. Nếu báo data center không đồng nhất, kiểm tra lại Singapore ở cả project và App Account.

## 5. Kiểm tra công tắc mới

Trong Device Debugging, kiểm tra các DP:

```text
switch_1, switch_2, switch_3, switch_4
```

Instruction Set là cách kiểm tra nên dùng. Payload bật kênh:

```json
{
  "commands": [
    { "code": "switch_1", "value": true }
  ]
}
```

Không kiểm tra bằng cách thay trực tiếp JSON Editor nếu giao diện báo `param is empty`.

## 6. Cấu hình `.env`

Giữ cấu hình dùng chung và thêm một biến cho mỗi công tắc:

```dotenv
TUYA_API_BASE_URL=https://openapi-sg.iotbing.com
TUYA_CLIENT_ID=<Access ID>
TUYA_CLIENT_SECRET=<Access Secret>
TUYA_DEVICE_ID=<Device ID công tắc 1>
TUYA_DEVICE_ID_SWITCH_2=<Device ID công tắc 2>
TUYA_DEVICE_ID_SWITCH_3=<Device ID công tắc 3>
```

Tên biến phải tăng liên tục theo số công tắc. Không thêm:

```dotenv
TUYA_ACCESS_TOKEN=...
TUYA_ACCESS_TOKEN_EXPIRES_AT=...
```

Token được backend tự cấp mới. Mỗi công tắc phải có Device ID riêng; không dùng Product ID hoặc Virtual ID thay cho Device ID.

## 7. Thêm ánh xạ trong backend

Trong `server.mjs`, thêm bốn dòng cho mỗi công tắc mới. Ví dụ công tắc 3 bắt đầu từ bàn 9:

```js
9:  { deviceId: tuyaDeviceId3, code: "switch_1" },
10: { deviceId: tuyaDeviceId3, code: "switch_2" },
11: { deviceId: tuyaDeviceId3, code: "switch_3" },
12: { deviceId: tuyaDeviceId3, code: "switch_4" },
```

Đồng thời khai báo:

```js
const tuyaDeviceId3 = process.env.TUYA_DEVICE_ID_SWITCH_3 || "";
```

Không đổi endpoint frontend. Ứng dụng vẫn gọi:

```text
GET  /api/tuya/lights/status
POST /api/tuya/lights/table/<số-bàn>/on
POST /api/tuya/lights/table/<số-bàn>/off
```

Nếu số bàn vượt giới hạn đang có trong frontend, mở rộng giới hạn kiểm tra ở `src/pages/tables.tsx` và `src/pages/playing.tsx`.

## 8. Kiểm tra trước khi chạy thật

1. Chạy kiểm tra token và trạng thái, không bật/tắt đèn:

```powershell
node --test scripts/tuya-client.test.mjs
node --env-file=.env scripts/tuya-smoke.mjs
```

2. Kiểm tra code và build:

```powershell
node --check server.mjs
npm run build
```

3. Đăng nhập ứng dụng và kiểm tra từng bàn mới:

- Bật bàn.
- Tắt bàn.
- Bắt đầu phiên để kiểm tra tự bật.
- Kết thúc phiên để kiểm tra tự tắt.
- Chuyển bàn để kiểm tra tắt bàn cũ và bật bàn mới.

Nếu frontend chạy cổng 5174, `vite.config.mts` phải có proxy `/api/tuya` đến `http://127.0.0.1:3300`. Lỗi 404 trên cổng 5174 thường là thiếu proxy; lỗi 401 là chưa đăng nhập; lỗi Tuya 1010/1011/1012 là token bị từ chối.

## 9. Đưa lên production

1. Đưa code mới lên máy chủ.
2. Sửa `.env` trên máy chủ, không commit `.env`.
3. Chạy `npm run build`.
4. Khởi động lại Node/PM2 để nạp Device ID mới:

```bash
pm2 restart billiards-frontend --update-env
```

5. Kiểm tra `pm2 logs billiards-frontend` và thử một bàn cũ cùng một bàn mới.

Git push không đồng nghĩa production đã cập nhật; luôn phải pull code và restart dịch vụ trên máy chủ.

## 10. Checklist thêm một công tắc

- [ ] Công tắc đã được cài trong SmartLife/Tuya App.
- [ ] App Account đã liên kết đúng Cloud Project.
- [ ] Đã chọn Singapore Data Center.
- [ ] Đã vào `Cloud → Devices → Refresh`.
- [ ] Thiết bị hiển thị Online và Controllable.
- [ ] Đã lấy đúng Device ID.
- [ ] Đã thêm `TUYA_DEVICE_ID_SWITCH_N` vào `.env`.
- [ ] Đã ánh xạ 4 kênh vào 4 bàn kế tiếp.
- [ ] Đã kiểm tra Device Debugging.
- [ ] Đã chạy test/build.
- [ ] Đã restart backend.
- [ ] Đã thử bật/tắt thực tế từng bàn.

## 11. Ghi chú chi phí và an toàn

Trial của Tuya dành cho phát triển/thử nghiệm và bị cấm dùng thương mại. Khi triển khai kinh doanh, cần hỏi Tuya báo giá IoT Core trả phí; đơn giá API công bố không phải phí thuê bao tối thiểu. Hạn mức và điều kiện có thể thay đổi, nên kiểm tra lại tại [Tuya IoT Core Membership Service](https://developer.tuya.com/en/docs/iot/membership-service?id=K9m8k45jwvg9j).

Toàn bộ phần điện 220V, MCB, contactor, dây pha/trung tính và bypass phải do thợ điện kiểm tra. Ứng dụng chỉ điều khiển relay qua API, không thay thế bảo vệ điện hoặc công tắc bypass.

