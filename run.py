from __future__ import annotations

import argparse
import functools
import json
import sys
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ORDER_PATH = ROOT / "data" / "order.json"
PDF_PATH = ROOT / "assets" / "invoice-demo.pdf"
EXPECTED_TOTAL_KOPECKS = 13_178_600  # контрольная сумма из задания
REQUIRED_FILES = ("index.html", "styles.css", "app.js")


def fmt(kopecks: int) -> str:
    rub, kop = divmod(kopecks, 100)
    return f"{rub:,}".replace(",", " ") + f",{kop:02d} ₽"


def validate() -> list[str]:
    """Возвращает список ошибок; пустой список — данные корректны."""
    errors: list[str] = []

    for name in REQUIRED_FILES:
        if not (ROOT / name).is_file():
            errors.append(f"Нет файла {name}")

    try:
        order = json.loads(ORDER_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return errors + [f"Не удалось прочитать {ORDER_PATH.name}: {exc}"]

    items = order.get("items", [])
    if len(items) != order.get("totalCount"):
        errors.append(f"totalCount={order.get('totalCount')}, а позиций {len(items)}")

    ids = [i.get("id") for i in items]
    if len(set(ids)) != len(ids):
        errors.append("id позиций не уникальны")

    matched = [i for i in items if i.get("status") == "matched"]
    pending = [i for i in items if i.get("status") == "pending"]
    if len(matched) != order.get("processedCount"):
        errors.append(f"processedCount={order.get('processedCount')}, подобранных {len(matched)}")
    if len(matched) + len(pending) != len(items):
        errors.append("Есть позиции с неизвестным status (ожидаются matched/pending)")

    running = 0
    for it in matched:
        n = it["id"]
        for field in ("supplierName", "supplierSku", "unitPriceKopecks", "lineTotalKopecks", "shippingEta"):
            if it.get(field) in (None, ""):
                errors.append(f"Позиция {n}: пустое поле {field}")
        qty, price, line = it.get("quantity"), it.get("unitPriceKopecks"), it.get("lineTotalKopecks")
        if isinstance(qty, int) and isinstance(price, int) and isinstance(line, int):
            if qty * price != line:
                errors.append(f"Позиция {n}: {qty} × {price} ≠ {line}")
            running += line
        else:
            errors.append(f"Позиция {n}: количество и суммы должны быть целыми (копейки)")

    for it in pending:
        for field in ("supplierName", "supplierSku", "unitPriceKopecks", "lineTotalKopecks", "shippingEta"):
            if it.get(field) is not None:
                errors.append(f"Позиция {it['id']} (pending): поле {field} должно быть null, а не {it[field]!r}")

    if running != order.get("totalKopecks"):
        errors.append(f"Сумма позиций {running} ≠ totalKopecks {order.get('totalKopecks')}")
    if order.get("totalKopecks") != EXPECTED_TOTAL_KOPECKS:
        errors.append(f"totalKopecks {order.get('totalKopecks')} ≠ ожидаемых {EXPECTED_TOTAL_KOPECKS}")

    payer = order.get("payer", {})
    if not payer.get("isFictional"):
        errors.append("payer.isFictional должен быть true")
    if not order.get("invoice", {}).get("isTraining"):
        errors.append("invoice.isTraining должен быть true")

    filename = order.get("invoice", {}).get("filename", "")
    if filename != PDF_PATH.name:
        errors.append(f"invoice.filename={filename!r}, ожидается {PDF_PATH.name!r}")
    if not PDF_PATH.is_file():
        errors.append(f"Нет файла {PDF_PATH.relative_to(ROOT)}")
    elif PDF_PATH.read_bytes()[:5] != b"%PDF-":
        errors.append("assets/invoice-demo.pdf не похож на PDF (нет сигнатуры %PDF-)")

    if not errors:
        print(f"OK: позиций {len(items)}, подобрано {len(matched)}, "
              f"сумма {fmt(running)} совпадает с order.json, PDF на месте.")
    return errors


class Handler(SimpleHTTPRequestHandler):
    """Статика без кэша"""

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt_: str, *args) -> None:  # короче лог
        sys.stderr.write(f"  {self.address_string()} {fmt_ % args}\n")


def serve(port: int, open_browser: bool) -> None:
    handler = functools.partial(Handler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        url = f"http://127.0.0.1:{port}/"
        print(f"Кабинет покупателя: {url}  (Ctrl+C — остановить)")
        print(f"Демо-состояния: {url}?state=A | B | C | D")
        if open_browser:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nОстановлено.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--check", action="store_true", help="только проверить данные")
    parser.add_argument("--open", action="store_true", help="открыть браузер")
    args = parser.parse_args()

    errors = validate()
    if errors:
        print("Ошибки данных:", *[f"  - {e}" for e in errors], sep="\n", file=sys.stderr)
        return 1
    if args.check:
        return 0
    serve(args.port, args.open)
    return 0


if __name__ == "__main__":
    sys.exit(main())
