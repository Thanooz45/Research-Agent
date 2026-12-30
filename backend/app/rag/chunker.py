from __future__ import annotations

from app.rag.parser import ParsedSegment


def chunk_pages(pages: list[tuple[int, str]], size: int = 1100, overlap: int = 150) -> list[tuple[int, int, str]]:
    result: list[tuple[int, int, str]] = []
    index = 0
    for page, text in pages:
        cleaned = " ".join(text.split())
        if not cleaned:
            continue
        start = 0
        while start < len(cleaned):
            end = min(start + size, len(cleaned))
            if end < len(cleaned):
                boundary = cleaned.rfind(" ", start, end)
                if boundary > start:
                    end = boundary
            result.append((page, index, cleaned[start:end]))
            index += 1
            if end == len(cleaned):
                break
            start = max(start + 1, end - overlap)
    return result


def chunk_segments(
    segments: list[ParsedSegment],
    size: int = 1100,
    overlap: int = 150,
) -> list[tuple[int, int, str, str]]:
    """Chunk parsed segments while preserving page numbers and human location labels."""
    result: list[tuple[int, int, str, str]] = []
    index = 0
    for seg in segments:
        cleaned = " ".join(seg.text.split())
        if not cleaned:
            continue
        start = 0
        while start < len(cleaned):
            end = min(start + size, len(cleaned))
            if end < len(cleaned):
                boundary = cleaned.rfind(" ", start, end)
                if boundary > start:
                    end = boundary
            result.append((seg.page_num, index, cleaned[start:end], seg.location_label))
            index += 1
            if end == len(cleaned):
                break
            start = max(start + 1, end - overlap)
    return result
