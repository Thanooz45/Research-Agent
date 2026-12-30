-- Additive v2 migration for VerifyLens chat-first research assistant

ALTER TABLE corpora ADD COLUMN IF NOT EXISTS is_auto boolean NOT NULL DEFAULT false;

ALTER TABLE documents ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS error_message text;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS token_count integer NOT NULL DEFAULT 0;

ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS location_label text;
ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS section_title text;

ALTER TABLE threads ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false;
ALTER TABLE threads ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;

ALTER TABLE audit_runs ADD COLUMN IF NOT EXISTS total_tokens integer NOT NULL DEFAULT 0;
ALTER TABLE audit_runs ADD COLUMN IF NOT EXISTS estimated_cost_usd double precision NOT NULL DEFAULT 0;
ALTER TABLE audit_runs ADD COLUMN IF NOT EXISTS intent text;
ALTER TABLE audit_runs ADD COLUMN IF NOT EXISTS user_id uuid;

CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE NOT NULL,
    name text NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'user',
    tenant_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
