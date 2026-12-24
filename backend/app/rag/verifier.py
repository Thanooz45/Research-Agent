import re
from urllib.parse import urlsplit, urlunsplit

from app.schemas.contracts import Citation, ClaimVerdict


def normalize(text: str) -> str: return " ".join(text.lower().split())

def grounded(citation: Citation, evidence: list[dict]) -> bool:
    quote=normalize(citation.quote)
    for item in evidence:
        if citation.source_kind=="rag" and item.get("chunk_id")==citation.chunk_id and quote in normalize(item.get("quote",item.get("content",""))): return True
        if citation.source_kind=="mcp" and _canonical_url(item.get("source_url",""))==_canonical_url(str(citation.source_url)) and quote in normalize(item.get("content","")): return True
    return False

def _canonical_url(value: str) -> str:
    parts=urlsplit(value)
    return urlunsplit((parts.scheme.lower(),parts.netloc.lower(),parts.path.rstrip("/") or "/",parts.query,parts.fragment))

def citation_gate(verdict: ClaimVerdict,evidence: list[dict]) -> ClaimVerdict:
    if verdict.status!="supported": return verdict
    if verdict.citations and all(grounded(c,evidence) for c in verdict.citations): return verdict
    verdict.status="unverified"; verdict.confidence=min(verdict.confidence,.45)
    verdict.rationale=(verdict.rationale+" Citation grounding failed against retrieved evidence.").strip()
    verdict.citations=[]
    return verdict

def claim_overlap(claim: str, passage: str) -> float:
    words=lambda s:set(re.findall(r"[a-z0-9]+",s.lower()))
    a,b=words(claim),words(passage)
    return len(a&b)/max(1,len(a))
