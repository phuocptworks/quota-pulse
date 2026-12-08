#!/bin/sh
set -eu
case "${1:-}" in
    --watch|--snapshot|report) exec /usr/lib/quota-pulse/quota-pulse "$@" ;;
    --enable-extension)
        if ! gnome-extensions enable quota-pulse@local; then
            zenity --info --text='Nếu vừa cài gói lần đầu, hãy đăng xuất khi đã lưu công việc rồi đăng nhập lại để GNOME nhận extension mới; sau đó mở lại Bật widget Quota Pulse.'
            exit 1
        fi
        exit 0 ;;
    --stop-producer) exec systemctl --user stop quota-pulse.service ;;
esac
systemctl --user daemon-reload
if ! systemctl --user start quota-pulse.service; then
    zenity --error --text='Không khởi động được nền Quota Pulse trong phiên người dùng.'
    exit 1
fi
if [ "${1:-}" != --start-producer ] && [ "${1:-}" != --hide-popup ]; then
    marker="${XDG_CONFIG_HOME:-$HOME/.config}/quota-pulse/.extension-enabled-once"
    if [ ! -f "$marker" ] && command -v gnome-extensions >/dev/null 2>&1; then
        if gnome-extensions list --enabled 2>/dev/null | grep -qx 'quota-pulse@local' \
            || gnome-extensions enable quota-pulse@local >/dev/null 2>&1; then
            mkdir -p "$(dirname "$marker")"
            chmod 700 "$(dirname "$marker")" 2>/dev/null || true
            : > "$marker"
        fi
    fi
fi
[ "${1:-}" != --start-producer ] || exit 0
export WEBKIT_DISABLE_DMABUF_RENDERER=1
exec /usr/lib/quota-pulse/quota-pulse "$@"
