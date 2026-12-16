#!/bin/sh
set -eu
uuid=quota-pulse@local
notice() {
    notify-send -a 'Quota Pulse' 'Quota Pulse' "$1" || echo "$1" >&2
}
widget_active() {
    timeout 5 gnome-extensions list --active 2>/dev/null | grep -Fxq "$uuid"
}
restart_components() {
    result=0
    timeout 10 systemctl --user daemon-reload || result=1
    timeout 25 systemctl --user restart quota-pulse.service || result=1
    # Không thay lựa chọn của người dùng khi extension đang tắt.
    if widget_active; then
        if timeout 5 gnome-extensions disable "$uuid"; then
            timeout 5 gnome-extensions enable "$uuid" || result=1
        else
            result=1
        fi
    fi
    return "$result"
}
apply_update() {
    case "$1" in
        *service*)
            systemctl --user try-restart quota-pulse.service ||
                notice 'Dịch vụ chưa cập nhật được. Hãy chọn Restart Quota Pulse.' ;;
    esac
    case "$1" in
        *app*)
            /usr/lib/quota-pulse/quota-pulse --upgrade-popup ||
                notice 'Hãy chọn Quit trên khay rồi mở lại Quota Pulse để dùng bản mới.' ;;
    esac
    case "$1" in
        *widget*)
            if widget_active; then
                if [ "${XDG_SESSION_TYPE:-}" = x11 ]; then
                    notice 'Widget Dock đã thay đổi. Khi thuận tiện, nhấn Alt+F2, gõ r rồi Enter để nạp bản mới.'
                else
                    notice 'Widget Dock sẽ cập nhật ở lần đăng nhập tiếp theo. Bạn có thể tiếp tục làm việc.'
                fi
            fi ;;
    esac
}
case "${1:-}" in
    --restart-components) restart_components; exit $? ;;
    --apply-update) apply_update "${2:-}"; exit 0 ;;
    --watch|--snapshot|--agent|--mcp|report|--test-desktop|--test-telegram|--check-telegram) exec /usr/lib/quota-pulse/quota-pulse "$@" ;;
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
