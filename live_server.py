"""Local live analysis server. Run python live_server.py and open localhost:8946."""
import json
import re
import shutil
import subprocess
import threading
import time
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

ROOT = Path(__file__).resolve().parent / "dist"
streams = {}
lock = threading.Lock()

def video_id(url):
    parsed = urlsplit(url)
    host = parsed.hostname
    if parsed.scheme != "https" or host not in {"youtu.be", "youtube.com", "www.youtube.com", "m.youtube.com"}:
        return None
    if host == "youtu.be":
        key = parsed.path[1:]
    elif parsed.path == "/watch":
        key = parse_qs(parsed.query).get("v", [""])[0]
    elif parsed.path.startswith("/live/"):
        key = parsed.path[6:]
    else:
        return None
    return key if re.fullmatch(r"[a-zA-Z0-9_-]{11}", key) else None

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_POST(self):
        if self.path != "/api/live" or self.headers.get("Content-Type") != "application/json":
            return self.send_error(400)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 1 <= size <= 4096:
                return self.send_error(400)
            key = video_id(json.loads(self.rfile.read(size))["url"])
            if not key:
                return self.send_error(400)
            result = subprocess.run([shutil.which("yt-dlp"), "--ignore-config", "--no-playlist", "--socket-timeout", "8", "--retries", "0", "-f", "best[vcodec^=avc1]/bestvideo[vcodec^=avc1]", "--print", "%(is_live)s", "--get-url", "https://www.youtube.com/watch?v="+key], capture_output=True, text=True, timeout=35)
            lines = result.stdout.strip().splitlines()
            url = next((line for line in lines if line.startswith("https://")), None)
            if result.returncode or not url:
                return self.send_error(502, "YouTube stream could not be opened")
            if "True" not in lines:
                return self.send_error(422, "Stream is not currently live")
            token = uuid.uuid4().hex
            with lock:
                for old in list(streams):
                    if streams[old][1] < time.monotonic():
                        del streams[old]
                streams[token] = (url, time.monotonic()+120)
            data = json.dumps({"src":"/stream/"+token}).encode()
            self.send_response(200)
            self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except subprocess.TimeoutExpired:
            self.send_error(504)
        except (ValueError, KeyError, TypeError, AttributeError):
            self.send_error(400)

    def do_GET(self):
        if not self.path.startswith("/stream/"):
            return super().do_GET()
        with lock:
            item = streams.get(self.path[8:])
        if not item or item[1] < time.monotonic():
            return self.send_error(404)
        args = ["ffmpeg","-nostdin","-loglevel","error","-rw_timeout","15000000","-i",item[0],"-map","0:v:0","-an","-c:v","copy","-movflags","frag_keyframe+empty_moov+default_base_moof","-f","mp4","pipe:1"]
        proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        try:
            chunk = proc.stdout.read1(65536)
            if not chunk:
                return self.send_error(502)
            self.send_response(200)
            self.send_header("Content-Type","video/mp4")
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            while chunk:
                self.wfile.write(chunk)
                chunk = proc.stdout.read1(65536)
        except (ConnectionError,OSError):
            pass
        finally:
            proc.kill()
            proc.wait()
            proc.stdout.close()

if __name__ == "__main__":
    if not all(shutil.which(x) for x in ("yt-dlp","ffmpeg")):
        raise SystemExit("yt-dlp and ffmpeg must be on PATH")
    ThreadingHTTPServer(("127.0.0.1",8946),Handler).serve_forever()
