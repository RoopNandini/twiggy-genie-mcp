BEGIN;
-- A single active checkout conversation per user. No free-form chat transcript.
CREATE TABLE IF NOT EXISTS genie_state (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  context jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE genie_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE genie_state FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_genie ON genie_state;
CREATE POLICY own_genie ON genie_state
  USING (user_id = nullif(current_setting('twiggy.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('twiggy.user_id', true), '')::uuid);
CREATE INDEX IF NOT EXISTS order_history ON orders(user_id,placed_at DESC);
COMMIT;
