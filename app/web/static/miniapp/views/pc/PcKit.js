/*
 * PC pages, part 1: building blocks. On a wide window (html.pc, see core/desktop.js) the views/pc/* files draw
 * their own pages: tables, toolbars, compact buttons. They use the same data and the same actions as the phone
 * views; below the width the phone view runs untouched. Nothing here loads or changes data by itself.
 */
(function initPcKit(global) {
  const Pc = {};
  const root = document.documentElement;

  Pc.on = ()=>root.classList.contains("pc");
  Pc.esc = (v)=>escapeHtml(String(v == null ? "" : v));
  /** A value as an argument inside onclick="..." */
  Pc.arg = (v)=>Pc.esc(JSON.stringify(v == null ? "" : v));
  Pc.money = (v)=>fmtA(Number(v || 0));

  /** Replaces a phone view on PC only. fn(orig, ...args) */
  Pc.wrap = function(name, fn){
    const orig = global[name];
    if(typeof orig !== "function"){ console.warn("pc: no function", name); return; }
    global[name] = function(...args){
      return Pc.on() ? fn.call(this, orig, ...args) : orig.apply(this, args);
    };
  };

  /** Puts html into el; the same html is not repainted, focus of a search field survives. */
  Pc.paint = function(el, html){
    if(!el) return;
    if(el.__pcHtml === html && el.querySelector(":scope > .x-page")) return;
    const a = document.activeElement;
    const keep = a && a.id && el.contains(a) ? { id: a.id, s: a.selectionStart, e: a.selectionEnd } : null;
    el.innerHTML = html;
    el.__pcHtml = html;
    if(keep){
      const n = document.getElementById(keep.id);
      if(n){ n.focus({ preventScroll: true }); try{ n.setSelectionRange(keep.s, keep.e); }catch(_e){} }
    }
  };

  const P = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12 5 5L20 7"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7.2 19.6l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.8H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.4 7.2l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.8-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.8h.2a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.6 1z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>', book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>', card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>', pin: '<path d="M12 17v5M7 4h10l-1.5 6 3 3.5v1.5h-13v-1.5l3-3.5z"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .7 3.5 2.400 3.500 5.200"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4"/>', send: '<path d="M21 4 3 11l6 2.500L11.500 20z"/><path d="m21 4-12 9.500"/>', image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.600"/><path d="m4 18 5.500-5 4 3.500 3-2.500 4 4"/>',
    left: '<path d="m14 6-6 6 6 6"/>', right: '<path d="m10 6 6 6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
    percent: '<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.500"/><circle cx="17" cy="17" r="2.500"/>', layers: '<path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5"/>', sort: '<path d="M8 5v14l-3-3M16 19V5l3 3"/>',
  };
  Pc.icon = (n)=>`<svg class="x-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ""}</svg>`;

  /** kind: "" | primary | danger | quiet | icon */
  Pc.btn = function(label, onclick, o){
    o = o || {};
    const icon = o.icon ? Pc.icon(o.icon) : "";
    const only = !label;
    return `<button type="button" class="x-btn${o.kind ? ` x-btn--${o.kind}` : ""}${only ? " x-btn--sq" : ""}" onclick="${onclick}"${o.title ? ` title="${Pc.esc(o.title)}" aria-label="${Pc.esc(o.title)}"` : ""}${o.disabled ? " disabled" : ""}>${icon}${label ? `<span>${label}</span>` : ""}${o.badge ? `<i class="x-count">${o.badge}</i>` : ""}</button>`;
  };
  /** items: [value, label, count?]; click(value) -> js */
  Pc.seg = (items, active, click, cls)=>`<div class="x-seg${cls ? " " + cls : ""}" role="tablist">${items.filter(Boolean).map(([v, l, n])=>
    `<button type="button" role="tab" aria-selected="${String(v) === String(active)}" class="${String(v) === String(active) ? "on" : ""}" onclick="${click(v)}">${l}${n ? `<i class="x-count">${n}</i>` : ""}</button>`).join("")}</div>`;
  Pc.head = (title, left, right)=>`<header class="x-head"><h1>${title}</h1><div class="x-head-l">${left || ""}</div><div class="x-head-r">${right || ""}</div></header>`;
  Pc.stat = (label, value, sub, o)=>{
    o = o || {};
    return `<div class="x-stat${o.main ? " x-stat--main" : ""}${o.click ? " x-click" : ""}"${o.click ? ` onclick="${o.click}"` : ""}><span>${label}</span><b${o.tone ? ` class="x-${o.tone}"` : ""}>${value}</b><small>${sub || "&nbsp;"}</small></div>`;
  };
  Pc.stats = (items)=>`<div class="x-stats" style="--n:${items.filter(Boolean).length}">${items.filter(Boolean).join("")}</div>`;
  Pc.panel = (title, right, body, cls)=>`<section class="x-panel${cls ? " " + cls : ""}">${title || right ? `<div class="x-panel-h"><h2>${title || ""}</h2><div class="x-panel-r">${right || ""}</div></div>` : ""}${body}</section>`;
  Pc.tag = (text, tone)=>`<span class="x-tag${tone ? ` x-tag--${tone}` : ""}">${text}</span>`;
  Pc.bar = (pct, color)=>`<span class="x-bar"><i style="width:${Math.max(0, Math.min(100, Number(pct) || 0))}%${color ? `;background:${color}` : ""}"></i></span>`;
  Pc.empty = (text)=>`<div class="x-empty">${text}</div>`;
  Pc.loading = ()=>`<div class="x-empty"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:0 auto 10px"></div>Загрузка</div>`;
  Pc.person = (ava, name, sub)=>`<div class="x-person">${ava || ""}<div><b>${name}</b>${sub ? `<small>${sub}</small>` : ""}</div></div>`;
  /** Requisite / comment / links of an entry in one compact block (same data as renderIncomeNoteDetails). */
  Pc.note = function(note, requisite){
    const n = typeof note === "object" && note ? note : _parseIncomeNote(note || "");
    const rows = [];
    if(n.paypalSender) rows.push(["Отправитель", n.paypalSender]);
    if(n.cardComment) rows.push(["Комментарий", n.cardComment]);
    if(n.ofLink) rows.push(["OnlyFans", n.ofLink]);
    if(n.tgLink) rows.push(["Telegram", n.tgLink]);
    const q = requisite || n.requisite || null;
    if(q && (q.value || q.title || q.network)){
      const path = Array.isArray(q.group_path) && q.group_path.length ? q.group_path.join(" / ") + " / " : "";
      const title = q.title || q.network || q.payment_type || "Реквизит";
      rows.push(["Реквизит", q.value ? `${path}${title}: ${q.value}` : `${path}${title}`, q.value || title]);
    }
    if(n.extraRaw) rows.push(["Инфо", n.extraRaw]);
    return rows.map(([l, v, c])=>`<div class="x-note" title="${Pc.esc(v)}"><span>${l}</span><b>${Pc.esc(v)}</b><button type="button" title="Скопировать" onclick="event.stopPropagation();copyToClipboard(${Pc.arg(c || v)})">копия</button></div>`).join("");
  };
  Pc.delta = function(pct){
    if(pct == null || !Number.isFinite(Number(pct))) return "";
    const n = Number(pct);
    return `<span class="x-delta ${n > 0 ? "x-green" : n < 0 ? "x-red" : "x-dim"}">${n > 0 ? "+" : n < 0 ? "-" : ""}${String(Math.abs(Math.round(n * 10) / 10)).replace(".", ",")}%</span>`;
  };
  Pc.search = (id, value, placeholder, oninput)=>`<label class="x-search">${Pc.icon("search")}<input id="${id}" type="search" value="${Pc.esc(value || "")}" placeholder="${placeholder}" oninput="${oninput}" autocomplete="off"></label>`;

  /*
   * Table. cols: { k, t, num, w, val(row) -> sort value, cell(row, i) -> html }.
   * o: { key(row), row(row) -> attrs, open(row) -> html of the detail or "", sort: [k, dir], foot: [html...], render: js to repaint }
   */
  Pc.sorts = {};
  Pc.opened = new Set();
  Pc.table = function(id, cols, rows, o){
    o = o || {};
    cols = cols.filter(Boolean);
    const st = Pc.sorts[id] || (o.sort ? { k: o.sort[0], d: o.sort[1] } : null);
    let list = rows.slice();
    const sc = st && cols.find(c=>c.k === st.k);
    if(sc && sc.val){
      list = list.map((r, i)=>[r, i]).sort((a, b)=>{
        const x = sc.val(a[0]), y = sc.val(b[0]);
        const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ru");
        return c * st.d || a[1] - b[1];
      }).map((x)=>x[0]);
    }
    const th = cols.map(c=>{
      const on = st && st.k === c.k;
      const cls = `${c.num ? "num" : ""}${c.val ? " sortable" : ""}${on ? " on" : ""}`;
      return `<th class="${cls}"${c.w ? ` style="width:${c.w}"` : ""}${c.val ? ` onclick="Pc.sort('${id}','${c.k}',${c.num ? -1 : 1})"` : ""}>${c.t || ""}${on ? `<i>${st.d > 0 ? "↑" : "↓"}</i>` : ""}</th>`;
    }).join("");
    const body = list.map((r, i)=>{
      const k = o.key ? id + ":" + o.key(r) : "";
      const detail = o.open ? o.open(r) : "";
      const isOpen = detail && Pc.opened.has(k);
      const click = detail ? ` onclick="Pc.toggle(${Pc.arg(k)})"` : (o.click && o.click(r) ? ` onclick="${o.click(r)}"` : "");
      return `<tr class="${click ? "x-click" : ""}${isOpen ? " open" : ""}${o.cls ? " " + (o.cls(r) || "") : ""}"${click}>${cols.map((c, ci)=>`<td class="${c.num ? "num" : ""}${c.acts ? " acts" : ""}"${c.acts ? ' onclick="event.stopPropagation()"' : ""}>${ci === 0 && o.open ? `<span class="x-tw">${detail ? `<i class="x-chev">${Pc.icon("right")}</i>` : `<i class="x-chev"></i>`}${c.cell(r, i)}</span>` : c.cell(r, i)}</td>`).join("")}</tr>${isOpen ? `<tr class="x-detail"><td colspan="${cols.length}">${detail}</td></tr>` : ""}`;
    }).join("");
    const foot = o.foot ? `<tfoot><tr>${cols.map(c=>`<td class="${c.num ? "num" : ""}">${o.foot[c.k] == null ? "" : o.foot[c.k]}</td>`).join("")}</tr></tfoot>` : "";
    return `<div class="x-tablewrap"><table class="x-table"><thead><tr>${th}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}">${Pc.empty(o.empty || "Пока пусто")}</td></tr>`}</tbody>${list.length ? foot : ""}</table></div>`;
  };
  Pc.repaint = function(){
    if(typeof isSubpageStackActive === "function" && isSubpageStackActive() && Pc.repaintSub){ Pc.repaintSub(); return; }
    const p = S.page;
    if(p === "salary") renderSalary();
    else if(p === "project") renderProject();
    else if(p === "analytics") renderAnalytics();
    else if(p === "stats") renderStats();
    else if(p === "dashboard") renderOwnerDashboard({ force: true });
    else if(p === "income") renderIncome();
    else if(p === "profile") renderProfile();
  };
  Pc.sort = function(id, k, first){
    const cur = Pc.sorts[id];
    Pc.sorts[id] = cur && cur.k === k ? { k, d: -cur.d } : { k, d: first };
    Pc.repaint();
  };
  Pc.toggle = function(k){
    if(Pc.opened.has(k)) Pc.opened.delete(k); else Pc.opened.add(k);
    Pc.repaint();
  };
  Pc.ui = {};
  Pc.set = function(k, v){ Pc.ui[k] = v; Pc.repaint(); };

  // Crossing the width: the page is drawn again by the other set of views.
  let was = Pc.on();
  if(global.MutationObserver) new MutationObserver(()=>{
    if(Pc.on() === was) return;
    was = Pc.on();
    const nav = document.getElementById("bnav");
    if(!nav || nav.style.display === "none") return;
    document.querySelectorAll(".page").forEach(p=>{ if(p.querySelector(".x-page") || p.id === "page-" + S.page){ p.innerHTML = ""; p.__pcHtml = ""; } });
    try{ if(typeof clearSubpageStack === "function") clearSubpageStack(); goPage(S.page); }catch(_e){}
  }).observe(root, { attributes: true, attributeFilter: ["class"] });

  // The bar chart opens zoomed in on a phone; on a computer every day of the period fits at once.
  Pc.wrap("drawExpensesChart", (orig, ...a)=>{
    if(__expensesChart.zoom === EXPENSES_CHART_ZOOM_DEFAULT){ __expensesChart.zoom = 1; __expensesChart.pan = 0; }
    return orig(...a);
  });
  // The mouse wheel over a chart scrolls the page (the phone chart takes it for zoom); Ctrl + wheel zooms.
  document.addEventListener("wheel", (ev)=>{
    if(Pc.on() && !ev.ctrlKey && ev.target.closest && ev.target.closest(".expenses-chart-viewport")) ev.stopPropagation();
  }, { capture: true, passive: true });

  global.Pc = Pc;
})(window);
