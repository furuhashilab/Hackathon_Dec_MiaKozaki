#!/usr/bin/env python3
"""
横瀬町周辺 湧水データセットの構築（再現用スクリプト）

入力（code/raw/ 以下。取得手順は code/fetch_external.py と code/raw/README.md を参照）
  - moe_saitama_springs_candidates_20261221.json  環境省「埼玉県の代表的な湧水」の該当行
  - coordinate_evidence_20261222.csv              座標の根拠（県調査GPS / GSI住所検索 / OSM施設照合）
  - saitama_pref_survey_facts_20261222.csv        埼玉県 湧水地調査の測定値（数値の事実のみ。出典PDFへのリンク付き）
  - extra_springs_20261222.json                   県調査だけにある対象範囲内の湧水（説明文は本プロジェクトの文）
  - trivia_20261222.csv                           出典付きの補足情報（本プロジェクトの文）
  - gsi_elevation_20261222.csv                    検証済み地点の標高（国土地理院 標高API）
  - osm_waterway_distance_20261222.csv            検証済み地点から最寄り水路までの距離（OSM）
  - osm_poi_20261222.csv                          駅・札所・山（OSM）
参照（研究室リポジトリ YOKOZEatlas2026 の固定コミットから取得し .cache/lab/ に保存）
  - YokozeTownBoundary_OSM_3kmBuffer.geojson      横瀬町行政界3kmバッファ（対象範囲）
  - YOKOZEriverWatershed.geojson                  横瀬川流域界（国土数値情報W12由来）

出力（data/ 以下）
  - yokoze_springs_<VERSION>_MK.geojson / .csv / .xlsx
  - analysis_summary.json

使い方:  python3 code/build_dataset.py
依存:    shapely, openpyxl
"""
import csv
import json
import math
import statistics
import sys
import urllib.request
from pathlib import Path

from shapely.geometry import Point, shape

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "code" / "raw"
OUT = ROOT / "data"
CACHE = ROOT / ".cache" / "lab"
VERSION = "v0.3.0"
STEM = f"yokoze_springs_{VERSION}_MK"

LAB_COMMIT = "fa41c7803ca8c72c7f7dbe2ea220b131d0ceada3"
LAB_RAW = f"https://raw.githubusercontent.com/furuhashilab/YOKOZEatlas2026/{LAB_COMMIT}/data"
LAB_FILES = {
    "buffer": ("ysdi/Boudary/3kmBuffer/YokozeTownBoundary_OSM_3kmBuffer.geojson", "YokozeTownBoundary_OSM_3kmBuffer.geojson"),
    "watershed": ("morigawa/watershed/YOKOZEriverWatershed.geojson", "YOKOZEriverWatershed.geojson"),
}

SOURCE_NAME = "環境省 湧水保全ポータルサイト「埼玉県の代表的な湧水」"
SOURCE_URL = "https://www.env.go.jp/water/yusui/result/sub2/saitama.html"

RANKS = {
    "A": ("検証済み（県の現地調査のGPS、または独立2資料が50m以内で一致）", "〜50m"),
    "B": ("検証済み（施設・番地に同定、単一資料または資料間差>50m）", "〜250m（導水先の場合は湧出点と異なる）"),
    "C": ("推定（大字・集落の代表点）", "数百m〜数km"),
    "D": ("推定（市町村の代表点）", "数km"),
    "X": ("座標不明（住所検索で特定できず）", "—"),
}


ACCESS = {  # 環境省ページの「アクセス制限の定義」
    "☆": ("近くで見て触れられる", "可（目視、近接、触れる）"),
    "◎": ("近くまで行ける", "可（目視、近接）"),
    "○": ("見るだけ（近づけない）", "可（目視のみ）"),
    "×": ("立ち入りできない", "不可"),
    "―": ("不明", "不明"),
}
THEMES = [  # 概要等の語句から付けるテーマ（キーワード一致。解釈は加えない）
    ("武甲山の水", r"武甲山"),
    ("寺社の湧水", r"寺|神社|観音|不動|水神|龍神社|札所|大日堂"),
    ("歴史・伝承", r"旧跡|伝え|神事|銘仙|最古|染色"),
]


def visit_category(row):
    if "枯渇" in row["湧水保全活動"] or "枯渇" in row["概要等"]:
        return "枯渇"
    a = row["アクセス"]
    if a in ("☆", "◎"):
        return "行ける"
    if a == "○":
        return "見るだけ"
    if a == "×":
        return "立入できない"
    return "不明"


def place_text(rank, prim):
    if rank == "A":
        return "地図の位置は2つの資料で確かめた施設・番地の位置（ほぼ正確）"
    if rank == "B":
        return "地図の位置は寺社・番地の位置（湧き出しているところとは数十〜数百mずれることがあります）"
    if prim["method"] == "OSM地名照合":  # 集落（place）に同定した場合
        area = prim["ref"].split(" ", 1)[1].split("（")[0] + "集落"
    else:
        area = prim["ref"].split("→")[-1].strip().split("（")[0].replace("埼玉県", "")
    if rank == "C":
        return f"{area}のどこか（正確な場所は未確認）"
    if rank == "D":
        return f"{area}内のどこか（正確な場所は未確認）"
    return "場所を特定できていません"


def load_lab(key):
    rel, name = LAB_FILES[key]
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        url = f"{LAB_RAW}/{rel}"
        print(f"download {url}", file=sys.stderr)
        urllib.request.urlretrieve(url, path)
    gj = json.loads(path.read_text(encoding="utf-8"))
    return shape(gj["features"][0]["geometry"])


def haversine_m(lon1, lat1, lon2, lat2):
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def read_csv(path):
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def rank_of(primary, alts):
    level = primary["matched_level"]
    if level == "不一致":
        return "X", None
    lon, lat = float(primary["lon"]), float(primary["lat"])
    best, nearest = None, None  # best: 施設・番地レベルの別資料との距離 / nearest: 全別資料との最短距離
    for a in alts:
        if not a["lon"]:
            continue
        d = haversine_m(lon, lat, float(a["lon"]), float(a["lat"]))
        nearest = d if nearest is None else min(nearest, d)
        if a["matched_level"] in ("施設", "番地") and (best is None or d < best):
            best = d
    if level == "湧出点(GPS)":
        return "A", nearest
    if level in ("施設", "番地"):
        return ("A" if best is not None and best <= 50 else "B"), nearest
    if level in ("集落", "大字・町"):
        return "C", nearest
    return "D", nearest


def main():
    import re
    moe = json.loads((RAW / "moe_saitama_springs_candidates_20261221.json").read_text(encoding="utf-8"))
    extra = json.loads((RAW / "extra_springs_20261222.json").read_text(encoding="utf-8"))["springs"]
    ev = read_csv(RAW / "coordinate_evidence_20261222.csv")
    elev = {r["feature_key"]: r for r in read_csv(RAW / "gsi_elevation_20261222.csv")}
    wdist = {r["feature_key"]: r for r in read_csv(RAW / "osm_waterway_distance_20261222.csv")}
    survey = {r["feature_key"]: r for r in read_csv(RAW / "saitama_pref_survey_facts_20261222.csv")}
    trivia = {}
    for r in read_csv(RAW / "trivia_20261222.csv"):
        trivia.setdefault(r["feature_key"], []).append(r)
    pois = read_csv(RAW / "osm_poi_20261222.csv")
    stations = [p for p in pois if p["kind"] == "station"]
    fudasho = [p for p in pois if p["kind"] == "fudasho"]
    buffer_poly = load_lab("buffer")
    ws_poly = load_lab("watershed")

    # 地物の単位：環境省の行（妙見七つ井戸は県調査の4つの井戸に分ける）＋県調査だけにある湧水
    units = []
    for row in moe["rows"]:
        fk = "moe%03d" % row["row"]
        if fk == "moe018":
            for i in range(1, 5):
                units.append((f"moe018-{i}", row, None))
        else:
            units.append((fk, row, None))
    for x in extra:
        units.append((x["feature_key"], None, x))

    records = []
    for fk, row, x in units:
        prim = [e for e in ev if e["feature_key"] == fk and e["role"] in ("primary", "none")][0]
        alts = [e for e in ev if e["feature_key"] == fk and e["role"] == "alt"]
        rank, alt_d = rank_of(prim, alts)
        verified = rank in ("A", "B")
        has_xy = rank != "X"
        lon = float(prim["lon"]) if has_xy else None
        lat = float(prim["lat"]) if has_xy else None
        sv = survey.get(fk)

        if has_xy:
            pt = Point(lon, lat)
            ib, iw = buffer_poly.covers(pt), ws_poly.covers(pt)
            in_buffer = ("内" if ib else "外") + ("" if verified else "（代表点による参考判定）")
            in_ws = ("内" if iw else "外") if verified else "判定不能（推定座標）"
        else:
            ib = False
            in_buffer, in_ws = "判定不能（座標なし）", "判定不能（座標なし）"

        if row:
            name = row["名称"] if not fk.startswith("moe018-") else f"妙見七つ井戸（{sv['survey_name']}）"
            base = dict(kana=row["ふりがな"], municipality=row["市区町村名"], address=row["所在地"], description=row["概要等"],
                        access=row["アクセス"], conservation=row["湧水保全活動"], source=SOURCE_NAME, source_url=SOURCE_URL,
                        source_retrieved=moe["retrieved_at"], moe_row=row["row"])
            vc = visit_category(row)
            acc = ACCESS.get(row["アクセス"], ("不明", "不明"))
            access_text, access_def = acc
        else:
            name = x["name"]
            base = dict(kana=x["kana"], municipality=x["municipality"], address=x["address"], description=x["description"],
                        access="", conservation="", source="埼玉県 湧水地調査（現地調査記録票）", source_url=sv["source_url"],
                        source_retrieved="2026-12-22", moe_row=None)
            vc = x["visit_category"]
            access_text, access_def = x["access_note"], "環境省の区分なし（県の調査地点）"

        e, w = elev.get(fk), wdist.get(fk)
        analyzed = verified and ib
        if analyzed and (e is None or w is None):
            raise SystemExit(f"検証済み地点 {fk} の標高/距離データがありません")
        themes_src = name + base["description"] + (sv["note_own"] if sv else "")
        rec = {
            "feature_id": f"yokoze-spring-{fk}",
            "moe_row": base["moe_row"],
            "name": name,
            "kana": base["kana"],
            "municipality": base["municipality"],
            "address": base["address"],
            "description": base["description"],
            "access": base["access"],
            "conservation": base["conservation"],
            "lon": lon,
            "lat": lat,
            "coord_method": prim["method"],
            "coord_ref": prim["ref"],
            "coord_level": prim["matched_level"],
            "coord_note": prim["note"],
            "alt_coord_refs": " / ".join(a["ref"] for a in alts),
            "alt_coord_distance_m": round(alt_d, 1) if alt_d is not None else None,
            "accuracy_rank": rank,
            "accuracy_label": RANKS[rank][0],
            "est_error": RANKS[rank][1],
            "verified": verified,
            "in_buffer": in_buffer,
            "in_watershed": in_ws,
            "elevation_m": float(e["elevation_m"]) if (analyzed and e) else None,
            "elevation_source": f"国土地理院 標高API（{e['hsrc']}）" if (analyzed and e) else "",
            "nearest_waterway_m": float(w["nearest_waterway_m"]) if (analyzed and w) else None,
            "nearest_waterway": (w["nearest_waterway_name"] or f"名称なし（{w['nearest_waterway_class']}）") if (analyzed and w) else "",
            "nearest_waterway_osm": w["nearest_waterway_osm"] if (analyzed and w) else "",
            "nearest_river_m": float(w["nearest_river_m"]) if (analyzed and w) else None,
            "nearest_river": w["nearest_river_name"] if (analyzed and w) else "",
            "visit_category": vc,
            "access_text": access_text,
            "access_definition": access_def,
            "themes": " ".join(t for t, pat in THEMES if re.search(pat, themes_src)),
            "place_text": place_text(rank, prim) if rank != "A" or prim["matched_level"] != "湧出点(GPS)" else "地図の位置は県の現地調査でGPS測定された地点（ほぼ正確）",
            "survey_date": sv["survey_date"] if sv else "",
            "survey_water_temp_c": float(sv["water_temp_c"]) if sv and sv["water_temp_c"] else None,
            "survey_air_temp_c": float(sv["air_temp_c"]) if sv and sv["air_temp_c"] else None,
            "survey_ph": float(sv["ph"]) if sv and sv["ph"] else None,
            "survey_ec_mS_m": float(sv["ec_mS_m"]) if sv and sv["ec_mS_m"] else None,
            "survey_flow_l_min": float(sv["flow_l_min"]) if sv and sv["flow_l_min"] else None,
            "survey_flow_point": sv["flow_point"] if sv else "",
            "survey_note": sv["note_own"] if sv else "",
            "survey_source": sv["source_title"] if sv else "",
            "survey_source_url": sv["source_url"] if sv else "",
            "trivia": " ／ ".join(t["text"] for t in trivia.get(fk, [])),
            "trivia_sources": " ／ ".join(f"{t['source_title']} {t['source_url']}" for t in trivia.get(fk, [])),
            "nearest_station": "",
            "nearest_station_m": None,
            "nearby_fudasho": "",
            "analysis_note": "" if analyzed else ("座標不明のため分析から除外" if rank == "X" else ("対象範囲外" if verified else "推定座標のため標高・距離分析から除外")),
            "source": base["source"],
            "source_url": base["source_url"],
            "source_retrieved": base["source_retrieved"],
        }
        if verified:
            st = min(stations, key=lambda p: haversine_m(lon, lat, float(p["lon"]), float(p["lat"])))
            rec["nearest_station"] = st["name"]
            rec["nearest_station_m"] = round(haversine_m(lon, lat, float(st["lon"]), float(st["lat"])), -1)
            rec["nearby_fudasho"] = " / ".join(p["name"] for p in fudasho if haversine_m(lon, lat, float(p["lon"]), float(p["lat"])) <= 300)
        records.append(rec)

    # 同一座標の重複検出
    groups = {}
    for r in records:
        if r["lon"] is not None:
            groups.setdefault((round(r["lon"], 6), round(r["lat"], 6)), []).append(r["feature_id"])
    for r in records:
        g = groups.get((round(r["lon"], 6), round(r["lat"], 6))) if r["lon"] is not None else None
        r["same_coord_ids"] = " ".join(x for x in g if x != r["feature_id"]) if g and len(g) > 1 else ""

    # ---- 出力 ----
    fields = list(records[0].keys())
    with open(OUT / f"{STEM}.csv", "w", encoding="utf-8-sig", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        wr.writeheader()
        for r in records:
            wr.writerow({k: ("" if v is None else v) for k, v in r.items()})

    feats = []
    for r in records:
        if r["lon"] is None:
            continue  # 座標不明はGeoJSONに含めない（CSVには含む）
        props = {k: v for k, v in r.items() if k not in ("lon", "lat")}
        feats.append({"type": "Feature", "id": r["feature_id"], "properties": props,
                      "geometry": {"type": "Point", "coordinates": [r["lon"], r["lat"]]}})
    gj = {"type": "FeatureCollection",
          "name": STEM,
          "metadata": {"version": VERSION, "license": "CC BY 4.0（出典表示: 環境省ホームページ（PDL1.0）を加工して作成、座標は国土地理院住所検索API・© OpenStreetMap contributors を参照）",
                       "generated_by": "code/build_dataset.py"},
          "pois": [{"kind": p["kind"], "name": p["name"], "lon": float(p["lon"]), "lat": float(p["lat"]), "osm_ref": p["osm_ref"]} for p in pois],
          "features": feats}
    (OUT / f"{STEM}.geojson").write_text(json.dumps(gj, ensure_ascii=False, indent=1), encoding="utf-8")

    # ---- 集計 ----
    study = [r for r in records if r["in_buffer"].startswith("内")]
    ver = [r for r in study if r["verified"]]
    est = [r for r in study if not r["verified"]]
    elevs = [r["elevation_m"] for r in ver]

    def stats(v):
        if not v:
            return None
        return {"n": len(v), "mean": round(statistics.mean(v), 1), "median": round(statistics.median(v), 1),
                "sd": round(statistics.stdev(v), 1) if len(v) > 1 else None, "min": min(v), "max": max(v)}

    summary = {
        "version": VERSION,
        "candidates_total": len(records),
        "study_area": "横瀬町行政界3kmバッファ（YOKOZEatlas2026 " + LAB_COMMIT[:7] + "）",
        "in_buffer_total": len(study),
        "in_buffer_verified": len(ver),
        "in_buffer_estimated": len(est),
        "rank_counts_in_buffer": {k: sum(1 for r in study if r["accuracy_rank"] == k) for k in "ABCDX"},
        "watershed_verified": {"inside": sum(1 for r in ver if r["in_watershed"] == "内"),
                               "outside": sum(1 for r in ver if r["in_watershed"] == "外")},
        "watershed_estimated_undetermined": len(est),
        "watershed_estimated_reference": {
            "inside": sum(1 for r in est if Point(r["lon"], r["lat"]).within(ws_poly)),
            "outside": sum(1 for r in est if not Point(r["lon"], r["lat"]).within(ws_poly)),
            "note": "推定座標（代表点）による参考値。分析結果としては扱わない"},
        "elevation_verified": stats(elevs),
        "elevation_by_watershed": {
            "inside": stats([r["elevation_m"] for r in ver if r["in_watershed"] == "内"]),
            "outside": stats([r["elevation_m"] for r in ver if r["in_watershed"] == "外"])},
        "nearest_waterway_verified": stats([r["nearest_waterway_m"] for r in ver]),
        "nearest_river_verified": stats([r["nearest_river_m"] for r in ver]),
        "visit_category_in_buffer": {c: sum(1 for r in study if r["visit_category"] == c) for c in ("行ける", "見るだけ", "立入できない", "枯渇", "不明")},
        "theme_counts_in_buffer": {t: sum(1 for r in study if t in r["themes"].split()) for t, _ in THEMES},
        "duplicate_coordinate_groups": [g for g in groups.values() if len(g) > 1],
        "pref_survey_in_buffer": sum(1 for r in study if r["survey_date"]),
        "water_temp_in_buffer": stats([r["survey_water_temp_c"] for r in study if r["survey_water_temp_c"] is not None]),
        "points": [{k: r[k] for k in ("feature_id", "name", "accuracy_rank", "verified", "in_watershed",
                                       "elevation_m", "nearest_waterway_m", "nearest_waterway",
                                       "nearest_river_m", "nearest_river", "visit_category", "nearest_station", "nearest_station_m")} for r in study],
    }
    (OUT / "analysis_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")

    # ---- XLSX（統合確認用） ----
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.title = "公開データ"
    ws.append(fields)
    for r in records:
        ws.append([r[k] for k in fields])
    ws2 = wb.create_sheet("原本_環境省")
    hdr = list(moe["rows"][0].keys())
    ws2.append(hdr)
    for row in moe["rows"]:
        ws2.append([row[h] for h in hdr])
    ws3 = wb.create_sheet("座標根拠")
    ev_fields = list(ev[0].keys())
    ws3.append(ev_fields)
    for e_ in ev:
        ws3.append([e_[k] for k in ev_fields])
    for title, path in (("県調査の測定値", "saitama_pref_survey_facts_20261222.csv"), ("補足情報", "trivia_20261222.csv")):
        rows_ = read_csv(RAW / path)
        sh = wb.create_sheet(title)
        sh.append(list(rows_[0].keys()))
        for r_ in rows_:
            sh.append(list(r_.values()))
    ws4 = wb.create_sheet("精度ランク")
    ws4.append(["rank", "label", "est_error"])
    for k, (lab, err) in RANKS.items():
        ws4.append([k, lab, err])
    wb.save(OUT / f"{STEM}.xlsx")

    print(json.dumps({k: summary[k] for k in ("in_buffer_total", "in_buffer_verified", "rank_counts_in_buffer",
                                               "watershed_verified", "elevation_verified",
                                               "nearest_waterway_verified", "duplicate_coordinate_groups")},
                     ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
