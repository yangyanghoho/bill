// 本地存储 + 时间区间 + 统计聚合
const KEY = "jizhang.v1";
const DEFAULTS = { theme: "system", budget: 0, currency: "¥", weekStart: 1, lastPay: "微信", customCats: [] };

function loadDB() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.records)) return { records: d.records, settings: { ...DEFAULTS, ...(d.settings || {}) } };
  } catch {}
  return { records: [], settings: { ...DEFAULTS } };
}
const db = loadDB();

function saveDB() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
  catch (e) { console.warn(e); return false; }
}

// 自定义分类合并进 CATS
function applyCustomCats() {
  for (const c of db.settings.customCats || []) {
    if (CAT_MAP.has(c.id)) continue;
    const cat = { id: c.id, name: c.name, icon: c.icon || "🏷️", color: c.color || "#94a3b8", kw: [], custom: true };
    const list = CATS[c.type === "in" ? "in" : "out"];
    list.splice(list.length - 1, 0, cat); // 放在「其他」前面
    CAT_MAP.set(cat.id, cat);
  }
}
applyCustomCats();

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- 日期工具（全部用本地时区的 YYYY-MM-DD 字符串） ---------- */
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };

/** 返回包含 anchor 的区间 {start, end(含), label, unit} */
function periodRange(kind, anchor = today()) {
  const d = parseYmd(anchor);
  if (kind === "week") {
    const ws = db.settings.weekStart;
    const diff = (d.getDay() - ws + 7) % 7;
    const s = new Date(d); s.setDate(d.getDate() - diff);
    const e = new Date(s); e.setDate(s.getDate() + 6);
    return { start: ymd(s), end: ymd(e), label: `${s.getMonth() + 1}月${s.getDate()}日 – ${e.getMonth() + 1}月${e.getDate()}日`, unit: "day" };
  }
  if (kind === "month") {
    const s = new Date(d.getFullYear(), d.getMonth(), 1);
    const e = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    return { start: ymd(s), end: ymd(e), label: `${d.getFullYear()}年${d.getMonth() + 1}月`, unit: "day" };
  }
  if (kind === "year") {
    return { start: `${d.getFullYear()}-01-01`, end: `${d.getFullYear()}-12-31`, label: `${d.getFullYear()}年`, unit: "month" };
  }
  // all
  const dates = db.records.map((r) => r.date).sort();
  const s = dates[0] || today(), e = dates[dates.length - 1] || today();
  return { start: s, end: e, label: "全部", unit: "year" };
}

function shiftAnchor(kind, anchor, dir) {
  const d = parseYmd(anchor);
  if (kind === "week") d.setDate(d.getDate() + 7 * dir);
  else if (kind === "month") d.setMonth(d.getMonth() + dir, 1);
  else if (kind === "year") d.setFullYear(d.getFullYear() + dir, 0, 1);
  return ymd(d);
}

const inRange = (r, rg) => r.date >= rg.start && r.date <= rg.end;

/* ---------- CRUD ---------- */
function addRecord(r) {
  const rec = { id: uid(), ts: Date.now(), type: "out", cat: "other", note: "", pay: "", ...r };
  rec.amt = Math.round(Number(rec.amt)); // 以「分」存储，避免浮点误差
  db.records.push(rec);
  saveDB();
  return rec;
}
function updateRecord(id, patch) {
  const r = db.records.find((x) => x.id === id);
  if (r) { Object.assign(r, patch); r.amt = Math.round(Number(r.amt)); saveDB(); }
  return r;
}
function deleteRecord(id) {
  const i = db.records.findIndex((x) => x.id === id);
  if (i >= 0) { const [r] = db.records.splice(i, 1); saveDB(); return r; }
  return null;
}

/* ---------- 统计 ---------- */
function sumOf(list, type) { return list.reduce((s, r) => s + (r.type === type ? r.amt : 0), 0); }

function summarize(rg) {
  const list = db.records.filter((r) => inRange(r, rg));
  return { list, out: sumOf(list, "out"), in: sumOf(list, "in"), count: list.length };
}

/** 按分类聚合，返回 [{cat, amt, n, pct}]，按金额降序 */
function byCategory(list, type) {
  const m = new Map();
  for (const r of list) {
    if (r.type !== type) continue;
    const x = m.get(r.cat) || { cat: CAT_MAP.get(r.cat) || CAT_MAP.get(type === "out" ? "other" : "other_in"), amt: 0, n: 0 };
    x.amt += r.amt; x.n++;
    m.set(r.cat, x);
  }
  const total = [...m.values()].reduce((s, x) => s + x.amt, 0);
  return [...m.values()].sort((a, b) => b.amt - a.amt).map((x) => ({ ...x, pct: total ? x.amt / total : 0 }));
}

/** 按时间桶聚合（日 / 月 / 年），用于柱状图 */
function byTime(list, type, rg) {
  const buckets = [];
  if (rg.unit === "day") {
    for (let s = rg.start; s <= rg.end; s = addDays(s, 1)) buckets.push({ key: s, label: String(parseYmd(s).getDate()), amt: 0 });
  } else if (rg.unit === "month") {
    const y = rg.start.slice(0, 4);
    for (let m = 1; m <= 12; m++) buckets.push({ key: `${y}-${pad(m)}`, label: `${m}月`, amt: 0 });
  } else {
    const y0 = +rg.start.slice(0, 4), y1 = +rg.end.slice(0, 4);
    for (let y = y0; y <= y1; y++) buckets.push({ key: String(y), label: String(y), amt: 0 });
  }
  const len = buckets[0]?.key.length || 10;
  const idx = new Map(buckets.map((b, i) => [b.key, i]));
  for (const r of list) {
    if (r.type !== type) continue;
    const i = idx.get(r.date.slice(0, len));
    if (i != null) buckets[i].amt += r.amt;
  }
  return buckets;
}

/* ---------- 导入导出 ---------- */
function exportJSON() {
  return JSON.stringify({ app: "jizhang", v: 1, at: new Date().toISOString(), ...db }, null, 2);
}
function importJSON(text, mode = "merge") {
  const d = JSON.parse(text);
  if (!d || !Array.isArray(d.records)) throw new Error("文件格式不正确");
  const valid = d.records.filter((r) => r && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(+r.amt) && (r.type === "in" || r.type === "out"));
  if (mode === "replace") db.records = [];
  const ids = new Set(db.records.map((r) => r.id));
  let n = 0;
  for (const r of valid) {
    if (ids.has(r.id)) continue;
    db.records.push({ ...r, id: r.id || uid(), amt: Math.round(+r.amt), note: String(r.note || "").slice(0, 200) });
    n++;
  }
  if (d.settings && mode === "replace") db.settings = { ...DEFAULTS, ...d.settings };
  saveDB();
  return n;
}
function exportCSV() {
  const esc = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const rows = [["日期", "收支", "分类", "金额", "支付方式", "备注"]];
  for (const r of [...db.records].sort((a, b) => (a.date < b.date ? 1 : -1)))
    rows.push([r.date, r.type === "out" ? "支出" : "收入", CAT_MAP.get(r.cat)?.name || r.cat, (r.amt / 100).toFixed(2), r.pay, r.note]);
  return "\ufeff" + rows.map((r) => r.map(esc).join(",")).join("\r\n"); // BOM 让 Excel 正确识别中文
}
