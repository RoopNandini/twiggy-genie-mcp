"""Load the pinned Twiggy v1 catalog in one PostgreSQL transaction."""
import getpass
import hashlib
import io
import json
import os
import re
from collections import Counter
from pathlib import Path
from urllib.parse import unquote, urlsplit
from urllib.request import urlopen
from zipfile import ZipFile

from dotenv import load_dotenv
from pg8000.native import Connection

ROOT = Path(__file__).resolve().parents[1]
URL = "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip"
SHA256 = "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f"
CACHE = ROOT / "data/twiggy_genie_v1.zip"
ALLERGENS = {"peanut", "tree_nut", "gluten", "dairy", "egg", "soy", "shellfish"}


def dataset():
    if CACHE.exists():
        blob = CACHE.read_bytes()
    else:
        with urlopen(URL, timeout=60) as response:
            blob = response.read(5_000_000)
    if hashlib.sha256(blob).hexdigest() != SHA256:
        raise ValueError("Unexpected dataset checksum. Check the source and cached archive.")
    CACHE.parent.mkdir(exist_ok=True)
    if not CACHE.exists():
        CACHE.write_bytes(blob)
    with ZipFile(io.BytesIO(blob)) as archive:
        return [json.loads(archive.read(f"twiggy_genie_v1/{name}.json"))
                for name in ("restaurants", "dishes", "intents")]


def clean(value):
    return " ".join(value.split())


def normalize(restaurants, dishes, intents):
    if (len(restaurants), len(dishes), len(intents)) != (120, 3000, 40):
        raise ValueError("Unexpected v1 dataset size")
    for rows, pattern in ((restaurants, r"R\d{3}"), (dishes, r"D\d{4}")):
        ids = {r["id"] for r in rows}
        if len(ids) != len(rows) or not all(re.fullmatch(pattern, i) for i in ids):
            raise ValueError("Invalid or duplicate source IDs")
    if Counter(d["restaurant_id"] for d in dishes) != {r["id"]: 25 for r in restaurants}:
        raise ValueError("Expected 25 dishes per restaurant")

    notes = []
    for row in restaurants + dishes:
        # Never pass a source description through, even if it looks harmless.
        description = row.pop("description", None)
        if description:
            notes.append(dict(id=row["id"], description=description))
        row["name"] = clean(row["name"])
    for r in restaurants:
        if type(r["is_open"]) is not bool:
            raise ValueError(r["id"])
        r["is_closed"] = not r.pop("is_open")
        r["city"] = clean(r["city"]).title()
        r["cuisine"] = clean(r["cuisine"]).title()
    for d in dishes:
        kind = clean(d.pop("veg_type")).lower()
        jain = d.pop("jain_friendly")
        if type(jain) is not bool or (jain and kind != "veg"):
            raise ValueError(d["id"])
        d["diet"] = "jain" if jain else {"veg": "veg", "egg": "eggetarian",
                                         "nonveg": "nonveg"}[kind]
        tags = {clean(tag).lower().replace(" ", "_") for tag in d["allergens"]}
        if not tags <= ALLERGENS:
            raise ValueError(f"Unknown allergen on {d['id']}")
        d["allergens"] = sorted(tags)
    return {"restaurants": restaurants, "dishes": dishes, "raw_notes": notes}


def connect():
    load_dotenv(ROOT / ".env")
    url = urlsplit(os.environ["DATABASE_URL"])
    if url.scheme not in ("postgres", "postgresql") or not url.path.strip("/") or url.query:
        raise ValueError("Expected postgresql://[user:password@]host[:port]/database")
    return Connection(user=unquote(url.username or getpass.getuser()),
                      password=unquote(url.password) if url.password else None,
                      host=url.hostname or "localhost", port=url.port or 5432,
                      database=unquote(url.path[1:]), unix_sock=os.getenv("PG_SOCKET"))


def seed(db, tables):
    db.run("BEGIN")
    try:
        db.run((ROOT / "py/schema.sql").read_text())
        for table, rows in tables.items():
            # Identifiers come only from the fixed schema. Values are bound as JSON.
            columns = {
                "restaurants": "name city cuisine lat lng rating open_hours is_closed price_band",
                "dishes": "restaurant_id name diet allergens spice_level price prep_minutes rating",
                "raw_notes": "description",
            }[table].split()
            updates = ", ".join(f"{c}=excluded.{c}" for c in columns)
            db.run(f"""
                INSERT INTO {table} AS current_row
                SELECT * FROM jsonb_populate_recordset(NULL::{table}, CAST(:rows AS jsonb))
                ON CONFLICT (id) DO UPDATE SET {updates}
                WHERE current_row IS DISTINCT FROM excluded
            """, rows=json.dumps(rows))
            changed = db.row_count
            total, unique = db.run(f"SELECT count(*), count(DISTINCT id) FROM {table}")[0]
            print(f"{table}: total={total} unique={unique} changed={changed}")
        db.run("COMMIT")
    except Exception:
        db.run("ROLLBACK")
        raise


if __name__ == "__main__":
    catalog = normalize(*dataset())
    connection = connect()
    try:
        seed(connection, catalog)
    finally:
        connection.close()
