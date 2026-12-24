from app.graph.builder import retry_route
from app.rag.verifier import citation_gate
from app.schemas.contracts import Citation, ClaimVerdict


def test_retry_route_is_bounded():
    assert retry_route({"verdicts":[{"status":"unverified"}],"retry_count":1,"max_retries":1})=="synthesize"
    assert retry_route({"verdicts":[{"status":"unverified"}],"retry_count":0,"max_retries":1})=="retry"

def test_ungrounded_supported_claim_is_downgraded():
    claim=ClaimVerdict(claim_id="1",claim="A fact",status="supported",confidence=.9,rationale="Evidence supports it",citations=[Citation(citation_id="C1",source_kind="rag",title="Source",doc_id="d",page=1,chunk_id="c",quote="missing quote")])
    result=citation_gate(claim,[{"chunk_id":"c","quote":"different source text"}])
    assert result.status=="unverified"
    assert result.confidence==.45
    assert not result.citations
