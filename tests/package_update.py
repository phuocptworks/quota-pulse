"""Chạy hook từ gói .deb trong thư mục tạm. Không chạm vào phiên desktop thật."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile

deb = Path(sys.argv[1] if len(sys.argv) > 1 else next(Path(__file__).resolve().parents[1].glob("target/package/*.deb"))).resolve()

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
    # Cô lập policy và parser để không chạm AppArmor thật.
    policy = root / 'etc/apparmor.d/quota-pulse'
    parser = __import__('shutil').which('apparmor_parser')
    if parser:
        subprocess.run([parser, '-Q', '-K', str(policy)], check=True)
    else:
        print('Chưa kiểm cú pháp: thiếu apparmor_parser')
    post = post.replace('/etc/apparmor.d/', str(root / 'etc/apparmor.d') + '/')
    post = post.replace('command -v aa-enabled', 'command -v qp-aa-enabled').replace('&& aa-enabled --quiet', '&& qp-aa-enabled --quiet')
    post = post.replace('apparmor_parser', 'qp-apparmor-parser')
    aa = lab / 'qp-aa-enabled'
    aa.write_text('#!/bin/sh\n[ "$AA_ENABLED" = yes ]\n')
    aa.chmod(0o755)
    parser_stub = lab / 'qp-apparmor-parser'
    parser_stub.write_text('#!/bin/sh\necho "parser $*" >> "$TEST_LOG"\n[ "$PARSER_FAIL" != yes ]\n')
    parser_stub.chmod(0o755)
    env['AA_ENABLED'] = 'yes'
    launcher = (usr / "bin/quota-pulse").read_text().replace("/usr/lib/quota-pulse/quota-pulse", str(lab / "popup"))
    assert "/run/quota-pulse.pending" not in pre + post and "/run/user/" not in post

    def run(script, *args, status=0, **options):
        logs.write_text("")
        result = subprocess.run(["/bin/sh", "-c", script, "test", *args], env=env | options, timeout=8, capture_output=True, text=True)
        if options.get('PARSER_FAIL') == 'yes':
            assert result.stderr.count('cảnh báo') == 1, result.stderr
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

    for args in [('configure',), ('configure', '0.1.5')]:
        assert 'parser -r -T -W ' in run(post, *args)
    assert not run(post, 'configure', AA_ENABLED='no')
    aa.rename(lab / 'aa-saved')
    assert not run(post, 'configure')
    (lab / 'aa-saved').rename(aa)
    disable = root / 'etc/apparmor.d/disable/quota-pulse'
    disable.parent.mkdir()
    disable.touch()
    assert not run(post, 'configure')
    disable.unlink()
    assert 'parser ' in run(post, 'configure', PARSER_FAIL='yes')
    print('Đạt AppArmor: cài mới, nâng cấp, thiếu/tắt, disable và parser lỗi.')

    # Dùng thư mục giả thay socket chỉ để kiểm thứ tự hook trong sandbox.
    fake_bus = lab / '2000/bus'
    fake_bus.mkdir(parents=True)
    pending.write_text('widget\n')
    calls = run(post.replace('[ -S "$bus" ]', '[ -d "$bus" ]'), 'configure', '0.1.5')
    assert calls.index('parser ') < calls.index('daemon-reload') < calls.index('start quota-pulse-update@widget.service')
    fake_bus.rmdir()
    fake_bus.parent.rmdir()
    print('Đạt thứ tự nạp profile trước cập nhật phiên (bus giả).')

    postrm = (root / 'DEBIAN/postrm').read_text().replace('/etc/apparmor.d/', str(root / 'etc/apparmor.d') + '/')
    leftovers = [root / ('etc/apparmor.d/' + d + '/quota-pulse') for d in ('disable', 'force-complain', 'local')]
    for f in leftovers:
        f.parent.mkdir(exist_ok=True)
        f.touch()
    other = disable.parent / 'other-app'
    other.touch()
    run(postrm, 'remove')
    assert all(f.exists() for f in leftovers)
    run(postrm, 'purge')
    assert not any(f.exists() for f in leftovers) and other.exists() and policy.exists()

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
        assert calls.index('parser ') < calls.index('daemon-reload')
        assert not pending.exists()
        assert 'systemctl' not in run(post, "configure", "0.1.1")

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
    marker = lab / "quota-pulse/.extension-enabled-once"
    for marked in (False, True):
        if marked:
            marker.parent.mkdir(parents=True, exist_ok=True)
            marker.touch()
        for active in ("yes", "no"):
            calls = run(launcher, "--show-popup", HOME=str(lab), XDG_CONFIG_HOME=str(lab), ACTIVE=active)
            assert "popup --show-popup" in calls and "gnome-extensions" not in calls
        assert marker.exists() == marked
    calls = run(launcher, "--restart-components", ACTIVE="no")
    assert "restart quota-pulse.service" in calls and "enable " not in calls and "disable " not in calls
    calls = run(launcher, "--restart-components", ACTIVE="yes")
    assert calls.index("disable quota-pulse@local") < calls.index("enable quota-pulse@local")
    run(launcher, "--restart-components", ACTIVE="no", FAIL="yes", status=1)
    print("Đạt kiểm tra cài mới, nâng cấp, thay đổi từng thành phần, X11, Wayland, widget tắt và lỗi dịch vụ.")
