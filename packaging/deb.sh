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
install -m755 "$root/packaging/installed-launcher.sh" "$dest/usr/bin/quota-pulse"
install -m644 "$root/packaging/"*.desktop "$dest/usr/share/applications/"
install -m644 "$root/packaging/quota-pulse.service" "$dest/usr/lib/systemd/user/"
install -m644 "$root/extension/"* "$dest/usr/share/gnome-shell/extensions/quota-pulse@local/"
for sz in 32 64 128 256 512; do
    mkdir -p "$dest/usr/share/icons/hicolor/${sz}x${sz}/apps"
    install -m644 "$root/icons/${sz}x${sz}.png" "$dest/usr/share/icons/hicolor/${sz}x${sz}/apps/quota-pulse.png"
done
install -m644 "$root/LICENSE" "$dest/usr/share/doc/quota-pulse/copyright"
version=$(sed -n 's/^version = "\([^"]*\)"/\1/p' "$root/Cargo.toml" | head -n 1)
: "${version:=0.1.1}"
printf '%s\n' 'Package: quota-pulse' "Version: $version" 'Architecture: amd64' 'Maintainer: Quota Pulse contributors' 'Depends: libgtk-3-0t64, libwebkit2gtk-4.1-0, libayatana-appindicator3-1, gnome-shell (>= 46), zenity' 'Section: utils' 'Priority: optional' 'Description: AI coding quota and agent activity widget for GNOME (Codex, Claude, Antigravity)' > "$dest/DEBIAN/control"
desktop-file-validate "$dest/usr/share/applications/"*.desktop
dpkg-deb --root-owner-group --build "$dest" "$work/quota-pulse.deb"
mv "$work/quota-pulse.deb" "$out/quota-pulse_${version}_amd64.deb"
