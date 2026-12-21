# data/ — 横瀬町周辺 湧水データセット v0.3.0

## ファイル

| ファイル | 内容 | 配布 |
| --- | --- | --- |
| `yokoze_springs_v0.3.0_MK.geojson` | 公開用 Point GeoJSON（WGS84、座標が得られた27件） | ○ CC BY 4.0 |
| `yokoze_springs_v0.3.0_MK.csv` | 公開用 CSV（UTF-8 BOM付き、全28件。座標不明の1件は lon/lat 空欄） | ○ CC BY 4.0 |
| `yokoze_springs_v0.3.0_MK.xlsx` | 統合確認用（公開データ／環境省原本／座標根拠／精度ランクの4シート） | ○ CC BY 4.0 |
| `analysis_summary.json` | 件数・標高・距離の集計結果（`scripts/build_dataset.py` が出力） | ○ CC BY 4.0 |
| `raw/moe_saitama_springs_candidates_20261221.json` | 環境省「埼玉県の代表的な湧水」の該当22行（原文のまま） | ○ PDL1.0 |
| `raw/coordinate_evidence_20261222.csv` | 座標の根拠（資料・地物ID・一致レベル）。`feature_key` 単位 | ○ CC BY 4.0 |
| `raw/saitama_pref_survey_facts_20261222.csv` | 埼玉県 湧水地調査の測定値（GPS座標・水温・気温・pH・EC・湧出量・調査日）と記録票PDFへのリンク。`note_own` は本プロジェクトの文 | △ 数値の事実のみ。県サイトは転載に許可が必要なため、正式配布前に県へ確認推奨 |
| `raw/extra_springs_20261222.json` | 県の調査だけにある対象範囲内の湧水3か所（説明文は本プロジェクトの文） | ○ CC BY 4.0（名称・所在地は県資料の事実） |
| `raw/trivia_20261222.csv` | 出典付きの補足情報（文は本プロジェクトで作成） | ○ CC BY 4.0 |
| `raw/gsi_elevation_20261222.csv` | 確認済み地点の標高（国土地理院 標高API） | ○ |
| `raw/osm_waterway_distance_20261222.csv` | 確認済み地点から最寄り水路・河川までの距離（OSM） | ○ |
| `raw/osm_poi_20261222.csv` | 駅7・札所3・武甲山の位置（OSM、Nominatim/Overpass） | ○ ODbL（非実質的部分） |

件数の対応：CSV・XLSX「公開データ」は28行（環境省22行のうち妙見七つ井戸を4井戸に分けて25行＋県調査のみ3行）。GeoJSONは座標不明の `yokoze-spring-moe011`（不動名水）を除く27件。主キーは `feature_id`：環境省の湧水は `yokoze-spring-moe` + 表の行番号3桁（妙見七つ井戸は `-1`〜`-4`）、県調査のみの湧水は `yokoze-spring-pref-<名前>`。

## 対象と抽出方法

- 原典：環境省 湧水保全ポータルサイト「[埼玉県の代表的な湧水](https://www.env.go.jp/water/yusui/result/sub2/saitama.html)」（2026-12-21 取得、全101件）
- 対象範囲：研究室の横瀬町行政界3kmバッファ（[YOKOZEatlas2026 Issue #25](https://github.com/furuhashilab/YOKOZEatlas2026/issues/25)、コミット `fa41c78`）
- 3kmバッファに掛かりうる秩父市・横瀬町・飯能市・皆野町の22行を抽出し、すべてについて座標を検討しました。うち13件がバッファ内です（検証済み6件、推定7件）。

## 座標の決め方と精度ランク

原表には緯度経度がなく、所在地（住所）と説明文だけです。そこで、次の独立した2種類の資料で位置を照合しました。

1. **国土地理院 住所検索API**：所在地文字列を検索し、一致したレベル（番地／大字・町／市町村）を記録
2. **OpenStreetMap（Overpass API・Nominatim）**：説明文に出てくる寺社・集落名の地物を検索し、OSMのID付きで記録

| ランク | 意味 | 誤差の目安 | 標高・距離分析 |
| --- | --- | --- | --- |
| A | 埼玉県の現地調査でGPS測定された地点、または独立2資料（番地と施設など）が50m以内で一致 | 〜50m | 対象 |
| B | 説明文の施設、または番地に同定（単一資料、または資料間差>50m） | 〜250m | 対象 |
| C | 大字・集落の代表点 | 数百m〜数km | **除外** |
| D | 市町村の代表点 | 数km | **除外** |
| X | 住所検索で所在地を特定できず座標なし | — | 除外 |

「検証済み」= A・B。C・D は地図上に白抜きで表示し、推定値であることをポップアップ・一覧・CSVに明記しています。架空の座標や手作業の位置ずらしは行っていません。

### 既存データ（吉井氏 saitama-yusui-map）との照合結果

予備分析で使った [luckysharp5672/saitama-yusui-map](https://github.com/luckysharp5672/saitama-yusui-map) の `springs.geojson` は、リポジトリにライセンス表記（LICENSEファイル・READMEの記載）が見当たらなかったため、**座標を再利用・再配布せず**、環境省の原表から独立に作り直しました。照合で分かったこと：

- バッファ内11件のうち8件が地区代表点、3件が番地代表点、という予備分析の結果を再現しました。
- 同一座標問題：妙見七つ井戸・虚空蔵寺の水（上宮地町の代表点）、お天狗様の湧水・生川延命水（どちらも「根古屋」「生川」が住所検索で見つからず**横瀬町全体の代表点**）。本データでは前者は重複フラグ付きC、後者はお天狗様の湧水を猿田彦神社（OSM）に同定してB、生川延命水はDとしました。
- 不動名水（所在地「秩父市荒川山口」）は住所検索で一致する大字がなく、既存データでは別の大字（荒川久那）の代表点が当てられていました。本データでは座標不明（X）としています。
- 大日堂の水・冠岩の清水（秩父市浦山）は、大字代表点ではバッファ外ですが、OSMの「浦山大日堂」「冠岩」地物ではバッファ内に入るため、今回は対象に含めました（13件）。
- 埼玉県「1997年版 湿地湧水地台帳」（Atlas Eco Saitama）も確認しましたが、バッファ内に上記の湧水と一致する名称の記録はなく、照合には使っていません（ライセンス表記も未確認のため不使用）。

## 埼玉県 湧水地調査の使い方（v0.3.0）

埼玉県の「[埼玉県内の湧水地について](https://www.pref.saitama.lg.jp/a0505/tikasui-jibantinka/yuusuicyousakekka.html)」で公開されている現地調査記録票（平成27年度 秩父地域、平成30年度）から、湧出点のGPS座標と測定値を手で転記しました。

- 環境省の湧水との対応：観音延命水＝延命水（大渕寺）、知知夫滝坂の湧水＝知知夫滝坂水神社の清水、野坂寺の湧水＝札所12番野坂寺の水、生川延命水、水くぐりの長命水（対象範囲外）。妙見七つ井戸は、記録票に「妙見七つ井戸の一つ」とある下堀・あらい・みざわ・今重の4井戸に分けました（七つのうち残り3つの位置は不明）。
- 県の調査だけにある対象範囲内の湧水：柿沢の湧水、中近の湧水、武甲酒造の井戸。
- 記録票の注意点：今重の井戸の経度はみざわの井戸と同じ値が書かれており（転記の可能性）、添付の地図の位置とは約20m違います。野坂寺の湧水は湧出点が確認できず、パイプの出口の位置です。
- 埼玉県のサイトは、掲載情報の転載には担当課の承認が必要としています。本データでは**数値の事実と出典リンクだけ**を使い、県の文章・写真は使っていません。

## 主な列（CSV / GeoJSON properties）

| 列 | 意味・単位 |
| --- | --- |
| `feature_id` | 主キー |
| `moe_row` | 環境省の表の行番号 |
| `name`, `kana`, `municipality`, `address`, `description`, `access`, `conservation` | 原表の名称・ふりがな・市区町村・所在地・概要等・アクセス記号・湧水保全活動（原文） |
| `lon`, `lat` | 経度・緯度（WGS84, 度）。GeoJSONでは geometry |
| `coord_method`, `coord_ref`, `coord_level`, `coord_note` | 座標の取得方法、参照した地物・検索語、一致レベル、注記 |
| `alt_coord_refs`, `alt_coord_distance_m` | 別資料の候補と、その最短距離（m） |
| `accuracy_rank`, `accuracy_label`, `est_error`, `verified` | 精度ランク・説明・誤差目安・検証済みフラグ |
| `in_buffer` | 3kmバッファ内外（推定座標は「参考判定」と明記） |
| `in_watershed` | 横瀬川流域界の内外（推定座標は「判定不能」） |
| `elevation_m`, `elevation_source` | 標高（m、検証済みのみ）と出典 |
| `nearest_waterway_m`, `nearest_waterway`, `nearest_waterway_osm` | 最寄りのOSM水路（river/stream）までの距離（m）・名称・ID |
| `nearest_river_m`, `nearest_river` | 最寄りのOSM河川（river）までの距離（m）・名称 |
| `same_coord_ids` | 同一座標に登録された他の `feature_id` |
| `analysis_note` | 分析から除外した理由 |
| `visit_category` | 訪問向けの区分：行ける（☆◎）／見るだけ（○）／立入できない（×）／枯渇（保全活動欄などに「枯渇」） |
| `access_text`, `access_definition` | アクセス記号のやさしい言い換えと、環境省ページの定義（☆：可（目視、近接、触れる）、◎：可（目視、近接）、○：可（目視のみ）、×：不可、―：不明） |
| `themes` | 説明文の語句で付けたテーマ（武甲山の水＝「武甲山」、寺社の湧水＝寺・神社・観音・不動・水神・札所・大日堂、歴史・伝承＝旧跡・伝え・神事・銘仙・最古・染色） |
| `place_text` | 場所の分かり具合の説明 |
| `nearest_station`, `nearest_station_m` | 最寄り駅と直線距離（m、10m単位、検証済みのみ） |
| `nearby_fudasho` | 300m以内にある秩父札所（OSM） |
| `survey_date`, `survey_water_temp_c`, `survey_air_temp_c`, `survey_ph`, `survey_ec_mS_m`, `survey_flow_l_min`, `survey_flow_point` | 埼玉県の現地調査の日付と測定値（℃、pH、mS/m、L/分）と、湧出量を測った場所 |
| `survey_note`, `survey_source`, `survey_source_url` | 記録票の内容を本プロジェクトの言葉でまとめた文と、記録票PDFへの出典 |
| `trivia`, `trivia_sources` | 補足情報（「 ／ 」区切り）と出典 |
| `source`, `source_url`, `source_retrieved` | 出典と取得日 |

原表の「写真等」列はリンク文字列のみのため公開データには含めていません（原本JSON・XLSXには保持）。

## 標高・距離の算出

- 標高：国土地理院 標高API（`getelevation.php`）。6件すべて1mレーザDEM由来。地点は施設の位置で、湧出点の標高ではありません。
- 水路距離：Overpass API で `way["waterway"~"^(river|stream)$"](35.90,139.05,36.04,139.21)` を取得（OSMデータ時点 2026-12-21T14:41:21Z）。各地点から全線分への最短距離を、地点中心の正距円筒近似で計算（`scripts/fetch_external.py` の `point_segment_m`）。

## ライセンス

- 本データセット（CSV / GeoJSON / XLSX / 集計）：**CC BY 4.0**
  - 出典表示例：「横瀬 湧水マップ v0.3.0（古橋研究室 YOKOZE Atlas ハッカソン, MiaKozaki）。環境省ホームページ『埼玉県の代表的な湧水』（https://www.env.go.jp/water/yusui/result/sub2/saitama.html）を加工して作成」
- 原典の名称・所在地・説明文：環境省ホームページ、**公共データ利用規約（第1.0版）PDL1.0**（CC BY 4.0互換）。加工している旨を表示しています。
- 座標の照合に用いたOSM地物の座標（5点）、駅・札所・山の位置（11点）と水路距離：© OpenStreetMap contributors（ODbL 1.0）。OSMFの「非実質的部分（insubstantial）」の指針の範囲の利用として出典を表示しています。
- 国土地理院 住所検索API・標高API：国土地理院コンテンツ利用規約に従い出典を表示。

### 配布しないデータ

| データ | 理由 |
| --- | --- |
| 横瀬町行政界・3kmバッファ | OSM由来（ODbL）。研究室リポジトリから直接読み込むだけにし、本リポジトリでは再配布しない |
| 横瀬川流域界 | 国土数値情報W12（流域界・非集水域）。個別ページに使用許諾条件（商用可／非商用）の記載がなく、旧利用約款準拠の扱いで再配布条件を確定できないため、研究室リポジトリから読み込むのみ |
| 国土数値情報W05 河川 | 使用許諾条件が「非商用」で、研究室の基本方針（商用利用可能なオープンデータのみ）に合わないため不使用。河川は OSM（OpenFreeMapのベクタタイル）で表示 |
| 全国湧き水マップ（tabi2.lol / LivLog） | 「All rights reserved」表記でデータの再配布条件が確認できず、APIも未使用。環境省の原表から作成 |
