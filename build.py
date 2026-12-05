#!/usr/bin/env python3
"""Сборка одного автономного HTML-файла «Картина места (БКМ) + МАРСИ».
CSS, разметка и все JS-модули встраиваются внутрь файла — внешних зависимостей нет."""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / "src"
# результат по умолчанию — index.html рядом со сборщиком; можно указать свой путь аргументом
OUT = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "index.html"

ORDER = [
    "util.js",
    "graph.js",
    "embedder.js",
    "data.js",
    "engine.js",
    "marsi-data.js",
    "marsi.js",
    "ui.js",
    "graph-view.js",
    "timeline.js",
    "views/place.js",
    "views/research.js",
    "views/review.js",
    "views/marsi.js",
    "views/method.js",
    "app.js",
]


def read(rel: str) -> str:
    return (SRC / rel).read_text(encoding="utf-8")


def main() -> int:
    css = read("style.css")
    body = read("body.html")
    parts = []
    for name in ORDER:
        code = read("js/" + name)
        if "</script" in code.lower():
            sys.exit(f"в {name} найден закрывающий тег script — сборка прервана")
        parts.append(f"/* ===== {name} ===== */\n{code}")
    js = "\n".join(parts)

    html = f"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Картина места · БКМ + МАРСИ</title>
<meta name="description" content="Учебная интерактивная среда «Картина места»: место M, событийная шкала времени t, аспекты A и подъаспекты An, факты K, экспертиза сообщества; движок состояний МАРСИ. Автономный HTML-файл.">
<meta name="color-scheme" content="dark">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%230d1117' stroke='%2358a6ff' stroke-width='2'/%3E%3Ccircle cx='11' cy='13' r='3' fill='%2358a6ff'/%3E%3Ccircle cx='21' cy='20' r='4' fill='%239b7fe0'/%3E%3Cpath d='M13 15 L18 18' stroke='%23d7dde6' stroke-width='1.5'/%3E%3C/svg%3E">
<style>
{css}
</style>
</head>
<body>
{body}
<script>
{js}
</script>
</body>
</html>
"""
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    size = len(html.encode("utf-8"))
    ext = re.findall(r'(?:src|href)="(https?://[^"]+)"', html)
    print(f"записан {OUT} · {size / 1024:.0f} КБ · внешних ссылок в тегах: {len(ext)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
