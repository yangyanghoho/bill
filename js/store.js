// 本地存储 + 时间区间 + 统计聚合
const KEY = "jizhang.v1";
const DEFAULTS = { theme: "system", budget: 0, currency: "¥", weekStart: 1, lastPay: "微信", customCats: [] };
// 需要在多台设备间同步的设置项（主题、上次支付方式只跟着设备走）
const SYNC_KEYS = ["budget", "currency", "weekStart", "customCats"];

/*
 * 同步用的元数据：
 *   record.u      这条记录最后修改的时间（毫秒）
 *   db.deleted    { 记录id: 删除时间 }，删除标记，让删除也能同步到其他设备
 *   db.settingsU  同步设置项最后修改的时间
 * 这些字段不需要各处手动维护：saveDB() 会和上次保存的快照对比，自动找出新增、修改、删除。
 */
function loadDB() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.records)) {
      for (const r of d.records) if (!r.u) r.u = r.ts || 0; // 旧数据迁移
      return {
        records: d.records,
        settings: { ...DEFAULTS, ...(d.settings || {}) },
        deleted: d.deleted && typeof d.deleted === "object" ? d.deleted : {},
        settingsU: d.settingsU || 0,
      };
    }
  } catch {}
  return { records: [], settings: { ...DEFAULTS }, deleted: {}, settingsU: 0 };
}
const db = loadDB();

const recSig = (r) => { const { u, ...rest } = r; return JSON.stringify(rest); };
const pickSync = (s) => Object.fromEntries(SYNC_KEYS.map((k) => [k, s[k]]));
const settingsSig = () => JSON.stringify(pickSync(db.settings));
let snap = new Map(), snapSettings = "";
function takeSnapshot() {
  snap = new Map(db.records.map((r) => [r.id, recSig(r)]));
  snapSettings = settingsSig();
}
takeSnapshot();

// 和快照对比，给变化的记录打上修改时间、给消失的记录打删除标记；返回是否有需要同步的变化
function trackChanges() {
  const now = Date.now();
  let changed = false;
  const seen = new Set();
  for (const r of db.records) {
    seen.add(r.id);
    if (snap.get(r.id) !== recSig(r)) { r.u = now; delete db.deleted[r.id]; changed = true; }
  }
  for (const id of snap.keys()) if (!seen.has(id)) { db.deleted[id] = now; changed = true; }
  if (settingsSig() !== snapSettings) { db.settingsU = now; changed = true; }
  if (changed) takeSnapshot();
  return changed;
}

function writeDB() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
  catch (e) { console.warn(e); return false; }
}
function saveDB() {
  const changed = trackChanges();
  const ok = writeDB();
  if (changed) dispatchEvent(new Event("jz:changed")); // 通知同步模块
  return ok;
}

/** 同步用：当前本地数据（只含需要同步的部分） */
function syncPayload() {
  return { records: db.records, deleted: db.deleted, settings: pickSync(db.settings), settingsU: db.settingsU };
}
/** 同步用：采用合并后的数据（不会被当成本地修改） */
function adoptSynced(d) {
  db.records = d.records;
  db.deleted = d.deleted;
  for (const k of SYNC_KEYS) if (d.settings[k] !== undefined) db.settings[k] = d.settings[k];
  db.settingsU = d.settingsU;
  refreshCustomCats();
  takeSnapshot();
  writeDB();
}

// 自定义分类合并进 CATS
function refreshCustomCats() {
  for (const t of ["out", "in"]) {
    for (let i = CATS[t].length - 1; i >= 0; i--) if (CATS[t][i].custom) CATS[t].splice(i, 1);
  }
  for (const [id, c] of [...CAT_MAP]) if (c.custom) CAT_MAP.delete(id);
  applyCustomCats();
}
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
  // 原地更新，保持 app.js 里 S = db.settings 的引用有效
  if (d.settings && mode === "replace") Object.assign(db.settings, DEFAULTS, d.settings);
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

/* ---------- 同步适配（给 js/sync.js 的 createSync 用） ---------- */
const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);

// 校验远端数据，过滤格式不对的记录
function syncParse(d) {
  if (!Array.isArray(d.records)) throw new Error("缺少 records");
  const records = d.records.filter((r) => r && typeof r.id === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
    Number.isFinite(+r.amt) && (r.type === "in" || r.type === "out"));
  return {
    records,
    deleted: isObj(d.deleted) ? d.deleted : {},
    settings: isObj(d.settings) ? d.settings : {},
    settingsU: +d.settingsU || 0,
  };
}

// 每条记录以修改时间较新的为准；删除标记比记录新就删除；设置项整体以较新的一方为准
function syncMerge(a, b) {
  const deleted = { ...b.deleted };
  for (const [id, t] of Object.entries(a.deleted)) if (!(deleted[id] >= t)) deleted[id] = t;
  const map = new Map();
  for (const r of [...b.records, ...a.records]) {
    const o = map.get(r.id);
    const ru = r.u || 0, ou = o ? o.u || 0 : -1;
    if (!o || ru > ou || (ru === ou && recSig(r) > recSig(o))) map.set(r.id, r);
  }
  const records = [];
  for (const r of map.values()) {
    if (deleted[r.id] >= (r.u || 0)) continue;
    delete deleted[r.id];
    records.push(r);
  }
  const newer = (b.settingsU || 0) > (a.settingsU || 0) ? b : a;
  return { records, deleted, settings: { ...a.settings, ...newer.settings }, settingsU: Math.max(a.settingsU || 0, b.settingsU || 0) };
}

// 规范化后比较两份数据是否相同（和记录顺序、字段顺序无关）
function syncCanon(d) {
  const recs = d.records.map((r) => r.id + "\u0001" + (r.u || 0) + "\u0001" + recSig(r)).sort();
  const del = Object.entries(d.deleted).map(([k, v]) => k + ":" + v).sort();
  const st = SYNC_KEYS.map((k) => JSON.stringify(d.settings[k] ?? null));
  return JSON.stringify([recs, del, st, d.settingsU || 0]);
}

const Sync = createSync({
  app: "jizhang",
  file: "jizhang.json",
  accountKey: "jizhang.sync",   // 和 v1.1.0 相同，已登录的设备升级后不用重新填
  changeEvent: "jz:changed",
  payload: syncPayload,
  parse: syncParse,
  merge: syncMerge,
  canon: syncCanon,
  adopt: adoptSynced,
});
