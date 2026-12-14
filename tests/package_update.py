"""Chạy hook từ gói .deb trong thư mục tạm. Không chạm vào phiên desktop thật."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile

deb = Path(sys.argv[1]).resolve()

with tempfile.TemporaryDirectory(prefix="qp-deb-") as tmp:
    lab = Path(tmp)
    root = lab / "package"
    subprocess.run(["dpkg-deb", "-R", deb, root], check=True)
    usr = root / "usr"
    logs = lab / "calls"
    pending = lab / "pending"
    widget = usr / "share/gnome-shell/extensions/quota-pulse@local"
    binary = usr / "lib/quota-pulse/quota-pulse"
    unit = usr / "lib/systemd/user/quota-pulse.service"
    env = dict(os.environ, PATH=f"{lab}:/usr/bin:/bin", TEST_LOG=str(logs))
    for cmd in ["systemctl", "notify-send", "gnome-extensions", "popup"]:
        f = lab / cmd
        f.write_text('''#!/bin/sh
echo "${0##*/} $*" >> "$TEST_LOG"
if [ "$1" = "list" ] && [ "$ACTIVE" = yes ]; then echo quota-pulse@local; fi
if [ "$2" = "restart" ] && [ "$FAIL" = yes ]; then exit 1; fi
''')
        f.chmod(0o755)

    pre = (root / "DEBIAN/preinst").read_text().replace("/run/quota-pulse.pending", str(pending))
    pre = pre.replace("cd /usr\n", f"cd {usr}\n")
    post = (root / "DEBIAN/postinst").read_text().replace("/run/quota-pulse.pending", str(pending))
    post = post.replace("/run/user/", f"{lab}/")
    launcher = (usr / "bin/quota-pulse").read_text().replace("/usr/lib/quota-pulse/quota-pulse", str(lab / "popup"))
    assert "/run/quota-pulse.pending" not in pre + post and "/run/user/" not in post

    def run(script, *args, status=0, **options):
        logs.write_text("")
        result = subprocess.run(["/bin/sh", "-c", script, "test", *args], env=env | options, timeout=8)
        assert result.returncode == status, (args, result.returncode)
        return logs.read_text()

    def check(change, expected, operation="upgrade"):
        if change:
            old = change.read_bytes()
            change.write_bytes(old + b"\n")
        run(pre, operation, "0.1.1")
        assert (pending.read_text().strip() if pending.exists() else "") == expected, change
        if change:
            change.write_bytes(old)

    check(binary, "", "install")
    check(None, "")
    check(binary, "app-service")
    check(unit, "service")
    check(widget / "README.md", "")
    for name in ("extension.js", "model.mjs", "stylesheet.css", "metadata.json"):
        check(widget / name, "widget")
    with socket.socket(socket.AF_UNIX) as bus:
        (lab / "1000").mkdir()
        bus.bind(str(lab / "1000/bus"))
        calls = run(post, "configure", "0.1.1")
        assert "daemon-reload" in calls and "start quota-pulse-update@widget.service" in calls
        assert not pending.exists() and not run(post, "configure", "0.1.1")

    for prev in sys.argv[2:]:
        old = lab / Path(prev).name
        subprocess.run(["dpkg-deb", "-x", prev, old], check=True)
        run(pre.replace(str(usr), str(old / "usr")), "upgrade", "0.1.1")
        delta = pending.read_text().strip() if pending.exists() else ""
        print(Path(prev).name, "→", delta)
        # So sánh nội dung thực vì hai bản cục bộ có thể dùng chung widget.
        def changed(path):
            previous = old / path.relative_to(root)
            return not previous.is_file() or previous.read_bytes() != path.read_bytes()

        parts = []
        if changed(binary):
            parts.append("app-service")
        elif changed(unit):
            parts.append("service")
        if any(changed(widget / name) for name in ("extension.js", "model.mjs", "stylesheet.css", "metadata.json")):
            parts.append("widget")
        assert delta == "-".join(parts), (prev, delta, parts)

    def update(parts, session="wayland", active="yes"):
        return run(launcher, "--apply-update", parts, XDG_SESSION_TYPE=session, ACTIVE=active)

    calls = update("app-service")
    assert "try-restart quota-pulse.service" in calls and "popup --upgrade-popup" in calls
    assert "notify-send" not in calls and "gnome-extensions" not in calls
    calls = update("service")
    assert "try-restart" in calls and "popup" not in calls and "notify-send" not in calls
    assert "notify-send" not in update("widget", active="no")
    calls = update("widget")
    assert "đăng nhập" in calls and "Alt+F2" not in calls and "restart" not in calls
    assert "Alt+F2" in update("app-service-widget", "x11")
    calls = run(launcher, "--restart-components", ACTIVE="no")
    assert "restart quota-pulse.service" in calls and "enable " not in calls and "disable " not in calls
    calls = run(launcher, "--restart-components", ACTIVE="yes")
    assert calls.index("disable quota-pulse@local") < calls.index("enable quota-pulse@local")
    run(launcher, "--restart-components", ACTIVE="no", FAIL="yes", status=1)
    print("Đạt kiểm tra cài mới, nâng cấp, thay đổi từng thành phần, X11, Wayland, widget tắt và lỗi dịch vụ.")
