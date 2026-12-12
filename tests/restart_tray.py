"""Chạy dưới dbus-run-session và Xvfb, bấm menu trên bản .deb đã giải nén."""
import dbus
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time

bus = dbus.SessionBus()
menu = "/org/ayatana/NotificationItem/tray_icon_tray_app_quota_pulse_tray/Menu"

def current_menu(exclude=0):
    for _ in range(80):
        for name in bus.list_names():
            if not name.startswith(":"):
                continue
            try:
                pid = bus.call_blocking("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "GetConnectionUnixProcessID", "s", (name,))
                if pid == exclude or Path(f"/proc/{pid}/exe").resolve() != exe:
                    continue
                obj = bus.get_object(name, menu, introspect=False)
                iface = dbus.Interface(obj, "com.canonical.dbusmenu")
                items = iface.GetLayout(dbus.Int32(0), dbus.Int32(1), dbus.Array(["label"], signature="s"), timeout=.25)[1][2]
                labels = {str(el[1].get("label", "")): el[0] for el in items}
                if "Restart Quota Pulse" in labels:
                    return pid, iface, labels
            except (dbus.DBusException, FileNotFoundError, ProcessLookupError):
                pass
        time.sleep(.1)
    raise RuntimeError("Không tìm thấy menu Quota Pulse mới")

def click(iface, item):
    iface.Event(dbus.Int32(item), "clicked", dbus.Int32(0, variant_level=1), dbus.UInt32(0), ignore_reply=True)

def visible(expected):
    for _ in range(50):
        result = subprocess.run(["xdotool", "search", "--onlyvisible", "--name", "^Quota Pulse$"], capture_output=True)
        if bool(result.stdout) == expected:
            return
        time.sleep(.1)
    raise AssertionError(f"Trạng thái hiển thị mong đợi {expected}")

with tempfile.TemporaryDirectory(prefix="qp-tray-") as tmp:
    lab = Path(tmp)
    subprocess.run(["dpkg-deb", "-x", sys.argv[1], lab], check=True)
    exe = lab / "usr/lib/quota-pulse/quota-pulse"
    launcher = lab / "usr/bin/quota-pulse"
    assert "--restart-components" in launcher.read_text()
    logs = lab / "calls"
    for cmd in ("systemctl", "gnome-extensions", "notify-send"):
        stub = lab / cmd
        stub.write_text('''#!/bin/sh
echo "${0##*/} $*" >> "$HOME/calls"
if [ "$1" = list ]; then echo quota-pulse@local; fi
''')
        stub.chmod(0o755)
    env = dict(os.environ, HOME=tmp, PATH=f"{lab}:/usr/bin:/bin", XDG_CACHE_HOME=tmp,
               XDG_CONFIG_HOME=tmp, XDG_DATA_HOME=tmp, XDG_RUNTIME_DIR=tmp,
               WEBKIT_DISABLE_DMABUF_RENDERER="1", WEBKIT_DISABLE_COMPOSITING_MODE="1")
    subprocess.run([exe, "--upgrade-popup"], env=env, check=True, timeout=5)
    assert not (lab / "quota-pulse.sock").exists()
    proc = subprocess.Popen([exe], env=env, start_new_session=True)
    try:
        pid, iface, labels = current_menu()
        visible(True)
        click(iface, labels["Restart Quota Pulse"])
        proc.wait(timeout=10)
        newpid, iface, labels = current_menu(pid)
        visible(True)
        assert newpid != pid
        calls = logs.read_text()
        assert calls.count(" restart quota-pulse.service") == 1 and "disable quota-pulse@local" in calls and "enable quota-pulse@local" in calls, calls
        subprocess.run([exe, "--hide-popup"], env=env, check=True, timeout=5)
        visible(False)
        # Mô phỏng dpkg thay inode của binary trong khi popup cũ vẫn đang ẩn.
        replacement = exe.with_suffix(".new")
        shutil.copy2(exe, replacement)
        replacement.replace(exe)
        subprocess.run([exe, "--upgrade-popup"], env=env, check=True, timeout=6)
        lastpid, iface, labels = current_menu(newpid)
        assert lastpid != newpid
        visible(False)
        subprocess.run([exe, "--show-popup"], env=env, check=True, timeout=5)
        visible(True)
        assert logs.read_text().count(" restart quota-pulse.service") == 1
        print("Đạt kiểm tra nút Restart, khởi động lại popup đang ẩn và mở lại bằng socket.")
    finally:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
