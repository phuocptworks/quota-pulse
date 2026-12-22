#!/usr/bin/python3
"""Kiểm tra gói cài trên runner sạch, HOME tạm và CLI giả; thiếu điều kiện là lỗi."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import time


def main():
    binary = '/usr/lib/quota-pulse/quota-pulse'
    assert Path('/proc/sys/kernel/apparmor_restrict_unprivileged_userns').read_text().strip() == '1', 'Cần restriction userns = 1'
    assert Path('/sys/module/apparmor/parameters/enabled').read_text().strip() == 'Y', 'Cần AppArmor đang bật'
    assert Path(binary).is_file(), 'Thiếu binary đã cài từ .deb'
    bwrap = shutil.which('bwrap')
    assert bwrap, 'Thiếu bubblewrap'
    with tempfile.TemporaryDirectory(prefix='qp-installed-') as tmp:
        h = Path(tmp)
        control = h / 'bwrap-control'
        shutil.copyfile(bwrap, control)
        control.chmod(0o700)
        result = subprocess.run([str(control), '--unshare-user', '--uid', '0', '--gid', '0', '--ro-bind', '/', '/', '/usr/bin/true'], capture_output=True, text=True, timeout=10)
        assert result.returncode != 0 and 'uid map' in result.stderr and 'Permission denied' in result.stderr, ('Đối chứng bwrap không bị chặn đúng dự kiến', result.returncode, result.stderr)
        for d in ('.gemini/config', '.config/quota-pulse', 'run'):
            (h / d).mkdir(parents=True)
        (h / '.config/quota-pulse/settings.json').write_text(json.dumps(dict(enabledProviders=['antigravity'], refreshIntervalSec=60)))
        (h / 'agy').write_text('''#!/usr/bin/python3 -I
import json
b = [dict(window=w, remaining_fraction=0.6) for w in ('5h', 'weekly')]
print(json.dumps(dict(command=dict(data=dict(groups=[dict(name='Gemini Models', buckets=b)])))))
''')
        (h / 'agy').chmod(0o700)
        env = dict(HOME=tmp, PATH=tmp, TMPDIR=tmp, XDG_RUNTIME_DIR=tmp+'/run', XDG_CONFIG_HOME=tmp+'/.config', XDG_CACHE_HOME=tmp+'/.cache')
        proc = subprocess.Popen([binary, '--watch'], cwd=h, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            # Đợi exec hoàn tất trước khi đọc nhãn, tránh đọc nhãn tiến trình cha.
            label = Path(f'/proc/{proc.pid}/attr/current').read_text().strip()
            assert label.removesuffix(' (unconfined)') == 'quota-pulse', f'Nhãn AppArmor không đúng: {label!r}'
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                assert proc.poll() is None, 'Tiến trình watch đã thoát'
                try:
                    snap = json.loads((h / '.cache/quota-pulse/snapshot.json').read_text())
                    p = snap['providerQuotas']['antigravity']
                    if not p['stale'] and len(p['windows']) == 2:
                        print('PASS: nhãn quota-pulse, hai cửa sổ quota mới và bwrap đối chứng bị chặn')
                        return
                except (OSError, ValueError, KeyError):
                    pass
                time.sleep(.2)
            raise AssertionError('Không có hai cửa sổ Antigravity mới trong 60 giây')
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill(); proc.wait()


if __name__ == '__main__':
    main()
