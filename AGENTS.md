# Quy tắc làm việc

- Trình bày tổng quan ngắn gọn trước, sau đó thực hiện từng bước và kiểm tra trước khi sang bước tiếp theo.
- Giữ giao diện đồng nhất, phù hợp mobile; ưu tiên popup riêng và trang riêng cho các nhóm chức năng.
- UI dùng tiếng Việt có dấu; kiểm tra tránh lỗi font và mã hóa.
- Khi sửa code liên quan backend, nêu rõ phần cần sửa hoặc triển khai ở PocketBase.

## Commit và push Git

- Khi được yêu cầu push, chủ động kiểm tra commit chưa push, staged diff và kích thước file trước khi đẩy.
- Loại các sản phẩm build có thể tạo lại khỏi commit: `dist/`, `www/`, `release/`, `release-*/`, `agent-release-*/`, `portable-output-*/` và bộ cài trong các thư mục này. Bổ sung `.gitignore` khi xuất hiện thư mục đầu ra mới.
- Với file build đã được Git theo dõi, dùng `git rm --cached` theo đường dẫn cụ thể để giữ nguyên file tại máy. `.gitignore` không tự loại file đã được theo dõi.
- Không loại file chỉ vì dung lượng lớn. Giữ mã nguồn, tài nguyên app sử dụng, cấu hình, lockfile, PocketBase hooks và migrations. Kiểm tra cách sử dụng trước khi loại JAR, SDK hoặc file nhị phân có thể cần lúc chạy app.
- Nếu commit chưa push chứa file build vượt giới hạn GitHub, giữ nhánh dự phòng cục bộ trước khi sửa commit. Không force-push hay sửa lịch sử đã công bố nếu chưa được người dùng yêu cầu.
- Giữ nguyên thay đổi ngoài phạm vi; nêu rõ phần chưa push. Kiểm tra remote sau khi push.

## CodeGraph

Nếu có `.codegraph/`, dùng CodeGraph trước khi tìm hoặc đọc mã nguồn để hiểu luồng xử lý. Nếu không có thì bỏ qua.
