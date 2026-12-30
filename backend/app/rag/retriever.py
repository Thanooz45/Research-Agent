from __future__ import annotations

from uuid import UUID

from app.db.postgres import db


def estimate_tokens(text: str) -> int:
    return max(1, len(text) // 4) if text else 0


async def corpus_stats(corpus_id: str | UUID) -> dict:
    """Return indexed document count, filenames, and estimated token total for a corpus."""
    pool = db()
    async with pool.acquire() as conn:
        docs = await conn.fetch(
            """SELECT id::text doc_id, filename, mime_type, page_count, token_count
               FROM documents
               WHERE corpus_id=$1::uuid AND status='indexed'
               ORDER BY created_at ASC, id ASC""",
            corpus_id,
        )
        if not docs:
            return {"doc_count": 0, "total_tokens": 0, "documents": []}
        chunk_chars = await conn.fetchval(
            """SELECT COALESCE(SUM(length(c.content)), 0)::bigint
               FROM document_chunks c
               JOIN documents d ON d.id=c.document_id
               WHERE c.corpus_id=$1::uuid AND d.status='indexed'""",
            corpus_id,
        )
    doc_list = [dict(row) for row in docs]
    total_tokens = max(sum(int(d.get("token_count") or 0) for d in doc_list), int(chunk_chars or 0) // 4)
    return {"doc_count": len(doc_list), "total_tokens": total_tokens, "documents": doc_list}


async def load_corpus_chunks(corpus_id: str | UUID, max_chunks: int = 2000) -> list[dict]:
    """Load all chunks for indexed documents in reading order."""
    pool = db()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """SELECT c.id::text chunk_id,
                      c.document_id::text doc_id,
                      c.page_num page,
                      c.location_label,
                      c.section_title,
                      c.chunk_index,
                      d.filename title,
                      d.mime_type,
                      c.content quote
               FROM document_chunks c
               JOIN documents d ON d.id=c.document_id
               WHERE c.corpus_id=$1::uuid AND d.status='indexed'
               ORDER BY d.created_at ASC, d.id ASC, c.page_num ASC, c.chunk_index ASC
               LIMIT $2""",
            corpus_id,
            max_chunks,
        )
    results = []
    for row in rows:
        item = dict(row)
        item["source_kind"] = "rag"
        if not item.get("location_label"):
            item["location_label"] = f"Page {item['page']}"
        results.append(item)
    return results


async def retrieve(
    corpus_id: str | UUID,
    query: str,
    limit: int = 12,
    embedding: list[float] | None = None,
    balanced: bool = False,
) -> list[dict]:
    """Hybrid RRF retrieval with graceful lexical-only and leading-chunk fallback."""
    pool = db()
    async with pool.acquire() as conn:
        if embedding:
            vector = "[" + ",".join(str(float(x)) for x in embedding) + "]"
            rows = await conn.fetch(
                """WITH ft AS (
                      SELECT id, row_number() OVER(ORDER BY ts_rank(tsv, plainto_tsquery('english', $2)) DESC) r
                      FROM document_chunks
                      WHERE corpus_id=$1::uuid AND tsv @@ plainto_tsquery('english', $2)
                        AND EXISTS(SELECT 1 FROM documents d WHERE d.id=document_chunks.document_id AND d.status='indexed')
                      ORDER BY ts_rank(tsv, plainto_tsquery('english', $2)) DESC LIMIT 25
                    ), vec AS (
                      SELECT id, row_number() OVER(ORDER BY embedding <=> $3::vector) r
                      FROM document_chunks
                      WHERE corpus_id=$1::uuid AND embedding IS NOT NULL
                        AND EXISTS(SELECT 1 FROM documents d WHERE d.id=document_chunks.document_id AND d.status='indexed')
                      ORDER BY embedding <=> $3::vector LIMIT 25
                    ), fused AS (
                      SELECT id, sum(score) score FROM (
                        SELECT id, 1.0/(60+r) score FROM ft
                        UNION ALL
                        SELECT id, 1.0/(60+r) score FROM vec
                      ) ranks GROUP BY id
                    )
                    SELECT c.id::text chunk_id, c.document_id::text doc_id, c.page_num page,
                           c.location_label, c.section_title, d.filename title, c.content quote
                    FROM fused f
                    JOIN document_chunks c ON c.id=f.id
                    JOIN documents d ON d.id=c.document_id
                    ORDER BY f.score DESC LIMIT $4""",
                corpus_id,
                query,
                vector,
                limit,
            )
        else:
            rows = await conn.fetch(
                """WITH ft AS (
                      SELECT id, row_number() OVER(ORDER BY ts_rank(tsv, plainto_tsquery('english', $2)) DESC) r
                      FROM document_chunks
                      WHERE corpus_id=$1::uuid AND tsv @@ plainto_tsquery('english', $2)
                        AND EXISTS(SELECT 1 FROM documents d WHERE d.id=document_chunks.document_id AND d.status='indexed')
                      ORDER BY ts_rank(tsv, plainto_tsquery('english', $2)) DESC LIMIT 25
                    )
                    SELECT c.id::text chunk_id, c.document_id::text doc_id, c.page_num page,
                           c.location_label, c.section_title, d.filename title, c.content quote
                    FROM ft
                    JOIN document_chunks c ON c.id=ft.id
                    JOIN documents d ON d.id=c.document_id
                    ORDER BY ft.r LIMIT $3""",
                corpus_id,
                query,
                limit,
            )

        results = [dict(row) for row in rows]

        # If balanced across documents is requested (e.g. compare) or lexical/vector returned too few rows,
        # pull representative chunks from each indexed document so no document is starved.
        if balanced or len(results) < min(limit, 4):
            seen_ids = {r["chunk_id"] for r in results}
            extra = await conn.fetch(
                """WITH ranked AS (
                      SELECT c.id::text chunk_id, c.document_id::text doc_id, c.page_num page,
                             c.location_label, c.section_title, d.filename title, c.content quote,
                             row_number() OVER(PARTITION BY c.document_id ORDER BY c.page_num ASC, c.chunk_index ASC) rn
                      FROM document_chunks c
                      JOIN documents d ON d.id=c.document_id
                      WHERE c.corpus_id=$1::uuid AND d.status='indexed'
                    )
                    SELECT chunk_id, doc_id, page, location_label, section_title, title, quote
                    FROM ranked
                    WHERE rn <= 4
                    ORDER BY rn ASC
                    LIMIT $2""",
                corpus_id,
                limit,
            )
            for row in extra:
                item = dict(row)
                if item["chunk_id"] not in seen_ids and len(results) < limit:
                    seen_ids.add(item["chunk_id"])
                    results.append(item)

    for item in results:
        item["source_kind"] = "rag"
        if not item.get("location_label"):
            item["location_label"] = f"Page {item['page']}"
    return results


async def load_corpus_images(corpus_id: str | UUID, max_images: int = 4) -> list[dict]:
    """Load raw bytes for small image attachments so Gemini can inspect them multimodally."""
    pool = db()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """SELECT id::text doc_id, filename, mime_type, source_data
               FROM documents
               WHERE corpus_id=$1::uuid
                 AND status='indexed'
                 AND mime_type LIKE 'image/%'
                 AND source_data IS NOT NULL
                 AND octet_length(source_data) <= 8388608
               ORDER BY created_at ASC
               LIMIT $2""",
            corpus_id,
            max_images,
        )
    return [dict(r) for r in rows]
