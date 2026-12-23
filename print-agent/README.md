# H2 Billiards Print Agent

Ứng dụng Windows chạy nền cho máy trạm in USB. Agent mở giao diện webapp để đăng nhập lần đầu, lưu phiên đăng nhập trong hồ sơ Electron và tự nhận hàng đợi `print_jobs` hiện có.

## Đóng gói

```powershell
npm run build:print-agent
```

File cài đặt được tạo trong `release/`. Sau khi cài, agent tự chạy cùng Windows và chỉ hiện biểu tượng ở khay hệ thống.
