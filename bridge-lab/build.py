#!/usr/bin/env python3
"""Builds Bridge Lab into one self-contained HTML file.

index.html     – full HTML document for GitHub Pages or opening locally
artifact.html  – the same page without the outer document tags
"""
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"
SCRIPTS = ["engine.js", "levels.js", "templates.js", "ui.js"]


def build():
    app = (SRC / "app.html").read_text(encoding="utf-8")
    js = "\n".join((SRC / name).read_text(encoding="utf-8") for name in SCRIPTS)
    scripts = "<script>\n" + js.replace("</script", "<\\/script") + "\n</script>"
    content = app.replace("<!--SCRIPTS-->", scripts)

    head, body = content.split("</style>\n", 1)
    head += "</style>\n"
    page = (
        "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
        + head
        + "</head>\n<body>\n"
        + body
        + "</body>\n</html>\n"
    )
    (ROOT / "index.html").write_text(page, encoding="utf-8")
    (ROOT / "artifact.html").write_text(content, encoding="utf-8")
    print(f"index.html {len(page)//1024} KB, artifact.html {len(content)//1024} KB")


if __name__ == "__main__":
    build()
