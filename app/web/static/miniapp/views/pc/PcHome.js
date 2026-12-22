/* PC pages, part 5: Дашборд, Агентство, страница команды. */
(function initPcHome() {
  const { esc, arg, money, icon, btn, seg, head, stat, stats, panel, tag, table, empty, bar } = Pc;

  // ================================================================ dashboard
  const ruDay = (iso)=>{ const d = new Date(String(iso || "") + "T00:00:00"); return isNaN(d.getTime()) ? "" : d; };
  function datesLabel(a, b){
    const f = ruDay(a), t = ruDay(b);
    if(!f || !t) return "";
    const m = (d)=>d.toLocaleString("ru", { day: "numeric", month: "long" });
    return f.getMonth() === t.getMonth() && f.getFullYear() === t.getFullYear() ? (f.getDate() === t.getDate() ? m(f) : `${f.getDate()}-${m(t)}`) : `${m(f)} - ${m(t)}`;
  }
  const odPerson = (r, sub)=>Pc.person(_odPersonAva(r, 30), esc(r.name || "-"), sub);
  const HEALTH = { good: ["хорошо", "green"], attention: ["внимание", "gold"], risk: ["риск", "red"] };

  Pc.wrap("buildDashboardHtml", function(orig, vm){
    const sel = _ownerDashboardPeriod();
    const sn = vm.snapshot || {}, rev = sn.revenue || {}, net = sn.net_profit || {}, exp = sn.expenses || {}, br = _ownerDashboardExpenseBreakdown(vm) || {};
    const radar = vm.radar || {}, cmp = _dashboardComparison(vm), cur = cmp.current || {}, prev = cmp.previous || {};
    const pace = radar.pace || {}, fc = radar.forecast || {}, ops = pace.operators || {}, health = vm.health || {};
    const goal = Number(pace.goal_amount || 0), done = Number(pace.done_amount || rev.amount || 0), projected = Number(fc.projected || 0);
    const pct = goal > 0 ? Math.round(done / goal * 100) : 0, projPct = goal > 0 ? Math.round(projected / goal * 100) : 0;
    const left = Math.max(0, Number(fc.days_left || 0)), gapNow = Math.max(0, goal - done), need = left > 0 ? Math.round(gapNow / left) : 0;
    // The previous figure is counted for the same number of days: the label says exactly which.
    const prevDates = datesLabel(prev.from, prev.data_to || prev.to);
    const chip = ([k, l])=>`<button type="button" class="${sel.kind === k ? "active" : ""}" data-od-quick="${k}">${l}</button>`;

    const paceRows = [...(ops.ahead || []), ...(ops.on_track || []), ...(ops.behind || [])];
    const prevBy = new Map((prev.operators || []).map(o=>[String(o.name), Number(o.amount || 0)]));
    const curOps = (cur.operators || []);
    const people = paceRows.length ? paceRows : curOps.map(o=>({ ...o, total: o.amount }));
    const paceTag = (r)=>{
      const p = Number(r.pace_percent || 0);
      if(!r.target) return `<span class="x-dim">без цели</span>`;
      return p >= 110 ? tag(`опережает, ${Math.round(p)}%`, "green") : p >= 90 ? tag("по плану", "") : tag(`отстаёт, ${Math.round(p)}%`, "red");
    };
    const peopleTable = table("dashOps", [
      { k: "name", t: "Чатер", val: r=>String(r.name), cell: r=>odPerson(r) },
      { k: "sum", t: "Внесено", num: 1, val: r=>Number(r.total || 0), cell: r=>`<b class="x-green">${money(r.total)}</b>` },
      { k: "goal", t: "Цель", num: 1, val: r=>Number(r.target || 0), cell: r=>r.target ? money(r.target) : `<span class="x-dim">-</span>` },
      { k: "pct", t: "Выполнено", w: "150px", val: r=>Number(r.pct || 0), cell: r=>r.target ? `<div class="x-share">${bar(r.pct)}<span>${Math.round(r.pct || 0)}%</span></div>` : "" },
      { k: "pace", t: "Темп", val: r=>Number(r.pace_percent || 0), cell: paceTag },
      prev.operators && prev.operators.length && { k: "prev", t: prevDates || "Раньше", num: 1, val: r=>prevBy.get(String(r.name)) || 0, cell: r=>{ const p = prevBy.get(String(r.name)); return p == null ? `<span class="x-dim">-</span>` : money(p); } },
    ], people, { sort: ["sum", -1], empty: "За период никто не вносил" });

    const mm = vm.money_map || {}, channels = (mm.channels || []), ofModels = mm.onlyfans_models || [];
    const mmTotal = Number(mm.total || rev.amount || 0);
    const ofSum = (ofModels.length ? ofModels : channels.filter(r=>String(r.channel_key || r.key || "").toLowerCase() === "standard")).reduce((s, r)=>s + Number(r.amount || 0), 0);
    const sources = [{ label: "OnlyFans", amount: ofSum }, ...channels.filter(r=>String(r.channel_key || r.key || "").toLowerCase() !== "standard")].filter(r=>Number(r.amount || 0) > 0).sort((a, b)=>Number(b.amount) - Number(a.amount));
    const src = (r, i)=>`<div class="x-rowbar"><div><span>${esc(r.label || r.name || "-")}</span><b>${money(r.amount)}<i>${mmTotal > 0 ? Math.round(Number(r.amount || 0) / mmTotal * 100) : 0}%</i></b></div>${bar(mmTotal > 0 ? Number(r.amount || 0) / mmTotal * 100 : 0, i)}</div>`;
    const expGroups = [["Зарплаты", Number(exp.payroll || 0), "x-red"], ["На моделей", Number((br.models || {}).total || 0), ""], ["Прочие", Number((br.other || {}).total || 0), ""]];
    const expRows = [...((br.models || {}).groups || []), ...((br.other || {}).groups || [])].slice().sort((a, b)=>Number(b.total || b.amount || 0) - Number(a.total || a.amount || 0)).slice(0, 6);
    const hv = (o, k)=>{ const s = HEALTH[(o || {}).status] || HEALTH.risk; return { v: k === "margin" ? `${Math.round(Number((o || {}).percent || 0))}%` : Math.round(Number((o || {}).score || 0)), t: s[1] }; };
    const hRow = (l, o, k, note)=>{ const h = hv(o, k); const p = k === "margin" ? Number((o || {}).percent || 0) : Number((o || {}).score || 0); return `<div class="x-health"><span>${l}</span>${bar(p, `var(--${h.t === "gold" ? "gold" : h.t})`)}<b class="x-${h.t}">${h.v}</b>${note ? `<small>${note}</small>` : ""}</div>`; };
    const hs = HEALTH[health.status] || HEALTH.risk;
    const models = ((vm.top_bottom || {}).models || []);

    return `<div class="phone-wrap x-page"><header class="x-head"><h1>Дашборд</h1><div class="x-head-l"></div><div class="x-head-r"><div class="od-dashboard-periods x-seg">${[["today", "Сегодня"], ["first_half", "1-15"], ["second_half", "16-конец"], ["month", "Месяц"], ["custom", "Период"]].map(chip).join("")}</div></div></header>
    <div class="scroll-area" id="owner-dashboard-body">
      ${stats([
        stat("Выручка", `<span class="x-green">${money(rev.amount)}</span>`, `${Pc.delta(rev.delta_pct)} ${prevDates ? `к ${prevDates}` : ""}`, { main: 1 }),
        stat("Чистая прибыль", money(net.amount), `маржа ${Number(net.margin_pct || 0)}%`, { tone: Number(net.amount || 0) >= 0 ? "green" : "red" }),
        stat("Расходы", money(exp.total), `ЗП ${money(exp.payroll)} · прочее ${money(exp.operating)}`, { tone: "gold" }),
        stat("Прогноз", money(projected), goal > 0 ? `${projPct}% от цели` : "цель не задана"),
        stat("Нужно в день", goal > 0 && left > 0 ? money(need) : "-", goal > 0 ? `осталось ${money(gapNow)} · ${left} дн.` : ""),
      ])}
      ${goal > 0 ? `<div class="x-goal"><span>Цель <b>${money(goal)}</b></span><div class="x-goalbar"><i style="width:${Math.min(100, pct)}%"></i><u style="left:${Math.min(100, projPct)}%" title="Прогноз ${money(projected)}"></u></div><b>${pct}%</b></div>` : ""}
      <div class="x-cols x-cols--wide"><div>
        ${panel("Чатеры", `<span class="x-dim">${esc(cur.label || "")}</span>`, peopleTable)}
        ${models.length ? panel("Модели", "", table("dashModels", [
          { k: "name", t: "Модель", val: m=>String(m.name), cell: m=>`<b>${esc(m.name)}</b>` },
          { k: "sum", t: "Выручка", num: 1, val: m=>Number(m.amount || 0), cell: m=>`<b class="x-green">${money(m.amount)}</b>` },
          { k: "prev", t: prevDates || "Раньше", num: 1, val: m=>Number(m.previous_amount || 0), cell: m=>m.previous_amount == null ? "-" : money(m.previous_amount) },
          { k: "d", t: "Изменение", num: 1, val: m=>Number(m.delta_pct == null ? -1e9 : m.delta_pct), cell: m=>Pc.delta(m.delta_pct) || `<span class="x-dim">-</span>` },
        ], models, { sort: ["sum", -1] })) : ""}
      </div><aside>
        ${panel("Состояние агентства", tag(hs[0], hs[1]), `<div class="x-score"><b class="x-${hs[1]}">${Math.round(Number(health.score || 0))}</b><span>из 100${health.attention_count ? `<br>${health.attention_count} ${health.attention_count === 1 ? "зона требует" : "зоны требуют"} внимания` : ""}</span></div>
          ${hRow("Выручка", health.revenue)}${hRow("Маржа", health.margin, "margin")}${hRow("Команда", health.team, "", (health.team || {}).attention_count ? `отстают: ${health.team.attention_count} из ${health.team.operator_count}` : "")}${hRow("Модели", health.models, "", (health.models || {}).attention_count ? `просели: ${health.models.attention_count} из ${health.models.model_count}` : "")}`)}
        ${panel("Откуда выручка", `<b>${money(mmTotal)}</b>`, sources.length ? `<div class="x-rows">${sources.map(r=>src(r)).join("")}</div>` : empty("Нет данных"))}
        ${panel("Расходы", `<b>${money(exp.total)}</b>`, `<div class="x-rows">${expGroups.map(([l, v])=>`<div class="x-kv"><span>${l}</span><b>${money(v)}</b></div>`).join("")}${expRows.length ? `<div class="x-line"></div>${expRows.map(g=>`<div class="x-kv x-kv--s"><span>${esc(g.label || g.name || g.key || "-")}</span><b>${money(g.total != null ? g.total : g.amount)}</b></div>`).join("")}` : ""}</div>`)}
      </aside></div>
    </div></div>`;
  });

  // ================================================================ agency
  function goalInfo(){
    const g = AGENCY_GOAL || {}, d = getLoadedTeamDashboard();
    const combined = Number(g.combined_goal_amount || 0), canonical = combined > 0 ? combined : Number(g.goal_amount || 0);
    const goal = Number(g.display_goal_amount ?? g.combined_goal_amount ?? g.goal_amount ?? 0), total = Number(g.display_total ?? g.month_total ?? g.total ?? 0), monthTotal = Number(g.month_total ?? total);
    const kinds = ["first_half", "second_half", "total"];
    const active = kinds.includes(String(g.selected_period)) ? String(g.selected_period) : kinds.includes(String(g.display_mode)) ? String(g.display_mode) : (g.current_period === "second_half" ? "second_half" : "total");
    const from = g.display_from || g.date_from, to = g.display_to || g.date_to;
    return { g, goal, total, active, from, to, done: canonical > 0 && monthTotal >= canonical, canFix: !!g.can_fix, canEdit: !!AGENCY_GOAL_CAN_EDIT, owner: String(d.role || "").toLowerCase() !== "teamlead" };
  }
  function goalPanel(){
    const { g, goal, total, active, from, to, done, canFix, canEdit, owner } = goalInfo();
    const pct = goal > 0 ? Math.round(total / goal * 100) : 0;
    const teams = getLoadedTeamDashboard().teams || [];
    const sumT = teams.reduce((s, t)=>s + Math.max(0, teamDone(t)), 0);
    return `<section class="x-panel x-hero"><div class="x-hero-top"><div class="x-hero-id">${agencyGoalAvatarHtml()}<div><h2>Цель агентства</h2><small>${from && to ? `${fmtAgencyGoalDate(from)} - ${fmtAgencyGoalDate(to)} · ${esc(goalDaysRemainingText(from, to))}` : ""}</small></div></div>
        <div class="x-panel-r">${seg([["first_half", "1-15"], ["second_half", "16-31"], ["total", "Месяц"]], active, v=>`selectAgencyGoalPeriod('${v}')`)}${canEdit && owner ? btn("История", "showAgencyGoalHistorySheet()", { icon: "clock" }) : ""}${canEdit ? btn("Изменить", "showAgencyGoalEditSheet()", { icon: "edit" }) : ""}${canEdit && canFix ? btn(g.reached ? "Завершить достигнутую цель" : "Завершить истекшую цель", "fixAgencyGoal()", { kind: "primary" }) : ""}</div></div>
      <div class="x-hero-main"><div class="x-hero-sum"><b>${money(total)}</b><span>из ${money(goal)}</span></div>
        <div class="x-hero-bar"><div class="x-goalbar x-goalbar--big"><i style="width:${Math.min(100, pct)}%"></i></div><div><span>${done ? "Цель достигнута" : `Осталось ${money(Math.max(0, goal - total))}`}</span><b>${pct}%</b></div></div>
        <dl><div><dt>OnlyFans</dt><dd>${money(g.standard_amount)}</dd></div><div><dt>Crypto</dt><dd>${money(g.alt_amount)}</dd></div><div><dt>KPI</dt><dd>${Number(g.kpi_count || 0)}</dd></div></dl></div>
      ${teams.length > 1 && sumT > 0 ? `<div class="x-split"><div>${teams.map(t=>`<i style="flex:${Math.max(1, Math.round(teamDone(t)))} 1 0;background:${esc(ownerTeamColorV2(t))}"></i>`).join("")}</div><p>${teams.map(t=>`<span><i class="x-dot" style="background:${esc(ownerTeamColorV2(t))}"></i>${esc(ownerTeamNameV2(t))} <b>${Math.round(teamDone(t) / sumT * 100)}%</b></span>`).join("")}</p></div>` : ""}</section>`;
  }
  function memberTable(team, wide){
    const members = teamOps(team).filter(m=>m.is_active !== false || ownerTeamMemberDoneV2(m) > 0);
    const sumOf = members.reduce((s, m)=>s + ownerTeamMemberDoneV2(m), 0);
    return table("team" + (wide ? "W" : "") + String(team.id).slice(0, 8), [
      { k: "name", t: "Оператор", val: m=>String(m.name || ""), cell: m=>`<span class="x-on${teamOperatorIsOnShift(m) ? " on" : ""}" title="${teamOperatorIsOnShift(m) ? "на смене" : "не на смене"}">${Pc.person(teamMemberAva(m, team, 30), esc(m.name || "Оператор"))}</span>` },
      { k: "sum", t: "Внесено", num: 1, val: m=>ownerTeamMemberDoneV2(m), cell: m=>`<b class="x-green">${money(ownerTeamMemberDoneV2(m))}</b>` },
      { k: "goal", t: "Цель", num: 1, val: m=>ownerTeamMemberTargetV2(m), cell: m=>ownerTeamMemberTargetV2(m) > 0 ? money(ownerTeamMemberTargetV2(m)) : `<span class="x-dim">-</span>` },
      { k: "pct", t: "Выполнено", w: wide ? "190px" : "120px", val: m=>ownerTeamMemberTargetV2(m) > 0 ? ownerTeamMemberDoneV2(m) / ownerTeamMemberTargetV2(m) : -1, cell: m=>{ const g = ownerTeamMemberTargetV2(m), p = g > 0 ? Math.round(ownerTeamMemberDoneV2(m) / g * 100) : 0; return g > 0 ? `<div class="x-share">${bar(p, ownerTeamColorV2(team))}<span>${p}%</span></div>` : ""; } },
      { k: "std", t: "OnlyFans", num: 1, val: m=>ownerTeamMemberStandardV2(m), cell: m=>money(ownerTeamMemberStandardV2(m)) },
      { k: "alt", t: "Crypto", num: 1, val: m=>ownerTeamMemberAltV2(m), cell: m=>money(ownerTeamMemberAltV2(m)) },
      { k: "kpi", t: "KPI", num: 1, val: m=>ownerTeamMemberKpiCountV2(m), cell: m=>ownerTeamMemberKpiCountV2(m) },
      wide && { k: "share", t: "Доля", num: 1, val: m=>ownerTeamMemberDoneV2(m), cell: m=>`${sumOf > 0 ? Math.round(ownerTeamMemberDoneV2(m) / sumOf * 100) : 0}%` },
    ], members, { sort: ["sum", -1], empty: "Состав пока пустой", click: m=>`openTeamOpStats(${Number(m.telegram_id || 0)},${arg(String(team.id))},${arg(String(m.operator_id || ""))})` });
  }
  function teamPanel(team, o){
    o = o || {};
    const done = teamDone(team), goal = teamGoalAmount(team), pct = goal > 0 ? Math.round(done / goal * 100) : 0, m = teamGoalPeriodMetrics(team), gl = team.goal || {};
    const ops = teamOps(team), mt = team.metrics || {};
    return `<section class="x-panel x-teambox" style="--team:${esc(ownerTeamColorV2(team))}"><div class="x-panel-h"><div class="x-hero-id">${teamAvatarHtml(team, 40)}<div><h2>${esc(ownerTeamNameV2(team))}</h2><small>${esc(ownerTeamLeadLabelV2(team))}</small></div></div>
        <div class="x-panel-r"><span class="x-dim">на смене <b>${teamOnlineCount(ops)}/${ops.length}</b></span>${o.readonly ? tag("только просмотр") : o.edit ? btn("Изменить", o.edit, { icon: "edit" }) : ""}${btn("Открыть", `openTeamDetailSubpage(${arg(String(team.id))})`, { icon: "right" })}</div></div>
      <div class="x-teamgoal"><div><b class="x-green">${money(done)}</b><span>из ${money(goal)}</span></div><div class="x-goalbar"><i style="width:${Math.min(100, pct)}%;background:var(--team)"></i></div><b>${pct}%</b><span class="x-dim">${esc(goalDaysRemainingText(gl.date_from, gl.date_to))} · ${money(m.avg)} в день</span></div>
      ${memberTable(team)}</section>`;
  }
  const toolbar = (d, o)=>{
    const free = Number(d.free_operators_count || 0), jr = (Array.isArray(S.teamArchive) ? S.teamArchive.length : 0) + (Array.isArray(S.teamRosterEvents) ? S.teamRosterEvents.length : 0);
    return (free > 0 ? btn("Без команды", "showFreeOperatorsSheet()", { icon: "users", badge: free }) : "") + (o.journal && canViewTeamJournal() ? btn("Журнал команд", "showTeamArchiveSheet()", { icon: "list", badge: jr || "" }) : "")
      + (AGENCY_GOAL_CAN_EDIT && o.create ? btn("", "showAgencySettingsSheet()", { icon: "gear", title: "Название и фото агентства" }) : "") + (o.create && (d.teams || []).length > 1 ? btn("", "Pc.reorderTeams()", { icon: "sort", title: "Порядок команд" }) : "") + (o.create ? btn("Создать команду", "showOwnerTeamSheetV2()", { icon: "plus", kind: "primary" }) : "");
  };
  Pc.reorderTeams = function(){ S.teamsReorderMode = true; S.teamsReorderContext = "owner-all"; renderStats(); };

  Pc.wrap("renderOwnerStatsPageV2Loaded", function(orig){
    if(S.teamsReorderMode) return orig();
    const el = document.getElementById("page-stats"), d = getLoadedTeamDashboard(), teams = d.teams || [];
    Pc.paint(el, `<div class="x-page">${head("Агентство", `<span class="x-dim">${teams.length} ${teams.length === 1 ? "команда" : "команды"} · ${(d.operators || []).length} операторов</span>`, toolbar(d, { journal: 1, create: 1 }))}${goalPanel()}
      <div class="x-teams">${teams.map(t=>teamPanel(t, { edit: `showOwnerTeamSheetV2(${arg(String(t.id))})` })).join("") || panel("", "", empty("Команд пока нет"))}</div></div>`);
    const reopen = S.ownerSelectedTeamId || "";
    if(reopen){ const t = teams.find(x=>String(x.id) === String(reopen)); if(t && !(typeof isSubpageStackActive === "function" && isSubpageStackActive())) openTeamDetailSubpage(t.id, { replace: true }); else if(!t) S.ownerSelectedTeamId = null; }
  });

  Pc.wrap("renderTeamleadStatsPage", function(orig){
    const d = getLoadedTeamDashboard(), teams = d.teams || [], el = document.getElementById("page-stats");
    if(!teams.length || S.teamsReorderMode || !el) return orig();
    const mine = (d.editable_team_ids || []).map(String);
    const own = teams.filter(t=>mine.includes(String(t.id))), rest = d.can_view_all_teams ? teams.filter(t=>!mine.includes(String(t.id))) : [];
    if(!own.length && !rest.length) return orig();
    Pc.paint(el, `<div class="x-page">${head("Агентство", `<span class="x-dim">${own.length ? "ваши команды и агентство" : "просмотр команд"}</span>`, toolbar(d, { journal: d.can_view_all_teams }))}${goalPanel()}
      <div class="x-teams">${own.map(t=>teamPanel(t, { edit: `showTeamleadTeamSheetV2(${arg(String(t.id))})` })).join("")}${rest.map(t=>teamPanel(t, { readonly: 1 })).join("")}</div></div>`);
  });

  // Team page: goal, days and the whole roster at once.
  Pc.wrap("renderTeamDetailSubpageContent", function(orig, team){
    const ownerView = isTeamOwnerView(), canGoal = canEditTeam(team), canMembers = ownerView || (canGoal && !!team.can_lead_manage_members);
    const m = teamGoalPeriodMetrics(team), done = teamDone(team), goal = teamGoalAmount(team), mt = team.metrics || {}, pct = goal > 0 ? Math.round(done / goal * 100) : 0;
    const acts = document.createElement("template");
    acts.innerHTML = orig(team);
    const phoneActs = acts.content.querySelector(".team-card-detail-bottom-actions, .goal-v3-actions");
    const day = (r)=>r && r.date ? new Date(r.date).toLocaleDateString("ru-RU", { day: "numeric", month: "long" }) : "";
    return `<div class="x-page x-page--sub" style="--team:${esc(ownerTeamColorV2(team))}"><div class="x-panel-h x-subhead"><div class="x-hero-id">${teamAvatarHtml(team, 48)}<div><h1>${esc(ownerTeamNameV2(team))}</h1><small>${esc(ownerTeamLeadLabelV2(team))} · на смене ${teamOnlineCount(teamOps(team))} из ${teamOps(team).length}</small></div></div>
        <div class="x-panel-r x-phoneacts">${phoneActs ? Array.from(phoneActs.querySelectorAll("button")).map(b=>btn(b.innerHTML, esc(b.getAttribute("onclick") || ""), { disabled: b.disabled || b.classList.contains("is-muted") && !b.getAttribute("onclick") })).join("") : ""}${canMembers ? btn("Состав", ownerView ? `showOwnerTeamSheetV2(${arg(String(team.id))})` : `showTeamleadTeamSheetV2(${arg(String(team.id))})`, { icon: "users" }) : ""}</div></div>
      ${stats([stat("Внесено", `<span class="x-green">${money(done)}</span>`, `${pct}% из ${money(goal)}`, { main: 1 }), stat("Осталось", money(Math.max(0, goal - done)), esc(goalDaysRemainingText((team.goal || {}).date_from, (team.goal || {}).date_to))), stat("В среднем за день", money(m.avg), ""), stat("Лучший день", money(m.best), day(m.bestRow), { tone: "green" }), stat("Худший день", money(m.worst), day(m.worstRow), { tone: "red" })])}
      <div class="x-goal"><span>Цель <b>${money(goal)}</b></span><div class="x-goalbar"><i style="width:${Math.min(100, pct)}%;background:var(--team)"></i></div><b>${pct}%</b></div>
      ${panel("По дням", `<span class="x-dim">OnlyFans ${money(mt.standard_amount)} · Crypto ${money(mt.alt_amount)} · KPI ${Number(mt.kpi_count || 0)}</span>`, `<div style="position:relative;height:220px;padding:0 16px 14px"><canvas id="team-period-chart"></canvas></div>`)}
      ${panel("Операторы", "", memberTable(team, true))}<div id="insight-banners-team" class="insight-banners-stack"></div></div>`;
  });
  Pc.repaintSub = function(){
    const id = S.ownerSelectedTeamId;
    const team = id && (getLoadedTeamDashboard().teams || []).find(t=>String(t.id) === String(id));
    if(team && typeof updateActiveSubpageRender === "function") updateActiveSubpageRender("team:" + team.id, ()=>renderTeamDetailSubpageContent(team));
  };
})();
