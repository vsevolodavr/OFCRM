import os
import json
import base64
import tempfile
from uuid import uuid4
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from paddleocr import PaddleOCR

from ocr_paddle_runner import crop_money_columns, extract_by_columns, poly_bounds


def create_ocr():
    return PaddleOCR(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        text_detection_model_name="PP-OCRv5_mobile_det",
        text_recognition_model_name="en_PP-OCRv5_mobile_rec",
    )


OCR = create_ocr()
OCR_LOCK = threading.Lock()


def run_ocr(image_path: str = "", image_b64: str = "") -> dict:
    cleanup_paths = []
    path = None
    if image_b64:
        try:
            raw = base64.b64decode(str(image_b64), validate=False)
        except Exception as exc:
            return {"ok": False, "error": f"invalid_image_b64:{exc}", "amounts": [], "raw_text": ""}
        if not raw:
            return {"ok": False, "error": "empty_image_b64", "amounts": [], "raw_text": ""}
        path = Path(tempfile.gettempdir()) / f"ofbot_ocr_{uuid4().hex}.bin"
        path.write_bytes(raw)
        cleanup_paths.append(path)
    else:
        path = Path(str(image_path or ""))
        if not path.exists():
            return {"ok": False, "error": "image_not_found", "amounts": [], "raw_text": ""}
    ocr_path = crop_money_columns(path)
    cleanup_paths.append(ocr_path)
    global OCR
    try:
        with OCR_LOCK:
            try:
                result = OCR.predict(str(ocr_path))
            except Exception:
                traceback.print_exc()
                try:
                    close = getattr(OCR, "close", None)
                    if callable(close):
                        close()
                except Exception:
                    pass
                OCR = create_ocr()
                result = OCR.predict(str(ocr_path))
    finally:
        for p in cleanup_paths:
            try:
                p.unlink(missing_ok=True)
            except Exception:
                pass
    page = result[0] if result else {}
    words = []
    for text, poly, score in zip(page.get("rec_texts") or [], page.get("rec_polys") or [], page.get("rec_scores") or []):
        left, top, width, height = poly_bounds(poly)
        words.append({
            "text": str(text),
            "left": left,
            "top": top,
            "width": width,
            "height": height,
            "conf": float(score or 0) * 100,
        })
    return {
        "ok": True,
        "error": "",
        "amounts": extract_by_columns(words),
        "raw_text": "\n".join(w["text"] for w in words),
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def do_GET(self):
        if self.path != "/health":
            self.send_response(404)
            self.end_headers()
            return
        self._send({"ok": True})

    def do_POST(self):
        if self.path != "/ocr":
            self.send_response(404)
            self.end_headers()
            return
        try:
            length = int(self.headers.get("Content-Length") or "0")
            payload = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            response = run_ocr(str(payload.get("path") or ""), str(payload.get("image_b64") or ""))
        except Exception as exc:
            traceback.print_exc()
            response = {"ok": False, "error": f"ocr_service_error:{exc}", "amounts": [], "raw_text": ""}
        self._send(response)

    def _send(self, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    port = int(os.environ.get("OCR_LISTEN_PORT", "5018"))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.serve_forever()


if __name__ == "__main__":
    main()
