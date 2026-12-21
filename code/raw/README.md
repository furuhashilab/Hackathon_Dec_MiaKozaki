# RAW データ

`code/build_dataset.py` の入力です。取得日はファイル名の日付（2026-12-21〜22）。

- `moe_saitama_springs_candidates_20261221.json` … 環境省 湧水保全ポータルサイト「[埼玉県の代表的な湧水](https://www.env.go.jp/water/yusui/result/sub2/saitama.html)」から、横瀬町行政界3kmバッファに掛かりうる秩父市・横瀬町・飯能市・皆野町の22行を原文のまま抜き出したもの
  - 利用条件: 公共データ利用規約（第1.0版）PDL1.0（CC BY 4.0 互換）
- `saitama_pref_survey_facts_20261222.csv` … 埼玉県「[埼玉県内の湧水地について](https://www.pref.saitama.lg.jp/a0505/tikasui-jibantinka/yuusuicyousakekka.html)」の現地調査記録票（平成27年度 秩父地域、平成30年度）から手で転記した、湧出点のGPS座標・水温・気温・pH・EC・湧出量・調査日と、記録票PDFへのリンク。`note_own` 列は本プロジェクトで書いた文
  - 利用条件: 県サイトは掲載情報の転載に担当課の承認が必要としているため、数値の事実と出典リンクだけを使用（県の文章・写真は使っていない）。正式に配布する前に埼玉県水環境課へ確認することをおすすめします
  - 記録票の注意点: 今重の井戸の経度はみざわの井戸と同じ値が書かれており（転記の可能性）、添付地図の位置とは約20m違う。野坂寺の湧水は湧出点が確認できず、パイプの出口の位置
- `extra_springs_20261222.json` … 県の調査だけにある対象範囲内の湧水3か所（柿沢の湧水・中近の湧水・武甲酒造の井戸）。名称・所在地は県資料の事実、説明文は本プロジェクトで作成
- `coordinate_evidence_20261222.csv` … 座標の根拠（参照した資料・地物ID・一致レベル）。県調査のない湧水は、国土地理院 住所検索API と OpenStreetMap（Overpass API・Nominatim）の寺社・集落を照合
- `gsi_elevation_20261222.csv` … 位置を確認できた地点の標高（国土地理院 標高API、国土地理院コンテンツ利用規約）
- `osm_waterway_distance_20261222.csv` … 位置を確認できた地点から、最寄りのOSM水路（river/stream）・河川（river）までの距離。Overpass API で `way["waterway"~"^(river|stream)$"](35.90,139.05,36.04,139.21)` を取得（© OpenStreetMap contributors、ODbL）
- `osm_poi_20261222.csv` … 駅7・札所3・武甲山の位置（© OpenStreetMap contributors、ODbL の非実質的部分として出典表示）
- `trivia_20261222.csv` … 詳細画面の「もっと知る」。各行に出典URL。文は本プロジェクトで作成

## 置いていないデータ

| データ | 理由 |
| --- | --- |
| 横瀬町行政界・3kmバッファ | OSM由来（ODbL）。研究室リポジトリ [YOKOZEatlas2026](https://github.com/furuhashilab/YOKOZEatlas2026)（コミット `fa41c78`）から読み込むだけで、再配布しない |
| 横瀬川流域界 | 国土数値情報W12。個別ページに使用許諾条件の記載がなく再配布条件を確定できないため、研究室リポジトリから読み込むだけ |
| 国土数値情報W05 河川 | 使用許諾条件が「非商用」のため不使用。川はOSMで表示 |
| 全国湧き水マップ（tabi2.lol / LivLog） | 「All rights reserved」でデータの再配布条件が確認できないため不使用 |
| 吉井氏 saitama-yusui-map の座標 | ライセンス表記が見当たらないため、照合に使っただけで再利用・再配布していない |
