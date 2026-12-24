import pytest
from pydantic import ValidationError

from app.schemas.contracts import Citation, ClaimVerdict


def test_rag_citation_requires_chunk_metadata():
    with pytest.raises(ValidationError):
        Citation(citation_id="C1",source_kind="rag",title="x",quote="evidence")

def test_mcp_citation_requires_url():
    with pytest.raises(ValidationError):
        Citation(citation_id="M1",source_kind="mcp",title="x",quote="evidence")

def test_confidence_is_bounded():
    with pytest.raises(ValidationError):
        ClaimVerdict(claim_id="a",claim="x",status="supported",confidence=1.1,rationale="x")
