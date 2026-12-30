import re
from urllib.parse import urlsplit, urlunsplit

from app.schemas.contracts import Citation, ClaimVerdict

_STOPWORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have",
        "in", "is", "it", "its", "of", "on", "or", "that", "the", "to", "was", "were",
        "will", "with", "this", "these", "those", "they", "their", "there", "been",
    }
)


def normalize(text: str) -> str:
    # Normalize whitespace and smart punctuation so verbatim quotes match cleanly.
    cleaned = (
        text.replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .replace("\u2013", "-")
        .replace("\u2014", "-")
    )
    return " ".join(cleaned.lower().split())


def _content_words(text: str) -> set[str]:
    tokens = set(re.findall(r"[a-z0-9]+", text.lower()))
    return {t for t in tokens if t not in _STOPWORDS and len(t) > 1}


def claim_overlap(claim: str, passage: str) -> float:
    a = _content_words(claim)
    b = _content_words(passage)
    if not a:
        words = lambda s: set(re.findall(r"[a-z0-9]+", s.lower()))
        a, b = words(claim), words(passage)
    return len(a & b) / max(1, len(a))


def _canonical_url(value: str) -> str:
    parts = urlsplit(value)
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path.rstrip("/") or "/", parts.query, parts.fragment))


def grounded(citation: Citation, evidence: list[dict]) -> bool:
    quote = normalize(citation.quote)
    if len(quote) < 4:
        return False
    for item in evidence:
        source_text = normalize(item.get("quote", item.get("content", "")))
        if citation.source_kind == "rag" and item.get("chunk_id") == citation.chunk_id and quote in source_text:
            return True
        if (
            citation.source_kind in ("mcp", "web")
            and _canonical_url(item.get("source_url", "")) == _canonical_url(str(citation.source_url))
            and quote in source_text
        ):
            return True
    return False


def supports_claim(claim: str, quote: str, llm_confirmed: bool | None = None) -> bool:
    """Second check confirming the verbatim quote actually relates to and supports the claim."""
    if llm_confirmed is False:
        return False
    if llm_confirmed is True:
        return True
    content_terms = _content_words(claim)
    if len(content_terms) < 2:
        return True
    return claim_overlap(claim, quote) >= 0.12


def citation_gate(
    verdict: ClaimVerdict,
    evidence: list[dict],
    *,
    llm_confirmed: bool | None = None,
) -> ClaimVerdict:
    if verdict.status != "supported":
        return verdict
    if verdict.citations and all(
        grounded(c, evidence) and supports_claim(verdict.claim, c.quote, llm_confirmed=llm_confirmed)
        for c in verdict.citations
    ):
        return verdict
    verdict.status = "unverified"
    verdict.confidence = min(verdict.confidence, 0.45)
    verdict.rationale = (verdict.rationale + " Citation grounding failed against retrieved evidence.").strip()
    verdict.citations = []
    return verdict
