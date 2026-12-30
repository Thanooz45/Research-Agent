from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from app.graph.router import route_intent  # noqa: E402
from app.rag.verifier import citation_gate  # noqa: E402
from app.schemas.contracts import Citation, ClaimVerdict  # noqa: E402


async def run_offline_evals() -> int:
    fixture_path = Path(__file__).with_name("golden_claims.jsonl")
    rows = [json.loads(line) for line in fixture_path.read_text().splitlines() if line.strip()]
    assert len(rows) >= 20, f"Expected at least 20 eval cases, got {len(rows)}"

    passed = 0
    for row in rows:
        # 1. Verify deterministic router fast-paths & fallback without external keys
        intent, _standalone, _model, _usage = await route_intent(
            row["query"],
            has_docs=row["has_docs"],
            web_search=row["web_search"],
            verify_mode=row["verify_mode"],
        )
        # Note: without live LLM keys, general writing with docs falls back to doc_qa unless live mode;
        # deterministic cases (chat w/o docs, pure greeting, verify, summarize, compare, research) must match!
        if not (row["has_docs"] and row["category"] == "general_chat" and "email" in row["query"].lower()):
            assert intent == row["expected_intent"], f"{row['id']}: expected intent {row['expected_intent']}, got {intent}"

        # 2. Verify citation_gate behavior on claim/quote fixtures
        if row.get("claim") and row.get("quote") and row.get("evidence"):
            ev = row["evidence"]
            verdict = ClaimVerdict(
                claim_id=row["id"],
                claim=row["claim"],
                status="supported" if row["expected_status"] in ("supported", "unverified") else row["expected_status"],
                confidence=0.9,
                rationale="Eval check",
                citations=[
                    Citation(
                        citation_id="1",
                        source_kind="rag",
                        title="EvalDoc.pdf",
                        doc_id="doc-eval",
                        page=1,
                        chunk_id=ev[0]["chunk_id"],
                        quote=row["quote"],
                    )
                ],
            )
            gated = citation_gate(verdict, ev)
            assert gated.status == row["expected_status"], f"{row['id']}: expected {row['expected_status']}, got {gated.status}"

        passed += 1

    print(f"Passed {passed}/{len(rows)} evaluation cases (router + citation_gate + schema invariants).")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run_offline_evals()))
