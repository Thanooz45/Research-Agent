from io import BytesIO

from pypdf import PdfReader


def parse_document(filename: str, content: bytes) -> list[tuple[int, str]]:
    if filename.lower().endswith(".pdf"):
        reader = PdfReader(BytesIO(content))
        pages = [(i + 1, page.extract_text() or "") for i, page in enumerate(reader.pages)]
    else:
        pages = [(1, content.decode("utf-8-sig", errors="strict"))]
    if not any(text.strip() for _, text in pages):
        raise ValueError("The document contains no readable text")
    return pages
