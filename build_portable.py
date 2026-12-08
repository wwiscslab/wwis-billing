#!/usr/bin/env python3
"""Build the single-file, offline version of the WWIS billing app.

Reads index.html plus assets/styles.css, assets/data.js, assets/app.js and
assets/crest.svg, then writes WWIS-Billing-System.html with everything inlined.
Run:  python build_portable.py
"""
from pathlib import Path
import base64
import re

ROOT = Path(__file__).parent
crest = (ROOT / "assets" / "crest.svg").read_text(encoding="utf-8")
crest_uri = "data:image/svg+xml;base64," + base64.b64encode(crest.encode("utf-8")).decode("ascii")
css = (ROOT / "assets" / "styles.css").read_text(encoding="utf-8")
data_js = (ROOT / "assets" / "data.js").read_text(encoding="utf-8")
app_js = (ROOT / "assets" / "app.js").read_text(encoding="utf-8")
html = (ROOT / "index.html").read_text(encoding="utf-8")

html = re.sub(r'\s*<link rel="manifest"[^>]*>', "", html)
html = html.replace(
    '<link rel="icon" href="assets/crest.svg" type="image/svg+xml">',
    f'<link rel="icon" href="{crest_uri}" type="image/svg+xml">',
)
html = html.replace(
    '<link rel="stylesheet" href="assets/styles.css">',
    "<style>\n" + css + "\n</style>",
)
html = html.replace(
    '<script src="assets/data.js"></script>',
    "<script>\n" + data_js + "\n</script>",
)
html = html.replace(
    '<script src="assets/app.js"></script>',
    "<script>\n" + app_js + "\n</script>",
)
html = html.replace("assets/crest.svg", crest_uri)

out = ROOT / "WWIS-Billing-System.html"
out.write_text(html, encoding="utf-8")
print(f"Built {out.name} ({out.stat().st_size / 1024:.1f} KB)")
