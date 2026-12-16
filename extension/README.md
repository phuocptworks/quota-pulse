### Dock Quota Pulse

Extension đọc snapshot riêng tại `$XDG_CACHE_HOME/quota-pulse/snapshot.json`, schemaVersion 1. Nhận provider từ app ID hoặc prefix terminal; bỏ title browser để tránh nhận nhầm trang tài liệu.

`model.mjs` xử lý nhận diện, thời hạn dữ liệu, bố trí và nội dung. `extension.js` quản lý actor GNOME, focus, theo dõi snapshot và kéo widget. Mặc định Quota đứng trước Dock, Agent Activity và Temp đứng sau. Khi chọn chế độ thu gọn và không focus, widget chỉ còn vạch dày 4 px, dài tối đa 120 px dọc cạnh Dock.

Lưu phía dock và provider gần nhất trong `$XDG_CONFIG_HOME/quota-pulse-dock/{side,provider}`. Focus hiệu lực ghi vào `$XDG_RUNTIME_DIR/quota-pulse-dock/current-provider`; file chỉ có một dòng trắng khi mất focus hoặc disable. Popup đọc focus qua command Tauri `focused_provider`; popup được nhận bằng app ID `local.quota.pulse` hoặc WM_CLASS `quota-pulse`, không dựa vào title. Trong phiên bình thường popup chỉ giữ focus hiệu lực ngay trước nó; sau browser thì tiếp tục thu gọn. Chỉ lần enable ngay trên popup thật mới khôi phục provider persistent. File được tạo riêng với quyền private, không chứa nội dung phiên.

### Agent Activity và Temp

Agent Activity hiển thị tên phiên ở dòng trên. Dòng dưới hiển thị provider, trạng thái và vị trí của phiên trong tối đa 10 phiên gần đây của các provider được bật. Ví dụ, `Codex · WORKING · 1/10` là phiên đầu tiên trong 10 phiên. Widget ưu tiên phiên đang chạy được cập nhật gần nhất, sau đó đến phiên đang chờ, rồi phiên đầu danh sách. Nếu không có tên, producer dùng tên thư mục dự án khi có. Widget không lấy nội dung prompt làm tên.

Temp sử dụng dữ liệu của chính phiên được chọn. Dòng trên hiển thị tỷ lệ cache hit và CTX khi có dung lượng context. Mặc định COLD dưới 40%, MIXED từ 40% đến dưới 75%, WARM từ 75% đến dưới 95% và HOT từ 95%. Ngưỡng COLD và WARM theo cài đặt. Ngưỡng HOT bằng giá trị lớn hơn giữa 95% và ngưỡng WARM. Khi thời gian nghỉ vượt ngưỡng cấu hình, COLD-RISK cảnh báo nguy cơ mất cache.

BURN cộng token đầu vào (kể cả phần đã cache) và đầu ra của lượt ghi nhận gần nhất. Tốc độ theo giờ là ước tính từ các mẫu riêng biệt trong giờ gần nhất ở phần cuối log của phiên. Widget bỏ tốc độ nếu không có hai mốc khác nhau. Mức tiêu thụ quota theo tài khoản vẫn xem được trong popup. Khi thiếu dữ liệu, widget hiển thị dấu gạch ngang. Khi snapshot quá hai chu kỳ làm mới cộng 60 giây, cả hai nửa ngừng hiển thị dữ liệu cũ.

### Bố trí

Quota Pulse tự nhận Ubuntu Dock ở cả bốn cạnh màn hình đã chọn. `dockMonitor` mặc định là `primary`, có thể chọn `focus` theo cửa sổ hoặc số thứ tự màn hình từ 1. Khi mất màn hình đã chọn, widget về màn hình chính. Số thứ tự có thể thay đổi khi cắm lại màn hình.

`dockDensity` mặc định là `auto`. Widget đo chiều rộng tự nhiên của nội dung để chọn `full`, `compact` hoặc `minimal`. Trong chế độ tối giản, số phần trăm lấy từ hạn mức còn ít nhất của mỗi AI. `syncDockTheme` dùng màu nền Dock với độ đục tối thiểu 78% để giữ độ tương phản. Khi không đọc được nền, widget dùng theme đã chọn trong popup.

`privacyMode` thay tên phiên bằng nhãn chung. `hoverPreview` mặc định bật, hiện phần trăm còn lại, giờ cấp lại và dự báo nếu có sau khi rê chuột lên Quota 350 ms. Dự báo lấy từ `activity.tempMetrics.quotaTrends` trong snapshot.

Với Dock trên hoặc dưới, hai khung nằm bên trái và bên phải. Với Dock trái hoặc phải, hai khung nằm trên và dưới. Giữ Ctrl và kéo một khung sang đầu kia để đổi chỗ. Cài đặt `quotaSide` dùng lại hai giá trị `left` và `right`, tương ứng đầu trên và đầu dưới khi Dock đứng.

Trên một số máy có nhiều màn hình, Ubuntu Dock 90 có thể đặt Dock trên đè lên thanh GNOME. Khi bật widget, Quota Pulse đo phần chồng lên thanh và tạm tăng lề trên của `dock._slider` đúng phần thiếu. GNOME tính lại vùng dành cho cửa sổ. Nếu Dock đã chừa đủ chỗ, Quota Pulse giữ nguyên vị trí. Khi tắt widget, đổi màn hình hoặc đổi cạnh, phần lề bổ sung được gỡ bỏ.

Với Dock dọc, chữ vẫn nằm ngang. Khung Quota ưu tiên hạn mức đầu tiên của từng provider, thêm hạn mức thứ hai khi đủ chỗ. Khung Activity ưu tiên trạng thái phiên và cache. Rê chuột vào từng khung để mở rộng về phía trong màn hình và đọc các thông tin như tên phiên, thời gian reset, CTX hoặc Burn. Đưa chuột ra ngoài để thu lại.

Nếu Dock dọc chiếm hết cả hai đầu, hai khung chuyển thành hàng ngang phía dưới trong vùng làm việc. Nếu Dock trên chiếm hết chiều ngang, hàng dự phòng nằm ngay dưới Dock. Hàng này có thể che một phần cửa sổ đang mở. Nếu chỉ còn một đầu đủ chỗ, ưu tiên Quota. Khi không tìm thấy Ubuntu Dock, widget dùng bố cục dự phòng ở đáy vùng làm việc.

Vùng hiển thị ưu tiên `dock.dash._background` rồi đến `dock._box`. Trên GNOME 46, tọa độ đã biến đổi của actor đã loại CSS margin. Khi Dock tự ẩn, giữ vùng hiển thị hợp lệ gần nhất trên cùng cạnh và màn hình. Khi Dock cố định, hai khung thu đều hai phía để chừa 6 px với cửa sổ nếu có đủ chỗ cho nội dung. Khi theme đã chừa đủ khoảng trống, độ dày bám theo nền Dock trong giới hạn hiển thị.

Để kiểm tra, đổi lần lượt bốn cạnh với icon 24, 32, 40, 48, 56 và 64 px, kéo đổi đầu, rê chuột và bật tự ẩn. So sánh tâm hai khung với tâm nền Dock theo chiều ngang khi Dock đứng, chiều dọc khi Dock ngang. Bỏ qua bóng đổ. Tâm được lệch tối đa 1 px khi không bị giới hạn bởi thanh GNOME hoặc mép màn hình.

Chạy `node tests/model.mjs` và `cargo test --locked --no-default-features --test temp` từ thư mục gốc dự án. Không enable extension vào desktop đang chạy; staging và bật thật thuộc bước nghiệm thu riêng.
