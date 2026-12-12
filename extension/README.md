### Dock Quota Pulse

Extension đọc snapshot riêng tại `$XDG_CACHE_HOME/quota-pulse/snapshot.json`, schemaVersion 1. Nhận provider từ app ID hoặc prefix terminal; bỏ title browser để tránh nhận nhầm trang tài liệu.

`model.mjs` giữ nhận diện, TTL, bố trí và định dạng Temp. `extension.js` quản lý actor GNOME, focus, monitor snapshot và kéo widget. Quota nằm trái, Temp phải; provider thứ ba là Antigravity. Khi không focus, actor chỉ còn vạch 120×4 px.

Lưu phía dock và provider gần nhất trong `$XDG_CONFIG_HOME/quota-pulse-dock/{side,provider}`. Focus hiệu lực ghi vào `$XDG_RUNTIME_DIR/quota-pulse-dock/current-provider`; file rỗng khi mất focus hoặc disable. Popup đọc focus qua command Tauri `focused_provider`; popup được nhận bằng app ID `local.quota.pulse` hoặc WM_CLASS `quota-pulse`, không dựa vào title. Trong phiên bình thường popup chỉ giữ focus hiệu lực ngay trước nó; sau browser thì tiếp tục thu gọn. Chỉ lần enable ngay trên popup thật mới khôi phục provider persistent. File được tạo riêng với quyền private, không chứa nội dung phiên.

Temp đọc `activity.tempMetrics`: cacheHitPercent, idleSeconds, coldRisk, tokensPerTurn, tokensPerHour, contextPercent, quotaBurnPerHour, sampleSeconds, quotaSampleSeconds và observedAt. Không suy trạng thái chạy từ mtime; missing hiện No data, snapshot quá 180 giây hoặc sai thời điểm bỏ quota và activity cũ. Không suy quota Anti từ log khi mất CDP.

Trên Ubuntu Dock ở đáy màn hình, ưu tiên vùng hiển thị của `dock.dash._background` rồi mới dùng `dock._box`. Trên GNOME 46, tọa độ và kích thước đã biến đổi của actor đã loại CSS margin. Nếu trừ margin thêm lần nữa, widget sẽ bị thấp và lệch tâm. Khi Dock tự ẩn, giữ vùng hiển thị hợp lệ gần nhất trên cùng màn hình.

Để kiểm tra căn dọc, thử icon 32, 40, 48, 56 và 64 px trong phiên GNOME thử nghiệm. So sánh mép trên và dưới của hai widget với viền nền Dock, bỏ qua bóng đổ. Khi đủ chỗ cho nội dung, mỗi mép được lệch tối đa 1 px. Sau khi cập nhật extension, cần phiên GNOME Shell đã nạp mã mới để kiểm tra.

Chạy `node tests/model.mjs` từ root project. Không enable extension vào desktop đang chạy; staging và bật thật thuộc bước nghiệm thu riêng.
