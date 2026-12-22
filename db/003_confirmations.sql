BEGIN;
ALTER TABLE carts ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS order_confirmations (
  confirmation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE,
  cart_hash bytea NOT NULL CHECK (octet_length(cart_hash)=32),
  expires_at timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '5 minutes'),
  reconfirmed_total bigint CHECK (reconfirmed_total > 2000),
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS confirmations_owner ON order_confirmations(user_id);
ALTER TABLE order_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_confirmations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_confirmations ON order_confirmations;
CREATE POLICY own_confirmations ON order_confirmations
  USING (user_id = nullif(current_setting('twiggy.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('twiggy.user_id', true), '')::uuid);
COMMIT;
