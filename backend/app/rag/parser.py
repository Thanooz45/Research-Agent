from __future__ import annotations

import csv
import logging
from dataclasses import dataclass
from io import BytesIO, StringIO

import docx
from openpyxl import load_workbook
from PIL import Image, UnidentifiedImageError
from pptx import Presentation
from pypdf import PdfReader

from app.config import settings
from app.graph.llm_router import MultimodalPart, ProviderError, generate_with_usage

log = logging.getLogger("verifylens.parser")

SUPPORTED_MIME_TYPES: dict[str, str] = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".csv": "text/csv",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}

IMAGE_EXTENSIONS = frozenset({".png", ".jpg", ".jpeg", ".webp"})


@dataclass
class ParsedSegment:
    page_num: int
    location_label: str
    text: str


def validate_file_magic(ext: str, content: bytes) -> None:
    if ext == ".pdf" and not content.startswith(b"%PDF-"):
        raise ValueError("This file does not contain a valid PDF document.")
    if ext in (".docx", ".pptx", ".xlsx") and not content.startswith(b"PK\x03\x04"):
        raise ValueError(f"This file does not appear to be a valid {ext.upper()[1:]} archive.")
    if ext in IMAGE_EXTENSIONS:
        try:
            with Image.open(BytesIO(content)) as img:
                img.verify()
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise ValueError("This image file is invalid or corrupted.") from exc


async def _ocr_pdf_with_gemini(filename: str, content: bytes) -> list[ParsedSegment]:
    if not settings.gemini_api_key:
        raise ValueError("This PDF appears to be scanned (no selectable text) and requires GEMINI_API_KEY for OCR.")
    prompt = (
        f"Extract all readable text, tables, headings, and figures from this scanned PDF ('{filename}'). "
        "Preserve page boundaries by prefixing each page clearly as '--- PAGE N ---' (starting at PAGE 1)."
    )
    text, _model, _usage, _ = await generate_with_usage(
        prompt,
        "Perform faithful OCR and layout-preserving transcription. Do not summarize or invent text.",
        media=[MultimodalPart(mime_type="application/pdf", data=content)],
        temperature=0.0,
    )
    segments: list[ParsedSegment] = []
    parts = text.split("--- PAGE ")
    for chunk in parts:
        chunk = chunk.strip()
        if not chunk:
            continue
        header, _, body = chunk.partition("---")
        try:
            page_num = max(1, int("".join(ch for ch in header if ch.isdigit()) or "1"))
        except ValueError:
            page_num = len(segments) + 1
        clean_body = body.strip() or chunk
        if clean_body:
            segments.append(ParsedSegment(page_num=page_num, location_label=f"Page {page_num}", text=clean_body))
    if not segments and text.strip():
        segments.append(ParsedSegment(page_num=1, location_label="Page 1", text=text.strip()))
    return segments


async def _describe_image_with_gemini(filename: str, ext: str, content: bytes) -> list[ParsedSegment]:
    if not settings.gemini_api_key:
        raise ValueError("Analyzing image attachments requires GEMINI_API_KEY.")
    mime = SUPPORTED_MIME_TYPES[ext]
    prompt = (
        f"Inspect this image ('{filename}') carefully. "
        "1) Transcribe any text, numbers, table cells, labels, or code verbatim. "
        "2) Describe diagrams, charts, UI elements, and key visual details accurately."
    )
    text, _model, _usage, _ = await generate_with_usage(
        prompt,
        "Extract accurate visual details and verbatim OCR text from the image. Never invent details.",
        media=[MultimodalPart(mime_type=mime, data=content)],
        temperature=0.0,
    )
    if not text.strip():
        raise ValueError("No readable information could be extracted from this image.")
    return [ParsedSegment(page_num=1, location_label="Image", text=text.strip())]


def _parse_docx(content: bytes) -> list[ParsedSegment]:
    document = docx.Document(BytesIO(content))
    blocks: list[str] = []
    for para in document.paragraphs:
        if para.text.strip():
            blocks.append(para.text.strip())
    for table in document.tables:
        for row in table.rows:
            cells = [cell.text.strip().replace("\n", " ") for cell in row.cells]
            if any(cells):
                blocks.append(" | ".join(cells))
    segments: list[ParsedSegment] = []
    buf: list[str] = []
    chars = 0
    sec_num = 1
    for blk in blocks:
        if buf and chars + len(blk) > 2800:
            segments.append(ParsedSegment(page_num=sec_num, location_label=f"Section {sec_num}", text="\n".join(buf)))
            sec_num += 1
            buf = []
            chars = 0
        buf.append(blk)
        chars += len(blk)
    if buf:
        segments.append(ParsedSegment(page_num=sec_num, location_label=f"Section {sec_num}", text="\n".join(buf)))
    return segments


def _parse_pptx(content: bytes) -> list[ParsedSegment]:
    prs = Presentation(BytesIO(content))
    segments: list[ParsedSegment] = []
    for idx, slide in enumerate(prs.slides, 1):
        lines: list[str] = []
        for shape in slide.shapes:
            if getattr(shape, "has_text_frame", False) and shape.text_frame:
                txt = shape.text_frame.text.strip()
                if txt:
                    lines.append(txt)
            if getattr(shape, "has_table", False) and shape.table:
                for row in shape.table.rows:
                    cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                    if any(cells):
                        lines.append(" | ".join(cells))
        if getattr(slide, "has_notes_slide", False) and slide.notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                lines.append(f"Speaker notes: {notes}")
        if lines:
            segments.append(ParsedSegment(page_num=idx, location_label=f"Slide {idx}", text="\n".join(lines)))
    return segments


def _parse_xlsx(content: bytes) -> list[ParsedSegment]:
    wb = load_workbook(BytesIO(content), read_only=True, data_only=True)
    segments: list[ParsedSegment] = []
    seg_num = 1
    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            rows_iter = ws.iter_rows(values_only=True)
            rows_clean: list[tuple[int, str]] = []
            for row_idx, row in enumerate(rows_iter, 1):
                vals = ["" if v is None else str(v).strip() for v in row]
                if any(vals):
                    rows_clean.append((row_idx, " | ".join(vals)))
            if not rows_clean:
                continue
            header = rows_clean[0][1]
            batch_size = 35
            for start in range(0, len(rows_clean), batch_size):
                batch = rows_clean[start : start + batch_size]
                first_row = batch[0][0]
                last_row = batch[-1][0]
                lines = [f"Sheet: {sheet_name}"]
                if start > 0:
                    lines.append(f"Columns: {header}")
                lines.extend(f"Row {r_idx}: {r_text}" for r_idx, r_text in batch)
                segments.append(
                    ParsedSegment(
                        page_num=seg_num,
                        location_label=f"Sheet '{sheet_name}' · rows {first_row}-{last_row}",
                        text="\n".join(lines),
                    )
                )
                seg_num += 1
    finally:
        wb.close()
    return segments


def _parse_csv(content: bytes) -> list[ParsedSegment]:
    text = content.decode("utf-8-sig", errors="replace")
    reader = csv.reader(StringIO(text))
    rows_clean: list[tuple[int, str]] = []
    for row_idx, row in enumerate(reader, 1):
        vals = [c.strip() for c in row]
        if any(vals):
            rows_clean.append((row_idx, " | ".join(vals)))
    if not rows_clean:
        return []
    header = rows_clean[0][1]
    segments: list[ParsedSegment] = []
    batch_size = 35
    for idx, start in enumerate(range(0, len(rows_clean), batch_size), 1):
        batch = rows_clean[start : start + batch_size]
        first_row = batch[0][0]
        last_row = batch[-1][0]
        lines = []
        if start > 0:
            lines.append(f"Columns: {header}")
        lines.extend(f"Row {r_idx}: {r_text}" for r_idx, r_text in batch)
        segments.append(
            ParsedSegment(
                page_num=idx,
                location_label=f"Rows {first_row}-{last_row}",
                text="\n".join(lines),
            )
        )
    return segments


def _parse_text(content: bytes) -> list[ParsedSegment]:
    text = content.decode("utf-8-sig", errors="strict")
    lines = text.splitlines()
    segments: list[ParsedSegment] = []
    buf: list[str] = []
    chars = 0
    sec = 1
    for line in lines:
        if buf and chars + len(line) > 3200:
            segments.append(ParsedSegment(page_num=sec, location_label=f"Section {sec}", text="\n".join(buf)))
            sec += 1
            buf = []
            chars = 0
        buf.append(line)
        chars += len(line) + 1
    if buf:
        segments.append(ParsedSegment(page_num=sec, location_label=f"Section {sec}", text="\n".join(buf)))
    return segments


async def parse_document_segments(filename: str, content: bytes) -> list[ParsedSegment]:
    lower = filename.lower()
    ext = "." + lower.rsplit(".", 1)[-1] if "." in lower else ""
    validate_file_magic(ext, content)

    segments: list[ParsedSegment] = []
    if ext == ".pdf":
        reader = PdfReader(BytesIO(content))
        for i, page in enumerate(reader.pages, 1):
            extracted = (page.extract_text() or "").strip()
            if extracted:
                segments.append(ParsedSegment(page_num=i, location_label=f"Page {i}", text=extracted))
        if not any(seg.text.strip() for seg in segments):
            try:
                segments = await _ocr_pdf_with_gemini(filename, content)
            except ProviderError as exc:
                raise ValueError(f"Scanned PDF OCR failed: {exc}") from exc
    elif ext == ".docx":
        segments = _parse_docx(content)
    elif ext == ".pptx":
        segments = _parse_pptx(content)
    elif ext == ".xlsx":
        segments = _parse_xlsx(content)
    elif ext == ".csv":
        segments = _parse_csv(content)
    elif ext in IMAGE_EXTENSIONS:
        try:
            segments = await _describe_image_with_gemini(filename, ext, content)
        except ProviderError as exc:
            raise ValueError(f"Image analysis failed: {exc}") from exc
    else:
        segments = _parse_text(content)

    if not any(seg.text.strip() for seg in segments):
        raise ValueError("The document contains no readable text.")
    return segments


def parse_document(filename: str, content: bytes) -> list[tuple[int, str]]:
    """Synchronous wrapper for simple text/PDF parsing used by legacy callers."""
    if filename.lower().endswith(".pdf"):
        reader = PdfReader(BytesIO(content))
        pages = [(i + 1, page.extract_text() or "") for i, page in enumerate(reader.pages)]
    else:
        pages = [(1, content.decode("utf-8-sig", errors="strict"))]
    if not any(text.strip() for _, text in pages):
        raise ValueError("The document contains no readable text")
    return pages
