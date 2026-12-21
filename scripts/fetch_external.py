#!/usr/bin/env python3
"""
外部APIから座標の参考値・標高・最寄り水路距離を取得する（再現用スクリプト）

  python3 scripts/fetch_external.py geocode     # 国土地理院 住所検索API で所在地を照合（結果は標準出力）
  python3 scripts/fetch_external.py elevation   # 検証済み地点の標高 → data/raw/gsi_elevation_YYYYMMDD.csv
  python3 scripts/fetch_external.py waterway    # OSM水路（Overpass API）との最短距離 → data/raw/osm_waterway_distance_YYYYMMDD.csv
  python3 scripts/fetch_external.py selftest    # 距離計算関数の自己テスト（ネットワーク不要）

注意
- v0.1.0 の data/raw/*.csv は 2026-12-21 にブラウザ上で同じAPI・同じ計算式を使って取得した値です
  （作業環境のネットワーク制限で本スクリプトから直接取得できなかったため）。本スクリプトを
  再実行すると、OSMの更新により距離が変わる場合があります。
- 座標の根拠（どの資料のどの地物に同定したか）は人の判断を含むため、
  data/raw/coordinate_evidence_YYYYMMDD.csv を手で編集して管理します。本スクリプトは
  その primary 座標を読み、標高と水路距離だけを機械的に計算します。
- Overpass API は公共サービスです。連続実行は避けてください。
"""
import csv
import datetime as dt
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
EVIDENCE = RAW / "coordinate_evidence_20261221.csv"
UA = {"User-Agent": "YOKOZEatlas-springs/0.1 (furuhashilab hackathon)"}

GSI_GEOCODE = "https://msearch.gsi.go.jp/address-search/AddressSearch?q="
GSI_ELEV = "https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php?lon={lon}&lat={lat}&outtype=JSON"
OVERPASS = "https://overpass-api.de/api/interpreter"
BBOX = (35.90, 139.05, 36.04, 139.21)  # 3kmバッファを包含する範囲（S,W,N,E）
WATERWAY_Q = '[out:json][timeout:180];way["waterway"~"^(river|stream)$"]({},{},{},{});out geom;'.format(*BBOX)
R_EARTH = 6371008.8


def get_json(url, data=None):
    req = urllib.request.Request(url, data=data, headers=UA)
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.loads(r.read().decode("utf-8"))


def point_segment_m(p, a, b):
    """点pと線分abの距離[m]。p周辺の正距円筒近似（数km以内で誤差は無視できる）。"""
    rad = math.pi / 180
    kx = R_EARTH * math.cos(p[1] * rad) * rad
    ky = R_EARTH * rad
    ax, ay = (a[0] - p[0]) * kx, (a[1] - p[1]) * ky
    bx, by = (b[0] - p[0]) * kx, (b[1] - p[1]) * ky
    dx, dy = bx - ax, by - ay
    t = 0.0 if dx == 0 and dy == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / (dx * dx + dy * dy)))
    return math.hypot(ax + t * dx, ay + t * dy)


def verified_points():
    rows = list(csv.DictReader(open(EVIDENCE, encoding="utf-8")))
    alts = {}
    for r in rows:
        if r["role"] == "alt":
            alts.setdefault(r["moe_row"], []).append(r)
    pts = []
    for r in rows:
        # 検証済み＝施設・番地レベルで同定した primary（ランクA/B）
        if r["role"] == "primary" and r["matched_level"] in ("施設", "番地"):
            pts.append((r["moe_row"], float(r["lon"]), float(r["lat"])))
    return pts


def cmd_geocode():
    moe = json.loads((RAW / "moe_saitama_springs_candidates_20261221.json").read_text(encoding="utf-8"))
    for row in moe["rows"]:
        q = row["所在地"].replace("秩父郡", "").replace("地内", "").split("（")[0].split(" ")[0]
        res = get_json(GSI_GEOCODE + urllib.parse.quote(q))
        top = [(f["properties"]["title"], f["geometry"]["coordinates"]) for f in res[:3]]
        print(row["row"], row["名称"], q, top)
        time.sleep(0.5)


def cmd_elevation():
    out = RAW / f"gsi_elevation_{dt.date.today():%Y%m%d}.csv"
    with open(out, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["moe_row", "lon", "lat", "elevation_m", "hsrc", "api"])
        for row, lon, lat in verified_points():
            j = get_json(GSI_ELEV.format(lon=lon, lat=lat))
            w.writerow([row, lon, lat, j["elevation"], j["hsrc"], GSI_ELEV.split("?")[0]])
            time.sleep(0.5)
    print("wrote", out)


def cmd_waterway():
    j = get_json(OVERPASS, data=urllib.parse.urlencode({"data": WATERWAY_Q}).encode())
    ts = j.get("osm3s", {}).get("timestamp_osm_base", "")
    ways = [(e["id"], e["tags"], [(g["lon"], g["lat"]) for g in e["geometry"]]) for e in j["elements"]]
    out = RAW / f"osm_waterway_distance_{dt.date.today():%Y%m%d}.csv"
    with open(out, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["moe_row", "nearest_waterway_m", "nearest_waterway_osm", "nearest_waterway_class",
                    "nearest_waterway_name", "nearest_river_m", "nearest_river_osm", "nearest_river_name",
                    "osm_timestamp", "overpass_query"])
        for row, lon, lat in verified_points():
            best_any, best_river = (1e18, None), (1e18, None)
            for wid, tags, c in ways:
                for i in range(1, len(c)):
                    d = point_segment_m((lon, lat), c[i - 1], c[i])
                    if d < best_any[0]:
                        best_any = (d, (wid, tags))
                    if tags.get("waterway") == "river" and d < best_river[0]:
                        best_river = (d, (wid, tags))
            a, r = best_any[1], best_river[1]
            w.writerow([row, round(best_any[0], 1), f"way/{a[0]}", a[1].get("waterway"), a[1].get("name", ""),
                        round(best_river[0], 1), f"way/{r[0]}", r[1].get("name", ""), ts,
                        WATERWAY_Q.replace('[out:json][timeout:180];', '')])
    print("wrote", out, "ways:", len(ways), "osm:", ts)


def cmd_selftest():
    # 経度方向に0.001度離れた点と、経線に沿った線分（純粋な幾何テスト）
    lat = 36.0
    d = point_segment_m((139.101, lat), (139.100, lat - 0.01), (139.100, lat + 0.01))
    expect = R_EARTH * math.cos(math.radians(lat)) * math.radians(0.001)
    assert abs(d - expect) < 0.01, (d, expect)
    # 線分の端点より外側 → 端点までの距離
    d2 = point_segment_m((139.100, lat + 0.02), (139.100, lat - 0.01), (139.100, lat + 0.01))
    assert abs(d2 - R_EARTH * math.radians(0.01)) < 0.01, d2
    print("selftest ok", round(d, 3), round(d2, 3))


if __name__ == "__main__":
    cmds = {"geocode": cmd_geocode, "elevation": cmd_elevation, "waterway": cmd_waterway, "selftest": cmd_selftest}
    if len(sys.argv) != 2 or sys.argv[1] not in cmds:
        sys.exit(__doc__)
    cmds[sys.argv[1]]()
