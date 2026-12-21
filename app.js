/* 横瀬 湧水マップ v0.3.0 — MapLibre GL JS + Turf.js + OpenFreeMap + Mapterhorn
 * 見る人の目的（行ける湧き水を探す／寺社めぐり／由来を知る／地形とのつながり）を中心にした構成 */
(() => {
  "use strict";

  const VERSION = "v0.3.0";
  const DATA_URL = "data/yokoze_springs_v0.2.0_MK.geojson";
  const SUMMARY_URL = "data/analysis_summary.json";
  const LAB = "https://raw.githubusercontent.com/furuhashilab/YOKOZEatlas2026/fa41c7803ca8c72c7f7dbe2ea220b131d0ceada3/data";
  const LAB_URLS = {
    town: `${LAB}/ysdi/Boudary/YokozeTownBoundary_OSM.geojson`,
    buffer: `${LAB}/ysdi/Boudary/3kmBuffer/YokozeTownBoundary_OSM_3kmBuffer.geojson`,
    watershed: `${LAB}/morigawa/watershed/YOKOZEriverWatershed.geojson`,
  };
  const BASE_STYLE = "https://tiles.openfreemap.org/styles/positron"; // 落ち着いた地図に湧き水を浮かび上がらせる
  const MAPTERHORN_PLANET = "https://download.mapterhorn.com/planet.pmtiles";
  const MAPTERHORN_REGION = "https://download.mapterhorn.com/6-56-25.pmtiles"; // 横瀬町を含むz6タイル（z13〜16）
  const DEM_MAXZOOM = 14;
  const HOME = { center: [139.105, 35.968], zoom: 11.4 };
  // 場所が未確認の湧き水に描く「目安の範囲」の半径（km）。大字・集落代表点=1km、町代表点=2.5km
  const UNCERTAIN_RADIUS_KM = { C: 1.0, D: 2.5 };

  const CAT = {
    "行ける": { key: "go", color: "#0897a6", label: "近くまで行ける" },
    "見るだけ": { key: "see", color: "#2c9d93", label: "見るだけ" },
    "立入できない": { key: "no", color: "#8c9597", label: "立入できない" },
    "枯渇": { key: "dry", color: "#9a7a58", label: "枯渇" },
    "不明": { key: "no", color: "#8c9597", label: "アクセス不明" },
  };
  const hasTheme = (p, t) => String(p.themes || "").split(" ").includes(t);
  const PURPOSES = [
    { id: "all", label: "すべて", f: () => true },
    { id: "go", label: "近くまで行ける", f: (p) => p.visit_category === "行ける" },
    { id: "temple", label: "寺社めぐり", f: (p) => hasTheme(p, "寺社の湧水") },
    { id: "buko", label: "武甲山の水", f: (p) => hasTheme(p, "武甲山の水") },
    { id: "history", label: "歴史・伝承", f: (p) => hasTheme(p, "歴史・伝承") },
    { id: "sure", label: "場所がはっきり", f: (p) => p.verified },
  ];

  const state = {
    features: [], byId: new Map(), pois: [], summary: null, lab: {},
    purpose: "all", query: "", sort: "rec", showOutside: false,
    selected: null, story: -1, auto: false, autoTimer: null, visited: new Set(),
  };
  const VISITED_KEY = "yokoze-springs-visited";
  try { JSON.parse(localStorage.getItem(VISITED_KEY) || "[]").forEach((id) => state.visited.add(id)); } catch (e) { /* 保存できない環境では記録しない */ }
  const saveVisited = () => { try { localStorage.setItem(VISITED_KEY, JSON.stringify([...state.visited])); } catch (e) { /* 無視 */ } };

  /* 湧き水の旅：文章は環境省の説明文と、このマップで測った値だけから書く */
  const ID = (row) => `yokoze-spring-moe${String(row).padStart(3, "0")}`;
  const STORY = [
    { title: "武甲山のふもとへ", ids: [], cam: { center: [139.103, 35.992], zoom: 12.2, pitch: 70, bearing: 185 },
      text: "横瀬町の南にそびえる武甲山。そのふもとと周りの谷に、地域の人が守ってきた湧き水が13か所あります。" },
    { title: "秩父最古の清水", ids: [ID(10)], cam: { center: [139.0803, 35.9950], zoom: 15.6, pitch: 62, bearing: 30 },
      text: "今宮神社の境内に湧く龍神水は、武甲山の伏流水が湧き出ている秩父最古の清水。毎年4月4日の水分神事では、この水が秩父神社に授けられます。" },
    { title: "札所の寺をうるおす水", ids: [ID(17), ID(15)], cam: { center: [139.0762, 35.9762], zoom: 13.7, pitch: 60, bearing: -40 },
      text: "札所12番野坂寺は東側の丘陵から、札所27番大渕寺は裏山から。湧き水を寺の水屋に引いて使っています。" },
    { title: "横瀬川の谷へ", ids: [ID(93), ID(94)], cam: { center: [139.1068, 35.978], zoom: 14.5, pitch: 62, bearing: 150 },
      text: "絹の染色に使われ、秩父銘仙へとつながった城谷沢の井。猿田彦神社の境内へ、裏山からパイプで引かれるお天狗様の湧水。どちらも横瀬川の流域にあります。" },
    { title: "浦山川の奥", ids: [ID(13)], cam: { center: [139.0867, 35.9097], zoom: 14.6, pitch: 68, bearing: 210 },
      text: "浦山の沢の奥から寺へ引かれる大日堂の水。寺の標高は約450m、浦山川のすぐそばにあります。" },
    { title: "まだ場所が分からない湧き水", ids: [ID(92), ID(95), ID(12), ID(16), ID(18), ID(19), ID(14)], cam: { center: [139.112, 35.972], zoom: 11.6, pitch: 45, bearing: 0 },
      text: "丸山の中腹の北の入湧水、武甲山麓の杉山山腹の生川延命水、高篠山の山頂近くの龍神社の水――。資料には地区名しかなく、正確な場所はまだ分かっていません。「?」の印がその地区です。" },
    { title: "たずねてみよう", ids: [], cam: { center: [139.098, 35.962], zoom: 11.6, pitch: 50, bearing: -10 },
      text: "近くまで行って見られる湧き水は10か所。行ったら「行った」を押して、スタンプを集めてみてください。", end: true },
  ];

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const status = (t) => { $("#status").textContent = t || ""; };
  const inBuffer = (p) => String(p.in_buffer).startsWith("内");
  const cat = (p) => CAT[p.visit_category] || CAT["不明"];
  const firstSentence = (t) => (String(t).match(/^.*?。/) || [t])[0];
  const km = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m / 10) * 10}m`);
  const areaName = (p) => p.address.replace(/^秩父郡/, "").replace(/(地内|番地.*|\d.*)$/, "").replace(/（.*）/, "").trim();

  /* ---------- Mapterhorn DEM：z≤12 は全球、z13以上は地域アーカイブ ---------- */
  const planet = new pmtiles.PMTiles(MAPTERHORN_PLANET);
  const region = new pmtiles.PMTiles(MAPTERHORN_REGION);
  const inRegion = (z, x, y) => (x >> (z - 6)) === 56 && (y >> (z - 6)) === 25;
  maplibregl.addProtocol("mapterhorn", async (params, abort) => {
    const [z, x, y] = params.url.match(/mapterhorn:\/\/(\d+)\/(\d+)\/(\d+)/).slice(1).map(Number);
    const src = z >= 13 && inRegion(z, x, y) ? region : planet;
    const r = await src.getZxy(z, x, y, abort.signal).catch(() => null);
    if (!r) throw new Error(`DEM tile missing ${z}/${x}/${y}`);
    return { data: new Uint8Array(r.data), cacheControl: r.cacheControl, expires: r.expires };
  });

  const map = new maplibregl.Map({ container: "map", style: BASE_STYLE, center: HOME.center, zoom: HOME.zoom, maxPitch: 75, attributionControl: false });
  map.addControl(new maplibregl.AttributionControl({
    compact: true,
    customAttribution: [
      '湧水: <a href="https://www.env.go.jp/water/yusui/result/sub2/saitama.html" target="_blank">環境省</a>を加工',
      '<a href="https://mapterhorn.com/" target="_blank">Mapterhorn</a>',
      '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">地理院タイル</a>',
      '流域界: 国土数値情報(W12)',
      '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a>',
    ],
  }), "bottom-right");
  const collapseAttrib = () => {
    if (window.innerWidth < 760) document.querySelectorAll(".maplibregl-ctrl-attrib").forEach((el) => el.classList.remove("maplibregl-compact-show"));
  };
  map.once("load", collapseAttrib);
  // パネルが地図の上に浮いているので、見えている範囲の中心に寄せる
  function fitPadding() {
    const mobile = window.innerWidth < 760;
    const panel = document.getElementById("panel").getBoundingClientRect();
    map.setPadding(mobile ? { top: 60, bottom: Math.round(panel.height) + 16, left: 0, right: 0 } : { left: Math.round(panel.right) + 10, top: 0, bottom: 0, right: 0 });
  }
  map.once("load", fitPadding);
  window.addEventListener("resize", fitPadding);
  map.on("resize", collapseAttrib);
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

  /* ---------- データ ---------- */
  const fetchJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); });
  const dataReady = Promise.all([fetchJSON(DATA_URL), fetchJSON(SUMMARY_URL)]).then(([gj, sum]) => {
    state.features = gj.features;
    state.pois = gj.pois || [];
    gj.features.forEach((f) => state.byId.set(f.properties.feature_id, f));
    state.summary = sum;
  });
  const labReady = Promise.allSettled(Object.entries(LAB_URLS).map(([k, u]) => fetchJSON(u).then((g) => { state.lab[k] = g; })));

  // 場所が未確認の湧き水の記号：点線の輪に「?」
  function ringImage() {
    const k = 2, size = 30, c = document.createElement("canvas");
    c.width = c.height = size * k;
    const g = c.getContext("2d");
    g.scale(k, k);
    g.beginPath(); g.arc(15, 15, 11, 0, Math.PI * 2);
    g.fillStyle = "rgba(247,248,246,.92)"; g.fill();
    g.setLineDash([3, 2.5]); g.lineWidth = 1.8; g.strokeStyle = "#a8642e"; g.stroke();
    g.fillStyle = "#a8642e"; g.font = "bold 13px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("?", 15, 15.5);
    return { width: size * k, height: size * k, data: g.getImageData(0, 0, size * k, size * k).data };
  }

  // 背景地図を石灰岩のような落ち着いた色に寄せる
  function tuneBasemap() {
    map.getStyle().layers.forEach((l) => {
      const sl = l["source-layer"];
      try {
        if (l.type === "background") map.setPaintProperty(l.id, "background-color", "#e9ece8");
        else if (sl === "water" && l.type === "fill") map.setPaintProperty(l.id, "fill-color", "#c6dfe3");
        else if ((sl === "landcover" || sl === "park") && l.type === "fill") map.setPaintProperty(l.id, "fill-color", "#dbe3d6");
        else if (sl === "waterway" && l.type === "line") map.setPaintProperty(l.id, "line-color", "#9fc6d6");
        // ローマ字表記（例：NAKAMURAMACHI）を出さず、日本語の名前だけにする
        if (l.type === "symbol" && l.layout && l.layout["text-field"] && ["place", "poi", "water_name", "transportation_name", "mountain_peak", "aerodrome_label"].includes(sl))
          map.setLayoutProperty(l.id, "text-field", ["coalesce", ["get", "name:ja"], ["get", "name"]]);
      } catch (e) { /* 一部のレイヤーは色の指定方法が異なるため無視 */ }
    });
  }

  // 「行ける」湧き水の波紋。動きを減らす設定のときは止める
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function ripple(now) {
    if (map.getLayer("springs-pulse")) {
      const t = (now % 2600) / 2600;
      map.setPaintProperty("springs-pulse", "circle-radius", 9 + 26 * t);
      map.setPaintProperty("springs-pulse", "circle-stroke-opacity", 0.7 * (1 - t));
    }
    requestAnimationFrame(ripple);
  }

  map.on("load", async () => {
    status("湧き水を読み込み中…");
    const before = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
    tuneBasemap();
    if (!map.hasImage("ring-q")) map.addImage("ring-q", ringImage(), { pixelRatio: 2 });

    map.addSource("relief", { type: "raster", tileSize: 256, maxzoom: 15, tiles: ["https://cyberjapandata.gsi.go.jp/xyz/relief/{z}/{x}/{y}.png"], attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">地理院タイル（色別標高図）</a>' });
    map.addLayer({ id: "relief", type: "raster", source: "relief", paint: { "raster-opacity": 0.5 }, layout: { visibility: "none" } }, before);
    map.addSource("dem", { type: "raster-dem", tiles: ["mapterhorn://{z}/{x}/{y}"], encoding: "terrarium", tileSize: 512, maxzoom: DEM_MAXZOOM, attribution: '<a href="https://mapterhorn.com/" target="_blank">Mapterhorn</a>' });
    if (!location.hash) { map.setTerrain({ source: "dem", exaggeration: 1.4 }); document.querySelector('[data-layer="terrain"]').checked = true; }
    map.addLayer({ id: "hillshade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.55, "hillshade-shadow-color": "#56635f", "hillshade-highlight-color": "#fbfbf8", "hillshade-accent-color": "#7d8a84" } }, before);

    const omt = Object.entries(map.getStyle().sources).find(([, s]) => s.type === "vector")?.[0];
    if (omt) {
      map.addLayer({ id: "rivers-stream", type: "line", source: omt, "source-layer": "waterway", minzoom: 11, filter: ["in", ["get", "class"], ["literal", ["stream", "ditch", "drain", "canal"]]], paint: { "line-color": "#5aa6d2", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.6, 16, 2.2] } }, before);
      map.addLayer({ id: "rivers-glow", type: "line", source: omt, "source-layer": "waterway", filter: ["==", ["get", "class"], "river"], paint: { "line-color": "#9ae8f2", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 6, 16, 18], "line-blur": ["interpolate", ["linear"], ["zoom"], 9, 4, 16, 10], "line-opacity": 0.7 } }, before);
      map.addLayer({ id: "rivers-river", type: "line", source: omt, "source-layer": "waterway", filter: ["==", ["get", "class"], "river"], paint: { "line-color": "#2f86bd", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.3, 16, 5] } }, before);
    }

    await labReady;
    if (state.lab.watershed) {
      map.addSource("watershed", { type: "geojson", data: state.lab.watershed });
      map.addLayer({ id: "watershed-fill", type: "fill", source: "watershed", paint: { "fill-color": "#5d7a52", "fill-opacity": 0.12 } }, before);
      map.addLayer({ id: "watershed-line", type: "line", source: "watershed", paint: { "line-color": "#5d7a52", "line-width": 2, "line-opacity": 0.9 } });
    }
    if (state.lab.buffer) {
      map.addSource("buffer", { type: "geojson", data: state.lab.buffer });
      map.addLayer({ id: "buffer-line", type: "line", source: "buffer", layout: { visibility: "none" }, paint: { "line-color": "#6b8a7a", "line-width": 1.6, "line-dasharray": [3, 2] } });
    }
    if (state.lab.town) {
      const town = { type: "FeatureCollection", features: state.lab.town.features.filter((f) => /Polygon/.test(f.geometry.type)) };
      map.addSource("town", { type: "geojson", data: town });
      map.addLayer({ id: "town-line", type: "line", source: "town", paint: { "line-color": "#1d2b2d", "line-width": 1.4, "line-opacity": 0.55, "line-dasharray": [6, 3] } });
    }
    const missing = Object.keys(LAB_URLS).filter((k) => !state.lab[k]);

    await dataReady;
    // 駅
    map.addSource("stations", { type: "geojson", data: { type: "FeatureCollection", features: state.pois.filter((p) => p.kind === "station").map((p) => ({ type: "Feature", properties: { name: p.name }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } })) } });
    map.addLayer({ id: "stations-pt", type: "circle", source: "stations", paint: { "circle-radius": 4.5, "circle-color": "#ffffff", "circle-stroke-color": "#1d2b2d", "circle-stroke-width": 2 } });
    map.addLayer({ id: "stations-lbl", type: "symbol", source: "stations", minzoom: 11, layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11.5, "text-offset": [0, 1.1], "text-anchor": "top" }, paint: { "text-color": "#333", "text-halo-color": "#fff", "text-halo-width": 1.5 } });

    // 場所が未確認の湧き水：目安の範囲（代表点を中心にした円）
    const rings = state.features.filter((f) => !f.properties.verified).map((f) =>
      turf.circle(f.geometry.coordinates, UNCERTAIN_RADIUS_KM[f.properties.accuracy_rank] || 1, { steps: 72, units: "kilometers", properties: { feature_id: f.properties.feature_id } }));
    map.addSource("uncertain", { type: "geojson", data: turf.featureCollection(rings) });
    map.addLayer({ id: "unc-fill", type: "fill", source: "uncertain", filter: ["==", ["get", "feature_id"], ""], paint: { "fill-color": "#f0aa5a", "fill-opacity": 0.12 } });
    map.addLayer({ id: "unc-line", type: "line", source: "uncertain", filter: ["==", ["get", "feature_id"], ""], paint: { "line-color": "#c27a2c", "line-width": 1.5, "line-dasharray": [2, 2], "line-opacity": 0.8 } });

    // 湧き水
    const fc = { type: "FeatureCollection", features: state.features.map((f) => ({ ...f, properties: { ...f.properties, color: cat(f.properties).color, label: f.properties.verified ? f.properties.name : `${f.properties.name}（場所未確認）` } })) };
    map.addSource("springs", { type: "geojson", data: fc });
    const ver = ["==", ["get", "verified"], true];
    map.addLayer({ id: "springs-glow", type: "circle", source: "springs", filter: ["==", ["get", "verified"], true], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 16, 15, 26], "circle-color": "#7fe0e6", "circle-opacity": 0.45, "circle-blur": 1 } });
    map.addLayer({ id: "springs-sel", type: "circle", source: "springs", filter: ["==", ["get", "feature_id"], ""], paint: { "circle-radius": 24, "circle-color": "rgba(8,151,166,.12)", "circle-stroke-color": "#1d2b2d", "circle-stroke-width": 1.5 } });
    // 波紋：外側の2本の輪＋芯。「行ける」湧き水だけ外へ広がる輪が動く
    map.addLayer({ id: "springs-pulse", type: "circle", source: "springs", filter: ["all", ver, ["==", ["get", "visit_category"], "行ける"]], paint: { "circle-radius": 7, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 1.4, "circle-stroke-opacity": 0.5 } });
    map.addLayer({ id: "springs-ring2", type: "circle", source: "springs", filter: ver, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 12, 15, 18], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 1, "circle-stroke-opacity": 0.45 } });
    map.addLayer({ id: "springs-ring1", type: "circle", source: "springs", filter: ver, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 8, 15, 12], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 1.6, "circle-stroke-opacity": 0.8 } });
    map.addLayer({ id: "springs-core", type: "circle", source: "springs", filter: ver, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4, 15, 6], "circle-color": ["get", "color"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.2 } });
    map.addLayer({
      id: "springs", type: "symbol", source: "springs",
      layout: {
        "icon-image": ["case", ["get", "verified"], "", "ring-q"], "icon-size": ["interpolate", ["linear"], ["zoom"], 9, 0.8, 14, 1.05], "icon-allow-overlap": true,
        "text-field": ["step", ["zoom"], "", 11.6, ["get", "label"]], "text-font": ["Noto Sans Regular"], "text-size": 12.5, "text-anchor": "top", "text-offset": [0, 1.0], "text-optional": true,
        "symbol-sort-key": ["case", ["get", "verified"], 0, 1],
      },
      paint: { "text-color": ["case", ["get", "verified"], "#0b3d4a", "#8a4f20"], "text-halo-color": "#f7f8f6", "text-halo-width": 1.8 },
    });
    map.addLayer({ id: "springs-got", type: "circle", source: "springs", filter: ["in", ["get", "feature_id"], ["literal", []]], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 7, 15, 11], "circle-color": "#c9a227", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } }, "springs");
    if (!calm) requestAnimationFrame(ripple);
    ["springs", "springs-core", "springs-ring1"].forEach((id) => map.on("click", id, (e) => selectFeature(e.features[0].properties.feature_id, { manual: true })));
    ["springs", "springs-core", "springs-ring1"].forEach((id) => {
      map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
    });

    renderChips();
    applyFilters();
    renderTerrainStory();
    renderStamps();
    status(missing.length ? `研究室データの読み込みに失敗: ${missing.join(", ")}` : "");
    if (location.hash) restoreFromHash();
    else openStory(0, { intro: true });
  });
  map.on("error", (e) => console.warn("map error", e?.error?.message || e));

  /* ---------- さがす：絞り込み・カード ---------- */
  function scoped() { return state.features.filter((f) => state.showOutside || inBuffer(f.properties)); }

  function renderChips() {
    const base = scoped();
    $("#purposeChips").innerHTML = PURPOSES.map((pp) => {
      const n = base.filter((f) => pp.f(f.properties)).length;
      return `<button type="button" role="radio" aria-checked="${pp.id === state.purpose}" data-id="${pp.id}">${esc(pp.label)}<span class="n">${n}</span></button>`;
    }).join("");
    $("#purposeChips").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
      state.purpose = b.dataset.id; renderChips(); applyFilters();
    }));
    const go = base.filter((f) => f.properties.visit_category === "行ける").length;
    $("#lead").innerHTML = `武甲山のふもと、横瀬町とその周りに湧き水が <b>${base.length}</b> か所。そのうち <b>${go}</b> か所は、近くまで行って見られます。`;
  }

  function visibleFeatures() {
    const pp = PURPOSES.find((x) => x.id === state.purpose) || PURPOSES[0];
    const q = state.query.trim().toLowerCase();
    const list = scoped().filter((f) => {
      const p = f.properties;
      if (!pp.f(p)) return false;
      if (q && !`${p.name} ${p.kana} ${p.address} ${p.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const catOrder = { "行ける": 0, "見るだけ": 1, "立入できない": 2, "枯渇": 3, "不明": 4 };
    const big = 1e9;
    const sorters = {
      rec: (a, b) => (b.verified - a.verified) || (catOrder[a.visit_category] - catOrder[b.visit_category]) || (a.moe_row - b.moe_row),
      station: (a, b) => (a.nearest_station_m ?? big) - (b.nearest_station_m ?? big) || (a.moe_row - b.moe_row),
      elev: (a, b) => (b.elevation_m ?? -big) - (a.elevation_m ?? -big) || (a.moe_row - b.moe_row),
    };
    return list.sort((x, y) => sorters[state.sort](x.properties, y.properties));
  }

  function badgesHTML(p, full) {
    const c = cat(p);
    const b = [`<span class="badge ${c.key}">${esc(c.label)}</span>`];
    if (!p.verified) b.push(`<span class="badge unk">場所は未確認</span>`);
    if (p.nearest_station) b.push(`<span class="badge">${esc(p.nearest_station)}から${km(p.nearest_station_m)}</span>`);
    if (p.nearby_fudasho) b.push(`<span class="badge fuda">札所のそば</span>`);
    if (full) String(p.themes || "").split(" ").filter(Boolean).forEach((t) => b.push(`<span class="badge">${esc(t)}</span>`));
    return b.join("");
  }

  function markerHTML(p) {
    return p.verified ? `<span class="drop d-${cat(p).key}" aria-hidden="true"></span>` : `<span class="ring" aria-hidden="true"></span>`;
  }

  function applyFilters() {
    const vis = visibleFeatures();
    const ids = vis.map((f) => f.properties.feature_id);
    const flt = ["in", ["get", "feature_id"], ["literal", ids]];
    if (map.getLayer("springs")) {
      const ver = ["==", ["get", "verified"], true];
      map.setFilter("springs", flt);
      ["springs-ring1", "springs-ring2", "springs-core", "springs-glow"].forEach((l) => map.setFilter(l, ["all", ver, flt]));
      map.setFilter("springs-pulse", ["all", ver, ["==", ["get", "visit_category"], "行ける"], flt]);
    }
    $("#count").textContent = `${vis.length} か所を表示` + (state.sort === "station" ? "（場所がはっきりしている湧き水を駅に近い順に）" : "");
    $("#cards").innerHTML = vis.map((f) => {
      const p = f.properties;
      return `<li><button type="button" class="card" data-id="${esc(p.feature_id)}">${markerHTML(p)}<span><span class="cname">${esc(p.name)}</span>${state.visited.has(p.feature_id) ? '<span class="got" title="行った">済</span>' : ""}<span class="carea">${esc(areaName(p))}</span></span><span class="cline">${esc(firstSentence(p.description))}</span><span class="badges">${badgesHTML(p, false)}</span></button></li>`;
    }).join("");
    $("#cards").querySelectorAll(".card").forEach((b) => b.addEventListener("click", () => selectFeature(b.dataset.id, { manual: true })));
    return vis;
  }

  /* ---------- 詳細 ---------- */
  function terrainSentence(p) {
    if (!p.verified) return "";
    const ws = p.in_watershed === "内" ? "横瀬川の流域の中" : "横瀬川の流域の外（荒川・浦山川側）";
    const wName = String(p.nearest_waterway || "");
    const near = p.nearest_waterway_m != null ? `いちばん近い川・沢は${wName.startsWith("名称なし") ? "名前のない沢" : wName}で約${km(p.nearest_waterway_m)}` : "";
    const river = p.nearest_river && p.nearest_river !== wName ? `、${p.nearest_river}まで約${km(p.nearest_river_m)}` : "";
    return `標高 <b>${Math.round(p.elevation_m)}m</b>。${esc(ws)}にあります。${esc(near + river)}。`;
  }

  function linksHTML(p) {
    const [lon, lat] = state.byId.get(p.feature_id).geometry.coordinates;
    if (p.verified) {
      return `<div class="actions">
        <a href="https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=walking" target="_blank" rel="noopener">Googleマップで行き方</a>
        <a class="sub" href="https://maps.gsi.go.jp/#17/${lat}/${lon}/" target="_blank" rel="noopener">地理院地図で見る</a></div>`;
    }
    return `<div class="actions"><a class="sub" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + " " + areaName(p))}" target="_blank" rel="noopener">名前で地図検索</a></div>`;
  }

  function renderDetail(p) {
    const vis = visibleFeatures();
    const i = vis.findIndex((f) => f.properties.feature_id === p.feature_id);
    const prev = i > 0 ? vis[i - 1].properties : null;
    const next = i >= 0 && i < vis.length - 1 ? vis[i + 1].properties : null;
    const howto = [
      `<dt>行けるか</dt><dd>${esc(p.access_text)}<br><span class="note">環境省の区分：${esc(p.access)} ${esc(p.access_definition)}</span></dd>`,
      `<dt>場所</dt><dd>${esc(p.address)}<br><span class="note">${esc(p.place_text)}</span></dd>`,
      p.nearest_station ? `<dt>最寄り駅</dt><dd>${esc(p.nearest_station)}から直線で約${km(p.nearest_station_m)}</dd>` : "",
      p.nearby_fudasho ? `<dt>札所</dt><dd>${esc(p.nearby_fudasho)}（300m以内）</dd>` : "",
      p.conservation ? `<dt>保全・管理</dt><dd>${esc(p.conservation)}</dd>` : "",
    ].join("");
    let note = "";
    if (!p.verified) {
      note = `<div class="warn">環境省の資料には「${esc(areaName(p))}」までしか書かれておらず、正確な場所は分かっていません。地図の「?」と点線の円は、地区の代表点と、その周りの目安の範囲です。行く場合は現地の案内や地元の方に確かめてください。</div>`;
    } else if (/導水/.test(p.coord_note)) {
      note = `<p class="note">地図の位置は水が引かれている寺社の場所です。湧き出しているところは${/裏山/.test(p.description) ? "裏山" : "奥の沢"}にあります。</p>`;
    }
    $("#detailView").innerHTML = `
      <button type="button" class="back" id="backBtn">← 一覧にもどる</button>
      <div class="d-head">${markerHTML(p)}<div><h2>${esc(p.name)}</h2><div class="d-kana">${esc(p.kana)}・${esc(p.municipality)}</div></div></div>
      <div class="d-badges">${badgesHTML(p, true)}</div>
      <p class="d-story">${esc(p.description)}</p>
      ${p.visit_category === "行ける" || p.visit_category === "見るだけ" ? `<button type="button" class="stamp-btn" id="stampBtn" aria-pressed="${state.visited.has(p.feature_id)}"><span class="seal">済</span>${state.visited.has(p.feature_id) ? "行った！" : "行ったら押す"}</button>` : ""}
      ${note}
      <div class="d-sec"><h3>行き方</h3><dl class="facts">${howto}</dl>${linksHTML(p)}</div>
      ${p.verified ? `<div class="d-sec"><h3>地形のメモ</h3><p class="terrain-line">${terrainSentence(p)}</p></div>` : ""}
      <details class="src"><summary>位置の根拠と出典</summary>
        <p>精度ランク ${esc(p.accuracy_rank)}：${esc(p.accuracy_label)}（誤差の目安 ${esc(p.est_error)}）<br>
        位置：${esc(p.coord_method)}（${esc(p.coord_ref)}）${p.coord_note ? "<br>" + esc(p.coord_note) : ""}
        ${p.alt_coord_refs ? `<br>別資料：${esc(p.alt_coord_refs)}（差 約${Math.round(p.alt_coord_distance_m)}m）` : ""}
        ${p.same_coord_ids ? `<br>同じ代表点に登録：${esc(p.same_coord_ids.split(" ").map((id) => state.byId.get(id)?.properties.name || id).join("、"))}` : ""}
        <br>出典：<a href="${esc(p.source_url)}" target="_blank" rel="noopener">${esc(p.source)}</a>（${esc(p.source_retrieved)}取得）を加工</p>
      </details>
      <div class="pager">
        <button type="button" id="prevBtn" ${prev ? "" : "disabled"}>${prev ? "← " + esc(prev.name) : "　"}</button>
        <button type="button" id="nextBtn" ${next ? "" : "disabled"}>${next ? esc(next.name) + " →" : "　"}</button>
      </div>`;
    $("#stampBtn")?.addEventListener("click", () => {
      state.visited.has(p.feature_id) ? state.visited.delete(p.feature_id) : state.visited.add(p.feature_id);
      saveVisited(); renderStamps(); renderDetail(p);
    });
    $("#backBtn").addEventListener("click", () => { clearSelection(); history.replaceState(null, "", location.pathname + location.search); });
    if (prev) $("#prevBtn").addEventListener("click", () => selectFeature(prev.feature_id, { manual: true }));
    if (next) $("#nextBtn").addEventListener("click", () => selectFeature(next.feature_id, { manual: true }));
  }

  let label = null;
  function selectFeature(id, { manual = false } = {}) {
    const f = state.byId.get(id);
    if (!f) return;
    const p = f.properties;
    if (manual && state.story >= 0) closeStory();
    if (!inBuffer(p) && !state.showOutside) { state.showOutside = true; $("#showOutside").checked = true; renderChips(); applyFilters(); }
    state.selected = id;
    showTab("t-find");
    $("#listView").hidden = true;
    $("#detailView").hidden = false;
    renderDetail(p);
    $("#tab-find").scrollTop = 0;
    $("#panel").classList.remove("collapsed");
    if (map.getLayer("springs-sel")) {
      map.setFilter("springs-sel", ["==", ["get", "feature_id"], id]);
      ["unc-fill", "unc-line"].forEach((l) => map.setFilter(l, ["==", ["get", "feature_id"], p.verified ? "" : id]));
      map.setLayoutProperty("springs", "text-field", labelExpr(id));
    }
    if (label) label.remove();
    label = new maplibregl.Popup({ offset: [0, -18], closeButton: false, closeOnClick: false, focusAfterOpen: false })
      .setLngLat(f.geometry.coordinates).setText(p.verified ? p.name : `${p.name}（このあたり）`).addTo(map);
    const z = p.verified ? 14.2 : 12.6;
    map.flyTo({ center: f.geometry.coordinates, zoom: z, speed: 0.9, essential: true });
    if (manual) history.replaceState(null, "", `#${id}`);
  }

  // 選んだ湧き水は地図上の名前ラベル（ポップアップ）と重ならないよう、記号側の文字を消す
  const labelExpr = (id) => ["step", ["zoom"], "", 11.6, ["case", ["==", ["get", "feature_id"], id || ""], "", ["get", "label"]]];

  function clearSelection() {
    state.selected = null;
    if (label) { label.remove(); label = null; }
    if (map.getLayer("springs-sel")) {
      ["springs-sel", "unc-fill", "unc-line"].forEach((l) => map.setFilter(l, ["==", ["get", "feature_id"], ""]));
      map.setLayoutProperty("springs", "text-field", labelExpr(""));
    }
    $("#detailView").hidden = true;
    $("#listView").hidden = false;
    applyFilters();
  }

  function restoreFromHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id && state.byId.has(id)) selectFeature(id, { manual: false });
  }
  window.addEventListener("hashchange", restoreFromHash);

  /* ---------- スタンプ帳 ---------- */
  function renderStamps() {
    const can = state.features.filter((f) => inBuffer(f.properties) && f.properties.visit_category === "行ける");
    const got = can.filter((f) => state.visited.has(f.properties.feature_id)).length;
    $("#stampLine").innerHTML = got ? `行った湧き水 <b>${got}</b> / ${can.length} か所` : `行った湧き水に「行った」を押すと、ここに数が貯まります（このブラウザにだけ保存）。`;
    if (map.getLayer("springs-got")) map.setFilter("springs-got", ["in", ["get", "feature_id"], ["literal", [...state.visited]]]);
    applyFilters();
  }

  /* ---------- 湧き水の旅（URLは書き換えない） ---------- */
  function openStory(i, { intro = false } = {}) {
    state.story = Math.max(0, Math.min(STORY.length - 1, i));
    const ch = STORY[state.story];
    const card = $("#storyCard");
    const steps = STORY.map((_, k) => `<i class="${k <= state.story ? "on" : ""}"></i>`).join("");
    const names = ch.ids.map((id) => state.byId.get(id)?.properties).filter(Boolean);
    card.innerHTML = `
      <div class="story-step">${steps}<span>${state.story + 1} / ${STORY.length}</span></div>
      <h2>${esc(ch.title)}</h2>
      <p>${esc(ch.text)}</p>
      ${names.length && names.every((p) => p.verified) ? `<div class="story-links">${names.map((p) => `<button type="button" data-id="${esc(p.feature_id)}">${esc(p.name)}をくわしく</button>`).join("")}</div>` : ""}
      ${state.story === 1 ? '<p class="src-note">文：環境省「埼玉県の代表的な湧水」の説明をもとに作成</p>' : ""}
      <div class="story-nav">
        ${intro ? `<button type="button" class="primary" id="stNext">旅をはじめる</button><button type="button" id="stClose">自分でさがす</button>`
          : `${state.story > 0 ? '<button type="button" id="stPrev">前へ</button>' : ""}
             ${ch.end ? '<button type="button" class="primary" id="stGo">行ける湧き水を見る</button>' : '<button type="button" class="primary" id="stNext">次へ</button>'}
             <button type="button" id="stAuto" aria-pressed="${state.auto}">${state.auto ? "自動を止める" : "自動で進む"}</button>
             <span class="spacer"></span><button type="button" class="quiet" id="stClose" aria-label="旅を閉じる">閉じる</button>`}
      </div>`;
    card.hidden = false;
    card.querySelector("#stNext")?.addEventListener("click", () => { stopAuto(); openStory(state.story + 1); });
    card.querySelector("#stPrev")?.addEventListener("click", () => { stopAuto(); openStory(state.story - 1); });
    card.querySelector("#stClose")?.addEventListener("click", closeStory);
    card.querySelector("#stAuto")?.addEventListener("click", () => (state.auto ? stopAuto() : startAuto()));
    card.querySelector("#stGo")?.addEventListener("click", () => {
      closeStory(); state.purpose = "go"; renderChips(); applyFilters(); showTab("t-find");
      if (window.innerWidth < 760) $("#panel").classList.remove("collapsed");
    });
    card.querySelectorAll(".story-links button").forEach((b) => b.addEventListener("click", () => selectFeature(b.dataset.id, { manual: true })));
    if (label) { label.remove(); label = null; }
    if (map.getLayer("springs-sel")) map.setFilter("springs-sel", ["in", ["get", "feature_id"], ["literal", ch.ids]]);
    if (!map.getTerrain()) { map.setTerrain({ source: "dem", exaggeration: 1.4 }); document.querySelector('[data-layer="terrain"]').checked = true; }
    map.flyTo({ ...ch.cam, duration: intro ? 0 : 4200, curve: 1.2, essential: true });
    if (window.innerWidth < 760) { $("#panel").classList.add("collapsed"); setTimeout(fitPadding, 250); }
  }
  function closeStory() {
    stopAuto();
    state.story = -1;
    $("#storyCard").hidden = true;
    if (map.getLayer("springs-sel")) map.setFilter("springs-sel", ["==", ["get", "feature_id"], ""]);
    $("#panel").classList.remove("collapsed");
    setTimeout(fitPadding, 250);
  }
  function startAuto() {
    state.auto = true;
    const tick = () => {
      if (!state.auto) return;
      if (state.story >= STORY.length - 1) { stopAuto(); openStory(state.story); return; }
      openStory(state.story + 1);
      state.autoTimer = setTimeout(tick, 11000);
    };
    openStory(state.story);
    state.autoTimer = setTimeout(tick, 9000);
  }
  function stopAuto() {
    state.auto = false;
    clearTimeout(state.autoTimer);
    const b = $("#stAuto"); if (b) { b.setAttribute("aria-pressed", "false"); b.textContent = "自動で進む"; }
  }

  /* ---------- 地形で見る ---------- */
  function scatterSVG(pts) {
    // 横軸は対数（川のすぐ脇〜1.5km を見やすく）。左ほど川に近い
    const W = 340, H = 260, L = 44, R = 14, T = 14, B = 42;
    const x0 = 10, x1 = 5000;
    const minY = Math.floor(Math.min(...pts.map((p) => p.elevation_m)) / 50) * 50 - 50;
    const maxY = Math.ceil(Math.max(...pts.map((p) => p.elevation_m)) / 50) * 50 + 20;
    const sx = (v) => L + (Math.log10(Math.max(v, x0)) - Math.log10(x0)) / (Math.log10(x1) - Math.log10(x0)) * (W - L - R);
    const sy = (v) => T + (1 - (v - minY) / (maxY - minY)) * (H - T - B);
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="場所がはっきりしている湧き水の、川からの距離と標高">`;
    for (let y = minY; y <= maxY; y += 50) s += `<line x1="${L}" x2="${W - R}" y1="${sy(y)}" y2="${sy(y)}" stroke="#e6eef0"/><text x="${L - 6}" y="${sy(y) + 4}" text-anchor="end">${y}</text>`;
    [10, 30, 100, 300, 1000, 3000].forEach((x) => { s += `<line x1="${sx(x)}" x2="${sx(x)}" y1="${T}" y2="${H - B}" stroke="#f0f4f5"/><text x="${sx(x)}" y="${H - B + 15}" text-anchor="middle">${x >= 1000 ? x / 1000 + "km" : x + "m"}</text>`; });
    s += `<text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle">いちばん近い川（OSMの river）までの距離 → 遠い</text>`;
    s += `<text x="12" y="${(T + H - B) / 2}" text-anchor="middle" transform="rotate(-90 12 ${(T + H - B) / 2})">標高 m</text>`;
    const dots = pts.map((p) => ({ p, x: sx(p.nearest_river_m), y: sy(p.elevation_m) }));
    const boxes = dots.map((d) => ({ x0: d.x - 8, x1: d.x + 8, y0: d.y - 8, y1: d.y + 8 }));
    const hit = (b) => boxes.some((q) => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0) || b.x0 < L || b.x1 > W - 2 || b.y0 < 2;
    dots.forEach((d) => { s += `<g class="pt" tabindex="0" role="button" data-id="${esc(d.p.feature_id)}" aria-label="${esc(d.p.name)} 標高${d.p.elevation_m}m 川まで${Math.round(d.p.nearest_river_m)}m"><circle cx="${d.x}" cy="${d.y}" r="7" fill="${d.p.in_watershed === "内" ? "#5d7a52" : "#0897a6"}" stroke="#fff" stroke-width="2"/></g>`; });
    dots.slice().sort((a, b) => a.y - b.y).forEach((d) => {
      const name = d.p.name.replace("札所12番", "");
      const w = name.length * 11.5 + 4, h = 14;
      const cands = [[10, -7, "start"], [-10, -7, "end"], [-w / 2, -24, "start"], [-w / 2, 10, "start"], [10, 6, "start"], [-10, 6, "end"], [10, -20, "start"], [-10, -20, "end"]];
      let pick = cands[0];
      for (const c of cands) {
        const bx0 = c[2] === "end" ? d.x + c[0] - w : d.x + c[0];
        const b = { x0: bx0, x1: bx0 + w, y0: d.y + c[1], y1: d.y + c[1] + h };
        if (!hit(b)) { pick = c; boxes.push(b); break; }
      }
      s += `<text class="lbl" x="${d.x + pick[0]}" y="${d.y + pick[1] + 11}" text-anchor="${pick[2]}">${esc(name)}</text>`;
    });
    return s + "</svg>";
  }

  function renderTerrainStory() {
    const all = state.features.map((f) => f.properties);
    const ver = all.filter((p) => p.verified && inBuffer(p));
    const inside = ver.filter((p) => p.in_watershed === "内");
    const est = all.filter((p) => !p.verified && inBuffer(p));
    const high = ver.slice().sort((a, b) => b.elevation_m - a.elevation_m)[0];
    const insideElev = inside.map((p) => Math.round(p.elevation_m));
    $("#terrainStory").innerHTML = `
      <div class="story">
        <p>場所がはっきりしている <b class="n">${ver.length}</b> か所の湧き水を、標高と川からの距離で並べました。<span style="color:#5d7a52">●</span>は横瀬川の流域、<span style="color:#0897a6">●</span>は流域の外（荒川・浦山川側）です。点を押すとその湧き水を開きます。</p>
        ${scatterSVG(ver)}
        <p>横瀬川の流域にあるのは <b>${inside.map((p) => esc(p.name)).join("</b> と <b>")}</b>。標高${Math.min(...insideElev)}〜${Math.max(...insideElev)}mの谷の中で、沢や川の近くにあります。</p>
        <p>いちばん高いのは <b>${esc(high.name)}</b>（${Math.round(high.elevation_m)}m）で、${esc(high.nearest_river)}のほとりにあります。秩父の市街地にある龍神水と、丘陵から湧く野坂寺の水は、川から1km前後離れています。</p>
        <p class="note">標高は国土地理院の標高API（寺社・番地の位置の値）。川はOpenStreetMapに描かれた川・沢で、街なかの小さな水路や暗渠は入っていないことがあります。場所が未確認の ${est.length} か所（${est.map((p) => esc(p.name)).join("、")}）は、正確な位置が分からないためこの図に入れていません。</p>
      </div>`;
    $("#terrainStory").querySelectorAll(".pt").forEach((g) => {
      const go = () => selectFeature(g.dataset.id, { manual: true });
      g.addEventListener("click", go);
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    });
  }

  function setTerrain(on) {
    document.querySelector('[data-layer="terrain"]').checked = on;
    map.setTerrain(on ? { source: "dem", exaggeration: 1.4 } : null);
  }
  $("#viewBuko").addEventListener("click", () => {
    setTerrain(true);
    // 横瀬の町の北側から、南にそびえる武甲山を見る
    map.flyTo({ center: [139.1, 35.975], zoom: 12.4, pitch: 66, bearing: 190, duration: 2500, essential: true });
    if (window.innerWidth < 760) $("#panel").classList.add("collapsed");
  });
  $("#viewWs").addEventListener("click", () => {
    const ws = state.lab.watershed;
    if (!ws) return;
    const b = turf.bbox(ws);
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 40, pitch: map.getTerrain() ? 50 : 0, bearing: 0, duration: 1500 });
  });
  $("#viewFlat").addEventListener("click", () => { setTerrain(false); map.easeTo({ pitch: 0, bearing: 0, duration: 800 }); });

  /* ---------- UI 配線 ---------- */
  function showTab(id) {
    document.querySelectorAll(".tabs [role=tab]").forEach((t) => {
      const on = t.id === id;
      t.setAttribute("aria-selected", on ? "true" : "false");
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
  }
  document.querySelectorAll(".tabs [role=tab]").forEach((tab) => tab.addEventListener("click", () => { showTab(tab.id); $("#panel").classList.remove("collapsed"); }));
  $("#search").addEventListener("input", (e) => { state.query = e.target.value; applyFilters(); });
  $("#sortSel").addEventListener("change", (e) => { state.sort = e.target.value; applyFilters(); });
  $("#showOutside").addEventListener("change", (e) => { state.showOutside = e.target.checked; renderChips(); applyFilters(); });
  $("#journeyBtn").addEventListener("click", () => openStory(0));

  const LAYER_GROUPS = {
    watershed: ["watershed-fill", "watershed-line"], rivers: ["rivers-glow", "rivers-river", "rivers-stream"], relief: ["relief"],
    hillshade: ["hillshade"], stations: ["stations-pt", "stations-lbl"], town: ["town-line"], buffer: ["buffer-line"],
  };
  document.querySelectorAll("[data-layer]").forEach((cb) => cb.addEventListener("change", () => {
    const key = cb.dataset.layer;
    if (key === "terrain") {
      setTerrain(cb.checked);
      map.easeTo({ pitch: cb.checked ? 60 : 0, duration: 700 });
      return;
    }
    (LAYER_GROUPS[key] || []).forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", cb.checked ? "visible" : "none"));
  }));

  $("#titleLink").addEventListener("click", (e) => {
    e.preventDefault();
    closeStory();
    clearSelection();
    showTab("t-find");
    history.replaceState(null, "", location.pathname + location.search);
    map.flyTo({ ...HOME, pitch: map.getTerrain() ? 60 : 0, bearing: 0 });
  });

  const dlg = $("#shareDialog");
  const topUrl = () => location.origin + location.pathname;
  $("#shareBtn").addEventListener("click", () => {
    $("#shareTop").value = topUrl();
    $("#sharePointWrap").hidden = !state.selected;
    if (state.selected) $("#sharePoint").value = `${topUrl()}#${state.selected}`;
    $("#copied").textContent = "";
    dlg.showModal();
  });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", async () => {
    const input = document.getElementById(b.dataset.copy);
    try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand("copy"); }
    $("#copied").textContent = "コピーしました";
  }));

  $("#sheetHandle").addEventListener("click", () => {
    const p = $("#panel");
    p.classList.toggle("collapsed");
    $("#sheetHandle").setAttribute("aria-expanded", p.classList.contains("collapsed") ? "false" : "true");
    setTimeout(() => { map.resize(); fitPadding(); }, 250);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.story >= 0 && !dlg.open) { closeStory(); return; }
    if (e.key === "Escape" && state.selected && !dlg.open) { clearSelection(); history.replaceState(null, "", location.pathname + location.search); }
  });
  $("#version").textContent = VERSION;
})();
