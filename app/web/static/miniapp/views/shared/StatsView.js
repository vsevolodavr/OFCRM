// ═══════════════════════════════════════════════════════════════
// STATS PAGE
// ═══════════════════════════════════════════════════════════════
let _dailyChartInst=null;

async function loadTeamDashboard(force=false){
  if(!force && S.teamDashboard && S.teamDashboardLoaded) return S.teamDashboard;
  const r = await TeamApi.teamDashboard();
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok) throw new Error(d.error || "team_dashboard_failed");
  S.teamDashboard = d;
  S.teamDashboardLoaded = true;
  return d;
}

function getLoadedTeamDashboard(){
  return S.teamDashboard || {teams:[], operators:[], is_owner:false, role:"operator", period:{}, agency_name:"OFBOT"};
}

function isTeamOwnerView(){
  const d = getLoadedTeamDashboard();
  return !!(d.is_owner || d.can_edit_all_teams || String(d.role || "") === "owner");
}

function agencyNameLabel(){
  return String(getLoadedTeamDashboard().agency_name || "OFBOT");
}

function canEditTeam(team){
  const d = getLoadedTeamDashboard();
  if(isTeamOwnerView()) return true;
  return (d.editable_team_ids || []).map(String).includes(String(team?.id || ""));
}

function teamOps(team){ return team?.members || []; }
function teamDone(team){ return Number(team?.metrics?.total_amount || 0); }
function teamGoalAmount(team){ return Number(team?.goal?.goal_amount || 0); }
function teamKpiGoal(team){ return Number(team?.goal?.kpi_goal || 0); }
function teamPct(team){ return Math.round(teamDone(team) / Math.max(1, teamGoalAmount(team)) * 100); }
function teamLead(team){ return team?.teamlead || null; }
function teamMemberDone(op){ return Number(op?.metrics?.standard_amount || 0) + Number(op?.metrics?.alt_amount || 0); }
function teamPeriodLabel(){
  const p = getLoadedTeamDashboard().period || {};
  return p.date_from && p.date_to ? `${String(p.date_from).slice(5)} - ${String(p.date_to).slice(5)}` : "Текущий период";
}
function teamStatus(team){
  const p = teamPct(team);
  if(p >= 100) return {label:"over plan", cls:"green", color:"var(--green)"};
  if(p < 55) return {label:"отстает", cls:"orange", color:"var(--orange)"};
  return {label:"идет по плану", cls:"blue", color:"var(--blue)"};
}
function teamInitial(team){ return (team?.avatar || team?.name || "T").slice(0,2).toUpperCase(); }
function teamGoalDaysLeft(){ return "3 дн. осталось"; }
function teamDashboardTotals(teams){
  const standard = teams.reduce((s,t)=>s+Number(t.metrics?.standard_amount||0),0);
  const alt = teams.reduce((s,t)=>s+Number(t.metrics?.alt_amount||0),0);
  const goal = teams.reduce((s,t)=>s+teamGoalAmount(t),0);
  const kpi = teams.reduce((s,t)=>s+Number(t.metrics?.kpi_count||0),0);
  const kpiGoal = teams.reduce((s,t)=>s+teamKpiGoal(t),0);
  return {standard, alt, done: standard + alt, goal, kpi, kpiGoal, pct: Math.round((standard + alt) / Math.max(1, goal) * 100)};
}

function stage4StateKey(scope, teamId, period){
  return `${scope || "agency"}:${teamId || "all"}:${period || "day"}`;
}

async function loadStage4Insights(scope, teamId, period){
  const key = stage4StateKey(scope, teamId, period);
  S.stage4Insights = S.stage4Insights || {};
  const cached = S.stage4Insights[key];
  if(cached && (Date.now() - Number(cached.ts || 0)) < 30000) return cached;
  const [lRes, aRes, rRes, sRes] = await Promise.all([
    TeamApi.leaderboard(period || "day", scope, teamId),
    TeamApi.activityFeed(teamId, 25),
    TeamApi.riskSummary(teamId),
    TeamApi.stage4Analytics(period || "day"),
  ]);
  const [l, a, r, s4] = await Promise.all([
    lRes.json().catch(()=>({ok:false})),
    aRes.json().catch(()=>({ok:false})),
    rRes.json().catch(()=>({ok:false})),
    sRes.json().catch(()=>({ok:false})),
  ]);
  const data = {
    ts: Date.now(),
    leaderboard: l.ok ? (l.items || []) : [],
    activity: a.ok ? (a.items || []) : [],
    risk: r.ok ? (r.items || []) : [],
    analytics: s4.ok ? s4 : {},
  };
  S.stage4Insights[key] = data;
  return data;
}

function stage4EventText(item){
  const t = String(item.event_type || "");
  const op = item.operator_name || "Оператор";
  const team = item.team_name || "команда";
  const amt = Number(item.amount || 0);
  if(t === "big_sale_1000_plus") return `${op} (${team}) внес ${fmtA(amt)} — крупный чек`;
  if(t === "big_sale_600_plus") return `${op} (${team}) внес ${fmtA(amt)} — чек 600+`;
  if(t === "big_sale_500_plus") return `${op} (${team}) внес ${fmtA(amt)} — чек 500+`;
  if(t === "kpi_goal_hit") return `${op} (${team}) закрыл KPI`;
  if(t === "kpi_day_3_plus") return `${op} (${team}) сделал 3+ KPI за день`;
  if(t === "team_goal_hit") return `${team} закрыла цель команды`;
  if(t === "agency_goal_hit") return `${team} внесла вклад в цель агентства`;
  if(t === "income_approved") return `${op} (${team}) внес ${fmtA(amt)}`;
  return `${op} (${team}) — достижение`;
}

function stage4RenderLeaderboard(items){
  if(!items.length) return `<div class="small muted">Пока нет данных за день.</div>`;
  return items.slice(0,5).map((x, idx)=>`<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06)">
    <div style="font-size:12px"><b>${x.rank || (idx+1)}.</b> ${x.name || "—"}<div class="mini muted">до след. места: ${fmtA(x.gap_to_next_rank || 0)} • до топ-3: ${fmtA(x.gap_to_top3 || 0)}</div></div>
    <div style="font-size:12px;color:var(--blue);font-weight:800">${fmtA(x.amount || 0)}</div>
  </div>`).join("");
}

function stage4RenderRisk(items){
  if(!items.length) return `<div class="small muted">Рисков не найдено.</div>`;
  return items.slice(0,4).map((x)=>`<div style="padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:12px">
    <span style="color:${x.severity==='red'?'#f87171':'#f59e0b'};font-weight:800">${x.operator_name || "Оператор"}:</span>
    <span>${(x.flags||[]).map(f=>f.title).filter(Boolean).join(", ") || "внимание"}</span>
  </div>`).join("");
}

function stage4RenderActivity(items){
  if(!items.length) return `<div class="small muted">Событий пока нет.</div>`;
  return `<div style="display:flex;flex-direction:column;gap:6px">${items.slice(0,10).map((x)=>`<div style="font-size:12px;line-height:1.35;color:#cbd5e1"><span style="color:#60a5fa;font-weight:700">•</span> ${stage4EventText(x)}</div>`).join("")}</div>`;
}

function stage4RenderAdvancedAnalytics(data){
  const analytics = data.analytics || {};
  const heatmap = analytics.heatmap || [];
  const ops = analytics.operators || [];
  const mvp = analytics.mvp || null;
  const bestHour = heatmap.slice().sort((a,b)=>Number(b.amount_total||0)-Number(a.amount_total||0))[0];
  const bestEfficiency = ops.slice().filter(x=>x.efficiency_per_hour!=null).sort((a,b)=>Number(b.efficiency_per_hour||0)-Number(a.efficiency_per_hour||0))[0];
  const growing = ops.filter(x=>x.momentum==="growing").slice(0,3);
  const streak = ops.slice().sort((a,b)=>Number(b.streak?.current_kpi_streak||0)-Number(a.streak?.current_kpi_streak||0))[0];
  return `<div class="card">
    <div class="ct">Расширенная аналитика</div>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
      <div class="metric-tile"><div class="mini muted">MVP</div><div style="font-weight:900">${mvp ? escapeHtml(mvp.operator_name || "Оператор") : "—"}</div><div class="mini muted">${mvp ? fmtA(mvp.amount_total || 0) : ""}</div></div>
      <div class="metric-tile"><div class="mini muted">Лучший час</div><div style="font-weight:900">${bestHour ? `${String(bestHour.hour).padStart(2,"0")}:00` : "—"}</div><div class="mini muted">${bestHour ? fmtA(bestHour.amount_total || 0) : ""}</div></div>
      <div class="metric-tile"><div class="mini muted">Эффективность</div><div style="font-weight:900">${bestEfficiency ? escapeHtml(bestEfficiency.operator_name || "Оператор") : "—"}</div><div class="mini muted">${bestEfficiency ? `${fmtA(bestEfficiency.efficiency_per_hour || 0)}/ч` : ""}</div></div>
      <div class="metric-tile"><div class="mini muted">Серия KPI</div><div style="font-weight:900">${streak ? escapeHtml(streak.operator_name || "Оператор") : "—"}</div><div class="mini muted">${streak ? `${streak.streak?.current_kpi_streak || 0} дней` : ""}</div></div>
    </div>
    <div style="margin-top:10px;font-size:12px;line-height:1.45;color:#cbd5e1">
      ${growing.length ? growing.map(x=>`<div><span style="color:#4ade80;font-weight:900">Разгон:</span> ${escapeHtml(x.operator_name || "Оператор")} ${x.growth_pct==null?"":`+${x.growth_pct}%`}</div>`).join("") : `<span class="muted">Динамика появится после накопления данных.</span>`}
    </div>
  </div>`;
}

async function renderStage4Panels(targetId, scope, teamId){
  const el = document.getElementById(targetId);
  if(!el) return;
  S.stage4Period = S.stage4Period || "day";
  el.innerHTML = `<div class="card"><div class="small muted">Загрузка аналитики...</div></div>`;
  try{
    const data = await loadStage4Insights(scope, teamId, S.stage4Period);
    el.innerHTML = `
      <div class="card">
        <div class="between" style="margin-bottom:8px">
          <div class="ct" style="margin:0">Лидерборд</div>
          <div class="row" style="gap:6px">
            <button class="btn dark" style="width:auto;padding:4px 8px;font-size:10px;${S.stage4Period==='day'?'border-color:rgba(96,165,250,.45);color:#93c5fd;':''}" onclick="S.stage4Period='day';renderStage4Panels('${targetId}','${scope}','${teamId || ""}')">День</button>
            <button class="btn dark" style="width:auto;padding:4px 8px;font-size:10px;${S.stage4Period==='week'?'border-color:rgba(96,165,250,.45);color:#93c5fd;':''}" onclick="S.stage4Period='week';renderStage4Panels('${targetId}','${scope}','${teamId || ""}')">Неделя</button>
            <button class="btn dark" style="width:auto;padding:4px 8px;font-size:10px;${S.stage4Period==='month'?'border-color:rgba(96,165,250,.45);color:#93c5fd;':''}" onclick="S.stage4Period='month';renderStage4Panels('${targetId}','${scope}','${teamId || ""}')">Месяц</button>
          </div>
        </div>
        ${stage4RenderLeaderboard(data.leaderboard)}
      </div>
      <div class="card"><div class="ct">Risk zone</div>${stage4RenderRisk(data.risk)}</div>
      <div class="card"><div class="ct">Лента достижений</div>${stage4RenderActivity(data.activity)}</div>
      ${stage4RenderAdvancedAnalytics(data)}`;
  }catch(_e){
    el.innerHTML = `<div class="card"><div class="small muted">Не удалось загрузить аналитические блоки.</div></div>`;
  }
}

async function renderAdminStage4Panels(){
  let scope = "agency";
  let teamId = null;
  try{
    const d = await loadTeamDashboard(false);
    const editable = (d.editable_team_ids || []).map(String);
    if(!isTeamOwnerView() && editable.length){
      scope = "team";
      teamId = editable[0];
    }
  }catch(_e){}
  renderStage4Panels("stage4-admin-panels", scope, teamId);
}


function ownerTeamNameV2(team){ return String(team?.name || "Команда"); }
function ownerTeamColorV2(team){ return String(team?.color || "#60a5fa"); }
function ownerTeamIconV2(team){ return String(team?.avatar || team?.icon || ownerTeamNameV2(team).slice(0,2) || "T").slice(0,2).toUpperCase(); }
function ownerTeamLeadNameV2(team){ return teamLead(team)?.name || "не назначен"; }
function ownerTeamMemberTargetV2(op){ return Number(op?.target_amount || 0); }
function ownerTeamMemberDoneV2(op){ return Number(op?.metrics?.standard_amount || 0) + Number(op?.metrics?.alt_amount || 0); }
function ownerTeamStatusV2(team){
  const p = teamPct(team);
  if(p >= 100) return ["over plan", "green"];
  if(p < 55) return ["отстает", "orange"];
  return ["идет по плану", "blue"];
}
function ownerTeamPeriodV2(){
  const p = getLoadedTeamDashboard().period || {};
  return p.date_from && p.date_to ? `${String(p.date_from).slice(5)} - ${String(p.date_to).slice(5)}` : teamPeriodLabel();
}
function ownerAgencyGoalV3(){
  const g = AGENCY_GOAL || {};
  const goal = Number(g.goal_amount || 0);
  const total = Number(g.total || 0);
  const pct = goal > 0 ? Math.round(total / goal * 100) : 0;
  const teams = (getLoadedTeamDashboard().teams || []);
  const totals = {
    standard: Number(g.standard_amount || 0),
    alt: Number(g.alt_amount || 0),
    kpi: Number(g.kpi_count || 0),
    kpiGoal: teamDashboardTotals(teams).kpiGoal,
  };
  const canEdit = !!AGENCY_GOAL_CAN_EDIT;
  const period = g.date_from && g.date_to ? `${fmtAgencyGoalDate(g.date_from)} - ${fmtAgencyGoalDate(g.date_to)}` : ownerTeamPeriodV2();
  const canFix = !!g.can_fix;
  const finishLabel = g.reached ? "Завершить достигнутую цель" : "Завершить истекшую цель";
  const finish = canEdit && canFix ? `<button class="btn green" onclick="fixAgencyGoal()" style="margin-top:10px">${finishLabel}</button>` : "";
  return `<div class="card goal-card-v3 agency-goal">
    <div class="goal-v3-head">
      <div class="goal-v3-title">Цель агентства</div>
      <div class="goal-v3-actions">
        <div class="goal-v3-period">${period}</div>
        ${canEdit ? `<button class="btn dark goal-v3-btn" onclick="showAgencyGoalHistorySheet()">История</button><button class="btn dark goal-v3-btn" onclick="showAgencyGoalEditSheet()">Изменить</button>` : ""}
      </div>
    </div>
    <div class="goal-v3-body">
      <div><div class="goal-v3-label">Цель</div><div class="goal-v3-target">${fmtA(goal)}</div></div>
      <div class="goal-v3-percent">${pct}%</div>
    </div>
    <div class="goal-v3-progress-wrap">
      <div class="goal-v3-earned">Внесено ${fmtA(total)}</div>
      <div class="goal-v3-left">Осталось ${fmtA(Math.max(0, goal-total))}</div>
      <div class="goal-v3-progress"><div style="width:${Math.min(100, Math.max(0, pct))}%"></div></div>
    </div>
    <div class="goal-v3-meta"><span>${teams.length} команды · ${(getLoadedTeamDashboard().operators||[]).length} операторов</span><span></span></div>
    <div class="metrics"><div class="metric"><div class="label">Стандарт</div><div class="value">${fmtA(totals.standard)}</div></div><div class="metric"><div class="label">Рекв. / Альт</div><div class="value">${fmtA(totals.alt)}</div></div><div class="metric"><div class="label">KPI</div><div class="value">${totals.kpi} <span class="muted small">/ ${totals.kpiGoal}</span></div></div></div>
    ${finish}
  </div>`;
}
function ownerTeamShellV3(body){
  return `<div class="owner-team-mock"><div class="topbar"><div style="display:flex;align-items:center;gap:8px"><div class="title">${agencyNameLabel()}</div>${AGENCY_GOAL_CAN_EDIT ? `<button class="btn dark goal-v3-btn" onclick="showAgencySettingsSheet()" style="padding:5px 8px;color:#94a3b8">Изм.</button>` : ""}</div><div class="pill" style="background:rgba(34,197,94,.16);color:#4ade80;border:1px solid rgba(34,197,94,.32)">OWNER</div></div>${body}</div>`;
}

function teamleadTeamShellV3(body){
  return `<div class="owner-team-mock"><div class="topbar"><div><div class="title">${agencyNameLabel()}</div></div><div class="pill">ТИМЛИД</div></div>${body}</div>`;
}

function showAgencySettingsSheet(){
  if(!AGENCY_GOAL_CAN_EDIT){ toast("Нет доступа"); return; }
  showSheet(`<div class="owner-team-mock"><h3>Название агентства</h3>
    <div class="field"><label>Название</label><input class="input" id="agency-settings-name" value="${agencyNameLabel().replace(/"/g,'&quot;')}" placeholder="OFBOT"></div>
    <button class="btn green" onclick="saveAgencySettingsSheet()">Сохранить</button>
    <button class="btn dark" onclick="closeSheet()" style="margin-top:8px">Отмена</button>
  </div>`);
}

async function saveAgencySettingsSheet(){
  const name = (document.getElementById("agency-settings-name")?.value || "").trim();
  if(!name){ toast("Введите название"); return; }
  const r = await TeamApi.updateAgencySettings({ agency_name: name });
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error || "не сохранено")); return; }
  if(S.teamDashboard) S.teamDashboard.agency_name = d.agency_name || name;
  closeSheet();
  renderStats();
}

function renderTeamRoleLoading(){
  const el=document.getElementById("page-stats");
  if(!el) return;
  el.innerHTML = teamleadTeamShellV3(`<div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка команды...</div></div>`);
}

async function renderOwnerStatsPageV2(){
  const el=document.getElementById("page-stats");
  el.innerHTML = ownerTeamShellV3(`<div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка команд...</div></div>`);
  try{
    await loadTeamDashboard(true);
    renderOwnerStatsPageV2Loaded();
  }catch(e){
    el.innerHTML = ownerTeamShellV3(`<div class="card"><div style="font-size:14px;font-weight:800;color:var(--red)">Не удалось загрузить команды</div><div style="font-size:12px;color:var(--hint);margin-top:5px">${String(e.message||e)}</div><button class="btn" onclick="renderOwnerStatsPageV2()" style="margin-top:10px">Повторить</button></div>`);
  }
}

function renderOwnerStatsPageV2Loaded(){
  const el=document.getElementById("page-stats");
  const d=getLoadedTeamDashboard();
  const teams=d.teams || [];
  const selectedId = S.ownerSelectedTeamId || "";
  if(selectedId){
    const team = teams.find(t=>String(t.id)===String(selectedId));
    if(team){
      el.innerHTML = ownerTeamShellV3(renderOwnerSelectedTeamV2(team));
      renderStage4Panels("stage4-owner-team-panels", "team", team.id);
      return;
    }
    S.ownerSelectedTeamId = null;
  }
  el.innerHTML = ownerTeamShellV3(`${ownerAgencyGoalV3()}
    <div class="between" style="margin:12px 2px 8px"><div class="ct" style="margin:0">Успеваемость команд</div><button class="btn" onclick="showOwnerTeamSheetV2()" style="width:auto;padding:8px 10px">+ Создать</button></div>
    ${teams.map(renderOwnerTeamCardV2).join("") || `<div class="card"><div class="small muted">Команд пока нет</div></div>`}
    <div id="stage4-owner-agency-panels"></div>`);
  renderStage4Panels("stage4-owner-agency-panels", "agency", null);
}

function renderOwnerTeamCardV2(team){
  const color=ownerTeamColorV2(team), ops=teamOps(team), done=teamDone(team), goal=teamGoalAmount(team), pct=teamPct(team), st=ownerTeamStatusV2(team);
  return `<div class="team-card" onclick="S.ownerSelectedTeamId='${team.id}';renderOwnerStatsPageV2Loaded()" style="--team-color:${color};--pct:${Math.min(100,pct)}">
    <div class="between"><div class="row"><div class="avatar">${ownerTeamIconV2(team)}</div><div><div class="team-name">${ownerTeamNameV2(team)}</div><div class="small muted">Тимлид: ${ownerTeamLeadNameV2(team)} - ${ops.length} операторов</div></div></div><div class="row" style="gap:9px"><div style="text-align:right"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;font-weight:900;letter-spacing:.4px">Цель</div><div style="font-size:20px;font-weight:950;color:var(--team-color);line-height:1.05">${fmtA(goal)}</div></div><div class="ring"><span>${pct}%</span></div></div></div>
    <div class="team-grid"><div><span>Standard</span><b>${fmtA(team.metrics?.standard_amount||0)}</b></div><div><span>Req / Alt</span><b>${fmtA(team.metrics?.alt_amount||0)}</b></div><div><span>KPI</span><b>${team.metrics?.kpi_count||0}/${teamKpiGoal(team)}</b></div></div>
    <div class="between"><div class="op-list">${ops.map(o=>`<span class="op-chip">${o.name}${o.status_label?` · ${o.status_label}`:""}</span>`).join("") || `<span class="op-chip">состав пустой</span>`}</div><div class="row" style="gap:6px"><span class="badge ${st[1]}">${st[0]}</span><button class="btn dark" onclick="event.stopPropagation();showOwnerTeamSheetV2('${team.id}')" style="width:auto;padding:6px 8px;font-size:10px">Изменить</button></div></div>
  </div>`;
}

function renderTeamleadOverviewCardV2(team){
  const color=ownerTeamColorV2(team), ops=teamOps(team), done=teamDone(team), goal=teamGoalAmount(team), pct=teamPct(team), st=ownerTeamStatusV2(team);
  return `<div class="team-card" onclick="S.ownerSelectedTeamId='${team.id}';renderTeamleadStatsPage()" style="--team-color:${color};--pct:${Math.min(100,pct)}">
    <div class="between"><div class="row"><div class="avatar">${ownerTeamIconV2(team)}</div><div><div class="team-name">${ownerTeamNameV2(team)}</div><div class="small muted">Тимлид: ${ownerTeamLeadNameV2(team)} - ${ops.length} операторов</div></div></div><div class="row" style="gap:9px"><div style="text-align:right"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;font-weight:900;letter-spacing:.4px">Цель</div><div style="font-size:20px;font-weight:950;color:var(--team-color);line-height:1.05">${fmtA(goal)}</div></div><div class="ring"><span>${pct}%</span></div></div></div>
    <div class="team-grid"><div><span>Standard</span><b>${fmtA(team.metrics?.standard_amount||0)}</b></div><div><span>Req / Alt</span><b>${fmtA(team.metrics?.alt_amount||0)}</b></div><div><span>KPI</span><b>${team.metrics?.kpi_count||0}/${teamKpiGoal(team)}</b></div></div>
    <div class="between"><div class="op-list">${ops.map(o=>`<span class="op-chip">${o.name}${o.status_label?` · ${o.status_label}`:""}</span>`).join("") || `<span class="op-chip">состав пустой</span>`}</div><span class="badge ${st[1]}">${st[0]}</span></div>
  </div>`;
}

function renderOwnerSelectedTeamV2(team){
  const color=ownerTeamColorV2(team), ops=teamOps(team), done=teamDone(team), goal=teamGoalAmount(team), pct=teamPct(team), left=Math.max(0,goal-done);
  const memberDone=ops.map(ownerTeamMemberDoneV2);
  const best=Math.max(...memberDone,0);
  const nonzero=memberDone.filter(Boolean);
  const worst=nonzero.length?Math.min(...nonzero):0;
  const avg=Math.round(done/Math.max(1, Math.min(30, Math.max(1, ops.length ? 6 : 1))));
  const online=ops.filter(o=>o.active || o.online).length || ops.length;
  const ownerView = isTeamOwnerView();
  const canEditGoal = canEditTeam(team);
  const canManageMembers = ownerView || (canEditGoal && !!team?.can_lead_manage_members);
  const backButton = ownerView ? `<button class="btn dark back-btn" onclick="S.ownerSelectedTeamId=null;renderOwnerStatsPageV2Loaded()">&larr; К командам</button>` : "";
  const goalEditButton = canEditGoal ? `<button class="btn dark goal-v3-btn" onclick="showOwnerTeamGoalSheetV2('${team.id}')">Изм.</button>` : "";
  const membersButton = canManageMembers
    ? `<button class="btn dark td2-mini-btn" onclick="${ownerView ? `showOwnerTeamSheetV2('${team.id}')` : `showTeamleadTeamSheetV2('${team.id}')`}">Состав</button>`
    : "";
  return `${ownerAgencyGoalV3()}<button class="btn dark back-btn" onclick="S.ownerSelectedTeamId=null;renderOwnerStatsPageV2Loaded()">&larr; К командам</button>
    <div class="card goal-card-v3 team" style="--team-color:${color}">
      <div class="goal-v3-head"><div class="goal-v3-title">${ownerTeamIconV2(team)} Цель команды</div><div class="goal-v3-actions"><div class="goal-v3-period">3 дн. осталось</div><button class="btn dark goal-v3-btn" onclick="showOwnerTeamGoalSheetV2('${team.id}')">Изменить</button></div></div>
      <div class="goal-v3-body"><div><div class="goal-v3-label">Цель</div><div class="goal-v3-target">${fmtA(goal)}</div></div><div class="goal-v3-percent">${pct}%</div></div>
      <div class="small muted" style="position:relative;margin-top:4px">${ownerTeamNameV2(team)} - Тимлид: ${ownerTeamLeadNameV2(team)} - ${ops.length} операторов</div>
      <div class="goal-v3-progress-wrap"><div class="goal-v3-earned">Внесено ${fmtA(done)}</div><div class="goal-v3-left">Осталось ${fmtA(left)}</div><div class="goal-v3-progress"><div style="width:${Math.min(100,pct)}%"></div></div></div>
      <div class="goal-v3-warn">⚠ Отставание от плана: ${Math.max(0,100-pct)}%</div>
      <div class="metrics"><div class="metric"><div class="label">Стандарт</div><div class="value">${fmtA(team.metrics?.standard_amount||0)}</div></div><div class="metric"><div class="label">Рекв. / Альт</div><div class="value">${fmtA(team.metrics?.alt_amount||0)}</div></div><div class="metric"><div class="label">KPI</div><div class="value">${team.metrics?.kpi_count||0} <span class="muted small">/ ${teamKpiGoal(team)}</span></div></div></div>
    </div>
    <div class="td2-metrics"><div class="td2-chip"><div class="td2-chip-label">ср. / день</div><div class="td2-chip-val">${fmtA(avg)}</div></div><div class="td2-chip"><div class="td2-chip-label">лучший</div><div class="td2-chip-val green">${fmtA(best)}</div><div class="td2-chip-note">оператор</div></div><div class="td2-chip"><div class="td2-chip-label">худший</div><div class="td2-chip-val red">${fmtA(worst)}</div><div class="td2-chip-note">оператор</div></div><div class="td2-chip"><div class="td2-chip-label">онлайн</div><div class="td2-chip-val green">${online}<span class="muted small">/${ops.length}</span></div></div></div>
    <div class="td2-section-head"><div class="td2-section-title">Динамика периода</div><div class="badge blue">${ownerTeamPeriodV2()}</div></div>
    <div class="card td2-chart"><div class="td2-bars">${ownerTeamBarsV2(team).map((b,i)=>`<div class="td2-bar-col"><div class="td2-bar" style="height:${Math.max(12,Math.round(b/Math.max(1,Math.max(...ownerTeamBarsV2(team)))*92))}px"></div><div class="td2-bar-day">${["01","","03","","05","","07","","10"][i]||""}</div></div>`).join("")}</div><div style="display:flex;gap:12px;margin-top:10px;font-size:11px;color:#b6c8e8"><span>Факт</span><span>План</span></div></div>
    <div class="td2-section-head"><div class="td2-section-title">Операторы</div><button class="btn dark td2-mini-btn" onclick="showOwnerTeamSheetV2('${team.id}')">Состав</button></div>
    <div class="td2-members">${ops.map((o,i)=>renderOwnerTeamOperatorRowV2(o, team, i)).join("") || `<div class="card"><div class="small muted">Состав пока пустой.</div></div>`}</div>
    <div id="stage4-owner-team-panels"></div>`;
}
function ownerTeamBarsV2(team){
  const base = [0.23,0.14,0.40,0.32,0.13,0.17,0.42,0.29,0.05];
  const total = Math.max(1, teamDone(team));
  return base.map(x=>Math.round(total*x));
}
function renderOwnerTeamOperatorRowV2(op, team, idx){
  const color=ownerTeamColorV2(team), done=ownerTeamMemberDoneV2(op), target=ownerTeamMemberTargetV2(op), pct=Math.round(done/Math.max(1,target)*100), tg=Number(op.telegram_id||op.tg||0);
  const medals=["🥇","🥈","🥉"];
  const click = tg ? `openTeamOpStats(${tg}, '${team.id}', '${op.operator_id}');renderStats()` : `toast('operator_id: ${op.operator_id}')`;
  return `<div class="td2-member" onclick="${click}" style="--team-color:${color}"><div class="td2-ava">${(op.name||"?").slice(0,2).toUpperCase()}</div><div style="min-width:0"><div class="td2-member-name">${medals[idx]||""} ${op.name}${op.status_label?` <span class="badge red" style="margin-left:6px">${op.status_label}</span>`:""}</div><div class="td2-member-sub">цель ${fmtA(target)} - <span class="td2-online">${op.status_label||"онлайн"}</span></div></div><div class="td2-member-money">${fmtA(done)}<div class="td2-member-pct">${pct}%</div></div><div class="td2-member-progress"><div style="width:${Math.min(100,pct)}%"></div></div></div>`;
}

function showOwnerTeamSheetV2(teamId=""){
  const d=getLoadedTeamDashboard();
  const operators=d.operators || [];
  const teamleads=d.teamleads || [];
  const teams=d.teams || [];
  const team=teams.find(t=>String(t.id)===String(teamId)) || null;
  const selected = new Set(team ? teamOps(team).map(o=>String(o.operator_id)) : []);
  const leadId = team?.teamlead_user_id || teamLead(team)?.user_id || "";
  S.ownerTeamDraftV3={id:team?.id||"",name:team?.name||"",icon:team?.avatar||teamInitial(team||{name:"N"}),color:team?.color||"#60a5fa",lead:String(leadId || teamleads[0]?.user_id || ""),goal:Math.round(teamGoalAmount(team||{}))||10000,kpiGoal:teamKpiGoal(team||{})||0,canLeadManage:team?.can_lead_manage_members!==false,members:selected,showOperators:!team,filter:"all",q:"",operatorPage:0};
  renderOwnerTeamSheetV2();
}
function renderOwnerTeamSheetV2(){
  const d=S.ownerTeamDraftV3;
  const all=(getLoadedTeamDashboard().operators||[]);
  const teamleads=(getLoadedTeamDashboard().teamleads||[]);
  const filtered=all.filter(o=>(d.filter==='free'?!o.current_team_id||String(o.current_team_id)===String(d.id):true)&&String(o.name||"").toLowerCase().includes(String(d.q||"").toLowerCase()));
  const perPage=5, totalPages=Math.max(1,Math.ceil(filtered.length/perPage));
  d.operatorPage=Math.min(Math.max(d.operatorPage||0,0),totalPages-1);
  const pageOps=filtered.slice(d.operatorPage*perPage,d.operatorPage*perPage+perPage);
  const targets=ownerDraftTargetsV2();
  const sum=targets.reduce((s,t)=>s+Number(t.target_amount||0),0);
  const hasMembers=d.members.size>0;
  const canSave=(d.canLeadManage && !hasMembers) || (hasMembers && sum===Number(d.goal||0));
  const remain=Number(d.goal||0)-sum;
  const leads=teamleads.map(u=>`<option value="${u.user_id}" ${String(u.user_id)===String(d.lead)?"selected":""}>${u.name}</option>`).join("");
  showSheet(`<div class="owner-team-mock"><h3>${d.id?"Изменить команду":"Создать команду"}</h3>
    <div class="field"><label>Название</label><input class="input" value="${d.name}" placeholder="Например: Delta" oninput="S.ownerTeamDraftV3.name=this.value"></div>
    <div class="split"><div class="field"><label>Цель</label><input class="input" type="number" value="${d.goal}" oninput="S.ownerTeamDraftV3.goal=+this.value||0;renderOwnerTeamSheetV2()"></div><div class="field"><label>KPI цель</label><input class="input" type="number" value="${d.kpiGoal}" oninput="S.ownerTeamDraftV3.kpiGoal=+this.value||0"></div></div>
    <div class="field"><label>Иконка</label><div class="icons">${["🚀","⚡","💎","🔥","🧠","⭐"].map(i=>`<button class="iconpick ${d.icon===i?'active':''}" onclick="S.ownerTeamDraftV3.icon='${i}';renderOwnerTeamSheetV2()">${i}</button>`).join("")}</div></div>
    <div class="field"><label>Цвет</label><div class="swatches">${["#60a5fa","#f59e0b","#4ade80","#f87171","#a78bfa","#ec4899"].map(c=>`<button class="swatch ${d.color===c?'active':''}" style="background:${c}" onclick="S.ownerTeamDraftV3.color='${c}';renderOwnerTeamSheetV2()"></button>`).join("")}</div></div>
    <div class="team-card" style="--team-color:${d.color}"><div class="row"><div class="avatar">${d.icon}</div><div><div class="team-name">${d.name||'Новая команда'}</div><div class="small muted">preview - ${d.members.size} операторов - ${fmtA(d.goal)}</div></div></div></div>
    <div class="field"><label>Тимлид</label><select class="input" onchange="S.ownerTeamDraftV3.lead=this.value"><option value="">Не назначен</option>${leads}</select></div>
    <div class="lead-permission ${d.canLeadManage?'on':''}" onclick="S.ownerTeamDraftV3.canLeadManage=!S.ownerTeamDraftV3.canLeadManage;if(S.ownerTeamDraftV3.canLeadManage){S.ownerTeamDraftV3.showOperators=false}else{S.ownerTeamDraftV3.showOperators=true}renderOwnerTeamSheetV2()"><div style="flex:1;min-width:0"><div class="lead-permission-title">Тимлид выбирает состав</div><div class="lead-permission-note">список операторов свернут, тимлид заполнит позже</div></div><div class="lead-permission-check">${d.canLeadManage?'✓':''}</div></div>
    <div class="between" style="margin:10px 0 8px"><div><b style="font-size:13px">Операторы</b><div class="mini muted">Выбрано: ${d.members.size}</div></div><button class="btn dark" onclick="S.ownerTeamDraftV3.showOperators=!S.ownerTeamDraftV3.showOperators;renderOwnerTeamSheetV2()" style="width:auto;padding:8px 10px;font-size:11px">${d.showOperators?'Свернуть':'Показать'}</button></div>
    ${d.showOperators?`<div class="split" style="margin:10px 0"><button class="btn dark" onclick="S.ownerTeamDraftV3.filter='all';S.ownerTeamDraftV3.operatorPage=0;renderOwnerTeamSheetV2()">Все</button><button class="btn dark" onclick="S.ownerTeamDraftV3.filter='free';S.ownerTeamDraftV3.operatorPage=0;renderOwnerTeamSheetV2()">Без команды</button></div><input class="input" placeholder="Поиск оператора" value="${d.q}" oninput="S.ownerTeamDraftV3.q=this.value;S.ownerTeamDraftV3.operatorPage=0;renderOwnerTeamSheetV2()" style="margin-bottom:8px">${pageOps.map(o=>`<div class="operator-row ${d.members.has(String(o.operator_id))?'selected':''}" style="--draft-color:${d.color}" onclick="toggleOwnerDraftMemberV2('${o.operator_id}')"><div class="check">${d.members.has(String(o.operator_id))?'✓':''}</div><div style="flex:1"><b>${o.name}</b><div class="mini muted">${o.current_team_name?'уже в команде - warning':'без команды'}</div></div>${o.current_team_name?'<span class="badge orange">busy</span>':''}</div>`).join("")}<div class="between" style="margin:8px 0 10px"><button class="btn dark" onclick="S.ownerTeamDraftV3.operatorPage=Math.max(0,(S.ownerTeamDraftV3.operatorPage||0)-1);renderOwnerTeamSheetV2()" style="width:72px;padding:8px">&larr;</button><div class="badge blue">${d.operatorPage+1}/${totalPages}</div><button class="btn dark" onclick="S.ownerTeamDraftV3.operatorPage=Math.min(${totalPages-1},(S.ownerTeamDraftV3.operatorPage||0)+1);renderOwnerTeamSheetV2()" style="width:72px;padding:8px">&rarr;</button></div>`:`<div class="card" style="padding:11px;margin:8px 0;background:rgba(255,255,255,.035)"><div class="small muted">Список операторов свернут. ${d.canLeadManage?'Тимлид сможет выбрать состав после создания команды.':'Нажми "Показать", чтобы owner выбрал состав.'}</div></div>`}
    <div class="card" style="margin-top:10px"><div class="ct">Распределение</div><div><div class="ct" style="margin-bottom:3px">Цель команды</div><div class="goal-amount">${fmtA(d.goal)}</div><div class="between" style="margin-top:8px"><b>Распределено: ${fmtA(sum)} / ${fmtA(d.goal)}</b><span class="badge ${!hasMembers?'blue':remain===0?'green':'orange'}">${!hasMembers?'распределит тимлид':remain===0?'распределено полностью':remain>0?'осталось '+fmtA(remain):'перебор '+fmtA(Math.abs(remain))}</span></div></div></div>
    <div class="error ${!canSave?'show':''}">${!hasMembers&&!d.canLeadManage?'Выбери операторов или включи разрешение тимлиду управлять составом.':hasMembers&&remain!==0?'Нельзя сохранить: распределение должно совпадать с целью.':''}</div>
    <button class="btn green" ${!canSave?'style="opacity:.45"':''} onclick="saveOwnerTeamFormV2()">Сохранить</button><button class="btn dark" onclick="closeSheet()" style="margin-top:8px">Отмена</button></div>`, {fullscreen:true});
}
function toggleOwnerDraftMemberV2(id){ const d=S.ownerTeamDraftV3; d.members.has(String(id)) ? d.members.delete(String(id)) : d.members.add(String(id)); renderOwnerTeamSheetV2(); }
function ownerDraftTargetsV2(){ const d=S.ownerTeamDraftV3; const selected=Array.from(d.members); const goal=Number(d.goal||0); const each=selected.length?Math.floor(goal/selected.length):0; return selected.map((operator_id,idx)=>({operator_id,target_amount:idx===selected.length-1?goal-each*(selected.length-1):each,target_kpi:0})); }
async function saveOwnerTeamFormV2(){
  const d=S.ownerTeamDraftV3, targets=ownerDraftTargetsV2();
  const payload={id:d.id||undefined,name:d.name||"Новая команда",color:d.color,avatar:d.icon,teamlead_user_id:d.lead,can_lead_manage_members:d.canLeadManage,operator_ids:targets.map(t=>t.operator_id),goal:{goal_amount:Number(d.goal||0),kpi_goal:Number(d.kpiGoal||0),targets}};
  const r=await TeamApi.saveTeam(payload); const res=await r.json().catch(()=>({}));
  if(!r.ok || !res.ok){ toast("Ошибка: "+(res.error||"не удалось сохранить")); return; }
  S.teamDashboard=res; S.teamDashboardLoaded=true; S.ownerSelectedTeamId=res.saved_team_id || payload.id || null; closeSheet(); renderOwnerStatsPageV2Loaded();
}

function showOwnerTeamGoalSheetV2(teamId){
  const team=(getLoadedTeamDashboard().teams||[]).find(t=>String(t.id)===String(teamId)); if(!team) return;
  const rows=teamOps(team).map(m=>`<div class="operator-row selected" style="--draft-color:${ownerTeamColorV2(team)}"><div class="dot"></div><div style="flex:1"><b>${m.name}</b><div class="mini muted">индивидуальная цель</div></div><input class="input owner-team-goal-part" style="width:110px" data-op="${m.operator_id}" type="number" value="${Math.round(Number(m.target_amount||0))}" oninput="refreshOwnerTeamGoalBalanceV2()"></div>`).join("");
  showSheet(`<div class="owner-team-mock"><h3>Редактировать: ${ownerTeamNameV2(team)}</h3><div class="split"><div class="field"><label>Общая цель</label><input class="input" id="owner-team-goal-total" type="number" value="${Math.round(teamGoalAmount(team))}" oninput="refreshOwnerTeamGoalBalanceV2()"></div><div class="field"><label>KPI</label><input class="input" id="owner-team-goal-kpi" type="number" value="${teamKpiGoal(team)}"></div></div>${rows || `<div class="card"><div class="small muted">Операторов пока нет.</div></div>`}<div id="owner-team-goal-balance"></div><button class="btn green" onclick="saveOwnerTeamGoalFormV2('${team.id}')">Сохранить</button><button class="btn dark" onclick="closeSheet()" style="margin-top:8px">Закрыть</button></div>`);
  setTimeout(refreshOwnerTeamGoalBalanceV2,0);
}
function refreshOwnerTeamGoalBalanceV2(){
  const total=Number(document.getElementById("owner-team-goal-total")?.value||0);
  const used=Array.from(document.querySelectorAll(".owner-team-goal-part")).reduce((s,i)=>s+Number(i.value||0),0);
  const left=total-used;
  const box=document.getElementById("owner-team-goal-balance");
  if(box) box.innerHTML=`<div class="card"><div class="between"><b>Распределено: ${fmtA(used)} / ${fmtA(total)}</b><span class="badge ${left===0?'green':'orange'}">${left===0?'готово':left>0?'осталось '+fmtA(left):'перебор '+fmtA(Math.abs(left))}</span></div></div>`;
}
async function saveOwnerTeamGoalFormV2(teamId){
  const total=Number(document.getElementById("owner-team-goal-total")?.value||0);
  const targets=Array.from(document.querySelectorAll(".owner-team-goal-part")).map(i=>({operator_id:i.dataset.op,target_amount:Number(i.value||0),target_kpi:0}));
  const used=targets.reduce((s,t)=>s+t.target_amount,0);
  if(used!==total){ toast("Распределите цель полностью"); refreshOwnerTeamGoalBalanceV2(); return; }
  const r=await TeamApi.saveTeamGoal(teamId,{goal_amount:total,kpi_goal:Number(document.getElementById("owner-team-goal-kpi")?.value||0),targets});
  const d=await r.json().catch(()=>({}));
  if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не удалось сохранить")); return; }
  S.teamDashboard=d; S.teamDashboardLoaded=true; closeSheet(); renderOwnerStatsPageV2Loaded();
}

function renderTeamleadSelectedTeamV2(team){
  const color=ownerTeamColorV2(team), ops=teamOps(team), done=teamDone(team), goal=teamGoalAmount(team), pct=teamPct(team), left=Math.max(0,goal-done);
  const memberDone=ops.map(ownerTeamMemberDoneV2);
  const best=Math.max(...memberDone,0);
  const nonzero=memberDone.filter(Boolean);
  const worst=nonzero.length?Math.min(...nonzero):0;
  const avg=Math.round(done/Math.max(1, Math.min(30, Math.max(1, ops.length ? 6 : 1))));
  const online=ops.filter(o=>o.active || o.online).length || ops.length;
  const canEditGoal = canEditTeam(team);
  const canManageMembers = canEditGoal && !!team?.can_lead_manage_members;
  const goalEditButton = canEditGoal ? `<button class="btn dark goal-v3-btn" onclick="showOwnerTeamGoalSheetV2('${team.id}')">Изм.</button>` : "";
  const membersButton = canManageMembers ? `<button class="btn dark td2-mini-btn" onclick="showTeamleadTeamSheetV2('${team.id}')">Состав</button>` : "";
  return `${ownerAgencyGoalV3()}
    <div class="card goal-card-v3 team" style="--team-color:${color}">
      <div class="goal-v3-head"><div class="goal-v3-title">${ownerTeamIconV2(team)} Цель команды</div><div class="goal-v3-actions"><div class="goal-v3-period">3 дн. осталось</div>${goalEditButton}</div></div>
      <div class="goal-v3-body"><div><div class="goal-v3-label">Цель</div><div class="goal-v3-target">${fmtA(goal)}</div></div><div class="goal-v3-percent">${pct}%</div></div>
      <div class="small muted" style="position:relative;margin-top:4px">${ownerTeamNameV2(team)} - Тимлид: ${ownerTeamLeadNameV2(team)} - ${ops.length} операторов</div>
      <div class="goal-v3-progress-wrap"><div class="goal-v3-earned">Внесено ${fmtA(done)}</div><div class="goal-v3-left">Осталось ${fmtA(left)}</div><div class="goal-v3-progress"><div style="width:${Math.min(100,pct)}%"></div></div></div>
      <div class="goal-v3-warn">Отставание от плана: ${Math.max(0,100-pct)}%</div>
      <div class="metrics"><div class="metric"><div class="label">Стандарт</div><div class="value">${fmtA(team.metrics?.standard_amount||0)}</div></div><div class="metric"><div class="label">Рекв. / Альт</div><div class="value">${fmtA(team.metrics?.alt_amount||0)}</div></div><div class="metric"><div class="label">KPI</div><div class="value">${team.metrics?.kpi_count||0} <span class="muted small">/ ${teamKpiGoal(team)}</span></div></div></div>
    </div>
    <div class="td2-metrics"><div class="td2-chip"><div class="td2-chip-label">ср. / день</div><div class="td2-chip-val">${fmtA(avg)}</div></div><div class="td2-chip"><div class="td2-chip-label">лучший</div><div class="td2-chip-val green">${fmtA(best)}</div><div class="td2-chip-note">оператор</div></div><div class="td2-chip"><div class="td2-chip-label">худший</div><div class="td2-chip-val red">${fmtA(worst)}</div><div class="td2-chip-note">оператор</div></div><div class="td2-chip"><div class="td2-chip-label">онлайн</div><div class="td2-chip-val green">${online}<span class="muted small">/${ops.length}</span></div></div></div>
    <div class="td2-section-head"><div class="td2-section-title">Динамика периода</div><div class="badge blue">${ownerTeamPeriodV2()}</div></div>
    <div class="card td2-chart"><div class="td2-bars">${ownerTeamBarsV2(team).map((b,i)=>`<div class="td2-bar-col"><div class="td2-bar" style="height:${Math.max(12,Math.round(b/Math.max(1,Math.max(...ownerTeamBarsV2(team)))*92))}px"></div><div class="td2-bar-day">${["01","","03","","05","","07","","10"][i]||""}</div></div>`).join("")}</div><div style="display:flex;gap:12px;margin-top:10px;font-size:11px;color:#b6c8e8"><span>Факт</span><span>План</span></div></div>
    <div class="td2-section-head"><div class="td2-section-title">Операторы</div>${membersButton}</div>
    <div class="td2-members">${ops.map((o,i)=>renderOwnerTeamOperatorRowV2(o, team, i)).join("") || `<div class="card"><div class="small muted">Состав пока пустой.</div></div>`}</div>
    <div id="stage4-owner-team-panels"></div>`;
}

function renderTeamleadStatsPage(){
  const el=document.getElementById("page-stats");
  const d=getLoadedTeamDashboard();
  const teams=d.teams || [];
  const editable=(d.editable_team_ids || []).map(String);
  const assigned=editable.length ? teams.filter(t=>editable.includes(String(t.id))) : [];
  const selectedId = S.ownerSelectedTeamId || "";
  const canBrowseTeams = typeof canViewOtherTeams === "function" && canViewOtherTeams();
  const visibleTeams = canBrowseTeams ? teams : assigned;

  if(selectedId){
    const selectedTeam = visibleTeams.find(t=>String(t.id)===String(selectedId));
    if(selectedTeam){
      el.innerHTML = teamleadTeamShellV3(renderTeamleadSelectedTeamV2(selectedTeam));
      renderStage4Panels("stage4-owner-team-panels", "team", selectedTeam.id);
      return;
    }
    S.ownerSelectedTeamId = "";
  }

  if(!assigned.length && !canBrowseTeams){
    el.innerHTML = teamleadTeamShellV3(`${ownerAgencyGoalV3()}<div class="card"><div class="small muted">Команда не назначена. Owner должен назначить этого тимлида в настройках команды.</div></div>`);
    return;
  }

  if(!assigned.length && canBrowseTeams){
    el.innerHTML = teamleadTeamShellV3(`${ownerAgencyGoalV3()}
      <div class="between" style="margin:12px 2px 8px"><div class="ct" style="margin:0">Команды агентства</div><span class="badge blue">только просмотр</span></div>
      ${visibleTeams.map(renderTeamleadOverviewCardV2).join("") || `<div class="card"><div class="small muted">Команд пока нет</div></div>`}`);
    return;
  }

  const team = assigned.find(t=>String(t.id)===String(selectedId)) || assigned[0];
  S.ownerSelectedTeamId = team.id;
  el.innerHTML = teamleadTeamShellV3(renderTeamleadSelectedTeamV2(team));
  renderStage4Panels("stage4-owner-team-panels", "team", team.id);
}
function showTeamleadTeamSheetV2(teamId){
  const d=getLoadedTeamDashboard();
  const team=(d.teams||[]).find(t=>String(t.id)===String(teamId)) || null;
  if(!team || !canEditTeam(team) || !team.can_lead_manage_members){
    toast("Нет прав на управление составом");
    return;
  }
  S.teamleadTeamDraftV2 = {
    id: team.id,
    members: new Set(teamOps(team).map(o=>String(o.operator_id))),
    filter: "all",
    q: "",
    page: 0,
  };
  renderTeamleadTeamSheetV2();
}

function renderTeamleadTeamSheetV2(){
  const draft=S.teamleadTeamDraftV2;
  if(!draft) return;
  const dashboard=getLoadedTeamDashboard();
  const team=(dashboard.teams||[]).find(t=>String(t.id)===String(draft.id));
  if(!team){
    closeSheet();
    return;
  }
  const all=(dashboard.operators||[]);
  const filtered=all.filter(o=>{
    const currentTeamId = String(o.current_team_id || "");
    const matchesTeam = currentTeamId === String(draft.id);
    const isFree = !currentTeamId;
    const allowByFilter = draft.filter === "free" ? isFree : (isFree || matchesTeam);
    const matchesSearch = String(o.name||"").toLowerCase().includes(String(draft.q||"").toLowerCase());
    return allowByFilter && matchesSearch;
  });
  const perPage=6;
  const totalPages=Math.max(1, Math.ceil(filtered.length / perPage));
  draft.page=Math.min(Math.max(draft.page||0,0), totalPages - 1);
  const pageOps=filtered.slice(draft.page * perPage, draft.page * perPage + perPage);

  showSheet(`<div class="owner-team-mock"><h3>Состав: ${ownerTeamNameV2(team)}</h3>
    <div class="card" style="padding:11px;margin-bottom:10px;background:rgba(255,255,255,.035)"><div class="small muted">Тимлид управляет только составом. Название и настройки команды меняет owner.</div></div>
    <div class="split" style="margin:10px 0"><button class="btn dark" onclick="S.teamleadTeamDraftV2.filter='all';S.teamleadTeamDraftV2.page=0;renderTeamleadTeamSheetV2()">Все</button><button class="btn dark" onclick="S.teamleadTeamDraftV2.filter='free';S.teamleadTeamDraftV2.page=0;renderTeamleadTeamSheetV2()">Без команды</button></div>
    <input class="input" placeholder="Поиск оператора" value="${draft.q}" oninput="S.teamleadTeamDraftV2.q=this.value;S.teamleadTeamDraftV2.page=0;renderTeamleadTeamSheetV2()" style="margin-bottom:8px">
    ${pageOps.map(o=>`<div class="operator-row ${draft.members.has(String(o.operator_id))?'selected':''}" style="--draft-color:${ownerTeamColorV2(team)}" onclick="toggleTeamleadDraftMemberV2('${o.operator_id}')"><div class="check">${draft.members.has(String(o.operator_id))?'✓':''}</div><div style="flex:1"><b>${o.name}</b><div class="mini muted">${o.current_team_name?`Сейчас: ${o.current_team_name}`:'без команды'}</div></div>${o.current_team_name&&String(o.current_team_id)!==String(team.id)?'<span class="badge orange">занят</span>':''}</div>`).join("") || `<div class="card"><div class="small muted">Операторы не найдены.</div></div>`}
    <div class="between" style="margin:8px 0 10px"><button class="btn dark" onclick="S.teamleadTeamDraftV2.page=Math.max(0,(S.teamleadTeamDraftV2.page||0)-1);renderTeamleadTeamSheetV2()" style="width:72px;padding:8px">&larr;</button><div class="badge blue">${draft.page+1}/${totalPages}</div><button class="btn dark" onclick="S.teamleadTeamDraftV2.page=Math.min(${totalPages-1},(S.teamleadTeamDraftV2.page||0)+1);renderTeamleadTeamSheetV2()" style="width:72px;padding:8px">&rarr;</button></div>
    <button class="btn green" onclick="saveTeamleadTeamFormV2()">Сохранить состав</button><button class="btn dark" onclick="closeSheet()" style="margin-top:8px">Отмена</button></div>`, {fullscreen:true});
}

function toggleTeamleadDraftMemberV2(id){
  const draft=S.teamleadTeamDraftV2;
  if(!draft) return;
  const opId=String(id||"");
  if(!opId) return;
  draft.members.has(opId) ? draft.members.delete(opId) : draft.members.add(opId);
  renderTeamleadTeamSheetV2();
}

async function saveTeamleadTeamFormV2(){
  const draft=S.teamleadTeamDraftV2;
  if(!draft) return;
  const members=Array.from(draft.members || []);
  if(!members.length){
    toast("Выберите хотя бы одного оператора");
    return;
  }
  const payload={id:draft.id, operator_ids:members};
  const r=await TeamApi.saveTeam(payload);
  const d=await r.json().catch(()=>({}));
  if(!r.ok || !d.ok){
    toast("Ошибка: "+(d.error||"не удалось сохранить состав"));
    return;
  }
  S.teamDashboard=d;
  S.teamDashboardLoaded=true;
  S.ownerSelectedTeamId=d.saved_team_id || draft.id;
  closeSheet();
  renderTeamleadStatsPage();
}

function renderStats(){
  if(S.statsOp) { renderOpStats(); return; }
  if(!S.teamDashboardLoaded){
    renderTeamRoleLoading();
    loadTeamDashboard(false)
      .then(()=>renderStats())
      .catch(()=>{
        if(S.isAdmin) renderAdminStats();
        else renderOpGoalPage();
      });
    return;
  }
  const role = String((S.teamDashboard && S.teamDashboard.role) || S.scopeRole || "operator");
  if(role === "owner"){
    renderOwnerStatsPageV2();
    return;
  }
  if(role === "teamlead"){
    renderTeamleadStatsPage();
    return;
  }
  if(S.isAdmin){
    renderAdminStats();
    return;
  }
  renderOpGoalPage();
}

// OPERATOR: goals page
function renderOpGoalPage(){
  const op=getCurrentOperator();
  const el=document.getElementById("page-stats");
  const t=S.opGoalTab;

  const tabs=`<div class="tabs" style="margin-bottom:14px">
    <button class="tab ${t==="team"?"active":""}" onclick="S.opGoalTab='team';renderStats()">⭐ Мои успехи</button>
    <button class="tab ${t==="kpi"?"active":""}"  onclick="S.opGoalTab='kpi';renderStats()">📊 Моя статистика</button>
  </div>`;

  let body="";
  if(t==="team") body=_renderOpTeamTab(op);
  if(t==="kpi")  body=_renderOpGoalsTab(op);

  el.innerHTML=tabs+body;

  requestAnimationFrame(()=>{
    if(t==="team") _drawOpTeamChart(op);
  });
}

function renderAdminStats(){
  const el=document.getElementById("page-stats");
  const sorted=[...OPS]
    .map(o=>({...o, earned:getTeamOperatorTarget(o).total}))
    .sort((a,b)=>b.earned-a.earned);

  // Темп
  let tempoClass="ontrack", tempoIcon="⚡", tempoText="";
  if(TEMPO_PCT>=10){ tempoClass="ahead"; tempoIcon="📈"; tempoText=`Опережение на ${TEMPO_PCT}%`; }
  else if(TEMPO_PCT<=-10){ tempoClass="behind"; tempoIcon="⚠️"; tempoText=`Отстаёте от плана на ${Math.abs(TEMPO_PCT)}%`; }
  else { tempoText=`Идёте по плану (${TEMPO_PCT>=0?"+":""}${TEMPO_PCT}%)`; }

  const goalInfo = getTeamGoalPeriodInfo();
  const dailySeries = TEAM_DAILY.length
    ? {
        labels: TEAM_DAILY.map(x=>{
          const d = parseIsoDate(String(x.date || ""));
          return d ? d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}) : "—";
        }),
        totals: TEAM_DAILY.map(x=>Math.round(Number(x.amount||0))),
      }
    : buildTeamGoalDailySeries();
  const dailyTotals = dailySeries.totals;
  const avgDay = Math.round(TEAM_TOTAL / Math.max(goalInfo.daysElapsed, 1));
  const bestDay = TEAM_BEST_DAY ? {
    date: parseIsoDate(String(TEAM_BEST_DAY.date || "")),
    total: Math.round(Number(TEAM_BEST_DAY.amount || 0)),
  } : (() => {
    const bestIdx = dailyTotals.length ? dailyTotals.indexOf(Math.max(...dailyTotals, 0)) : -1;
    const fromBase = new Date(goalInfo.from);
    const bestDate = bestIdx>=0 ? new Date(fromBase.getFullYear(), fromBase.getMonth(), fromBase.getDate()+bestIdx) : null;
    return { date: bestDate, total: bestIdx>=0 ? dailyTotals[bestIdx] : 0 };
  })();
  const worstDay = TEAM_WORST_DAY ? {
    date: parseIsoDate(String(TEAM_WORST_DAY.date || "")),
    total: Math.round(Number(TEAM_WORST_DAY.amount || 0)),
  } : (() => {
    const worstCandidate = dailyTotals.filter(v=>v>0);
    const worstVal = worstCandidate.length ? Math.min(...worstCandidate) : 0;
    const worstIdx = dailyTotals.findIndex(v=>v===worstVal);
    const fromBase = new Date(goalInfo.from);
    const worstDate = worstIdx>=0 ? new Date(fromBase.getFullYear(), fromBase.getMonth(), fromBase.getDate()+worstIdx) : null;
    return { date: worstDate, total: worstIdx>=0 ? dailyTotals[worstIdx] : 0 };
  })();
  const avgPerOp = Math.round(TEAM_TOTAL / OPS.length);
  const onlineCount = OPS.filter(o=>o.online).length;
  const monthName = NOW.toLocaleString("ru",{month:"long"});

  // Командная цель
  const goalReached = TEAM_GOAL > 0 && TEAM_TOTAL >= TEAM_GOAL;
  const _todayD = new Date(); _todayD.setHours(0,0,0,0);
  const _goalEndD = TEAM_GOAL_TO ? new Date(TEAM_GOAL_TO) : null;
  if(_goalEndD) _goalEndD.setHours(0,0,0,0);
  const goalExpired = _goalEndD && _todayD > _goalEndD;
  const showFixBtn = goalReached || goalExpired;
  const fixBtnLabel = goalReached
    ? "🏁 Цель достигнута! Завершить и задать новую"
    : "⏳ Срок цели истёк. Завершить и задать новую";
  const fixBtnGradient = goalReached
    ? "linear-gradient(90deg,#16a34a,#22c55e)"
    : "linear-gradient(90deg,#d97706,#f59e0b)";
  const fixBtnShadow = goalReached
    ? "0 4px 14px rgba(34,197,94,.35)"
    : "0 4px 14px rgba(245,158,11,.35)";
  const fixButtonHtml = showFixBtn
    ? `<button onclick="showFixTeamGoalSheet()" style="display:block;width:100%;margin-top:10px;background:${fixBtnGradient};border:none;color:#fff;font-size:13px;font-weight:800;padding:11px 12px;border-radius:11px;cursor:pointer;box-shadow:${fixBtnShadow}">${fixBtnLabel}</button>`
    : "";
  const teamTempoHtml=`<div style="background:rgba(59,130,246,.10);border:1px solid rgba(59,130,246,.24);border-top:none;border-radius:0 0 14px 14px;padding:9px 13px;margin:0 0 10px;color:#93c5fd;font-size:12px;font-weight:900;display:flex;align-items:center;gap:8px">
    <span>${tempoIcon}</span><span>${tempoText}</span>
  </div>`;
  const teamGoalCard=`<div style="background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.28);border-radius:14px 14px 0 0;padding:13px 14px;margin-bottom:0">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <span style="font-size:13px;font-weight:700">🏆 Цель команды</span>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        <span style="font-size:11px;color:var(--hint)">${goalInfo.daysLeft} дн. осталось</span>
        <button onclick="showTeamGoalHistorySheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:700;padding:3px 8px;border-radius:8px;cursor:pointer" title="История целей">📜</button>
        <button onclick="showGoalEditSheet()" style="background:rgba(37,99,235,.25);border:1px solid rgba(37,99,235,.5);color:var(--blue);font-size:11px;font-weight:700;padding:3px 10px;border-radius:8px;cursor:pointer">✏️ Изменить</button>
      </div>
    </div>
    <div style="font-size:26px;font-weight:800;color:var(--blue);margin-bottom:8px">${fmtA(TEAM_TOTAL)} <span style="font-size:14px;color:var(--hint);font-weight:400">/ ${fmtA(TEAM_GOAL)}</span></div>
    <div style="height:8px;background:rgba(255,255,255,.08);border-radius:4px;overflow:hidden;margin-bottom:6px">
      <div style="height:100%;width:${TEAM_PCT}%;background:linear-gradient(90deg,#2563eb,#60a5fa);border-radius:4px;transition:width .6s"></div>
    </div>
    <div style="display:flex;justify-content:space-between">
      <span style="font-size:12px;color:var(--hint)">Осталось ${fmtA(Math.max(0, TEAM_GOAL-TEAM_TOTAL))}</span>
      <span style="font-size:13px;font-weight:700;color:var(--blue)">${TEAM_PCT}%</span>
    </div>
    ${fixButtonHtml}
  </div>${teamTempoHtml}`;

  // Горизонтальная полоса статов
  const statsGrid=`<div class="card" style="margin-bottom:10px">
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:0;text-align:center">
      <div style="padding:8px 4px;border-right:1px solid rgba(255,255,255,.07)">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:5px">📊 СР. В ДЕНЬ</div>
        <div style="font-size:16px;font-weight:700;color:var(--blue)">${fmtA(avgDay)}</div>
      </div>
      <div style="padding:8px 4px;border-right:1px solid rgba(255,255,255,.07);cursor:pointer" onclick="${bestDay.date?`showDayStatsSheet(${bestDay.date.getDate()},${bestDay.date.getFullYear()},${bestDay.date.getMonth()})`:'void 0'}">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:5px">🔥 ЛУЧШИЙ</div>
        <div style="font-size:16px;font-weight:700;color:var(--green)">${fmtA(bestDay.total)}</div>
        <div style="font-size:9px;color:var(--hint);margin-top:2px">${bestDay.date?bestDay.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"—"}</div>
      </div>
      <div style="padding:8px 4px;border-right:1px solid rgba(255,255,255,.07);cursor:pointer" onclick="${worstDay.date?`showDayStatsSheet(${worstDay.date.getDate()},${worstDay.date.getFullYear()},${worstDay.date.getMonth()})`:'void 0'}">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:5px">📉 ХУДШИЙ</div>
        <div style="font-size:16px;font-weight:700;color:var(--red)">${fmtA(worstDay.total)}</div>
        <div style="font-size:9px;color:var(--hint);margin-top:2px">${worstDay.date?worstDay.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"—"}</div>
      </div>
      <div style="padding:8px 4px">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:5px"><span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--green);animation:pulse 2s infinite;vertical-align:middle;margin-right:2px"></span>ОНЛАЙН</div>
        <div style="font-size:16px;font-weight:700;color:var(--green)">${onlineCount}<span style="font-size:12px;color:var(--hint);font-weight:400"> / ${OPS.length}</span></div>
      </div>
    </div>
  </div>`;

  // График — сроки задачи
  const dLabels=dailySeries.labels;
  const planData=dLabels.map(()=>Math.round(TEAM_GOAL/Math.max(goalInfo.daysTotal,1)));

  const chartHtml=`<div class="card">
    <div class="ct">Временная линия ${fmtGoalDate(goalInfo.from)} — ${fmtGoalDate(goalInfo.to)}</div>
    <div style="position:relative;height:140px;width:100%;overflow:hidden"><canvas id="daily-chart"></canvas></div>
    <div style="display:flex;gap:12px;margin-top:10px;font-size:11px;color:var(--hint)">
      <span style="display:flex;align-items:center;gap:4px"><span style="display:inline-block;width:12px;height:10px;background:rgba(251,146,60,.55);border-radius:2px"></span>Факт</span>
      <span style="display:flex;align-items:center;gap:4px"><span style="display:inline-block;width:12px;height:3px;background:rgba(255,255,255,.3);border-radius:2px;border:1px dashed rgba(255,255,255,.5)"></span>План</span>
    </div>
  </div>`;

  // Лидеры — шапка
  const changeBadge=CHANGE_PCT>=0
    ?`<span style="background:rgba(74,222,128,.15);color:var(--green);font-size:12px;font-weight:700;padding:3px 10px;border-radius:8px;display:inline-flex;align-items:center;gap:3px">↑ +${CHANGE_PCT}%</span>`
    :`<span style="background:rgba(248,113,113,.15);color:var(--red);font-size:12px;font-weight:700;padding:3px 10px;border-radius:8px;display:inline-flex;align-items:center;gap:3px">↓ ${CHANGE_PCT}%</span>`;

  // Лидеры — компактный пьедестал
  const podOrd=sorted.length>=3?[sorted[1],sorted[0],sorted[2]]:[sorted[0],sorted[1]||null].filter(Boolean);
  const medals=["🥈","🥇","🥉"]; const heights=[44,60,34];
  const podHtml=`<div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <div style="font-size:11px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;font-weight:600">Лидеры</div>
      ${changeBadge}
    </div>
    <div style="display:flex;align-items:flex-end;justify-content:center;gap:6px">
      ${podOrd.map((op,i)=>`<div style="flex:1;text-align:center">
        <div style="display:flex;justify-content:center;margin-bottom:3px">${opAva(op,i===1?36:28)}</div>
        <div style="font-size:13px;margin-bottom:1px">${medals[i]}</div>
        <div style="font-size:10px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${op.name}</div>
        <div style="background:rgba(255,255,255,.06);border-radius:6px 6px 0 0;height:${heights[i]}px;display:flex;align-items:flex-end;justify-content:center;padding-bottom:5px;margin-top:3px">
          <span style="font-size:10px;font-weight:700;color:var(--blue)">${fmtA(op.earned)}</span>
        </div>
      </div>`).join("")}
    </div>
  </div>`;

  // Компактные карточки операторов
  const opsHtml=sorted.map((op,rank)=>{
    const opTargetInfo=getTeamOperatorTarget(op);
    const opGoal=Number(opTargetInfo.targetAmount||op.goal||0);
    const pct=progressPct(op.earned, opGoal);
    const opChange=changePct(op.earned, op.prev_earned);
    const rankMedal=rank===0?"🥇":rank===1?"🥈":rank===2?"🥉":"";
    const badge=opGoal>0&&op.earned>=opGoal?"⭐":"";
    return `<div class="opcard" onclick="openOpStats(${op.tg})" style="padding:10px 12px;margin-bottom:6px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        ${opAva(op,28)}
        <div style="flex:1;min-width:0">
          <div style="display:flex;align-items:center;gap:5px">
            <span style="font-weight:600;font-size:14px">${rankMedal?rankMedal+" ":""}${op.name}${badge?" "+badge:""}</span>
            ${op.online?`<span style="display:flex;align-items:center;gap:2px;font-size:10px;color:var(--green)"><span class="online-dot"></span>онлайн</span>`:""}
          </div>
          <div style="font-size:11px;color:var(--hint);margin-top:1px">цель ${fmtA(opGoal)} · <span style="color:${changeBadgeColor(opChange)};font-weight:600">${changeBadgeText(opChange)}</span></div>
        </div>
        <div style="text-align:right;flex-shrink:0">
          <div style="font-size:16px;font-weight:700;color:var(--blue)">${fmtA(op.earned)}</div>
          <div style="font-size:11px;font-weight:600;color:${pct>=100?"var(--green)":"var(--hint)"}">${pct}%</div>
        </div>
      </div>
      <div style="height:5px;background:rgba(255,255,255,.08);border-radius:3px;overflow:hidden;position:relative">
        <div style="height:100%;width:${Math.min(pct,100)}%;background:${pct>=100?"var(--green)":"var(--btn)"};border-radius:3px;transition:width .6s"></div>
        <div style="position:absolute;left:${Math.min(pct,100)-0.5}%;top:-1px;width:2px;height:7px;background:${pct>=100?"var(--green)":"var(--blue)"}55;border-radius:1px"></div>
      </div>
      <div style="display:flex;justify-content:space-between;margin-top:4px;font-size:9px;color:var(--hint)">
        <span>${fmtA(0)}</span>
        <span style="color:var(--hint)">цель ${fmtA(opGoal)}</span>
      </div>
    </div>`;
  }).join("");

  el.innerHTML=`${renderAgencyGoalCard()}${teamGoalCard}${statsGrid}${chartHtml}${opsHtml}<div id="stage4-admin-panels"></div>`;
  renderAdminStage4Panels();

  // Рисуем график
  if(_dailyChartInst){ _dailyChartInst.destroy(); _dailyChartInst=null; }
  const ctx=document.getElementById("daily-chart");
  if(ctx){
    _dailyChartInst=new Chart(ctx,{
      type:"bar",
      data:{
        labels:dLabels,
        datasets:[
          {label:"Факт",data:dailyTotals,backgroundColor:"rgba(251,146,60,.55)",borderColor:"#fb923c",borderWidth:1,borderRadius:3},
          {label:"План",data:planData,type:"line",borderColor:"rgba(255,255,255,.3)",borderDash:[5,4],borderWidth:1.5,fill:false,tension:0,pointRadius:0},
        ]
      },
      options:{
        responsive:true,maintainAspectRatio:false,
        onResize: null,
        animation:{duration:400},
        plugins:{legend:{display:false},tooltip:{
          mode:"index",intersect:false,
          callbacks:{label:c=>`${c.dataset.label}: ${fmtA(c.raw)}`},
          backgroundColor:"rgba(0,0,0,.8)",titleColor:"#fff",bodyColor:"#94a3b8",
        }},
        scales:{
          x:{grid:{display:false},ticks:{color:"rgba(255,255,255,.3)",font:{size:10},maxTicksLimit:8}},
          y:{grid:{color:"rgba(255,255,255,.05)"},ticks:{color:"rgba(255,255,255,.3)",font:{size:10},callback:v=>fmtA(v)}},
        }
      }
    });
  }
}

// ── Sheets для главной страницы команды ──

function showGoalEditSheet(){
  const kpiLabels = (SUBTYPES.kpi || []).map(x=>x.label);
  const opRows=OPS.map(op=>`
    <div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.05)">
      ${opAva(op,30)}
      <div style="flex:1">
        <div style="font-weight:600;font-size:13px">${op.name}</div>
        <div style="font-size:11px;color:var(--hint)">Факт за период: ${fmtA(getTeamOperatorTarget(op).total||0)}</div>
      </div>
      <label style="font-size:11px;color:var(--hint);width:112px">Цель $
        <input class="team-goal-target-input" data-op="${op._uuid}" type="number" min="0" step="1" value="${Math.round(getTeamOperatorTarget(op).targetAmount||0)}" oninput="updateTeamGoalSumPreview()" style="width:100%;margin-top:4px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.1);color:#fff;border-radius:8px;padding:7px 8px;font-size:13px;font-weight:800;outline:none;text-align:right">
      </label>
    </div>`).join("");

  const kpiRows=OPS.map(op=>{
    const goals=KPI_GOALS[String(op._uuid)] || {};
    return `<div style="background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.07);border-radius:12px;padding:10px;margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        ${opAva(op,24)}
        <div style="font-size:13px;font-weight:700">${op.name}</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        ${kpiLabels.map(label=>`
          <label style="font-size:11px;color:var(--hint)">
            ${label}
            <input class="kpi-goal-input" data-op="${op._uuid}" data-subtype="${label}" type="number" min="0" value="${goals[label]||0}" style="width:100%;margin-top:4px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);color:#fff;border-radius:10px;padding:8px;font-size:13px;font-weight:700;outline:none">
          </label>`).join("")}
      </div>
    </div>`;
  }).join("");

  // Операторы из базы, которых нет в команде — для примера показываем что база = OPS
  showSheet(`<h3>✏️ Цель команды & Операторы</h3>
    <div style="background:rgba(37,99,235,.10);border:1px solid rgba(37,99,235,.22);border-radius:12px;padding:12px;margin-bottom:12px">
      <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Общая цель считается автоматически</div>
      <div id="team-goal-sum-preview" style="font-size:24px;font-weight:900;color:var(--blue)">${fmtA(TEAM_GOAL)}</div>
      <div style="font-size:11px;color:var(--hint);margin-top:3px">Сумма персональных целей участников</div>
    </div>
    <div class="field"><label>Начало периода</label>
      <input type="date" id="goal-start" value="${toIsoDate(TEAM_GOAL_FROM)}"></div>
    <div class="field"><label>Конец периода</label>
      <input type="date" id="goal-end" value="${toIsoDate(TEAM_GOAL_TO)}"></div>
    <div style="margin:18px 0 10px;font-size:13px;font-weight:700;color:var(--hint);text-transform:uppercase;letter-spacing:.5px">Участники цели</div>
    <div style="font-size:12px;color:var(--hint);margin-bottom:10px">0 значит оператор не участвует в текущей цели. Общая цель = сумма всех персональных сумм.</div>
    ${opRows}

    <div style="margin:18px 0 10px;font-size:13px;font-weight:700;color:var(--hint);text-transform:uppercase;letter-spacing:.5px">KPI цели по подтипам</div>
    <div style="font-size:12px;color:var(--hint);margin-bottom:10px">0 значит цель не задана. Факт считается по утвержденным KPI в периоде цели команды.</div>
    ${kpiRows}
    <button class="sheetbtn" onclick="saveGoalAndKpi()">Сохранить цель и KPI</button>
    <button class="sheetbtn cancel" onclick="closeSheet()" style="margin-top:14px">Закрыть</button>`);
  updateTeamGoalSumPreview();
}

function getTeamGoalTargetInputs(){
  return Array.from(document.querySelectorAll(".team-goal-target-input")).map(input=>({
    operator_id: input.dataset.op || "",
    target_amount: Math.max(0, parseFloat(input.value || "0") || 0),
  })).filter(x=>x.operator_id);
}

function updateTeamGoalSumPreview(){
  const sum=getTeamGoalTargetInputs().reduce((s,x)=>s+(Number(x.target_amount)||0),0);
  const el=document.getElementById("team-goal-sum-preview");
  if(el) el.textContent=fmtA(sum);
}

async function saveTeamGoal(keepSheet=false){
  const fromRaw = (document.getElementById("goal-start")?.value || "").trim();
  const toRaw = (document.getElementById("goal-end")?.value || "").trim();
  const from = parseGoalDateInput(fromRaw);
  const to = parseGoalDateInput(toRaw);
  const operatorTargets = getTeamGoalTargetInputs();
  const amt = operatorTargets.reduce((s,x)=>s+(Number(x.target_amount)||0),0);
  if(amt <= 0){ toast("Задайте сумму хотя бы одному участнику"); return false; }
  if(!from || !to){ toast("Укажите корректные даты периода"); return false; }
  if(to < from){ toast("Конец периода не может быть раньше начала"); return false; }
  try{
    const r = await GoalApi.saveTeamGoal({
      date_from: toIsoDate(from),
      date_to: toIsoDate(to),
      operator_targets: operatorTargets,
    });
    const d = await r.json();
    if(!r.ok || !d.ok){
      toast("Ошибка: " + (d.error || "не удалось сохранить цель"));
      return false;
    }
    TEAM_GOAL = amt;
    TEAM_GOAL_FROM = from;
    TEAM_GOAL_TO = to;
    syncTeamOperatorTargets(d.operator_targets || []);
    await loadTeamGoalProgress();
    recalcTeamStats();
    if(!keepSheet) closeSheet();
    renderStats();
    if(!keepSheet) toast("Цель команды обновлена");
    return true;
  }catch(e){
    toast("Ошибка соединения");
    return false;
  }
}

async function loadOperatorPayroll(){
  if(!S.isAdmin) return;
  try{
    const r=await PayrollApi.listOperators();
    if(!r.ok) return;
    const d=await r.json();
    if(!d.ok) return;
    OPERATOR_PAYROLL = d.operators || [];
    OPERATOR_PAYROLL.forEach(p=>{
      const op=OPS.find(o=>String(o._uuid)===String(p.operator_id));
      if(!op) return;
      op.salary = Number(p.total_amount || 0);
      op.bonus = 0;
      op.owed = Number(p.total_amount || 0);
      op.payrollRevenue = Number(p.revenue_amount || 0);
      op.payrollGoal = Number(p.goal_amount || 0);
      op.payrollGoalReached = !!p.goal_reached;
      op.payrollPeriodLabel = p.period_label || "";
      op.pendingPayoutsTotal = Number(p.pending_payouts_total || 0);
      op.pendingPayoutsCount = Number(p.pending_payouts_count || 0);
    });
  }catch(e){
    console.warn("loadOperatorPayroll failed", e);
  }
}

async function loadMyPayroll(){
  if(S.isAdmin) return;
  try{
    const r=await PayrollApi.me();
    if(!r.ok) return;
    const d=await r.json();
    if(!d.ok) return;
    MY_PAYROLL = d.payroll || null;
    MY_PAYOUTS = d.payouts || [];
    const op=getCurrentOperator();
    if(op && MY_PAYROLL){
      op.salary = Number(MY_PAYROLL.total_amount || 0);
      op.bonus = 0;
      op.owed = Number(MY_PAYROLL.total_amount || 0);
      op.payrollRevenue = Number(MY_PAYROLL.revenue_amount || 0);
      op.payrollGoal = Number(MY_PAYROLL.goal_amount || 0);
      op.payrollGoalReached = !!MY_PAYROLL.goal_reached;
      op.last_paid = MY_PAYROLL.last_payout?.created_at
        ? new Date(MY_PAYROLL.last_payout.created_at).toLocaleDateString("ru-RU")
        : "";
      op.paid_history = MY_PAYOUTS.map(p=>({
        id: p.id || "",
        periodLabel: p.period_label || "",
        status: p.status || "pending",
        date: p.created_at ? new Date(p.created_at).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",year:"2-digit",hour:"2-digit",minute:"2-digit"}) : "",
        revenue: Number(p.revenue_amount || 0),
        amt: Number(p.total_amount || 0),
      }));
    }
  }catch(e){
    console.warn("loadMyPayroll failed", e);
  }
}

async function loadModelPayroll(){
  if(!S.isAdmin) return;
  try{
    const r=await PayrollApi.listModels();
    if(!r.ok) return;
    const d=await r.json();
    if(!d.ok) return;
    MODEL_PAYROLL = d.models || [];
  }catch(e){
    console.warn("loadModelPayroll failed", e);
  }
}

async function loadPayroll(){
  if(!S.isAdmin) return;
  await Promise.all([loadOperatorPayroll(), loadModelPayroll()]);
}

// ── Фиксация цели команды + история ───────────────────────────
async function showFixTeamGoalSheet(){
  let snap = null;
  let goalDateTo = null;
  try{
    const r = await GoalApi.getTeamProgress();
    const d = await r.json();
    if(r.ok && d.ok){
      snap = d.progress;
      goalDateTo = d.team_goal && d.team_goal.date_to ? new Date(d.team_goal.date_to) : null;
    }
  }catch(e){}
  const total = snap ? Number(snap.team_total||0) : TEAM_TOTAL;
  const goal = snap ? Number(snap.team_goal||0) : TEAM_GOAL;
  const pct = goal>0 ? Math.round((total/goal)*100) : 0;
  const opsList = snap ? (snap.operators || []) : [];
  const reached = total >= goal && goal > 0;
  const today = new Date(); today.setHours(0,0,0,0);
  if(goalDateTo) goalDateTo.setHours(0,0,0,0);
  const expired = !!(goalDateTo && today > goalDateTo);
  const canFix = reached || expired;

  const opsRows = opsList.map(o=>{
    const t = Number(o.total||0);
    const tgt = Number(o.target_amount||0);
    const opPct = tgt>0 ? Math.round((t/tgt)*100) : 0;
    let stColor = "var(--hint)";
    let stLabel = "—";
    if(tgt>0){
      if(t >= tgt*1.0001){ stColor="var(--green)"; stLabel="перевыполнил"; }
      else if(t >= tgt){ stColor="var(--green)"; stLabel="выполнил"; }
      else { stColor="var(--red)"; stLabel="не выполнил"; }
    }
    return `<div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.05)">
      <div style="flex:1">
        <div style="font-size:12px;font-weight:700">${o.name||"Оператор"}</div>
        <div style="font-size:10px;color:${stColor};margin-top:2px">${stLabel} · ${opPct}%</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:12px;font-weight:700;color:${stColor}">${fmtA(t)}</div>
        <div style="font-size:10px;color:var(--hint)">из ${fmtA(tgt)}</div>
      </div>
    </div>`;
  }).join("");

  let stateBanner = "";
  if(reached){
    stateBanner = `<div style="background:rgba(34,197,94,.1);border:1px solid rgba(34,197,94,.28);color:var(--green);border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:12px;font-weight:700">🏆 Цель достигнута досрочно</div>`;
  } else if(expired){
    stateBanner = `<div style="background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.32);color:#fbbf24;border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:12px;font-weight:700">⏳ Срок цели истёк — цель не выполнена. Сохраним результат и зададим новую.</div>`;
  } else {
    stateBanner = `<div style="background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.28);color:var(--red);border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:12px;font-weight:700">Зафиксировать можно после достижения цели или после истечения срока. Если хотите завершить досрочно вручную — поменяйте дату окончания цели на сегодня или раньше через "✏️ Изменить".</div>`;
  }

  const totalColor = reached ? "var(--green)" : (expired ? "#fbbf24" : "var(--text)");
  const daysTotalSnap = Number(snap?.days_total || 0);
  const daysUsedSnap = Number(snap?.days_used ?? snap?.days_elapsed ?? 0);
  const daysAheadSnap = (snap?.days_ahead != null)
    ? Number(snap.days_ahead)
    : (reached && snap?.days_left != null ? Math.max(0, Number(snap.days_left)) : 0);
  const aheadInfo = reached && daysAheadSnap>0 ? ` · опережение на ${daysAheadSnap} дн.` : "";
  const periodInfo = snap ? `${daysTotalSnap} дн. (использовано ${daysUsedSnap})${aheadInfo}` : "—";

  showSheet(`<h3>Завершить цель и задать новую</h3>
    ${stateBanner}
    <div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:10px 12px;margin-bottom:12px">
      <div style="font-size:12px;color:var(--hint);margin-bottom:4px">Команда заработала</div>
      <div style="font-size:22px;font-weight:900;color:${totalColor}">${fmtA(total)} <span style="font-size:12px;color:var(--hint);font-weight:400">/ ${fmtA(goal)}</span></div>
      <div style="font-size:12px;color:var(--hint);margin-top:4px">${pct}% · ${periodInfo}</div>
    </div>
    <div style="font-size:11px;font-weight:800;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">Операторы</div>
    <div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07);border-radius:10px;padding:4px 12px;margin-bottom:12px">
      ${opsRows || `<div style="font-size:12px;color:var(--hint);padding:8px 0">Нет операторов</div>`}
    </div>
    <button class="sheetbtn" onclick="confirmFixTeamGoal()" ${canFix?"":"disabled style=\"opacity:.4;cursor:not-allowed\""}>Завершить и задать новую</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`, {fullscreen: true});
}

async function confirmFixTeamGoal(){
  try{
    const r = await GoalApi.fixTeamGoal();
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      toast("Ошибка: " + (d.error || `не удалось зафиксировать (${r.status})`));
      return;
    }
    closeSheet();
    pushNotif("Цель команды зафиксирована в истории","success","🏆");
    toast("Зафиксировано ✓");
    // Сразу открываем форму новой цели
    setTimeout(()=>{ showGoalEditSheet(); }, 400);
  }catch(e){
    toast("Ошибка соединения");
  }
}

async function showTeamGoalHistorySheet(){
  let items = [];
  try{
    const r = await GoalApi.teamHistory();
    const d = await r.json();
    if(r.ok && d.ok) items = d.items || [];
  }catch(e){}
  const cards = items.map((h,idx)=>{
    const ops = Array.isArray(h.operators_json) ? h.operators_json : [];
    const opsHtml = ops.map(o=>{
      const t = Number(o.total||0);
      const tgt = Number(o.target||0);
      const status = o.status||"no_target";
      const sColor = status==="overperformed" ? "var(--green)" : status==="completed" ? "var(--green)" : status==="underperformed" ? "var(--red)" : "var(--hint)";
      const sLabel = status==="overperformed" ? "перевыполнил" : status==="completed" ? "выполнил" : status==="underperformed" ? "не выполнил" : "—";
      return `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.05);font-size:12px">
        <div>
          <div style="font-weight:700">${o.name||"Оператор"}</div>
          <div style="font-size:10px;color:${sColor};margin-top:2px">${sLabel} · ${o.pct||0}%${o.max_day?` · max ${fmtA(o.max_day)}`:""}</div>
        </div>
        <div style="text-align:right">
          <div style="font-weight:700;color:${sColor}">${fmtA(t)}</div>
          <div style="font-size:10px;color:var(--hint)">из ${fmtA(tgt)}</div>
        </div>
      </div>`;
    }).join("");
    const fixedAt = h.fixed_at ? new Date(h.fixed_at).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}) : "—";
    const ahead = Number(h.days_ahead||0);
    const ds = h.date_from ? String(h.date_from).slice(0,10) : "";
    const de = h.date_to ? String(h.date_to).slice(0,10) : "";
    return `<div class="card" style="margin-bottom:10px;cursor:pointer" onclick="document.getElementById('hist-det-${idx}').classList.toggle('hidden')">
      <div style="display:flex;justify-content:space-between;align-items:start;gap:10px">
        <div style="flex:1">
          <div style="font-size:13px;font-weight:800">${fmtA(h.team_total||0)} <span style="font-size:11px;color:var(--hint);font-weight:400">/ ${fmtA(h.goal_amount||0)} · ${h.team_pct||0}%</span></div>
          <div style="font-size:11px;color:var(--hint);margin-top:2px">${ds} — ${de}${ahead>0?` · −${ahead} дн.`:""}</div>
          <div style="font-size:10px;color:var(--hint);margin-top:1px">Зафиксировано: ${fixedAt}</div>
        </div>
        <div style="font-size:12px;color:var(--blue)">▾</div>
      </div>
      <div id="hist-det-${idx}" class="hidden" style="margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,.07)">
        <div style="font-size:11px;font-weight:800;color:var(--hint);text-transform:uppercase;margin-bottom:6px">Операторы</div>
        ${opsHtml || `<div style="font-size:12px;color:var(--hint)">Нет данных</div>`}
      </div>
    </div>`;
  }).join("");
  showSheet(`<h3>История целей команды</h3>
    ${items.length ? cards : `<div style="font-size:12px;color:var(--hint);padding:14px 0;text-align:center">История пуста — пока ни одна цель не зафиксирована</div>`}
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`, {fullscreen:true});
}

async function saveAllKpiGoals(keepSheet=false){
  const grouped = {};
  document.querySelectorAll(".kpi-goal-input").forEach(input=>{
    const op = input.dataset.op || "";
    const subtype = input.dataset.subtype || "";
    if(!op || !subtype) return;
    if(!grouped[op]) grouped[op] = {};
    grouped[op][subtype] = parseInt(input.value || "0", 10) || 0;
  });
  try{
    for(const [operatorId, goals] of Object.entries(grouped)){
      await saveOperatorKpiGoals(operatorId, goals);
    }
    await loadKpiGoals();
    recalcAllData();
    renderStats();
    if(!keepSheet) showGoalEditSheet();
    if(!keepSheet) toast("KPI цели сохранены ✓");
    return true;
  }catch(e){
    toast("Ошибка сохранения KPI целей");
    return false;
  }
}

async function saveGoalAndKpi(){
  const goalOk = await saveTeamGoal(true);
  if(!goalOk) return;
  const kpiOk = await saveAllKpiGoals(true);
  if(!kpiOk) return;
  closeSheet();
  await loadTeamGoalProgress();
  recalcAllData();
  renderStats();
  toast("Цель и KPI сохранены ✓");
}

function showDayStatsSheet(dayNum, yearArg=null, monthArg=null){
  const y = Number.isInteger(yearArg) ? yearArg : NOW.getFullYear();
  const m = Number.isInteger(monthArg) ? monthArg : NOW.getMonth();
  const dayIdx = dayNum-1;
  const targetStart = new Date(y, m, dayNum, 0, 0, 0, 0);
  const targetEnd = new Date(y, m, dayNum, 23, 59, 59, 999);
  const dayEntries = (INCOME_HISTORY||[]).filter(h=>{
    if((h.status||"")!=="approved") return false;
    const d = _entryDate(h);
    if(!d) return false;
    return d >= targetStart && d <= targetEnd;
  });
  const dayTotal = dayEntries.reduce((s,h)=>s+Math.max(0,Number(h.amt||0)),0);
  const mn=targetStart.toLocaleString("ru",{month:"long"});
  const working=OPS
    .filter(o=>dayEntries.some(e=>String(e.tg)===String(o.tg)));

  const rowsHtml=working.map(op=>{
    const opDayEntries = dayEntries.filter(e=>String(e.tg)===String(op.tg));
    const dayAmt = opDayEntries.reduce((s,e)=>s+Math.max(0,Number(e.amt||0)),0);
    const models = buildModelBreakdown(opDayEntries, dayAmt).slice(0,4);
    const types = buildTypeBreakdown(opDayEntries, dayAmt).slice(0,4);
    return `<div style="background:rgba(255,255,255,.04);border-radius:12px;padding:12px;margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
        ${opAva(op,30)}
        <div style="font-weight:600;font-size:14px">${op.name}</div>
        <div style="margin-left:auto;font-size:17px;font-weight:700;color:var(--blue)">${fmtA(dayAmt)}</div>
      </div>
      <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:5px">Модели</div>
      ${models.length ? models.map(m=>`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid rgba(255,255,255,.04)">
        <span style="font-size:13px">${m.name}</span>
        <span style="font-size:13px;font-weight:600;color:var(--blue)">${fmtA(m.amount)}</span>
      </div>`).join("") : `<div style="font-size:11px;color:var(--hint);padding:4px 0">Нет подтвержденных записей</div>`}
      <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin:8px 0 5px">Типы дохода</div>
      ${types.map(e=>`<div style="display:flex;justify-content:space-between;padding:4px 0">
        <span style="font-size:12px;color:var(--hint)">${e.name}</span>
        <span style="font-size:12px;font-weight:600;color:${e.color}">${fmtA(e.amount)}</span>
      </div>`).join("")}
      <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid rgba(255,255,255,.07);margin-top:4px">
        <div style="font-size:11px;font-weight:700;color:var(--hint)">ИТОГО</div>
        <div style="font-size:15px;font-weight:800;color:var(--blue)">${fmtA(dayAmt)}</div>
      </div>
    </div>`;
  }).join("")||`<div class="empty"><div class="empty-icon">📭</div><div>Нет подтвержденных данных за этот день</div></div>`;

  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">📅 ${dayNum} ${mn} ${y}</div>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Закрыть</button>
      </div>
      <div style="background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.25);border-radius:12px;padding:12px 14px">
        <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Общий доход</div>
        <div style="font-size:28px;font-weight:800;color:var(--blue)">${fmtA(dayTotal)}</div>
        <div style="font-size:12px;color:var(--hint);margin-top:4px">${working.length} оператор(а) работали</div>
      </div>
    </div>
    <div class="journal-list">${rowsHtml}</div>
  </div>`, { fullscreen:true });
}

function showAllDaysSheet(){
  const totals=_ALL_DAILY;
  const mn=NOW.toLocaleString("ru",{month:"long"});
  const rows=totals.map((total,i)=>{
    const d=i+1;
    const ds=`${d<10?"0"+d:d} ${mn}`;
    const isBest=i===_bestDayIdx, isWorst=i===_worstDayIdx;
    return `<div onclick="closeSheet();setTimeout(()=>showDayStatsSheet(${d}),200)" style="display:flex;justify-content:space-between;align-items:center;padding:10px 8px;border-radius:10px;cursor:pointer;border-bottom:1px solid rgba(255,255,255,.04)" ontouchstart="this.style.background='rgba(255,255,255,.06)'" ontouchend="this.style.background='transparent'">
      <div style="font-size:13px;color:var(--hint)">${ds}${isBest?" 🔥":isWorst?" 📉":""}</div>
      <div style="display:flex;align-items:center;gap:8px">
        <div style="font-size:14px;font-weight:700;color:var(--blue)">${fmtA(total)}</div>
        <span style="color:var(--hint)">›</span>
      </div>
    </div>`;
  }).join("");

  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">📆 Все дни</div>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Закрыть</button>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--hint)">
        <span>${DAY_OF_MONTH} дней данных</span>
        <span>Всего: <b style="color:var(--blue)">${fmtA(TEAM_TOTAL)}</b></span>
      </div>
    </div>
    <div class="journal-list">${rows}</div>
  </div>`, { fullscreen:true });
}



let _donutInst=null;
let _incomeDonutInst=null;
let _opBarInst=null;

function openTeamOpStats(tg, teamId, operatorId){
  setStatsOperatorContext({ scope: "team", teamId: String(teamId || ""), operatorId: String(operatorId || "") });
  S.statsOp=tg;
  renderOpStats();
}

function openOpStats(tg){
  clearStatsOperatorContext();
  S.statsOp=tg;
  renderOpStats();
}

function renderOpStats(){
  const op=OPS.find(o=>o.tg===S.statsOp);
  if(!op) return;
  const el=document.getElementById("page-stats");
  const ctx = S.statsOpContext || null;
  const ctxTeam = ctx && ctx.scope === "team" ? (getLoadedTeamDashboard().teams || []).find(t=>String(t.id)===String(ctx.teamId || "")) : null;
  const ctxMember = ctxTeam ? (ctxTeam.members || []).find(m=>String(m.operator_id||"")===String(ctx.operatorId||"")) : null;
  const targetInfo=getTeamOperatorTarget(op);
  const opGoal=ctxMember ? Number(ctxMember.target_amount || 0) : Number(targetInfo.targetAmount||op.goal||0);
  const opEarned=ctxMember ? ownerTeamMemberDoneV2(ctxMember) : Number(targetInfo.total);
  const goalInfo=ctxTeam ? getGoalPeriodInfoFromDates(ctxTeam.goal?.date_from, ctxTeam.goal?.date_to) : getTeamGoalPeriodInfo();
  const opDaysLeft=ctxMember ? Number(goalInfo.daysLeft || 0) : Number(targetInfo.shiftDaysLeft||goalInfo.daysLeft||DAYS_LEFT||0);
  const pct=progressPct(opEarned, opGoal);
  const goalReached=opGoal>0 && opEarned>=opGoal;
  const goalTargetColor=goalReached?"var(--green)":"var(--orange)";

  const expNow=opGoal*(Math.max(goalInfo.daysElapsed,0)/Math.max(goalInfo.daysTotal,1));
  const opTempo=expNow>0?Math.round((safeDiv(opEarned, expNow, 1)-1)*100):0;
  let tClass="ontrack",tIcon="⚡",tText="";
  if(opTempo>=10){tClass="ahead";tIcon="📈";tText=`Опережение на ${opTempo}%`;}
  else if(opTempo<=-10){tClass="behind";tIcon="⚠️";tText=`Отстаёт от плана на ${Math.abs(opTempo)}%`;}
  else{tText=`Идёт по плану (${opTempo>=0?"+":""}${opTempo}%)`;}

  const opChange=changePct(op.earned, op.prev_earned);
  const opChangeBadge=`<span style="background:${opChange===null?"rgba(255,255,255,.06)":opChange>=0?"rgba(74,222,128,.15)":"rgba(248,113,113,.15)"};color:${changeBadgeColor(opChange)};font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px">${changeBadgeText(opChange)}</span>`;

  const today=DAY_OF_MONTH;
  const dLabels=Array.from({length:today},(_,i)=>i+1);
  const dData=dLabels.map(d=>op.spark[d-1]||0);
  const avgVal=Math.round(opEarned/Math.max(today,1));
  const avgLine=dLabels.map(()=>avgVal);
  const opApprovedEntries = getApprovedEntries({ opTg: op.tg });

  const kpiMap = new Map();
  opApprovedEntries.filter(e=>(e.typeId||"")==="kpi").forEach(e=>{
    const key = (e.subtype || "Без подтипа").trim();
    kpiMap.set(key, (kpiMap.get(key) || 0) + 1);
  });
  const opKpiGoals = KPI_GOALS[String(op._uuid)] || {};
  Object.keys(opKpiGoals).forEach(type=>{
    if(!kpiMap.has(type)) kpiMap.set(type, 0);
  });
  const kpiBreakdown = Array.from(kpiMap.entries())
    .sort((a,b)=>(opKpiGoals[b[0]]||0)-(opKpiGoals[a[0]]||0) || b[1]-a[1])
    .map(([type, done], idx)=>({
      type,
      done,
      target: parseInt(opKpiGoals[type] || 0, 10) || 0,
      color: MODEL_COLOR_POOL[idx % MODEL_COLOR_POOL.length],
    }));

  // По типам/моделям — только реальные approved записи из БД
  const incomeTypes = buildTypeBreakdown(opApprovedEntries, opEarned).slice(0,6);
  const modelShare = buildModelBreakdown(opApprovedEntries, opEarned).slice(0,6);

  el.innerHTML=`
    <button class="backbtn" onclick="clearStatsOperatorContext();S.statsOp=null;renderStats()">← Все операторы</button>
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
      ${opAva(op,44)}
      <div>
        <div style="font-size:18px;font-weight:700">${op.name}</div>
        <div style="font-size:12px;color:var(--hint);margin-top:3px;display:flex;align-items:center;gap:6px">Месяц ${opChangeBadge}</div>
      </div>
      ${op.online?`<span style="margin-left:auto;display:flex;align-items:center;gap:5px;font-size:12px;color:var(--green)"><span class="online-dot"></span>онлайн</span>`:""}
    </div>

    <div class="tempo ${tClass}">${tIcon} <span>${tText}</span></div>

    <div class="card">
      <div style="font-size:32px;font-weight:800;color:var(--blue)">${fmtA(opEarned)}</div>
      <div style="font-size:12px;color:var(--hint);margin-top:4px">${fmtGoalDate(goalInfo.from)} — ${fmtGoalDate(goalInfo.to)} · план ${fmtA(opGoal)}</div>
    </div>

    <div class="card">
      <div class="ct">Цель</div>
      <div class="gwrap">
        <div class="dwrap" style="overflow:hidden">
          <canvas id="dc2"></canvas>
          <div class="dpct" style="color:${pct>=100?"var(--green)":"var(--text)"}">${pct}%</div>
        </div>
        <div style="flex:1">
          <div class="goal-metric-grid">
            <div class="goal-metric-card ${goalReached?"":"warn"}">
              <div class="goal-metric-label" style="color:${goalTargetColor}">Цель</div>
              <div class="goal-metric-value ${goalReached?"green":"orange"}">${fmtA(opGoal)}</div>
            </div>
            <div class="goal-metric-card">
              <div class="goal-metric-label" style="color:var(--green)">Заработано</div>
              <div class="goal-metric-value green">${fmtA(opEarned)}</div>
            </div>
          </div>
          <div class="grow"><span>Осталось</span><span style="color:${opEarned>=opGoal?"var(--green)":"var(--red)"}">${fmtA(Math.max(0,opGoal-opEarned))}</span></div>
          <div class="grow"><span>В день нужно</span><span style="color:var(--orange)">${fmtA(Math.max(0,opGoal-opEarned)/Math.max(opDaysLeft,1))}</span></div>
          <div class="grow"><span>Дней осталось</span><span>${opDaysLeft}</span></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
        <div class="ct" style="margin-bottom:0">По дням</div>
        <div style="font-size:11px;color:var(--hint)">Дней осталось <b style="color:var(--text)">${opDaysLeft}</b></div>
      </div>
      <div style="position:relative;height:130px;width:100%;overflow:hidden"><canvas id="op-chart"></canvas></div>
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <div class="ct" style="margin-bottom:0">KPI Выполнение</div>
        <span style="font-size:11px;color:var(--hint)">план админа / факт</span>
      </div>
      ${(kpiBreakdown.length?kpiBreakdown:[{type:"Нет KPI",done:0,target:0,color:"#64748b"}]).map(k=>{
        const maxDots=Math.max(k.target,k.done,1);
        const dots=Array.from({length:maxDots},(_,i)=>
          `<span style="width:13px;height:13px;border-radius:50%;display:inline-block;flex-shrink:0;background:${i<k.done?k.color:"rgba(255,255,255,.1)"}"></span>`
        ).join("");
        return `<div style="display:flex;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.05)">
          <span style="background:${k.color}22;color:${k.color};font-size:11px;padding:3px 8px;border-radius:6px;min-width:72px;text-align:center;font-weight:600;flex-shrink:0">${k.type}</span>
          <div style="flex:1;display:flex;gap:3px;flex-wrap:wrap">${dots}</div>
          <div style="font-size:12px;font-weight:700;color:${k.target>0&&k.done>=k.target?"var(--green)":"var(--hint)"};min-width:28px;text-align:right">${k.done}/${k.target||"—"}</div>
        </div>`;
      }).join("")}
    </div>

    <div class="card">
      <div class="ct">По типам дохода</div>
      <div style="display:flex;align-items:center;gap:16px">
        <div style="position:relative;width:90px;height:90px;flex-shrink:0;overflow:hidden">
          <canvas id="income-donut" width="90" height="90"></canvas>
        </div>
        <div style="flex:1">
          ${incomeTypes.map(t=>`<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0">
            <div style="display:flex;align-items:center;gap:6px">
              <span style="width:9px;height:9px;border-radius:50%;background:${t.color};display:inline-block;flex-shrink:0"></span>
              <span style="font-size:12px">${t.name}</span>
            </div>
            <span style="font-size:12px;font-weight:700">${t.pct}%</span>
          </div>`).join("")}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="ct">По моделям</div>
      ${modelShare.map(m=>{
        const amt=Math.round(m.amount||0);
        const pctL=Math.round((m.pct||0)*100);
        return `<div style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
            <span>${m.name}</span>
            <span style="font-weight:700">${fmtA(amt)} <span style="color:var(--hint);font-weight:400">(${pctL}%)</span></span>
          </div>
          <div style="height:5px;background:rgba(255,255,255,.08);border-radius:3px;overflow:hidden">
            <div style="height:100%;width:${Math.max(4,pctL)}%;background:${m.color||'var(--btn)'};border-radius:3px;transition:width .5s"></div>
          </div>
        </div>`;
      }).join("")}
    </div>`;

  // Пончик цели
  if(_donutInst){_donutInst.destroy();_donutInst=null;}
  const dc2=document.getElementById("dc2");
  if(dc2) _donutInst=new Chart(dc2,{type:"doughnut",data:{datasets:[{data:[pct,100-pct],backgroundColor:[pct>=100?"#4ade80":op.color,"rgba(255,255,255,.06)"],borderWidth:0}]},options:{cutout:"72%",plugins:{legend:{display:false},tooltip:{enabled:false}},animation:{duration:400}}});

  // Барчарт по дням (оранжевый)
  if(_opBarInst){_opBarInst.destroy();_opBarInst=null;}
  const oc=document.getElementById("op-chart");
  if(oc) _opBarInst=new Chart(oc,{type:"bar",data:{labels:dLabels,datasets:[
    {label:"Факт",data:dData,backgroundColor:"rgba(251,146,60,.55)",borderColor:"#fb923c",borderWidth:1,borderRadius:3},
    {label:"Среднее",data:avgLine,type:"line",borderColor:"rgba(255,255,255,.3)",borderDash:[4,3],borderWidth:1.5,fill:false,pointRadius:0},
  ]},options:{responsive:true,maintainAspectRatio:false,animation:{duration:300},plugins:{legend:{display:false}},scales:{
    x:{grid:{display:false},ticks:{color:"rgba(255,255,255,.3)",font:{size:9},maxTicksLimit:10}},
    y:{grid:{color:"rgba(255,255,255,.04)"},ticks:{color:"rgba(255,255,255,.3)",font:{size:9},callback:v=>"$"+v}}
  }}});

  // Пончик по типам дохода
  if(_incomeDonutInst){_incomeDonutInst.destroy();_incomeDonutInst=null;}
  const idc=document.getElementById("income-donut");
  if(idc) _incomeDonutInst=new Chart(idc,{type:"doughnut",data:{datasets:[{data:incomeTypes.map(t=>t.pct),backgroundColor:incomeTypes.map(t=>t.color),borderWidth:0,borderRadius:2}]},options:{cutout:"60%",plugins:{legend:{display:false},tooltip:{enabled:false}},animation:{duration:500}}});
}



