CREATE TABLE IF NOT EXISTS restaurants (
    id text PRIMARY KEY,
    name text NOT NULL,
    city text NOT NULL,
    cuisine text NOT NULL,
    lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
    lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
    rating numeric NOT NULL CHECK (rating BETWEEN 0 AND 5),
    open_hours text NOT NULL,
    is_closed boolean NOT NULL,
    price_band integer NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);

CREATE TABLE IF NOT EXISTS dishes (
    id text PRIMARY KEY,
    restaurant_id text NOT NULL REFERENCES restaurants(id),
    name text NOT NULL,
    diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
    allergens text[] NOT NULL,
    spice_level integer NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
    price integer NOT NULL CHECK (price > 0),
    prep_minutes integer NOT NULL CHECK (prep_minutes > 0),
    rating numeric NOT NULL CHECK (rating BETWEEN 0 AND 5)
);

CREATE TABLE IF NOT EXISTS raw_notes (
    id text PRIMARY KEY,
    description text NOT NULL
);
REVOKE ALL ON raw_notes FROM PUBLIC;
