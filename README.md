# 横瀬 湧水マップ（YOKOZE Atlas 2026 12月ハッカソン）

横瀬町行政界3kmバッファ内の湧水を、**座標の根拠と精度を明記したうえで**整理し、横瀬川流域・河川・標高との位置関係を可視化・分析するウェブマップです。

- 公開URL（予定）：https://furuhashilab.github.io/Hackathon_Dec_MiaKozaki/ （GitHub Pages は未設定）
- 親プロジェクト：[YOKOZEatlas2026](https://github.com/furuhashilab/YOKOZEatlas2026)
- バージョン：v0.1.0（データ取得日 2026-12-21）

## 研究目的

横瀬町は武甲山・丸山などの山地に囲まれ、横瀬川とその支流（生川・城谷沢など）が町を流れています。湧水がどこにあり、流域・標高・河川とどんな位置関係にあるかを、公開データから再現可能な形で整理することを目的としました。

あわせて、既存の湧水座標の多くが住所からの推定（地区の代表点）であることを予備分析で確認したため、**位置の確からしさを地点ごとに評価し、精度が足りない地点は分析から外す**ことを方針にしました。

## 結果（v0.1.0）

| 項目 | 結果 |
| --- | --- |
| 検討した候補（環境省の表、秩父市・横瀬町・飯能市・皆野町） | 22件 |
| うち3kmバッファ内 | **13件** |
| 検証済み（A 1件・B 5件） | 6件 |
| 推定座標（C 6件・D 1件）→ 分析から除外 | 7件 |
| 横瀬川流域内 / 流域外（検証済み） | **2件 / 4件** |
| 標高（検証済み6件） | 224.8〜453.5 m（中央値 265.7 m） |
| 最寄り水路までの距離（同） | 14.9〜822.2 m（中央値 339.2 m） |
| 最寄り河川までの距離（同） | 22.7〜1564.0 m（中央値 466.2 m） |

- 横瀬川流域内で検証できたのは **城谷沢の井**（標高262.3 m、城谷沢まで約15 m、生川まで約133 m）と **お天狗様の湧水**（標高275.9 m、横瀬川まで約199 m）の2件です。
- 流域外の4件は荒川沿い（秩父市街）の寺社3件と浦山川沿いの大日堂の水です。大日堂の水は標高453.5 mと最も高く、浦山川の約23 m脇にあります。
- 秩父市街の龍神水・野坂寺の水は最寄り水路まで約600〜800 mあり、河岸から離れた段丘・丘陵の湧水と読めますが、OSMに描かれていない小水路・暗渠の影響を受けている可能性があります。
- 横瀬町の湧水4件のうち、北の入湧水（芦ヶ久保）と生川延命水は所在地が大字・町レベルで、流域内外も含めて**判定できませんでした**。

### 分析できなかった点とその理由

- **推定座標7件**（龍神社の水、冠岩の清水、知知夫滝坂水神社の清水、妙見七つ井戸、虚空蔵寺の水、北の入湧水、生川延命水）：所在地が大字・地区（または町名のみ）で、湧出点から数百m〜数km離れている可能性があります。標高や河川距離を計算すると誤った値になるため除外しました。流域内外も「判定不能」としています。
- **流域内外の比較統計**：検証済みが流域内2件・流域外4件と少なく、差を検定できる件数ではありません。表示している統計は記述的な目安です。
- **湧出点そのものの標高**：検証済み地点の多くは寺社境内（導水先）で、説明文でも「裏山から導水」とあります。標高は施設の値です。

## 分析手法

1. 環境省「埼玉県の代表的な湧水」の表から、バッファに掛かりうる4市町の22行を抽出（原文のまま保存）。
2. 所在地を国土地理院住所検索APIで検索し、一致レベル（番地／大字／市町村）を記録。
3. 説明文に出てくる寺社・集落をOSMで検索し、IDつきで同定。2資料の距離から精度ランク（A〜D、X）を付与。
4. 研究室の3kmバッファ・横瀬川流域界（YOKOZEatlas2026 `fa41c78`）で内外判定（shapely、ブラウザ上でもTurf.jsで再判定し一致を確認）。
5. 検証済み地点のみ、国土地理院標高APIで標高、OSM水路（river/stream）への最短距離を算出。

詳しくは [data/README.md](data/README.md) を参照してください。

## ウェブマップの機能

- MapLibre GL JS ＋ OpenFreeMap（liberty、3D建物）＋ Mapterhorn 地形（z≤12 planet.pmtiles、z13以上 6-56-25.pmtiles）＋ Turf.js
- 表示切替：湧水、横瀬町行政界、3kmバッファ、横瀬川流域界、河川・水路（OSM）、色別標高図、陰影起伏、3D地形
- 湧水クリックで名称・所在地・説明・保全活動・座標精度・座標の根拠・流域・標高・河川距離・出典をポップアップ表示
- 検索、精度ランクによる絞り込み、範囲外候補の表示、件数表示
- 分析タブ：件数、標高と水路・河川距離のグラフ、統計表、除外した地点と理由
- 巡回モード（URLは書き換えない）、手動選択時の `#feature_id` Permalink、共有ダイアログ
- CSV / GeoJSON / XLSX ダウンロード（再配布条件を確認した湧水データのみ）
- スマートフォンでは下部シート型パネル

## ファイル構成

```text
├── index.html / styles.css / app.js   ウェブマップ（ビルド不要）
├── assets/logo.svg                    アイコン（本プロジェクトで作成）
├── data/                              公開データと集計（data/README.md）
│   └── raw/                           原本・座標根拠・標高・水路距離
├── scripts/
│   ├── build_dataset.py               原本＋根拠 → GeoJSON/CSV/XLSX/集計
│   └── fetch_external.py              標高・水路距離・住所照合の取得（再取得用）
└── LICENSE
```

## 再現手順

```bash
pip install shapely openpyxl
python3 scripts/build_dataset.py          # data/ の公開ファイルと analysis_summary.json を再生成
python3 scripts/fetch_external.py selftest
# 外部APIからの再取得（任意。OSM更新で値が変わることがあります）
python3 scripts/fetch_external.py elevation
python3 scripts/fetch_external.py waterway
```

`build_dataset.py` は研究室リポジトリの固定コミットから3kmバッファと流域界をダウンロードして `.cache/lab/` に置きます（再配布はしません）。

ローカル表示：

```bash
python3 -m http.server 8000   # http://localhost:8000/
```

## 限界

- 環境省の表は「代表的な湧水」であり、地域の湧水を網羅したものではありません。
- 座標は住所検索とOSMの照合によるもので、現地確認はしていません。B は施設・番地の位置で、湧出点とは数十〜数百m異なりうる値です。
- 流域界は国土数値情報W12（1977年基準、2万5千分1地形図ベース）です。
- 水路距離はOSMに描かれた水路に依存します。描かれていない小水路・暗渠・湧水由来の細流は反映されません。
- 湧出の現況（枯渇など）は原表の記載のみで、確認していません（冠岩の清水は原表に「現在は枯渇」と記載）。
- `fetch_external.py` の標高・水路取得は作業環境のネットワーク制限のため本環境では実行しておらず、v0.1.0 の値は同じAPI・同じ計算式をブラウザ上で実行して得たものです。

## データ出典

| データ | 出典 | ライセンス |
| --- | --- | --- |
| 湧水の名称・所在地・説明 | [環境省 湧水保全ポータルサイト](https://www.env.go.jp/water/yusui/result/sub2/saitama.html) を加工して作成 | PDL1.0 |
| 座標照合 | 国土地理院 住所検索API／© OpenStreetMap contributors | 国土地理院コンテンツ利用規約／ODbL |
| 標高値 | 国土地理院 標高API | 国土地理院コンテンツ利用規約 |
| 色別標高図 | 地理院タイル | 国土地理院コンテンツ利用規約 |
| 水路距離・河川表示 | © OpenStreetMap contributors（Overpass API／OpenFreeMap） | ODbL |
| 行政界・3kmバッファ | [YOKOZEatlas2026](https://github.com/furuhashilab/YOKOZEatlas2026/tree/main/data/ysdi/Boudary)（OSM由来） | ODbL（読み込みのみ・非配布） |
| 横瀬川流域界 | [YOKOZEatlas2026](https://github.com/furuhashilab/YOKOZEatlas2026/blob/main/data/morigawa/watershed/YOKOZEriverWatershed.geojson)（国土数値情報 W12） | 国土数値情報利用規約（旧約款準拠、許諾条件の記載なし）。読み込みのみ・非配布 |
| 背景地図 | [OpenFreeMap](https://openfreemap.org/)（© OpenMapTiles, © OpenStreetMap contributors） | — |
| 地形 | [Mapterhorn](https://mapterhorn.com/) | Mapterhornの表示に従う |
| ライブラリ | MapLibre GL JS 5.6.0（BSD-3-Clause）、PMTiles 4.3.0（BSD-3-Clause）、Turf.js 7.2.0（MIT） | 各ライセンス |

## ライセンス

本リポジトリのコードとデータ（`data/` の公開ファイル）は **CC BY 4.0** です（[LICENSE](LICENSE)）。第三者のデータ・ライブラリは上表の元ライセンスに従います。

## 参考

- [YOKOZE Atlas 共通プロンプト（Issue #7）](https://github.com/furuhashilab/YOKOZEatlas2026/issues/7)／[行政界（#25）](https://github.com/furuhashilab/YOKOZEatlas2026/issues/25)／[流域界（#28）](https://github.com/furuhashilab/YOKOZEatlas2026/issues/28)
- [全国湧き水マップ（ProtoPedia）](https://protopedia.net/prototype/2052)
- [luckysharp5672/saitama-yusui-map](https://github.com/luckysharp5672/saitama-yusui-map)
