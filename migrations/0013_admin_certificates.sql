-- Certificates recorded by an administrator (for assessments taken away from the platform) keep their
-- evidence here. Admin-only: none of it is shown publicly, so every certificate looks the same.
ALTER TABLE certificates ADD COLUMN issued_by TEXT;        -- administrator user id; NULL when issued by the platform
ALTER TABLE certificates ADD COLUMN evidence_json TEXT;    -- assessment date, score, marker, reference, notes
ALTER TABLE certificates ADD COLUMN amended_at INTEGER;
