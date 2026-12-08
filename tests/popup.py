"""Kiểm thử popup trên Xvfb riêng; không dùng DISPLAY desktop thật."""
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path

assert os.environ.get("DISPLAY", "").startswith(":")
root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="quota-pulse-ui-") as runtime:
    env = dict(os.environ, XDG_RUNTIME_DIR=runtime, XDG_CACHE_HOME=runtime, XDG_CONFIG_HOME=runtime, XDG_DATA_HOME=runtime,
               WEBKIT_DISABLE_DMABUF_RENDERER="1", WEBKIT_DISABLE_COMPOSITING_MODE="1")
    proc = subprocess.Popen([str(root / "target/debug/quota-pulse")], env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    try:
        window = None
        for _ in range(100):
            tree = subprocess.check_output(["xwininfo", "-root", "-tree"], env=env, text=True)
            match = re.search(r'(0x[0-9a-f]+) "Quota Pulse"', tree)
            if match and Path(runtime, "quota-pulse.sock").exists():
                window = match[1]
                break
            if proc.poll() is not None:
                raise RuntimeError(proc.stderr.read().decode()[:1000])
            time.sleep(0.1)
        assert window, "Không xuất hiện cửa sổ Tauri"
        for flag, expected in [("--hide-popup", "IsUnMapped"), ("--show-popup", "IsViewable"), ("--toggle-popup", "IsUnMapped"), ("--toggle-popup", "IsViewable")]:
            subprocess.run([str(root / "target/debug/quota-pulse"), flag], env=env, check=True, timeout=5)
            for _ in range(30):
                state = subprocess.check_output(["xwininfo", "-id", window], env=env, text=True)
                if f"Map State: {expected}" in state:
                    break
                time.sleep(0.1)
            assert f"Map State: {expected}" in state, (flag, state)
        time.sleep(3)
        subprocess.run(["import", "-window", window, str(root / "docs/popup-xvfb.png")], env=env, check=True)
        print("Tauri thật: mở, ẩn, hiện và hai lần toggle đạt trên Xvfb riêng")
    finally:
        proc.terminate()
        proc.wait(timeout=5)
