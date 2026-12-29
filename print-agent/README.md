# H2 Billiards Print Agent

Ứng dụng Windows chạy nền cho máy trạm in USB. Agent mở giao diện webapp để đăng nhập lần đầu, lưu phiên đăng nhập trong hồ sơ Electron và tự nhận hàng đợi `print_jobs` hiện có.

## Đóng gói

```powershell
npm run build:print-agent
```

File cài đặt mặc định được tạo trong `release-new/`. Có thể đổi thư mục bằng `--config.directories.output=agent-release-ten-phien`.

## Cài đặt trên máy quầy

1. Cài driver máy in USB, chọn làm máy in mặc định của Windows, đặt khổ giấy 58 mm và in trang thử.
2. Chạy `H2-Billiards-Print-Agent-1.0.0.exe`. Bộ cài dành cho tài khoản Windows hiện tại.
3. Đăng nhập tài khoản `users` có `role = print_station`, đúng `store`, đã duyệt và không bị khóa.
4. Chờ trạng thái “Đang chờ lệnh in”. Đóng cửa sổ để thu về khay hệ thống; dùng menu “Mở trạm in” để mở lại hoặc “Thoát” để dừng agent.
5. Từ điện thoại gửi một hóa đơn đã thanh toán và kiểm tra bản in thực tế.

Agent tự khởi động ẩn khi đăng nhập Windows và tiếp tục nhận lệnh khi ẩn. Mở thủ công giữ cửa sổ hiện để kiểm tra trạng thái. Chỉ một bản agent được chạy trên cùng hồ sơ Windows.

Windows xác nhận nhận lệnh chưa bảo đảm giấy đã in thành công. Khi gặp lỗi hoặc hết thời gian chờ, kiểm tra máy in và hàng đợi Windows trước khi thử lại để tránh in trùng.

## Kiểm tra

```powershell
node --test scripts/print-agent.test.mjs scripts/print-bridge.test.mjs
```

Các kiểm tra mô phỏng bao gồm vòng đời Electron, từ chối nguồn gửi lệnh lạ, lệnh in chồng nhau và dọn tài nguyên sau lỗi. Vẫn cần kiểm tra điện thoại tới máy in nhiệt thật sau khi cài và đăng nhập.

## PocketBase

Bản cập nhật agent này không sửa hook, migration hoặc collection. Backend cần có Print Bridge và các migration trạm in/tồn kho đã triển khai từ trước. Tài khoản trạm in nằm trong `users`; `print_jobs` lưu hàng đợi. Không cần tạo collection mới cho bộ cài này.
