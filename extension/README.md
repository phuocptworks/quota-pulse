### Dock Quota Pulse

Extension đọc snapshot riêng tại `$XDG_CACHE_HOME/quota-pulse/snapshot.json`, schemaVersion 1. Nhận provider từ app ID hoặc prefix terminal; bỏ title browser để tránh nhận nhầm trang tài liệu.

`model.mjs` xử lý nhận diện, thời hạn dữ liệu, bố trí và nội dung. `extension.js` quản lý actor GNOME, focus, theo dõi snapshot và kéo widget. `quick.mjs` quản lý nút và menu trên thanh GNOME. `draw.mjs` vẽ thanh và vòng quota dùng chung. Mặc định Quota đứng trước Dock, Agent Activity và Temp đứng sau. Khi chọn chế độ thu gọn và không focus, widget chỉ còn vạch dày 4 px, dài tối đa 120 px dọc cạnh Dock.

Lưu phía dock và provider gần nhất trong `$XDG_CONFIG_HOME/quota-pulse-dock/{side,provider}`. Focus hiệu lực ghi vào `$XDG_RUNTIME_DIR/quota-pulse-dock/current-provider`; file chỉ có một dòng trắng khi mất focus hoặc disable. Popup đọc focus qua command Tauri `focused_provider`; popup được nhận bằng app ID `local.quota.pulse` hoặc WM_CLASS `quota-pulse`, không dựa vào title. Trong phiên bình thường popup chỉ giữ focus hiệu lực ngay trước nó; sau browser thì tiếp tục thu gọn. Chỉ lần enable ngay trên popup thật mới khôi phục provider persistent. File được tạo riêng với quyền private, không chứa nội dung phiên.

### Agent Activity và Temp

Agent Activity hiển thị tên phiên ở dòng trên. Dòng dưới hiển thị provider, trạng thái và vị trí của phiên trong tối đa 10 phiên gần đây của các provider được bật. Ví dụ, `Codex · WORKING · 1/10` là phiên đầu tiên trong 10 phiên. Widget ưu tiên phiên đang chạy được cập nhật gần nhất, sau đó đến phiên đang chờ, rồi phiên đầu danh sách. Nếu không có tên, producer dùng tên thư mục dự án khi có. Widget không lấy nội dung prompt làm tên.

Temp sử dụng dữ liệu của chính phiên được chọn. Dòng trên hiển thị tỷ lệ cache hit và CTX khi có dung lượng context. Mặc định COLD dưới 40%, MIXED từ 40% đến dưới 75%, WARM từ 75% đến dưới 95% và HOT từ 95%. Ngưỡng COLD và WARM theo cài đặt. Ngưỡng HOT bằng giá trị lớn hơn giữa 95% và ngưỡng WARM. Khi thời gian nghỉ vượt ngưỡng cấu hình, COLD-RISK cảnh báo nguy cơ mất cache.

BURN cộng token đầu vào (kể cả phần đã cache) và đầu ra của lượt ghi nhận gần nhất. Tốc độ theo giờ là ước tính từ các mẫu riêng biệt trong giờ gần nhất ở phần cuối log của phiên. Widget bỏ tốc độ nếu không có hai mốc khác nhau. Mức tiêu thụ quota theo tài khoản vẫn xem được trong popup. Khi thiếu dữ liệu, widget hiển thị dấu gạch ngang. Khi snapshot quá hai chu kỳ làm mới cộng 60 giây, cả hai nửa ngừng hiển thị dữ liệu cũ.

### Bố trí

Quota Pulse tự nhận Ubuntu Dock ở cả bốn cạnh màn hình đã chọn. `dockMonitor` mặc định là `primary`, có thể chọn `focus` theo cửa sổ hoặc số thứ tự màn hình từ 1. Khi mất màn hình đã chọn, widget về màn hình chính. Số thứ tự có thể thay đổi khi cắm lại màn hình.

`dockDensity` mặc định là `auto`. Widget đo chiều rộng tự nhiên của nội dung để chọn `full`, `compact-reset`, `compact` hoặc `minimal`. Tier `compact-reset` hiện `5H`/`WK` cùng thời gian reset trên một hàng; khi thiếu chỗ, `compact` bỏ thời gian reset. Hai tier này chỉ ghi số phần trăm, không ghi “còn”/“đã dùng”. Dock dùng phần trăm nguyên và cùng giá trị cho thanh quota, chỉ hiện 0%/100% khi quota thực sự chạm biên; xem nhanh vẫn giữ số thập phân. Hàng phiên luôn đứng trước hàng tuần và hai nhãn có cùng chiều rộng. Chế độ giờ của tuần thêm thứ (`T2`…`CN`), hoặc ngày/tháng khi còn hơn 6 ngày 23 giờ; reset đã qua được ẩn. Dữ liệu stale/error hiện như thiếu dữ liệu. Trong chế độ tối giản, số phần trăm lấy từ hạn mức còn ít nhất của mỗi AI. `syncDockTheme` dùng màu nền Dock với độ đục tối thiểu 78% để giữ độ tương phản. Khi không đọc được nền, widget dùng theme đã chọn trong popup.

`privacyMode` thay tên phiên bằng nhãn chung. `hoverPreview` mặc định bật, hiện phần trăm còn lại, giờ cấp lại và dự báo nếu có sau khi rê chuột lên Quota 350 ms. Dự báo lấy từ `activity.tempMetrics.quotaTrends` trong snapshot.

Với Dock trên hoặc dưới, hai khung nằm bên trái và bên phải. Giữ Ctrl và kéo một khung sang đầu kia để đổi chỗ; `quotaSide` lưu bên của khung Quota.

Trên một số máy có nhiều màn hình, Ubuntu Dock 90 có thể đặt Dock trên đè lên thanh GNOME. Khi bật widget, Quota Pulse đo phần chồng lên thanh và tạm tăng lề trên của `dock._slider` đúng phần thiếu. GNOME tính lại vùng dành cho cửa sổ. Nếu Dock đã chừa đủ chỗ, Quota Pulse giữ nguyên vị trí. Khi tắt widget, đổi màn hình hoặc đổi cạnh, phần lề bổ sung được gỡ bỏ.

#### Dock ở cạnh trái hoặc phải

`sideDock` chọn dạng hiển thị, áp dụng cho cả Dock cao hết màn hình lẫn Dock thu ngắn.

| Giá trị | Hiển thị |
|---|---|
| (không có khóa) | Người dùng chưa chọn, dùng mặc định của bản đang cài. Hiện là `top` |
| `top` | Nút trên thanh GNOME hiện vòng nhỏ và một số cho mỗi nguồn. Chỉ có ở màn hình chính, kể cả khi `dockMonitor` là màn hình khác |
| `bottom` | Một thanh giữa cạnh dưới. Thiếu chỗ thì bỏ lần lượt hoạt động phiên, hạn mức thứ hai, tên và giờ cấp lại |
| `dock` | Vòng quota trong khoảng trống của Dock ở màn hình `dockMonitor`. Trượt và tự ẩn cùng Dock; hết chỗ hoặc không có Dock trái/phải trên màn hình đã chọn thì dùng `top` |

- **Con số** là hạn mức còn ít nhất, bằng nhau thì lấy phiên 5 giờ. Thanh GNOME thêm `WK` khi đó là hạn mức tuần. Trong Dock, vòng ngoài là phiên 5 giờ, vòng trong là tuần; số nguyên không có dấu `%`, mã `CDX`, `CLD`, `AGY` thêm ` W` khi số thuộc tuần. Khi mã đã ẩn, `W` nhỏ vẫn đánh dấu số tuần. Vòng và số theo lựa chọn Còn/Đã dùng. Thiếu tuần thì ẩn vòng trong; dữ liệu cũ hoặc thiếu hiện rãnh trống và `—`; 0% không vẽ cung.
- **Nguồn hiện ra** là các nguồn ghim, không đổi theo app đang mở. Riêng chế độ `last` hiện nguồn dùng gần nhất nên đổi theo app AI vừa mở. Chế độ `collapse` chỉ hiện khi đang dùng app AI, còn lại là biểu tượng (`top`) hoặc vạch 4 px (`bottom`).
- **Màu** của vòng và mã nhận diện agent; chấm xanh báo đang chạy. Trạng thái quota lấy từ `quotaState`, dùng chung cho ba dạng và menu: đỏ `!` khi chạm ngưỡng nguy cấp, vàng `▲` khi chạm ngưỡng thấp hoặc dự báo hết trước giờ cấp lại. Luôn có dấu đi cùng màu cảnh báo, theo cài đặt “Dock” và “Dự báo hết trước hạn” trong Cảnh báo.
- **Tương tác trong Dock:** bấm vòng hoặc Enter/Space để bật/tắt cửa sổ ứng dụng, không kéo. `hoverPreview` hiện xem nhanh bên cạnh Dock. Tên đọc qua `spokenQuota` nêu agent, hạn mức, Còn/Đã dùng và trạng thái chạy; không chứa tên phiên.
- **Không áp dụng:** `splitDock`, `quotaSide`, `rightWidgetMode` và Ctrl kéo. `dockDensity` chỉ dùng cho `bottom`; `hoverPreview` và `dockMonitor` dùng cho `bottom` và `dock`. Tắt `showDockWidget` thì ẩn số quota, nút và menu thanh GNOME vẫn còn.

`dockRingGeometry` trong `model.mjs` là nơi duy nhất tính bố trí vòng. Đầu vào là các hộp `{x1, y1, x2, y2}` cùng hệ tọa độ của dash (px vật lý), cỡ icon (px logic), scale, số agent và trạng thái đang hiện vòng. Extension cắt hộp item theo vùng cuộn trước khi đo. Hàm lấy khoảng trống lớn nhất, đặt nhóm sát đầu dưới cách 12 px × scale, đồng thời chừa 12 px phía trên. Nếu các khoảng bằng nhau, chọn khoảng dưới. Cỡ vòng bám icon trong 36–48 px × scale và nằm trong chiều rộng nền. Thiếu chỗ thì bỏ mã trước, co tới 36 px, rồi chuyển toàn bộ agent lên thanh trên. Từ thanh trên chỉ quay lại khi còn dư 24 px × scale; không bỏ bớt agent để nhét vừa.

Nhóm là con trực tiếp của `dock.dash`, dùng lớp phủ `DockRings` có preferred width/height bằng 0, nên không đổi kích thước dash hay icon. `vfunc_allocate` giới hạn cả hộp của lớp phủ vào đúng geometry của nhóm, rồi cấp phát nhóm con từ `(0, 0)`. Nhờ vậy DND dùng `Clutter.PickMode.ALL` vẫn chọn được icon ứng dụng và Show Apps bên ngoài nhóm. Badge bật expand ở cả hai trục để BinLayout căn đúng góc: chấm chạy ở trên trái, dấu trạng thái ở trên phải, `W` ở dưới phải khi ẩn mã; chúng nằm trong ô vòng và tách khỏi số giữa. Nhóm nằm trong `_box`/`_slider` của Ubuntu Dock nên nhận cùng phép trượt, clipping và hover, không thêm chrome hay restack. Tín hiệu allocation của nền, các item, Show Apps, vùng cuộn, thay đổi cỡ icon/scale và thêm/xóa Dock kích hoạt phép đo. Thay đổi settings/snapshot vẫn dùng cơ chế sẵn có. Không thêm timer theo dõi Dock. Chữ ký geometry và nội dung ngăn việc dựng lại/cấp phát lại khi đầu vào không đổi; lớp phủ không xuất hiện trong danh sách hộp chiếm chỗ.

Khi đổi dạng, thay Dock còn sống hoặc disable, luồng bình thường vẫn disconnect tín hiệu và hủy actor. Khi dash bắt đầu hủy, tháo tín hiệu trên `St.Adjustment` trước khi con bị dispose vì adjustment không có tín hiệu `destroy`. Các actor nguồn tự bỏ tham chiếu theo `destroy`; callback hủy Dock chỉ bỏ danh sách và tham chiếu, không chạm lại các con đã dispose. Nếu cha hủy lớp vòng, callback riêng xóa `_rings` và chữ ký render để lần bố trí sau không dùng actor cũ.

Với bố cục hai khung, nếu Dock trên chiếm hết chiều ngang, hàng dự phòng nằm ngay dưới Dock. Hàng này có thể che một phần cửa sổ đang mở. Nếu chỉ còn một đầu đủ chỗ, ưu tiên Quota. Khi không tìm thấy Ubuntu Dock, bố cục hai khung dự phòng ở đáy vùng làm việc; riêng lựa chọn `dock` dùng thanh trên.

Vùng hiển thị ưu tiên `dock.dash._background` rồi đến `dock._box`. Trên GNOME 46, tọa độ đã biến đổi của actor đã loại CSS margin. Khi Dock tự ẩn, giữ vùng hiển thị hợp lệ gần nhất trên cùng cạnh và màn hình. Khi Dock cố định, hai khung thu đều hai phía để chừa 6 px với cửa sổ nếu có đủ chỗ cho nội dung. Khi theme đã chừa đủ khoảng trống, độ dày bám theo nền Dock trong giới hạn hiển thị.

Để kiểm tra, đổi lần lượt bốn cạnh và ba lựa chọn `sideDock` với icon 24, 32, 40, 48, 56 và 64 px, rê chuột và bật tự ẩn. Với vòng trong Dock, thử Show Apps ở trên/dưới/ẩn/ngay sau icon cuối, icon căn giữa hoặc cuộn, Dock thu ngắn, 1–3 agent, scale 2 và chuyển qua lại thanh trên khi mở/đóng app; thử đổi màn hình, tắt/bật Ubuntu Dock và disable Quota Pulse. Kiểm tra vòng 36/48 px với số 0/100, cả dấu trạng thái và chấm chạy, cùng `W` khi ẩn mã; không badge nào được che số hay ra ngoài nền Dock. Kéo icon lên icon khác và Show Apps phải chọn đúng đích. Sau nhiều lần đổi cạnh, tắt Dock và kết thúc phiên, log không được có `already disposed` hoặc `has no handler` từ Quota Pulse. Cần nghiệm thu GNOME Shell thật để xác nhận hover giữ Dock mở, clipping khi tự ẩn, kích thước Dock/icon không đổi, bàn phím và không còn actor/tín hiệu sau khi tắt. Với Dock ngang, kéo đổi đầu và so sánh tâm hai khung với tâm nền Dock theo chiều dọc. Bỏ qua bóng đổ. Tâm được lệch tối đa 1 px khi không bị giới hạn bởi thanh GNOME hoặc mép màn hình.

Chạy `node tests/model.mjs`, `node --check extension/model.mjs`, `git diff --check` và `NODE_PATH=<thư mục node_modules có Playwright> node tests/settings.cjs` từ thư mục gốc dự án. Test cài đặt kiểm tra đủ ba lựa chọn, khóa chưa chọn vẫn vắng mặt, nạp lại `dock` đã lưu và ba nút không tràn ở 560 px trong cả hai ngôn ngữ. `cargo test --locked --no-default-features --test temp` kiểm tra dữ liệu Temp. Không enable extension vào desktop đang chạy; staging và bật thật thuộc bước nghiệm thu riêng.
