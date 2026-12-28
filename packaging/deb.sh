#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if [ "$#" -eq 0 ]; then
    "$root/packaging/build.sh" --release --features desktop,tauri/custom-protocol
    binary="$root/target/release/quota-pulse"
else
    binary=$1
fi
test -x "$binary"
if ! readelf -d "$binary" | grep -q 'Shared library: \[libwebkit2gtk-4\.1\.so'; then
    echo 'Cần binary desktop có WebKitGTK để đóng gói giao diện.' >&2
    exit 2
fi
out="$root/target/package"
mkdir -p "$out"
work=$(mktemp -d "$out/.deb.XXXXXX")
trap 'rm -rf "$work"' EXIT
dest="$work/root"
mkdir -p "$dest/DEBIAN" "$dest/usr/bin" "$dest/usr/lib/quota-pulse" "$dest/usr/lib/systemd/user" "$dest/usr/share/applications" "$dest/usr/share/gnome-shell/extensions/quota-pulse@local" "$dest/usr/share/doc/quota-pulse"
install -m755 "$binary" "$dest/usr/lib/quota-pulse/quota-pulse"
strip --strip-unneeded "$dest/usr/lib/quota-pulse/quota-pulse" 2>/dev/null || true
# Chỉ các bản hiểu trạng thái kết nối v1 mới cung cấp đường dẫn này.
ln "$dest/usr/lib/quota-pulse/quota-pulse" "$dest/usr/lib/quota-pulse/mcp-resume-v1"
# Cấu hình agent chỉ gọi đường dẫn này: hạ cấp hoặc gỡ gói thì mục hook thành lệnh không làm gì.
ln "$dest/usr/lib/quota-pulse/quota-pulse" "$dest/usr/lib/quota-pulse/agent-hook-v1"
mkdir -p "$dest/etc/apparmor.d"
install -m644 "$root/packaging/apparmor/quota-pulse" "$dest/etc/apparmor.d/quota-pulse"
printf '%s\n' '/etc/apparmor.d/quota-pulse' > "$dest/DEBIAN/conffiles"
install -m755 "$root/packaging/postrm" "$dest/DEBIAN/postrm"
install -m755 "$root/packaging/installed-launcher.sh" "$dest/usr/bin/quota-pulse"
install -m644 "$root/packaging/"*.desktop "$dest/usr/share/applications/"
install -m644 "$root/packaging/"*.service "$dest/usr/lib/systemd/user/"
install -m644 "$root/extension/"* "$dest/usr/share/gnome-shell/extensions/quota-pulse@local/"
# Chỉ băm file chạy thật. README và phiên bản gói không làm thay đổi widget.
(
    cd "$dest/usr"
    sha256sum lib/quota-pulse/quota-pulse > "$work/binary"
    sha256sum lib/systemd/user/quota-pulse.service > "$work/unit"
    widget=share/gnome-shell/extensions/quota-pulse@local
    sha256sum "$widget"/*.js "$widget"/*.mjs "$widget"/*.css "$widget"/*.json > "$work/widget"
    sed -e "/^@BINARY@$/r $work/binary" -e "/^@UNIT@$/r $work/unit" \
        -e "/^@WIDGET@$/r $work/widget" -e '/^@/d' "$root/packaging/preinst" > "$dest/DEBIAN/preinst"
    chmod 755 "$dest/DEBIAN/preinst"
    install -m755 "$root/packaging/postinst" "$dest/DEBIAN/postinst"
)
for sz in 32 64 128 256 512; do
    mkdir -p "$dest/usr/share/icons/hicolor/${sz}x${sz}/apps"
    install -m644 "$root/icons/${sz}x${sz}.png" "$dest/usr/share/icons/hicolor/${sz}x${sz}/apps/quota-pulse.png"
done
install -m644 "$root/LICENSE" "$dest/usr/share/doc/quota-pulse/copyright"
version=$(sed -n 's/^version = "\([^"]*\)"/\1/p' "$root/Cargo.toml" | head -n 1)
: "${version:?Thiếu phiên bản trong Cargo.toml}"
# Dấu ~ để apt xếp bản thử 0.1.7-rc.1 trước bản chính thức 0.1.7.
version=$(printf '%s' "$version" | tr '-' '~')
printf '%s\n' 'Package: quota-pulse' "Version: $version" 'Architecture: amd64' 'Maintainer: Quota Pulse contributors' 'Depends: libgtk-3-0t64, libwebkit2gtk-4.1-0, libayatana-appindicator3-1, libnotify-bin, libsecret-tools, gnome-shell (>= 46), zenity, bubblewrap' 'Section: utils' 'Priority: optional' 'Description: AI coding quota and agent activity widget for GNOME (Codex, Claude, Antigravity)' > "$dest/DEBIAN/control"
desktop-file-validate "$dest/usr/share/applications/"*.desktop
dpkg-deb --root-owner-group --build "$dest" "$work/quota-pulse.deb"
mv "$work/quota-pulse.deb" "$out/quota-pulse_${version}_amd64.deb"
