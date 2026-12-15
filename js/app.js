// 小账本 · 界面与交互
const APP_VERSION = "1.2.0";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const main = $("#main");
const S = db.settings;
const h = escH;

const IC = {
  left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
};

/* ============ 金额格式 ============ */
function fmt(cents, { sign = false } = {}) {
  const v = Math.abs(cents) / 100;
  const s = v.toLocaleString("zh-CN", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return `${sign ? (cents < 0 ? "-" : "+") : cents < 0 ? "-" : ""}${S.currency}${s}`;
}
function fmtShort(cents) {
  const v = cents / 100;
  if (Math.abs(v) >= 1e4) return `${S.currency}${(v / 1e4).toFixed(v >= 1e5 ? 0 : 1)}万`;
  if (Math.abs(v) >= 1e3) return `${S.currency}${(v / 1e3).toFixed(1)}k`;
  return `${S.currency}${Math.round(v)}`;
}
/** 解析金额输入，支持 12+8.5-3 这样的简单算式；返回「分」，非法返回 NaN */
function evalAmount(str) {
  const s = String(str).replace(/[，,\s]/g, "").replace(/[＋]/g, "+").replace(/[－—]/g, "-");
  if (!s || !/^[0-9.+-]+$/.test(s)) return NaN;
  const parts = s.match(/[+-]?[0-9]*\.?[0-9]+/g);
  if (!parts || parts.join("") !== s.replace(/^\+/, "")) return NaN;
  const v = parts.reduce((a, p) => a + parseFloat(p), 0);
  return Number.isFinite(v) ? Math.round(v * 100) : NaN;
}

/* ============ 主题 ============ */
const mq = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const t = S.theme === "system" ? (mq.matches ? "dark" : "light") : S.theme;
  document.documentElement.dataset.theme = t;
  $('meta[name="theme-color"]').content = t === "dark" ? "#0a0f0e" : "#eefaf5";
}
mq.addEventListener?.("change", () => S.theme === "system" && applyTheme());
$("#themeBtn").addEventListener("click", () => {
  S.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  saveDB(); applyTheme();
  if (view === "settings") renderSettings();
});
applyTheme();

/* ============ Toast（可带「撤销」） ============ */
let toastTimer;
function toast(msg, action) {
  const el = $("#toast");
  el.innerHTML = `<span>${h(msg)}</span>${action ? `<button type="button">${h(action.label)}</button>` : ""}`;
  if (action) el.querySelector("button").onclick = () => { action.fn(); el.classList.remove("show"); };
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), action ? 5000 : 2200);
}

/* ============ 路由 ============ */
let view = "home";
const VIEWS = { home: renderHome, stats: renderStats, import: renderImport, settings: renderSettings };
function go(v) { location.hash = v; }
function route() {
  const v = location.hash.slice(1);
  view = VIEWS[v] ? v : "home";
  $$(".tab[data-view]").forEach((t) => (t.dataset.view === view ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
  VIEWS[view]();
  window.scrollTo({ top: 0 });
}
$$(".tab[data-view]").forEach((t) => t.addEventListener("click", () => go(t.dataset.view)));
addEventListener("hashchange", route);
$("#fab").addEventListener("click", () => openSheet());
const rerender = () => VIEWS[view]();

/* ============ 通用片段 ============ */
const catOf = (r) => CAT_MAP.get(r.cat) || CAT_MAP.get(r.type === "in" ? "other_in" : "other");
const icoHTML = (c) => `<span class="ico" style="--c:${c.color}" aria-hidden="true">${c.icon}</span>`;
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];
function dayTitle(s) {
  const t = today();
  if (s === t) return "今天";
  if (s === addDays(t, -1)) return "昨天";
  const d = parseYmd(s);
  const sameYear = s.slice(0, 4) === t.slice(0, 4);
  return `${sameYear ? "" : d.getFullYear() + "年"}${d.getMonth() + 1}月${d.getDate()}日 周${WEEK[d.getDay()]}`;
}
function recHTML(r) {
  const c = catOf(r);
  return `<button class="rec" data-id="${h(r.id)}">
    ${icoHTML(c)}
    <div class="mid"><div class="t">${h(c.name)}${r.pay ? `<span class="tag">${h(r.pay)}</span>` : ""}</div><div class="n">${h(r.note || "无备注")}</div></div>
    <div class="a num ${r.type}">${r.type === "out" ? "-" : "+"}${fmt(r.amt)}</div>
  </button>`;
}
function dayGroupsHTML(list, limitDays = Infinity) {
  const groups = new Map();
  for (const r of [...list].sort((a, b) => (a.date === b.date ? b.ts - a.ts : a.date < b.date ? 1 : -1))) {
    if (!groups.has(r.date)) groups.set(r.date, []);
    groups.get(r.date).push(r);
  }
  const days = [...groups.entries()];
  const html = days.slice(0, limitDays).map(([d, rs]) => {
    const o = sumOf(rs, "out"), i = sumOf(rs, "in");
    return `<div class="day"><div class="day-head"><b>${dayTitle(d)}</b><span class="num">${o ? `支 ${fmt(o)}` : ""}${o && i ? " · " : ""}${i ? `收 ${fmt(i)}` : ""}</span></div><div class="day-body">${rs.map(recHTML).join("")}</div></div>`;
  }).join("");
  return { html, more: days.length > limitDays };
}
function bindRecs(root) {
  $$(".rec", root).forEach((b) => b.addEventListener("click", () => openSheet(db.records.find((r) => r.id === b.dataset.id))));
}

/* ============ 明细页 ============ */
const hs = { anchor: today(), q: "", cat: "", limit: 20 };

function renderHome() {
  const rg = periodRange("month", hs.anchor);
  const isCur = rg.start <= today() && today() <= rg.end;
  const { list, out, in: inc } = summarize(rg);
  let budgetHTML = "";
  if (S.budget > 0 && isCur) {
    const pct = Math.min(100, (out / S.budget) * 100);
    const left = S.budget - out;
    const daysLeft = (parseYmd(rg.end) - parseYmd(today())) / 864e5 + 1;
    budgetHTML = `<div class="budget"><div class="bar"><i class="${left < 0 ? "over" : ""}" style="width:${pct}%"></i></div>
      <div class="txt"><span>预算 ${fmt(S.budget)} · 已用 ${Math.round((out / S.budget) * 100)}%</span><span>${left >= 0 ? `剩 ${fmt(left)} · 日均可花 ${fmt(Math.floor(left / daysLeft))}` : `已超支 ${fmt(-left)}`}</span></div></div>`;
  }
  const usedCats = [...new Set(list.map((r) => r.cat))].map((id) => CAT_MAP.get(id)).filter(Boolean);

  main.innerHTML = `
  <section class="view">
    <div class="hero">
      <div class="hero-top">
        <button class="nav" id="prevM" aria-label="上个月">${IC.left}</button>
        <span class="lbl">${rg.label}</span>
        <button class="nav" id="nextM" aria-label="下个月" ${isCur ? "disabled" : ""}>${IC.right}</button>
      </div>
      <div class="big-lbl">${isCur ? "本月" : ""}支出</div>
      <div class="big num"><small>${S.currency}</small>${(out / 100).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
      <div class="row">
        <div><span>收入</span><b class="num">${fmt(inc)}</b></div>
        <div><span>结余</span><b class="num">${fmt(inc - out)}</b></div>
        <div><span>笔数</span><b class="num">${list.length}</b></div>
      </div>
      ${budgetHTML}
    </div>

    <div class="toolbar" style="margin-top:16px">
      <label class="search">${IC.search}<span class="sr-only">搜索</span><input id="q" type="search" placeholder="搜索备注、分类、金额…" value="${h(hs.q)}" /></label>
    </div>
    ${usedCats.length > 1 ? `<div class="chips" role="group" aria-label="按分类筛选">
      <button class="chip" data-cat="" aria-pressed="${!hs.cat}">全部</button>
      ${usedCats.map((c) => `<button class="chip" data-cat="${c.id}" aria-pressed="${hs.cat === c.id}">${c.icon} ${h(c.name)}</button>`).join("")}
    </div>` : ""}
    <div id="dayList"></div>
  </section>`;

  // 只刷新列表部分，避免打断中文输入法
  const drawList = () => {
    const q = hs.q.trim().toLowerCase();
    const filtered = list.filter((r) => (!hs.cat || r.cat === hs.cat) && (!q || (r.note || "").toLowerCase().includes(q) || catOf(r).name.includes(q) || (r.pay || "").includes(q) || (r.amt / 100).toString().includes(q)));
    const g = dayGroupsHTML(filtered, hs.limit);
    const el = $("#dayList");
    el.innerHTML = (g.html || `<div class="empty"><span class="emo">🧾</span>${list.length ? "没有匹配的记录" : `${rg.label}还没有记账<br>点「＋」记下第一笔吧`}</div>`) +
      (g.more ? `<div class="more"><button class="btn ghost sm" id="moreBtn">显示更多</button></div>` : "");
    $("#moreBtn")?.addEventListener("click", () => { hs.limit += 20; drawList(); });
    bindRecs(el);
  };
  drawList();

  $("#prevM").onclick = () => { hs.anchor = shiftAnchor("month", hs.anchor, -1); hs.limit = 20; renderHome(); };
  $("#nextM").onclick = () => { hs.anchor = shiftAnchor("month", hs.anchor, 1); hs.limit = 20; renderHome(); };
  $("#q").addEventListener("input", (e) => { hs.q = e.target.value; hs.limit = 20; drawList(); });
  $$("[data-cat]", main).forEach((b) => (b.onclick = () => {
    hs.cat = b.dataset.cat;
    $$("[data-cat]", main).forEach((x) => x.setAttribute("aria-pressed", x === b));
    drawList();
  }));
}

/* ============ 统计页 ============ */
const ss = { kind: "month", anchor: today(), type: "out" };

function renderStats() {
  const rg = periodRange(ss.kind, ss.anchor);
  const { list } = summarize(rg);
  const total = sumOf(list, ss.type);
  const isCur = ss.kind === "all" || (rg.start <= today() && today() <= rg.end);
  // 日均：当前周期只算到今天
  const endForAvg = isCur && ss.kind !== "all" ? today() : rg.end;
  const days = Math.max(1, Math.round((parseYmd(endForAvg) - parseYmd(rg.start)) / 864e5) + 1);
  let cmp = "";
  if (ss.kind !== "all") {
    const prg = periodRange(ss.kind, shiftAnchor(ss.kind, ss.anchor, -1));
    const prev = sumOf(summarize(prg).list, ss.type);
    if (prev > 0) {
      const d = (total - prev) / prev;
      const word = { week: "上周", month: "上月", year: "去年" }[ss.kind];
      cmp = `<div class="d ${d > 0 ? (ss.type === "out" ? "up" : "down") : ss.type === "out" ? "down" : "up"}">${d >= 0 ? "↑" : "↓"} ${Math.abs(d * 100).toFixed(0)}% 较${word}</div>`;
    }
  }
  const cats = byCategory(list, ss.type);
  const TOP = 7;
  const donutData = cats.slice(0, TOP).map((x) => ({ label: x.cat.name, value: x.amt, color: x.cat.color }));
  if (cats.length > TOP) donutData.push({ label: "其他", value: cats.slice(TOP).reduce((s, x) => s + x.amt, 0), color: "#cbd5e1" });
  const buckets = byTime(list, ss.type, rg);
  const nowKey = ss.kind === "year" ? today().slice(0, 7) : ss.kind === "all" ? today().slice(0, 4) : today();
  const biggest = list.filter((r) => r.type === ss.type).sort((a, b) => b.amt - a.amt).slice(0, 5);
  const word = ss.type === "out" ? "支出" : "收入";
  const color = ss.type === "out" ? "var(--out)" : "var(--in)";
  const unitWord = rg.unit === "day" ? "每日" : rg.unit === "month" ? "每月" : "每年";
  const other = sumOf(list, ss.type === "out" ? "in" : "out");

  main.innerHTML = `
  <section class="view">
    <div class="stat-top">
      <div class="seg" role="group" aria-label="统计周期">
        ${[["week", "周"], ["month", "月"], ["year", "年"], ["all", "全部"]].map(([k, l]) => `<button data-kind="${k}" aria-pressed="${ss.kind === k}">${l}</button>`).join("")}
      </div>
      <div class="seg type" role="group" aria-label="收支类型">
        <button data-type="out" aria-pressed="${ss.type === "out"}">支出</button><button data-type="in" aria-pressed="${ss.type === "in"}">收入</button>
      </div>
      ${ss.kind !== "all" ? `<div class="period-nav"><button id="pp" aria-label="上一个">${IC.left}</button><span class="lbl">${rg.label}</span><button id="np" aria-label="下一个" ${isCur ? "disabled" : ""}>${IC.right}</button></div>` : ""}
    </div>

    <div class="grid">
      <div class="kpi"><div class="k">总${word}</div><div class="v num ${ss.type}">${fmt(total)}</div>${cmp}</div>
      <div class="kpi"><div class="k">日均${word}</div><div class="v num">${fmt(Math.round(total / days))}</div><div class="d muted">按 ${days} 天计算</div></div>
      <div class="kpi"><div class="k">笔数</div><div class="v num">${list.filter((r) => r.type === ss.type).length}</div></div>
      <div class="kpi"><div class="k">${ss.type === "out" ? "收入" : "支出"} / 结余</div><div class="v num">${fmt(other)}</div><div class="d muted">结余 ${fmt(ss.type === "out" ? other - total : total - other)}</div></div>
    </div>

    ${total === 0
      ? `<div class="panel"><div class="empty"><span class="emo">📊</span>${rg.label}没有${word}记录</div></div>`
      : `<div class="cols">
          <div class="panel">
            <h2>分类占比 <span class="sub">${cats.length} 个分类</span></h2>
            <div class="donut-wrap">
              ${donutSVG(donutData, { center: fmtShort(total), sub: `总${word}` })}
              <ul class="legend">${donutData.map((d) => `<li><i style="background:${d.color}"></i><span class="nm">${h(d.label)}</span><span class="pc">${((d.value / total) * 100).toFixed(1)}%</span><span class="am num">${fmt(d.value)}</span></li>`).join("")}</ul>
            </div>
          </div>
          <div class="panel">
            <h2>${unitWord}${word} <span class="sub">虚线为平均值</span></h2>
            ${barsHTML(buckets, { fmt: fmtShort, highlight: nowKey, color })}
            <div class="bar-tip" id="barTip">点击柱子查看详情</div>
          </div>
        </div>

        <div class="cols">
          <div class="panel">
            <h2>分类排行 <span class="sub">点击查看明细</span></h2>
            <div class="rank">${cats.map((x) => `<button data-rank="${x.cat.id}">${icoHTML(x.cat)}<div class="mid"><div class="line"><b>${h(x.cat.name)} <span class="muted" style="font-weight:500;font-size:12.5px">${x.n} 笔 · ${(x.pct * 100).toFixed(1)}%</span></b><span class="num">${fmt(x.amt)}</span></div><div class="pbar"><i style="width:${(x.amt / cats[0].amt) * 100}%;--c:${x.cat.color}"></i></div></div></button>`).join("")}</div>
          </div>
          <div class="panel">
            <h2>单笔最大</h2>
            <div class="day-body" style="box-shadow:none">${biggest.map(recHTML).join("")}</div>
          </div>
        </div>`}
  </section>`;

  $$("[data-kind]", main).forEach((b) => (b.onclick = () => { ss.kind = b.dataset.kind; ss.anchor = today(); renderStats(); }));
  $$("[data-type]", main).forEach((b) => (b.onclick = () => { ss.type = b.dataset.type; renderStats(); }));
  $("#pp")?.addEventListener("click", () => { ss.anchor = shiftAnchor(ss.kind, ss.anchor, -1); renderStats(); });
  $("#np")?.addEventListener("click", () => { ss.anchor = shiftAnchor(ss.kind, ss.anchor, 1); renderStats(); });
  $$(".bar", main).forEach((b) =>
    b.addEventListener("click", () => {
      const k = b.dataset.key;
      const bk = buckets.find((x) => x.key === k);
      const label = rg.unit === "day" ? dayTitle(k) : rg.unit === "month" ? `${+k.slice(5)}月` : `${k}年`;
      $("#barTip").innerHTML = `${h(label)}：<b class="num">${fmt(bk.amt)}</b>`;
    })
  );
  $$("[data-rank]", main).forEach((b) =>
    b.addEventListener("click", () => {
      const c = CAT_MAP.get(b.dataset.rank);
      openListSheet(`${c.icon} ${c.name} · ${rg.label}`, list.filter((r) => r.type === ss.type && r.cat === c.id));
    })
  );
  bindRecs(main);
}

/* ============ 弹层：记一笔 / 编辑 ============ */
const sheet = $("#sheet"), sheetBg = $("#sheetBg");
let lastFocus = null;
function showSheet(html) {
  lastFocus = document.activeElement;
  sheet.innerHTML = `<div class="grab"></div>${html}`;
  sheet.hidden = false;
  sheetBg.hidden = false;
  document.body.style.overflow = "hidden";
}
function closeSheet() {
  sheet.hidden = true;
  sheetBg.hidden = true;
  sheet.innerHTML = "";
  document.body.style.overflow = "";
  lastFocus?.focus?.();
}
sheetBg.addEventListener("click", closeSheet);
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !sheet.hidden) closeSheet();
  // 非输入状态下按 N 快速记一笔
  if ((e.key === "n" || e.key === "N") && sheet.hidden && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); openSheet(); }
});

function openSheet(rec) {
  const editing = !!rec;
  const st = {
    type: rec?.type || "out",
    cat: rec?.cat || null,
    pay: rec?.pay ?? S.lastPay ?? "",
  };
  const draw = () => {
    const cats = CATS[st.type];
    if (!st.cat || !cats.some((c) => c.id === st.cat)) st.cat = cats[0].id;
    $("#catGrid").innerHTML = cats.map((c) => `<button type="button" class="cat" style="--c:${c.color}" data-c="${c.id}" aria-pressed="${st.cat === c.id}">${icoHTML(c)}<span>${h(c.name)}</span></button>`).join("");
    $$("#catGrid .cat").forEach((b) => (b.onclick = () => { st.cat = b.dataset.c; $$("#catGrid .cat").forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
    $(".amt-box").className = `amt-box ${st.type}`;
    $$("[data-st]", sheet).forEach((b) => b.setAttribute("aria-pressed", b.dataset.st === st.type));
  };

  showSheet(`
    <div class="sheet-head">
      <h2 id="sheetTitle">${editing ? "编辑记录" : "记一笔"}</h2>
      <div class="seg type" role="group" aria-label="收支类型"><button type="button" data-st="out" data-type="out">支出</button><button type="button" data-st="in" data-type="in">收入</button></div>
      <button class="icon-btn" id="closeSheet" aria-label="关闭">${IC.close}</button>
    </div>
    <form id="recForm" autocomplete="off">
      <label class="amt-box"><span class="cur">${h(S.currency)}</span>
        <span class="sr-only">金额</span>
        <input id="amt" inputmode="decimal" enterkeyhint="done" placeholder="0.00" value="${rec ? (rec.amt / 100).toString() : ""}" aria-describedby="calcHint" />
        <span class="calc" id="calcHint">可输入 12+8</span>
      </label>
      <div class="cat-grid" id="catGrid" role="group" aria-label="分类"></div>
      <div class="form-row">
        <label class="field"><span>日期</span><input class="input" type="date" id="date" value="${h(rec?.date || today())}" max="2099-12-31" required /></label>
        <label class="field"><span>备注</span><input class="input" id="note" maxlength="100" placeholder="买了什么 / 在哪里" value="${h(rec?.note || "")}" /></label>
      </div>
      <div class="field"><span>支付方式</span>
        <div class="pays chips" role="group" aria-label="支付方式">${PAYS.map((p) => `<button type="button" class="chip" data-pay="${p}" aria-pressed="${st.pay === p}">${p}</button>`).join("")}</div>
      </div>
      <div class="sheet-actions">
        ${editing ? `<button type="button" class="btn danger" id="delBtn">删除</button>` : `<button type="button" class="btn ghost" id="againBtn">保存并再记</button>`}
        <button type="submit" class="btn primary">${editing ? "保存修改" : "保存"}</button>
      </div>
    </form>`);
  draw();

  const amtIn = $("#amt");
  const hint = $("#calcHint");
  amtIn.addEventListener("input", () => {
    const v = amtIn.value;
    if (/[+-]/.test(v.replace(/^-/, ""))) { const c = evalAmount(v); hint.textContent = Number.isFinite(c) ? `= ${fmt(c)}` : "算式有误"; }
    else hint.textContent = "可输入 12+8";
  });
  setTimeout(() => amtIn.focus(), 60);

  $$("[data-st]", sheet).forEach((b) => (b.onclick = () => { st.type = b.dataset.st; st.cat = null; draw(); }));
  $$("[data-pay]", sheet).forEach((b) => (b.onclick = () => {
    st.pay = st.pay === b.dataset.pay ? "" : b.dataset.pay;
    $$("[data-pay]", sheet).forEach((x) => x.setAttribute("aria-pressed", x.dataset.pay === st.pay));
  }));
  // 输入备注时自动推荐分类（只在用户还没手动选过分类的新记录上）
  let catTouched = editing;
  $("#catGrid").addEventListener("click", () => (catTouched = true));
  $("#note").addEventListener("input", (e) => {
    if (catTouched) return;
    const g = guessCat(e.target.value, st.type);
    if (!g.startsWith("other")) { st.cat = g; draw(); }
  });
  $("#closeSheet").onclick = closeSheet;

  const submit = (again) => {
    const amt = evalAmount(amtIn.value);
    if (!Number.isFinite(amt) || amt <= 0) { amtIn.focus(); toast("请输入正确的金额"); return; }
    if (amt > 1e11) { toast("金额太大了"); return; }
    const date = $("#date").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast("请选择日期"); return; }
    const data = { type: st.type, amt, cat: st.cat, date, note: $("#note").value.trim(), pay: st.pay };
    if (st.pay) S.lastPay = st.pay;
    if (editing) { updateRecord(rec.id, data); toast("已保存"); closeSheet(); }
    else {
      addRecord(data);
      if (again) { amtIn.value = ""; $("#note").value = ""; hint.textContent = "可输入 12+8"; catTouched = false; amtIn.focus(); toast(`已记录 ${fmt(amt)}，继续下一笔`); }
      else { toast(`已记录 ${st.type === "out" ? "支出" : "收入"} ${fmt(amt)}`); closeSheet(); }
    }
    if (!again && !editing && parseYmd(date).getMonth() !== parseYmd(hs.anchor).getMonth()) hs.anchor = date;
    rerender();
  };
  $("#recForm").addEventListener("submit", (e) => { e.preventDefault(); submit(false); });
  $("#againBtn")?.addEventListener("click", () => submit(true));
  $("#delBtn")?.addEventListener("click", () => {
    const r = deleteRecord(rec.id);
    closeSheet();
    rerender();
    toast("已删除", { label: "撤销", fn: () => { db.records.push(r); saveDB(); rerender(); } });
  });
}

function openListSheet(title, list) {
  const total = list.reduce((s, r) => s + r.amt, 0);
  showSheet(`<div class="sheet-head"><h2 id="sheetTitle">${h(title)}</h2><button class="icon-btn" id="closeSheet" aria-label="关闭">${IC.close}</button></div>
    <p class="muted" style="margin:0 0 6px">${list.length} 笔，共 <b class="num">${fmt(total)}</b></p>
    ${dayGroupsHTML(list).html}`);
  $("#closeSheet").onclick = closeSheet;
  $$(".rec", sheet).forEach((b) => b.addEventListener("click", () => { const r = db.records.find((x) => x.id === b.dataset.id); closeSheet(); openSheet(r); }));
}

/* ============ 导入页 ============ */
let pending = []; // 待确认的识别结果

function renderImport() {
  main.innerHTML = `
  <section class="view">
    <div class="cols">
      <div class="panel">
        <h2>✨ 智能识别文字</h2>
        <p class="help" style="margin-top:0">把银行短信、微信/支付宝支付通知粘贴进来，可以一次贴多条。会自动识别金额、日期、商户、收支和分类。</p>
        <label class="sr-only" for="pasteIn">粘贴文字</label>
        <textarea class="input" id="pasteIn" placeholder="例如：【招商银行】您账户1234于11月28日12:30在美团支付消费人民币35.80元"></textarea>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn primary sm" id="parseBtn">识别</button>
          <button class="btn ghost sm" id="pasteBtn">从剪贴板粘贴</button>
          <button class="btn ghost sm" id="demoBtn">试试示例</button>
        </div>
        <p class="help muted" style="margin-bottom:0">📷 截图怎么办？iPhone 长按图片里的文字（实况文本）、安卓用相册或微信的「提取文字」，复制后贴到这里即可。</p>
      </div>
      <div class="panel">
        <h2>📄 导入微信 / 支付宝账单</h2>
        <div class="help">
          <b>微信：</b>我 → 服务 → 钱包 → 账单 → 右上角「…」→ 下载账单 → 用于个人对账，发到邮箱后解压得到 CSV。
          <br><b>支付宝：</b>我的 → 账单 → 右上角「…」→ 开具交易流水证明 → 用于个人对账，邮件里解压得到 CSV。
          <br><span class="muted">如果拿到的是 Excel（.xlsx），用 Excel / WPS 打开后「另存为 CSV」再导入。也支持本应用导出的 CSV。</span>
        </div>
        <label class="btn primary sm" style="margin-top:12px" for="billFile" tabindex="0">选择 CSV 文件</label>
        <input type="file" id="billFile" accept=".csv,text/csv" hidden />
        <p class="help muted" style="margin-bottom:0">自动去重、跳过「不计收支」和已退款的交易，导入前可以逐条确认和改分类。</p>
      </div>
    </div>
    <div class="panel" id="pvPanel" ${pending.length ? "" : "hidden"}></div>
  </section>`;

  $("#parseBtn").onclick = () => {
    const items = parseText($("#pasteIn").value);
    if (!items.length) return toast("没识别到金额，换一段文字试试");
    setPending(items, "文字识别");
  };
  $("#pasteBtn").onclick = async () => {
    try { $("#pasteIn").value = await navigator.clipboard.readText(); $("#parseBtn").click(); }
    catch { toast("浏览器不允许读取剪贴板，请长按输入框手动粘贴"); }
  };
  $("#demoBtn").onclick = () => {
    const y = addDays(today(), -1).slice(5).split("-").map(Number);
    $("#pasteIn").value = `【招商银行】您账户1234于${y[0]}月${y[1]}日12:30在美团支付消费人民币35.80元，可用余额8,520.33元。\n\n微信支付：你已成功向 滴滴出行 付款 ¥23.50\n\n【工商银行】您尾号6789卡${y[0]}月${y[1]}日09:00工资收入8,000.00元，余额12,345.67元。\n\n支付宝：瑞幸咖啡 消费 ¥9.90`;
    $("#parseBtn").click();
  };
  const fileLbl = $('label[for="billFile"]');
  fileLbl.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), $("#billFile").click()));
  $("#billFile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return toast("文件太大（超过 20MB）");
    if (/\.xlsx?$/i.test(f.name)) return toast("这是 Excel 文件，请先另存为 CSV 再导入");
    try {
      const { source, items, skipped } = parseBill(await readFileText(f));
      if (!items.length) return toast("文件里没有可导入的收支记录");
      const name = { wx: "微信账单", ali: "支付宝账单", self: "小账本导出", csv: "CSV 账单" }[source];
      setPending(items, `${name}，已跳过 ${skipped} 条不计收支/退款/关闭的交易`);
    } catch (err) { toast("解析失败：" + err.message); }
  });
  if (pending.length) drawPending();
}

let pendingTitle = "";
function setPending(items, title) {
  const keys = new Set(db.records.map(dupKey));
  pending = items.map((r, i) => ({ ...r, _i: i, _dup: keys.has(dupKey(r)), _on: !keys.has(dupKey(r)) }));
  pendingTitle = title;
  drawPending();
  $("#pvPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function drawPending() {
  const p = $("#pvPanel");
  p.hidden = false;
  const on = pending.filter((r) => r._on);
  const out = sumOf(on, "out"), inc = sumOf(on, "in");
  const SHOW = 300;
  p.innerHTML = `<h2>确认导入 <span class="sub">${h(pendingTitle)}</span></h2>
    <p class="muted" style="margin:0 0 4px">共识别 ${pending.length} 条，已勾选 ${on.length} 条（支出 ${fmt(out)} · 收入 ${fmt(inc)}）${pending.some((r) => r._dup) ? "；标「重复」的默认不导入" : ""}</p>
    <div class="btn-row"><button class="btn sm ghost" id="allOn">全选</button><button class="btn sm ghost" id="allOff">全不选</button></div>
    <div class="preview">${pending.slice(0, SHOW).map((r) => {
      const c = catOf(r);
      return `<div class="pv" data-i="${r._i}">
        <input type="checkbox" ${r._on ? "checked" : ""} aria-label="导入这条" />
        ${icoHTML(c)}
        <div class="info"><div><b class="num ${r.type}">${r.type === "out" ? "-" : "+"}${fmt(r.amt)}</b> <span class="muted" style="font-size:12.5px">${h(r.date)}${r.pay ? " · " + h(r.pay) : ""}</span> ${r._dup ? '<span class="dup">重复</span>' : ""}</div><div class="n">${h(r.note || "")}</div></div>
        <select aria-label="分类">${CATS[r.type].map((x) => `<option value="${x.id}" ${x.id === r.cat ? "selected" : ""}>${x.icon} ${h(x.name)}</option>`).join("")}</select>
      </div>`;
    }).join("")}</div>
    ${pending.length > SHOW ? `<p class="muted">仅预览前 ${SHOW} 条，其余 ${pending.length - SHOW} 条按勾选状态一起导入。</p>` : ""}
    <div class="sheet-actions"><button class="btn ghost" id="cancelPv">取消</button><button class="btn primary" id="savePv">导入 ${on.length} 条</button></div>`;

  $$(".pv", p).forEach((row) => {
    const r = pending.find((x) => x._i === +row.dataset.i);
    row.querySelector("input").onchange = (e) => { r._on = e.target.checked; drawPending(); };
    row.querySelector("select").onchange = (e) => { r.cat = e.target.value; drawPending(); };
  });
  $("#allOn").onclick = () => { pending.forEach((r) => (r._on = true)); drawPending(); };
  $("#allOff").onclick = () => { pending.forEach((r) => (r._on = false)); drawPending(); };
  $("#cancelPv").onclick = () => { pending = []; p.hidden = true; };
  $("#savePv").onclick = () => {
    const list = pending.filter((r) => r._on);
    if (!list.length) return toast("没有勾选任何记录");
    for (const { _i, _dup, _on, ...r } of list) db.records.push({ id: uid(), ts: Date.now(), ...r });
    saveDB();
    pending = [];
    toast(`已导入 ${list.length} 条记录`);
    hs.anchor = list.map((r) => r.date).sort().pop();
    go("home");
  };
}

/* ============ 设置页 ============ */
let installEvt = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; if (view === "settings") renderSettings(); });

function renderSettings() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const custom = S.customCats || [];
  main.innerHTML = `
  <section class="view">
    <div class="panel">
      <h2>外观</h2>
      <div class="set-row"><div class="lbl"><b>主题</b><span>右上角按钮也能快速切换</span></div>
        <div class="seg">${[["light", "浅色"], ["dark", "深色"], ["system", "跟随系统"]].map(([v, l]) => `<button data-th="${v}" aria-pressed="${S.theme === v}">${l}</button>`).join("")}</div></div>
    </div>
    <div class="panel">
      <h2>记账偏好</h2>
      <div class="set-row"><div class="lbl"><b>每月预算</b><span>填 0 表示不设预算；首页会显示进度和日均可花</span></div>
        <div style="display:flex;gap:8px"><input class="input num" id="budget" inputmode="decimal" style="width:140px" value="${S.budget ? S.budget / 100 : ""}" placeholder="例如 5000" /><button class="btn sm primary" id="saveBudget">保存</button></div></div>
      <div class="set-row"><div class="lbl"><b>每周从哪天开始</b><span>影响「周」统计</span></div>
        <div class="seg">${[[1, "周一"], [0, "周日"]].map(([v, l]) => `<button data-ws="${v}" aria-pressed="${S.weekStart === v}">${l}</button>`).join("")}</div></div>
      <div class="set-row"><div class="lbl"><b>货币符号</b></div>
        <div class="seg">${["¥", "$", "€", "£", "HK$"].map((v) => `<button data-cur="${h(v)}" aria-pressed="${S.currency === v}">${h(v)}</button>`).join("")}</div></div>
    </div>
    <div class="panel">
      <h2>自定义分类</h2>
      <form id="catForm" class="form-row" style="grid-template-columns:auto 70px 1fr auto;align-items:end">
        <div class="seg type"><button type="button" data-ct="out" data-type="out" aria-pressed="true">支出</button><button type="button" data-ct="in" data-type="in" aria-pressed="false">收入</button></div>
        <label class="field"><span>图标</span><input class="input" id="cIcon" maxlength="4" placeholder="🎸" style="text-align:center" /></label>
        <label class="field"><span>名称</span><input class="input" id="cName" maxlength="8" placeholder="例如 乐器" required /></label>
        <button class="btn primary sm" style="height:44px">添加</button>
      </form>
      ${custom.length ? `<div class="cat-chips">${custom.map((c) => `<span>${h(c.icon)} ${h(c.name)} <small class="muted">${c.type === "in" ? "收入" : "支出"}</small><button data-delcat="${h(c.id)}" aria-label="删除 ${h(c.name)}">×</button></span>`).join("")}</div>` : `<p class="muted" style="margin:6px 0 0;font-size:13px">内置 ${CATS.out.length} 个支出分类、${CATS.in.length} 个收入分类，不够用可以在这里加。</p>`}
    </div>
    ${syncPanelHTML()}
    <div class="panel">
      <h2>数据</h2>
      <div class="set-row"><div class="lbl"><b>备份</b><span>共 ${db.records.length} 条记录，${Sync.account() ? "已开启同步，WebDAV 上也有一份" : "只保存在这台设备的浏览器里"}</span></div>
        <div class="btn-row"><button class="btn sm ghost" id="expJson">导出备份 JSON</button><button class="btn sm ghost" id="expCsv">导出 Excel 可读的 CSV</button></div></div>
      <div class="set-row"><div class="lbl"><b>恢复</b><span>导入之前导出的 JSON，和现有记录合并（自动去重）</span></div>
        <label class="btn sm ghost" for="impJson" tabindex="0">导入备份</label><input type="file" id="impJson" accept=".json,application/json" hidden /></div>
      <div class="set-row"><div class="lbl"><b>持久化存储</b><span id="persistState">检查中…</span></div>
        <button class="btn sm ghost" id="persistBtn" hidden>申请</button></div>
      <div class="set-row"><div class="lbl"><b>清空所有记录</b><span>不可恢复，建议先导出备份${Sync.account() ? "；已开启同步，其他设备上的记录也会被清空" : ""}</span></div>
        <button class="btn sm danger" id="clearAll">清空</button></div>
    </div>
    <div class="panel">
      <h2>安装到桌面</h2>
      <div class="help">${standalone ? "✓ 已经以应用模式运行，断网也能记账。"
        : installEvt ? `安装后从桌面直接打开，离线也能用。<br><button class="btn primary sm" id="install" style="margin-top:8px">安装应用</button>`
        : "iPhone：Safari → 分享 →「添加到主屏幕」。<br>Android / 电脑：Chrome、Edge 地址栏右侧的安装图标，或菜单里的「安装应用」。"}</div>
    </div>
    <div class="panel"><h2>关于</h2><div class="help">小账本 v${APP_VERSION} · 不需要注册，数据默认只在你的设备上；开启同步后会另存一份到你自己的 WebDAV。<br>快捷键：N 记一笔，Esc 关闭弹窗。</div></div>
  </section>`;

  $$("[data-th]", main).forEach((b) => (b.onclick = () => { S.theme = b.dataset.th; saveDB(); applyTheme(); renderSettings(); }));
  $$("[data-ws]", main).forEach((b) => (b.onclick = () => { S.weekStart = +b.dataset.ws; saveDB(); renderSettings(); }));
  $$("[data-cur]", main).forEach((b) => (b.onclick = () => { S.currency = b.dataset.cur; saveDB(); renderSettings(); }));
  $("#saveBudget").onclick = () => {
    const v = $("#budget").value.trim();
    const c = v ? evalAmount(v) : 0;
    if (!Number.isFinite(c) || c < 0) return toast("请输入正确的金额");
    S.budget = c; saveDB(); toast(c ? `每月预算 ${fmt(c)}` : "已取消预算");
  };
  let ctype = "out";
  $$("[data-ct]", main).forEach((b) => (b.onclick = () => { ctype = b.dataset.ct; $$("[data-ct]", main).forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
  $("#catForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#cName").value.trim();
    if (!name) return;
    if (CATS[ctype].some((c) => c.name === name)) return toast("已经有这个分类了");
    const palette = ["#f97316", "#0ea5e9", "#a855f7", "#22c55e", "#ec4899", "#eab308", "#14b8a6", "#6366f1"];
    (S.customCats ||= []).push({ id: "c_" + uid(), type: ctype, name, icon: $("#cIcon").value.trim() || "🏷️", color: palette[S.customCats.length % palette.length] });
    saveDB(); applyCustomCats(); toast(`已添加分类「${name}」`); renderSettings();
  });
  $$("[data-delcat]", main).forEach((b) => (b.onclick = () => {
    const id = b.dataset.delcat;
    const used = db.records.filter((r) => r.cat === id).length;
    if (!confirm(used ? `有 ${used} 条记录使用这个分类，删除后它们会显示为「其他」。确定删除？` : "确定删除这个分类？")) return;
    S.customCats = S.customCats.filter((c) => c.id !== id);
    for (const t of ["out", "in"]) { const i = CATS[t].findIndex((c) => c.id === id); if (i >= 0) CATS[t].splice(i, 1); }
    CAT_MAP.delete(id);
    saveDB(); renderSettings();
  }));
  const download = (text, name, type) => {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("#expJson").onclick = () => { download(exportJSON(), `小账本备份-${today()}.json`, "application/json"); toast("已导出备份"); };
  $("#expCsv").onclick = () => { download(exportCSV(), `小账本明细-${today()}.csv`, "text/csv;charset=utf-8"); toast("已导出 CSV"); };
  const impLbl = $('label[for="impJson"]');
  impLbl.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), $("#impJson").click()));
  $("#impJson").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try { const n = importJSON(await f.text()); toast(`已导入 ${n} 条新记录`); renderSettings(); }
    catch (err) { toast("导入失败：" + err.message); }
  });
  $("#clearAll").onclick = () => {
    if (!db.records.length) return toast("还没有记录");
    const syncWarn = Sync.account() ? "\n已开启同步，其他设备上的记录也会被清空。" : "";
    if (!confirm(`确定清空全部 ${db.records.length} 条记录吗？此操作无法撤销。${syncWarn}`)) return;
    if (!confirm("再确认一次：真的要清空吗？")) return;
    db.records = []; saveDB(); toast("已清空"); renderSettings();
  };
  $("#install")?.addEventListener("click", async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; renderSettings(); });

  // 持久化存储状态
  const drawPersist = (on) => {
    const el = $("#persistState"), btn = $("#persistBtn");
    if (!el) return;
    if (on === null) { el.textContent = "这个浏览器不支持"; btn.hidden = true; return; }
    el.textContent = on ? "✓ 已开启，浏览器空间不足时也不会自动清除本应用数据" : "未开启，浏览器空间紧张时可能清掉数据";
    btn.hidden = !!on;
  };
  Sync.persisted().then(drawPersist);
  $("#persistBtn").onclick = async () => {
    const ok = await Sync.requestPersist();
    drawPersist(ok);
    if (!ok) toast("浏览器暂未批准，常用一段时间或装到桌面后会更容易获批");
  };

  // 同步
  $("#syncForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#dLogin");
    btn.disabled = true; btn.textContent = "连接中…";
    try {
      await Sync.login($("#dUrl").value, $("#dUser").value.trim(), $("#dPass").value);
      toast("已连接，同步完成");
      renderSettings();
    } catch (err) {
      toast(err.message || "连接失败");
      btn.disabled = false; btn.textContent = "连接并同步";
    }
  });
  $("#dNow")?.addEventListener("click", () => Sync.syncNow().then(() => toast("同步完成")).catch((err) => toast(err.message)));
  $("#dOut")?.addEventListener("click", () => {
    if (!confirm("退出后这台设备不再同步，本机已有的记录会保留。确定退出？")) return;
    Sync.logout(); toast("已退出同步"); renderSettings();
  });
  drawSyncState();
}

/* ============ 同步 ============ */
function syncPanelHTML() {
  const a = Sync.account();
  if (!a) {
    return `<div class="panel">
      <h2>多设备同步 <span class="sub">WebDAV</span></h2>
      <p class="help" style="margin-top:0">填上你自己的 WebDAV，手机和电脑之间自动同步记账数据。每台设备填一次，账号只保存在这台设备上。</p>
      <form id="syncForm" class="sync-form">
        <label class="field wide"><span>WebDAV 文件夹地址</span><input class="input" id="dUrl" type="url" inputmode="url" autocomplete="url" autocapitalize="off" spellcheck="false" placeholder="https://dav.example.com/dav/jizhang/" required /></label>
        <label class="field"><span>用户名</span><input class="input" id="dUser" autocomplete="username" autocapitalize="off" spellcheck="false" required /></label>
        <label class="field"><span>密码</span><input class="input" id="dPass" type="password" autocomplete="current-password" required /></label>
        <div class="wide btn-row"><button class="btn primary sm" id="dLogin">连接并同步</button></div>
      </form>
      <p class="help muted" style="margin-bottom:0">需要 HTTPS，并且服务器允许本网站跨域访问（CORS），配置方法见 README。建议用专门的同步账号或应用专用密码。</p>
    </div>`;
  }
  return `<div class="panel">
    <h2>多设备同步 <span class="sub">WebDAV</span></h2>
    <div class="set-row"><div class="lbl"><b>${h(a.user)}</b><span class="sync-info">${h(a.url)}</span></div></div>
    <div class="set-row"><div class="lbl"><b>状态</b><span class="sync-state" id="syncState"></span></div>
      <div class="btn-row"><button class="btn sm primary" id="dNow">立即同步</button><button class="btn sm ghost" id="dOut">退出登录</button></div></div>
  </div>`;
}

function fmtTime(t) {
  const d = new Date(t);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return ymd(d) === today() ? hm : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}
function syncStateText() {
  const st = Sync.status(), a = Sync.account();
  if (st.state === "syncing") return ["", "同步中…"];
  if (st.state === "error") return ["error", st.msg || "同步失败"];
  if (st.state === "offline") return ["offline", st.msg || "离线"];
  if (!a || !a.lastSync) return ["", "还没有同步过"];
  return ["ok", `上次同步 ${fmtTime(a.lastSync)}${a.dirty ? "，有修改等待上传" : ""}`];
}
const syncBtn = $("#syncBtn");
function drawSyncState() {
  const st = Sync.status();
  const [cls, txt] = syncStateText();
  syncBtn.hidden = st.state === "off";
  syncBtn.dataset.state = st.state;
  syncBtn.title = txt;
  syncBtn.setAttribute("aria-label", `立即同步（${txt}）`);
  const el = $("#syncState");
  if (el) { el.className = `sync-state ${cls}`; el.textContent = txt; }
}
syncBtn.addEventListener("click", () => {
  if (Sync.status().state === "error") go("settings");
  Sync.syncNow().then(() => toast("同步完成")).catch((err) => toast(err.message));
});
Sync.on("status", drawSyncState);
// 其他设备的修改合并进来后刷新界面；正在输入时等离开输入框再刷新，避免打断输入
Sync.on("applied", () => {
  if (view === "settings") return;
  const a = document.activeElement;
  if (a && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
    a.addEventListener("blur", () => rerender(), { once: true });
    return;
  }
  rerender();
});

/* ============ 启动 ============ */
route();
drawSyncState();
Sync.init();                 // 已登录时在后台同步，不阻塞首屏
Sync.requestPersist();       // 申请持久化存储，减少数据被浏览器自动清理的可能
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").then((reg) => {
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        nw?.addEventListener("statechange", () => { if (nw.state === "installed" && navigator.serviceWorker.controller) toast("新版本已就绪，重新打开即可更新"); });
      });
    }).catch(() => {});
  });
}
