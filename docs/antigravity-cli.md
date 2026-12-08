### Antigravity qua CLI chính thức `agy -p "/usage"`

Adapter đọc quota Antigravity bằng lệnh CLI chính thức `AGY_CLI_DISABLE_AUTO_UPDATE=true agy -p "/usage" --output-format json` (gọi trực tiếp không qua shell). Cách này tốn 0 token/quota, không tạo hội thoại mới, hoạt động cả khi app Antigravity đang đóng hoặc thu khay, và không cần bật `--remote-debugging-port=0` hay mở sẵn trang **Settings → Models**.

### Tệp và hợp đồng

| Tệp | Vai trò |
|---|---|
| `src/providers/antigravity.rs` | Tìm binary `agy` (`PATH` rồi fallback `~/.local/bin/agy`, `/usr/local/bin/agy`), gọi lệnh với timeout 15 giây, giới hạn stdout 128 KiB, parse JSON nhóm `Gemini Models` và gắn `quotaSource = "cli.usage"`. |
| `src/activity/quota.rs` | Tính `burn quota` (`pp/giờ`) cho Antigravity khi hai mẫu liên tiếp trong 1–180 giây cùng có `quotaSource = "cli.usage"`, cùng `providerLabel` và cùng `resetsAt` còn hiệu lực. |
| `tests/antigravity_cli_live.rs` | Bài kiểm tra live có chủ đích (mặc định `#[ignore]`). |

### Ranh giới an toàn và quy tắc parse

- **Không đụng token hay endpoint cloud:** Adapter không đọc OAuth token của Antigravity và không gọi trực tiếp API cloud Google; toàn bộ do CLI `agy` xử lý cục bộ.
- **Chọn đúng một nhóm `Gemini Models`:** Bỏ qua nhóm `Claude and GPT models`, từ chối nếu thiếu hoặc trùng nhóm/cửa sổ.
- **Giữ nguyên độ chính xác số thực và RFC3339:** `remaining_fraction` nằm trong `[0.0, 1.0]` được quy đổi sang `0.0..=100.0` giữ phần thập phân để tính tốc độ đốt quota; `0.0` là giá trị 0% hợp lệ. Mốc sentinel `1970-01-01T00:00:00Z` (khi cửa sổ chưa dùng hoặc chưa có countdown) được chuẩn hóa thành `resetsAt = null`.
- **Không giữ số cũ khi lỗi:** Nếu thiếu `agy`, lệnh timeout, thoát lỗi hoặc JSON sai định dạng, adapter trả `Provider::missing` với `stale = true`, `windows = []` và `quotaSource = null`.
