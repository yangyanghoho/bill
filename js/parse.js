// 智能识别：短信 / 支付通知文字 + 微信、支付宝账单 CSV

/* ---------- 文字识别 ---------- */
const OUT_WORDS = /(支出|消费|付款|支付|扣款|扣费|交易|转出|还款|购买|缴费|取现|刷卡|花费|付费)/;
const IN_WORDS = /(收入|入账|到账|存入|转入|退款|退回|收款|工资|代发|报销|返现|红包.*领取)/;

function pickDate(s, fallback) {
  let m;
  if ((m = s.match(/(20\d{2})[年\/.-](\d{1,2})[月\/.-](\d{1,2})/))) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  if ((m = s.match(/(\d{1,2})月(\d{1,2})日/)) || (m = s.match(/(?<![\d.])(\d{1,2})[\/-](\d{1,2})(?![\d.])/))) {
    const now = new Date();
    let y = now.getFullYear();
    const mo = +m[1], d = +m[2];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return fallback;
    // 日期在未来 → 算作去年（比如 1 月看到 12 月的短信）
    if (new Date(y, mo - 1, d) > now) y--;
    return `${y}-${pad(mo)}-${pad(d)}`;
  }
  if (/昨天/.test(s)) return addDays(today(), -1);
  if (/前天/.test(s)) return addDays(today(), -2);
  return fallback;
}

function pickAmount(s) {
  // 优先：带货币符号或「元」的金额；排除卡号尾号、余额
  const clean = s.replace(/尾号\s*\d+/g, "").replace(/(可用)?余额[^\d]*[\d,]+(\.\d+)?元?/g, "");
  const pats = [
    /(?:人民币|RMB|CNY|￥|¥)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i,
    /([0-9][0-9,]*(?:\.\d{1,2})?)\s*元/,
    /(?:支出|消费|付款|支付|扣款|收入|入账|到账|存入|金额)[^\d-]{0,8}([0-9][0-9,]*(?:\.\d{1,2})?)/,
  ];
  for (const p of pats) {
    const m = clean.match(p);
    if (m) {
      const v = parseFloat(m[1].replace(/,/g, ""));
      if (v > 0 && v < 1e8) return Math.round(v * 100);
    }
  }
  return 0;
}

function pickMerchant(s) {
  const pats = [/商户[名称]*[:：\s]*([^\s，,。；;]+)/, /在\s*([^\s，,。；;]{2,20}?)(?:消费|支付|付款|成功)/, /向\s*([^\s，,。；;]{2,20}?)(?:付款|支付|转账)/, /【([^】]+)】/, /对方[户名账]*[:：\s]*([^\s，,。；;]+)/];
  for (const p of pats) { const m = s.match(p); if (m) return m[1].slice(0, 24); }
  return "";
}

function pickPay(s) {
  if (/微信|财付通|WeChat/i.test(s)) return "微信";
  if (/支付宝|Alipay/i.test(s)) return "支付宝";
  if (/信用卡/.test(s)) return "信用卡";
  if (/银行|储蓄卡|借记卡|尾号/.test(s)) return "银行卡";
  return "";
}

/** 把一段粘贴文字拆成多条候选记录 */
function parseText(text) {
  const chunks = String(text || "")
    .split(/\n\s*\n|(?=【[^】]{2,12}银行】)|(?=【[^】]{2,12}】.*(?:支出|消费|收入|入账))/)
    .flatMap((c) => (c.split("\n").filter((l) => l.trim()).length > 1 && c.split("\n").every((l) => pickAmount(l) > 0) ? c.split("\n") : [c]))
    .map((c) => c.trim())
    .filter(Boolean);
  const out = [];
  for (const c of chunks.slice(0, 50)) {
    const amt = pickAmount(c);
    if (!amt) continue;
    const isIn = IN_WORDS.test(c) && !/(支出|消费|扣款|付款)/.test(c);
    const type = isIn ? "in" : "out";
    const merchant = pickMerchant(c);
    out.push({ type, amt, date: pickDate(c, today()), cat: guessCat(merchant + " " + c, type), note: merchant || c.replace(/\s+/g, " ").slice(0, 30), pay: pickPay(c), src: "text" });
  }
  return out;
}

/* ---------- CSV ---------- */
function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim().replace(/^\t+|\t+$/g, "")));
}

/** 读取文件文本：先 UTF-8，乱码再试 GBK（支付宝导出常是 GBK） */
async function readFileText(file) {
  const buf = await file.arrayBuffer();
  let t = new TextDecoder("utf-8").decode(buf);
  if (t.includes("\ufffd")) {
    try { t = new TextDecoder("gbk").decode(buf); } catch {}
  }
  return t.replace(/^\ufeff/, "");
}

/** 识别微信 / 支付宝 / 本应用导出的 CSV，返回 {source, items, skipped} */
function parseBill(text) {
  const rows = parseCSV(text);
  const hi = rows.findIndex((r) => r.some((c) => /收\/支|收支/.test(c)) && r.some((c) => /金额/.test(c)));
  if (hi < 0) throw new Error("没有找到账单表头（需要包含「收/支」和「金额」两列）");
  const head = rows[hi];
  const col = (re) => head.findIndex((c) => re.test(c));
  const meta = rows.slice(0, hi).flat().join(" ");
  const source = /微信/.test(meta) || head.includes("交易类型") ? "wx" : /支付宝|alipay/i.test(meta) || head.some((c) => /交易分类|商品说明/.test(c)) ? "ali" : head.includes("分类") && head.includes("支付方式") ? "self" : "csv";

  const cTime = col(/交易时间|创建时间|付款时间|^日期$/);
  const cIO = col(/收\/支|^收支$/);
  const cAmt = col(/金额/);
  const cWho = col(/交易对方|对方/);
  const cGoods = col(/商品|说明|备注/);
  const cKind = col(/交易分类|交易类型|^分类$/);
  const cPay = col(/支付方式|收\/付款方式|付款方式/);
  const cStatus = col(/交易状态|当前状态|状态/);

  const items = [];
  let skipped = 0;
  for (const r of rows.slice(hi + 1)) {
    if (r.length < 3 || !r[cAmt]) continue;
    const io = r[cIO] || "";
    const status = cStatus >= 0 ? r[cStatus] || "" : "";
    // 不计收支（如转入零钱通、余额宝）、已退款全额、关闭的交易跳过
    if (!/支|收/.test(io) || /不计/.test(io) || /关闭|失败|已全额退款|对方已退还/.test(status)) { skipped++; continue; }
    const amt = Math.round(parseFloat(String(r[cAmt]).replace(/[¥￥,\s]/g, "")) * 100);
    const m = String(r[cTime] || "").match(/(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})/);
    if (!amt || !m) { skipped++; continue; }
    const type = /收/.test(io) ? "in" : "out";
    const who = cWho >= 0 ? r[cWho] : "";
    const goods = cGoods >= 0 ? r[cGoods] : "";
    const kind = cKind >= 0 ? r[cKind] : "";
    let cat;
    if (source === "self") cat = [...CATS[type]].find((c) => c.name === kind)?.id || guessCat(goods, type);
    else cat = guessCat(`${kind} ${who} ${goods}`, type);
    const payRaw = cPay >= 0 ? r[cPay] : "";
    const pay = source === "wx" ? (/信用卡/.test(payRaw) ? "信用卡" : /银行|储蓄/.test(payRaw) ? "银行卡" : "微信")
      : source === "ali" ? (/信用卡|花呗/.test(payRaw) ? "信用卡" : /银行|储蓄/.test(payRaw) ? "银行卡" : "支付宝")
      : PAYS.includes(payRaw) ? payRaw : "";
    const note = [who && who !== "/" ? who : "", goods && goods !== "/" ? goods : ""].filter(Boolean).join(" · ").slice(0, 60);
    items.push({ type, amt, date: `${m[1]}-${pad(m[2])}-${pad(m[3])}`, cat, note, pay, src: source });
  }
  return { source, items, skipped };
}

/** 去重键：同一天、同金额、同收支、同备注视为重复 */
const dupKey = (r) => `${r.date}|${r.type}|${r.amt}|${(r.note || "").slice(0, 20)}`;
