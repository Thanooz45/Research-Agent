from __future__ import annotations

from io import BytesIO
from uuid import uuid4

import docx
import pytest
from openpyxl import Workbook
from PIL import Image
from pptx import Presentation
from pydantic import ValidationError

from app.graph.llm_router import TokenUsage
from app.rag.chunker import chunk_segments
from app.rag.parser import parse_document_segments, validate_file_magic
from app.schemas.contracts import ChatRequest


@pytest.mark.asyncio
async def test_parse_docx_pptx_xlsx_csv():
    # DOCX
    d = docx.Document()
    d.add_paragraph("Annual revenue rose by 18% in 2025.")
    buf = BytesIO()
    d.save(buf)
    segs = await parse_document_segments("report.docx", buf.getvalue())
    assert segs[0].location_label == "Section 1"
    assert "18%" in segs[0].text

    # PPTX
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = "Q4 Strategy"
    slide.placeholders[1].text = "Expand into enterprise accounts."
    buf = BytesIO()
    prs.save(buf)
    segs = await parse_document_segments("deck.pptx", buf.getvalue())
    assert segs[0].location_label == "Slide 1"
    assert "Q4 Strategy" in segs[0].text

    # XLSX
    wb = Workbook()
    ws = wb.active
    ws.title = "Metrics"
    ws.append(["Quarter", "Revenue"])
    ws.append(["Q1", 1200])
    buf = BytesIO()
    wb.save(buf)
    segs = await parse_document_segments("sheet.xlsx", buf.getvalue())
    assert "Sheet 'Metrics'" in segs[0].location_label
    assert "rows 1-2" in segs[0].location_label
    assert "1200" in segs[0].text

    # CSV
    csv_bytes = b"name,score\nAlice,95\nBob,88\n"
    segs = await parse_document_segments("scores.csv", csv_bytes)
    assert segs[0].location_label == "Rows 1-3"
    assert "Alice" in segs[0].text

    chunks = chunk_segments(segs)
    assert chunks[0][3] == "Rows 1-3"


@pytest.mark.asyncio
async def test_parse_image_multimodal(monkeypatch):
    img = Image.new("RGB", (32, 32), color="green")
    buf = BytesIO()
    img.save(buf, format="PNG")
    monkeypatch.setattr("app.rag.parser.settings.gemini_api_key", "test-key")

    async def fake_gen(prompt, system, **kwargs):
        assert kwargs.get("media")
        return "Chart showing 42% growth.", "gemini/test", TokenUsage(10, 5, 15), {}

    monkeypatch.setattr("app.rag.parser.generate_with_usage", fake_gen)
    segs = await parse_document_segments("chart.png", buf.getvalue())
    assert segs[0].location_label == "Image"
    assert "42%" in segs[0].text


def test_validate_file_magic_rejects_bad_files():
    with pytest.raises(ValueError):
        validate_file_magic(".pdf", b"not a pdf")
    with pytest.raises(ValueError):
        validate_file_magic(".docx", b"not a zip")
    with pytest.raises(ValueError):
        validate_file_magic(".png", b"not an image")


def test_chat_request_allows_files_only():
    req = ChatRequest(thread_id="thread-12345678", message="", attachment_ids=[uuid4()])
    assert req.attachment_ids
    with pytest.raises(ValidationError):
        ChatRequest(thread_id="thread-12345678", message="   ", attachment_ids=[])
