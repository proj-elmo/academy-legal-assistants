-- Guest checkout: pay first, then sign in on the success page in the same browser.
-- claim_hash: SHA-256 of a one-time token held in an httpOnly cookie by the browser that started checkout.
ALTER TABLE checkout_attempts ADD COLUMN claim_hash TEXT;
-- created_via: 'checkout' for accounts created at checkout before the email address was confirmed.
ALTER TABLE users ADD COLUMN created_via TEXT;
CREATE INDEX IF NOT EXISTS idx_checkout_claim ON checkout_attempts(claim_hash);
