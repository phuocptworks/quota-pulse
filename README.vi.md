![Quota Pulse: thấy trước lúc hết quota AI. Ứng dụng báo Codex có thể hết quota trước giờ cấp lại 1 giờ 40 phút.](docs/assets/hero-vi.png)

# Quota Pulse

<p align="center">
  <a href="README.md">English</a> · <strong>Tiếng Việt</strong>
</p>

Ứng dụng theo dõi hạn mức AI, tốc độ dùng token và phiên agent cho **Ubuntu 24.04 (GNOME 46)**, viết bằng Rust, Tauri 2 và GNOME Shell extension.

Quota Pulse nằm cạnh Ubuntu Dock, theo dõi **Codex**, **Claude** và **Antigravity** để xem nhanh quota còn lại, nhịp tiêu thụ, độ ấm cache và các phiên đang chạy mà không cần mở terminal.

![Dock Widgets trên GNOME với quota và giờ cấp lại của Codex, Claude, Antigravity bên trái, phiên đặt vé và mức dùng token bên phải](docs/screenshots/dock-vi.png)

![Tổng quan có token hôm nay và lịch sử tiêu hao ở trên, hạn mức phiên và tuần của ba nguồn ở dưới. Codex có thể hết quota trước giờ cấp lại 1 giờ 40 phút.](docs/screenshots/overview-vi.png)

*Tất cả ảnh minh họa đều dùng dữ liệu giả lập.*

## Quota Pulse giúp gì cho bạn

- **Biết ngay agent nào còn dùng được.** Quota phiên và tuần của cả ba agent nằm trên Dock, kèm giờ cấp lại.
- **Biết trước khi hết quota.** Dự báo so nhịp dùng hiện tại với giờ cấp lại, rồi báo qua desktop hoặc Telegram.
- **Bớt bỏ phí quota tuần.** Tổng quan cho thấy phần sắp hết hạn, và có thể thêm hook để agent biết AI nào còn dư.
- **Chuyển việc giữa các AI.** Bàn giao biến một phiên thành bản tóm tắt để bạn xem lại rồi dán vào chat khác.
- **Dữ liệu ở trên máy bạn.** Không cần tài khoản, không thu thập dữ liệu sử dụng. Xem [những gì ứng dụng đọc](#nguồn-dữ-liệu-bảo-mật--quyền-riêng-tư).

---

## Cài đặt trên Ubuntu 24.04 amd64 (GNOME 46)

> Nhánh `main` và hướng dẫn này mô tả bản **0.1.7**, hiện còn là bản thử. Gói phát hành mới nhất là **0.1.6**, nên một số tính năng và ảnh ở đây mới hơn gói tải bên dưới. Xem [thay đổi trong 0.1.7](docs/releases/v0.1.7.md).

[Quota Pulse 0.1.6](https://github.com/phuocptworks/quota-pulse/releases/tag/v0.1.6) cô lập lượt đọc quota Antigravity khỏi cấu hình MCP và plugin của bạn, thêm phụ thuộc `bubblewrap`, phục hồi nhanh hơn sau mất Internet và xử lý rõ hơn HTTP 429 cùng yêu cầu xác minh tài khoản.

Tải [quota-pulse_0.1.6_amd64.deb](https://github.com/phuocptworks/quota-pulse/releases/download/v0.1.6/quota-pulse_0.1.6_amd64.deb) và [SHA256SUMS.txt](https://github.com/phuocptworks/quota-pulse/releases/download/v0.1.6/SHA256SUMS.txt) vào cùng một thư mục trống. Mở Terminal tại đó và chọn hướng dẫn phù hợp bên dưới. Nếu kiểm tra SHA256 thất bại, lệnh sẽ dừng trước khi cài. Hãy tải lại cả hai tệp rồi thử lại.

### Nâng cấp từ bất kỳ phiên bản cũ nào hoặc cài lần đầu

1. Kiểm tra gói, cài đặt rồi xem loại phiên GNOME.

   ```bash
   sha256sum -c SHA256SUMS.txt && sudo apt install ./quota-pulse_0.1.6_amd64.deb
   echo "$XDG_SESSION_TYPE"
   ```

2. Gói `.deb` đã có sẵn tiện ích GNOME của Quota Pulse. Để GNOME nạp tiện ích, làm theo hướng dẫn cho loại phiên của bạn. Khi nâng cấp từ 0.1.5, bạn có thể bỏ qua việc nạp lại GNOME Shell.
   - **`wayland`** — Lưu công việc, đăng xuất rồi đăng nhập lại khi thuận tiện. Trong lúc chờ, bạn vẫn dùng được cửa sổ Quota Pulse.
   - **`x11`** — Nhấn `Alt+F2`, gõ `r` rồi nhấn `Enter`.

3. Mở **Quota Pulse** từ danh sách ứng dụng để khởi động dịch vụ nền và chọn có thiết lập widget hay không. Chọn dịch vụ trong **Settings** rồi đăng nhập công cụ tương ứng.
   - **Codex** — Codex CLI
   - **Claude** — [Claude Desktop](#dùng-claude-desktop-trên-linux) hoặc Claude Code
   - **Antigravity** — Antigravity CLI (`agy`)

### Nâng cấp từ 0.1.0 đến 0.1.3

- **Đã cài bằng gói `.deb`** — Làm theo bước 1 và 2 trong mục [Cài đặt trên Ubuntu 24.04 amd64 (GNOME 46)](#cài-đặt-trên-ubuntu-2404-amd64-gnome-46). Thiết lập cá nhân được giữ nguyên. Chỉ cần nạp lại GNOME Shell khi cài lần đầu hoặc nâng cấp từ 0.1.4 trở xuống; nâng cấp từ 0.1.5 có thể bỏ qua.
- **Đã tự build bản 0.1.0 vào `~/.local/`** — Gỡ bản cài thủ công trước để tránh xung đột với các tệp của gói `.deb` trong `/usr/`.

  ```bash
  gnome-extensions disable quota-pulse@local || true
  systemctl --user disable --now quota-pulse.service || true
  rm -rf ~/.local/share/gnome-shell/extensions/quota-pulse@local ~/.local/bin/quota-pulse
  ```

  Sau đó làm theo cả ba bước trong mục [Cài đặt trên Ubuntu 24.04 amd64 (GNOME 46)](#cài-đặt-trên-ubuntu-2404-amd64-gnome-46).

---

## Khắc phục sự cố

Nếu sau bước 3 vẫn chưa thấy widget, kiểm tra **Dock Widget: On** trong menu khay và xem **Quota Pulse** đã bật trong ứng dụng **Extensions** chưa. Có thể kiểm tra nhanh bằng Terminal:

```bash
gnome-extensions enable quota-pulse@local
gnome-extensions info quota-pulse@local
systemctl --user is-active quota-pulse.service
```

Khi hoạt động bình thường, extension có trạng thái `ACTIVE` và dịch vụ trả về `active`.

Nếu popup bị đơ, chọn **Restart Quota Pulse** trong menu khay. Xem thêm [packaging/README.md](packaging/README.md) và [ghi chú phát hành 0.1.6](https://github.com/phuocptworks/quota-pulse/releases/tag/v0.1.6). Dịch vụ nền (`quota-pulse.service`) tự khôi phục nếu ngừng ghi dữ liệu mới, nên không cần khởi động lại GNOME Shell chỉ để xử lý lỗi popup.

---

## Tính năng

### Tổng quan và cài đặt

| Vị trí | Cách dùng |
|---|---|
| **Tổng quan** | Đường biểu diễn xuất hiện từ 3 mẫu trong 30 phút gần nhất. Dự báo cần ít nhất 5 phút và 2 lần giảm trong cùng chu kỳ, có giờ cấp lại. Khi đổi nguồn hoặc dữ liệu bị gián đoạn lâu, app lấy mẫu lại. |
| **Biểu đồ quota tuần** | Trong **Quota → Tuần**, xem lịch sử quota tuần tới 30 ngày, đánh dấu các lần cấp lại đúng hạn hoặc sớm và liệt kê nguồn đang dư quota tuần. Đổi tài khoản cũng có thể hiện như cấp lại sớm. |
| **Gợi ý AI** | Mở gợi ý trên Tổng quan. Cần bật ít nhất hai nguồn và tất cả nguồn đang bật đều có số liệu phiên và tuần còn hiệu lực. App loại các AI chạm ngưỡng quota thấp hoặc dự kiến hết sớm. Với mỗi AI còn lại, app lấy phần trăm nhỏ hơn giữa phiên và tuần rồi gợi ý AI có số này cao nhất. App không tự chuyển AI. |
| **Riêng tư** | Ẩn chi tiết phiên. Trong Bàn giao, chọn **Chỉ hiện bản bàn giao** để xem tạm thời. Nội dung sẽ tự ẩn khi cửa sổ mất tiêu điểm. |
| **Cài đặt → Chung** | Chọn mật độ Tự động, Đầy đủ, Thu gọn hoặc Tối giản. Thu gọn hiện giờ reset cạnh 5H/WK rồi ẩn giờ khi thiếu chỗ; phần trăm trên Dock là số nguyên. Khi thiếu chỗ, widget tự giảm chi tiết. Tối giản hiện hạn mức còn ít nhất. Chọn màn hình chính, theo cửa sổ hoặc số màn hình. Có thể bật đồng bộ nền Dock và tắt xem nhanh khi rê chuột. **Ưu tiên quota dư** cho agent biết AI nào còn nhiều quota tuần sắp hết hạn, xem [Ưu tiên quota dư](#ưu-tiên-quota-dư). Khi bật, Tổng quan còn hiện quota được mở gần giờ reset do mức dự trữ giảm dần về 3% trong giờ cuối của phiên hoặc 24 giờ cuối của tuần, với điều kiện quota tuần cho phép mới mở phiên. |
| **Cài đặt → Cảnh báo** | Bật **Agent trả lời xong** để nhận tên AI và số phiên vừa xong lượt trên các kênh desktop và Telegram đang bật. Mặc định tắt. App kiểm tra trong 10 phiên gần nhất theo chu kỳ làm mới, bỏ qua lúc đang trong lịch yên lặng, và cần dấu hiệu kết thúc lượt trong log. |

### Ưu tiên quota dư

Quota tuần chưa dùng sẽ mất khi tới giờ cấp lại. Bật công tắc này thì Claude Code, Codex và Antigravity biết AI nào còn nhiều quota tuần sắp hết hạn, để bạn giao việc lớn cho AI đó trước. App không tự đổi hay tự mở AI.

Công tắc nằm trong **Cài đặt → Chung**, mặc định tắt. Công tắc chỉ hiện khi máy có thư mục cấu hình của ít nhất một trong ba AI trên.

Khi bật, bạn chọn AI rồi bấm **Thêm hook**. App ghi thêm một lệnh (hook) vào các file dưới đây và giữ nguyên thiết lập khác:

| Agent | File |
|---|---|
| Claude Code | `~/.claude/settings.json` (hoặc trong `$CLAUDE_CONFIG_DIR`) |
| Codex | `~/.codex/hooks.json` (hoặc trong `$CODEX_HOME`) |
| Antigravity | `~/.gemini/config/hooks.json` |

Trước mỗi lần sửa, app chép bản gốc vào `~/.local/share/quota-pulse/hook-backups/` và giữ một bản mới nhất cho mỗi AI. Hook chạy trên máy, không gọi mạng và không lưu tin nhắn của bạn. Trong một phiên chat, hook chỉ nhắc lại khi quota thay đổi nhiều hoặc sau một giờ.

**Codex** chỉ chạy hook sau khi bạn duyệt: mở Codex, gõ `/hooks` rồi duyệt hook của Quota Pulse.

Trước khi gỡ app, hãy tắt công tắc để xóa các lệnh đã thêm. Nếu quên, lệnh còn sót sẽ không làm gì.

Nếu có `~/.claude/hooks/quota_priority.py`, app dùng hook đó: công tắc chỉ bật tắt file `~/.config/quota-anchor/priority.disabled` và có tác dụng từ lượt kế tiếp.

### Cảnh báo & dự báo quota

Chỉnh trong **Settings → Alerts**. Khi `quota-pulse.service` đang chạy, cảnh báo vẫn hoạt động kể cả lúc đóng popup. Muốn tự chạy khi đăng nhập thì bật tùy chọn khởi động cùng hệ thống trong **General**.

| Tùy chọn | Cách hoạt động |
|---|---|
| Desktop, Telegram & màu Dock | Bật tắt riêng từng kênh (Telegram mặc định tắt). Nút **Test** gửi thử được cả khi đang trong lịch yên lặng. |
| Cảnh báo theo ngưỡng | Mặc định báo ở **20%** (thấp), **5%** (nguy cấp) và **0%** (hết). Chọn theo dõi Phiên hoặc Tuần riêng cho Codex, Claude và Antigravity. |
| Dự báo hết quota | Ước lượng lúc hết quota và mức cần giảm tốc dựa trên tối đa 30 phút dùng gần nhất. Cần có giờ reset, ít nhất 5 phút dữ liệu cùng kỳ và hai lần giảm quota. |
| Dư quota tuần | Mặc định tắt. Báo một lần mỗi chu kỳ trên mỗi kênh khi một nguồn còn dư nhiều quota tuần sắp đến hạn cấp lại. |
| Lịch yên lặng | Mặc định tắt. Một công tắc chung cho cả hai kênh, sau đó chọn chế độ cho từng thứ: **Không im**, **Theo giờ** (giờ bắt đầu và kết thúc riêng) hoặc **Cả ngày**. Tính theo giờ máy. Khoảng qua đêm thuộc về ngày bắt đầu, nên thứ Hai 19:00 đến 09:00 kết thúc vào sáng thứ Ba. Sau một ngày **Cả ngày**, ngày có khoảng qua đêm cũng im từ 00:00 đến giờ kết thúc của nó. **Chép sang ngày khác** áp chế độ và giờ của một ngày cho các ngày được chọn. Cấu hình từ 0.1.7-rc.3 trở về trước được chuyển thành đúng các khoảng im như cũ và chỉ ghi lại khi bạn lưu. |
| Tổng hợp ngày | Mặc định tắt. Gửi mỗi ngày một lần vào giờ đã chọn và bỏ qua khi đang yên lặng. Hết yên lặng chỉ gửi những cảnh báo còn hiệu lực. |
| Lịch sử | **Settings → History** lưu 50 lượt gửi gần nhất, gồm cả tin thử và lỗi. |

Mỗi kênh chỉ báo một lần cho từng mức tăng dần trong một chu kỳ. Nếu gửi lỗi, hệ thống thử lại sau 30 phút khi cảnh báo còn đúng; mức nặng hơn được gửi ngay nếu không đang yên lặng. App cũng báo khi quota vừa được cấp lại.

Để nối Telegram, vào **Settings → Alerts → Manage Telegram bot**, nhập bot token và Chat ID cuộc trò chuyện riêng rồi bấm **Connect**. App kiểm tra đúng chat riêng, lưu token vào **GNOME Keyring** và bật Telegram. Nút **Check connection** kiểm tra kết nối mà không gửi tin, còn **Forget bot** xóa liên kết của Quota Pulse.

Tin báo quota qua Telegram chỉ chứa tên dịch vụ, loại hạn mức, phần trăm và giờ dự báo/cấp lại. Prompt, lệnh, tên phiên hay đường dẫn dự án không bao giờ được gửi đi. Cấu hình thường lưu ở `~/.config/quota-pulse/alerts.json`, lịch sử lưu ở `~/.local/state/quota-pulse/alerts.json`.

### Dock Widgets

Widget tự căn theo cả 4 cạnh Dock. Với Dock trên/dưới, hai khung Quota và Activity nằm cạnh nhau; giữ `Ctrl` kéo một khung sang đầu kia để đổi chỗ. Với Dock trái/phải, kể cả Dock mặc định của Ubuntu, chọn chỗ hiện quota trong **Cài đặt**: **Thanh trên** (mặc định) hiện một số cho mỗi nguồn ghim trên thanh GNOME, **Thanh dưới** hiện một thanh gồm vòng quota, giờ cấp lại và phiên đang chạy, còn **Trong Dock** đặt các vòng quota vào khoảng trống lớn nhất của Dock trên màn hình đã chọn. Vòng trượt và tự ẩn cùng Dock. Hết chỗ thì toàn bộ agent chuyển lên thanh trên, chỉ quay lại khi còn dư thêm 24 px (nhân theo HiDPI). Nếu màn hình đã chọn không có Dock trái/phải, lựa chọn này dùng thanh trên. Chưa chọn giá trị vẫn hiểu là **Thanh trên**.

Trong Dock, vòng ngoài là phiên 5 giờ, vòng trong là tuần. Số nguyên không có dấu phần trăm là hạn mức còn ít nhất, có thêm `W` khi đó là tuần (`WK` trên thanh GNOME). Cả vòng và số theo lựa chọn **Còn/Đã dùng**. Màu riêng nhận diện agent, chấm xanh báo đang chạy, cảnh báo quota luôn kèm `▲` hoặc `!`. Thiếu dữ liệu tuần thì ẩn vòng trong; dữ liệu cũ hoặc thiếu hiện rãnh trống và `—`. Bấm vòng hoặc Enter/Space để bật/tắt cửa sổ app; rê chuột để xem giờ cấp lại và dự báo nếu đã bật xem nhanh. Không kéo vòng và không hiện tên phiên.

- **Quota** hiện phần trăm đã dùng hoặc còn lại và thời điểm cấp lại khi đủ chỗ.
- **Agent Activity** hiện phiên đang chạy, provider và trạng thái.
- **Temp** theo dõi độ ấm cache, context và Burn.

Chọn Graphite Apricot (mặc định), Apricot Warm hoặc Graphite Blue trong **Cài đặt**. [Dock Widgets](extension/README.md)

### Cửa sổ ứng dụng · Compact (560 px) / Full View (854 px)

<details>
<summary>Xem giao diện thu gọn (560 px)</summary>

<img src="docs/screenshots/compact-vi.png" width="560" alt="Tổng quan thu gọn có biểu đồ token ở đầu trang, một thẻ cho mỗi nguồn, hạn mức phiên và tuần cạnh nhau, kèm dòng thời gian phiên" />

</details>

- **Tổng quan** gom cả ba nguồn vào một màn hình, quota phiên và tuần cạnh nhau, kèm giờ cấp lại và dự báo. Bấm vào thẻ để xem Burn, Safe Burn, xu hướng 30 phút và cache. Biểu đồ token 1D/7D và lịch sử tiêu hao luôn mở ở đầu trang.
- **Cài đặt → Chia sẻ** cho phép chọn một hoặc tất cả nguồn, tin nhắn hoặc JSON và dự báo nếu có. Kiểm tra bản xem trước rồi sao chép vào Chat, Work hoặc Cowork. Bản sao dùng UTC. Nếu dữ liệu cũ, chọn riêng nguồn còn mới hoặc chờ cập nhật.
- **Bàn giao** giữ bản nháp khi đổi tab. Bật riêng tư sẽ xoá bản nháp khỏi popup. Hãy lưu trước nếu cần.
- **Activity:** Top 10 phiên gần nhất trong 6 giờ qua từ Codex, Claude, Antigravity Desktop và Antigravity (Orca), đọc tail giới hạn 128 KiB kèm cache `(len, mtime)`, kiểm tra tiến trình qua `/proc`, gom subagent và nút ẩn/hiện preview prompt (`Show prompt preview`).
- **Reports:** Tổng hợp token và cache từ log nội bộ theo khoảng 1 đến 366 ngày (mặc định 7 ngày gần nhất), dùng chung logic với `quota-pulse report`.
- **Nền sáng và nền tối:** Nút mặt trời hoặc mặt trăng trên thanh đầu đổi giữa nền sáng và nền tối. **Cài đặt → Chung → Ngôn ngữ và giao diện** còn có lựa chọn **Hệ thống** và hiện chế độ đang chọn ngay trên dòng tiêu đề.
- **Settings:** Đổi **English / Tiếng Việt** ngay lập tức, chọn theme, kiểu hiển thị, hành vi khi mất focus (`pinned` mặc định giữ Codex + Claude), ngưỡng cảnh báo & cache (`5m / 75% / 40% / 80% / 20%` mặc định + Reset), chu kỳ làm mới và khởi động cùng hệ thống (`systemd --user`).

![Báo cáo hiển thị lượng token trong 6 giờ và tổng mức dùng 7 ngày theo từng nguồn.](docs/screenshots/reports-vi.png)

### Khay hệ thống & Launcher

Bấm Đóng (`×`) hoặc Thu nhỏ (`—`) đều thu gọn popup xuống khay Ubuntu AppIndicator (`Show / Hide Popup`, `Dock Widget: On / Off`, `Quit`). Mở **Quota Pulse** từ menu ứng dụng sẽ tự bật `quota-pulse.service`, mở popup và hỏi ý kiến bạn trước khi thiết lập tiện ích.

---

## Cho agent đọc quota

Agent có quyền chạy lệnh cục bộ có thể gọi `quota-pulse --agent` trước một lô việc lớn và sau mỗi mốc. Lệnh chỉ đọc dữ liệu nền, không gọi API hay xuất hội thoại. Agent không có quyền chạy lệnh dùng bản sao từ **Chia sẻ quota**.

JSON phiên bản 1 trả về `quotas` cho nguồn đang bật và đủ dữ liệu, cùng `unavailable` cho nguồn thiếu hoặc cũ. Mỗi nguồn có `sampledAt` và hai kỳ trong `windows`. `percentRemaining` bằng 0 nghĩa là hết. `resetsAt` có thể là null. `estimatedDepletionAt` chỉ xuất hiện khi dự báo hết trước lần cấp lại. Thiếu dự báo không bảo đảm còn đủ quota. Kiểm tra tài khoản đích vì Chat và công cụ lập trình có thể dùng hạn mức khác nhau.

### Kết nối MCP

Đăng ký `/usr/bin/quota-pulse --mcp` với client hỗ trợ stdio. Gọi `get_quota` với `{}` hoặc `{"provider":"claude"}`. Agent có thể kiểm tra trước việc dài và tại từng mốc. Client quyết định khi nào gọi và có thể đưa kết quả vào ngữ cảnh mô hình. Xem [cấu hình và ý nghĩa trạng thái](src/mcp.md).

## Tiếp tục trong chat khác

Mở **Bàn giao** hoặc **Hoạt động → Bàn giao** và chọn nơi tiếp tục. Rà lại bản xem trước, sao chép rồi dán vào chat mới. **Tạo bàn giao** mở ghi chú trống. Chọn **Chỉ hiện bản bàn giao** nếu đang ẩn chi tiết phiên.

![Bản bàn giao trang đặt vé với tiến độ, bước kiểm tra trên điện thoại và tùy chọn đính kèm quota.](docs/screenshots/handoff-vi.png)

- **Antigravity trên máy này** dùng ID nếu có duy nhất một phiên phù hợp, công cụ agy-dart đã đăng ký và mốc mới trong kho mặc định. Mốc tối đa sáu giờ tuổi và không chậm hơn hoạt động gần nhất quá năm phút. Chat mới cần kiểm tra quyền và dự án. Nếu thiếu quyền, chọn bản độc lập.
- **Đích khác** như ChatGPT Chat, Work, Claude Cowork hoặc nguồn Orca và phiên chưa xác minh dùng bản độc lập. Khi bật xem trước prompt, Quota Pulse kiểm tra metadata phiên gần đây và đọc tối đa 2 MiB cuối log Codex, Claude hoặc Antigravity đã chọn. Bản nháp trích yêu cầu, phản hồi, tên tệp và mã thoát của một số lệnh nếu có. Ứng dụng ghi riêng cập nhật tiến độ công khai của Codex là chưa xác minh khi chưa có phản hồi cuối. Cần xác minh lại quyết định và rủi ro trước đó. Ứng dụng không gọi AI. Có thể chỉnh sửa và nhập tệp văn bản hoặc Markdown (256 KiB, tổng 8.000 ký tự ghi chú) nếu không có log.
- **Lưu .md** ghi bản xem trước vào tệp riêng mới trong `~/.local/share/quota-pulse/handoffs/`. Xóa tệp khi dùng xong. Chọn bản độc lập trước khi lưu để chuyển máy. Chia sẻ tệp nguồn riêng nếu cần.
- **Kiểm tra tiếp nhận** đối chiếu mã chat mới trả về khi bản nháp còn mở. Mã khớp chưa chứng minh công việc đã tiếp tục. Hãy đối chiếu phản hồi. Ứng dụng luôn giữ nguyên phiên cũ.

Rà lại thông tin riêng tư và các chỉ dẫn trong trích đoạn hoặc ghi chú nhập vào. Bộ lọc có thể bỏ sót dữ liệu nhạy cảm. Lịch sử clipboard có thể giữ nội dung đã sao chép. Quota Pulse không tự gửi bản bàn giao.

## Nguồn dữ liệu, bảo mật & quyền riêng tư

| Provider | Nguồn lấy quota | Nguồn log hoạt động & báo cáo |
|---|---|---|
| **Codex** | Chạy `codex app-server` cục bộ (không trích xuất token) | Rollout JSONL và `session_index.jsonl` trong `~/.codex/` |
| **Claude** | Claude Code qua OAuth, dự phòng bằng lịch sử sử dụng của Claude Desktop | Session JSONL và `subagents/` trong `~/.claude/projects/` |
| **Antigravity** | Chỉ chạy CLI chính thức `agy -p "/usage" --output-format json` | Log trajectory/brain trong `~/.gemini/antigravity/brain`, `~/.gemini/antigravity-cli/brain` và `~/.config/orca/agy-sessions/*/brain` |

Quota Pulse không có tài khoản riêng hay telemetry. Khi có phiên Claude Code, ứng dụng dùng thông tin OAuth cục bộ trong `~/.claude/.credentials.json` (hoặc `$CLAUDE_CONFIG_DIR`) để hỏi `https://api.anthropic.com/api/oauth/usage`. Ứng dụng bỏ qua yêu cầu khi đã đến `expiresAt` và không tự làm mới phiên đăng nhập.

### Dùng Claude Desktop trên Linux

Chỉ cần đăng nhập Claude Desktop. Nếu Claude Code chưa cài, hết phiên, gặp lỗi hoặc đang chờ sau HTTP 429, Quota Pulse tìm mẫu gần nhất của tổ chức đang chọn trong Desktop. Dòng **DESKTOP · 14:25** trong popup cho biết giờ Desktop ghi số liệu. Để đối chiếu số liệu, mở **Settings → Usage** trong Claude Desktop. Mở lại Quota Pulse vẫn giữ lịch chờ của API.

Ứng dụng dùng trường `lastActiveOrgUuid` trong `config.json` để chọn mẫu từ `plan-usage-history.json` phiên bản 2 trong `$XDG_CONFIG_HOME/Claude` (mặc định `~/.config/Claude`). Định dạng nội bộ có thể thay đổi. Ứng dụng không dùng cookie của Desktop và không ghi mã tổ chức vào snapshot.

Desktop thường ghi mẫu cách nhau 15 phút. Quota Pulse chỉ dùng mẫu trong vòng 20 phút. Tệp này có phần trăm sử dụng, thiếu giờ cấp lại nên vẫn có cảnh báo theo ngưỡng nhưng không dự báo thời điểm cạn quota. Nếu không có mẫu phù hợp, dữ liệu API cũ tối đa 30 phút được đánh dấu là cũ và không kích hoạt cảnh báo.

### Antigravity và dữ liệu hoạt động

Với Antigravity, app chỉ gọi `AGY_CLI_DISABLE_AUTO_UPDATE=true agy -p "/usage" --output-format json`. Chạy được cả khi đóng app Antigravity, không đụng Google OAuth token, không gọi thẳng Google cloud và không gắn CDP debugger (xem [docs/antigravity-cli.md](docs/antigravity-cli.md)).

Giá trị thiếu giữ nguyên là `No data`, không ép thành `0%`, và dữ liệu cũ quá `refreshIntervalSec * 2 + 60` giây không được hiện như dữ liệu mới.

Giới hạn hiện tại:
- Kiểm tra tiến trình qua `/proc` lọc theo UID hiện tại và tên file chạy (`codex`, `claude`, `claude-desktop`, `agy`, `antigravity`), nên trạng thái sống của Codex và Antigravity tính **theo từng provider**. Với Claude Code, app đọc thêm `~/.claude/sessions/<pid>.json`, đối chiếu PID và giờ khởi động tiến trình để biết trạng thái **từng phiên**. Khi không có file này, app dùng lại cách kiểm tra theo provider.
- Duyệt thư mục giới hạn tối đa 20.000 file để tránh chậm máy.

---

## Gỡ cài đặt

```bash
gnome-extensions disable quota-pulse@local || true
systemctl --user disable --now quota-pulse.service || true
sudo apt remove -y quota-pulse
```

---

## Tự build & chạy kiểm thử từ source

Yêu cầu: Ubuntu 24.04 (`libgtk-3-dev`, `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `desktop-file-utils`), Rust và Node.js.

```bash
# Kiểm thử Rust (headless)
cargo test --locked --no-default-features -j 2

# Kiểm thử model GNOME extension & cú pháp JS
node tests/model.mjs
node tests/handoff.mjs
node --input-type=module --check < extension/extension.js
node --check extension/model.mjs
node --check ui/app.js
node --check ui/report.js

# Đóng gói binary và file .deb
./packaging/deb.sh
```

Lệnh CLI:

```bash
quota-pulse --mcp             # MCP cục bộ qua stdio
quota-pulse --agent           # JSON chỉ chứa quota, đọc từ bộ nhớ đệm
quota-pulse --snapshot        # In một snapshot JSON hiện tại
quota-pulse --watch           # Chạy vòng lặp nền
quota-pulse report            # In báo cáo 7 ngày gần nhất
```

---

## Cấu trúc & tài liệu

- `src/`: lõi Rust (`lib.rs`, `main.rs`, `providers/`, `activity/`, `reports/`).
- `ui/`: popup Tauri 2 (`index.html`, `style.css`, `app.js`, `report.js`).
- `extension/`: GNOME Shell 46 extension (`extension.js`, `model.mjs`, `stylesheet.css`, `metadata.json`).
- `packaging/`: script đóng gói `.deb` (`deb.sh`), launcher (`installed-launcher.sh`), `systemd --user` unit và `.desktop` entry.
- `icons/`: bộ icon PNG nền trong suốt (`32` đến `512px` + `icon.png`).
- Tài liệu kỹ thuật: [docs/provider-contract.md](docs/provider-contract.md), [docs/antigravity-cli.md](docs/antigravity-cli.md), [docs/temp-spec.md](docs/temp-spec.md), [docs/report-spec.md](docs/report-spec.md).

---

## Ghi nhận & giấy phép

- **Giấy phép:** [MIT](LICENSE)
- **Tham khảo ý tưởng (không gộp code bên thứ ba):**
  - Đọc tail file, cache `(len, mtime)` và gom subagent lấy cảm hứng từ [zioder/TaskbarQuota](https://github.com/zioder/TaskbarQuota) (MIT).
  - Bố cục báo cáo lấy cảm hứng từ `aqua5230/usage` (AGPL-3.0).
  - Cách gọi `agy -p "/usage" --output-format json` lấy cảm hứng từ `agy-dart`.
  - Ý tưởng theo dõi quota trên desktop lấy cảm hứng từ `OpenQuota`.
