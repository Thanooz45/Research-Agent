from __future__ import annotations

import re
from typing import Any

from fpdf import FPDF
from fpdf.enums import WrapMode

_UNICODE_REPLACEMENTS = {
    "\u2018": "'",
    "\u2019": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u2013": "-",
    "\u2014": "--",
    "\u2026": "...",
    "\u2022": "*",
    "\u00a0": " ",
    "\u2192": "->",
    "\u2197": "^",
}


def _latin_safe(text: str) -> str:
    for src, dst in _UNICODE_REPLACEMENTS.items():
        text = text.replace(src, dst)
    return text.encode("latin-1", errors="replace").decode("latin-1")


def export_markdown(
    *,
    title: str,
    content_markdown: str,
    citations: list[dict[str, Any]] | None = None,
    verdicts: list[dict[str, Any]] | None = None,
) -> bytes:
    lines: list[str] = [f"# {title or 'VerifyLens Export'}", "", content_markdown.strip()]
    if citations:
        lines.extend(["", "## Sources", ""])
        for c in citations:
            cid = c.get("citation_id", "")
            ctitle = c.get("title", "Source")
            loc = c.get("location_label") or (f"Page {c['page']}" if c.get("page") else "")
            url = c.get("source_url")
            ref = f"- **[{cid}]** {ctitle}"
            if loc:
                ref += f" ({loc})"
            if url:
                ref += f" - {url}"
            lines.append(ref)
            if c.get("quote"):
                lines.append(f"  > {str(c['quote']).strip()}")
    if verdicts:
        lines.extend(["", "## Claim Verification", ""])
        for v in verdicts:
            status = str(v.get("status", "")).upper()
            conf = round(float(v.get("confidence", 0)) * 100)
            lines.append(f"- **{status}** ({conf}%): {v.get('claim', '')}")
            if v.get("rationale"):
                lines.append(f"  - {v['rationale']}")
    return ("\n".join(lines).strip() + "\n").encode("utf-8")


def export_pdf(
    *,
    title: str,
    content_markdown: str,
    citations: list[dict[str, Any]] | None = None,
    verdicts: list[dict[str, Any]] | None = None,
) -> bytes:
    pdf = FPDF()
    pdf.set_margins(16, 16, 16)
    pdf.set_auto_page_break(auto=True, margin=16)
    pdf.add_page()

    def write_block(height: float, text: str) -> None:
        pdf.set_x(pdf.l_margin)
        pdf.multi_cell(pdf.epw, height, _latin_safe(text), wrapmode=WrapMode.CHAR)

    pdf.set_font("Helvetica", style="B", size=17)
    write_block(8, title or "VerifyLens Research Report")
    pdf.ln(3)

    for raw_line in content_markdown.splitlines():
        line = raw_line.rstrip()
        if not line:
            pdf.ln(3)
            continue
        if line.startswith("### "):
            pdf.set_font("Helvetica", style="B", size=12)
            write_block(6, line[4:])
        elif line.startswith("## "):
            pdf.ln(2)
            pdf.set_font("Helvetica", style="B", size=13)
            write_block(7, line[3:])
        elif line.startswith("# "):
            pdf.ln(2)
            pdf.set_font("Helvetica", style="B", size=15)
            write_block(7, line[2:])
        else:
            cleaned = re.sub(r"\*\*(.+?)\*\*", r"\1", line)
            cleaned = re.sub(r"`([^`]+)`", r"\1", cleaned)
            pdf.set_font("Helvetica", size=10.5)
            write_block(5.5, cleaned)

    if citations:
        pdf.ln(5)
        pdf.set_font("Helvetica", style="B", size=13)
        write_block(7, "Sources")
        pdf.ln(1)
        for c in citations:
            cid = c.get("citation_id", "")
            ctitle = c.get("title", "Source")
            loc = c.get("location_label") or (f"Page {c['page']}" if c.get("page") else "")
            url = c.get("source_url") or ""
            header = f"[{cid}] {ctitle}" + (f" ({loc})" if loc else "") + (f" - {url}" if url else "")
            pdf.set_font("Helvetica", style="B", size=9.5)
            write_block(5, header)
            if c.get("quote"):
                pdf.set_font("Helvetica", style="I", size=9)
                write_block(4.5, f'"{str(c["quote"]).strip()[:500]}"')
            pdf.ln(1)

    if verdicts:
        pdf.ln(4)
        pdf.set_font("Helvetica", style="B", size=13)
        write_block(7, "Claim Verification")
        pdf.ln(1)
        for v in verdicts:
            status = str(v.get("status", "")).upper()
            conf = round(float(v.get("confidence", 0)) * 100)
            pdf.set_font("Helvetica", style="B", size=9.5)
            write_block(5, f"[{status} - {conf}%] {v.get('claim', '')}")
            if v.get("rationale"):
                pdf.set_font("Helvetica", size=9)
                write_block(4.5, str(v["rationale"]))
            pdf.ln(1)

    return bytes(pdf.output())
