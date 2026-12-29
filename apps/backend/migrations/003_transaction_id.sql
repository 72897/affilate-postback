-- An advertiser may send the same postback twice. A transaction id lets us count it once.
ALTER TABLE conversions ADD COLUMN IF NOT EXISTS transaction_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS conversions_click_transaction ON conversions (click_id, transaction_id);
CREATE INDEX IF NOT EXISTS clicks_affiliate_created ON clicks (affiliate_id, created_at);
