from pathlib import Path

import markdown
from weasyprint import HTML


ROOT = Path(__file__).resolve().parents[1]
source = ROOT / "docs" / "WHATSAPP_COMMUNITIES_SPECIFICATION.md"
output = ROOT / "docs" / "WHATSAPP_COMMUNITIES_SPECIFICATION.pdf"

body = markdown.markdown(
    source.read_text(encoding="utf-8"),
    extensions=["tables", "fenced_code"],
)

html = f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    @page {{ size: A4; margin: 18mm; }}
    body {{ font-family: "DejaVu Sans", sans-serif; color: #202124; font-size: 10pt; line-height: 1.42; }}
    h1 {{ font-size: 24pt; color: #075e54; }}
    h2 {{ font-size: 16pt; color: #128c7e; page-break-after: avoid; }}
    h3 {{ font-size: 12pt; page-break-after: avoid; }}
    table {{ width: 100%; border-collapse: collapse; margin: 12px 0; }}
    th {{ background: #128c7e; color: white; }}
    th, td {{ border: 1px solid #ccd4d4; padding: 5px; text-align: left; vertical-align: top; }}
    tr:nth-child(even) td {{ background: #f4f8f7; }}
    pre {{ background: #f3f3f3; border-left: 4px solid #25d366; padding: 10px; white-space: pre-wrap; }}
    code {{ font-family: "DejaVu Sans Mono", monospace; font-size: 8.5pt; }}
  </style>
</head>
<body>{body}</body>
</html>"""

HTML(string=html, base_url=str(ROOT)).write_pdf(str(output))
print(output)
