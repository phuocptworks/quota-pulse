# MCP cho Quota Pulse

Quy trình khởi động nằm ở [main.rs](main.rs) và [launcher](../packaging/installed-launcher.sh). Chạy `/usr/bin/quota-pulse --mcp` qua stdio. Client quản lý vòng đời tiến trình, mỗi dòng là một thông điệp JSON-RPC tối đa 64 KiB. Không mở cổng mạng. Thoát khi client đóng stdin.

[Server](mcp.rs) hỗ trợ initialize, notifications/initialized, ping, tools/list và tools/call. Mỗi lần gọi `get_quota` đọc lại cấu hình và snapshot cục bộ qua [agent.rs](agent.rs). Chỉ xuất trường quota đã chọn. Không đưa lỗi thô, đường dẫn, tài khoản, tiêu đề hay prompt vào kết quả. Client có thể gửi kết quả cho mô hình mà người dùng chọn.

### Tự nạp sau khi nâng cấp

Gói .deb có hỗ trợ tự nạp đặt một liên kết cứng `mcp-resume-v1` cạnh file thực thi trong `/usr/lib/quota-pulse`. Sau khi khởi tạo, server chờ yêu cầu tiếp theo, xử lý hết dữ liệu đã đệm và chỉ chuyển sang file mới khi hai tên cùng trỏ tới một inode mới tương thích. Server dùng `exec` để giữ PID, stdin, stdout và truyền lại phiên bản giao thức đã thỏa thuận. Không cần tiến trình giám sát. Các bản hỗ trợ v1 phải giữ các phiên bản giao thức và hợp đồng công cụ cũ.

Nếu thiếu liên kết hoặc không thể thực thi file mới, server tiếp tục xử lý bằng bản hiện tại và thử lại khi có dữ liệu mới. Client vẫn giữ thông tin phiên bản và danh sách công cụ nhận lúc khởi tạo. Hãy kết nối lại nếu cần cập nhật các thông tin đó hoặc nếu tiến trình cũ có trước tính năng tự nạp.

Kiểm tra trên Linux có bubblewrap bằng `python3 tests/mcp_reload.py đường-dẫn-gói.deb`. Bài thử thay file trong thư mục riêng, kiểm tra PID và phản hồi sau hai lần thay liên tiếp.

### Đăng ký

Cài gói có hỗ trợ MCP và mở Quota Pulse để khởi động dịch vụ nền. Dùng lệnh tương ứng với client.

```sh
codex mcp add quota-pulse -- /usr/bin/quota-pulse --mcp
claude mcp add --scope user quota-pulse -- /usr/bin/quota-pulse --mcp
```

Với client hỗ trợ cấu hình JSON, thêm mục dưới đây vào `mcpServers`, giữ nguyên các mục hiện có. Mở phiên mới hoặc tải lại danh sách MCP. Khi gỡ, chỉ xóa mục `quota-pulse`.

```json
{"quota-pulse":{"command":"/usr/bin/quota-pulse","args":["--mcp"]}}
```

### Hợp đồng và kiểm tra

- **Đầu vào** gồm `{}` cho tất cả nguồn đang bật hoặc `{"provider":"codex"}` cho một nguồn. Hai giá trị còn lại là `claude` và `antigravity`.
- **Đầu ra** dùng cùng trường như `--agent`. Trạng thái ưu tiên lần lượt là `exhausted` khi có kỳ còn 0%, `at_risk` khi dự báo cạn trước giờ cấp lại, `low` khi chạm ngưỡng cài đặt và `above_threshold` trong trường hợp còn lại. Không suy diễn số việc có thể hoàn tất từ phần trăm.
- **Thiếu dữ liệu** nằm trong `unavailable`. Kiểm tra `systemctl --user is-active quota-pulse.service` và `quota-pulse --agent`. Cần đủ hai kỳ. Mẫu Desktop tối đa 20 phút, mẫu khác tối đa 8 phút. Claude khi ít hoạt động có thể lấy mẫu thưa hơn. Lệnh MCP không ép làm mới hay tự bàn giao.
- **Kiểm thử** chạy `cargo test --offline --locked --no-default-features` tại gốc repo. [Kiểm thử tiến trình](../tests/mcp.rs) thay snapshot trong HOME tạm giữa các lần gọi. Đối chiếu kết quả với CLI bằng MCP client sau khi cài.
