// 轻量 SVG / CSS 图表，无第三方依赖

/** 环形图：data = [{label, value, color}]，返回 SVG 字符串 */
function donutSVG(data, { size = 200, stroke = 26, center = "", sub = "" } = {}) {
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const total = data.reduce((s, d) => s + d.value, 0);
  let acc = 0;
  const gap = data.length > 1 ? Math.min(3, C * 0.004) : 0; // 扇区之间留一点缝
  const segs = total
    ? data.map((d, i) => {
        const len = (d.value / total) * C;
        const seg = `<circle class="seg" style="--i:${i}" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${d.color}" stroke-width="${stroke}"
          stroke-dasharray="${Math.max(0, len - gap)} ${C}" stroke-dashoffset="${-acc}" stroke-linecap="butt"><title>${escH(d.label)}</title></circle>`;
        acc += len;
        return seg;
      }).join("")
    : "";
  return `<svg class="donut" viewBox="0 0 ${size} ${size}" role="img" aria-label="分类占比环形图">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${stroke}"/>
    <g transform="rotate(-90 ${size / 2} ${size / 2})">${segs}</g>
    <text x="50%" y="46%" text-anchor="middle" class="donut-sub">${escH(sub)}</text>
    <text x="50%" y="60%" text-anchor="middle" class="donut-num">${escH(center)}</text>
  </svg>`;
}

/** 柱状图：buckets = [{label, amt, key}]，返回 HTML。highlight 为当前日期 key */
function barsHTML(buckets, { fmt, highlight = "", color = "var(--accent)" } = {}) {
  const max = Math.max(1, ...buckets.map((b) => b.amt));
  const dense = buckets.length > 16;
  const avg = buckets.length ? buckets.reduce((s, b) => s + b.amt, 0) / buckets.length : 0;
  const avgPct = (avg / max) * 100;
  return `<div class="bars${dense ? " dense" : ""}" role="img" aria-label="支出柱状图">
    ${avg > 0 ? `<div class="avg-line" style="bottom:calc(${avgPct}% * 0.82 + 22px)"><span>均 ${fmt(avg)}</span></div>` : ""}
    ${buckets
      .map((b, i) => {
        const h = (b.amt / max) * 100;
        const showLabel = !dense || i === 0 || (i + 1) % 5 === 0 || i === buckets.length - 1;
        return `<button class="bar${b.key === highlight ? " now" : ""}${b.amt === 0 ? " zero" : ""}" data-key="${b.key}" title="${escH(b.label)}：${fmt(b.amt)}" aria-label="${escH(b.label)} ${fmt(b.amt)}">
          <i style="height:calc(${h}% * 0.82);--c:${color};--d:${i * 18}ms"></i>
          <span>${showLabel ? escH(b.label) : ""}</span>
        </button>`;
      })
      .join("")}
  </div>`;
}

function escH(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
