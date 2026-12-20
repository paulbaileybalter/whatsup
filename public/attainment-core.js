/* Attainment core for the Daily page email generator: parses the sheet workbook and builds the snapshot tiles (week total). Mirrors the logic in attainment.html. */
(function(){

const DAY_START_COLS = [1, 4, 7, 10, 13, 16, 19]; // 0-indexed cols B,E,H,K,N,Q,T
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const CATEGORIES = [
  { key: "dme", label: "DME Brew", group: "Brewing", unit: "brews", color: "#47D7AC" },
  { key: "krones", label: "Krones Brew", group: "Brewing", unit: "brews", color: "#99D6EA" },
  { key: "cartons", label: "Cartons", group: "Packaging", unit: "cases", color: "#FDAA63" },
  { key: "kegs", label: "Kegs", group: "Packaging", unit: "kegs", color: "#7566A0" },
];

const BREW_RE = /^([A-Za-z]{2,})X(\d{1,2})$/;
const SKU_PREFIX_RE = /^([A-Za-z]+)/;


// ---------------------------------------------------------------------------
// Sheet helpers
// ---------------------------------------------------------------------------

function cellStr(v) {
  return typeof v === "string" ? v.trim() : "";
}

function findLabelRow(aoa, matcher, fromRow) {
  for (let r = fromRow; r < aoa.length; r++) {
    const v = cellStr(aoa[r] && aoa[r][0]);
    if (v && matcher(v)) return r;
  }
  return -1;
}

function findNextLabelRow(aoa, fromRow) {
  for (let r = fromRow + 1; r < aoa.length; r++) {
    const v = cellStr(aoa[r] && aoa[r][0]);
    if (v) return r;
  }
  return aoa.length;
}

function emptyDayTotals() {
  // per category -> per day index (0-6) -> { total, skus: {sku: qty} }
  const out = {};
  for (const c of CATEGORIES) {
    out[c.key] = [];
    for (let d = 0; d < 7; d++) out[c.key].push({ total: 0, skus: {} });
  }
  return out;
}

function addQty(bucket, day, sku, qty) {
  if (!qty) return;
  bucket[day].total += qty;
  bucket[day].skus[sku] = (bucket[day].skus[sku] || 0) + qty;
}

function extractBrews(aoa, range, bucket) {
  const [start, end] = range;
  if (start < 0) return;
  for (let r = start; r < Math.min(end, aoa.length); r++) {
    const row = aoa[r];
    if (!row) continue;
    for (let d = 0; d < 7; d++) {
      const base = DAY_START_COLS[d];
      for (let off = 0; off < 3; off++) {
        const raw = cellStr(row[base + off]);
        if (!raw) continue;
        const m = raw.match(BREW_RE);
        if (m) addQty(bucket, d, m[1].toUpperCase(), parseInt(m[2], 10));
      }
    }
  }
}

function extractPackaging(aoa, range, bucket) {
  const [start, end] = range;
  if (start < 0) return;
  for (let r = start; r < Math.min(end, aoa.length); r++) {
    const row = aoa[r];
    if (!row) continue;
    for (let d = 0; d < 7; d++) {
      const base = DAY_START_COLS[d];
      const qty = row[base + 2];
      if (typeof qty === "number" && qty > 0) {
        const nameRaw = cellStr(row[base]);
        const skuMatch = nameRaw.match(SKU_PREFIX_RE);
        const sku = skuMatch ? skuMatch[1].toUpperCase() : "OTHER";
        addQty(bucket, d, sku, qty);
      }
    }
  }
}

function parseSheet(ws) {
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });

  const dateRow = findLabelRow(aoa, (v) => v.toLowerCase() === "date", 0);
  const dates = [];
  if (dateRow >= 0) {
    for (const col of DAY_START_COLS) {
      const v = aoa[dateRow][col];
      dates.push(v instanceof Date ? v : null);
    }
  }

  const dmeRow = findLabelRow(aoa, (v) => /^dme brew$/i.test(v), 0);
  const kronesRow = findLabelRow(aoa, (v) => /^krones brew$/i.test(v), dmeRow >= 0 ? dmeRow + 1 : 0);
  const cartonsRow = findLabelRow(aoa, (v) => /^cartons$/i.test(v), kronesRow >= 0 ? kronesRow + 1 : 0);
  const kegsRow = findLabelRow(aoa, (v) => /^kegs$/i.test(v), cartonsRow >= 0 ? cartonsRow + 1 : 0);
  const afterKegsRow = kegsRow >= 0 ? findNextLabelRow(aoa, kegsRow) : -1;

  const bucket = emptyDayTotals();
  extractBrews(aoa, [dmeRow, kronesRow >= 0 ? kronesRow : dmeRow + 1], bucket.dme);
  extractBrews(aoa, [kronesRow, cartonsRow >= 0 ? cartonsRow : kronesRow + 1], bucket.krones);
  extractPackaging(aoa, [cartonsRow, kegsRow >= 0 ? kegsRow : cartonsRow + 1], bucket.cartons);
  extractPackaging(aoa, [kegsRow, afterKegsRow >= 0 ? afterKegsRow : kegsRow + 1], bucket.kegs);

  return { dates, ...bucket };
}

function fmtDate(d) {
  if (!d) return "";
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}

function parseWorkbook(workbook) {
  const sheetNames = workbook.SheetNames;
  const weeks = new Map(); // wc token -> { planSheet, actualSheet }

  for (const name of sheetNames) {
    const planMatch = name.match(/plan for wc\s*(\S+)/i);
    const actualMatch = name.match(/attainment of wc\s*(\S+)/i);
    if (planMatch) {
      const key = planMatch[1];
      if (!weeks.has(key)) weeks.set(key, {});
      weeks.get(key).planSheet = name;
    } else if (actualMatch) {
      const key = actualMatch[1];
      if (!weeks.has(key)) weeks.set(key, {});
      weeks.get(key).actualSheet = name;
    }
  }

  const result = [];
  for (const [wc, sheets] of weeks.entries()) {
    if (!sheets.planSheet) continue; // need at least a plan
    const plan = parseSheet(workbook.Sheets[sheets.planSheet]);
    const actual = sheets.actualSheet ? parseSheet(workbook.Sheets[sheets.actualSheet]) : null;
    const monday = plan.dates[0] || null;
    const sunday = plan.dates[6] || null;
    result.push({
      id: wc,
      label: `WC ${wc}`,
      dateLabel: monday && sunday ? `${fmtDate(monday)} – ${fmtDate(sunday)}` : "",
      mondayDate: monday,
      plan,
      actual,
      hasActual: !!sheets.actualSheet,
    });
  }

  result.sort((a, b) => {
    const ta = a.mondayDate ? a.mondayDate.getTime() : 0;
    const tb = b.mondayDate ? b.mondayDate.getTime() : 0;
    return tb - ta;
  });

  return result;
}

function fmtNum(n) {
  return Math.round(n).toLocaleString("en-AU");
}

function pctText(p) {
  return p === null ? "—" : `${Math.round(p)}%`;
}
// Hard-coded hex values on purpose: the pasted HTML leaves this page, so it
// can't rely on CSS variables or the site's stylesheet.
function ringStyleFor(state) {
  switch (state) {
    case "met": return { border: "#47D7AC", bg: "#EAFCF5", val: "#1E9C78" };
    case "below": return { border: "#E56659", bg: "#FDECEB", val: "#C4392D" };
    case "exceeded": return { border: "#7566A0", bg: "#F1EFFA", val: "#7566A0" };
    default: return { border: "#E7E5DE", bg: "#FAFAF7", val: "#A8A596" };
  }
}

function numColorFor(state) {
  switch (state) {
    case "met": return "#1E9C78";
    case "below": return "#C4392D";
    case "exceeded": return "#7566A0";
    default: return "#000000";
  }
}

const EMAIL_FONT = "'Lexend','Segoe UI',Arial,Helvetica,sans-serif";

// Table-based layout on purpose: flexbox/grid inline styles get stripped by
// most rich-text paste-cleanup routines (including custom email-generator
// editors), but actual <table>/<td> structure and vertical-align/text-align
// survive almost everywhere. This is the same reason real HTML emails are
// built with tables instead of flex.
function buildTilesHtml(tiles, scope) {
  const cardCells = tiles.map((t, i) => {
    const ring = ringStyleFor(t.state);
    const numColor = numColorFor(t.state);
    const pText = pctText(t.p);
    const pctFontSize = pText.length >= 4 ? 9 : 10.5;
    const actualText = t.hasActual ? fmtNum(t.actual) : "—";
    const padRight = i < tiles.length - 1 ? "padding-right:12px;" : "";
    const label = `font-family:${EMAIL_FONT};font-size:9.5px;font-weight:600;text-transform:uppercase;letter-spacing:.1em;color:#A8A596;`;

    return `<td valign="top" style="${padRight}width:210px;">
      <div style="background:#ffffff;border:1px solid #E7E5DE;border-radius:14px;overflow:hidden;">
        <div style="height:4px;line-height:4px;font-size:0;background:${t.color};">&nbsp;</div>
        <div style="padding:14px 16px 16px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
            <tr>
              <td valign="top" style="font-family:${EMAIL_FONT};">
                <div style="${label}">${t.group}</div>
                <div style="font-family:${EMAIL_FONT};font-size:15px;font-weight:700;margin-top:2px;color:#000000;white-space:nowrap;">${t.label}</div>
              </td>
              <td valign="top" align="right" width="52">
                <div style="width:44px;height:44px;border-radius:50%;border:3px solid ${ring.border};background:${ring.bg};text-align:center;line-height:44px;font-family:${EMAIL_FONT};font-size:${pctFontSize}px;font-weight:700;color:${ring.val};white-space:nowrap;">${pText}</div>
              </td>
            </tr>
          </table>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin-top:14px;">
            <tr>
              <td valign="top" style="padding-right:16px;">
                <div style="font-family:${EMAIL_FONT};font-size:19px;font-weight:700;color:#000000;white-space:nowrap;">${fmtNum(t.planned)}</div>
                <div style="${label}white-space:nowrap;">planned ${t.unit}</div>
              </td>
              <td valign="top">
                <div style="font-family:${EMAIL_FONT};font-size:19px;font-weight:700;color:${numColor};white-space:nowrap;">${actualText}</div>
                <div style="${label}white-space:nowrap;">actual ${t.unit}</div>
              </td>
            </tr>
          </table>
        </div>
      </div>
    </td>`;
  }).join("");

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:${EMAIL_FONT};">
    <tr><td colspan="${tiles.length}" style="font-family:${EMAIL_FONT};font-size:15px;font-weight:700;color:#000000;padding:0 0 2px;">Weekly Production Plan Attainment Snapshot</td></tr>
    <tr><td colspan="${tiles.length}" style="font-family:${EMAIL_FONT};font-size:11.5px;color:#6B685D;padding:0 0 12px;">${scope}</td></tr>
    <tr>${cardCells}</tr>
  </table>`;
}

function buildTilesText(tiles, scope) {
  const header = `Weekly Production Plan Attainment Snapshot (${scope})`;
  const lines = tiles.map((t) => {
    const actualText = t.hasActual ? fmtNum(t.actual) : "—";
    return `${t.label}: Planned ${fmtNum(t.planned)} ${t.unit} | Actual ${actualText} ${t.unit} | ${pctText(t.p)}`;
  });
  return [header, ...lines].join("\n");
}

function sumRange(dayArray, dayIndices) {
  const out = { total: 0, skus: {} };
  for (const d of dayIndices) {
    const b = dayArray[d];
    if (!b) continue;
    out.total += b.total;
    for (const sku in b.skus) out.skus[sku] = (out.skus[sku] || 0) + b.skus[sku];
  }
  return out;
}


function pct(actual, planned) {
  if (!planned && !actual) return null;
  if (!planned) return null;
  return (actual / planned) * 100;
}

// Three-way comparison against target, independent of rounding:
//   below target -> red, target exactly met -> green (XPA), exceeded -> purple (IPA)
function attainmentState(planned, actual, hasActual) {
  if (!hasActual) return "pending";
  if (planned === 0 && actual === 0) return "met";
  if (actual < planned) return "below";
  if (actual > planned) return "exceeded";
  return "met";
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const k in attrs) {
    if (k === "class") e.className = attrs[k];
    else if (k === "text") e.textContent = attrs[k];
    else if (k === "html") e.innerHTML = attrs[k];
    else e.setAttribute(k, attrs[k]);
  }
  for (const c of [].concat(children)) if (c) e.appendChild(c);
  return e;
}
function sumAll(arr){ return sumRange(arr,[0,1,2,3,4,5,6]); }
function weekLabel(w){ return w.label + (w.dateLabel ? ' · ' + w.dateLabel : ''); }
function tilesFor(week){
  return CATEGORIES.map(cat => {
    const p = sumAll(week.plan[cat.key]);
    const a = week.actual ? sumAll(week.actual[cat.key]) : { total: 0 };
    const pc = week.hasActual ? pct(a.total, p.total) : null;
    return { ...cat, planned: p.total, actual: a.total, p: pc, state: attainmentState(p.total, a.total, week.hasActual), hasActual: week.hasActual };
  });
}
function defaultWeek(weeks){
  // weeks sorted newest first; prefer latest with attainment data
  return weeks.find(w => w.hasActual) || weeks[0] || null;
}
function loadSheetJs(){
  if (window.XLSX) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/vendor/xlsx.mini.min.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load spreadsheet reader')); document.head.appendChild(s); });
}
async function fetchWeeks(force){
  await loadSheetJs();
  const resp = await fetch('/api/sheet' + (force ? '?refresh=1' : ''), { credentials: 'same-origin' });
  if (!resp.ok) throw new Error('Attainment sheet unavailable (' + resp.status + ')');
  const buf = await resp.arrayBuffer();
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true });
  return parseWorkbook(wb);
}
function snapshot(week, fluid){
  const tiles = tilesFor(week);
  const scope = weekLabel(week) + ' — Week total';
  let html = buildTilesHtml(tiles, scope);
  if (fluid) html = html.replace(/width:210px;/g, 'width:25%;').replace('<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;', '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;');
  return { html, text: buildTilesText(tiles, scope), scope };
}
// The week before the one containing `date` (Mon-Sun weeks), or null if the workbook has no tab for it
function priorWeek(weeks, date){
  const back = ((date.getDay() + 6) % 7) + 7;
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate() - back).getTime();
  return weeks.find(x => x.mondayDate && Math.abs(x.mondayDate.getTime() - target) < 36 * 3600000) || null;
}
// Fallback when the exact prior week has no tab: the newest week with data that starts BEFORE the week containing `date`
// (never the current or a future week, which would show this week's snapshot)
function latestBefore(weeks, date){
  const mon = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)).getTime() - 12 * 3600000;
  const earlier = weeks.filter(x => x.mondayDate && x.mondayDate.getTime() < mon);
  return earlier.find(x => x.hasActual) || earlier[0] || null;
}
// Snapshot of the week prior to `date` (or latest week with data), ready to show on a page or put in an email
async function loadSnapshot(date, force){
  const weeks = await fetchWeeks(force);
  const w = priorWeek(weeks, date) || latestBefore(weeks, date);
  if (!w) throw new Error('No attainment week found before this one');
  const s = snapshot(w, true); s.week = w; s.label = weekLabel(w);
  return s;
}
window.BalterAttainment = { fetchWeeks, defaultWeek, weekLabel, snapshot, priorWeek, latestBefore, loadSnapshot };
})();
