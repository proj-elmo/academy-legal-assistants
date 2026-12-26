-- One open attempt per learner, assessment type and module. Concurrent "start" requests
-- previously could each create an attempt and get round the waiting period and attempt limits.
-- Older duplicate open attempts (if any) are closed first so the index can be built.
UPDATE assessments SET status = 'expired'
WHERE status = 'in_progress'
  AND EXISTS (
    SELECT 1 FROM assessments b
    WHERE b.user_id = assessments.user_id AND b.kind = assessments.kind
      AND COALESCE(b.ref, '') = COALESCE(assessments.ref, '') AND b.status = 'in_progress'
      AND (b.started_at > assessments.started_at OR (b.started_at = assessments.started_at AND b.id > assessments.id))
  );
CREATE UNIQUE INDEX IF NOT EXISTS uq_assess_open ON assessments(user_id, kind, COALESCE(ref, '')) WHERE status = 'in_progress';
