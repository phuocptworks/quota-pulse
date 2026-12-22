#!/usr/bin/python3
"""Chạy binary thật qua các đợt mất mạng giả lập và đo thời gian hồi phục quota Antigravity.

Dùng HOME tạm và CLI giả, đồng hồ thật, các kịch bản chạy song song (khoảng 12 phút).
  python3 tests/outage_recovery.py <binary> [--quick] [--expect-fail]
"""
import argparse, json, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SHORT, LONG = 150, 345  # dưới ngưỡng freshness 180 giây; 240 + 60 + 15 giây cộng dự phòng
CLI = '''#!/usr/bin/python3 -I
import json, sys, time
from pathlib import Path
h = Path.home(); now = time.time()
with (h / 'calls').open('a') as f: f.write(f'{now}\\n')
start, end, text = json.loads((h / 'plan').read_text()) if (h / 'plan').exists() else (0, 0, '')
if start <= now < end:
    print(text, file=sys.stderr, flush=True)
    time.sleep(60)
time.sleep(1)
b = [dict(window=w, remaining_fraction=0.6) for w in ('5h', 'weekly')]
print(json.dumps(dict(command=dict(data=dict(groups=[dict(name='Gemini Models', buckets=b)])))))
'''


def read(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def scenario(binary, name, duration, text='', watch=None):
    """Mất mạng bắt đầu 28 giây sau mẫu Ok đầu tiên. watch: chỉ quan sát, không chờ hồi phục."""
    with tempfile.TemporaryDirectory(prefix='qp-outage-') as tmp:
        h = Path(tmp)
        for d in ('.gemini/config', '.config/quota-pulse', 'run'):
            (h / d).mkdir(parents=True)
        (h / '.config/quota-pulse/settings.json').write_text(
            json.dumps(dict(enabledProviders=['antigravity'], refreshIntervalSec=60)))
        (h / 'agy').write_text(CLI); (h / 'agy').chmod(0o700)
        env = dict(HOME=tmp, PATH=tmp, TMPDIR=tmp, XDG_RUNTIME_DIR=tmp + '/run',
                   XDG_CONFIG_HOME=tmp + '/.config', XDG_CACHE_HOME=tmp + '/.cache')
        cache = h / '.cache/quota-pulse'
        proc = subprocess.Popen([binary, '--watch'], cwd=h, env=env,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            begun, first, down, up, last = time.time(), None, None, None, None
            seen, wrong = [], 0
            while True:
                time.sleep(.2)
                now = time.time()
                assert proc.poll() is None, 'dịch vụ đã thoát'
                snap = read(cache / 'snapshot.json')
                if not snap or snap['updatedAt'] == last:
                    assert now - begun < (duration if up is None else up - begun) + 700, 'quá thời gian chờ'
                    if watch and down and now - down > watch:
                        break
                    continue
                last = snap['updatedAt']
                p = snap['providerQuotas']['antigravity']
                good = not p['stale'] and len(p['windows']) == 2
                if good and first is None:
                    first = now; down, up = now + 28, now + 28 + duration
                    (h / 'plan').write_text(json.dumps([down, up, text]))
                elif good and now > up:
                    break
                elif not good:
                    s = read(cache / 'antigravity/sample.json') or {}
                    seen.append((s.get('result', {}).get('Err'), s.get('delay')))
                    wrong += bool(p['windows'])  # không được giữ số cũ khi đang lỗi
            calls = [float(x) for x in (h / 'calls').read_text().split()]
            return dict(name=name, outage=duration, gap=round(now - first), counted=round(now - first - duration),
                        recovery=round(now - up), seen=seen, wrong=wrong,
                        calls=sum(down <= c for c in calls), watch=watch)
        finally:
            proc.kill(); proc.wait()


def main():
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument('binary', type=lambda p: str(Path(p).resolve(strict=True)))
    a.add_argument('--quick', action='store_true', help='chỉ hai đợt mất mạng 142 và 206 giây')
    a.add_argument('--expect-fail', action='store_true', help='đối chứng: đạt khi có ít nhất một kịch bản trượt')
    a = a.parse_args()
    jobs = [('mất mạng', d, '', None) for d in ((142, 206) if a.quick else (60, 100, 142, 175, 206, 240, 290))]
    if not a.quick:
        jobs += [('mất mạng lâu', 350, '', None),
                 ('treo kèm 429', 200, 'HTTP 429\nRetry-After: 355', 200),
                 ('treo kèm xác minh', 200, 'VALIDATION_REQUIRED', 200)]
    compile(CLI, "fake-agy", "exec")
    failed = 0
    with ThreadPoolExecutor(len(jobs)) as pool:
        for r in pool.map(lambda j: scenario(a.binary, *j), jobs):
            if r['watch']:
                reason, delay = ('Rate', 355) if '429' in r['name'] else ('Verify', 900)
                ok = r['calls'] == 1 and len(r['seen']) >= 2 and set(r['seen']) == {(reason, delay)}
            elif r['outage'] < 300:
                ok = r['counted'] <= SHORT
            else:
                ok = r['recovery'] <= LONG and ('Timeout', 240) in r['seen'] and r['calls'] <= 6
            ok = ok and not r['wrong']
            failed += not ok
            detail = '' if r['watch'] else f"khoảng trống {r['gap']}s, còn tính {r['counted']}s, sau khi có mạng {r['recovery']}s, "
            print(f"{'PASS' if ok else 'FAIL'} {r['name']} {r['outage']}s: {detail}gọi CLI {r['calls']} lần, {r['seen']}", flush=True)
    sys.exit(not failed if a.expect_fail else bool(failed))


if __name__ == '__main__':
    main()
