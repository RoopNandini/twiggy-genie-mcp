BEGIN;
CREATE TABLE IF NOT EXISTS meal_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '2 hours',
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','review','ordered','closed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_group_checkout ON meal_groups(host) WHERE state='review';
CREATE TABLE IF NOT EXISTS meal_members (
  group_id uuid REFERENCES meal_groups ON DELETE CASCADE,
  user_id uuid REFERENCES users ON DELETE CASCADE,
  seat int NOT NULL CHECK (seat BETWEEN 1 AND 12),
  PRIMARY KEY(group_id,user_id), UNIQUE(group_id,seat)
);
CREATE TABLE IF NOT EXISTS meal_picks (
  group_id uuid, user_id uuid, dish_id text REFERENCES dishes(id),
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  PRIMARY KEY(group_id,user_id,dish_id),
  FOREIGN KEY(group_id,user_id) REFERENCES meal_members ON DELETE CASCADE
);
COMMIT;
