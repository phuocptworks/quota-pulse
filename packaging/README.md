### Vòng đời của Quota Pulse trên Ubuntu

Chạy `./packaging/deb.sh` từ thư mục gốc để build và đóng gói. Nếu đã build với `--release --features desktop,tauri/custom-protocol`, dùng `./packaging/deb.sh target/release/quota-pulse`. Chạy thử trong máy ảo hoặc phiên riêng trước khi phát hành.

### Khởi động lại

Menu **Restart Quota Pulse** gọi `/usr/bin/quota-pulse --restart-components` từ luồng riêng. Launcher nạp lại cấu hình systemd của người dùng, restart `quota-pulse.service` rồi thử tắt và bật lại riêng `quota-pulse@local` nếu đang hoạt động. Nút **Dock Widget** chỉ lưu thiết lập hiển thị, độc lập với trạng thái bật của GNOME.

Popup thay thế giữ trạng thái hiện hoặc ẩn và đợi tiến trình cũ nhả khóa tối đa 8 giây. Nếu giao diện treo đến mức không mở được menu, có thể chạy `quota-pulse --restart-components` để phục hồi phần nền và Dock. Lệnh này không tự đóng popup. Không có bước tự khởi động lại GNOME Shell.

### Tự phục hồi

`src/watchdog.rs` gửi tín hiệu cho systemd sau khi ghi snapshot thành công. Mốc chờ mẫu đầu tiên là 180 giây. Các mốc tiếp theo trùng với `max_snapshot_age_secs` trong `src/lib.rs`.

| Chu kỳ lấy mẫu | Thời hạn watchdog |
|---|---|
| 60 giây | 180 giây |
| 120 giây | 300 giây |
| 180 giây | 420 giây |

Mẫu mới báo lỗi riêng của provider vẫn là một lần ghi thành công. Khi tiến trình treo hoặc thoát do lỗi, systemd chờ 30 giây rồi khởi động lại, với giới hạn 5 lần khởi động trong 15 phút. Không tự bật lại dịch vụ do người dùng chủ động dừng. Xem tình trạng bằng `systemctl --user show quota-pulse.service -p WatchdogUSec -p WatchdogTimestamp -p NRestarts -p Result`.

### Cập nhật qua gói Debian

`deb.sh` chèn SHA-256 của binary đã strip, unit nền và các file JS, MJS, CSS, JSON vào `preinst`. Khi nâng cấp, hook so sánh với các file đang cài trước khi dpkg thay thế. Nó ghi tên nhóm thay đổi vào `/run/quota-pulse.pending`. Cài lần đầu giữ nguyên luồng cài đặt.

`postinst` xóa dấu tạm và yêu cầu systemd của từng phiên đồ họa đang chạy kích hoạt `quota-pulse-update@.service` một lần. Tài khoản người dùng thực hiện `--apply-update`. Nếu phiên không có user bus hoặc không liên lạc được với systemd, gói vẫn cài được và ứng dụng nhận file mới khi khởi động lại.

| Nhóm thay đổi | Xử lý |
|---|---|
| Binary dùng chung cho app và dịch vụ | Thử restart dịch vụ đang chạy và gửi lệnh qua socket cho popup đang mở. Popup cũ chưa hỗ trợ sẽ có thông báo yêu cầu Quit và mở lại. |
| Chỉ unit nền | Chỉ thử restart dịch vụ đang chạy. |
| Widget đang hoạt động có file thay đổi | Nhắc nạp lại Shell trên X11 hoặc đợi lần đăng nhập tiếp theo trên Wayland. |
| Chỉ tài liệu hoặc cài lại nội dung giống hệt | Không nhắc nạp lại, không restart. |

### Kiểm tra trước khi phát hành

Dùng `python3 tests/package_update.py` với đường dẫn gói mới. Có thể truyền thêm các gói cũ để đối chiếu những thành phần thay đổi khi nâng cấp. Bài thử tray cần `xvfb`, `xdotool`, `python3-dbus` và một session D-Bus riêng. Nó chạy popup thật nhưng mô phỏng lệnh điều khiển dịch vụ và GNOME.

```bash
deb=target/package/quota-pulse_0.1.6_amd64.deb
cargo test --locked --no-default-features
node tests/model.mjs
python3 tests/package_update.py "$deb"
dbus-run-session -- xvfb-run -a /usr/bin/python3 tests/restart_tray.py "$deb"
systemd-analyze --user verify packaging/quota-pulse*.service
```

### Bản thử

Đặt phiên bản `X.Y.Z-rc.N` trong `Cargo.toml`, `Cargo.lock` và `tauri.conf.json`. `deb.sh` đổi dấu `-` thành `~`, nên apt xếp `0.1.7~rc.1` trước `0.1.7` và bản chính thức nâng cấp được từ bản thử. Đổi về `X.Y.Z` trước khi đẩy tag phát hành.

### Đường dẫn hook của agent

`deb.sh` tạo liên kết cứng `/usr/lib/quota-pulse/agent-hook-v1` tới binary. Khi người dùng bật **Ưu tiên quota dư**, app ghi vào cấu hình Claude Code, Codex hoặc Antigravity một dòng `/bin/sh` chỉ chạy helper này khi nó thực thi được. Không ghi `/usr/bin/quota-pulse --hook` vì bản cũ sẽ mở popup khi gặp đối số lạ. Hạ cấp hoặc gỡ gói làm helper biến mất, mục còn sót trong cấu hình không làm gì. Gói không sửa cấu hình của agent khi cài hay gỡ. Đổi định dạng lệnh theo cách bản cũ không hiểu được thì thêm đường dẫn `agent-hook-v2`.

### Phụ thuộc 0.1.6

Lượt đọc quota Antigravity dùng `bubblewrap` để che cấu hình MCP và plugin, cần quyền tạo namespace Linux. Không có đường chạy CLI ngoài môi trường cô lập khi bước này thất bại.

### AppArmor trên Ubuntu 24.04

Gói cài `/etc/apparmor.d/quota-pulse` dưới dạng conffile cho ba đường dẫn `/usr/lib/quota-pulse/quota-pulse`, `/usr/lib/quota-pulse/mcp-resume-v1` và `/usr/lib/quota-pulse/agent-hook-v1`. Profile `flags=(unconfined)` cấp `userns,` để `bubblewrap` kế thừa quyền tạo user namespace khi Ubuntu 24.04 bật `kernel.apparmor_restrict_unprivileged_userns=1`.

Hook `postinst` nạp profile khi AppArmor đang bật, trước khi cập nhật phiên desktop, kể cả cài mới. Lỗi nạp chỉ in cảnh báo; dấu `/etc/apparmor.d/disable/quota-pulse` của quản trị viên được tôn trọng. Purge dọn dấu disable, force-complain và local của riêng profile này.

Kiểm tra cú pháp bằng `apparmor_parser -Q -K packaging/apparmor/quota-pulse` trong mã nguồn; kiểm tra profile đang nạp bằng `sudo aa-status` và nhãn tiến trình bằng `cat /proc/<pid>/attr/current` (phải là `quota-pulse`). Trên runner sạch đã cài gói, chạy `python3 tests/installed_sandbox.py`; bài kiểm tra dùng HOME tạm và CLI giả, không gọi tài khoản thật. Thiếu AppArmor, restriction hoặc binary cài đặt đều là lỗi; bài kiểm tra không tự cài hay nạp profile.
