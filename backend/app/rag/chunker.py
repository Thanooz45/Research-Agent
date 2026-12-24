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
