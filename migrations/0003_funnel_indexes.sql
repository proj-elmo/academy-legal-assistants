-- Indexes for instalment arrears checks (examEligibility, dashboard) and funnel reporting.
-- payments had no user index; instalment state is looked up per user on learner pages.
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, kind, status);
-- Enrolments by creation time, for the purchase split in the acquisition report.
CREATE INDEX IF NOT EXISTS idx_enrolments_created ON enrolments(created_at);
-- Webhooks look up instalment plans by their provider subscription id.
CREATE INDEX IF NOT EXISTS idx_enrolments_instalment_sub ON enrolments(instalment_sub_id);
-- Included-membership reminders scan by plan and period end.
CREATE INDEX IF NOT EXISTS idx_subscriptions_plan_end ON subscriptions(plan, current_period_end);
-- Free-lesson follow-ups scan completions by date.
CREATE INDEX IF NOT EXISTS idx_free_completed ON free_lesson_attempts(completed_at);
