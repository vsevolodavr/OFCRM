/* PC pages, part 4: Аналитика. */
(function initPcAnalytics() {
  const { esc, arg, money, icon, btn, seg, head, stat, stats, panel, tag, table, empty, bar } = Pc;

  Pc.wrap("_analyticsPageChrome", function(orig){
    const t = S.analyticsTab || "finance", p = S.analyticsPeriod;
    const canShift = ["yesterday", "week", "month"].includes(String(p));
    const left = seg([["finance", "Финансы"], ["operators", "Операторы"], ["models", "Модели"]], t, v=>`setAnalyticsTab('${v}')`);
    const right = `<b class="x-period">${esc(getPeriodLabel())}</b>` + (canShift ? `<div class="x-stepper">${btn("", "shiftAnalyticsGlobalPeriod(-1)", { icon: "left", title: "Предыдущий период" })}${btn("", "shiftAnalyticsGlobalPeriod(1)", { icon: "right", title: "Следующий период" })}</div>` : "")
      + seg([["yesterday", "Вчера"], ["week", "Неделя"], ["month", "Месяц"]], p, v=>`setAnalyticsPeriod('${v}')`)
      + btn("Свой период", "S.analyticsFilterOpen=!S.analyticsFilterOpen;renderAnalytics()", { icon: "calendar", kind: S.analyticsFilterOpen || p === "custom" ? "soft" : "" });
    const picker = S.analyticsFilterOpen ? `<div class="x-pop"><div class="x-pop-box">${renderAnalyticsCalendarPicker()}<div class="x-pop-f"><span>С <b>${esc(S.analyticsCustomFrom || "-")}</b> по <b>${esc(S.analyticsCustomTo || "-")}</b></span>${btn("Закрыть", "S.analyticsFilterOpen=false;renderAnalytics()")}${btn("Применить", "applyCustomPeriod()", { kind: "primary" })}</div></div></div>` : "";
    return { filterBtn: head("Аналитика", left, right) + picker, tabs: "", t };
  });

  // The shell of the phone page becomes a PC page.
  ["_paintAnalyticsPage", "showAnalyticsPageLoading"].forEach(name=>Pc.wrap(name, function(orig, arg0){
    const r = orig(arg0);
    const shell = document.querySelector("#page-analytics > .analytics-page-shell");
    if(shell) shell.classList.add("x-page");
    return r;
  }));

  const prevMap = (build, key)=>{
    const prev = getAnalyticsPrevEntries();
    if(!Array.isArray(prev)) return null;
    const m = new Map();
    build(prev).forEach(r=>m.set(key(r), r.amount));
    return m;
  };
  const change = (cur, prev)=>prev == null ? null : { diff: Math.round(cur - prev), pct: prev > 0 ? (cur - prev) / prev * 100 : null, fresh: prev <= 0 && cur > 0 };
  const diffCell = (c)=>!c ? `<span class="x-dim">...</span>` : `<span class="${c.diff > 0 ? "x-green" : c.diff < 0 ? "x-red" : "x-dim"}">${c.diff > 0 ? "+" : c.diff < 0 ? "-" : ""}${money(Math.abs(c.diff))}</span>`;
  const pctCell = (c)=>!c ? "" : c.fresh ? tag("новый", "green") : Pc.delta(c.pct) || `<span class="x-dim">-</span>`;
  const kindSum = (kinds, base)=>(kinds || []).filter(k=>(k.base || k.id) === base).reduce((s, k)=>s + Number(k.amount || 0), 0);
  const shareCell = (pct, color)=>`<div class="x-share">${bar(pct * 100, color)}<span>${Math.round(pct * 100)}%</span></div>`;
  const kindList = (kinds, total)=>{
    const l = (kinds || []).filter(k=>Number(k.amount || 0) > 0);
    return l.length ? `<div class="x-kinds">${l.map(k=>`<div><span>${esc(k.label || k.name)}</span><b>${money(Math.round(k.amount))}</b><i>${total > 0 ? Math.round(k.amount / total * 100) : 0}%</i></div>`).join("")}</div>` : `<span class="x-dim">Нет поступлений за период</span>`;
  };
  const chips = (list)=>list.length ? `<div class="x-chips"><span class="x-dim">KPI</span>${list.map(([n, c])=>tag(`${esc(n)}: ${c}`, "violet")).join("")}</div>` : "";
  const totalPrev = ()=>{ const p = getAnalyticsPrevEntries(); return Array.isArray(p) ? sumEntriesAmount(p) : null; };
  const vs = ()=>{ const l = _analyticsPrevLabel(_analyticsPrevRange()); return l ? `к ${esc(l)}` : ""; };

  Pc.wrap("renderAnalyticsOperatorsOverview", function(orig){
    if(analyticsOperatorsModelsDataPending()) return panel("", "", Pc.loading());
    const { rows, total } = buildAnalyticsOperatorsBreakdown();
    const key = (r)=>r.op ? String(r.op._uuid || r.op.tg) : "__none__";
    const prev = prevMap(e=>buildAnalyticsOperatorsBreakdown(e).rows, key);
    const { from, to } = getAnalyticsRange();
    const data = rows.map(r=>({ ...r, key: key(r), std: kindSum(r.kinds, "standard"), alt: kindSum(r.kinds, "alt"), kpiN: r.kpi.reduce((s, x)=>s + x[1], 0),
      goal: r.op && typeof operatorPlanForRange === "function" ? Number(operatorPlanForRange(r.op, from, to) || 0) : 0, ch: prev ? change(r.amount, prev.get(key(r)) || 0) : null }));
    const c = totalPrev(), ch = c == null ? null : change(total, c);
    return stats([
      stat("Выручка", `<span class="x-green">${money(total)}</span>`, ch ? `${pctCell(ch)} ${vs()}` : "", { main: 1 }),
      stat("Лучший чатер", esc(data[0] && data[0].amount > 0 ? data[0].name : "-"), data[0] ? `${money(data[0].amount)} · ${Math.round(data[0].pct * 100)}% выручки` : ""),
      stat("В среднем на чатера", money(total / Math.max(1, data.filter(r=>r.amount > 0).length)), `с доходом ${data.filter(r=>r.amount > 0).length} из ${data.length}`),
      stat("KPI за период", data.reduce((s, r)=>s + r.kpiN, 0), ""),
    ]) + panel("Операторы", `<span class="x-dim">изменение ${vs()}</span>`, table("anOps", [
      { k: "n", t: "#", w: "44px", val: r=>data.indexOf(r) + 1, cell: r=>{ const i = data.indexOf(r) + 1; return `<span class="x-rank${i <= 3 && r.amount > 0 ? ` x-rank--${i}` : ""}">${i}</span>`; } },
      { k: "name", t: "Оператор", val: r=>r.name, cell: r=>Pc.person(r.op ? opAva(r.op, 32) : "", esc(r.name), r.deleted ? "уволен" : "") },
      { k: "sum", t: "Выручка", num: 1, val: r=>r.amount, cell: r=>`<b class="x-green">${money(r.amount)}</b>` },
      { k: "share", t: "Доля", w: "150px", val: r=>r.pct, cell: r=>shareCell(r.pct, r.color) },
      { k: "diff", t: "Изменение", num: 1, val: r=>r.ch ? r.ch.diff : 0, cell: r=>diffCell(r.ch) },
      { k: "pct", t: "%", num: 1, val: r=>r.ch && r.ch.pct != null ? r.ch.pct : -1e9, cell: r=>pctCell(r.ch) },
      { k: "std", t: "OnlyFans", num: 1, val: r=>r.std, cell: r=>money(r.std) },
      { k: "alt", t: "Crypto", num: 1, val: r=>r.alt, cell: r=>money(r.alt) },
      { k: "kpi", t: "KPI", num: 1, val: r=>r.kpiN, cell: r=>r.kpiN },
      { k: "goal", t: "Цель", num: 1, val: r=>r.goal > 0 ? r.amount / r.goal : -1, cell: r=>r.goal > 0 ? `<span title="${money(r.goal)}">${Math.round(r.amount / r.goal * 100)}%</span>` : `<span class="x-dim">-</span>` },
      { k: "act", acts: 1, w: "1%", cell: r=>r.op && r.op._uuid ? btn("Разбор", `selectAnalyticsOperatorByUuid(${arg(r.op._uuid)})`, { icon: "chart" }) : "" },
    ], data, { sort: ["sum", -1], key: r=>r.key, open: r=>r.amount > 0 || r.kpiN ? kindList(r.kinds, r.amount) + chips(r.kpi) : "", foot: { name: "Всего", sum: money(total), std: money(data.reduce((s, r)=>s + r.std, 0)), alt: money(data.reduce((s, r)=>s + r.alt, 0)), kpi: data.reduce((s, r)=>s + r.kpiN, 0) } }));
  });

  // One chatter: the same figures as the phone screen, laid out as a page.
  Pc.wrap("renderAnalyticsOperators", function(orig){
    if(S.analyticsOpsMode !== "detail") return renderAnalyticsOperatorsOverview();
    const op = getAnalyticsSelectedOperator();
    const back = btn("Все операторы", "showAnalyticsOperatorsOverview()", { icon: "left" });
    if(!op) return `<div class="x-toolbar x-toolbar--free">${back}</div>` + panel("", "", empty("Нет операторов"));
    if(analyticsOperatorsModelsDataPending()) return `<div class="x-toolbar x-toolbar--free">${back}</div>` + panel("", "", Pc.loading());
    const deleted = isAnalyticsDeletedOperator(op), { from, to } = getAnalyticsRange();
    const entries = getAnalyticsApprovedEntries({ opTg: op.tg, opId: op._uuid }), total = sumEntriesAmount(entries);
    const rows = buildDailyRowsFromEntries(entries, from, to), pos = rows.filter(r=>r.value > 0);
    const best = pos.length ? pos.reduce((x, y)=>y.value > x.value ? y : x) : null, worst = pos.length ? pos.reduce((x, y)=>y.value < x.value ? y : x) : null;
    const plan = typeof operatorPlanForRange === "function" ? Number(operatorPlanForRange(op, from, to) || 0) : 0, pct = plan > 0 ? Math.round(total / plan * 100) : 0;
    const prevAll = getAnalyticsPrevEntries();
    const ch = Array.isArray(prevAll) ? change(total, sumEntriesAmount(prevAll.filter(e=>String(e.operatorId || "") === String(op._uuid || "") || (op.tg && String(e.tg || "") === String(op.tg))))) : null;
    const kinds = buildTypeBreakdown(entries.filter(e=>(e.typeId || "") !== "kpi"), total).filter(k=>k.amount > 0).sort((x, y)=>y.amount - x.amount);
    const models = buildModelBreakdown(entries, total).filter(m=>m.amount > 0);
    const kpi = [...entries.filter(e=>(e.typeId || "") === "kpi").reduce((m, e)=>{ const k = (e.subtype || "Без подтипа").trim(); return m.set(k, (m.get(k) || 0) + 1); }, new Map())].sort((x, y)=>y[1] - x[1]);
    const dl = (r)=>r ? r.date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" }) : "", dc = (r)=>r ? `showDayStatsSheet(${r.date.getDate()},${r.date.getFullYear()},${r.date.getMonth()})` : "";
    return `<div class="x-toolbar x-toolbar--free">${back}<div class="x-hero-id">${opAva(op, 38)}<div><b style="font-size:16px">${esc(op.name)}</b><small>${deleted ? "уволен" : op.online ? `<span class="x-green">на смене</span>` : "не на смене"}</small></div></div>
      <div class="x-toolbar-r"><button type="button" class="x-btn" onclick="openAnalyticsActiveOperatorPicker(this)">Другой оператор</button><button type="button" class="x-btn" onclick="openAnalyticsDeletedOperatorPicker(this)">Удалённые</button></div></div>`
      + stats([
        stat("Выручка", `<span class="x-green">${money(total)}</span>`, ch ? `${pctCell(ch)} ${vs()}` : "", { main: 1 }),
        stat("План", plan > 0 ? `${pct}%` : "-", plan > 0 ? `из ${money(plan)}` : "не задан"),
        stat("В среднем за день", money(rows.length ? Math.round(total / rows.length) : 0), ""),
        stat("Лучший день", money(best ? best.value : 0), dl(best), { tone: "green", click: dc(best) }),
        stat("Худший день", money(worst ? worst.value : 0), dl(worst), { tone: "red", click: dc(worst) }),
      ])
      + panel("По дням", "", `<div style="position:relative;height:220px;padding:0 16px 14px"><canvas id="a-op-chart"></canvas></div>`)
      + `<div class="x-cols x-cols--wide"><div>${panel("По страницам", "", table("anOpPages", [
        { k: "name", t: "Страница", val: m=>m.name, cell: m=>`<span class="x-team"><i class="x-dot" style="background:${m.color}"></i>${esc(m.name)}</span>` },
        { k: "sum", t: "Выручка", num: 1, val: m=>m.amount, cell: m=>`<b class="x-green">${money(Math.round(m.amount))}</b>` },
        { k: "share", t: "Доля", w: "150px", val: m=>m.amount, cell: m=>shareCell(total > 0 ? m.amount / total : 0, m.color) },
        { k: "std", t: "OnlyFans", num: 1, val: m=>kindSum(m.kinds, "standard"), cell: m=>money(Math.round(kindSum(m.kinds, "standard"))) },
        { k: "alt", t: "Crypto", num: 1, val: m=>kindSum(m.kinds, "alt"), cell: m=>money(Math.round(kindSum(m.kinds, "alt"))) },
      ], models, { sort: ["sum", -1], key: m=>String(m.modelId || m.name), open: m=>kindList(m.kinds, Number(m.amount || 0)), empty: "За период доходов нет" }))}</div>
      <aside>${panel("Куда пришли деньги", "", kinds.length ? `<div class="x-rows">${kinds.map(k=>{ const p = total > 0 ? Math.round(k.amount / total * 100) : 0; return `<div class="x-rowbar"><div><span>${esc(k.label || k.name)}</span><b>${money(Math.round(k.amount))}<i>${p}%</i></b></div>${bar(p, k.color)}</div>`; }).join("")}</div>` : empty("За период доходов нет"))}
      ${panel("KPI за период", "", kpi.length ? `<div class="x-rows">${kpi.map(([n, x])=>`<div class="x-kv"><span>${esc(n)}</span><b>${x}</b></div>`).join("")}</div>` : empty("Нет KPI"))}</aside></div>`;
  });
  // "Статистика" of an operator in Управление opens the same page.
  Pc.openOperator = (uuid, tg)=>{
    if(S.adminPermissions && S.adminPermissions.can_view_analytics === false){ openOpStats(tg); goPage("stats"); return; }
    S.analyticsTab = "operators"; S.analyticsOpsMode = "detail"; S.analyticsSelectedOpUuid = String(uuid || ""); S.analyticsOpId = tg || 0;
    goPage("analytics");
  };

  Pc.wrap("renderAnalyticsModels", function(orig){
    if(analyticsOperatorsModelsDataPending()) return panel("", "", Pc.loading());
    const entries = getAnalyticsApprovedEntries(), total = sumEntriesAmount(entries);
    const units = buildAnalyticsModelUnits(entries, total);
    ensureAnalyticsModelExtras();
    // A link "Аналитика" of a model opens its row.
    if(S.analyticsOpenModelGroups instanceof Set && S.analyticsOpenModelGroups.size){ S.analyticsOpenModelGroups.forEach(id=>Pc.opened.add("anMods:group:" + id)); S.analyticsOpenModelGroups.clear(); }
    const kpi = new Map();
    entries.filter(e=>(e.typeId || "") === "kpi").forEach(e=>{ const m = kpi.get(e.model || "-") || new Map(); const s = (e.subtype || "Без подтипа").trim(); m.set(s, (m.get(s) || 0) + 1); kpi.set(e.model || "-", m); });
    const key = (u)=>u.type + ":" + u.id;
    const prev = prevMap(e=>buildAnalyticsModelUnits(e, sumEntriesAmount(e)), key);
    const data = units.map(u=>{
      const merged = new Map();
      u.pages.forEach(p=>(kpi.get(p.name) || new Map()).forEach((c, n)=>merged.set(n, (merged.get(n) || 0) + c)));
      return { ...u, kpi: [...merged.entries()].sort((a, b)=>b[1] - a[1]), std: u.pages.reduce((s, p)=>s + kindSum(p.kinds, "standard"), 0), alt: u.pages.reduce((s, p)=>s + kindSum(p.kinds, "alt"), 0), ch: prev ? change(u.amount, prev.get(key(u)) || 0) : null };
    });
    const c = totalPrev(), ch = c == null ? null : change(total, c);
    const detail = (u)=>`<div class="x-pages">${u.pages.map(p=>`<div><h4>${esc(p.name)}${p.deleted ? " (удалена)" : ""}<b>${money(Math.round(p.amount || 0))}</b></h4>${kindList(p.kinds, Number(p.amount || 0))}</div>`).join("")}</div>${chips(u.kpi)}`;
    return stats([
      stat("Выручка", `<span class="x-green">${money(total)}</span>`, ch ? `${pctCell(ch)} ${vs()}` : "", { main: 1 }),
      stat("Лучшая модель", esc(data[0] && data[0].amount > 0 ? data[0].name : "-"), data[0] ? `${money(data[0].amount)} · ${Math.round(data[0].pct * 100)}% выручки` : ""),
      stat("Моделей", data.length, `страниц ${MODELS.length}`),
      stat("OnlyFans / Crypto", `${total > 0 ? Math.round(data.reduce((s, r)=>s + r.std, 0) / total * 100) : 0}% / ${total > 0 ? Math.round(data.reduce((s, r)=>s + r.alt, 0) / total * 100) : 0}%`, ""),
    ]) + panel("Модели", `<span class="x-dim">изменение ${vs()}</span>`, table("anMods", [
      { k: "name", t: "Модель", val: u=>u.name, cell: u=>Pc.person(`<i class="x-dot" style="background:${u.color}"></i>`, esc(u.name) + (u.deleted ? " (удалена)" : ""), u.type === "group" ? `${u.pages.length} стр.` : "страница") },
      { k: "sum", t: "Выручка", num: 1, val: u=>u.amount, cell: u=>`<b class="x-green">${money(Math.round(u.amount))}</b>` },
      { k: "share", t: "Доля", w: "170px", val: u=>u.pct, cell: u=>shareCell(u.pct, u.color) },
      { k: "diff", t: "Изменение", num: 1, val: u=>u.ch ? u.ch.diff : 0, cell: u=>diffCell(u.ch) },
      { k: "pct", t: "%", num: 1, val: u=>u.ch && u.ch.pct != null ? u.ch.pct : -1e9, cell: u=>pctCell(u.ch) },
      { k: "std", t: "OnlyFans", num: 1, val: u=>u.std, cell: u=>money(u.std) },
      { k: "alt", t: "Crypto", num: 1, val: u=>u.alt, cell: u=>money(u.alt) },
      { k: "kpi", t: "KPI", num: 1, val: u=>u.kpi.reduce((s, x)=>s + x[1], 0), cell: u=>u.kpi.reduce((s, x)=>s + x[1], 0) },
    ], data, { sort: ["sum", -1], key, open: detail, foot: { name: "Всего", sum: money(total), std: money(data.reduce((s, r)=>s + r.std, 0)), alt: money(data.reduce((s, r)=>s + r.alt, 0)) } }));
  });

  Pc.wrap("renderAnalyticsFinance", function(orig){
    const vm = getAnalyticsScreenVm();
    const html = orig();
    if(!vm || !vm.totals || (typeof analyticsScreenReady === "function" && !analyticsScreenReady(vm))) return panel("", "", Pc.loading());
    // The numbers are counted by the phone view's own code paths; here only another layout.
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    const chart = tpl.content.querySelector(".expenses-chart-card");
    const entries = getAnalyticsApprovedEntries(), money0 = entries.filter(e=>(e.typeId || "") !== "kpi");
    const total = Number(vm.totals.approved_amount || 0), avg = Number(vm.totals.avg_per_day || 0);
    const days = (Array.isArray(vm.daily) ? vm.daily : []).map(r=>({ v: Number(r.amount || r.total || 0), d: new Date(String(r.day || r.date || r.d || "") + "T00:00:00") })).filter(x=>!isNaN(x.d.getTime()) && x.v > 0);
    const best = days.length ? days.reduce((a, b)=>b.v > a.v ? b : a) : null, worst = days.length ? days.reduce((a, b)=>b.v < a.v ? b : a) : null;
    const forecast = tpl.content.querySelector(".analytics-summary-forecast");
    const day = (x)=>x ? `showDayStatsSheet(${x.d.getDate()},${x.d.getFullYear()},${x.d.getMonth()})` : "";
    const dl = (x)=>x ? x.d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" }) : "";
    const c = totalPrev(), ch = c == null ? null : change(total, c);
    const kinds = buildTypeBreakdown(money0, total).filter(k=>k.id !== "kpi" && k.amount > 0).sort((a, b)=>b.amount - a.amount);
    const kpi = [...entries.filter(e=>(e.typeId || "") === "kpi").reduce((m, e)=>m.set((e.subtype || "Без подтипа").trim(), (m.get((e.subtype || "Без подтипа").trim()) || 0) + 1), new Map())].sort((a, b)=>b[1] - a[1]);
    const models = buildModelBreakdown(money0, total).map(m=>({ ...m, std: kindSum(m.kinds, "standard") || Number(m.standardAmount || 0), alt: kindSum(m.kinds, "alt") || Number(m.altAmount || 0) }));
    return stats([
      stat("Выручка", `<span class="x-green">${money(total)}</span>`, ch ? `${pctCell(ch)} ${vs()}` : "", { main: 1 }),
      stat("Прогноз месяца", forecast && forecast.querySelector("b") ? forecast.querySelector("b").textContent : "-", ""),
      stat("В среднем за день", money(avg), ""),
      stat("Лучший день", money(best ? best.v : 0), dl(best), { tone: "green", click: day(best) }),
      stat("Худший день", money(worst ? worst.v : 0), dl(worst), { tone: "red", click: day(worst) }),
    ]) + `<div class="x-chartbox">${chart ? chart.outerHTML : ""}</div>
    <div class="x-cols x-cols--wide"><div>${panel("Доход по страницам", "", table("anPages", [
      { k: "name", t: "Страница", val: m=>m.name, cell: m=>`<span class="x-team"><i class="x-dot" style="background:${m.color}"></i>${esc(m.name)}</span>` },
      { k: "sum", t: "Выручка", num: 1, val: m=>Number(m.amount || 0), cell: m=>`<b class="x-green">${money(Math.round(m.amount || 0))}</b>` },
      { k: "share", t: "Доля", w: "140px", val: m=>Number(m.pct || 0), cell: m=>shareCell(Number(m.pct || 0), m.color) },
      { k: "std", t: "OnlyFans", num: 1, val: m=>m.std, cell: m=>money(Math.round(m.std)) },
      { k: "alt", t: "Crypto", num: 1, val: m=>m.alt, cell: m=>money(Math.round(m.alt)) },
    ], models, { sort: ["sum", -1], empty: "За период доходов нет" }))}</div><aside>${panel("Куда пришли деньги", "", kinds.length ? `<div class="x-rows">${kinds.map(k=>`<div class="x-rowbar"><div><span>${esc(k.label || k.name)}</span><b>${money(Math.round(k.amount))}<i>${total > 0 ? Math.round(k.amount / total * 100) : 0}%</i></b></div>${bar(total > 0 ? k.amount / total * 100 : 0, k.color)}</div>`).join("")}</div>` : empty("Нет данных"))}
      ${panel("KPI за период", "", kpi.length ? `<div class="x-rows">${kpi.map(([n, x])=>`<div class="x-kv"><span>${esc(n)}</span><b>${x}</b></div>`).join("")}</div>` : empty("Нет KPI"))}</aside></div>`;
  });
})();
