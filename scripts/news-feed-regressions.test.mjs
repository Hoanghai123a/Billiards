import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hook = readFileSync(new URL("../pocketbase/pb_hooks/news_api.pb.js", import.meta.url), "utf8");
const migration = readFileSync(new URL("../pocketbase/pb_migrations/1794388000_news_feed.js", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/pages/index.tsx", import.meta.url), "utf8");
const account = readFileSync(new URL("../src/pages/account.tsx", import.meta.url), "utf8");
const avatarMigration = readFileSync(new URL("../pocketbase/pb_migrations/1794389000_user_avatar.js", import.meta.url), "utf8");
const realtimeMigration = readFileSync(new URL("../pocketbase/pb_migrations/1794389500_news_realtime_rules.js", import.meta.url), "utf8");

assert.match(hook, /String\(record\.get\("store"\)\) !== String\(store\)/, "Mọi bản ghi phải được giới hạn theo cửa hàng");
assert.doesNotMatch(hook, /^const news\w+\s*=/m, "Helper route phải ở global scope của PocketBase JSVM");
assert.match(hook, /^var newsAuth\s*=/m, "Helper route phải dùng var để PocketBase callback truy cập được");
assert.doesNotMatch(hook, /^routerAdd\([^\n]+, \(c\) =>/m, "Callback route không được phụ thuộc outer scope của PocketBase JSVM");
assert.match(hook, /new Function\("c", helpers/, "Callback route phải đóng gói helper thành hàm tự chứa");
assert.match(hook, /auth\.getBool\("news_blocked"\)/, "Backend phải chặn tương tác của tài khoản bị hạn chế");
assert.match(hook, /auth\.get\("role"\) !== "admin"/, "API kiểm duyệt phải kiểm tra vai trò admin");
assert.match(hook, /user\.get\("role"\) === "admin"/, "Không được chặn tài khoản admin");
assert.match(migration, /CREATE UNIQUE INDEX idx_news_reactions_post_user/, "Mỗi tài khoản chỉ được có một tim trên mỗi bài");
assert.match(migration, /name: "image"[^\n]*protected: true/, "Ảnh bài viết cần dùng token truy cập riêng");
assert.match(hook, /imageToken: record\.get\("image"\) \? auth\.newFileToken\(\)/, "Token ảnh phải được cấp từ bản ghi tài khoản đã xác thực");
assert.match(migration, /listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null/, "Collection bảng tin không được mở trực tiếp");
assert.match(page, /MAX_NEWS_IMAGE_SIZE = 1\.5 \* 1024 \* 1024/, "Ảnh bảng tin phải được nén về tối đa 1,5 MB");
assert.match(page, /canvas\.toBlob\(resolve, "image\/jpeg"/, "Ảnh bảng tin phải được nén bằng canvas trước khi tải lên");
assert.match(hook, /avatar: user\.get\("avatar"\)/, "API bảng tin phải trả ảnh đại diện tác giả");
assert.match(account, /context\.drawImage\(source,[\s\S]*512, 512\)/, "Ảnh đại diện phải được cắt vuông và thu về 512 px");
assert.match(account, /canvas\.toBlob\(resolve, "image\/jpeg", 0\.82\)/, "Ảnh đại diện phải được nén trước khi tải lên");
assert.match(avatarMigration, /avatar\.maxSize = 1024 \* 1024/, "PocketBase phải giới hạn avatar tối đa 1 MB");
assert.match(avatarMigration, /avatar\.mimeTypes = \["image\/jpeg", "image\/png", "image\/webp"\]/, "PocketBase chỉ nhận định dạng ảnh an toàn");
assert.match(realtimeMigration, /store = @request\.auth\.store/, "Realtime chỉ được đọc trong cùng cửa hàng");
assert.match(realtimeMigration, /status = "published"/, "Realtime không được lộ bài chưa duyệt");
assert.match(realtimeMigration, /post\.status = "published"/, "Bình luận và tim của bài chưa duyệt không được lộ");
assert.match(page, /pb\.collection\("news_posts"\)\.subscribe/, "Bảng tin phải theo dõi bài viết realtime");
assert.match(page, /pb\.collection\("news_reactions"\)\.subscribe/, "Bảng tin phải theo dõi tim realtime");
assert.match(page, /pb\.collection\("news_comments"\)\.subscribe/, "Bảng tin phải theo dõi bình luận realtime");
assert.match(page, /reactingPostIdsRef\.current\.has\(post\.id\)/, "Không được gửi toggle tim chồng nhau");
assert.match(page, /commentPostIdRef\.current === post\.id/, "Phản hồi bình luận cũ không được ghi vào popup mới");

console.log("news-feed regressions: ok");
