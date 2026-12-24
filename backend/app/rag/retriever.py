from __future__ import annotations

from uuid import UUID

from app.db.postgres import db


async def retrieve(corpus_id: str|UUID, query: str, limit: int = 6, embedding: list[float] | None = None) -> list[dict]:
    # Reciprocal rank fusion combines independently ranked lexical and vector results.
    pool = db()
    async with pool.acquire() as conn:
        if embedding:
            vector="["+",".join(str(float(x)) for x in embedding)+"]"
            rows = await conn.fetch("""WITH ft AS (
          SELECT id,row_number() OVER(ORDER BY ts_rank(tsv,plainto_tsquery('english',$2)) DESC) r
          FROM document_chunks WHERE corpus_id=$1::uuid AND tsv @@ plainto_tsquery('english',$2)
            AND EXISTS(SELECT 1 FROM documents d WHERE d.id=document_chunks.document_id AND d.status='indexed')
          ORDER BY ts_rank(tsv,plainto_tsquery('english',$2)) DESC LIMIT 15
        ), vec AS (
          SELECT id,row_number() OVER(ORDER BY embedding <=> $3::vector) r
          FROM document_chunks WHERE corpus_id=$1::uuid AND embedding IS NOT NULL
            AND EXISTS(SELECT 1 FROM documents d WHERE d.id=document_chunks.document_id AND d.status='indexed')
          ORDER BY embedding <=> $3::vector LIMIT 15
        ), fused AS (SELECT id,sum(score) score FROM (
          SELECT id,1.0/(60+r) score FROM ft UNION ALL SELECT id,1.0/(60+r) score FROM vec
        ) ranks GROUP BY id)
        SELECT c.id::text chunk_id,c.document_id::text doc_id,c.page_num page,d.filename title,c.content quote
        FROM fused f JOIN document_chunks c ON c.id=f.id JOIN documents d ON d.id=c.document_id
        ORDER BY f.score DESC LIMIT $4""", corpus_id, query, vector, limit)
        else:
            rows = await conn.fetch("""WITH ft AS (
              SELECT id,row_number() OVER(ORDER BY ts_rank(tsv,plainto_tsquery('english',$2)) DESC) r
              FROM document_chunks WHERE corpus_id=$1::uuid AND tsv @@ plainto_tsquery('english',$2)
                AND EXISTS(SELECT 1 FROM documents d WHERE d.id=document_chunks.document_id AND d.status='indexed')
              ORDER BY ts_rank(tsv,plainto_tsquery('english',$2)) DESC LIMIT 15
            ) SELECT c.id::text chunk_id,c.document_id::text doc_id,c.page_num page,d.filename title,c.content quote
              FROM ft JOIN document_chunks c ON c.id=ft.id JOIN documents d ON d.id=c.document_id ORDER BY ft.r LIMIT $3""",corpus_id,query,limit)
    return [dict(row) for row in rows]
