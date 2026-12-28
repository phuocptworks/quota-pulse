### Antigravity qua CLI chính thức `agy -p "/usage"`

Quota Pulse gọi trực tiếp `agy -p "/usage" --output-format json` trong Bubblewrap trên Linux. Lệnh đọc quota giữ nguyên hai cửa sổ 5 giờ và tuần. Chu kỳ 60, 120 và 180 giây là thời gian nghỉ giữa hai vòng thu thập. Khi tắt nguồn Antigravity, lượt thu thập kế tiếp bỏ qua CLI này.

### Cô lập và phục hồi

- **Cấu hình** — Tiến trình con nhìn thấy thư mục `~/.gemini/config` trống và làm việc trong thư mục tạm riêng. Cách này che cấu hình MCP và plugin trong đường dẫn đó trong lúc lấy quota. Ngày 25/12/2026, phép thử với `agy` 1.6.4 đặt một MCP stdio và một MCP HTTP giả trong cấu hình. Khi không che, CLI mở cả hai. Khi che như app, CLI không mở cái nào và vẫn trả đủ quota. Chưa kiểm tra MCP do tài khoản hoặc tổ chức quản lý từ máy chủ. Các phiên Anti khác giữ nguyên cấu hình. Bubblewrap dùng chung mạng và phần lớn hệ thống tệp với máy chủ nên không phải môi trường để chạy mã không tin cậy.
- **Phụ thuộc** — Gói Debian cần `bubblewrap` và quyền tạo namespace. Khi khởi tạo thất bại, adapter báo lỗi và không gọi CLI bên ngoài môi trường cô lập.
- **Tiến trình** — Mỗi lượt CLI có hạn 15 giây kể cả khi đóng stdout sớm. Mỗi luồng stdout và stderr có giới hạn 128 KiB. Adapter chỉ lưu kết quả đã phân tích hoặc loại lỗi, không lưu hai luồng thô.
- **Đồng thời** — Dưới thư mục cache của Quota Pulse, `antigravity/lock` và `antigravity/sample.json` phối hợp các tiến trình của cùng người dùng. Chỉ lượt đọc đã bắt đầu trước khi lấy xong mẫu mới được dùng chung kết quả thành công đó.
- **Cần xác minh** — Khi CLI báo rõ cần xác minh, adapter chờ 15 phút. Nếu tệp dấu phiên `~/.gemini/antigravity-unified-session` xuất hiện, biến mất hoặc đổi thời điểm sửa, vòng kế tiếp thử lại sớm và bỏ so sánh với mẫu từ trước lần thay đổi. Đây là tín hiệu gián tiếp, không xác định được danh tính tài khoản. Nếu tệp không có hoặc không đổi, adapter dựa vào thời gian chờ.
- **Lỗi tạm thời** — Với lỗi mạng nhận diện được hoặc 429, thời gian chờ bắt đầu ở 120 giây, tăng gấp đôi khi lặp lại, tối đa 30 phút. Mất Internet thường lộ ra dưới dạng Timeout, nên bốn Timeout liên tiếp đầu chỉ chờ 55 giây, các lần sau chờ 240 giây. Khi CLI treo sau khi đã báo 429 hoặc yêu cầu xác minh, adapter giữ đúng lý do đó thay vì ghi Timeout. Nếu có `Retry-After` dạng số giây lớn hơn, chờ theo giá trị đó tối đa 24 giờ. Thử lại ở vòng đầu tiên đủ điều kiện. Sau thành công, quay về chu kỳ đã chọn.

### Tệp và hợp đồng

| Tệp | Vai trò |
|---|---|
| `src/providers/antigravity.rs` | Tìm binary `agy` (`PATH` rồi fallback `~/.local/bin/agy`, `/usr/local/bin/agy`), gọi lệnh với timeout 15 giây, giới hạn stdout 128 KiB, parse JSON nhóm `Gemini Models` và gắn `quotaSource = "cli.usage"`. |
| `src/providers/antigravity/engine.rs` | Cô lập cấu hình, gộp lượt đọc đồng thời, giới hạn tiến trình, điều chỉnh thời gian thử lại. |
| `tests/antigravity_engine.rs` | Kiểm thử nguồn đã tắt và nhiều tiến trình đọc cùng lúc trong HOME tạm. |
| `src/activity/quota.rs` | Tính `burn quota` (`pp/giờ`) cho Antigravity khi hai mẫu liên tiếp cách nhau từ 1 giây đến hai lần chu kỳ cộng 60 giây cùng có `quotaSource = "cli.usage"`, cùng `providerLabel` và cùng `resetsAt` còn hiệu lực. |
| `tests/antigravity_cli_live.rs` | Bài kiểm tra live có chủ đích (mặc định `#[ignore]`). |

### Ranh giới an toàn và quy tắc parse

- **Không đụng token hay endpoint cloud:** Adapter không đọc OAuth token của Antigravity và không gọi trực tiếp API cloud Google; toàn bộ do CLI `agy` xử lý cục bộ.
- **Chọn đúng một nhóm `Gemini Models`:** Bỏ qua nhóm `Claude and GPT models`, từ chối nếu thiếu hoặc trùng nhóm/cửa sổ.
- **Giữ nguyên độ chính xác số thực và RFC3339:** `remaining_fraction` nằm trong `[0.0, 1.0]` được quy đổi sang `0.0..=100.0` giữ phần thập phân để tính tốc độ đốt quota; `0.0` là giá trị 0% hợp lệ. Mốc sentinel `1970-01-01T00:00:00Z` (khi cửa sổ chưa dùng hoặc chưa có countdown) được chuẩn hóa thành `resetsAt = null`.
- **Không giữ số cũ khi lỗi:** Nếu thiếu `agy`, lệnh timeout, thoát lỗi hoặc JSON sai định dạng, adapter trả `Provider::missing` với `stale = true`, `windows = []` và `quotaSource = null`.

### Dấu phiên và nhận diện lỗi

Snapshot lưu `antigravitySession` để chỉ dùng burn/trend khi hai mẫu có dấu phiên bằng nhau. Marker luôn thiếu được giữ thành `missing`; snapshot cũ chưa có trường này hoặc lỗi đọc marker bỏ mẫu trước một cách thận trọng. Tín hiệu này không phát hiện đổi tài khoản nếu marker giữ nguyên hay bị xoá rồi tạo lại giữa hai lần quan sát với cùng mtime.

Nhận diện 429 dựa vào dòng trạng thái HTTP/code hoặc trường lỗi JSON, không dựa vào chữ số trong quota như `0.429`. JSON quota hợp lệ vẫn được ưu tiên; Verify, rate và lỗi mạng rõ ràng được giữ khi parse thất bại. Bài `no_unsandboxed_fallback` dùng CLI giả hợp lệ, HOME có `.gemini/config`, đường dẫn sandbox không tồn tại và đối chứng gọi CLI giả trực tiếp.

### Kiểm thử mất mạng

`tests/outage_recovery.py` chạy binary thật ở chế độ `--watch` với CLI giả treo trong lúc mất mạng, trong HOME tạm. Bài thử đo khoảng cách giữa hai mẫu thành công sau khi trừ thời gian mất mạng, và yêu cầu không quá 150 giây khi mất mạng dưới 5 phút. Khi mất mạng lâu hơn, mẫu mới phải có trong 345 giây kể từ lúc có mạng lại.

### AppArmor trên Ubuntu 24.04

Gói cài `/etc/apparmor.d/quota-pulse` dưới dạng conffile cho hai đường dẫn `/usr/lib/quota-pulse/quota-pulse` và `/usr/lib/quota-pulse/mcp-resume-v1`. Profile `flags=(unconfined)` cấp `userns,` để `bubblewrap` kế thừa quyền tạo user namespace khi Ubuntu 24.04 bật `kernel.apparmor_restrict_unprivileged_userns=1`.

Hook `postinst` nạp profile khi AppArmor đang bật, trước khi cập nhật phiên desktop, kể cả cài mới. Lỗi nạp chỉ in cảnh báo; dấu `/etc/apparmor.d/disable/quota-pulse` của quản trị viên được tôn trọng. Purge dọn dấu disable, force-complain và local của riêng profile này.

Kiểm tra cú pháp bằng `apparmor_parser -Q -K packaging/apparmor/quota-pulse` trong mã nguồn; kiểm tra profile đang nạp bằng `sudo aa-status` và nhãn tiến trình bằng `cat /proc/<pid>/attr/current` (phải là `quota-pulse`). Trên runner sạch đã cài gói, chạy `python3 tests/installed_sandbox.py`; bài kiểm tra dùng HOME tạm và CLI giả, không gọi tài khoản thật. Thiếu AppArmor, restriction hoặc binary cài đặt đều là lỗi; bài kiểm tra không tự cài hay nạp profile.
