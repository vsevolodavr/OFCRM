import json
import re
import sys
from uuid import uuid4
from pathlib import Path

from paddleocr import PaddleOCR
from PIL import Image


MONEY_RE = re.compile(r"[$S]?\s*([0-9]{1,5}(?:[.,:][0-9]{2})?)(?![0-9]|[.,:][0-9])", re.IGNORECASE)
# Keep full width. Narrow crops were clipping the NET cents on real OF screenshots.
# Downstream header/column logic is enough to ignore non-money text.
OF_MONEY_COLUMNS_WIDTH_RATIO = 1.0


def cents(value) -> int:
    try:
        return int(round(float(value or 0) * 100))
    except Exception:
        return 0


def amount(value) -> float:
    return round(cents(value) / 100.0, 2)


def parse_money_candidates(text: str):
    if not text:
        return []
    out = []
    for match in MONEY_RE.finditer(str(text)):
        raw = match.group(0).replace(" ", "")
        raw_value = match.group(1)
        raw_upper = raw.upper()
        has_marker = "$" in raw or raw_upper.startswith("S")
        if not has_marker:
            continue
        value_text = raw_value.replace(",", ".").replace(":", ".")
        try:
            value = float(value_text)
        except ValueError:
            continue
        if value <= 0 or value > 100000:
            continue
        candidates = []
        digits_only = re.sub(r"\D", "", raw_value)
        has_decimal = "." in raw_value or "," in raw_value or ":" in raw_value
        if not has_decimal and len(digits_only) >= 3:
            shifted = amount(int(digits_only) / 100.0)
            if shifted > 0:
                candidates.append(shifted)
        direct = amount(value)
        if direct > 0 and direct not in candidates:
            candidates.append(direct)
        out.append(candidates)
    return out


def choose_net(amount_candidates, fee_candidates, net_candidates):
    """Решение для одной строки таблицы.

    Приоритет:
      1. Если OCR прочитал NET напрямую и он валиден относительно AMOUNT/FEE
         (отклонение от AMOUNT-FEE < 8%, либо без AMOUNT/FEE — net в разумных пределах) — берём NET.
      2. Если NET не прочитан, но есть AMOUNT и FEE с правдоподобной комиссией OF (12..28%) —
         возвращаем computed NET = AMOUNT - FEE.
      3. Иначе None.
    """
    nets = [n for n in (net_candidates or []) if n and n > 0]
    amounts = [a for a in (amount_candidates or []) if a and a > 0]
    fees = [f for f in (fee_candidates or []) if f and f > 0]

    # 1. Если есть OCR NET — пытаемся валидировать через AMOUNT/FEE
    for net in nets:
        for am in amounts:
            for fee in fees:
                expected = amount(am - fee)
                fee_rate = fee / am if am else 0
                if expected <= 0 or not (0.12 <= fee_rate <= 0.28):
                    continue
                if abs(net - expected) / expected < 0.08:
                    return amount(net)
        # NET без AMOUNT/FEE — принимаем если разумный
        if not amounts and not fees:
            return amount(net)

    # 2. Fallback: NET = AMOUNT - FEE
    for am in amounts:
        for fee in fees:
            expected = amount(am - fee)
            fee_rate = fee / am if am else 0
            if expected <= 0 or not (0.12 <= fee_rate <= 0.28):
                continue
            return expected

    # 3. Last-resort NET fallback. Real OF screenshots can have AMOUNT/FEE OCR damage
    # while the NET column is still readable; the caller only passes NET candidates from
    # the detected/synthesized third money column.
    if nets:
        return amount(nets[0])

    return None


def poly_bounds(poly):
    xs = [int(p[0]) for p in poly]
    ys = [int(p[1]) for p in poly]
    return min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)


def group_rows(tokens):
    rows = []
    for token in sorted(tokens, key=lambda x: (x["cy"], x["cx"])):
        placed = False
        for row in rows:
            if abs(token["cy"] - row["cy"]) <= max(10, row["h"], token["h"]):
                row["items"].append(token)
                row["cy"] = sum(x["cy"] for x in row["items"]) / len(row["items"])
                row["h"] = max(row["h"], token["h"])
                placed = True
                break
        if not placed:
            rows.append({"cy": token["cy"], "h": token["h"], "items": [token]})
    for row in rows:
        row["items"].sort(key=lambda x: x["cx"])
    return rows


def extract_by_columns(words):
    headers = {}
    for w in words:
        clean = w["text"].upper().strip(":,.()-'\"")
        if clean in {"AMOUNT", "AMNT", "AMOUN1", "AMQUNT"} and "amount" not in headers:
            headers["amount"] = w
        elif clean in {"FEE", "FEE.", "FEES", "FE", "FEE,"} and "fee" not in headers:
            headers["fee"] = w
        elif clean in {"NET", "NE1", "NE7", "NEI", "NET.", "INET"} and "net" not in headers:
            headers["net"] = w
    if "amount" not in headers or "fee" not in headers:
        return extract_by_row_triplets(words)

    cols = {name: {"cx": h["left"] + h["width"] / 2, "h": h} for name, h in headers.items()}

    # Если NET-заголовок не распознан, синтезируем его X-позицию по расстоянию AMOUNT→FEE.
    # Колонки в OF-таблице равномерные, NET = FEE.cx + (FEE.cx - AMOUNT.cx).
    if "net" not in cols:
        gap = cols["fee"]["cx"] - cols["amount"]["cx"]
        synth_cx = cols["fee"]["cx"] + gap
        cols["net"] = {"cx": synth_cx, "h": cols["fee"]["h"], "synthetic": True}

    ordered = sorted(cols.items(), key=lambda kv: kv[1]["cx"])
    for i, (_, col) in enumerate(ordered):
        col["lb"] = (ordered[i - 1][1]["cx"] + col["cx"]) / 2 if i > 0 else col["cx"] - 80
        col["rb"] = (ordered[i + 1][1]["cx"] + col["cx"]) / 2 if i < len(ordered) - 1 else col["cx"] + 80

    header_bottom = max(h["top"] + h["height"] for h in headers.values())
    tokens = []
    for w in words:
        if w["top"] <= header_bottom + 2:
            continue
        candidates_list = parse_money_candidates(w["text"])
        if not candidates_list:
            continue
        cx = w["left"] + w["width"] / 2
        for name, col in cols.items():
            if col["lb"] <= cx <= col["rb"]:
                tokens.append({
                    "col": name,
                    "cx": cx,
                    "cy": w["top"] + w["height"] / 2,
                    "h": w["height"],
                    "candidates": candidates_list[0],
                    "text": w["text"],
                })
                break

    found = []
    for row in group_rows(tokens):
        by_col = {}
        for item in row["items"]:
            by_col.setdefault(item["col"], item["candidates"])
        value = choose_net(by_col.get("amount"), by_col.get("fee"), by_col.get("net"))
        if value is not None:
            found.append(value)
    return found or extract_by_row_triplets(words)




def extract_inline_amount_triplets(words):
    """Mobile OF screenshots often merge AMOUNT/FEE/NET into one OCR text blob."""
    found = []
    for w in words:
        groups = parse_money_candidates(w["text"])
        if len(groups) < 2:
            continue
        amounts = [g[0] for g in groups if g]
        if len(amounts) < 2:
            continue
        value = choose_net(
            amounts[0:1],
            amounts[1:2] if len(amounts) >= 2 else [],
            amounts[2:3] if len(amounts) >= 3 else [],
        )
        if value is not None:
            found.append(value)
    return found
def extract_by_row_triplets(words):
    inline = extract_inline_amount_triplets(words)
    if inline:
        return inline
    tokens = []
    for w in words:
        candidates_list = parse_money_candidates(w["text"])
        if not candidates_list:
            continue
        if len(candidates_list) >= 2:
            step = max(w["width"] / len(candidates_list), 1)
            for i, cands in enumerate(candidates_list):
                tokens.append({
                    "cx": w["left"] + step * (i + 0.5),
                    "cy": w["top"] + w["height"] / 2,
                    "h": w["height"],
                    "candidates": cands,
                    "text": w["text"],
                })
            continue
        tokens.append({
            "cx": w["left"] + w["width"] / 2,
            "cy": w["top"] + w["height"] / 2,
            "h": w["height"],
            "candidates": candidates_list[0],
            "text": w["text"],
        })
    found = []
    for row in group_rows(tokens):
        money = [item["candidates"] for item in row["items"]]
        if len(money) >= 3:
            value = choose_net(money[0], money[1], money[2])
            if value is not None:
                found.append(value)
        elif len(money) == 2:
            # If AMOUNT is lost but FEE and NET remain, OF rows still have NET as the
            # larger second value (for example Tesseract can read $5.00 $1.00 $4.00
            # as $00 $100 $400).
            first = money[0][0] if money[0] else None
            second = money[1][0] if money[1] else None
            if first and second and second > first:
                found.append(amount(second))
    return found


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "missing_image_path", "amounts": [], "raw_text": ""}))
        return 2
    image_path = Path(sys.argv[1])
    if not image_path.exists():
        print(json.dumps({"ok": False, "error": "image_not_found", "amounts": [], "raw_text": ""}))
        return 2

    ocr = PaddleOCR(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        text_detection_model_name="PP-OCRv5_mobile_det",
        text_recognition_model_name="en_PP-OCRv5_mobile_rec",
    )
    ocr_path = crop_money_columns(image_path)
    try:
        result = ocr.predict(str(ocr_path))
    finally:
        try:
            ocr_path.unlink(missing_ok=True)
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
    raw_text = "\n".join(w["text"] for w in words)
    amounts = extract_by_columns(words)
    print(json.dumps({"ok": True, "error": "", "amounts": amounts, "raw_text": raw_text}, ensure_ascii=False))
    return 0


def crop_money_columns(image_path: Path) -> Path:
    img = Image.open(image_path)
    width, height = img.size
    crop_width = max(1, int(width * OF_MONEY_COLUMNS_WIDTH_RATIO))
    out = image_path.parent / f"{image_path.stem}_moneycols_{uuid4().hex}.png"
    img.crop((0, 0, crop_width, height)).save(out, "PNG")
    return out


if __name__ == "__main__":
    raise SystemExit(main())
