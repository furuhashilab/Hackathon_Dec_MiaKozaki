/* 横瀬 湧水マップ v0.1.0 — MapLibre GL JS + Turf.js + OpenFreeMap + Mapterhorn */
(() => {
  "use strict";

  const VERSION = "v0.1.0";
  const DATA_URL = "data/yokoze_springs_v0.1.0_MK.geojson";
  const SUMMARY_URL = "data/analysis_summary.json";
  // 研究室リポジトリの固定コミットから直接読み込む（本リポジトリでは再配布しない）
  const LAB = "https://raw.githubusercontent.com/furuhashilab/YOKOZEatlas2026/fa41c7803ca8c72c7f7dbe2ea220b131d0ceada3/data";
  const LAB_URLS = {
    town: `${LAB}/ysdi/Boudary/YokozeTownBoundary_OSM.geojson`,
    buffer: `${LAB}/ysdi/Boudary/3kmBuffer/YokozeTownBoundary_OSM_3kmBuffer.geojson`,
    watershed: `${LAB}/morigawa/watershed/YOKOZEriverWatershed.geojson`,
  };
  const BASE_STYLE = "https://tiles.openfreemap.org/styles/liberty";
  const MAPTERHORN_PLANET = "https://download.mapterhorn.com/planet.pmtiles";
  const MAPTERHORN_REGION = "https://download.mapterhorn.com/6-56-25.pmtiles"; // 横瀬町を含むz6タイル
  const DEM_MAXZOOM = 14;
  const HOME = { center: [139.125, 35.967], zoom: 11.3 };

  const RANK_TEXT = {
    A: "A：検証済み（独立2資料が50m以内で一致）",
    B: "B：検証済み（施設・番地に同定）",
    C: "C：推定（大字・集落の代表点）",
    D: "D：推定（市町村の代表点）",
  };

  const state = {
    features: [], byId: new Map(), summary: null, lab: {},
    ranks: new Set(["A", "B", "C", "D"]), showOutside: false, query: "",
    selected: null, touring: false, tourTimer: null, tourIndex: 0,
  };

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const status = (t) => { $("#status").textContent = t || ""; };
  const inBuffer = (p) => String(p.in_buffer).startsWith("内");

  /* ---------- Mapterhorn DEM: z≤12 はグローバル、z13以上は地域アーカイブ ---------- */
  const planet = new pmtiles.PMTiles(MAPTERHORN_PLANET);
  const region = new pmtiles.PMTiles(MAPTERHORN_REGION);
  const inRegion = (z, x, y) => (x >> (z - 6)) === 56 && (y >> (z - 6)) === 25;
  maplibregl.addProtocol("mapterhorn", async (params, abort) => {
    const m = params.url.match(/mapterhorn:\/\/(\d+)\/(\d+)\/(\d+)/);
    const [z, x, y] = m.slice(1).map(Number);
    const useRegion = z >= 13 && inRegion(z, x, y);
    let r = await (useRegion ? region : planet).getZxy(z, x, y, abort.signal).catch(() => null);
    if (!r && useRegion) r = null; // 地域タイル欠落時は空タイル（maxzoomで制御）
    if (!r) throw new Error(`DEM tile missing ${z}/${x}/${y}`);
    return { data: new Uint8Array(r.data), cacheControl: r.cacheControl, expires: r.expires };
  });

  const map = new maplibregl.Map({
    container: "map",
    style: BASE_STYLE,
    center: HOME.center,
    zoom: HOME.zoom,
    maxPitch: 75,
    hash: false,
    attributionControl: false,
  });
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
  // 小さい画面では出典表示を折りたたんで開始（ⓘで展開）
  map.once("load", () => {
    if (window.innerWidth < 760) document.querySelectorAll(".maplibregl-ctrl-attrib").forEach((el) => el.classList.remove("maplibregl-compact-show"));
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

  /* ---------- データ読み込み ---------- */
  const fetchJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); });

  const dataReady = Promise.all([fetchJSON(DATA_URL), fetchJSON(SUMMARY_URL)]).then(([gj, sum]) => {
    state.features = gj.features;
    gj.features.forEach((f) => state.byId.set(f.properties.feature_id, f));
    state.summary = sum;
  });
  const labReady = Promise.allSettled(Object.entries(LAB_URLS).map(([k, u]) => fetchJSON(u).then((g) => { state.lab[k] = g; })));

  function firstSymbolLayer() {
    return map.getStyle().layers.find((l) => l.type === "symbol")?.id;
  }

  map.on("load", async () => {
    status("データを読み込み中…");
    const beforeLabels = firstSymbolLayer();

    // 標高（色別標高図）・陰影
    map.addSource("relief", {
      type: "raster", tileSize: 256, maxzoom: 15,
      tiles: ["https://cyberjapandata.gsi.go.jp/xyz/relief/{z}/{x}/{y}.png"],
      attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">地理院タイル（色別標高図）</a>',
    });
    map.addLayer({ id: "relief", type: "raster", source: "relief", paint: { "raster-opacity": 0.55 }, layout: { visibility: "none" } }, beforeLabels);
    map.addSource("dem", { type: "raster-dem", tiles: ["mapterhorn://{z}/{x}/{y}"], encoding: "terrarium", tileSize: 512, maxzoom: DEM_MAXZOOM, attribution: '<a href="https://mapterhorn.com/" target="_blank">Mapterhorn</a>' });
    map.addLayer({ id: "hillshade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#2d4a45", "hillshade-highlight-color": "#ffffff" } }, beforeLabels);

    // 河川・水路（OpenFreeMap の OSM waterway を強調）
    const omt = Object.entries(map.getStyle().sources).find(([, s]) => s.type === "vector")?.[0];
    if (omt) {
      map.addLayer({ id: "rivers-stream", type: "line", source: omt, "source-layer": "waterway", filter: ["in", ["get", "class"], ["literal", ["stream", "ditch", "drain", "canal"]]], minzoom: 11, paint: { "line-color": "#3a9ad9", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.6, 16, 2.2] } }, beforeLabels);
      map.addLayer({ id: "rivers-river", type: "line", source: omt, "source-layer": "waterway", filter: ["==", ["get", "class"], "river"], paint: { "line-color": "#1a6fb5", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.2, 16, 5] } }, beforeLabels);
    }

    await labReady;
    if (state.lab.watershed) {
      map.addSource("watershed", { type: "geojson", data: state.lab.watershed });
      map.addLayer({ id: "watershed-fill", type: "fill", source: "watershed", paint: { "fill-color": "#1f7fa3", "fill-opacity": 0.12 } }, beforeLabels);
      map.addLayer({ id: "watershed-line", type: "line", source: "watershed", paint: { "line-color": "#1f7fa3", "line-width": 2.2 } });
    }
    if (state.lab.buffer) {
      map.addSource("buffer", { type: "geojson", data: state.lab.buffer });
      map.addLayer({ id: "buffer-line", type: "line", source: "buffer", paint: { "line-color": "#2f7d55", "line-width": 2, "line-dasharray": [3, 2] } });
    }
    if (state.lab.town) {
      const town = { type: "FeatureCollection", features: state.lab.town.features.filter((f) => /Polygon/.test(f.geometry.type)) };
      map.addSource("town", { type: "geojson", data: town });
      map.addLayer({ id: "town-line", type: "line", source: "town", paint: { "line-color": "#34444a", "line-width": 2.4, "line-opacity": 0.85 } });
    }
    const missing = Object.keys(LAB_URLS).filter((k) => !state.lab[k]);

    await dataReady;
    map.addSource("springs", { type: "geojson", data: { type: "FeatureCollection", features: state.features }, promoteId: "feature_id" });
    map.addLayer({
      id: "springs-est", type: "circle", source: "springs", filter: ["==", ["get", "verified"], false],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 5, 15, 9], "circle-color": "#ffffff", "circle-stroke-color": ["match", ["get", "accuracy_rank"], "D", "#8a4b00", "#b25b00"], "circle-stroke-width": 2.5, "circle-opacity": 0.9 },
    });
    map.addLayer({
      id: "springs-ver", type: "circle", source: "springs", filter: ["==", ["get", "verified"], true],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 6, 15, 11], "circle-color": ["match", ["get", "accuracy_rank"], "A", "#0f5c6e", "#1f7fa3"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 },
    });
    map.addLayer({
      id: "springs-sel", type: "circle", source: "springs", filter: ["==", ["get", "feature_id"], ""],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 11, 15, 17], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#f0b429", "circle-stroke-width": 3.5 },
    });
    map.addLayer({
      id: "springs-label", type: "symbol", source: "springs", minzoom: 12.5,
      layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-offset": [0, 1.3], "text-anchor": "top", "text-optional": true },
      paint: { "text-color": "#0f3f4c", "text-halo-color": "#ffffff", "text-halo-width": 1.6 },
    });

    ["springs-ver", "springs-est"].forEach((id) => {
      map.on("click", id, (e) => selectFeature(e.features[0].properties.feature_id, { fly: false, manual: true }));
      map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
    });

    applyFilters();
    renderAnalysis();
    status(missing.length ? `研究室データの読み込みに失敗: ${missing.join(", ")}` : "");
    restoreFromHash();
  });

  map.on("error", (e) => { console.warn("map error", e?.error?.message || e); });

  /* ---------- 一覧・絞り込み ---------- */
  function visibleFeatures() {
    const q = state.query.trim().toLowerCase();
    return state.features.filter((f) => {
      const p = f.properties;
      if (!state.ranks.has(p.accuracy_rank)) return false;
      if (!state.showOutside && !inBuffer(p)) return false;
      if (q && !`${p.name} ${p.kana} ${p.address} ${p.municipality}`.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => (a.properties.verified === b.properties.verified ? a.properties.moe_row - b.properties.moe_row : a.properties.verified ? -1 : 1));
  }

  function applyFilters() {
    const vis = visibleFeatures();
    const ids = vis.map((f) => f.properties.feature_id);
    const flt = ["in", ["get", "feature_id"], ["literal", ids]];
    if (map.getLayer("springs-ver")) {
      map.setFilter("springs-ver", ["all", ["==", ["get", "verified"], true], flt]);
      map.setFilter("springs-est", ["all", ["==", ["get", "verified"], false], flt]);
      map.setFilter("springs-label", flt);
    }
    const total = state.features.filter((f) => state.showOutside || inBuffer(f.properties)).length;
    $("#count").textContent = `${vis.length} / ${total} 件を表示` + (state.showOutside ? "（範囲外候補を含む）" : "（対象範囲内）");
    const ul = $("#pointList");
    ul.innerHTML = "";
    vis.forEach((f) => {
      const p = f.properties;
      const li = document.createElement("li");
      const extra = p.verified ? `標高 ${p.elevation_m} m・最寄り水路 ${Math.round(p.nearest_waterway_m)} m` : "推定座標（分析対象外）";
      li.innerHTML = `<button type="button" data-id="${esc(p.feature_id)}"><span class="chip chip-${esc(p.accuracy_rank)}" title="${esc(RANK_TEXT[p.accuracy_rank])}">${esc(p.accuracy_rank)}</span><span class="pname">${esc(p.name)}</span><span class="psub">${esc(p.municipality)}・${esc(extra)}</span></button>`;
      li.firstChild.addEventListener("click", () => selectFeature(p.feature_id, { fly: true, manual: true }));
      ul.appendChild(li);
    });
    markCurrent();
    return vis;
  }

  function markCurrent() {
    document.querySelectorAll(".point-list button").forEach((b) => b.setAttribute("aria-current", b.dataset.id === state.selected ? "true" : "false"));
  }

  /* ---------- 選択・ポップアップ ---------- */
  let popup = null;
  function popupHTML(p) {
    const fmt = (v, u) => (v === null || v === undefined || v === "" ? "—" : `${v}${u || ""}`);
    const analysis = p.verified
      ? `<dt>標高</dt><dd>${fmt(p.elevation_m, " m")}（${esc(p.elevation_source)}）</dd>
         <dt>最寄り水路</dt><dd>${fmt(p.nearest_waterway_m, " m")}（${esc(p.nearest_waterway)}）</dd>
         <dt>最寄り河川</dt><dd>${fmt(p.nearest_river_m, " m")}（${esc(p.nearest_river)}）</dd>`
      : "";
    const warn = p.verified
      ? (/導水/.test(p.coord_note) ? `<div class="warnbox">位置は導水先（利用地点）です。湧出点そのものとは異なります。</div>` : "")
      : `<div class="warnbox">推定座標です（${esc(p.accuracy_label)}、誤差目安 ${esc(p.est_error)}）。実際の湧水位置とは離れている可能性があるため、標高・距離の分析から除外しています。${p.same_coord_ids ? "<br>同一座標の登録：" + esc(p.same_coord_ids.split(" ").map((id) => state.byId.get(id)?.properties.name || id).join("、")) : ""}</div>`;
    return `<div class="pop"><h4>${esc(p.name)}</h4><div class="kana">${esc(p.kana)}</div>
      <dl>
        <dt>所在地</dt><dd>${esc(p.address)}</dd>
        <dt>説明</dt><dd>${esc(p.description)}</dd>
        ${p.conservation ? `<dt>保全活動</dt><dd>${esc(p.conservation)}</dd>` : ""}
        <dt>座標精度</dt><dd><span class="chip chip-${esc(p.accuracy_rank)}">${esc(p.accuracy_rank)}</span> ${esc(p.accuracy_label)}</dd>
        <dt>座標の根拠</dt><dd>${esc(p.coord_method)}：${esc(p.coord_ref)}${p.coord_note ? "<br>" + esc(p.coord_note) : ""}${p.alt_coord_refs ? `<br>別資料：${esc(p.alt_coord_refs)}（差 ${fmt(p.alt_coord_distance_m, " m")}）` : ""}</dd>
        <dt>流域</dt><dd>${esc(p.in_watershed)}</dd>
        ${analysis}
        <dt>出典</dt><dd><a href="${esc(p.source_url)}" target="_blank" rel="noopener">${esc(p.source)}</a>（${esc(p.source_retrieved)}取得）を加工</dd>
      </dl>${warn}</div>`;
  }

  function selectFeature(id, { fly = true, manual = false } = {}) {
    const f = state.byId.get(id);
    if (!f) return;
    state.selected = id;
    if (manual && state.touring) stopTour();
    map.setFilter("springs-sel", ["==", ["get", "feature_id"], id]);
    if (popup) popup.remove();
    popup = new maplibregl.Popup({ offset: 12, maxWidth: "330px", focusAfterOpen: false })
      .setLngLat(f.geometry.coordinates).setHTML(popupHTML(f.properties)).addTo(map);
    popup.on("close", () => { if (state.selected === id) { state.selected = null; map.setFilter("springs-sel", ["==", ["get", "feature_id"], ""]); markCurrent(); } });
    if (fly) map.flyTo({ center: f.geometry.coordinates, zoom: Math.max(map.getZoom(), 14), speed: 0.9, essential: true });
    if (manual) history.replaceState(null, "", `#${id}`);
    markCurrent();
  }

  function clearSelection() {
    if (popup) popup.remove();
    state.selected = null;
    if (map.getLayer("springs-sel")) map.setFilter("springs-sel", ["==", ["get", "feature_id"], ""]);
    markCurrent();
  }

  function restoreFromHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id && state.byId.has(id)) {
      const p = state.byId.get(id).properties;
      if (!inBuffer(p)) { state.showOutside = true; $("#showOutside").checked = true; applyFilters(); }
      selectFeature(id, { fly: true, manual: false });
    }
  }
  window.addEventListener("hashchange", restoreFromHash);

  /* ---------- 巡回モード（URLは書き換えない） ---------- */
  function startTour() {
    const list = visibleFeatures();
    if (!list.length) return;
    state.touring = true;
    $("#tourBtn").setAttribute("aria-pressed", "true");
    $("#tourBtn").textContent = "❚❚ 停止";
    $("#tourBtn").setAttribute("aria-label", "地点巡回を一時停止");
    history.replaceState(null, "", location.pathname + location.search);
    const step = () => {
      const cur = visibleFeatures();
      if (!cur.length) return stopTour();
      const f = cur[state.tourIndex % cur.length];
      state.tourIndex += 1;
      selectFeature(f.properties.feature_id, { fly: true, manual: false });
      state.tourTimer = setTimeout(step, 4500);
    };
    step();
  }
  function stopTour() {
    state.touring = false;
    clearTimeout(state.tourTimer);
    $("#tourBtn").setAttribute("aria-pressed", "false");
    $("#tourBtn").textContent = "▶ 巡回";
    $("#tourBtn").setAttribute("aria-label", "地点巡回を再生");
  }

  /* ---------- 分析パネル ---------- */
  function svgBars(items, { unit, max, color, width = 320 }) {
    const rowH = 24, left = 118, right = 46, h = items.length * rowH + 22;
    const sx = (v) => left + (v / max) * (width - left - right);
    let s = `<svg class="chart" viewBox="0 0 ${width} ${h}" role="img" aria-label="${esc(items.map((i) => `${i.label} ${i.value}${unit}`).join("、"))}">`;
    [0, max / 2, max].forEach((t) => { s += `<line x1="${sx(t)}" x2="${sx(t)}" y1="4" y2="${h - 18}" stroke="#e3ecee"/><text x="${sx(t)}" y="${h - 4}" text-anchor="middle">${Math.round(t)}</text>`; });
    items.forEach((it, i) => {
      const y = 6 + i * rowH;
      s += `<text class="lbl" x="${left - 6}" y="${y + 13}" text-anchor="end">${esc(it.label.length > 9 ? it.label.slice(0, 9) + "…" : it.label)}</text>`;
      s += `<rect x="${left}" y="${y + 2}" width="${Math.max(1, sx(it.value) - left)}" height="15" rx="3" fill="${it.color || color}"><title>${esc(it.label)}: ${it.value}${unit}</title></rect>`;
      s += `<text x="${sx(it.value) + 4}" y="${y + 14}">${it.value}${unit}</text>`;
    });
    return s + "</svg>";
  }

  function statsRow(label, st, unit) {
    if (!st) return `<tr><td>${label}</td><td colspan="6">—</td></tr>`;
    return `<tr><td>${label}</td><td>${st.n}</td><td>${st.mean}</td><td>${st.median}</td><td>${st.sd ?? "—"}</td><td>${st.min}</td><td>${st.max}</td></tr>`;
  }

  function turfCheck() {
    // ブラウザ上で Turf.js により流域内外・バッファ内外を再判定し、データセットの値と照合
    const ws = state.lab.watershed?.features?.[0];
    const bf = state.lab.buffer?.features?.[0];
    if (!ws || !bf) return "研究室データが読み込めなかったため、Turf.jsによる再判定は未実施です。";
    let agree = 0, n = 0, inWs = 0;
    state.features.filter((f) => f.properties.verified).forEach((f) => {
      const inside = turf.booleanPointInPolygon(f, ws);
      const inside2 = turf.booleanPointInPolygon(f, bf);
      n += 1; if (inside) inWs += 1;
      if ((inside ? "内" : "外") === f.properties.in_watershed && inside2 === inBuffer(f.properties)) agree += 1;
    });
    const area = (turf.area(ws) / 1e6).toFixed(1);
    return `Turf.jsでブラウザ上に再判定：検証済み${n}件中 流域内${inWs}件、データセットとの一致 ${agree}/${n}件（流域界の面積 約${area} km²）。`;
  }

  function renderAnalysis() {
    const s = state.summary;
    if (!s) return;
    const ver = state.features.filter((f) => f.properties.verified && inBuffer(f.properties)).map((f) => f.properties);
    const est = state.features.filter((f) => !f.properties.verified && inBuffer(f.properties)).map((f) => f.properties);
    const wsColor = (p) => (p.in_watershed === "内" ? "#2f7d55" : "#1f7fa3");
    const elevItems = ver.slice().sort((a, b) => b.elevation_m - a.elevation_m).map((p) => ({ label: p.name, value: p.elevation_m, color: wsColor(p) }));
    const distItems = ver.slice().sort((a, b) => a.nearest_waterway_m - b.nearest_waterway_m).map((p) => ({ label: p.name, value: Math.round(p.nearest_waterway_m), color: wsColor(p) }));
    const riverItems = ver.slice().sort((a, b) => a.nearest_river_m - b.nearest_river_m).map((p) => ({ label: p.name, value: Math.round(p.nearest_river_m), color: wsColor(p) }));
    const maxElev = Math.ceil(Math.max(...elevItems.map((i) => i.value)) / 100) * 100;
    const maxDist = Math.ceil(Math.max(...riverItems.map((i) => i.value), ...distItems.map((i) => i.value)) / 500) * 500;

    $("#analysis").innerHTML = `
      <h3>対象範囲内の湧水（${s.in_buffer_total}件）</h3>
      <div class="kpis">
        <div class="kpi"><b>${s.in_buffer_verified}</b><span>検証済み（A/B）</span></div>
        <div class="kpi warn"><b>${s.in_buffer_estimated}</b><span>推定座標（C/D）</span></div>
        <div class="kpi green"><b>${s.watershed_verified.inside}<small style="font-size:13px"> / ${s.watershed_verified.outside}</small></b><span>流域内 / 流域外（検証済み）</span></div>
      </div>
      <p class="note">ランク内訳：A ${s.rank_counts_in_buffer.A}・B ${s.rank_counts_in_buffer.B}・C ${s.rank_counts_in_buffer.C}・D ${s.rank_counts_in_buffer.D}。推定座標の${s.watershed_estimated_undetermined}件は流域内外を「判定不能」としています（代表点で判定した場合の参考値は 内${s.watershed_estimated_reference.inside}・外${s.watershed_estimated_reference.outside}）。</p>
      <p class="check">${esc(turfCheck())}</p>

      <h3>検証済み地点の標高（m）</h3>
      ${svgBars(elevItems, { unit: "", max: maxElev, color: "#1f7fa3" })}
      <p class="note"><span class="dot" style="background:#2f7d55"></span>横瀬川流域内 <span class="dot" style="background:#1f7fa3"></span>流域外。標高は国土地理院標高API（1mレーザDEM）による地点（施設）の値です。</p>

      <h3>最寄りの水路・河川までの距離（m）</h3>
      <p class="note">水路（OSM waterway=river/stream）</p>
      ${svgBars(distItems, { unit: "", max: maxDist, color: "#3a9ad9" })}
      <p class="note">河川（OSM waterway=river）</p>
      ${svgBars(riverItems, { unit: "", max: maxDist, color: "#1a6fb5" })}

      <table class="stats"><thead><tr><th>指標（検証済み）</th><th>n</th><th>平均</th><th>中央値</th><th>標準偏差</th><th>最小</th><th>最大</th></tr></thead>
      <tbody>
        ${statsRow("標高 m", s.elevation_verified)}
        ${statsRow("標高 m（流域内）", s.elevation_by_watershed.inside)}
        ${statsRow("標高 m（流域外）", s.elevation_by_watershed.outside)}
        ${statsRow("水路距離 m", s.nearest_waterway_verified)}
        ${statsRow("河川距離 m", s.nearest_river_verified)}
      </tbody></table>

      <div class="excluded"><b>分析から除外した ${est.length} 件</b>：${est.map((p) => esc(p.name)).join("、")}<br>
      環境省の原表に緯度経度がなく、所在地が大字・地区名まで（または町名のみ）のため、地図上の点は地区・町の代表点です。実際の湧出点とは数百m〜数km離れている可能性があり、標高や河川距離を計算すると誤った結論になるため除外しました。妙見七つ井戸と虚空蔵寺の水は同じ代表点に重なっています。</div>

      <h3>読み取りの注意</h3>
      <p class="note">検証済みは6件と少なく、統計は記述的な目安です。位置の多くは寺社の境内（導水先・利用地点）で、湧出点そのものではありません。水路距離はOSMに描かれた水路に限られ、市街地の暗渠・小水路は反映されていない可能性があります。</p>`;
  }

  /* ---------- UI ---------- */
  document.querySelectorAll(".tabs [role=tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tabs [role=tab]").forEach((t) => {
        const on = t === tab;
        t.setAttribute("aria-selected", on ? "true" : "false");
        document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
      });
      $("#panel").classList.remove("collapsed");
    });
  });
  $("#search").addEventListener("input", (e) => { state.query = e.target.value; applyFilters(); });
  document.querySelectorAll(".filters input").forEach((cb) => cb.addEventListener("change", () => {
    cb.checked ? state.ranks.add(cb.value) : state.ranks.delete(cb.value);
    applyFilters();
  }));
  $("#showOutside").addEventListener("change", (e) => { state.showOutside = e.target.checked; applyFilters(); });
  $("#tourBtn").addEventListener("click", () => (state.touring ? stopTour() : startTour()));

  const LAYER_GROUPS = {
    springs: ["springs-ver", "springs-est", "springs-sel", "springs-label"],
    town: ["town-line"], buffer: ["buffer-line"], watershed: ["watershed-fill", "watershed-line"],
    rivers: ["rivers-river", "rivers-stream"], relief: ["relief"], hillshade: ["hillshade"],
  };
  document.querySelectorAll("[data-layer]").forEach((cb) => cb.addEventListener("change", () => {
    const key = cb.dataset.layer;
    if (key === "terrain") {
      if (cb.checked) { map.setTerrain({ source: "dem", exaggeration: 1.4 }); map.easeTo({ pitch: 60, duration: 800 }); }
      else { map.setTerrain(null); map.easeTo({ pitch: 0, duration: 600 }); }
      return;
    }
    (LAYER_GROUPS[key] || []).forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", cb.checked ? "visible" : "none"));
  }));

  $("#titleLink").addEventListener("click", (e) => {
    e.preventDefault();
    stopTour();
    clearSelection();
    history.replaceState(null, "", location.pathname + location.search);
    map.flyTo({ ...HOME, pitch: map.getTerrain() ? 60 : 0, bearing: 0 });
  });

  // 共有ダイアログ
  const dlg = $("#shareDialog");
  const topUrl = () => location.origin + location.pathname;
  $("#shareBtn").addEventListener("click", () => {
    $("#shareTop").value = topUrl();
    const hasSel = !!state.selected;
    $("#sharePointWrap").hidden = !hasSel;
    if (hasSel) $("#sharePoint").value = `${topUrl()}#${state.selected}`;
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
    setTimeout(() => map.resize(), 250);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && popup && !dlg.open) clearSelection(); });

  $("#version").textContent = VERSION;
})();
