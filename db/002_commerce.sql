BEGIN;

CREATE TABLE IF NOT EXISTS cart_items (
  user_id uuid NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  PRIMARY KEY (user_id, dish_id)
);
ALTER TABLE cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE cart_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_items ON cart_items;
CREATE POLICY own_items ON cart_items
  USING (user_id = nullif(current_setting('twiggy.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('twiggy.user_id', true), '')::uuid);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS restaurant_id text REFERENCES restaurants(id),
  ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS total bigint NOT NULL DEFAULT 0 CHECK (total >= 0),
  ADD COLUMN IF NOT EXISTS eta_minutes integer CHECK (eta_minutes > 0),
  ADD COLUMN IF NOT EXISTS placed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'PLACED'
    CHECK (status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED'));
COMMIT;
