/**
 * Vedvan City Interactive Plot Map
 * -------------------------------
 * Configure your live Google Sheet CSV URL and WhatsApp contact below.
 *
 * Google Sheets setup:
 *   File -> Share -> Publish to web -> Select your sheet tab -> CSV -> Publish
 *   Paste the generated URL into GOOGLE_SHEET_CSV_URL below.
 */
const CONFIG = {
  GOOGLE_SHEET_CSV_URL: "", // e.g. "https://docs.google.com/spreadsheets/d/e/.../pub?output=csv"
  FALLBACK_CSV_URL: "./data/plots.csv",
  FALLBACK_JSON_URL: "./data/plots.json",
  POLYGONS_URL: "./data/polygons.json",

  // Replace with your WhatsApp business number (country code + digits, no '+' or spaces)
  WHATSAPP_NUMBER: "919999999999",
  PROJECT_NAME: "Vedvan City, Turkiyawas (Kishangarh Renwal, Jaipur)",

  // Map natural pixel dimensions (must match assets/vedvan-map.png)
  MAP_WIDTH: 2631,
  MAP_HEIGHT: 3720,
};

const STATUS_META = {
  available: { label: "Available", order: 1 },
  sold: { label: "Sold", order: 2 },
  on_hold: { label: "On Hold", order: 3 },
  unknown: { label: "Unknown", order: 4 },
};

const state = {
  plots: new Map(), // plot_id -> record
  plotOrder: [],    // ordered list of plot_ids
  polygons: {},     // plot_id -> [[x,y], ...]
  activeFilter: "all",
  selectedId: null,
  sourceLabel: "Loading…",
  isLive: false,

  // Viewport pan/zoom
  scale: 0.3,
  tx: 0,
  ty: 0,
  minScale: 0.12,
  maxScale: 2.5,

  // Calibration mode
  calibrate: false,
  calPoints: [],
  calTargetId: "59",
};

const els = {
  viewport: document.getElementById("map-viewport"),
  stage: document.getElementById("map-stage"),
  overlay: document.getElementById("map-overlay"),
  plotsLayer: document.getElementById("plots-layer"),
  calLayer: document.getElementById("calibration-layer"),
  tooltip: document.getElementById("hover-tooltip"),
  sourcePill: document.getElementById("data-source-pill"),
  refreshBtn: document.getElementById("refresh-btn"),
  searchInput: document.getElementById("plot-search"),
  searchClear: document.getElementById("search-clear"),
  searchDropdown: document.getElementById("search-results"),
  detailPanel: document.getElementById("detail-panel"),
  detailEmpty: document.getElementById("detail-empty"),
  detailContent: document.getElementById("detail-content"),
  detailClose: document.getElementById("detail-close"),
  detailKind: document.getElementById("detail-kind"),
  detailTitle: document.getElementById("detail-title"),
  detailBadge: document.getElementById("detail-status-badge"),
  detailArea: document.getElementById("detail-area"),
  detailDimensions: document.getElementById("detail-dimensions"),
  detailFacing: document.getElementById("detail-facing"),
  detailPriceNote: document.getElementById("detail-price-note"),
  detailRemarksWrap: document.getElementById("detail-remarks-wrap"),
  detailRemarks: document.getElementById("detail-remarks"),
  whatsappBtn: document.getElementById("whatsapp-btn"),
  copyLinkBtn: document.getElementById("copy-link-btn"),
  calPanel: document.getElementById("calibration-panel"),
  calSelect: document.getElementById("cal-plot-select"),
  calReadout: document.getElementById("cal-coords-readout"),
  calUndo: document.getElementById("cal-undo"),
  calClear: document.getElementById("cal-clear"),
  calApply: document.getElementById("cal-apply"),
  calCopyOne: document.getElementById("cal-copy-one"),
  calExportAll: document.getElementById("cal-export-all"),
  calClose: document.getElementById("cal-close"),
  toggleCalBtn: document.getElementById("toggle-calibrate-btn"),
  toast: document.getElementById("status-toast"),
  legendUnknown: document.getElementById("legend-unknown"),
};

/* ---------- Utilities ---------- */

function showToast(msg, durationMs = 2600) {
  els.toast.textContent = msg;
  els.toast.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    els.toast.classList.add("hidden");
  }, durationMs);
}

function normalizeStatus(raw) {
  const s = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (!s) return "unknown";
  if (["available", "avail", "open", "free", "vacant"].includes(s)) return "available";
  if (["sold", "booked", "allotted", "closed", "unavailable"].includes(s)) return "sold";
  if (["on_hold", "hold", "reserved", "pending", "blocked"].includes(s)) return "on_hold";
  return "unknown";
}

function normalizePlotId(raw) {
  return String(raw ?? "").trim().toUpperCase();
}

function formatUnitTitle(plotId) {
  return plotId.startsWith("S-") ? `Shop ${plotId}` : `Plot ${plotId}`;
}

function formatUnitKind(plotId) {
  return plotId.startsWith("S-") ? "Commercial Shop" : "Residential Plot";
}

/**
 * RFC-4180 compliant CSV parser (handles quoted cells, commas, CRLF, BOM).
 */
function parseCSV(text) {
  const clean = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\r" && next === "\n") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
        i++;
      } else if (ch === "\n" || ch === "\r") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  if (rows.length === 0) return [];

  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const records = [];
  for (let r = 1; r < rows.length; r++) {
    const values = rows[r];
    if (values.every((v) => !v.trim())) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = (values[idx] ?? "").trim();
    });
    if (obj.plot_id) records.push(obj);
  }
  return records;
}

/* ---------- Data Loading ---------- */

async function fetchText(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fetchJSON(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function loadPlotRecords() {
  const params = new URLSearchParams(window.location.search);
  const sheetUrl = params.get("sheet") || CONFIG.GOOGLE_SHEET_CSV_URL;

  if (sheetUrl) {
    try {
      const csvText = await fetchText(sheetUrl);
      const records = parseCSV(csvText);
      if (records.length > 0) {
        return { records, label: "Live Google Sheet", isLive: true };
      }
      throw new Error("Google Sheet returned 0 rows");
    } catch (err) {
      console.warn("Google Sheet fetch failed, falling back to local data:", err);
      showToast("Could not load Google Sheet — using local fallback data");
    }
  }

  try {
    const csvText = await fetchText(CONFIG.FALLBACK_CSV_URL);
    const records = parseCSV(csvText);
    if (records.length > 0) {
      return { records, label: "Offline Sample CSV", isLive: false };
    }
  } catch (err) {
    console.warn("Local CSV fetch failed, trying JSON fallback:", err);
  }

  const jsonRecords = await fetchJSON(CONFIG.FALLBACK_JSON_URL);
  return { records: jsonRecords, label: "Offline Sample JSON", isLive: false };
}

async function initData() {
  try {
    const [polygons, dataResult] = await Promise.all([
      fetchJSON(CONFIG.POLYGONS_URL),
      loadPlotRecords(),
    ]);

    state.polygons = polygons;
    state.plots.clear();
    state.plotOrder = [];

    // Seed with all polygon IDs so every map unit renders safely even if missing from sheet
    const polyIds = Object.keys(polygons);
    const byId = new Map();
    for (const raw of dataResult.records) {
      const pid = normalizePlotId(raw.plot_id);
      if (!pid) continue;
      byId.set(pid, {
        plot_id: pid,
        status: normalizeStatus(raw.status),
        area_sq_yd: String(raw.area_sq_yd ?? "").trim(),
        dimensions: String(raw.dimensions ?? "").trim(),
        facing: String(raw.facing ?? "").trim(),
        price_note: String(raw.price_note ?? "").trim(),
        remarks: String(raw.remarks ?? "").trim(),
      });
    }

    const allIds = Array.from(new Set([...polyIds, ...byId.keys()]));
    allIds.forEach((pid) => {
      const rec = byId.get(pid) || {
        plot_id: pid,
        status: "unknown",
        area_sq_yd: "",
        dimensions: "",
        facing: "",
        price_note: "",
        remarks: "Status not listed in sheet",
      };
      state.plots.set(pid, rec);
      state.plotOrder.push(pid);
    });

    state.sourceLabel = dataResult.label;
    state.isLive = dataResult.isLive;
    els.sourcePill.textContent = state.sourceLabel;
    els.sourcePill.classList.toggle("live", state.isLive);

    renderOverlay();
    updateCounts();
    populateCalibrationSelect();

    if (state.selectedId && state.plots.has(state.selectedId)) {
      selectPlot(state.selectedId, { panTo: false });
    }
  } catch (err) {
    console.error("Failed to initialize map data:", err);
    els.sourcePill.textContent = "Data Error";
    showToast("Failed to load plot data. Serve via local HTTP server.", 5000);
  }
}

/* ---------- SVG Overlay Rendering ---------- */

function getPolygonCentroid(pts) {
  if (!pts || pts.length === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) {
    sx += x;
    sy += y;
  }
  return [sx / pts.length, sy / pts.length];
}

function renderOverlay() {
  const frag = document.createDocumentFragment();
  const ns = "http://www.w3.org/2000/svg";

  for (const pid of state.plotOrder) {
    const pts = state.polygons[pid];
    const rec = state.plots.get(pid);
    if (!pts || !rec) continue;

    const poly = document.createElementNS(ns, "polygon");
    poly.setAttribute("points", pts.map(([x, y]) => `${x},${y}`).join(" "));
    poly.setAttribute("data-plot-id", pid);
    poly.setAttribute("tabindex", "0");
    poly.setAttribute("role", "button");
    poly.setAttribute("aria-label", `${formatUnitTitle(pid)}, ${STATUS_META[rec.status].label}`);
    poly.classList.add("plot-poly", `status-${rec.status}`);

    if (state.activeFilter !== "all") {
      poly.classList.add(rec.status === state.activeFilter ? "highlighted" : "dimmed");
    }
    if (state.selectedId === pid) {
      poly.classList.add("selected");
    }

    frag.appendChild(poly);
  }

  els.plotsLayer.replaceChildren(frag);
}

function updateCounts() {
  const counts = { all: 0, available: 0, sold: 0, on_hold: 0, unknown: 0 };
  for (const rec of state.plots.values()) {
    counts.all++;
    counts[rec.status] = (counts[rec.status] || 0) + 1;
  }

  document.getElementById("count-all").textContent = counts.all;
  document.getElementById("count-available").textContent = counts.available;
  document.getElementById("count-sold").textContent = counts.sold;
  document.getElementById("count-on_hold").textContent = counts.on_hold;
  els.legendUnknown.classList.toggle("hidden", counts.unknown === 0);
}

function applyFilter(filterKey) {
  state.activeFilter = filterKey;
  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.filter === filterKey);
  });

  els.plotsLayer.querySelectorAll(".plot-poly").forEach((poly) => {
    const pid = poly.dataset.plotId;
    const rec = state.plots.get(pid);
    if (!rec) return;
    poly.classList.remove("dimmed", "highlighted");
    if (filterKey !== "all") {
      poly.classList.add(rec.status === filterKey ? "highlighted" : "dimmed");
    }
  });
}

/* ---------- Selection & Info Drawer ---------- */

function selectPlot(plotId, { panTo = false } = {}) {
  const pid = normalizePlotId(plotId);
  const rec = state.plots.get(pid);
  if (!rec) return;

  state.selectedId = pid;

  // Update SVG selection highlight
  els.plotsLayer.querySelectorAll(".plot-poly.selected").forEach((el) => {
    el.classList.remove("selected");
  });
  const targetPoly = els.plotsLayer.querySelector(`[data-plot-id="${CSS.escape(pid)}"]`);
  if (targetPoly) {
    targetPoly.classList.add("selected");
  }

  // Populate Detail Panel
  els.detailPanel.classList.remove("empty");
  els.detailEmpty.classList.add("hidden");
  els.detailContent.classList.remove("hidden");

  els.detailKind.textContent = formatUnitKind(pid);
  els.detailTitle.textContent = formatUnitTitle(pid);

  const meta = STATUS_META[rec.status] || STATUS_META.unknown;
  els.detailBadge.textContent = meta.label;
  els.detailBadge.className = `status-badge ${rec.status}`;

  els.detailArea.textContent = rec.area_sq_yd ? `${rec.area_sq_yd} Sq. Yd.` : "Not specified";
  els.detailDimensions.textContent = rec.dimensions || "Not specified";
  els.detailFacing.textContent = rec.facing || "Not specified";
  els.detailPriceNote.textContent = rec.price_note || "Contact for pricing";

  if (rec.remarks) {
    els.detailRemarks.textContent = rec.remarks;
    els.detailRemarksWrap.classList.remove("hidden");
  } else {
    els.detailRemarksWrap.classList.add("hidden");
  }

  // WhatsApp Inquiry Link
  const msg = `Hello, I am interested in ${formatUnitTitle(pid)} (${rec.area_sq_yd || "N/A"} Sq. Yd., Status: ${meta.label}) at ${CONFIG.PROJECT_NAME}. Please share details.`;
  const phone = CONFIG.WHATSAPP_NUMBER.replace(/\D/g, "");
  els.whatsappBtn.href = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;

  // Sync URL ?plot= without reloading
  const url = new URL(window.location.href);
  url.searchParams.set("plot", pid);
  window.history.replaceState({}, "", url);

  if (panTo && state.polygons[pid]) {
    focusPolygon(state.polygons[pid]);
  }
}

function clearSelection() {
  state.selectedId = null;
  els.plotsLayer.querySelectorAll(".plot-poly.selected").forEach((el) => {
    el.classList.remove("selected");
  });
  els.detailPanel.classList.add("empty");
  els.detailContent.classList.add("hidden");
  els.detailEmpty.classList.remove("hidden");

  const url = new URL(window.location.href);
  url.searchParams.delete("plot");
  window.history.replaceState({}, "", url);
}

/* ---------- Search / Quick Jump ---------- */

function renderSearchDropdown(query) {
  const q = query.trim().toLowerCase();
  els.searchClear.classList.toggle("hidden", !q);

  if (!q) {
    els.searchDropdown.classList.add("hidden");
    els.searchDropdown.innerHTML = "";
    return;
  }

  const matches = [];
  for (const pid of state.plotOrder) {
    const rec = state.plots.get(pid);
    if (!rec) continue;
    const idLower = pid.toLowerCase();
    const remarksLower = rec.remarks.toLowerCase();
    if (idLower.includes(q) || remarksLower.includes(q)) {
      const exactScore = idLower === q ? 0 : idLower.startsWith(q) ? 1 : 2;
      matches.push({ rec, exactScore });
    }
  }

  matches.sort((a, b) => a.exactScore - b.exactScore);
  const top = matches.slice(0, 12);

  if (top.length === 0) {
    els.searchDropdown.innerHTML = `<li><span style="display:block;padding:8px 10px;font-size:12.5px;color:#64748b;">No matching plot found</span></li>`;
    els.searchDropdown.classList.remove("hidden");
    return;
  }

  els.searchDropdown.innerHTML = top
    .map(({ rec }) => {
      const meta = STATUS_META[rec.status] || STATUS_META.unknown;
      return `
        <li>
          <button type="button" data-jump-id="${rec.plot_id}" role="option">
            <span><strong>${formatUnitTitle(rec.plot_id)}</strong> <span class="search-meta">(${rec.area_sq_yd || "—"} Sq. Yd.)</span></span>
            <span class="status-badge ${rec.status}" style="padding:2px 8px;font-size:11px;">${meta.label}</span>
          </button>
        </li>`;
    })
    .join("");
  els.searchDropdown.classList.remove("hidden");
}

/* ---------- Pan & Zoom Viewport ---------- */

function applyTransform() {
  els.stage.style.transform = `translate3d(${state.tx}px, ${state.ty}px, 0) scale(${state.scale})`;
}

function fitBounds(x0, y0, x1, y1, padding = 16) {
  const rect = els.viewport.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const bw = x1 - x0;
  const bh = y1 - y0;
  const scaleX = (rect.width - padding * 2) / bw;
  const scaleY = (rect.height - padding * 2) / bh;
  const scale = Math.max(state.minScale, Math.min(state.maxScale, Math.min(scaleX, scaleY)));

  state.scale = scale;
  state.tx = (rect.width - bw * scale) / 2 - x0 * scale;
  state.ty = (rect.height - bh * scale) / 2 - y0 * scale;
  applyTransform();
}

function fitFullMap() {
  fitBounds(0, 0, CONFIG.MAP_WIDTH, CONFIG.MAP_HEIGHT, 12);
}

function fitPlotsGrid() {
  // Focus tightly on the residential & shop blocks (y=1330..3350, x=130..2250)
  fitBounds(130, 1330, 2250, 3350, 18);
}

function focusPolygon(pts) {
  const [cx, cy] = getPolygonCentroid(pts);
  const rect = els.viewport.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const targetScale = Math.max(state.scale, rect.width < 700 ? 0.55 : 0.72);
  state.scale = Math.min(state.maxScale, targetScale);
  state.tx = rect.width / 2 - cx * state.scale;
  state.ty = rect.height / 2 - cy * state.scale;
  applyTransform();
}

function zoomAt(clientX, clientY, factor) {
  const rect = els.viewport.getBoundingClientRect();
  const px = clientX - rect.left;
  const py = clientY - rect.top;

  const newScale = Math.max(state.minScale, Math.min(state.maxScale, state.scale * factor));
  const ratio = newScale / state.scale;
  state.tx = px - (px - state.tx) * ratio;
  state.ty = py - (py - state.ty) * ratio;
  state.scale = newScale;
  applyTransform();
}

function clientToImageCoords(clientX, clientY) {
  const rect = els.viewport.getBoundingClientRect();
  const x = (clientX - rect.left - state.tx) / state.scale;
  const y = (clientY - rect.top - state.ty) / state.scale;
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

function setupViewportInteractions() {
  const pointers = new Map();
  let dragStart = null;
  let movedDistance = 0;
  let lastPinchDist = null;

  els.viewport.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".map-controls, .calibration-panel")) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 1) {
      dragStart = { x: e.clientX, y: e.clientY, tx: state.tx, ty: state.ty };
      movedDistance = 0;
      lastPinchDist = null;
    } else if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  });

  window.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 1 && dragStart) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      movedDistance = Math.max(movedDistance, Math.hypot(dx, dy));
      if (movedDistance > 4) {
        els.viewport.classList.add("panning");
        state.tx = dragStart.tx + dx;
        state.ty = dragStart.ty + dy;
        applyTransform();
      }
    } else if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      if (lastPinchDist && dist > 0) {
        zoomAt(midX, midY, dist / lastPinchDist);
      }
      lastPinchDist = dist;
      movedDistance = 999;
    }
  });

  const endPointer = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const wasTap = pointers.size === 1 && movedDistance < 6;
    pointers.delete(e.pointerId);

    if (pointers.size === 0) {
      els.viewport.classList.remove("panning");
      dragStart = null;
      lastPinchDist = null;
    }

    if (wasTap) {
      if (state.calibrate) {
        handleCalibrationClick(e.clientX, e.clientY);
        return;
      }
      const poly = e.target.closest(".plot-poly");
      if (poly) {
        selectPlot(poly.dataset.plotId, { panTo: false });
      }
    }
  };

  window.addEventListener("pointerup", endPointer);
  window.addEventListener("pointercancel", endPointer);

  // Wheel zoom
  els.viewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      zoomAt(e.clientX, e.clientY, factor);
    },
    { passive: false }
  );

  // Desktop hover tooltip
  els.plotsLayer.addEventListener("mousemove", (e) => {
    if (state.calibrate) {
      els.tooltip.classList.add("hidden");
      return;
    }
    const poly = e.target.closest(".plot-poly");
    if (!poly) {
      els.tooltip.classList.add("hidden");
      return;
    }
    const rec = state.plots.get(poly.dataset.plotId);
    if (!rec) return;

    const meta = STATUS_META[rec.status] || STATUS_META.unknown;
    const rect = els.viewport.getBoundingClientRect();
    els.tooltip.innerHTML = `<strong>${formatUnitTitle(rec.plot_id)}</strong> • ${meta.label}${rec.area_sq_yd ? ` • ${rec.area_sq_yd} Sq. Yd.` : ""}`;
    els.tooltip.style.left = `${e.clientX - rect.left + 12}px`;
    els.tooltip.style.top = `${e.clientY - rect.top - 34}px`;
    els.tooltip.classList.remove("hidden");
  });

  els.plotsLayer.addEventListener("mouseleave", () => {
    els.tooltip.classList.add("hidden");
  });

  // Keyboard accessibility on SVG polygons
  els.plotsLayer.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      const poly = e.target.closest(".plot-poly");
      if (poly) {
        e.preventDefault();
        selectPlot(poly.dataset.plotId, { panTo: true });
      }
    }
  });
}

/* ---------- Calibration Mode ---------- */

function populateCalibrationSelect() {
  els.calSelect.innerHTML = state.plotOrder
    .map((pid) => `<option value="${pid}">${formatUnitTitle(pid)}</option>`)
    .join("");
  if (state.plots.has(state.calTargetId)) {
    els.calSelect.value = state.calTargetId;
  }
}

function setCalibrationMode(enabled) {
  state.calibrate = enabled;
  els.calPanel.classList.toggle("hidden", !enabled);
  els.viewport.classList.toggle("calibrating", enabled);
  if (!enabled) {
    state.calPoints = [];
    renderCalibrationOverlay();
  } else if (state.selectedId) {
    state.calTargetId = state.selectedId;
    els.calSelect.value = state.selectedId;
  }
}

function handleCalibrationClick(clientX, clientY) {
  const [x, y] = clientToImageCoords(clientX, clientY);
  if (x < 0 || y < 0 || x > CONFIG.MAP_WIDTH || y > CONFIG.MAP_HEIGHT) return;
  state.calPoints.push([x, y]);
  renderCalibrationOverlay();
}

function renderCalibrationOverlay() {
  const ns = "http://www.w3.org/2000/svg";
  const frag = document.createDocumentFragment();

  if (state.calPoints.length > 0) {
    if (state.calPoints.length >= 3) {
      const poly = document.createElementNS(ns, "polygon");
      poly.setAttribute("points", state.calPoints.map(([x, y]) => `${x},${y}`).join(" "));
      poly.setAttribute("fill", "rgba(37, 99, 235, 0.28)");
      poly.setAttribute("stroke", "#1d4ed8");
      poly.setAttribute("stroke-width", "4");
      frag.appendChild(poly);
    } else if (state.calPoints.length === 2) {
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", state.calPoints[0][0]);
      line.setAttribute("y1", state.calPoints[0][1]);
      line.setAttribute("x2", state.calPoints[1][0]);
      line.setAttribute("y2", state.calPoints[1][1]);
      line.setAttribute("stroke", "#1d4ed8");
      line.setAttribute("stroke-width", "4");
      frag.appendChild(line);
    }

    state.calPoints.forEach(([x, y], idx) => {
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", x);
      c.setAttribute("cy", y);
      c.setAttribute("r", "7");
      c.setAttribute("fill", idx === 0 ? "#dc2626" : "#1d4ed8");
      c.setAttribute("stroke", "#ffffff");
      c.setAttribute("stroke-width", "2.5");
      frag.appendChild(c);
    });

    els.calReadout.textContent = JSON.stringify(state.calPoints);
  } else {
    els.calReadout.textContent = "Click map corners to record coordinates…";
  }

  els.calLayer.replaceChildren(frag);
}

function setupCalibrationEvents() {
  els.calSelect.addEventListener("change", (e) => {
    state.calTargetId = e.target.value;
    if (state.polygons[state.calTargetId]) {
      focusPolygon(state.polygons[state.calTargetId]);
    }
  });

  els.calUndo.addEventListener("click", () => {
    state.calPoints.pop();
    renderCalibrationOverlay();
  });

  els.calClear.addEventListener("click", () => {
    state.calPoints = [];
    renderCalibrationOverlay();
  });

  els.calApply.addEventListener("click", () => {
    if (state.calPoints.length < 3) {
      showToast("Click at least 3 corners first");
      return;
    }
    const tid = els.calSelect.value;
    state.polygons[tid] = state.calPoints.map((p) => [...p]);
    renderOverlay();
    state.calPoints = [];
    renderCalibrationOverlay();
    selectPlot(tid, { panTo: false });
    showToast(`Updated polygon for ${formatUnitTitle(tid)}`);
  });

  els.calCopyOne.addEventListener("click", async () => {
    const tid = els.calSelect.value;
    const pts = state.calPoints.length >= 3 ? state.calPoints : state.polygons[tid];
    const snippet = `"${tid}": ${JSON.stringify(pts)}`;
    try {
      await navigator.clipboard.writeText(snippet);
      showToast(`Copied coordinates for ${tid}`);
    } catch {
      showToast("Clipboard blocked — copy from readout");
    }
  });

  els.calExportAll.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state.polygons, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "polygons.json";
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("Downloaded updated polygons.json");
  });

  els.calClose.addEventListener("click", () => setCalibrationMode(false));
  els.toggleCalBtn.addEventListener("click", () => setCalibrationMode(!state.calibrate));
}

/* ---------- Event Wiring & Boot ---------- */

function setupControls() {
  // Filter buttons
  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => applyFilter(btn.dataset.filter));
  });

  // Search box
  els.searchInput.addEventListener("input", (e) => renderSearchDropdown(e.target.value));
  els.searchInput.addEventListener("focus", (e) => {
    if (e.target.value.trim()) renderSearchDropdown(e.target.value);
  });
  els.searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const firstBtn = els.searchDropdown.querySelector("button[data-jump-id]");
      if (firstBtn) {
        e.preventDefault();
        const pid = firstBtn.dataset.jumpId;
        selectPlot(pid, { panTo: true });
        els.searchDropdown.classList.add("hidden");
      }
    } else if (e.key === "Escape") {
      els.searchDropdown.classList.add("hidden");
    }
  });

  els.searchClear.addEventListener("click", () => {
    els.searchInput.value = "";
    renderSearchDropdown("");
    els.searchInput.focus();
  });

  els.searchDropdown.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-jump-id]");
    if (!btn) return;
    const pid = btn.dataset.jumpId;
    els.searchInput.value = pid;
    els.searchDropdown.classList.add("hidden");
    selectPlot(pid, { panTo: true });
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-wrap")) {
      els.searchDropdown.classList.add("hidden");
    }
  });

  // Quick example chips
  document.querySelectorAll("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => selectPlot(btn.dataset.jump, { panTo: true }));
  });

  // Detail close (mobile drawer)
  els.detailClose.addEventListener("click", clearSelection);

  // Copy link button
  els.copyLinkBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast("Plot link copied to clipboard");
    } catch {
      showToast("Copy link from address bar");
    }
  });

  // Refresh data
  els.refreshBtn.addEventListener("click", async () => {
    showToast("Refreshing plot status…", 1500);
    await initData();
    showToast("Plot status updated");
  });

  // Zoom buttons
  document.getElementById("zoom-in").addEventListener("click", () => {
    const r = els.viewport.getBoundingClientRect();
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.3);
  });
  document.getElementById("zoom-out").addEventListener("click", () => {
    const r = els.viewport.getBoundingClientRect();
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.3);
  });
  document.getElementById("zoom-fit-plots").addEventListener("click", fitPlotsGrid);
  document.getElementById("zoom-reset").addEventListener("click", fitFullMap);

  window.addEventListener("resize", () => {
    if (!state.selectedId) fitPlotsGrid();
  });
}

async function boot() {
  const params = new URLSearchParams(window.location.search);
  const initialPlot = params.get("plot");
  const startCalibrate = params.get("calibrate") === "1";

  setupControls();
  setupViewportInteractions();
  setupCalibrationEvents();

  fitPlotsGrid();
  await initData();

  if (initialPlot && state.plots.has(normalizePlotId(initialPlot))) {
    selectPlot(initialPlot, { panTo: true });
  }
  if (startCalibrate) {
    setCalibrationMode(true);
  }
}

boot();
