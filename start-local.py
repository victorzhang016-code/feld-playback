"""Start the loopback-only taste canvas, reusing a healthy existing instance."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.request
import webbrowser

root = Path(__file__).resolve().parent
private = root / ".backend"
private.mkdir(exist_ok=True)
info_path = private / "server-info.json"
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, default=8765)
parser.add_argument("--no-browser", action="store_true")
args = parser.parse_args()


def healthy_url():
    try:
        info = json.loads(info_path.read_text(encoding="utf-8"))
        url = info["url"]
        if not url.startswith("http://127.0.0.1:"):
            return None
        with opener.open(url + "/api/health", timeout=1) as response:
            return url if json.load(response).get("ok") else None
    except (OSError, ValueError, KeyError):
        return None


url = healthy_url()
if not url:
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    with (private / "server.log").open("a", encoding="utf-8") as output, (private / "server-error.log").open("a", encoding="utf-8") as error:
        process = subprocess.Popen([sys.executable, "-u", str(root / "server.py"), "--port", str(args.port)],
                                   cwd=root, stdout=output, stderr=error, creationflags=flags)
    for _ in range(40):
        time.sleep(.25)
        url = healthy_url()
        if url:
            break
        if process.poll() is not None:
            break
if not url:
    raise SystemExit("本地服务启动失败，请查看 .backend/server-error.log。")
print(url)
if not args.no_browser:
    webbrowser.open(url)
