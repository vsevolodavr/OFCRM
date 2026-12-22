/* PC pages, part 6: the chatter (Цели, Доход, Профиль). */
(function initPcChatter() {
  const { esc, arg, money, icon, btn, seg, head, stat, stats, panel, tag, table, empty, bar } = Pc;
  const day = (d)=>d ? d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" }) : "";

  // ================================================================ goals
  function ratingPanel(op, ownTeam){
    const rows = operatorTeamMemberMetrics(ownTeam).filter(Boolean).map(m=>{
      const mt = m.metrics || {}, std = Number(mt.standard_amount || 0), alt = Number(mt.alt_amount || 0);
      return { m, std, alt, total: std + alt, goal: Number(m.target_amount || 0) };
    }).filter(r=>r.total > 0 || r.m.is_active !== false).sort((a, b)=>b.total - a.total || String(a.m.name || "").localeCompare(String(b.m.name || ""), "ru"));
    if(!rows.length) return "";
    const sum = rows.reduce((s, r)=>s + r.total, 0), id = String(op?._uuid || S.operatorId || ""), tg = String(op?.tg || "");
    const mine = (r)=>(id && String(r.m.operator_id || "") === id) || (tg && String(r.m.telegram_id || "") === tg);
    return panel("Рейтинг команды", ownTeam ? `<span class="x-dim">${esc(ownTeam.name || "")}</span>` : "", table("rating", [
      { k: "n", t: "#", w: "44px", cell: r=>{ const i = rows.indexOf(r) + 1; return `<span class="x-rank${i <= 3 && r.total > 0 ? ` x-rank--${i}` : ""}">${i}</span>`; } },
      { k: "name", t: "Чатер", cell: r=>`<b>${esc(r.m.name || "Оператор")}</b>${mine(r) ? " " + tag("вы", "green") : ""}` },
      { k: "sum", t: "Внесено", num: 1, cell: r=>`<b class="x-green">${money(r.total)}</b>` },
      { k: "goal", t: "Цель", num: 1, cell: r=>r.goal > 0 ? money(r.goal) : `<span class="x-dim">-</span>` },
      { k: "pct", t: "Выполнено", w: "140px", cell: r=>r.goal > 0 ? `<div class="x-share">${bar(r.total / r.goal * 100)}<span>${Math.round(r.total / r.goal * 100)}%</span></div>` : "" },
      { k: "std", t: "OnlyFans", num: 1, cell: r=>money(r.std) },
      { k: "alt", t: "Crypto", num: 1, cell: r=>money(r.alt) },
      { k: "share", t: "Доля", num: 1, cell: r=>`${sum > 0 ? Math.round(r.total / sum * 100) : 0}%` },
    ], rows, { cls: r=>mine(r) ? "x-mine" : "" }));
  }
  function kpiPanel(pack){
    return panel("KPI на период", pack.hasGoal ? `<b>${pack.totalDone}/${pack.totalTarget}</b>` : "", pack.hasGoal
      ? `<div class="x-rows">${pack.rows.map(r=>`<div class="x-rowbar"><div><span>${esc(r.name)}</span><b class="${r.count >= r.target ? "x-green" : ""}">${r.count}/${r.target}</b></div>${bar(r.count / Math.max(1, r.target) * 100)}</div>`).join("")}</div>`
      : empty("KPI цели не заданы. Их ставит тимлид в цели команды."));
  }
  Pc.wrap("_renderOpTeamTab", function(orig, op){
    if(S.isAdmin) return orig(op);
    const info = getTeamOperatorTarget(op), { ownTeam, goalInfo } = getOperatorTeamContext(op);
    const series = buildOperatorGoalPeriodDailySeries(op, goalInfo);
    const done = Number(info.total || series.totals.reduce((s, v)=>s + v, 0) || op.earned || 0), goal = Number(info.targetAmount || op.goal || 0);
    const pct = goal > 0 ? Math.round(done / goal * 100) : 0, left = Math.max(0, goal - done), daysLeft = Number(goalInfo.daysLeft || 0);
    const rows = (series.rows || []).filter(r=>Number(r.value || 0) > 0);
    const best = rows.length ? rows.reduce((a, b)=>b.value > a.value ? b : a) : null, worst = rows.length ? rows.reduce((a, b)=>b.value < a.value ? b : a) : null;
    const avg = Math.round(done / Math.max(1, (series.rows || []).length));
    const metrics = operatorTeamMemberMetrics(ownTeam);
    const rank = ownTeam ? resolveOperatorTeamRank(op, ownTeam, new Map(metrics.map(m=>[String(m.telegram_id || ""), Number(m.metrics?.standard_amount || 0) + Number(m.metrics?.alt_amount || 0)]))) : null;
    const change = typeof ownChange === "function" ? ownChange(goalInfo.from, goalInfo.to) : null;
    const kpi = buildKpiRowsForMember(getOperatorTeamMember(op)?.member, op, goalInfo);
    const g = AGENCY_GOAL || {}, aGoal = Number(g.display_goal_amount ?? g.combined_goal_amount ?? g.goal_amount ?? 0), aSum = Number(g.display_total ?? g.month_total ?? g.total ?? 0);
    const tGoal = ownTeam ? teamGoalAmount(ownTeam) : 0, tSum = ownTeam ? teamDone(ownTeam) : 0;
    const line = (l, s, gl)=>`<div class="x-rowbar"><div><span>${l}</span><b>${money(s)} <i>из ${money(gl)}</i></b></div>${bar(gl > 0 ? s / gl * 100 : 0)}</div>`;
    const clickDay = (r)=>r ? `showOpDayDetailSheet(${r.date.getDate()},${r.date.getFullYear()},${r.date.getMonth()})` : "";
    return `<div class="x-page">${stats([
      stat("Внесено за период", `<span class="x-green">${money(done)}</span>`, change && change.pct != null ? `${Pc.delta(change.pct)} к ${esc(change.label)}` : "", { main: 1 }),
      stat("До личной цели", goal > 0 ? (left > 0 ? money(left) : "Готово") : "-", goal > 0 ? `цель ${money(goal)}` : "цель не задана", left > 0 ? {} : { tone: "green" }),
      stat("Нужно в день", goal > 0 && left > 0 && daysLeft > 0 ? money(Math.ceil(left / daysLeft)) : "-", daysLeft ? `осталось ${daysLeft} дн.` : ""),
      stat("Место в команде", rank && ownTeam ? `${rank.rank} <i>из ${rank.total}</i>` : "-", ownTeam ? esc(ownTeam.name || "") : "вы не в команде"),
      stat("В среднем за день", money(avg), best ? `лучший ${money(best.value)}, ${day(best.date)}` : ""),
    ])}
    ${goal > 0 ? `<div class="x-goal"><span>Моя цель <b>${money(goal)}</b></span><div class="x-goalbar"><i style="width:${Math.min(100, pct)}%"></i></div><b>${pct}%</b></div>` : ""}
    <div class="x-cols x-cols--wide"><div>${panel("По дням", `${best ? btn("Лучший день", clickDay(best)) : ""}${worst ? btn("Худший день", clickDay(worst)) : ""}${btn("Все дни", "showOpAllDaysSheet()", { icon: "list" })}`, `<div style="position:relative;height:220px;padding:0 16px 14px"><canvas id="op-prof-chart"></canvas></div>`)}
      ${ownTeam ? ratingPanel(op, ownTeam) : panel("Команда", "", empty("Вы не в команде: рейтинг появится после добавления в состав"))}</div>
      <aside>${panel("Общие цели", "", `<div class="x-rows">${ownTeam ? line("Моя команда", tSum, tGoal) : ""}${aGoal > 0 ? line("Агентство", aSum, aGoal) : ""}</div>`)}${kpiPanel(kpi)}${_opBonusMount("bonus-mount-goals")}</aside></div></div>`;
  });

  Pc.wrap("_renderOpGoalsTab", function(orig, op){
    if(S.isAdmin) return orig(op);
    const st = buildOpStatsSummary(op), e = st.entries || [], total = st.total;
    const kinds = buildTypeBreakdown(e.filter(x=>(x.typeId || "") !== "kpi"), total).filter(k=>k.amount > 0), models = buildModelBreakdown(e, total).filter(m=>m.amount > 0);
    const kpi = [...e.filter(x=>(x.typeId || "") === "kpi").reduce((m, x)=>{ const k = (x.subtype || "Без подтипа").trim(); return m.set(k, (m.get(k) || 0) + 1); }, new Map())].sort((a, b)=>b[1] - a[1]);
    const p = S.opStatsPeriod || "month";
    setTimeout(()=>{ if(typeof _drawOpStatsChart === "function" && document.getElementById("op-stats-chart")) _drawOpStatsChart(op); }, 60);
    return `<div class="x-page"><div class="x-toolbar x-toolbar--free">${seg([["yesterday", "Вчера"], ["week", "Неделя"], ["month", "Месяц"], ["custom", "Свой период"]], p, v=>v === "custom" ? "showOpCustomPeriodSheet('stats')" : `setOpStatsPeriod('${v}','stats')`)}<div class="x-toolbar-r">${btn("Все дни", "showOpAllDaysSheet()", { icon: "list" })}</div></div>
      ${stats([
        stat(`Внесено · ${esc(_opStatsPeriodLabel())}`, st.loading ? "..." : `<span class="x-green">${money(total)}</span>`, st.periodChange != null ? `${Pc.delta(st.periodChange)} к ${esc(st.changeLabel)}` : "", { main: 1 }),
        stat("В среднем за день", money(st.avgDay), ""),
        stat("Лучший день", money(st.bestRow ? st.bestRow.value : 0), st.bestRow ? day(st.bestRow.date) : "", { tone: "green" }),
        stat("Худший день", money(st.worstRow ? st.worstRow.value : 0), st.worstRow ? day(st.worstRow.date) : "", { tone: "red" }),
      ])}
      ${panel("По дням", "", `<div style="position:relative;height:220px;padding:0 16px 14px"><canvas id="op-stats-chart"></canvas></div>`)}
      <div class="x-cols x-cols--half"><div>${panel("По страницам", "", table("opModels", [
        { k: "name", t: "Страница", val: m=>m.name, cell: m=>`<span class="x-team"><i class="x-dot" style="background:${m.color}"></i>${esc(m.name)}</span>` },
        { k: "sum", t: "Внесено", num: 1, val: m=>m.amount, cell: m=>`<b class="x-green">${money(Math.round(m.amount))}</b>` },
        { k: "share", t: "Доля", w: "150px", val: m=>m.amount, cell: m=>`<div class="x-share">${bar(total > 0 ? m.amount / total * 100 : 0, m.color)}<span>${total > 0 ? Math.round(m.amount / total * 100) : 0}%</span></div>` },
      ], models, { sort: ["sum", -1], empty: "За период записей нет" }))}</div>
      <div>${panel("По типам", "", kinds.length ? `<div class="x-rows">${kinds.map(k=>`<div class="x-rowbar"><div><span>${esc(k.label || k.name)}</span><b>${money(Math.round(k.amount))}<i>${k.pct}%</i></b></div>${bar(k.pct, k.color)}</div>`).join("")}</div>` : empty("За период записей нет"))}${kpi.length ? panel("KPI", "", `<div class="x-rows">${kpi.map(([n, c])=>`<div class="x-kv"><span>${esc(n)}</span><b>${c}</b></div>`).join("")}</div>`) : ""}</div></div></div>`;
  });

  // ================================================================ income: the whole form on one page
  Pc.wrap("isIncomeFormExpanded", ()=>true);
  Pc.wrap("renderIncomeEntryToggle", ()=>"");
  const choice = (label, on, click, ico)=>`<button type="button" class="x-pick${on ? " on" : ""}" onclick="${click}">${ico || ""}<span>${label}</span></button>`;
  const step = (n, title, body, off)=>`<div class="x-step${off ? " off" : ""}"><div class="x-step-n">${n}</div><div class="x-step-b"><h3>${title}</h3>${body}</div></div>`;
  Pc.wrap("renderIncomeWizardShell", function(orig, bodyHtml, footHtml){
    const t = S.incType, m = S.incMod, sub = S.incSub;
    const types = platformsList().map(p=>choice(esc(p.name), t && t.id === "standard" && t.label === p.name, `iSetType('standard',${arg(p.name)})`, incomeSourceIconHtml(p.name))).join("")
      + choice("Crypto", t && t.id === "alt", "iSetType('alt','Crypto')", incomeSourceIconHtml("crypto")) + choice("KPI", t && t.id === "kpi", "iSetType('kpi','KPI')", incomeSourceIconHtml("kpi"));
    const pages = t ? incomeModelsForSource().map(x=>{
      const ok = !!x.active || !!S.isAdmin;
      return ok ? choice(esc(x.name), m && String(m._uuid) === String(x._uuid), `iSetMod(${Number(x.id)},${arg(x.name)},${arg(x._uuid)})`) : "";
    }).join("") || empty(`На площадке ${esc(t.label || "")} нет страниц`) : empty("Сначала выберите, куда зашёл доход");
    let methods = "", needSub = t && t.id !== "standard";
    if(needSub && t.id === "kpi"){
      let subs = (typeof getKpiSubtypesForIncome === "function" ? getKpiSubtypesForIncome() : SUBTYPES.kpi) || [];
      if(typeof kpiSubtypesFilter === "function") subs = kpiSubtypesFilter(subs);
      methods = subs.map(s=>choice(esc(s.label), sub && String(sub.id) === String(s.id), `iSetSub(${arg(String(s.id))},${arg(s.label)},${arg(s.icon || "")})`)).join("");
    } else if(needSub){
      const groups = typeof getCryptoIncomePickGroups === "function" ? getCryptoIncomePickGroups() : [];
      methods = groups.map(g=>{ const kind = String(g.match_kind || "").trim(); return choice(esc(g.name || ""), sub && String(sub.groupId || "") === String(g.id), `iSetCryptoGroup(${arg(g.id)},${arg(g.name)},${arg(kind)},${arg(g.match_value)},${arg(_cryptoPickIcon(kind))})`); }).join("") || empty("Нет настроенных типов Crypto. Сообщите админу.");
    }
    const ready = t && m && (!needSub || sub);
    let n = 1;
    return `<section class="x-panel x-form"><div class="x-panel-h"><h2>${S.lateIncomeMode ? "Долет вне смены" : "Новый доход"}</h2><div class="x-panel-r">${S.lateIncomeMode ? btn("Отменить долет", "resetIncomeFlow()", { kind: "quiet" }) : t || m ? btn("Начать заново", "resetIncomeFlow()", { kind: "quiet" }) : ""}</div></div>
      ${step(n++, "Куда зашёл доход", `<div class="x-picks">${types}</div>`)}
      ${step(n++, "Страница", `<div class="x-picks">${pages}</div>`, !t)}
      ${needSub ? step(n++, t.id === "kpi" ? "Что выполнено" : "Способ оплаты", m ? `<div class="x-picks">${methods}</div>` : empty("Сначала выберите страницу"), !m) : ""}
      ${step(n, t && t.id === "kpi" ? "Данные" : "Сумма и скрин", ready ? `<div class="x-final" data-drop="1">${bodyHtml}<p class="x-hint">Скрин можно перетащить сюда или вставить через Ctrl+V</p></div>` : empty("Заполните шаги выше"), !ready)}</section>`;
  });
  Pc.wrap("renderIncome", function(orig, ...a){
    if(!S.isAdmin && S.__pcHist !== true){ S.__pcHist = true; S.incomeHistoryOpen = true; }
    return orig(...a);
  });
  // A screenshot dropped on the form is attached the same way as a chosen or pasted one.
  const dropZone = (ev)=>Pc.on() && ev.target.closest ? ev.target.closest("[data-drop]") : null;
  document.addEventListener("dragover", (ev)=>{ const z = dropZone(ev); if(z){ ev.preventDefault(); z.classList.add("over"); } });
  document.addEventListener("dragleave", (ev)=>{ const z = dropZone(ev); if(z && !z.contains(ev.relatedTarget)) z.classList.remove("over"); });
  document.addEventListener("drop", (ev)=>{
    const z = dropZone(ev);
    if(!z) return;
    ev.preventDefault();
    z.classList.remove("over");
    const f = Array.from((ev.dataTransfer && ev.dataTransfer.files) || []).find(x=>String(x.type || "").startsWith("image/") || /\.(heic|heif|jfif)$/i.test(x.name || ""));
    if(!f){ toast("Нужен файл картинки"); return; }
    uploadIncomeScreenFile(f, S.incType && S.incType.id === "standard");
  });

  // ================================================================ profile
  function pendingPanel(op){
    if(typeof _refreshOperatorPendingEntries === "function") _refreshOperatorPendingEntries();
    const id = String(op?._uuid || S.operatorId || "");
    const src = Array.isArray(S.opPendingEntries) ? S.opPendingEntries : (Array.isArray(INCOME_HISTORY) ? INCOME_HISTORY : []);
    const rows = src.filter(h=>String(h.status || "") === "pending_admin" && (!id || !h.operatorId || String(h.operatorId) === id)).sort((a, b)=>String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    if(!rows.length) return "";
    const total = rows.reduce((s, h)=>s + Math.max(0, Number(h.amt || 0)), 0);
    return panel("На подтверждении", `<span class="x-dim">не входит в доход, пока админ не подтвердит</span> <b class="x-gold">${rows.length}${total > 0 ? ` · ${fmtPay(total)}` : ""}</b>`, table("opPend", [
      { k: "at", t: "Отправлено", w: "150px", cell: h=>fmtDT(h.createdAt) },
      { k: "type", t: "Тип", cell: h=>{ const b = String(h.rawTypeId || h.typeId || ""); return b === "kpi" ? tag("KPI", "violet") : tag(b === "standard" ? esc(h.platform || "OnlyFans") : "Crypto", b === "standard" ? "" : "gold"); } },
      { k: "what", t: "Запись", cell: h=>`<b>${esc(h.model && h.model !== "-" ? h.model : h.type || "Запись")}</b>${h.subtype ? ` <span class="x-dim">${esc(h.subtype)}</span>` : ""}` },
      { k: "sum", t: "Сумма", num: 1, cell: h=>Number(h.amt || 0) > 0 ? `<b>${fmtPay(h.amt)}</b>` : "-" },
    ], rows));
  }
  function notifPanel(){
    const all = S.operatorNotifications || [], fresh = all.filter(n=>n.status === "new"), rows = fresh.slice(0, 12);
    return panel("Уведомления", `${fresh.length ? btn("Прочитать все", "markOperatorNotificationsReadAll()", { icon: "check" }) : ""}${btn("Все уведомления", "showOperatorNotificationsHistory()", { icon: "clock" })}`, rows.length ? `<div class="x-notes">${rows.map(n=>{
      const kind = String(n.kind || ""), bad = kind.includes("rejected"), good = kind.includes("approved") || kind.includes("payroll_paid");
      const line = n.isShift ? `Период ${esc(n.shiftPeriodStart || "-")} - ${esc(n.shiftPeriodEnd || "-")}` : [n.model && n.model !== "-" ? n.model : "", n.type, n.subtype, n.amount ? fmtPay(n.amount) : ""].filter(Boolean).map(esc).join(" · ");
      return `<div class="x-notif"><i class="x-dot" style="background:var(--${bad ? "red" : good ? "green" : "blue"})"></i><div><b>${esc(n.title || "Уведомление")}</b><span>${esc(n.body || "")}${line ? ` · ${line}` : ""}</span></div><time>${fmtDT(n.decisionAt || n.createdAt)}</time>${n.screenToken ? btn("", `openIncomeScreen(${arg(n.screenToken)})`, { icon: "image", title: "Скрин" }) : ""}</div>`;
    }).join("")}</div>` : empty("Новых уведомлений нет"));
  }
  Pc.wrap("renderOpProfile", function(orig){
    const vm = typeof getProfileScreenVm === "function" ? getProfileScreenVm() : null, el = document.getElementById("page-profile");
    if(!vm || !el || S.isAdmin) return orig();
    const op = getCurrentOperator(), pack = vm.payroll || {}, cur = pack.payroll || MY_PAYROLL || {};
    const revenue = Number(cur.revenue_amount ?? op.earned ?? 0);
    const pay = Number(cur.operator_visible_amount ?? cur.display_amount ?? cur.base_amount ?? cur.total_amount ?? op.salary ?? 0);
    const last = cur.last_payout?.created_at || "", src = Array.isArray(pack.payouts) ? pack.payouts : (Array.isArray(vm.payouts) ? vm.payouts : MY_PAYOUTS);
    const payouts = (src.length ? src : (op.paid_history || [])).slice(0, 10);
    const pr = currentPayPeriodRange(), change = typeof ownChange === "function" ? ownChange(pr.from, pr.to) : null;
    const { goalInfo } = getOperatorTeamContext(op);
    const kpi = buildKpiRowsForMember(getOperatorTeamMember(op)?.member, op, goalInfo);
    Pc.paint(el, `<div class="x-page"><header class="x-head"><div class="x-hero-id">${opAva(op, 44)}<div><h1>${esc(op.name)}</h1><small>Оператор${op.online ? ` · <span class="x-green">на смене</span>` : ""}</small></div></div><div class="x-head-l"></div><div class="x-head-r">${btn("Журнал записей", "openOperatorJournal('all')", { icon: "list", kind: "primary" })}</div></header>
      ${stats([
        stat("К выплате сейчас", `<span class="x-green">${money(pay)}</span>`, `${esc(cur.period_label || "текущий период")}`, { main: 1 }),
        stat("Доход за период", money(revenue), change && change.pct != null ? `${Pc.delta(change.pct)} к ${esc(change.label)}` : ""),
        stat("Последняя выплата", last ? new Date(last).toLocaleDateString("ru-RU") : "-", ""),
        stat("KPI", kpi.hasGoal ? `${kpi.totalDone}/${kpi.totalTarget}` : "-", kpi.hasGoal ? "за период цели" : "цели не заданы"),
      ])}
      <div class="x-cols x-cols--wide"><div>${pendingPanel(op)}${notifPanel()}${panel("Мои выплаты", "", table("opPays", [
        { k: "per", t: "Период", cell: p=>`<b>${esc(p.period_label || p.periodLabel || "-")}</b>` },
        { k: "rev", t: "Доход", num: 1, cell: p=>money(p.revenue_amount ?? p.revenue) },
        { k: "sum", t: "Выплата", num: 1, cell: p=>`<b class="x-green">${money(p.total_amount ?? p.amt)}</b>` },
        { k: "st", t: "Статус", cell: p=>(p.status || "pending") === "paid" ? tag("выплачено", "green") : tag("ожидает", "gold") },
        { k: "at", t: "Дата", cell: p=>p.created_at ? fmtDT(p.created_at) : esc(p.date || "") },
      ], payouts, { empty: "Выплат ещё не было" }))}</div>
      <aside>${kpiPanel(kpi)}${_opBonusMount("bonus-mount-profile")}<div id="shift-cal-container" class="x-cal">${buildShiftCalHTML()}</div></aside></div></div>`);
    schedulePersist();
  });
})();
