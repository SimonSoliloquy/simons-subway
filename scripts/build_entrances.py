"""Station entrances for the AR view: raw/entrances.json -> public/data/entrances.json.

Source: NY Open Data i9wp-a4ja, "MTA Subway Entrances and Exits: 2024" (downloaded by
scripts/fetch_raw.sh). Each entrance is put in the same km projection as subway.json and tied to its
station by GTFS stop id, so the AR view can pin a station's label to its nearest entrance and ring
every entrance close by. Run: python3 scripts/build_entrances.py (part of `npm run data`).
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
KINDS = {"elevator": 1, "escalator": 2}  # everything else (stair, ramp, walkway, easement...): 0


def first(row, *names):
    for n in names:
        if row.get(n) not in (None, ""):
            return row[n]
    return None


def build(rows, subway):
    lat0, lon0, kx, kz = subway["origin"]
    stations = subway["stations"]
    out, skipped = [], 0
    for r in rows:
        lat = first(r, "entrance_latitude", "latitude")
        lon = first(r, "entrance_longitude", "longitude")
        geo = r.get("entrance_georeference") or r.get("georeference")
        if (lat is None or lon is None) and isinstance(geo, dict) and geo.get("coordinates"):
            lon, lat = geo["coordinates"][:2]
        sid = str(first(r, "gtfs_stop_id", "gtfs_station_id", "stop_id") or "").strip()
        if sid not in stations and sid[:-1] in stations and sid[-1:] in ("N", "S"):
            sid = sid[:-1]
        if lat is None or lon is None or sid not in stations:
            skipped += 1
            continue
        if str(r.get("entry_allowed", "YES")).upper() in ("NO", "N", "FALSE"):
            continue  # exit-only: not a way in
        kind = KINDS.get(str(r.get("entrance_type", "")).strip().lower(), 0)
        x = (float(lon) - lon0) * kx
        z = -(float(lat) - lat0) * kz
        out.append([sid, round(x, 4), round(z, 4), kind])
    return out, skipped


def main():
    raw = ROOT / "raw" / "entrances.json"
    if not raw.exists():
        print("raw/entrances.json missing: run npm run fetch first (the AR view pins stations without it)")
        return
    subway = json.loads((ROOT / "public" / "data" / "subway.json").read_text())
    rows = json.loads(raw.read_text())
    ents, skipped = build(rows, subway)
    (ROOT / "public" / "data" / "entrances.json").write_text(json.dumps({"source": "data.ny.gov i9wp-a4ja", "entrances": ents}, separators=(",", ":")))
    print(f"entrances: {len(ents)} written, {skipped} without a matching station or position", file=sys.stderr)


if __name__ == "__main__":
    main()
