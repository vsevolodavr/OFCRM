#!/usr/bin/env python3
"""Lightweight proxy on :5017 — starts Paddle OCR on demand, proxies to :5018."""
from __future__ import annotations

import http.client
import json
import os
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

LISTEN_HOST = os.environ.get("OCR_PROXY_HOST", "127.0.0.1")
LISTEN_PORT = int(os.environ.get("OCR_PROXY_PORT", "5017"))
BACKEND_HOST = "127.0.0.1"
BACKEND_PORT = int(os.environ.get("OCR_BACKEND_PORT", "5018"))
WAKE_FILE = Path(os.environ.get("OCR_WAKE_UNTIL_FILE", "/var/run/of_ocr_wake_until"))
WAKE_SECONDS = int(os.environ.get("OCR_WAKE_SECONDS", str(30 * 60)))
START_TIMEOUT = int(os.environ.get("OCR_START_TIMEOUT", "60"))
UNIT = os.environ.get("OCR_SYSTEMD_UNIT", "of_ocr_paddle.service")

_START_LOCK = threading.Lock()

ALLOWED_IPS = {ip.strip() for ip in (os.environ.get("OCR_ALLOWED_IPS", "") or "").split(",") if ip.strip()}


def _client_allowed(client_ip: str) -> bool:
    if client_ip in {"127.0.0.1", "::1"}:
        return True
    if not ALLOWED_IPS:
        return LISTEN_HOST in {"0.0.0.0", "::"}
    return client_ip in ALLOWED_IPS


def _run(cmd: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True)


def _paddle_active() -> bool:
    return _run(["systemctl", "is-active", "--quiet", UNIT]).returncode == 0


def _paddle_start() -> None:
    with _START_LOCK:
        if _paddle_active():
            return
        result = _run(["systemctl", "start", UNIT])
        if result.returncode != 0:
            raise RuntimeError(result.stderr.strip() or "systemctl start failed")
        WAKE_FILE.write_text(str(int(time.time()) + WAKE_SECONDS), encoding="utf-8")


def _wait_backend() -> bool:
    deadline = time.time() + START_TIMEOUT
    while time.time() < deadline:
        if not _paddle_active():
            return False
        try:
            conn = http.client.HTTPConnection(BACKEND_HOST, BACKEND_PORT, timeout=3)
            conn.request("GET", "/health")
            resp = conn.getresponse()
            resp.read()
            if resp.status == 200:
                return True
        except Exception:
            pass
        time.sleep(1)
    return False


def _proxy_request(method: str, path: str, headers: dict, body: bytes | None) -> tuple[int, bytes, str]:
    conn = http.client.HTTPConnection(BACKEND_HOST, BACKEND_PORT, timeout=120)
    conn.request(method, path, body=body, headers=headers)
    resp = conn.getresponse()
    data = resp.read()
    content_type = resp.getheader("Content-Type") or "application/json; charset=utf-8"
    return resp.status, data, content_type


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def _reject_client(self) -> bool:
        client_ip = (self.client_address[0] or "").split("%")[-1]
        if _client_allowed(client_ip):
            return False
        self._send_json(403, {"ok": False, "error": "ocr_client_forbidden", "amounts": [], "raw_text": ""})
        return True

    def do_GET(self):
        if self._reject_client():
            return
        if self.path != "/health":
            self.send_error(404)
            return
        payload = {"ok": True, "standby": not _paddle_active()}
        self._send_json(200, payload)

    def do_POST(self):
        if self._reject_client():
            return
        if self.path != "/ocr":
            self.send_error(404)
            return
        try:
            _paddle_start()
        except Exception as exc:
            self._send_json(503, {"ok": False, "error": f"ocr_start_failed:{exc}", "amounts": [], "raw_text": ""})
            return
        if not _wait_backend():
            self._send_json(
                503,
                {"ok": False, "error": "ocr_warmup_timeout", "amounts": [], "raw_text": ""},
            )
            return
        length = int(self.headers.get("Content-Length") or "0")
        body = self.rfile.read(length) if length else None
        headers = {"Content-Type": self.headers.get("Content-Type") or "application/json"}
        try:
            status, data, content_type = _proxy_request("POST", "/ocr", headers, body)
        except Exception as exc:
            self._send_json(503, {"ok": False, "error": f"ocr_proxy_error:{exc}", "amounts": [], "raw_text": ""})
            return
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    server = ThreadingHTTPServer((LISTEN_HOST, LISTEN_PORT), Handler)
    server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(0)
