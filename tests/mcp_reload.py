"""Chạy python3 tests/mcp_reload.py <gói.deb> với bubblewrap, không sửa /usr thật."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

LIB = Path("/usr/lib/quota-pulse")
EXE = LIB / "quota-pulse"
MARK = LIB / "mcp-resume-v1"


def check(version, source):
    with subprocess.Popen([EXE, "--mcp"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          text=True, env={"HOME": "/tmp"}) as child:
        def send(method, params, key=None):
            msg = dict(jsonrpc="2.0", method=method, params=params)
            if key is not None:
                msg["id"] = key
            print(json.dumps(msg), file=child.stdin, flush=True)

        def receive(key):
            reply = json.loads(child.stdout.readline())
            assert reply["id"] == key and "result" in reply, reply
            return reply["result"]

        proc = Path(f"/proc/{child.pid}/exe")
        send("initialize", {"protocolVersion": version}, 1)
        assert receive(1)["protocolVersion"] == version
        send("notifications/initialized", {})
        send("ping", {}, 2)
        receive(2)
        initial = proc.stat().st_ino
        assert initial == EXE.stat().st_ino

        def replace(path):
            tmp = LIB / "pkg-new"
            shutil.copyfile(path, tmp)
            tmp.chmod(0o755)
            tmp.replace(EXE)

        # Cài dở và hạ cấp thiếu dấu tương thích đều phải phục vụ bằng bản cũ.
        MARK.unlink()
        replace(source)
        send("tools/list", {}, 3)
        assert receive(3)["tools"][0]["name"] == "get_quota"
        assert proc.stat().st_ino == initial

        for n in range(2):
            if n:
                MARK.unlink()
                replace(source)
            os.link(EXE, MARK)
            old = proc.stat().st_ino
            for key in range(4, 36):
                send("tools/call", {"name": "get_quota", "arguments": {}}, key)
            for key in range(4, 36):
                result = receive(key)
                assert not result["isError"]
                assert ("structuredContent" in result) == (version >= "2025-06-18")
                if key == 4:
                    assert old != proc.stat().st_ino == EXE.stat().st_ino
        child.stdin.close()
        assert child.wait(timeout=3) == 0
        print(version, "OK", child.pid)


if __name__ == "__main__":
    if sys.argv[1] == "--isolated":
        # Thư mục tạm phải được bind riêng trước khi thử thay tệp.
        assert os.path.samefile(LIB, sys.argv[2]) and LIB != Path(sys.argv[2]) and os.stat(LIB).st_uid == os.getuid() and os.getuid() != 0
        check(sys.argv[3], sys.argv[4])
    else:
        for version in ["2024-11-05", "2025-06-18", "2025-11-25"]:
            with tempfile.TemporaryDirectory() as folder:
                subprocess.run(["dpkg-deb", "-x", sys.argv[1], folder], check=True)
                lib = Path(folder) / LIB.relative_to("/")
                assert (lib / EXE.name).samefile(lib / MARK.name)
                source = Path(folder) / "binary"
                shutil.copyfile(lib / EXE.name, source)
                subprocess.run(["bwrap", "--ro-bind", "/", "/", "--bind", lib, LIB,
                                "--die-with-parent", sys.executable, __file__, "--isolated",
                                lib, version, source], check=True, timeout=20)
