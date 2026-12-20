# Tuya: token tự động và dự tính chi phí

## Cấu hình và vận hành

Trong `.env` của máy chạy Node server, giữ bốn cấu hình:

```dotenv
TUYA_API_BASE_URL=https://openapi-sg.iotbing.com
TUYA_CLIENT_ID=<Client ID của Cloud Project>
TUYA_CLIENT_SECRET=<Client Secret đang active>
TUYA_DEVICE_ID=<Device ID>
```

Không cần nhập `TUYA_ACCESS_TOKEN` hoặc thời điểm hết hạn nữa. Không đưa secret vào biến `VITE_*`, mã frontend hoặc Git.

Server gọi `GET /v1.0/token?grant_type=1` khi có yêu cầu đầu tiên. Chữ ký token chứa canonical request theo tài liệu Tuya. Token được giữ trong bộ nhớ, dùng chung cho các yêu cầu đồng thời. Khi còn dưới 60 giây, yêu cầu tiếp theo sẽ tự xin token mới. Khởi động lại server cũng tự xin token, không cần lưu refresh token.

Nếu Tuya từ chối token với mã 1010/1011/1012, server xin lại và thử yêu cầu đó thêm đúng một lần. Lỗi mạng, chữ ký hoặc thiếu quyền được trả về; không tự gửi lặp lệnh bật/tắt sau lỗi mạng. Token và secret không được ghi vào log bởi module này.

Chạy kiểm tra chỉ đọc trạng thái, không bật/tắt bóng:

```powershell
node --test scripts/tuya-client.test.mjs
node --env-file=.env scripts/tuya-smoke.mjs
node --env-file=.env server.mjs
```

Sau khi đăng nhập ứng dụng, tiếp tục sử dụng API hiện có: GET `/api/tuya/lights/status`, POST `/api/tuya/lights/table/1/on` hoặc `/off`. Hiện cấu hình ánh xạ một thiết bị bốn kênh cho bàn 1–4; chưa cấu hình thiết bị thứ hai cho bàn 5–7.

Không thay đổi collection, migration hoặc hook PocketBase trong thay đổi token này. Chưa triển khai production.

## Chi phí dự tính cho 7 bàn

Giả định: 30 ngày/tháng, 16 giờ/ngày, mỗi bàn 6 phiên/ngày. Mỗi phiên có một lệnh bật, một lệnh tắt; đọc trạng thái xác nhận sau mỗi lệnh. Chưa tính chuyển bàn, thử lại hoặc nhiều màn hình cùng đọc trạng thái.

| Cách sử dụng | Số lượt API/tháng ước tính |
| --- | ---: |
| Lệnh bật/tắt: 7 × 6 × 2 × 30 | 2.520 |
| Đọc xác nhận sau mỗi lệnh | 2.520 |
| Xin token, dự phòng làm tròn | 400 |
| Tổng cơ bản | 5.440 |
| Thêm đọc 2 thiết bị mỗi 5 phút trong 16 giờ/ngày | +11.520 |
| Tổng nếu đọc mỗi 5 phút | 16.960 |
| Thêm đọc 2 thiết bị mỗi phút thay cho mỗi 5 phút | +57.600 |
| Tổng nếu đọc mỗi phút | 63.040 |

Đây là mô hình dự toán, chưa phải lưu lượng đo được. Nếu mỗi trình duyệt tự polling, số lượt đọc tăng theo số trình duyệt. Nên gom đọc tại backend, chỉ xác nhận khi thao tác hoặc dùng sự kiện để giảm lượt gọi. Hai thiết bị bốn kênh là hai thiết bị vật lý; số bàn không trực tiếp bằng số thiết bị.

Theo tài liệu IoT Core đã đối chiếu: Trial có khoảng 26.000 API/tháng và 68.000 message/tháng, một data center, tối đa 50 thiết bị và 10 thiết bị điều khiển. Các số API/message là tham chiếu theo phân bổ tài nguyên trong tài liệu; cần đối chiếu hạn mức thực của subscription. Trial không cho vượt hạn mức: dịch vụ bị dừng tới kỳ cấp lại tháng sau. Trial chỉ dành cho phát triển/thử nghiệm; tài liệu cấm dùng thương mại. Quán do cá nhân sở hữu không tự động được miễn điều kiện này khi vận hành kinh doanh.

Với tài khoản còn Trial hợp lệ, dự toán phí API cho thử nghiệm trong hạn mức là 0 USD. Không thể cam kết dùng miễn phí lâu dài; cần xem ngày hết hạn tại My Subscriptions.

Để thương mại cần báo giá thuê bao IoT Core trả phí. Tài liệu công khai nêu đơn giá vượt hạn mức ngoài Trung Quốc của Flagship là 3,15 USD/triệu API và 1,24 USD/triệu message; đây KHÔNG phải mức thuê bao tối thiểu và không có nghĩa quán chỉ trả vài cent/tháng. Gói tài nguyên cơ bản đi kèm IoT Core, không bán riêng. Chưa có giá thuê bao thực tế của tài khoản nên chưa chốt được tổng tiền tháng/năm hoặc quy đổi VND. Chưa bao gồm thiết bị, máy chủ, thuế và chi phí triển khai.

Thao tác lấy giá: Cloud → Cloud Services → IoT Core → chọn Singapore → My Subscriptions để xem gói/ngày hết hạn; mở Subscribe to Resource Pack để xem lựa chọn và báo giá, dừng trước khi thanh toán. Khi thương mại nhiều cửa hàng cần hỏi Tuya gói phù hợp với số thiết bị, lượt API/message và cách cấp quyền từng cửa hàng.

Tự động token chỉ giải quyết vòng đời token; không tự gia hạn subscription, khôi phục Internet hoặc tự cập nhật Client Secret nếu chủ tài khoản xoay key. Trước thương mại cần kiểm tra phân quyền backend theo cửa hàng; endpoint hiện chỉ xác thực người dùng PocketBase.

## Tài liệu chính thức

- Chữ ký token và business API: https://developer.tuya.com/en/docs/iot/new-singnature?id=Kbw0q34cs2e5g
- Hạn mức, điều kiện Trial và phí: https://developer.tuya.com/en/docs/iot/membership-service?id=K9m8k45jwvg9j
- Trang dịch vụ/báo giá: https://www.tuya.com/vas/commodity/IOT_CORE_V2
- Mã lỗi: https://developer.tuya.com/en/docs/iot/error-code?id=K989ruxx88swc
