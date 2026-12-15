// ═══════════════════════════════════════════════════════════════
// STATS PAGE
// ═══════════════════════════════════════════════════════════════
let _dailyChartInst=null;

async function loadTeamDashboard(force=false){
  if(!force && S.teamDashboard && S.teamDashboardLoaded) return S.teamDashboard;
  if(S.__teamDashboardLoadingPromise) return S.__teamDashboardLoadingPromise;
  S.__teamDashboardLoadingPromise = (async ()=>{
    const r = await TeamApi.teamDashboard();
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok) throw new Error(d.error || "team_dashboard_failed");
    S.teamDashboard = d;
    S.teamDashboardLoaded = true;
    window.MiniAppStore?.bindDomains?.({ teams: d });
    window.MiniAppQueryClient?.setQueryData?.("teams", d);
    return d;
  })();
  try{
    return await S.__teamDashboardLoadingPromise;
  }finally{
    S.__teamDashboardLoadingPromise = null;
  }
}

async function _afterTeamRosterSave(res){
  const rc = res && res.roster_changes ? res.roster_changes : {};
  const added = Number(rc.added || 0);
  const removed = Number(rc.removed || 0);
  if(added + removed > 0){
    if(typeof loadTeamRosterEvents === "function") await loadTeamRosterEvents(true);
    toast(`Состав обновлён. Журнал команд → Состав: +${added}${removed?`, −${removed}`:""}`);
    return;
  }
  toast("Сохранено ✓");
}

function canViewTeamJournal(){
  const d = getLoadedTeamDashboard();
  return !!(d.is_owner || d.can_edit_all_teams || d.can_view_all_teams || String(d.role || "") === "owner");
}

async function loadTeamArchive(force=false){
  if(!canViewTeamJournal()) return [];
  if(!force && Array.isArray(S.teamArchive)) return S.teamArchive;
  const r = await TeamApi.listTeamArchive();
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok) return [];
  S.teamArchive = d.items || [];
  return S.teamArchive;
}

async function loadTeamRosterEvents(force=false){
  if(!canViewTeamJournal()) return [];
  if(!force && Array.isArray(S.teamRosterEvents)) return S.teamRosterEvents;
  const r = await TeamApi.listTeamRosterEvents();
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok) return [];
  S.teamRosterEvents = d.items || [];
  return S.teamRosterEvents;
}

function _ensureTeamRosterJournalFilters(){
  const J = window.JournalFilterSheets;
  if(!J) return null;
  if(!S.teamRosterJournalFilters) S.teamRosterJournalFilters = J.createJournalFilterState();
  return S.teamRosterJournalFilters;
}

function _resetTeamRosterJournalFilters(){
  const J = window.JournalFilterSheets;
  if(J){
    J.closeJournalFilterPopover();
    S.teamRosterJournalFilters = J.createJournalFilterState();
  }
  const bar = document.getElementById("team-roster-filter-bar");
  if(bar) bar.innerHTML = _teamRosterJournalFilterBarHtml();
  const el = document.getElementById("team-archive-list");
  if(el && S.teamJournalTab === "roster") _paintTeamRosterJournalList(el);
}

function _applyTeamRosterJournalFilters(draft){
  S.teamRosterJournalFilters = draft;
  const bar = document.getElementById("team-roster-filter-bar");
  if(bar) bar.innerHTML = _teamRosterJournalFilterBarHtml();
  const el = document.getElementById("team-archive-list");
  if(el && S.teamJournalTab === "roster") _paintTeamRosterJournalList(el);
}

function _paintTeamRosterJournalList(el){
  const J = window.JournalFilterSheets;
  const raw = (S.teamRosterEvents || []).slice();
  const items = J
    ? J.applyJournalFilters(raw, _ensureTeamRosterJournalFilters(), {
        typeOf: (e) => String(e.event_type || ""),
        modelOf: (e) => String(e.team_id || ""),
        operatorOf: (e) => String(e.operator_id || ""),
      })
    : raw;
  el.innerHTML = items.length
    ? items.map(renderTeamRosterEventCard).join("")
    : `<div class="empty"><div class="empty-icon">📭</div><div>Пока нет событий состава</div><div style="font-size:11px;color:var(--hint);margin-top:8px;line-height:1.4">События появляются после изменения состава уже созданной команды (добавление или исключение оператора).</div></div>`;
}

function showTeamRosterJournalFilterSheet(dimension, anchorBtn){
  const J = window.JournalFilterSheets;
  if(!J || !anchorBtn) return;
  const state = _ensureTeamRosterJournalFilters();
  const d = getLoadedTeamDashboard();
  const teamItems = (d.teams || []).map((t)=>[String(t.id), ownerTeamNameV2(t)]);
  const opItems = [...new Map((S.teamRosterEvents || []).map((e)=>[String(e.operator_id), String(e.operator_name || "Оператор")])).entries()];
  if(dimension === "type"){
    J.showJournalFilterPopover("type", {
      title: "Тип события",
      items: [["member_added", "Добавлен"], ["member_removed", "Исключён"]],
    }, state, _applyTeamRosterJournalFilters, anchorBtn);
    return;
  }
  if(dimension === "model"){
    J.showJournalFilterPopover("model", { title: "Команда", items: teamItems }, state, _applyTeamRosterJournalFilters, anchorBtn);
    return;
  }
  if(dimension === "operator"){
    J.showJournalFilterPopover("operator", { title: "Оператор", items: opItems }, state, _applyTeamRosterJournalFilters, anchorBtn);
  }
}

function _teamRosterJournalFilterBarHtml(){
  const J = window.JournalFilterSheets;
  if(!J) return "";
  const d = getLoadedTeamDashboard();
  const teamMap = Object.fromEntries((d.teams || []).map((t)=>[String(t.id), ownerTeamNameV2(t)]));
  const opMap = Object.fromEntries([...new Map((S.teamRosterEvents || []).map((e)=>[String(e.operator_id), String(e.operator_name || "Оператор")])).entries()]);
  return J.renderFilterBar(_ensureTeamRosterJournalFilters(), [
    { id: "type", all: "Все типы", map: { member_added: "Добавлен", member_removed: "Исключён" } },
    { id: "model", all: "Все команды", map: teamMap },
    { id: "operator", all: "Все операторы", map: opMap },
  ], {
    open: (dim) => `showTeamRosterJournalFilterSheet('${dim.id}', this)`,
    reset: "_resetTeamRosterJournalFilters()",
  });
}

function getLoadedTeamDashboard(){
  return S.teamDashboard || {teams:[], operators:[], is_owner:false, role:"operator", period:{}, agency_name:"OFBOT", free_operators_count:0, free_operators:[]};
}

function sortOperatorsForTeamPicker(list, teamId){
  const tid = String(teamId || "");
  return [...(list || [])].sort((a,b)=>{
    const aFree = !a.current_team_id;
    const bFree = !b.current_team_id;
    if(aFree !== bFree) return aFree ? -1 : 1;
    const aOwn = String(a.current_team_id || "") === tid;
    const bOwn = String(b.current_team_id || "") === tid;
    if(aOwn !== bOwn) return aOwn ? -1 : 1;
    const aBusy = !!a.current_team_id && !aOwn;
    const bBusy = !!b.current_team_id && !bOwn;
    if(aBusy !== bBusy) return aBusy ? 1 : -1;
    return String(a.name || "").localeCompare(String(b.name || ""), "ru");
  });
}

function uiChipBtn(label, onclick, variant="ghost", size=""){
  const mod = variant && variant !== "ghost" ? ` ui-chip-btn--${variant}` : "";
  const sz = size ? ` ui-chip-btn--${size}` : "";
  return `<button type="button" class="ui-chip-btn${mod}${sz}" onclick="${onclick}">${label}</button>`;
}

function renderTeamsToolbarV3({ archiveCount=0, rosterCount=0, freeCount=0, canCreate=false, showJournal=true, reorderContext="", reorderCount=0 }={}){
  const freeBtn = freeCount > 0
    ? uiChipBtn(`Свободные ${freeCount}`, "showFreeOperatorsSheet()", "rose", "xs")
    : "";
  const createBtn = canCreate
    ? uiChipBtn("+ Создать", "showOwnerTeamSheetV2()", "blue", "xs")
    : "";
  const journalTotal = (archiveCount || 0) + (rosterCount || 0);
  const journalBtn = showJournal && canViewTeamJournal()
    ? uiChipBtn(`Журнал${journalTotal ? ` (${journalTotal})` : ""}`, "showTeamArchiveSheet()", "ghost", "xs")
    : "";
  return `<div class="between teams-toolbar" style="margin:10px 2px 6px;align-items:center;gap:6px">
    <div class="teams-toolbar-title-row">
      <div class="teams-toolbar-title">Команды</div>
      ${renderTeamsReorderToggle(reorderContext, reorderCount)}
    </div>
    <div class="row teams-toolbar-actions" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">
      ${freeBtn}
      ${journalBtn}
      ${createBtn}
    </div>
  </div>`;
}

function _teamShiftSessionRows(teamId){
  const sessions = SHIFT_ACTIVE_SESSIONS || [];
  const team = teamId
    ? (getLoadedTeamDashboard().teams || []).find((t)=>String(t.id) === String(teamId))
    : null;
  const ops = team ? teamOps(team) : [];
  const teamOpIds = new Set(ops.map((o)=>String(o.operator_id || "")).filter(Boolean));
  const teamTgs = new Set(ops.map((o)=>String(parseInt(o.telegram_id || o.tg || 0) || 0)).filter((x)=>x !== "0"));
  const byTg = new Map((OPS||[]).map((o)=>[String(o.tg), o]));
  const byOpId = new Map((OPS||[]).map((o)=>[String(o._uuid || ""), o]));
  return sessions
    .filter((s)=>{
      if(!team) return true;
      const tg = String(parseInt(s.telegram_id || 0) || 0);
      const opId = String(s.operator_id || "");
      return (tg !== "0" && teamTgs.has(tg)) || (opId && teamOpIds.has(opId));
    })
    .map((s)=>{
      const tg = parseInt(s.telegram_id || 0) || 0;
      const member = ops.find((o)=>String(parseInt(o.telegram_id || o.tg || 0) || 0) === String(tg) || String(o.operator_id || "") === String(s.operator_id || ""));
      const op = byTg.get(String(tg))
        || byOpId.get(String(s.operator_id || ""))
        || OPS.find((o)=>String(o._uuid) === String(s.operator_id || ""))
        || (member ? {
          name: member.name,
          color: ownerTeamColorV2(team),
          username: member.username,
          photo_url: member.photo_url || "",
          tg,
          operator_id: member.operator_id,
        } : null);
      return { op, session: s, member };
    })
    .filter((x)=>x.op);
}

function showOnlineOperatorsSheet(teamId){
  const team = teamId
    ? (getLoadedTeamDashboard().teams || []).find((t)=>String(t.id) === String(teamId))
    : null;
  const rows = _teamShiftSessionRows(teamId);
  const list = rows.length
    ? rows.map(({op, session}) => `<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--wa-60)">
        ${personAva(op, 28, op?.color || "#2563eb")}
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:800">${escapeHtml(op.name || "Оператор")}</div>
          <div style="font-size:11px;color:var(--hint);margin-top:2px">${session.started_at?`с ${fmtDT(session.started_at)}`:(op.username ? "@"+escapeHtml(op.username) : "на смене")}</div>
        </div>
        <span class="online-dot"></span>
        <span style="font-size:11px;color:var(--green);font-weight:700">онлайн</span>
      </div>`).join("")
    : `<div style="padding:16px 0;text-align:center;color:var(--hint);font-size:13px">Сейчас никто не на смене</div>`;
  const title = team ? `${ownerTeamNameV2(team)} · на смене (${rows.length})` : `Операторы на смене (${rows.length})`;
  openJournalSubpage(team ? `online-operators-${team.id}` : "online-operators", () => `<div class="journal-shell">
    <div class="journal-header"><div style="font-size:14px;font-weight:900">${title}</div></div>
    <div class="journal-list">${list}</div>
  </div>`);
}

function showTeamOnlineOperatorsSheet(teamId){
  showOnlineOperatorsSheet(teamId);
}

function showFreeOperatorsSheet(){
  const d = getLoadedTeamDashboard();
  const rows = (d.free_operators || []);
  const list = rows.length
    ? rows.map(o=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--wa-60)">
        ${personAva(o, 28)}
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:800">${escapeHtml(o.name || "Оператор")}</div>
          <div style="font-size:11px;color:var(--hint);margin-top:2px">${o.username ? "@"+escapeHtml(String(o.username).replace(/^@/,"")) : "без username"}</div>
        </div>
        <span class="badge orange">свободен</span>
      </div>`).join("")
    : `<div style="padding:16px 0;text-align:center;color:var(--hint);font-size:13px">Все операторы распределены по командам</div>`;
  openJournalSubpage("free-operators", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="font-size:14px;font-weight:900">Свободные операторы</div>
      </div>
      <div style="font-size:11px;color:var(--hint);margin-top:6px">Добавьте их в команду через «Создать» или редактирование состава.</div>
    </div>
    <div class="journal-list">${list}</div>
  </div>`);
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

function canReorderTeams(){
  const d = getLoadedTeamDashboard();
  if(isTeamOwnerView()) return true;
  if(!!d.can_view_all_teams) return true;
  return (d.editable_team_ids || []).length >= 2;
}

function renderTeamsReorderToggle(context, teamCount){
  if(teamCount < 2 || !canReorderTeams()) return "";
  const active = !!(S.teamsReorderMode && S.teamsReorderContext === context);
  return `<button type="button" class="teams-reorder-toggle${active?" active":""}" onclick="toggleTeamsReorderMode('${context}')" title="${active?"Завершить перестановку":"Изменить порядок карточек"}">${active?"✓":"≡"}</button>`;
}

function toggleTeamsReorderMode(context){
  if(S.teamsReorderMode && S.teamsReorderContext === context){
    S.teamsReorderMode = false;
    S.teamsReorderContext = null;
    if(typeof TeamCardsReorder !== "undefined") TeamCardsReorder.unmountAll();
  } else {
    S.teamsReorderMode = true;
    S.teamsReorderContext = context;
  }
  if(typeof renderStats === "function") void renderStats();
}

function renderTeamsReorderList(teams, renderCard, context){
  const list = teams || [];
  const html = list.map((t)=>renderCard(t)).join("");
  if(!S.teamsReorderMode || S.teamsReorderContext !== context || list.length < 2) return html;
  return `<div class="teams-reorder-list is-active" data-reorder-context="${context}">
    ${list.map((t)=>`<div class="teams-reorder-item" data-team-id="${String(t.id)}">${renderCard(t)}</div>`).join("")}
  </div>`;
}

function mergeAssignedTeamOrder(assignedIds, selectedId, reorderedSubsetIds){
  const sid = String(selectedId || "");
  const subset = (reorderedSubsetIds || []).map(String);
  let oi = 0;
  return (assignedIds || []).map((id)=>{
    if(String(id) === sid) return sid;
    const next = subset[oi++];
    return next != null ? next : String(id);
  });
}

function applyTeamDashboardLocalOrder(teamIds){
  if(!S.teamDashboard || !Array.isArray(S.teamDashboard.teams)) return;
  const byId = Object.fromEntries(S.teamDashboard.teams.map((t)=>[String(t.id), t]));
  const ordered = (teamIds || []).map((id)=>byId[String(id)]).filter(Boolean);
  const rest = S.teamDashboard.teams.filter((t)=>!(teamIds || []).includes(String(t.id)));
  S.teamDashboard.teams = [...ordered, ...rest];
}

async function persistTeamsReorder(context, orderedSubsetIds){
  let teamIds = (orderedSubsetIds || []).map(String);
  if(context === "teamlead-assigned"){
    const assignedIds = (S.__teamsReorderAssignedIds || []).map(String);
    const isFullAssigned = teamIds.length === assignedIds.length
      && assignedIds.every((id)=>teamIds.includes(String(id)));
    teamIds = isFullAssigned
      ? teamIds
      : mergeAssignedTeamOrder(assignedIds, S.__teamsReorderSelectedId || "", orderedSubsetIds);
  }
  const r = await TeamApi.reorderTeams({ team_ids: teamIds });
  const payload = await r.json().catch(()=>({}));
  if(!r.ok || !payload.ok){
    toast(payload.error || "Не удалось сохранить порядок");
    if(typeof renderStats === "function") void renderStats();
    return;
  }
  S.teamDashboard = payload;
  S.teamDashboardLoaded = true;
  applyTeamDashboardLocalOrder(teamIds);
  toast("Порядок команд сохранён");
}

function afterRenderTeamsReorderMounts(){
  if(!S.teamsReorderMode || typeof TeamCardsReorder === "undefined") return;
  document.querySelectorAll(".teams-reorder-list.is-active[data-reorder-context]").forEach((root)=>{
    const context = root.dataset.reorderContext || "";
    TeamCardsReorder.mount(root, {
      onReorder: (ids)=>persistTeamsReorder(context, ids),
    });
  });
}

function resolveTeamleadSelectedTeamId(editableIds){
  const editable = (editableIds || []).map(String);
  const preferred = String(S.ownerSelectedTeamId || "");
  if(preferred && editable.includes(preferred)) return preferred;
  return editable[0] || "";
}

function selectTeamleadTeamV2(teamId){
  S.ownerSelectedTeamId = teamId;
  renderTeamleadStatsPage();
}

function teamOps(team){ return team?.members || []; }
function teamDone(team){ return Number(team?.metrics?.total_amount || 0); }
function teamGoalAmount(team){ return Number(team?.goal?.goal_amount || 0); }
function teamKpiGoal(team){
  const members = teamOps(team);
  const sumFromMembers = members.reduce((s,m)=>s+Number(m?.target_kpi || m?.kpi_target_total || 0),0);
  if(sumFromMembers > 0) return sumFromMembers;
  return Number(team?.goal?.kpi_goal || 0);
}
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
function teamDashboardTotals(teams){
  const standard = teams.reduce((s,t)=>s+Number(t.metrics?.standard_amount||0),0);
  const alt = teams.reduce((s,t)=>s+Number(t.metrics?.alt_amount||0),0);
  const goal = teams.reduce((s,t)=>s+teamGoalAmount(t),0);
  const kpi = teams.reduce((s,t)=>s+Number(t.metrics?.kpi_count||0),0);
  const kpiGoal = teams.reduce((s,t)=>s+teamKpiGoal(t),0);
  return {standard, alt, done: standard + alt, goal, kpi, kpiGoal, pct: Math.round((standard + alt) / Math.max(1, goal) * 100)};
}

function renderInsightBannersForStats(mountId, page, teamId){
  const el = (typeof findInsightBannerMount === "function" ? findInsightBannerMount(mountId) : null) || document.getElementById(mountId);
  if(!el || typeof renderInsightBanners !== "function") return;
  renderInsightBanners(el, { page, teamId, mountId, immediate: true });
}

async function renderAdminInsightBanners(){
  let page = "agency";
  let teamId = null;
  try{
    const d = getLoadedTeamDashboard();
    const editable = (d.editable_team_ids || []).map(String);
    if(!isTeamOwnerView() && editable.length){
      page = "team";
      teamId = resolveTeamleadSelectedTeamId(editable);
    }
  }catch(_e){}
  renderInsightBannersForStats("insight-banners-admin", page, teamId);
}


function ownerTeamNameV2(team){ return String(team?.name || "Команда"); }
function ownerTeamColorV2(team){ return String(team?.color || "#60a5fa"); }
function ownerTeamIconV2(team){ return String(team?.avatar || team?.icon || ownerTeamNameV2(team).slice(0,2) || "T").slice(0,2).toUpperCase(); }
function teamPhotoUrl(team){ return String(team?.photo_url || "").trim(); }
function teamAvatarInner(teamOrDraft){
  const photo = String(teamOrDraft?.photo_url || teamOrDraft?.photoUrl || "").trim();
  const icon = String(teamOrDraft?.avatar || teamOrDraft?.icon || "").trim();
  if(photo) return `<img src="${photo.replace(/"/g,"&quot;")}" alt="" style="width:100%;height:100%;border-radius:inherit;object-fit:cover" />`;
  if(icon) return icon;
  return ownerTeamIconV2(teamOrDraft);
}
function teamAvatarHtml(team, size){
  const sz = Number(size) || 36;
  const inner = teamAvatarInner(team);
  const isImg = String(inner).startsWith("<img");
  const style = isImg
    ? `width:${sz}px;height:${sz}px;overflow:hidden;padding:0;border-radius:12px`
    : `width:${sz}px;height:${sz}px;font-size:${Math.round(sz * 0.42)}px`;
  return `<div class="avatar team-avatar" style="${style}">${inner}</div>`;
}
function teamGoalPeriodDatesLabel(team){
  const from = String(team?.goal?.date_from || "");
  const to = String(team?.goal?.date_to || "");
  if(!from || !to) return teamPeriodLabel();
  return `${from.slice(5)} - ${to.slice(5)}`;
}
function renderOwnerTeamPeriodChartCard(team){
  return `<div class="card" style="margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <div class="ct" style="margin-bottom:0;text-transform:uppercase;font-size:11px;color:var(--hint);letter-spacing:.4px">По дням</div>
      <div class="badge blue">${teamGoalPeriodDatesLabel(team)}</div>
    </div>
    <div style="position:relative;height:150px;width:100%;overflow:hidden"><canvas id="team-period-chart"></canvas></div>
  </div>`;
}
function drawOwnerTeamPeriodChart(team){
  const series = buildTeamGoalPeriodDailySeries(team);
  const earned = teamDone(team);
  const draw = () => drawGoalPeriodBarChart("team-period-chart", series, earned);
  if(window.MiniAppChartLoader){
    MiniAppChartLoader.ensureChartJs().then(draw).catch(()=>{});
    return;
  }
  draw();
}
function pickOwnerTeamPhotoV2(){ document.getElementById("owner-team-photo-input")?.click(); }
async function onOwnerTeamPhotoPickedV2(ev){
  const file = ev?.target?.files?.[0];
  ev.target.value = "";
  if(!file) return;
  if(!String(file.type || "").startsWith("image/")){ toast("Выберите файл изображения"); return; }
  try{
    const dataUrl = await compressImageFileToDataUrl(file);
    S.ownerTeamDraftV3.photoUrl = dataUrl;
    renderOwnerTeamSheetV2();
  }catch(_e){
    toast("Не удалось обработать фото");
  }
}
function teamLeadsList(team){
  const list = Array.isArray(team?.team_leads) ? team.team_leads.filter(Boolean) : [];
  return list.length ? list : (teamLead(team) ? [teamLead(team)] : []);
}
function ownerTeamLeadNameV2(team){ const names = teamLeadsList(team).map(u=>u.name).filter(Boolean); return names.length ? names.join(", ") : "не назначен"; }
function ownerTeamLeadLabelV2(team){ return (teamLeadsList(team).length > 1 ? "Тимлиды: " : "Тимлид: ") + ownerTeamLeadNameV2(team); }
function ownerTeamMemberTargetV2(op){ return Number(op?.target_amount || 0); }
function ownerTeamMemberStandardV2(op){ return Number(op?.metrics?.standard_amount || 0); }
function ownerTeamMemberAltV2(op){ return Number(op?.metrics?.alt_amount || 0); }
function ownerTeamMemberKpiCountV2(op){ return Number(op?.metrics?.kpi_count || 0); }
function ownerTeamMemberDoneV2(op){ return ownerTeamMemberStandardV2(op) + ownerTeamMemberAltV2(op); }
function renderMemberEarnedBreakdownHtml(op){
  const standard = ownerTeamMemberStandardV2(op);
  const alt = ownerTeamMemberAltV2(op);
  const kpi = ownerTeamMemberKpiCountV2(op);
  const kpiHtml = kpi > 0 ? `<span><b>KPI</b> ${kpi}</span>` : "";
  return `<div class="td2-member-breakdown">
    <span><b>OnlyFans</b> <span style="color:var(--green)">${fmtA(standard)}</span></span>
    <span><b>Crypto</b> <span style="color:var(--gold)">${fmtA(alt)}</span></span>
    ${kpiHtml}
  </div>`;
}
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
function teamGoalPeriodLabel(team){
  const from = String(team?.goal?.date_from || "");
  const to = String(team?.goal?.date_to || "");
  if(!from || !to) return "период не задан";
  const toDate = new Date(`${to}T00:00:00`);
  if(Number.isNaN(toDate.getTime())) return `${from.slice(5)} - ${to.slice(5)}`;
  const today = new Date();
  today.setHours(0,0,0,0);
  const diff = Math.ceil((toDate.getTime() - today.getTime()) / 86400000);
  if(diff < 0) return `срок истек (${Math.abs(diff)} дн. назад)`;
  if(diff === 0) return "последний день";
  return `${diff} дн. осталось`;
}
function teamGoalDaysLeft(team){
  const to = String(team?.goal?.date_to || "");
  if(!to) return null;
  const toDate = new Date(`${to}T00:00:00`);
  if(Number.isNaN(toDate.getTime())) return null;
  const today = new Date();
  today.setHours(0,0,0,0);
  return Math.ceil((toDate.getTime() - today.getTime()) / 86400000);
}
function teamGoalDaysLeftShort(team){
  const diff = teamGoalDaysLeft(team);
  if(diff == null) return "-";
  if(diff < 0) return `${Math.abs(diff)} дн. назад`;
  if(diff === 0) return "сегодня";
  return `${diff} дн.`;
}
function goalDaysRemainingText(from, to){
  const end = new Date(`${String(to || "")}T00:00:00`);
  if(!String(to || "") || Number.isNaN(end.getTime())) return "период не задан";
  const today = new Date();
  today.setHours(0,0,0,0);
  const diff = Math.ceil((end.getTime() - today.getTime()) / 86400000);
  if(diff < 0) return `срок истёк ${Math.abs(diff)} дн. назад`;
  return `${Math.max(1, diff)} дн. до конца периода`;
}
function teamCardTodayLabel(){
  return new Date().toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
}
function _teamServerDailyMetrics(team){
  const metrics = team?.metrics || {};
  if(!Array.isArray(metrics.daily)) return null;
  return {
    daily: metrics.daily,
    avg: Number(metrics.avg_per_day || 0),
    best: metrics.best_day || null,
    worst: metrics.worst_day || null,
  };
}
function _serverDailyRow(dateStr, amount){
  const date = typeof parseIsoDate === "function" ? parseIsoDate(String(dateStr || "")) : null;
  if(!date) return null;
  const value = Math.round(Number(amount || 0));
  return { date, value, key: typeof dateKey === "function" ? dateKey(date) : String(dateStr || "") };
}
function buildTeamGoalPeriodDayRows(team){
  const server = _teamServerDailyMetrics(team);
  const goalInfo=getGoalPeriodInfoFromDates(team?.goal?.date_from, team?.goal?.date_to);
  if(server){
    const map = new Map((server.daily || []).map((row)=>[String(row.date || "").slice(0, 10), Number(row.amount || 0)]));
    const rows = [];
    for(let d = _startOfDay(goalInfo.from); d <= goalInfo.to; d.setDate(d.getDate() + 1)){
      const k = typeof dateKey === "function" ? dateKey(d) : String(d).slice(0, 10);
      rows.push({ key: k, date: new Date(d), value: map.get(k) || 0 });
    }
    return rows;
  }
  const tgSet=new Set((team?.members||[]).map(m=>Number(m.telegram_id||m.tg||0)).filter(Boolean));
  const entries=getApprovedEntriesByRange(goalInfo.from, goalInfo.to).filter(e=>tgSet.has(Number(e.tg)));
  return buildDailyRowsFromEntries(entries, goalInfo.from, goalInfo.to);
}
function teamTeamDailyExtremes(team){
  const rows=buildTeamGoalPeriodDayRows(team);
  const positive=rows.filter(r=>Number(r.value||0)>0);
  const bestRow=positive.length?positive.reduce((a,b)=>b.value>a.value?b:a):null;
  const worstRow=positive.length?positive.reduce((a,b)=>b.value<a.value?b:a):null;
  return { bestRow, worstRow, rows };
}
function teamOperatorsCountLabel(count){
  const n = Math.max(0, Number(count) || 0);
  const mod10 = n % 10;
  const mod100 = n % 100;
  let word = "операторов";
  if(mod100 < 11 || mod100 > 14){
    if(mod10 === 1) word = "оператор";
    else if(mod10 >= 2 && mod10 <= 4) word = "оператора";
  }
  return `${n} ${word}`;
}
function teamOperatorsCountBadge(count){
  return `<span class="team-ops-count-badge">${teamOperatorsCountLabel(count)}</span>`;
}

function teamOperatorIsOnShift(op){
  const tg = String(parseInt(op?.telegram_id || op?.tg || 0) || 0);
  const opId = String(op?.operator_id || op?._uuid || "");
  return (SHIFT_ACTIVE_SESSIONS || []).some((s)=>{
    const stg = String(parseInt(s.telegram_id || 0) || 0);
    const sop = String(s.operator_id || "");
    return (tg !== "0" && stg === tg) || (opId && sop === opId);
  });
}

function teamOnlineCount(ops){
  return (ops || []).filter((o)=>teamOperatorIsOnShift(o)).length;
}

function teamGoalPeriodMetrics(team){
  const ops=teamOps(team);
  const done=teamDone(team);
  const server = _teamServerDailyMetrics(team);
  if(server){
    const bestRow = _serverDailyRow(server.best?.date, server.best?.amount);
    const worstRow = _serverDailyRow(server.worst?.date, server.worst?.amount);
    const goalInfo=getGoalPeriodInfoFromDates(team?.goal?.date_from, team?.goal?.date_to);
    const avg = Math.round(server.avg || done / Math.max(1, goalInfo.daysElapsed || 1));
    return {
      ops,
      avg,
      best: bestRow ? bestRow.value : 0,
      worst: worstRow ? worstRow.value : 0,
      bestRow,
      worstRow,
      online: teamOnlineCount(ops),
    };
  }
  const rows=buildTeamGoalPeriodDayRows(team);
  const positive=rows.filter(r=>Number(r.value||0)>0);
  const bestRow=positive.length?positive.reduce((a,b)=>b.value>a.value?b:a):null;
  const worstRow=positive.length?positive.reduce((a,b)=>b.value<a.value?b:a):null;
  const goalInfo=getGoalPeriodInfoFromDates(team?.goal?.date_from, team?.goal?.date_to);
  const avg=Math.round(done/Math.max(1, goalInfo.daysElapsed||rows.length||1));
  return {
    ops,
    avg,
    best:bestRow?Math.round(Number(bestRow.value||0)):0,
    worst:worstRow?Math.round(Number(worstRow.value||0)):0,
    bestRow,
    worstRow,
    online:teamOnlineCount(ops),
  };
}
function teamSecondaryMetrics(team){ return teamGoalPeriodMetrics(team); }

function renderTeamMetricsGrid(team, opts){
  const o = opts || {};
  const m = teamSecondaryMetrics(team);
  const teamId = String(team?.id || "");
  const onlineClick = o.onlineClick === false
    ? ""
    : (o.onlineClick || `event.stopPropagation();showTeamOnlineOperatorsSheet('${teamId}')`);
  const onlineAttrs = onlineClick
    ? ` onclick="${onlineClick}" style="cursor:pointer" title="Операторы команды на смене"`
    : "";
  const extraClass = o.extraClass ? ` ${o.extraClass}` : "";
  return `<div class="team-metrics-grid${extraClass}">
    <div class="team-metric-cell"><span>OnlyFans</span><b>${fmtA(team.metrics?.standard_amount||0)}</b></div>
    <div class="team-metric-cell"><span>Crypto</span><b>${fmtA(team.metrics?.alt_amount||0)}</b></div>
    <div class="team-metric-cell"><span>KPI</span><b>${team.metrics?.kpi_count||0}/${teamKpiGoal(team)}</b></div>
    <div class="team-metric-cell"><span>ср. / день</span><b class="metric-blue">${fmtA(m.avg)}</b></div>
    <div class="team-metric-cell"><span>лучший</span><b class="metric-green">${fmtA(m.best)}</b></div>
    <div class="team-metric-cell"><span>худший</span><b class="metric-red">${fmtA(m.worst)}</b></div>
    <div class="team-metric-cell team-metric-cell--online"${onlineAttrs}><span>онлайн</span><b class="metric-green team-online-val" data-team-id="${teamId}">${m.online}<span class="muted small">/${m.ops.length}</span></b></div>
  </div>`;
}

function renderTeamCardHeadMeta(team, opts={}){
  const m = teamSecondaryMetrics(team);
  const teamId = String(team?.id || "");
  const detailActions = opts.detailActions || "";
  return `<div class="team-card-head-meta">
    ${detailActions}
    <div class="team-card-online" onclick="event.stopPropagation();showTeamOnlineOperatorsSheet('${teamId}')" title="Операторы команды на смене">
      <span class="team-card-online-label">онлайн</span>
      <b class="team-card-online-val team-online-val" data-team-id="${teamId}"><span class="team-card-online-count">${m.online}</span><span class="team-card-online-total">/${m.ops.length}</span></b>
    </div>
  </div>`;
}

function renderTeamCardMetricsBlock(team, opts={}){
  const m=teamGoalPeriodMetrics(team);
  const o=opts||{};
  const bestVal=m.best, worstVal=m.worst;
  let bestClick="", worstClick="";
  if(o.clickableDayExtremes && m.bestRow && bestVal>0){
    const bd=m.bestRow.date;
    bestClick=`showTeamDayStatsSheet('${team.id}', ${bd.getDate()}, ${bd.getFullYear()}, ${bd.getMonth()})`;
  }
  if(o.clickableDayExtremes && m.worstRow && worstVal>0){
    const wd=m.worstRow.date;
    worstClick=`showTeamDayStatsSheet('${team.id}', ${wd.getDate()}, ${wd.getFullYear()}, ${wd.getMonth()})`;
  }
  const bestAttrs=bestClick?` class="team-card-metric team-card-metric--clickable" onclick="event.stopPropagation();${bestClick}"`:` class="team-card-metric"`;
  const worstAttrs=worstClick?` class="team-card-metric team-card-metric--clickable" onclick="event.stopPropagation();${worstClick}"`:` class="team-card-metric"`;
  return `<div class="team-card-metrics-grid${o.detail ? "" : " team-card-metrics-grid--compact"}">
    <div class="team-card-metric"><span>OnlyFans</span><b>${fmtA(team.metrics?.standard_amount||0)}</b></div>
    <div class="team-card-metric"><span>Crypto</span><b>${fmtA(team.metrics?.alt_amount||0)}</b></div>
    <div class="team-card-metric"><span>ср. / день</span><b class="metric-blue">${fmtA(m.avg)}</b></div>
    ${o.detail ? `<div class="team-card-metric"><span>KPI</span><b>${team.metrics?.kpi_count||0}/${teamKpiGoal(team)}</b></div>
    <div${bestAttrs}><span>лучший</span><b class="metric-green">${fmtA(bestVal)}</b></div>
    <div${worstAttrs}><span>худший</span><b class="metric-red">${fmtA(worstVal)}</b></div>` : ""}
  </div>`;
}

function refreshTeamOnlineCounts(){
  if(S.page !== "stats" || typeof getLoadedTeamDashboard !== "function") return;
  document.querySelectorAll(".team-online-val[data-team-id]").forEach((el)=>{
    const teamId = el.getAttribute("data-team-id") || "";
    const team = (getLoadedTeamDashboard().teams || []).find((t)=>String(t.id) === String(teamId));
    if(!team) return;
    const ops = teamOps(team);
    const online = teamOnlineCount(ops);
    el.innerHTML = `<span class="team-card-online-count">${online}</span><span class="team-card-online-total">/${ops.length}</span>`;
  });
}

function teamOperatorStateLabel(op){
  const label = String(op?.status_label || "").trim();
  if(label) return label;
  return teamOperatorIsOnShift(op) ? "онлайн" : "";
}

function teamOperatorStateExtra(op, opts){
  const o = opts || {};
  const prefix = o.prefix || " · ";
  const useSpan = o.useSpan !== false;
  const state = teamOperatorStateLabel(op);
  if(!state) return "";
  const text = useSpan ? `<span class="td2-online">${escapeHtml(state)}</span>` : escapeHtml(state);
  return `${prefix}${text}`;
}

function renderTeamOperatorsSheetRow(op, team){
  const color = ownerTeamColorV2(team);
  const done = ownerTeamMemberDoneV2(op);
  const target = ownerTeamMemberTargetV2(op);
  const pct = Math.max(0, Math.round(done / Math.max(1, target) * 100));
  return `<div class="team-operators-sheet-row">
    ${teamMemberAva(op, team, 38)}
    <div class="team-operators-sheet-main">
      <div class="team-operators-sheet-name">${escapeHtml(op?.name || "Оператор")}</div>
      <div class="team-operators-sheet-sub">Цель ${fmtMoneyByRole(target, "goal", done, target)}${teamOperatorStateExtra(op, {prefix: " · ", useSpan: false})}</div>
    </div>
    <div class="team-operators-sheet-side">
      <div class="team-operators-sheet-money">${fmtMoneyByRole(done, "earned", done, target)}</div>
      <div class="team-operators-sheet-pct">${pct}%</div>
    </div>
  </div>`;
}

function openTeamOperatorsSheet(teamId){
  const team = (getLoadedTeamDashboard().teams || []).find((x)=>String(x.id) === String(teamId));
  if(!team) return;
  const color = ownerTeamColorV2(team);
  const ops = teamOps(team);
  const rows = ops.length
    ? ops.map((op)=>renderTeamOperatorsSheetRow(op, team)).join("")
    : `<div class="card"><div class="small muted">Состав пока пустой.</div></div>`;
  showSheet(`<div class="owner-team-mock team-operators-sheet">
    <div class="td2-section-head" style="margin-top:0">
      <div>
        <div class="td2-section-title">Операторы</div>
        <div class="small muted" style="margin-top:3px">${ownerTeamNameV2(team)} · ${teamOperatorsCountLabel(ops.length)}</div>
      </div>
      <span class="badge blue">${teamGoalPeriodLabel(team)}</span>
    </div>
    <div class="team-operators-sheet-list">${rows}</div>
    <button class="btn dark" onclick="closeSheet()" style="margin-top:10px">Закрыть</button>
  </div>`);
}

function renderGoalProgressBlock(leftLabel, rightLabel, pct, moneyCtx){
  const p=Math.min(100, Math.max(0, Number(pct||0)));
  const ctx=moneyCtx||{};
  const earned=Number(ctx.earned||0);
  const goal=Number(ctx.goal||0);
  let left=leftLabel;
  let right=rightLabel;
  if(ctx.leftRole && ctx.leftAmount != null){
    const lp = ctx.leftPrefix || (ctx.leftRole === "goal" ? "Цель" : ctx.leftRole === "earned" ? "Внесено" : "");
    if(lp && (ctx.leftRole === "earned" || ctx.leftRole === "goal")){
      left = `<span class="goal-v3-label">${lp}</span> ${fmtMoneyByRole(ctx.leftAmount, ctx.leftRole, earned, goal)}`;
    } else {
      left = lp ? `${lp} ${fmtMoneyByRole(ctx.leftAmount, ctx.leftRole, earned, goal)}` : fmtMoneyByRole(ctx.leftAmount, ctx.leftRole, earned, goal);
    }
  }
  if(ctx.rightRole && ctx.rightAmount != null){
    const rp = ctx.rightPrefix || (ctx.rightRole === "goal" ? "Цель" : ctx.rightRole === "earned" ? "Внесено" : "");
    if(rp && (ctx.rightRole === "earned" || ctx.rightRole === "goal")){
      right = `<span class="goal-v3-label">${rp}</span> ${fmtMoneyByRole(ctx.rightAmount, ctx.rightRole, earned, goal)}`;
    } else {
      right = rp ? `${rp} ${fmtMoneyByRole(ctx.rightAmount, ctx.rightRole, earned, goal)}` : fmtMoneyByRole(ctx.rightAmount, ctx.rightRole, earned, goal);
    }
  }
  return `<div class="goal-v3-progress-wrap">
    <div class="goal-v3-progress-labels">
      <span class="goal-v3-earned">${left}</span>
      <span class="goal-v3-left">${right}</span>
    </div>
    <div class="goal-v3-progress"><div style="width:${p}%"></div></div>
  </div>`;
}

function renderPeriodStatsStrip(data, opts){
  const d=data||{};
  const o=opts||{};
  const bestNote=d.bestDate ? `<div class="td2-chip-note">${d.bestDate}</div>` : "";
  const worstNote=d.worstDate ? `<div class="td2-chip-note">${d.worstDate}</div>` : "";
  const bestAttrs=o.bestClick?` style="cursor:pointer" onclick="event.stopPropagation();${o.bestClick}"`:"";
  const worstAttrs=o.worstClick?` style="cursor:pointer" onclick="event.stopPropagation();${o.worstClick}"`:"";
  return `<div class="td2-metrics td2-metrics--compact period-stats-strip">
    <div class="td2-chip"><div class="td2-chip-label">ср. / день</div><div class="td2-chip-val">${fmtA(d.avg||0)}</div></div>
    <div class="td2-chip"${bestAttrs}><div class="td2-chip-label">лучший</div><div class="td2-chip-val green">${fmtA(d.best||0)}</div>${bestNote}</div>
    <div class="td2-chip"${worstAttrs}><div class="td2-chip-label">худший</div><div class="td2-chip-val red">${fmtA(d.worst||0)}</div>${worstNote}</div>
  </div>`;
}

function renderTeamGoalCardV3(team, opts){
  const o=opts||{};
  const color=ownerTeamColorV2(team), ops=teamOps(team), done=teamDone(team), goal=teamGoalAmount(team), pct=teamPct(team), left=Math.max(0,goal-done);
  const canEditGoal=o.canEdit!==false && canEditTeam(team);
  const goalEditButton=canEditGoal && o.showEdit!==false ? uiChipBtn("Изм.", `event.stopPropagation();showOwnerTeamGoalSheetV2('${team.id}')`) : "";
  const closeState=teamGoalCanClose(team);
  const closeLabel=closeState.reached ? "Закрыть" : "Закрыть";
  const closeTitle=closeState.reached ? "Закрыть цель" : "Закрыть по сроку";
  const goalCloseButton=canEditGoal && o.showClose!==false
    ? `<button type="button" class="ui-chip-btn ui-chip-btn--rose${closeState.canClose ? "" : " is-muted"}" onclick="onTeamGoalCloseClick('${team.id}')" title="${closeState.canClose ? closeTitle : "Доступно после достижения цели или окончания срока"}">${closeLabel}</button>`
    : "";
  const headExtra=o.headExtra || "";
  const warnLine=o.hideWarn ? "" : `<div class="goal-v3-warn">Отставание от плана: ${Math.max(0,100-pct)}%</div>`;
  const metricsGrid=o.hideMetrics ? "" : `<div class="team-grid"><div><span>OnlyFans</span><b>${fmtA(team.metrics?.standard_amount||0)}</b></div><div><span>Crypto</span><b>${fmtA(team.metrics?.alt_amount||0)}</b></div><div><span>KPI</span><b>${team.metrics?.kpi_count||0} <span class="muted small">/ ${teamKpiGoal(team)}</span></b></div></div>`;
  const goalRow=renderTeamCardGoalRow(team, {hideRing: !!o.hideRing, goalLabel: o.goalLabel || "Цель"});
  const headText=o.headTitle
    ? `<div class="goal-v3-title-line"><span class="goal-v3-title-prefix">${o.headTitle}</span><span class="goal-v3-team-name">${ownerTeamNameV2(team)}</span></div>${teamOperatorsCountBadge(ops.length)}`
    : `<div class="goal-v3-title">${ownerTeamNameV2(team)}</div>${teamOperatorsCountBadge(ops.length)}`;
  return `<div class="goal-card-v3 team" style="--team-color:${color};--pct:${Math.min(100,pct)}">
    <div class="goal-v3-head">
      <div class="goal-v3-head-main">${teamAvatarHtml(team, 32)}<div class="goal-v3-head-text">${headText}</div></div>
      <div class="goal-v3-actions">${headExtra}<div class="goal-v3-period">${teamGoalPeriodLabel(team)}</div>${goalEditButton}${goalCloseButton}</div>
    </div>
    ${goalRow}
    ${warnLine}
    ${metricsGrid}
  </div>`;
}

function renderOperatorPersonalGoalV3(op, data){
  const d=data||{};
  const pct=Math.min(100, Math.max(0, Number(d.pct||0)));
  const color=d.color||"var(--blue)";
  const reached=!!d.reached;
  return `<div class="goal-card-v3 personal-goal" style="--team-color:${color};--pct:${pct}">
    <div class="goal-v3-head">
      <div class="goal-v3-head-main"><div class="goal-v3-head-text"><div class="goal-v3-title">Моя цель</div></div></div>
      <div class="goal-v3-period">${d.daysLeft != null ? `${d.daysLeft} дн. осталось` : ""}</div>
    </div>
    <div class="between agency-goal-stats">
      <div class="row agency-goal-amounts">
        <div><div class="goal-v3-label">Цель</div><div class="goal-v3-target agency-goal-target">${fmtMoneyByRole(d.goal||0, "goal", d.earned||0, d.goal||0)}</div></div>
        <div class="agency-goal-divider"></div>
        <div><div class="goal-v3-label">Внесено</div><div class="agency-goal-earned">${fmtMoneyByRole(d.earned||0, "earned", d.earned||0, d.goal||0)}</div></div>
      </div>
      <div class="ring"><span>${pct}%</span></div>
    </div>
    ${renderGoalProgressBlock("Прогресс", `Осталось ${fmtA(Math.max(0,(d.goal||0)-(d.earned||0)))}`, pct, {earned:d.earned||0, goal:d.goal||0})}
  </div>`;
}
function teamGoalCanClose(team){
  const goal = Number(teamGoalAmount(team) || 0);
  const done = Number(teamDone(team) || 0);
  const to = String(team?.goal?.date_to || "");
  const toDate = new Date(`${to}T00:00:00`);
  const today = new Date();
  today.setHours(0,0,0,0);
  const expired = !Number.isNaN(toDate.getTime()) && today > toDate;
  const reached = goal > 0 && done >= goal;
  return { canClose: reached || expired, reached, expired };
}
function agencyGoalPhotoUrl(){
  return String((AGENCY_GOAL || {}).photo_url || "").trim();
}
function agencyGoalAvatarInner(){
  const photo = agencyGoalPhotoUrl();
  if(photo) return `<img src="${photo.replace(/"/g,"&quot;")}" alt="" style="width:100%;height:100%;border-radius:inherit;object-fit:cover" />`;
  return "⚡";
}
function agencyGoalAvatarHtml(){
  const inner = agencyGoalAvatarInner();
  const isImg = String(inner).startsWith("<img");
  const style = isImg
    ? "width:44px;height:44px;overflow:hidden;padding:0;border-radius:12px"
    : "width:44px;height:44px;font-size:18px";
  return `<div class="agency-goal-avatar-wrap"><div class="avatar agency-goal-avatar" style="${style}">${inner}</div></div>`;
}
function agencyGoalEditPhotoPreviewHtml(photoUrl){
  const photo = String(photoUrl || "").trim();
  if(photo){
    return `<img src="${photo.replace(/"/g,"&quot;")}" alt="" style="width:52px;height:52px;border-radius:12px;object-fit:cover">`;
  }
  return `<div class="avatar agency-goal-avatar" style="width:52px;height:52px;font-size:22px">⚡</div>`;
}
function pickAgencyGoalPhoto(){
  if(!AGENCY_GOAL_CAN_EDIT){ toast("Нет доступа"); return; }
  document.getElementById("agency-goal-edit-photo-input")?.click();
}
function refreshAgencyGoalEditPhotoUi(){
  const preview = document.getElementById("agency-goal-edit-photo-preview");
  const removeBtn = document.getElementById("agency-goal-edit-photo-remove");
  const draftPhoto = String((S.agencyGoalEditDraft && S.agencyGoalEditDraft.photoUrl) || "");
  if(preview && typeof agencyGoalEditPhotoPreviewHtml === "function"){
    preview.innerHTML = agencyGoalEditPhotoPreviewHtml(draftPhoto);
  }
  if(removeBtn){
    removeBtn.style.display = draftPhoto ? "" : "none";
  }
  if(!preview && typeof showAgencyGoalEditSheet === "function"){
    showAgencyGoalEditSheet();
  }
}
async function onAgencyGoalPhotoPicked(ev){
  const file = ev?.target?.files?.[0];
  ev.target.value = "";
  if(!file) return;
  if(!String(file.type || "").startsWith("image/")){ toast("Выберите файл изображения"); return; }
  try{
    const dataUrl = await compressImageFileToDataUrl(file);
    if(!S.agencyGoalEditDraft) S.agencyGoalEditDraft = {};
    S.agencyGoalEditDraft.photoUrl = dataUrl;
    refreshAgencyGoalEditPhotoUi();
    toast("Фото выбрано: нажмите «Сохранить»");
  }catch(_e){
    toast("Не удалось обработать фото");
  }
}
function clearAgencyGoalEditPhoto(){
  if(!S.agencyGoalEditDraft) S.agencyGoalEditDraft = {};
  S.agencyGoalEditDraft.photoUrl = "";
  refreshAgencyGoalEditPhotoUi();
}
let __agencyGoalPeriodRequest = 0;
async function selectAgencyGoalPeriod(period){
  const kind = ["first_half", "second_half", "total"].includes(String(period)) ? String(period) : "total";
  const requestId = ++__agencyGoalPeriodRequest;
  S.agencyGoalSelectedPeriod = kind;
  const card = document.querySelector(".agency-goal");
  if(card){
    card.classList.add("agency-goal--loading");
    card.querySelectorAll(".agency-goal-period-btn").forEach((btn)=>{
      btn.disabled = true;
      btn.classList.toggle("is-pending", btn.dataset.period === kind);
    });
  }
  try{
    if(typeof loadAgencyGoal === "function") await loadAgencyGoal(kind);
    if(requestId !== __agencyGoalPeriodRequest) return;
    const currentCard = document.querySelector(".agency-goal");
    if(currentCard && typeof ownerAgencyGoalV3 === "function"){
      const replacement = document.createElement("div");
      replacement.innerHTML = ownerAgencyGoalV3().trim();
      const nextCard = replacement.firstElementChild;
      if(nextCard) currentCard.replaceWith(nextCard);
    }
  }catch(e){
    if(typeof toast === "function") toast("Не удалось загрузить период");
  }
}
function ownerAgencyGoalV3(){
  const g = AGENCY_GOAL || {};
  const role = String(getLoadedTeamDashboard().role || "").toLowerCase();
  const combinedGoal = Number(g.combined_goal_amount || 0);
  const canonicalGoal = combinedGoal > 0 ? combinedGoal : Number(g.goal_amount || 0);
  const goal = Number(g.display_goal_amount ?? g.combined_goal_amount ?? g.goal_amount ?? 0);
  const total = Number(g.display_total ?? g.month_total ?? g.total ?? 0);
  const monthTotal = Number(g.month_total ?? total);
  const pctRaw = goal > 0 ? Math.round(total / goal * 100) : 0;
  const pct = Math.min(100, Math.max(0, pctRaw));
  const teams = (getLoadedTeamDashboard().teams || []);
  const opCount = (getLoadedTeamDashboard().operators || []).length;
  const totals = {
    standard: Number(g.standard_amount || 0),
    alt: Number(g.alt_amount || 0),
    kpi: Number(g.kpi_count || 0),
  };
  const canEdit = !!AGENCY_GOAL_CAN_EDIT;
  const periodFrom = g.display_from || g.date_from;
  const periodTo = g.display_to || g.date_to;
  const period = periodFrom && periodTo ? `${fmtAgencyGoalDate(periodFrom)} - ${fmtAgencyGoalDate(periodTo)}` : ownerTeamPeriodV2();
  const factLabel = String(g.fact_label || "Внесено");
  const done = canonicalGoal > 0 && monthTotal >= canonicalGoal;
  const stateClass = done ? " agency-goal--done" : "";
  const canFix = !!g.can_fix;
  const activePeriod = ["first_half", "second_half", "total"].includes(String(g.selected_period))
    ? String(g.selected_period)
    : (["first_half", "second_half", "total"].includes(String(g.display_mode))
      ? String(g.display_mode)
      : (g.current_period === "second_half" ? "second_half" : "total"));
  const periodSwitch = `<div class="agency-goal-period-switch" role="tablist" aria-label="Период цели">
    ${[["first_half","1–15"],["second_half","16–31"],["total","Месяц"]].map(([kind,label]) =>
      `<button type="button" class="agency-goal-period-btn${activePeriod === kind ? " is-active" : ""}" data-period="${kind}" role="tab" aria-selected="${activePeriod === kind}" onclick="event.stopPropagation();selectAgencyGoalPeriod('${kind}')"><span>${label}</span>${kind === activePeriod ? '<i aria-hidden="true"></i>' : ""}</button>`
    ).join("")}
  </div>`;
  const finishLabel = g.reached ? "Завершить достигнутую цель" : "Завершить истекшую цель";
  const finish = canEdit && canFix
    ? `<button type="button" class="ui-chip-btn ui-chip-btn--green ui-chip-btn--wide" onclick="fixAgencyGoal()">${finishLabel}</button>`
    : "";
  const headActions = canEdit
    ? `${role === "teamlead" ? "" : uiChipBtn("История", "showAgencyGoalHistorySheet()")}${uiChipBtn("Изменить", "showAgencyGoalEditSheet()")}`
    : "";
  const statusBadge = done
    ? `<span class="badge green">цель достигнута</span>`
    : (canonicalGoal > 0 && pctRaw < 100 ? `<span class="badge orange">−${Math.max(0, 100 - pctRaw)}%</span>` : "");
  return `<div class="goal-card-v3 agency-goal agency-goal--hero${stateClass}" style="--pct:${pct};--team-color:var(--blue)">
    ${periodSwitch}
    <div class="between agency-goal-head agency-goal-hero-head">
      <div class="row">
        ${agencyGoalAvatarHtml()}
        <div>
          <div class="team-name">Цель агентства</div>
          <div class="small muted">${period}</div>
          <div class="small muted" style="margin-top:2px">Сегодня: ${new Date().toLocaleDateString("ru-RU",{weekday:"long", day:"numeric", month:"long", year:"numeric"})}</div>
        </div>
      </div>
      <div class="goal-v3-actions">${headActions}</div>
    </div>
    <div class="between agency-goal-stats">
      <div class="row agency-goal-amounts">
        <div>
          <div class="goal-v3-label">${factLabel}</div>
          <div class="agency-goal-earned">${fmtMoneyByRole(total, "earned", total, goal)}</div>
        </div>
        <div class="agency-goal-divider"></div>
        <div>
          <div class="goal-v3-label">Цель</div>
          <div class="goal-v3-target agency-goal-target">${fmtMoneyByRole(goal, "goal", total, goal)}</div>
        </div>
      </div>
      <div class="ring"><span>${pctRaw}%</span></div>
    </div>
    ${renderGoalProgressBlock("Прогресс", `<span class="goal-days-left-inline">${escapeHtml(goalDaysRemainingText(periodFrom, periodTo))}</span><span>Осталось ${fmtA(Math.max(0, goal - total))}</span>`, pct, {earned:total, goal})}
    <div class="goal-v3-meta"><span>${teams.length} команды · ${opCount} операторов</span>${statusBadge}</div>
    <div class="team-grid agency-goal-grid">
      <div><span>OnlyFans</span><b>${fmtA(totals.standard)}</b></div>
      <div><span>Crypto</span><b>${fmtA(totals.alt)}</b></div>
      <div><span>KPI</span><b>${totals.kpi}</b></div>
    </div>
    ${finish}
  </div>`;
}
function ownerTeamShellV3(body){
  return `<div class="owner-team-mock"><div class="topbar"><div class="topbar-brand"><div class="topbar-avatar">${agencyGoalAvatarHtml()}</div><div class="title">${agencyNameLabel()}</div>${AGENCY_GOAL_CAN_EDIT ? uiChipBtn("Изм.", "showAgencySettingsSheet()") : ""}</div><div class="pill" style="background:rgba(34,197,94,.16);color:var(--c-22c55e,#22c55e);border:1px solid rgba(34,197,94,.32)">OWNER</div></div>${body}</div>`;
}

function teamleadTeamShellV3(body){
  return `<div class="owner-team-mock"><div class="topbar"><div class="topbar-brand"><div class="topbar-avatar">${agencyGoalAvatarHtml()}</div><div class="title">${agencyNameLabel()}</div></div><div class="pill">ТИМЛИД</div></div>${body}</div>`;
}

function showAgencySettingsSheet(){
  if(!AGENCY_GOAL_CAN_EDIT){ toast("Нет доступа"); return; }
  showSheet(`<div class="owner-team-mock"><h3>Название агентства</h3>
    <div class="agency-settings-photo-row"><div class="agency-settings-photo">${agencyGoalAvatarHtml()}</div><button class="btn dark" type="button" onclick="showAgencyGoalEditSheet()">Изменить аватар</button></div>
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
  if(!S.isAdmin){
    el.innerHTML = `<div class="goal-cards-scope"><div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка целей...</div></div></div>`;
    return;
  }
  el.innerHTML = teamleadTeamShellV3(`<div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка команды...</div></div>`);
}

async function renderOwnerStatsPageV2(){
  const el=document.getElementById("page-stats");
  const hasLoadedDashboard = !!(S.teamDashboardLoaded && S.teamDashboard && Array.isArray(S.teamDashboard.teams));
  if(hasLoadedDashboard){
    renderOwnerStatsPageV2Loaded();
    if(!S.__ownerStatsRefreshPending){
      S.__ownerStatsRefreshPending = true;
      Promise.all([
        (typeof loadTeamsDomain === "function" ? loadTeamsDomain(false) : loadTeamDashboard(false)),
        typeof loadGoalsDomain === "function" ? loadGoalsDomain(false) : (typeof loadAgencyGoal === "function" ? loadAgencyGoal() : Promise.resolve()),
        loadTeamArchive(false),
        loadTeamRosterEvents(false),
      ]).then(()=>{
        if(S.page==="stats" && String((S.teamDashboard && S.teamDashboard.role) || "")==="owner"){
          renderOwnerStatsPageV2Loaded();
        }
      }).catch((e)=>{
        console.warn("owner stats background refresh failed", e);
      }).finally(()=>{
        S.__ownerStatsRefreshPending = false;
      });
    }
    return;
  }
  el.innerHTML = ownerTeamShellV3(`<div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка команд...</div></div>`);
  try{
    await (typeof loadTeamsDomain === "function" ? loadTeamsDomain(true) : loadTeamDashboard(true));
    await Promise.all([loadTeamArchive(false), loadTeamRosterEvents(false)]);
    renderOwnerStatsPageV2Loaded();
  }catch(e){
    el.innerHTML = ownerTeamShellV3(`<div class="card"><div style="font-size:14px;font-weight:800;color:var(--red)">Не удалось загрузить команды</div><div style="font-size:12px;color:var(--hint);margin-top:5px">${String(e.message||e)}</div><button class="btn" onclick="renderOwnerStatsPageV2()" style="margin-top:10px">Повторить</button></div>`);
  }
}

function renderTeamDetailSubpageContent(team){
  const role=String((getLoadedTeamDashboard().role)||"");
  const subpageOpts={ includeAgencyGoal:false };
  if(role==="teamlead") return teamleadTeamShellV3(renderTeamleadSelectedTeamV2(team, subpageOpts));
  return ownerTeamShellV3(renderOwnerSelectedTeamV2(team, subpageOpts));
}
function afterRenderTeamDetailSubpage(team){
  renderInsightBannersForStats("insight-banners-team", "team", team.id);
  setTimeout(()=>drawOwnerTeamPeriodChart(team), 50);
}
function openTeamDetailSubpage(teamId, opts){
  const teams=(getLoadedTeamDashboard().teams||[]);
  const team=teams.find(t=>String(t.id)===String(teamId));
  if(!team) return;
  S.ownerSelectedTeamId=team.id;
  pushSubpage({
    key:"team:"+team.id,
    replace:!!(opts&&opts.replace),
    render:()=>renderTeamDetailSubpageContent(team),
    afterRender:()=>afterRenderTeamDetailSubpage(team),
    onClose:()=>{ S.ownerSelectedTeamId=null; },
  });
}
function renderOwnerStatsPageV2Loaded(){
  const el=document.getElementById("page-stats");
  const d=getLoadedTeamDashboard();
  const teams=d.teams || [];
  const archiveCount = Array.isArray(S.teamArchive) ? S.teamArchive.length : 0;
  const rosterCount = Array.isArray(S.teamRosterEvents) ? S.teamRosterEvents.length : 0;
  const freeCount = Number(d.free_operators_count || 0);
  const teamsToolbar = renderTeamsToolbarV3({ archiveCount, rosterCount, freeCount, canCreate: true, reorderContext: "owner-all", reorderCount: teams.length });
  el.innerHTML = ownerTeamShellV3(`${ownerAgencyGoalV3()}
    ${teamsToolbar}
    ${renderTeamsReorderList(teams, renderOwnerTeamCardV2, "owner-all") || `<div class="card"><div class="small muted">Команд пока нет</div></div>`}
    <div id="insight-banners-agency" class="insight-banners-stack"></div>`);
  afterRenderTeamsReorderMounts();
  renderInsightBannersForStats("insight-banners-agency", "agency", null);
  const reopenId=S.ownerSelectedTeamId||"";
  if(reopenId && !S.teamsReorderMode){
    const reopenTeam=teams.find(t=>String(t.id)===String(reopenId));
    if(reopenTeam) openTeamDetailSubpage(reopenTeam.id, { replace:true });
    else S.ownerSelectedTeamId=null;
  }
}

function renderTeamArchiveOperators(x){
  const ops = Array.isArray(x.operators) ? x.operators : [];
  if(!ops.length) return `<div style="margin-top:8px;font-size:10px;color:var(--hint)">Операторы: нет данных</div>`;
  const chips = ops.map((o)=>{
    const name = escapeHtml(o.name || "Оператор");
    const role = String(o.role || "") === "teamlead" ? " · TL" : "";
    return `<span style="font-size:10px;font-weight:700;color:var(--text);background:var(--wa-60);border:1px solid var(--wa-100);padding:3px 8px;border-radius:999px">${name}${role}</span>`;
  }).join("");
  return `<div style="margin-top:8px">
    <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:5px">Операторы на момент закрытия</div>
    <div style="display:flex;flex-wrap:wrap;gap:5px">${chips}</div>
  </div>`;
}

function renderTeamArchiveCardV2(x){
  const avatar = String(x.team_avatar || x.team_name || "T").slice(0,2).toUpperCase();
  const closed = String(x.closed_at || "").slice(0,10) || "-";
  return `<div style="background:var(--sec);border-radius:14px;padding:11px 11px 12px;margin-bottom:9px;border:1px solid rgba(96,165,250,.18)">
    <div style="display:flex;align-items:center;gap:9px;margin-bottom:8px">
      <div style="width:34px;height:34px;border-radius:10px;background:${x.team_color || "#334155"};display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:900;color:#fff;flex:0 0 34px">${avatar}</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:800;font-size:13px;display:flex;align-items:center;gap:7px;flex-wrap:wrap">${escapeHtml(x.team_name || "Команда")}<span style="font-size:9px;font-weight:900;color:var(--c-f59e0b,#f59e0b);background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.24);padding:2px 7px;border-radius:999px">архив</span></div>
        <div style="font-size:10px;color:var(--hint);margin-top:1px">Закрыта: ${closed} · срок жизни ${x.lifetime_days || 0} дн.</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:7px">
      <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">OnlyFans</div><div style="font-size:12px;font-weight:800;color:var(--green)">${fmtA(x.standard_amount || 0)}</div></div>
      <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Crypto</div><div style="font-size:12px;font-weight:800;color:var(--gold)">${fmtA(x.alt_amount || 0)}</div></div>
      <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">KPI</div><div style="font-size:12px;font-weight:800;color:var(--text)">${x.kpi_count || 0}</div></div>
      <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Итого</div><div style="font-size:12px;font-weight:900;color:var(--green)">${fmtA(x.total_amount || 0)}</div></div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
      <div style="font-size:11px;color:var(--hint)">Цели: в срок ${x.goals_on_time || 0} · просрочено ${x.goals_expired || 0}</div>
      <span style="font-size:10px;font-weight:800;color:var(--c-93c5fd,#93c5fd);background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.24);padding:4px 8px;border-radius:999px">Команда закрыта</span>
    </div>
    ${renderTeamArchiveOperators(x)}
  </div>`;
}

function _sortedTeamArchiveItems(){
  const items = Array.isArray(S.teamArchive) ? [...S.teamArchive] : [];
  const sortBy = String(S.teamArchiveSortBy || "closed_at");
  const dir = String(S.teamArchiveSortDir || "desc") === "asc" ? 1 : -1;
  const byDate = (v)=>new Date(String(v || "")).getTime() || 0;
  const byNum = (v)=>Number(v || 0);
  const val = (x)=>{
    if(sortBy === "total_amount") return byNum(x.total_amount);
    if(sortBy === "lifetime_days") return byNum(x.lifetime_days);
    return byDate(x.closed_at);
  };
  items.sort((a,b)=> (val(a)-val(b))*dir);
  return items;
}

async function showTeamArchiveSheet(forceReload=true){
  if(!canViewTeamJournal()){ toast("Нет доступа"); return; }
  S.teamJournalTab = S.teamJournalTab || "roster";
  S.teamArchiveSortBy = S.teamArchiveSortBy || "closed_at";
  S.teamArchiveSortDir = S.teamArchiveSortDir || "desc";
  openJournalSubpage("team-archive", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">Журнал команд</div>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:8px">
        <button onclick="S.teamJournalTab='roster';showTeamArchiveSheet(false)" style="flex:1;background:${S.teamJournalTab==='roster'?"rgba(37,99,235,.18)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1px solid ${S.teamJournalTab==='roster'?"rgba(37,99,235,.38)":(window.OfUiDesign?OfUiDesign.ink(.09):"rgba(255,255,255,.09)")};color:${S.teamJournalTab==='roster'?"var(--blue)":"var(--text)"};font-size:11px;font-weight:800;padding:8px;border-radius:10px;cursor:pointer">Состав</button>
        <button onclick="S.teamJournalTab='archive';showTeamArchiveSheet(false)" style="flex:1;background:${S.teamJournalTab==='archive'?"rgba(37,99,235,.18)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1px solid ${S.teamJournalTab==='archive'?"rgba(37,99,235,.38)":(window.OfUiDesign?OfUiDesign.ink(.09):"rgba(255,255,255,.09)")};color:${S.teamJournalTab==='archive'?"var(--blue)":"var(--text)"};font-size:11px;font-weight:800;padding:8px;border-radius:10px;cursor:pointer">Архив</button>
      </div>
      <div id="team-journal-tab-tools"></div>
    </div>
    <div class="journal-list" id="team-archive-list"><div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div></div>
  </div>`);
  const hasCached = Array.isArray(S.teamRosterEvents) || Array.isArray(S.teamArchive);
  if(hasCached) renderTeamArchiveSheetBody();
  await Promise.all([loadTeamRosterEvents(!!forceReload), loadTeamArchive(!!forceReload)]);
  renderTeamArchiveSheetBody();
}

function renderTeamRosterEventCard(ev){
  const isRemoved = ev.event_type === "member_removed";
  const color = isRemoved ? "var(--red)" : "var(--green)";
  const badge = isRemoved ? "исключён" : "добавлен";
  return `<div style="background:var(--wa-35);border:1px solid var(--wa-100);border-left:3px solid ${ev.team_color||"#2563eb"};border-radius:12px;padding:10px 11px;margin-bottom:8px">
    <div style="font-size:12px;font-weight:900;line-height:1.35">${escapeHtml(ev.title || "")}</div>
    ${ev.subtitle ? `<div style="font-size:11px;color:var(--text);margin-top:4px">${escapeHtml(ev.subtitle)}</div>` : ""}
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center">
      <span style="font-size:9px;font-weight:900;color:${color};background:var(--wa-60);border:1px solid var(--wa-120);padding:2px 7px;border-radius:999px;text-transform:uppercase">${badge}</span>
      ${ev.actor_name ? `<span style="font-size:10px;color:var(--hint)">${escapeHtml(ev.actor_name)}</span>` : ""}
      <span style="font-size:10px;color:var(--hint);margin-left:auto">${fmtDT(ev.created_at)}</span>
    </div>
  </div>`;
}

function renderTeamArchiveSheetBody(){
  const el = document.getElementById("team-archive-list");
  const tools = document.getElementById("team-journal-tab-tools");
  if(!el) return;
  if(S.teamJournalTab === "roster"){
    if(tools) tools.innerHTML = `<div style="font-size:11px;color:var(--hint);margin-bottom:6px">Изменения состава команд</div>
      <div id="team-roster-filter-bar">${_teamRosterJournalFilterBarHtml()}</div>`;
    _paintTeamRosterJournalList(el);
    return;
  }
  if(tools){
    tools.innerHTML = `<div style="display:flex;gap:6px;margin-bottom:8px">
      ${[
        ["closed_at","По дате закрытия"],
        ["total_amount","По доходу"],
        ["lifetime_days","По сроку жизни"],
      ].map(([id,label])=>`<button onclick="S.teamArchiveSortBy='${id}';showTeamArchiveSheet(false)" style="flex:1;background:${S.teamArchiveSortBy===id?"rgba(37,99,235,.18)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1px solid ${S.teamArchiveSortBy===id?"rgba(37,99,235,.38)":(window.OfUiDesign?OfUiDesign.ink(.09):"rgba(255,255,255,.09)")};color:${S.teamArchiveSortBy===id?"var(--blue)":"var(--text)"};font-size:11px;font-weight:800;padding:8px;border-radius:10px;cursor:pointer">${label}</button>`).join("")}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <div style="font-size:11px;color:var(--hint)">Расформированные команды</div>
      <button onclick="S.teamArchiveSortDir=(S.teamArchiveSortDir==='asc'?'desc':'asc');showTeamArchiveSheet(false)" style="background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:10px;font-weight:800;padding:6px 9px;border-radius:9px;cursor:pointer">${S.teamArchiveSortDir==='asc'?'Сначала старые':'Сначала новые'}</button>
    </div>`;
  }
  const items = _sortedTeamArchiveItems();
  el.innerHTML = items.length
    ? items.map(renderTeamArchiveCardV2).join("")
    : `<div class="empty"><div class="empty-icon">📭</div><div>Пока нет расформированных команд</div></div>`;
}

function renderTeamGoalMetricsRow(done, goal, opts={}){
  const earned=Number(done||0), target=Number(goal||0);
  const goalLabel=opts.goalLabel || "Цель";
  const pct=Math.min(100, target>0?Math.round(earned/target*100):0);
  const ringHtml=opts.hideRing?"":`<div class="team-card-goal-ring"><div class="ring"><span>${pct}%</span></div></div>`;
  const statsClass=opts.hideRing?"team-card-goal-stats team-card-goal-stats--no-ring":"team-card-goal-stats";
  return `<div class="team-card-goal-row">
    <div class="${statsClass}">
      <div class="team-card-goal-amounts">
        <div>
          <div class="goal-v3-label">Внесено</div>
          <div class="team-card-goal-earned-amount">${fmtMoneyByRole(earned, "earned", earned, target)}</div>
        </div>
        <div class="team-card-goal-divider"></div>
        <div>
          <div class="goal-v3-label">${goalLabel}</div>
          <div class="team-card-goal-target">${fmtMoneyByRole(target, "goal", earned, target)}</div>
        </div>
      </div>
      ${ringHtml}
    </div>
    <div class="team-card-goal-remaining-text${opts.showDaysLeft ? " team-card-goal-remaining-text--with-days" : ""}">${opts.showDaysLeft ? `<span class="team-goal-days-left">${escapeHtml(goalDaysRemainingText(opts.dateFrom, opts.dateTo))}</span><span class="team-goal-remaining-amount">${teamGoalRemainingLabel(earned, target)}</span>` : teamGoalRemainingLabel(earned, target)}</div>
  </div>`;
}
function renderTeamCardGoalRow(team, opts={}){
  return renderTeamGoalMetricsRow(teamDone(team), teamGoalAmount(team), {
    ...opts,
    showDaysLeft: true,
    dateFrom: team?.goal?.date_from,
    dateTo: team?.goal?.date_to,
  });
}

function renderTeamCardShell(team, bottomHtml="", opts={}){
  const o=opts||{};
  const color=ownerTeamColorV2(team), ops=teamOps(team), pct=Math.min(100, teamPct(team));
  const clickable=o.clickable!==false;
  const cardClass=`team-card${o.detail?" team-card--detail":""}${clickable?" team-card--clickable":" team-card--static"}`;
  const clickAttr=clickable?` onclick="openTeamDetailSubpage('${team.id}')"`:``;
  const metricsOpts=o.clickableDayExtremes?{ clickableDayExtremes:true, detail:o.detail }: { detail:o.detail };
  return `<div class="${cardClass}"${clickAttr} style="--team-color:${color};--pct:${pct}">
    <div class="team-card-head">
      <div class="team-card-head-avatar">${teamAvatarHtml(team, 40)}</div>
      <div class="team-card-head-title"><div class="team-card-title-row"><div class="team-name">${ownerTeamNameV2(team)}</div></div></div>
      <div class="team-card-head-sub small muted">${ownerTeamLeadLabelV2(team)} - ${ops.length} операторов</div>
      ${renderTeamCardHeadMeta(team, { detailActions: o.detailActions || "" })}
    </div>
    ${renderTeamCardGoalRow(team)}
    ${renderTeamCardMetricsBlock(team, metricsOpts)}
    ${bottomHtml}
  </div>`;
}

async function showTeamGoalHistorySheetV2(teamId){
  const team=(getLoadedTeamDashboard().teams||[]).find((x)=>String(x.id)===String(teamId));
  if(!team) return;
  const shell=(content)=>`<div class="journal-shell team-goal-history-shell"><div class="journal-header">
    <div style="font-size:14px;font-weight:900">История целей команды</div>
    <div style="font-size:11px;color:var(--hint);margin-top:3px">${escapeHtml(ownerTeamNameV2(team))}</div>
  </div><div class="journal-list">${content}</div></div>`;
  openJournalSubpage(`team-goal-history:${teamId}`,()=>shell(`<div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:10px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка истории...</div></div>`));
  try{
    const r=await TeamApi.teamGoalHistory(teamId), d=await r.json().catch(()=>({}));
    if(!r.ok||!d.ok) throw new Error(d.error||"Не удалось загрузить историю");
    const cards=(Array.isArray(d.items)?d.items:[]).map((h,idx)=>{
      const total=Number(h.team_total||0), goal=Number(h.goal_amount||0);
      const ops=Array.isArray(h.operators)?h.operators:[];
      const details=ops.map(o=>{
        const t=Number(o.total||0), tgt=Number(o.target||0), status=String(o.status||"no_target");
        const color=status==="underperformed"?"var(--red)":status==="no_target"?"var(--hint)":"var(--green)";
        const label=status==="overperformed"?"перевыполнил":status==="completed"?"выполнил":status==="underperformed"?"не выполнил":"нет цели";
        return `<div class="team-goal-history-operator"><div><div style="font-weight:800">${escapeHtml(o.name||"Оператор")}</div><div style="font-size:10px;color:${color};margin-top:2px">${label} · ${Number(o.pct||0)}%${Number(o.kpi_target_total||0)?` · KPI ${Number(o.kpi_done_total||0)}/${Number(o.kpi_target_total||0)}`:""}</div></div><div style="text-align:right"><div style="font-weight:800;color:${color}">${fmtA(t)}</div><div style="font-size:10px;color:var(--hint)">из ${fmtA(tgt)}</div></div></div>`;
      }).join("");
      const fixedAt=h.fixed_at?new Date(h.fixed_at).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}):"-";
      return `<div class="team-goal-history-card"><button type="button" class="team-goal-history-toggle" aria-expanded="false" aria-controls="team-goal-history-detail-${idx}" onclick="toggleTeamGoalHistoryCardV2(this,'team-goal-history-detail-${idx}')"><span><b>${escapeHtml(String(h.date_from||""))} - ${escapeHtml(String(h.date_to||""))}</b><small>Завершено: ${escapeHtml(fixedAt)}</small></span><strong>${Number(h.team_pct||0)}%</strong><i>▾</i></button><div class="team-goal-history-summary"><div><small>Факт</small><b>${fmtA(total)}</b></div><div><small>Цель</small><b>${fmtA(goal)}</b></div></div><div id="team-goal-history-detail-${idx}" class="team-goal-history-detail" hidden><div class="team-goal-history-detail-title">Операторы</div>${details||`<div style="font-size:12px;color:var(--hint)">Детали операторов недоступны для этой записи</div>`}</div></div>`;
    }).join("");
    const node=document.querySelector(".team-goal-history-shell .journal-list");
    if(node) node.innerHTML=cards||`<div style="font-size:12px;color:var(--hint);padding:14px 0;text-align:center">История пуста</div>`;
  }catch(e){
    const node=document.querySelector(".team-goal-history-shell .journal-list");
    if(node) node.innerHTML=`<div class="card"><div style="font-size:12px;color:var(--red)">${escapeHtml(String(e.message||e))}</div><button class="btn" style="margin-top:10px" onclick="showTeamGoalHistorySheetV2('${teamId}')">Повторить</button></div>`;
  }
}

function toggleTeamGoalHistoryCardV2(button,detailId){
  const detail=document.getElementById(detailId);
  if(!detail) return;
  const expanded=button.getAttribute("aria-expanded")==="true";
  button.setAttribute("aria-expanded",expanded?"false":"true");
  detail.hidden=expanded;
}

function renderTeamDetailHeroCard(team){
  const canEditGoal=canEditTeam(team);
  const closeState=teamGoalCanClose(team);
  const actions = [
    `<button type="button" class="ui-chip-btn ui-chip-btn--history" onclick="event.stopPropagation();showTeamGoalHistorySheetV2('${team.id}')">История</button>`,
  ];
  if(canEditGoal){
    actions.unshift(uiChipBtn("Изменить", `event.stopPropagation();showOwnerTeamGoalSheetV2('${team.id}')`));
    actions.push(`<button type="button" class="ui-chip-btn ui-chip-btn--rose${closeState.canClose ? "" : " is-muted"}" onclick="event.stopPropagation();onTeamGoalCloseClick('${team.id}')">Закрыть</button>`);
  }
  // Spec item 9: which bonus scheme the team's chatters get (Tiger / King / none).
  if(S.isAdmin && typeof showTeamSchemeSheet === "function"){
    const scheme = (S.teamBonusScheme || {})[team.id] || team.bonus_scheme || "none";
    const label = { tiger: "Бонусы: тигрики", king: "Бонусы: закрепы", none: "Бонусы" }[scheme] || "Бонусы";
    actions.push(canEditGoal
      ? `<button type="button" class="ui-chip-btn" onclick="event.stopPropagation();showTeamSchemeSheet('${team.id}','${scheme}')">${label}</button>`
      : (scheme !== "none" ? `<span class="ui-chip-btn is-muted">${label}</span>` : ""));
  }
  const bottomHtml=`<div class="between team-card-bottom team-card-bottom--detail">
    <div class="row team-card-detail-bottom-actions">${actions.join("")}</div>
  </div>`;
  return renderTeamCardShell(team, bottomHtml, { clickable:false, detail:true, clickableDayExtremes:true });
}

function renderOwnerTeamCardV2(team){
  const ops=teamOps(team);
  return renderTeamCardShell(team, `<div class="team-card-bottom team-card-bottom-actions"><button type="button" class="team-operators-sheet-trigger team-card-bottom-btn" onclick="event.stopPropagation();openTeamOperatorsSheet('${team.id}')"><span>Операторов</span><span class="team-operators-sheet-trigger-meta">${ops.length}</span></button>${uiChipBtn("Изменить", `event.stopPropagation();showOwnerTeamSheetV2('${team.id}')`, "ghost", "xs")}</div>`);
}

function renderTeamleadOverviewCardV2(team){
  const ops=teamOps(team);
  return renderTeamCardShell(team, `<div class="team-card-bottom team-card-bottom-actions team-card-bottom-actions--solo"><button type="button" class="team-operators-sheet-trigger team-card-bottom-btn" onclick="event.stopPropagation();openTeamOperatorsSheet('${team.id}')"><span>Операторов</span><span class="team-operators-sheet-trigger-meta">${ops.length}</span></button></div>`);
}

function sortedTeamOperators(ops){
  if(typeof sortByAmountDir !== "function") return ops;
  return sortByAmountDir(ops, ownerTeamMemberDoneV2, "teamOperators");
}

function ensureTeamOperatorsSortForTeam(teamId){
  const key = String(teamId || "");
  if(S.__amountSortTeamId !== key){
    S.__amountSortTeamId = key;
    if(typeof resetAmountSortDir === "function") resetAmountSortDir("teamOperators");
  }
}

function teamOperatorsAmountSortBtn(){
  return amountSortToggleBtn("teamOperators", "repaintTeamOperatorsMemberList");
}

function repaintTeamOperatorsMemberList(){
  const d = getLoadedTeamDashboard();
  const teams = d.teams || [];
  const team = teams.find(t => String(t.id) === String(S.ownerSelectedTeamId)) || teams[0];
  if(!team) return;
  const el = document.querySelector(".td2-members");
  if(!el) return;
  const ops = sortedTeamOperators(teamOps(team));
  el.innerHTML = ops.map((o, i) => renderOwnerTeamOperatorRowV2(o, team, i)).join("")
    || `<div class="card"><div class="small muted">Состав пока пустой.</div></div>`;
}

function renderOwnerSelectedTeamV2(team, opts){
  ensureTeamOperatorsSortForTeam(team?.id);
  const showAgencyGoal=!(opts&&opts.includeAgencyGoal===false);
  const ops=sortedTeamOperators(teamOps(team));
  const ownerView = isTeamOwnerView();
  const canEditGoal = canEditTeam(team);
  const canManageMembers = ownerView || (canEditGoal && !!team?.can_lead_manage_members);
  const membersButton = canManageMembers
    ? uiChipBtn("Состав", ownerView ? `showOwnerTeamSheetV2('${team.id}')` : `showTeamleadTeamSheetV2('${team.id}')`)
    : "";
  return `${showAgencyGoal?ownerAgencyGoalV3():""}
    ${renderTeamDetailHeroCard(team)}
    ${renderOwnerTeamPeriodChartCard(team)}
    <div class="td2-section-head"><div class="td2-section-title">Операторы</div><div class="row" style="gap:6px">${teamOperatorsAmountSortBtn()}${membersButton}</div></div>
    <div class="td2-members">${ops.map((o,i)=>renderOwnerTeamOperatorRowV2(o, team, i)).join("") || `<div class="card"><div class="small muted">Состав пока пустой.</div></div>`}</div>
    <div id="insight-banners-team" class="insight-banners-stack"></div>`;
}
function renderOwnerTeamOperatorRowV2(op, team, idx){
  const color=ownerTeamColorV2(team), done=ownerTeamMemberDoneV2(op), target=ownerTeamMemberTargetV2(op), pct=Math.round(done/Math.max(1,target)*100), tg=Number(op.telegram_id||op.tg||0);
  const medals=["🥇","🥈","🥉"];
  const click = tg ? `openTeamOpStats(${tg}, '${team.id}', '${op.operator_id}')` : `toast('operator_id: ${op.operator_id}')`;
  const breakdown = renderMemberEarnedBreakdownHtml(op);
  return `<div class="td2-member" onclick="${click}" style="--team-color:${color};--member-pct:${Math.min(100,pct)}"><div class="td2-member-ava">${teamMemberAva(op, team, 34)}</div><div class="td2-member-main"><div class="td2-member-name">${medals[idx]||""} ${op.name}${op.status_label?` <span class="badge red" style="margin-left:6px">${op.status_label}</span>`:""}</div><div class="td2-member-sub">цель ${fmtMoneyByRole(target, "goal", done, target)}${teamOperatorStateExtra(op, {prefix: " - ", useSpan: true})}</div></div>${breakdown}<div class="td2-member-money">${fmtMoneyByRole(done, "earned", done, target)}<div class="td2-member-pct">${pct}%</div></div><div class="td2-member-progress"><div class="td2-member-progress-fill"></div></div></div>`;
}

function showOwnerTeamSheetV2(teamId=""){
  const d=getLoadedTeamDashboard();
  const operators=d.operators || [];
  const teamleads=d.teamleads || [];
  const teams=d.teams || [];
  const period=d.period || {};
  const team=teams.find(t=>String(t.id)===String(teamId)) || null;
  const selected = new Set(team ? teamOps(team).map(o=>String(o.operator_id)) : []);
  const leadIds = Array.isArray(team?.teamlead_user_ids) && team.teamlead_user_ids.length
    ? team.teamlead_user_ids.map(String)
    : [String(team?.teamlead_user_id || teamLead(team)?.user_id || "")].filter(Boolean);
  S.ownerTeamDraftV3={
    id:team?.id||"",
    name:team?.name||"",
    icon:team?.avatar||teamInitial(team||{name:"N"}),
    photoUrl:team?.photo_url||"",
    color:team?.color||"#60a5fa",
    leads:team ? leadIds : [String(teamleads[0]?.user_id || "")].filter(Boolean),
    goal:Math.round(teamGoalAmount(team||{}))||10000,
    dateFrom:String(team?.goal?.date_from || period.date_from || toIsoDate(new Date())),
    dateTo:String(team?.goal?.date_to || period.date_to || toIsoDate(new Date())),
    canLeadManage:team?.can_lead_manage_members!==false,
    canLeadSetGoal:team?.can_lead_set_goal!==false,
    canLeadSetKpi:team?.can_lead_set_kpi!==false,
    canLeadSetPeriod:team?.can_lead_set_period!==false,
    members:selected,
    filter:"all",
    q:"",
    operatorPage:0
  };
  renderOwnerTeamSheetV2();
}
function renderOwnerTeamSheetV2(){
  const d=S.ownerTeamDraftV3;
  const all=(getLoadedTeamDashboard().operators||[]);
  const teamleads=(getLoadedTeamDashboard().teamleads||[]);
  const filtered=sortOperatorsForTeamPicker(
    all.filter(o=>(d.filter==='free'?!o.current_team_id||String(o.current_team_id)===String(d.id):true)&&String(o.name||"").toLowerCase().includes(String(d.q||"").toLowerCase())),
    d.id
  );
  const perPage=5, totalPages=Math.max(1,Math.ceil(filtered.length/perPage));
  d.operatorPage=Math.min(Math.max(d.operatorPage||0,0),totalPages-1);
  const pageOps=filtered.slice(d.operatorPage*perPage,d.operatorPage*perPage+perPage);
  const targets=ownerDraftTargetsV2();
  const expectedGoal = d.canLeadSetGoal ? 0 : Number(d.goal||0);
  const sum=targets.reduce((s,t)=>s+Number(t.target_amount||0),0);
  const hasMembers=d.members.size>0;
  const canSave=(d.canLeadManage && !hasMembers) || (hasMembers && sum===expectedGoal);
  const remain=expectedGoal-sum;
  const leads=teamleads.map(u=>{
    const assigned = u.assigned_teams || [];
    const others = assigned.filter(t=>String(t.id)!==String(d.id||""));
    const suffix = others.length
      ? ` (${others.length} ${others.length===1?"команда":"команд"}: ${others.map(t=>t.name).join(", ")})`
      : "";
    const on = d.leads.includes(String(u.user_id));
    return `<div class="lead-permission ${on?'on':''}" onclick="toggleOwnerDraftLeadV2('${u.user_id}')"><div style="flex:1;min-width:0"><div class="lead-permission-title">${u.name}</div>${suffix?`<div class="lead-permission-note">${suffix.replace(/^ \(|\)$/g,"")}</div>`:""}</div><div class="lead-permission-check">${on?'✓':''}</div></div>`;
  }).join("");
  const leadHint = `<div class="mini muted" style="margin-top:6px">Тимлид может вести несколько команд одновременно.</div>`;
  const disbandBlock = d.id
    ? `<button class="btn dark" onclick="disbandTeamFlow('${d.id}', true)" style="margin-top:10px;color:var(--c-fda4af,#fda4af);border-color:rgba(248,113,113,.35)">Расформировать команду</button>`
    : "";
  showSheet(`<div class="owner-team-mock"><h3>${d.id?"Изменить команду":"Создать команду"}</h3>
    <div class="field"><label>Название</label><input class="input" value="${d.name}" placeholder="Например: Delta" oninput="S.ownerTeamDraftV3.name=this.value"></div>
    <div class="lead-permission ${d.canLeadSetGoal?'on':''}" onclick="S.ownerTeamDraftV3.canLeadSetGoal=!S.ownerTeamDraftV3.canLeadSetGoal;renderOwnerTeamSheetV2()"><div style="flex:1;min-width:0"><div class="lead-permission-title">Цель задает тимлид</div></div><div class="lead-permission-check">${d.canLeadSetGoal?'✓':''}</div></div>
    ${d.canLeadSetGoal ? "" : `<div class="field"><label>Цель</label><input class="input" type="number" value="${d.goal}" oninput="S.ownerTeamDraftV3.goal=+this.value||0;renderOwnerTeamSheetV2()"></div>`}
    <div class="lead-permission ${d.canLeadSetPeriod?'on':''}" onclick="S.ownerTeamDraftV3.canLeadSetPeriod=!S.ownerTeamDraftV3.canLeadSetPeriod;renderOwnerTeamSheetV2()"><div style="flex:1;min-width:0"><div class="lead-permission-title">Период задает тимлид</div></div><div class="lead-permission-check">${d.canLeadSetPeriod?'✓':''}</div></div>
    ${d.canLeadSetPeriod ? "" : `<div class="split"><div class="field"><label>Период с</label><input class="input" type="date" value="${d.dateFrom}" onchange="S.ownerTeamDraftV3.dateFrom=this.value"></div><div class="field"><label>по</label><input class="input" type="date" value="${d.dateTo}" onchange="S.ownerTeamDraftV3.dateTo=this.value"></div></div>`}
    <div class="lead-permission ${d.canLeadSetKpi?'on':''}" onclick="S.ownerTeamDraftV3.canLeadSetKpi=!S.ownerTeamDraftV3.canLeadSetKpi;renderOwnerTeamSheetV2()"><div style="flex:1;min-width:0"><div class="lead-permission-title">KPI задает тимлид</div></div><div class="lead-permission-check">${d.canLeadSetKpi?'✓':''}</div></div>
    ${d.canLeadSetKpi ? "" : `<div class="card" style="padding:10px;margin:8px 0;background:var(--wa-35)"><div class="small muted">Owner задаст KPI по 6 категориям в карточке цели команды после создания.</div></div>`}
    <div class="field"><label>Иконка</label><div class="icons">${["🚀","⚡","💎","🔥","🧠","⭐"].map(i=>`<button class="iconpick ${d.icon===i?'active':''}" onclick="S.ownerTeamDraftV3.icon='${i}';renderOwnerTeamSheetV2()">${i}</button>`).join("")}</div>
    <div style="margin-top:10px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
      <div class="avatar team-avatar" style="width:52px;height:52px;font-size:26px;overflow:hidden">${teamAvatarInner(d)}</div>
      <button type="button" class="btn dark" onclick="pickOwnerTeamPhotoV2()">Выбрать фото</button>
      ${d.photoUrl ? `<button type="button" class="btn dark" onclick="S.ownerTeamDraftV3.photoUrl='';renderOwnerTeamSheetV2()">Убрать фото</button>` : ""}
    </div>
    <input type="file" id="owner-team-photo-input" accept="image/*" style="display:none" onchange="onOwnerTeamPhotoPickedV2(event)">
    </div>
    <div class="field"><label>Цвет</label><div class="swatches">${["#60a5fa","#f59e0b","#4ade80","#f87171","#a78bfa","#ec4899"].map(c=>`<button class="swatch ${d.color===c?'active':''}" style="background:${c}" onclick="S.ownerTeamDraftV3.color='${c}';renderOwnerTeamSheetV2()"></button>`).join("")}</div></div>
    <div class="field"><label>Тимлиды</label>${leads || `<div class="mini muted">Тимлидов пока нет</div>`}${leadHint}</div>
    <div class="lead-permission ${d.canLeadManage?'on':''}" onclick="S.ownerTeamDraftV3.canLeadManage=!S.ownerTeamDraftV3.canLeadManage;renderOwnerTeamSheetV2()"><div style="flex:1;min-width:0"><div class="lead-permission-title">Тимлид выбирает состав</div><div class="lead-permission-note">если выключено: состав задает owner прямо сейчас</div></div><div class="lead-permission-check">${d.canLeadManage?'✓':''}</div></div>
    ${d.canLeadManage ? "" : `<div class="between" style="margin:10px 0 8px"><div><b style="font-size:13px">Операторы</b><div class="mini muted">Выбрано: ${d.members.size}</div></div></div>
    <div class="split" style="margin:10px 0"><button class="btn dark" onclick="S.ownerTeamDraftV3.filter='all';S.ownerTeamDraftV3.operatorPage=0;renderOwnerTeamSheetV2()">Все</button><button class="btn dark" onclick="S.ownerTeamDraftV3.filter='free';S.ownerTeamDraftV3.operatorPage=0;renderOwnerTeamSheetV2()">Без команды</button></div><input class="input" placeholder="Поиск оператора" value="${d.q}" oninput="S.ownerTeamDraftV3.q=this.value;S.ownerTeamDraftV3.operatorPage=0;renderOwnerTeamSheetV2()" style="margin-bottom:8px">${pageOps.map(o=>{const busy=!!o.current_team_name && String(o.current_team_id)!==String(d.id||""); return `<div class="operator-row ${d.members.has(String(o.operator_id))?'selected':''} ${busy?'disabled':''}" style="--draft-color:${d.color}" onclick="toggleOwnerDraftMemberV2('${o.operator_id}', ${busy?'true':'false'})"><div class="check">${d.members.has(String(o.operator_id))?'✓':''}</div>${personAva(o, 28, d.color)}<div style="flex:1"><b>${o.name}</b><div class="mini muted">${o.current_team_name?`Сейчас: ${o.current_team_name}`:'без команды'}</div></div>${busy?'<span class="badge orange">занят</span>':''}</div>`}).join("")}<div class="between" style="margin:8px 0 10px"><button class="btn dark" onclick="S.ownerTeamDraftV3.operatorPage=Math.max(0,(S.ownerTeamDraftV3.operatorPage||0)-1);renderOwnerTeamSheetV2()" style="width:72px;padding:8px">&larr;</button><div class="badge blue">${d.operatorPage+1}/${totalPages}</div><button class="btn dark" onclick="S.ownerTeamDraftV3.operatorPage=Math.min(${totalPages-1},(S.ownerTeamDraftV3.operatorPage||0)+1);renderOwnerTeamSheetV2()" style="width:72px;padding:8px">&rarr;</button></div>`}
    <div class="card" style="margin-top:10px"><div class="ct">Распределение</div><div><div class="ct" style="margin-bottom:3px">Цель команды</div><div class="goal-amount">${fmtA(expectedGoal)}</div><div class="between" style="margin-top:8px"><b>Распределено: ${fmtA(sum)} / ${fmtA(expectedGoal)}</b><span class="badge ${!hasMembers?'blue':remain===0?'green':'orange'}">${!hasMembers?'распределит тимлид':remain===0?'распределено полностью':remain>0?'осталось '+fmtA(remain):'перебор '+fmtA(Math.abs(remain))}</span></div></div></div>
    <div class="error ${!canSave?'show':''}">${!hasMembers&&!d.canLeadManage?'Выбери операторов или включи разрешение тимлиду управлять составом.':hasMembers&&remain!==0?'Нельзя сохранить: распределение должно совпадать с целью.':''}</div>
    <button class="btn green" ${!canSave?'style="opacity:.45"':''} onclick="saveOwnerTeamFormV2()">Сохранить</button><button class="btn dark" onclick="closeSheet()" style="margin-top:8px">Отмена</button>
    ${disbandBlock}
    </div>`, {fullscreen:true});
}
function toggleOwnerDraftLeadV2(id){ const d=S.ownerTeamDraftV3; id=String(id); d.leads = d.leads.includes(id) ? d.leads.filter(x=>x!==id) : [...d.leads, id]; renderOwnerTeamSheetV2(); }
function toggleOwnerDraftMemberV2(id,busy=false){ if(busy){ toast("Оператор уже занят в другой команде"); return; } const d=S.ownerTeamDraftV3; d.members.has(String(id)) ? d.members.delete(String(id)) : d.members.add(String(id)); renderOwnerTeamSheetV2(); }
function ownerDraftTargetsV2(){ const d=S.ownerTeamDraftV3; const selected=Array.from(d.members); const goal=d.canLeadSetGoal?0:Number(d.goal||0); const each=selected.length?Math.floor(goal/selected.length):0; return selected.map((operator_id,idx)=>({operator_id,target_amount:idx===selected.length-1?goal-each*(selected.length-1):each,target_kpi:0})); }
function buildOwnerTeamSaveGoalPayload(d, targets){
  if(d.canLeadSetGoal) return null;
  const team=(getLoadedTeamDashboard().teams||[]).find(t=>String(t.id)===String(d.id||"")) || null;
  const dateFrom=d.canLeadSetPeriod
    ? String(team?.goal?.date_from || d.dateFrom || "")
    : String(d.dateFrom || "");
  const dateTo=d.canLeadSetPeriod
    ? String(team?.goal?.date_to || d.dateTo || "")
    : String(d.dateTo || "");
  return {
    goal_amount:Number(d.goal||0),
    date_from:dateFrom,
    date_to:dateTo,
    targets,
  };
}
async function saveOwnerTeamFormV2(){
  const d=S.ownerTeamDraftV3, targets=ownerDraftTargetsV2();
  if(d.dateFrom && d.dateTo && d.dateFrom > d.dateTo && !d.canLeadSetPeriod){ toast("Дата окончания не может быть раньше начала"); return; }
  const payload={id:d.id||undefined,name:d.name||"Новая команда",color:d.color,avatar:d.icon,photo_url:d.photoUrl||"",teamlead_user_id:d.leads[0]||"",teamlead_user_ids:d.leads,can_lead_manage_members:d.canLeadManage,can_lead_set_goal:d.canLeadSetGoal,can_lead_set_kpi:d.canLeadSetKpi,can_lead_set_period:d.canLeadSetPeriod,operator_ids:targets.map(t=>t.operator_id)};
  const goalPayload=buildOwnerTeamSaveGoalPayload(d, targets);
  if(goalPayload) payload.goal=goalPayload;
  const r=await TeamApi.saveTeam(payload); const res=await r.json().catch(()=>({}));
  if(!r.ok || !res.ok){ toast("Ошибка: "+(res.error||"не удалось сохранить")); return; }
  S.teamDashboard=res; S.teamDashboardLoaded=true; S.ownerSelectedTeamId=res.saved_team_id || payload.id || null;
  await _afterTeamRosterSave(res);
  closeSheet(); renderOwnerStatsPageV2Loaded();
}

function teamKpiSheetLabels(){
  if(typeof getKpiSubtypesForIncome === "function"){
    return getKpiSubtypesForIncome().map(x=>String(x.label||"")).filter(Boolean);
  }
  return (KPI_SUBTYPES || []).filter(s=>s.is_active !== false).map(s=>String(s.label||"")).filter(Boolean);
}
function teamMemberAva(member, team, size=34){
  return personAva(member, size, ownerTeamColorV2(team));
}
function teamMemberAvaForSheet(member, team, size){
  return teamMemberAva(member, team, size);
}

async function showOwnerTeamGoalSheetV2(teamId){
  try{
    const team=(getLoadedTeamDashboard().teams||[]).find(t=>String(t.id)===String(teamId));
    if(!team){ toast("Команда не найдена"); return; }
    let suggestedPeriod=null;
    if(!team.goal){
      try{
        const historyResponse=await TeamApi.teamGoalHistory(teamId);
        const historyData=await historyResponse.json().catch(()=>({}));
        if(historyResponse.ok && Array.isArray(historyData.next_goal_periods)){
          suggestedPeriod=historyData.next_goal_periods[0]||null;
        }
      }catch(e){}
    }
    const kpiLabels = teamKpiSheetLabels();
    const rows=teamOps(team).map(m=>`<div class="operator-row selected" style="--draft-color:${ownerTeamColorV2(team)}">${teamMemberAva(m, team, 28)}<div style="flex:1"><b>${m.name}</b><div class="mini muted">индивидуальная цель</div></div><input class="input owner-team-goal-part" style="width:110px" data-op="${m.operator_id}" type="number" value="${Math.round(Number(m.target_amount||0))}" oninput="refreshOwnerTeamGoalBalanceV2()"></div>`).join("");
    const kpiRows = teamOps(team).map(op=>{
      const goals = op.kpi_targets_by_subtype || {};
      const done = op.kpi_done_by_subtype || {};
      return `<div style="background:var(--wa-35);border:1px solid var(--wa-70);border-radius:12px;padding:10px;margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        ${teamMemberAvaForSheet(op, team, 24)}
        <div style="font-size:13px;font-weight:700">${op.name}</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        ${kpiLabels.map(label=>`<label style="font-size:11px;color:var(--hint)">${label}<input class="owner-team-kpi-input" data-op="${op.operator_id}" data-subtype="${label}" type="number" min="0" value="${goals[label]||0}" style="width:100%;margin-top:4px;background:var(--wa-60);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:8px;font-size:13px;font-weight:700;outline:none"><div class="mini muted" style="margin-top:2px">факт: ${done[label]||0}</div></label>`).join("")}
      </div>
    </div>`;
    }).join("");
    const suggestedFrom=String(team?.goal?.date_from||suggestedPeriod?.[0]||"");
    const suggestedTo=String(team?.goal?.date_to||suggestedPeriod?.[1]||"");
    showSheet(`<div class="owner-team-mock"><h3>Редактировать: ${ownerTeamNameV2(team)}</h3><div class="field"><label>Общая цель</label><input class="input" id="owner-team-goal-total" type="number" value="${Math.round(teamGoalAmount(team))}" oninput="refreshOwnerTeamGoalBalanceV2()"></div><div class="split"><div class="field"><label>Период с</label><input class="input" id="owner-team-goal-from" type="date" value="${suggestedFrom}"></div><div class="field"><label>по</label><input class="input" id="owner-team-goal-to" type="date" value="${suggestedTo}"></div></div>${rows || `<div class="card"><div class="small muted">Операторов пока нет.</div></div>`}<div id="owner-team-goal-balance"></div><div style="margin:14px 0 8px;font-size:12px;font-weight:800;color:var(--hint);text-transform:uppercase;letter-spacing:.4px">KPI по 6 категориям</div>${kpiRows}<button class="btn green" onclick="saveOwnerTeamGoalFormV2('${team.id}')">Сохранить</button><button class="btn dark" onclick="closeSheet()" style="margin-top:8px">Закрыть</button></div>`, { fullscreen:true });
    setTimeout(refreshOwnerTeamGoalBalanceV2,0);
  }catch(e){
    console.warn("showOwnerTeamGoalSheetV2 failed", e);
    toast("Не удалось открыть редактирование цели");
  }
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
  const dateFrom=(document.getElementById("owner-team-goal-from")?.value || "").trim();
  const dateTo=(document.getElementById("owner-team-goal-to")?.value || "").trim();
  const used=targets.reduce((s,t)=>s+t.target_amount,0);
  if(used!==total){ toast("Распределите цель полностью"); refreshOwnerTeamGoalBalanceV2(); return; }
  if(dateFrom && dateTo && dateFrom > dateTo){ toast("Дата окончания не может быть раньше начала"); return; }
  const groupedKpi = {};
  document.querySelectorAll(".owner-team-kpi-input").forEach(input=>{
    const op = input.dataset.op || "";
    const subtype = input.dataset.subtype || "";
    if(!op || !subtype) return;
    if(!groupedKpi[op]) groupedKpi[op] = {};
    groupedKpi[op][subtype] = parseInt(input.value || "0", 10) || 0;
  });
  const kpiTargets = Object.entries(groupedKpi).map(([operatorId, goals])=>({operator_id:operatorId, goals}));
  const r=await TeamApi.saveTeamGoal(teamId,{goal_amount:total,date_from:dateFrom,date_to:dateTo,targets,kpi_targets:kpiTargets});
  const d=await r.json().catch(()=>({}));
  if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не удалось сохранить")); return; }
  S.teamDashboard=d; S.teamDashboardLoaded=true;
  S.ownerSelectedTeamId=teamId;
  closeSheet();
  if(typeof isSubpageStackActive==="function" && isSubpageStackActive()) syncSubpageNav();
  else renderOwnerStatsPageV2Loaded();
}

function onTeamGoalCloseClick(teamId){
  const team=(getLoadedTeamDashboard().teams||[]).find(t=>String(t.id)===String(teamId));
  if(!team) return;
  const state=teamGoalCanClose(team);
  if(!state.canClose){
    toast(state.reached ? "Цель уже достигнута" : "Закрыть можно после окончания срока или при достижении цели");
    return;
  }
  closeTeamGoal(teamId);
}

async function closeTeamGoal(teamId){
  if(!teamId) return;
  const ok = window.confirm("Закрыть текущую цель команды? Результат будет зафиксирован в истории.");
  if(!ok) return;
  const r = await TeamApi.closeTeamGoal(teamId);
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не удалось закрыть цель")); return; }
  S.teamDashboard=d;
  S.teamDashboardLoaded=true;
  S.ownerSelectedTeamId=teamId;
  if(typeof isSubpageStackActive==="function" && isSubpageStackActive()){
    closeSheet();
    syncSubpageNav();
  }else{
    renderStats();
  }
  toast("Цель команды закрыта ✓");
}

async function disbandTeamFlow(teamId, fromEditSheet=false){
  if(!teamId) return;
  const dashboard = getLoadedTeamDashboard();
  const team = (dashboard.teams || []).find(t=>String(t.id)===String(teamId));
  if(!team){ toast("Команда не найдена"); return; }
  try{
    const step1 = window.confirm(`Расформировать команду "${ownerTeamNameV2(team)}"?`);
    if(!step1) return;
    const first = await TeamApi.disbandTeam(teamId, {});
    const firstData = await first.json().catch(()=>({}));
    const confirmToken = String(firstData.confirm_token || "").trim();
    const needConfirm = firstData.error === "confirm_required" && !!confirmToken;
    if(!needConfirm){
      const reason = [String(first.status || ""), String(firstData.error || ""), String(firstData.message || "")]
        .filter(Boolean)
        .join(" · ");
      toast("Не удалось начать расформирование" + (reason ? `: ${reason}` : ""));
      return;
    }
    const step2 = window.confirm("Подтвердите еще раз. Команда уйдет в журнал и станет неактивной.");
    if(!step2) return;
    const second = await TeamApi.disbandTeam(teamId, { confirm_token: confirmToken });
    const secondData = await second.json().catch(()=>({}));
    if(!second.ok || !secondData.ok){ toast("Ошибка: "+(secondData.error||"не удалось расформировать")); return; }
    S.teamDashboard = secondData;
    S.teamDashboardLoaded = true;
    S.ownerSelectedTeamId = null;
    await Promise.all([loadTeamArchive(true), loadTeamRosterEvents(true)]);
    if(fromEditSheet) closeSheet();
    renderOwnerStatsPageV2Loaded();
    toast("Команда расформирована и перемещена в журнал");
  }catch(_e){
    toast("Ошибка сети при расформировании");
  }
}

function renderTeamleadTeamSwitcher(assigned, selectedId){
  if(!assigned || assigned.length < 2) return "";
  return `<div class="teamlead-team-switcher" style="display:flex;flex-wrap:wrap;gap:8px;margin:0 2px 12px">
    ${assigned.map(t=>{
      const active = String(t.id) === String(selectedId);
      const color = ownerTeamColorV2(t);
      return `<button type="button" class="btn ${active ? "" : "dark"}" style="padding:8px 12px;border-color:${active ? color : ""};${active ? `box-shadow:0 0 0 1px ${color}` : ""}" onclick="selectTeamleadTeamV2('${t.id}')">${ownerTeamNameV2(t)}</button>`;
    }).join("")}
  </div>`;
}

function renderTeamleadSelectedTeamV2(team, opts){
  ensureTeamOperatorsSortForTeam(team?.id);
  const showAgencyGoal=!(opts&&opts.includeAgencyGoal===false);
  const ops=sortedTeamOperators(teamOps(team));
  const canEditGoal = canEditTeam(team);
  const canManageMembers = canEditGoal && !!team?.can_lead_manage_members;
  const membersButton = canManageMembers ? uiChipBtn("Состав", `showTeamleadTeamSheetV2('${team.id}')`) : "";
  return `${showAgencyGoal?ownerAgencyGoalV3():""}
    ${renderTeamDetailHeroCard(team)}
    ${renderOwnerTeamPeriodChartCard(team)}
    <div class="td2-section-head"><div class="td2-section-title">Операторы</div><div class="row" style="gap:6px">${teamOperatorsAmountSortBtn()}${membersButton}</div></div>
    <div class="td2-members">${ops.map((o,i)=>renderOwnerTeamOperatorRowV2(o, team, i)).join("") || `<div class="card"><div class="small muted">Состав пока пустой.</div></div>`}</div>
    <div id="insight-banners-team" class="insight-banners-stack"></div>`;
}

function renderTeamleadStatsPage(){
  const el=document.getElementById("page-stats");
  const d=getLoadedTeamDashboard();
  const teams=(d.teams || []);
  const editable=(d.editable_team_ids || []).map(String);
  const assigned=editable.length ? teams.filter(t=>editable.includes(String(t.id))) : [];
  const canBrowseTeams = !!d.can_view_all_teams;
  const visibleTeams = teams;

  if(!visibleTeams.length){
    el.innerHTML = teamleadTeamShellV3(`${ownerAgencyGoalV3()}<div class="card"><div class="small muted">Команд пока нет.</div></div>`);
    return;
  }
  if(!assigned.length && !canBrowseTeams){
    el.innerHTML = teamleadTeamShellV3(`${ownerAgencyGoalV3()}<div class="card"><div class="small muted">Команда не назначена. Owner должен назначить этого тимлида в настройках команды.</div></div>`);
    return;
  }

  if(!assigned.length && canBrowseTeams){
    const freeCountBrowse = Number(d.free_operators_count || 0);
    const rosterCountBrowse = Array.isArray(S.teamRosterEvents) ? S.teamRosterEvents.length : 0;
    const archiveCountBrowse = Array.isArray(S.teamArchive) ? S.teamArchive.length : 0;
    el.innerHTML = teamleadTeamShellV3(`${ownerAgencyGoalV3()}
      ${renderTeamsToolbarV3({ archiveCount: archiveCountBrowse, rosterCount: rosterCountBrowse, freeCount: freeCountBrowse, canCreate:false, reorderContext: "teamlead-browse", reorderCount: visibleTeams.length })}
      <div class="between" style="margin:4px 2px 8px"><div class="ct" style="margin:0;font-size:12px">Команды агентства</div><span class="badge blue">только просмотр</span></div>
      ${renderTeamsReorderList(visibleTeams, renderTeamleadOverviewCardV2, "teamlead-browse") || `<div class="card"><div class="small muted">Команд пока нет</div></div>`}`);
    afterRenderTeamsReorderMounts();
    return;
  }

  const resolvedSelectedId = resolveTeamleadSelectedTeamId(editable);
  const team = assigned.find(t=>String(t.id)===String(resolvedSelectedId)) || assigned[0];
  const otherAssigned = assigned.filter(t=>String(t.id)!==String(team.id));
  const foreignTeams = canBrowseTeams
    ? visibleTeams.filter(t=>!editable.includes(String(t.id)))
    : [];
  S.ownerSelectedTeamId = team.id;
  S.__teamsReorderAssignedIds = assigned.map((t)=>t.id);
  S.__teamsReorderSelectedId = team.id;
  const freeCountLead = Number(d.free_operators_count || 0);
  const rosterCountLead = Array.isArray(S.teamRosterEvents) ? S.teamRosterEvents.length : 0;
  const archiveCountLead = Array.isArray(S.teamArchive) ? S.teamArchive.length : 0;
  const leadToolbar = (freeCountLead > 0 || canBrowseTeams)
    ? renderTeamsToolbarV3({ archiveCount: archiveCountLead, rosterCount: rosterCountLead, freeCount: freeCountLead, canCreate:false, showJournal: canBrowseTeams })
    : "";
  if(S.teamsReorderMode && S.teamsReorderContext === "teamlead-assigned" && assigned.length >= 2){
    const assignedHead = `<div class="between teams-toolbar" style="margin:10px 2px 6px;align-items:center;gap:6px">
      <div class="teams-reorder-section-head"><div class="teams-toolbar-title">Мои команды</div>${renderTeamsReorderToggle("teamlead-assigned", assigned.length)}</div>
    </div>`;
    el.innerHTML = teamleadTeamShellV3(`${leadToolbar}${assignedHead}
      ${renderTeamsReorderList(assigned, renderTeamleadOverviewCardV2, "teamlead-assigned")}`);
    afterRenderTeamsReorderMounts();
    return;
  }
  const switcher = renderTeamleadTeamSwitcher(assigned, team.id);
  const otherAssignedBlock = assigned.length >= 2
    ? `<div class="between" style="margin:12px 2px 8px"><div class="teams-reorder-section-head"><div class="ct" style="margin:0">Мои команды</div>${renderTeamsReorderToggle("teamlead-assigned", assigned.length)}</div></div>${renderTeamsReorderList(otherAssigned, renderTeamleadOverviewCardV2, "teamlead-assigned")}`
    : (otherAssigned.length
      ? `<div class="between" style="margin:12px 2px 8px"><div class="ct" style="margin:0">Мои команды</div></div>${otherAssigned.map(renderTeamleadOverviewCardV2).join("")}`
      : "");
  const foreignBlock = foreignTeams.length
    ? `<div class="between" style="margin:12px 2px 8px"><div class="ct" style="margin:0">Другие команды</div><span class="badge blue">только просмотр</span></div>${foreignTeams.map(renderTeamleadOverviewCardV2).join("")}`
    : "";
  el.innerHTML = teamleadTeamShellV3(`${leadToolbar}${switcher}${renderTeamleadSelectedTeamV2(team)}
    ${otherAssignedBlock}${foreignBlock}`);
  afterRenderTeamsReorderMounts();
  renderInsightBannersForStats("insight-banners-team", "team", team.id);
  setTimeout(()=>drawOwnerTeamPeriodChart(team), 50);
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
  const filtered=sortOperatorsForTeamPicker(
    all.filter(o=>{
      const currentTeamId = String(o.current_team_id || "");
      const matchesTeam = currentTeamId === String(draft.id);
      const isFree = !currentTeamId;
      const allowByFilter = draft.filter === "free" ? isFree : (isFree || matchesTeam);
      const matchesSearch = String(o.name||"").toLowerCase().includes(String(draft.q||"").toLowerCase());
      return allowByFilter && matchesSearch;
    }),
    draft.id
  );
  const perPage=6;
  const totalPages=Math.max(1, Math.ceil(filtered.length / perPage));
  draft.page=Math.min(Math.max(draft.page||0,0), totalPages - 1);
  const pageOps=filtered.slice(draft.page * perPage, draft.page * perPage + perPage);

  showSheet(`<div class="owner-team-mock"><h3>Состав: ${ownerTeamNameV2(team)}</h3>
    <div class="card" style="padding:11px;margin-bottom:10px;background:var(--wa-35)"><div class="small muted">Тимлид управляет только составом. Название и настройки команды меняет owner.</div></div>
    <div class="split" style="margin:10px 0"><button class="btn dark" onclick="S.teamleadTeamDraftV2.filter='all';S.teamleadTeamDraftV2.page=0;renderTeamleadTeamSheetV2()">Все</button><button class="btn dark" onclick="S.teamleadTeamDraftV2.filter='free';S.teamleadTeamDraftV2.page=0;renderTeamleadTeamSheetV2()">Без команды</button></div>
    <input class="input" placeholder="Поиск оператора" value="${draft.q}" oninput="S.teamleadTeamDraftV2.q=this.value;S.teamleadTeamDraftV2.page=0;renderTeamleadTeamSheetV2()" style="margin-bottom:8px">
    ${pageOps.map(o=>{const busy=o.current_team_name&&String(o.current_team_id)!==String(team.id); return `<div class="operator-row ${draft.members.has(String(o.operator_id))?'selected':''} ${busy?'disabled':''}" style="--draft-color:${ownerTeamColorV2(team)}" onclick="toggleTeamleadDraftMemberV2('${o.operator_id}', ${busy?'true':'false'})"><div class="check">${draft.members.has(String(o.operator_id))?'✓':''}</div>${personAva(o, 28, ownerTeamColorV2(team))}<div style="flex:1"><b>${o.name}</b><div class="mini muted">${o.current_team_name?`Сейчас: ${o.current_team_name}`:'без команды'}</div></div>${busy?'<span class="badge orange">занят</span>':''}</div>`}).join("") || `<div class="card"><div class="small muted">Операторы не найдены.</div></div>`}
    <div class="between" style="margin:8px 0 10px"><button class="btn dark" onclick="S.teamleadTeamDraftV2.page=Math.max(0,(S.teamleadTeamDraftV2.page||0)-1);renderTeamleadTeamSheetV2()" style="width:72px;padding:8px">&larr;</button><div class="badge blue">${draft.page+1}/${totalPages}</div><button class="btn dark" onclick="S.teamleadTeamDraftV2.page=Math.min(${totalPages-1},(S.teamleadTeamDraftV2.page||0)+1);renderTeamleadTeamSheetV2()" style="width:72px;padding:8px">&rarr;</button></div>
    <button class="btn green" onclick="saveTeamleadTeamFormV2()">Сохранить состав</button><button class="btn dark" onclick="closeSheet()" style="margin-top:8px">Отмена</button></div>`, {fullscreen:true});
}

function toggleTeamleadDraftMemberV2(id,busy=false){
  const draft=S.teamleadTeamDraftV2;
  if(!draft) return;
  if(busy){ toast("Оператор уже занят в другой команде"); return; }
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
  await _afterTeamRosterSave(d);
  closeSheet();
  renderTeamleadStatsPage();
}


async function refreshStatsPageSoft(){
  if(S.page !== "stats") return;
  const role = S.isAdmin
    ? String((S.teamDashboard && S.teamDashboard.role) || S.scopeRole || "teamlead")
    : "operator";
  try{
    if(typeof loadScreenData === "function"){
      await Promise.all([
        loadScreenData("stats", { force: true, keepStale: true }).catch(()=>null),
        typeof loadGoalsDomain === "function"
          ? loadGoalsDomain(true)
          : (typeof loadAgencyGoal === "function" ? loadAgencyGoal() : Promise.resolve()),
      ]);
      if(!window.MiniAppPageController?.screenReady?.("stats")) return;
    }else{
      const jobs = [typeof loadTeamsDomain === "function" ? loadTeamsDomain(true) : loadTeamDashboard(true)];
      if(typeof loadGoalsDomain === "function") jobs.push(loadGoalsDomain(true));
      else if(typeof loadAgencyGoal === "function") jobs.push(loadAgencyGoal());
      if(role === "operator"){
        if(typeof loadGoalsDomain !== "function" && typeof loadTeamGoalProgress === "function") jobs.push(loadTeamGoalProgress());
      }
      await Promise.all(jobs.map((p)=>Promise.resolve(p).catch(()=>null)));
    }
  }catch(_e){}
  if(S.statsOp && !(typeof isSubpageStackActive==="function" && isSubpageStackActive())){
    renderOpStats();
    return;
  }
  if(role === "owner"){
    const onTeamDetail = typeof isSubpageStackActive === "function" && isSubpageStackActive() && S.ownerSelectedTeamId;
    if(onTeamDetail){
      const team = (getLoadedTeamDashboard().teams || []).find((t)=>String(t.id) === String(S.ownerSelectedTeamId));
      if(team){
        openTeamDetailSubpage(team.id, { replace: true });
        return;
      }
    }
    renderOwnerStatsPageV2Loaded();
    return;
  }
  if(S.isAdmin && role === "teamlead"){
    renderTeamleadStatsPage();
    return;
  }
  if(S.isAdmin){
    renderAdminStats();
    return;
  }
  await renderOpGoalPage({ soft: true });
}

function markStatsContentReady(){
  if(window.MiniAppPerf && S.page === "stats") MiniAppPerf.markStatsContent();
}

async function renderStats(){
  if(S.statsOp && !(typeof isSubpageStackActive==="function" && isSubpageStackActive())) { renderOpStats(); markStatsContentReady(); return; }
  const statsVm = window.MiniAppStore?.getScreenVm?.("stats");
  if(statsVm && statsVm.teams && !S.teamDashboardLoaded){
    S.teamDashboard = statsVm.teams;
    S.teamDashboardLoaded = true;
  }
  if(!S.isAdmin){
    if(!S.teamDashboardLoaded){
      const loadStats = typeof loadScreenData === "function"
        ? ()=>loadScreenData("stats", { force: false, keepStale: true })
        : ()=>(typeof loadTeamsDomain === "function" ? loadTeamsDomain(false) : loadTeamDashboard(false));
      loadStats().then(()=> {
        if(S.page === "stats" && !S.isAdmin && !S.statsOp) renderStats();
      }).catch(()=>null);
    }
    await renderOpGoalPage({ soft: true });
    markStatsContentReady();
    return;
  }
  if(!S.teamDashboardLoaded){
    const loadStats = typeof loadScreenData === "function"
      ? ()=>loadScreenData("stats", { force: true, keepStale: true })
      : ()=>(typeof loadTeamsDomain === "function" ? loadTeamsDomain(true) : loadTeamDashboard(true));
    loadStats()
      .then(()=>renderStats())
      .catch(()=>{
        if(S.isAdmin) renderAdminStats();
        else void renderOpGoalPage();
      });
    if(!S.isAdmin){
      await renderOpGoalPage({ soft: true });
    }else{
      renderTeamRoleLoading();
    }
    return;
  }
  const role = S.isAdmin
    ? String((S.teamDashboard && S.teamDashboard.role) || S.scopeRole || "teamlead")
    : "operator";
  if(role === "owner"){
    renderOwnerStatsPageV2();
    markStatsContentReady();
    return;
  }
  if(S.isAdmin && role === "teamlead"){
    const d = S.teamDashboard || {};
    if(d.can_view_all_teams){
      Promise.all([loadTeamRosterEvents(false), loadTeamArchive(false)]).finally(()=>{ renderTeamleadStatsPage(); markStatsContentReady(); });
      return;
    }
    renderTeamleadStatsPage();
    markStatsContentReady();
    return;
  }
  if(S.isAdmin){
    renderAdminStats();
    markStatsContentReady();
    return;
  }
  await renderOpGoalPage();
  markStatsContentReady();
}

// OPERATOR: goals page
async function renderOpGoalPage(opts){
  const soft = !!(opts && opts.soft);
  const refreshed = !!(opts && opts.refreshed);
  const op=getCurrentOperator();
  const el=document.getElementById("page-stats");
  if(!el) return;
  const t=S.opGoalTab;
  const statsVm = window.MiniAppStore?.getScreenVm?.("stats");
  const hasProgress = !!(statsVm?.operator_progress || statsVm?.team_progress);
  const hasOperatorVm = !!statsVm?.operator;
  const hasLoadedDashboard = !!(S.teamDashboardLoaded && S.teamDashboard);
  const canPaint = soft || hasOperatorVm || hasLoadedDashboard || hasProgress;

  function buildOpGoalBackgroundJobs(){
    const jobs = [];
    if(typeof loadGoalsDomain === "function") jobs.push(loadGoalsDomain(false));
    else if(typeof loadAgencyGoal === "function") jobs.push(loadAgencyGoal());
    const needsStatsAnalytics = !S.isAdmin && !statsVm?.income_analytics;
    if(needsStatsAnalytics && typeof loadScreenData === "function"){
      jobs.push(loadScreenData("stats", { force: !statsVm, keepStale: true }));
    }else if(!hasOperatorVm && !S.teamDashboardLoaded){
      jobs.push(typeof loadTeamsDomain === "function" ? loadTeamsDomain(false) : loadTeamDashboard(false));
    }
    return jobs;
  }

  function paintOpGoalPage(){
    const tabs=`<div class="tabs" style="margin-bottom:14px">
      <button class="tab ${t==="team"?"active":""}" onclick="S.opGoalTab='team';renderStats()">⭐ Мои успехи</button>
      <button class="tab ${t==="kpi"?"active":""}"  onclick="S.opGoalTab='kpi';renderStats()">📊 Моя статистика</button>
    </div>`;
    let body="";
    if(t==="team") body=_renderOpTeamTab(op);
    if(t==="kpi")  body=_renderOpGoalsTab(op);
    try {
      el.innerHTML=`<div class="goal-cards-scope">${tabs}${body}</div>`;
    } catch (err) {
      console.error("paintOpGoalPage failed", err);
      el.innerHTML=`<div class="card" style="margin:12px;text-align:center"><div style="font-size:14px;font-weight:900;margin-bottom:8px">Не удалось показать статистику</div><div style="font-size:12px;color:var(--hint)">Закройте Mini App и откройте его кнопкой из чата с ботом.</div></div>`;
      return;
    }
    requestAnimationFrame(()=>{
      if(t==="team") setTimeout(()=>_drawOpTeamChart(op), 50);
      if(t==="kpi" && typeof _drawOpStatsChart === "function") setTimeout(()=>_drawOpStatsChart(op), 50);
    });
  }

  if(!canPaint){
    el.innerHTML=`<div class="goal-cards-scope"><div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка...</div></div></div>`;
    try{
      await Promise.all(buildOpGoalBackgroundJobs().map((job) => Promise.resolve(job).catch(() => null)));
    }catch(_e){}
    if(S.page === "stats" && !S.isAdmin && !S.statsOp) return renderOpGoalPage({ soft: true, refreshed: true });
  }

  if(!op){
    el.innerHTML=`<div class="goal-cards-scope"><div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка оператора...</div></div></div>`;
    if(!S.__opLoadPending){
      S.__opLoadPending = true;
      Promise.all([
        Promise.resolve(typeof loadPeopleDomain === "function" ? loadPeopleDomain(false) : null).catch(()=>null),
        Promise.resolve(typeof loadTeamsDomain === "function" ? loadTeamsDomain(false) : null).catch(()=>null),
      ]).then(()=>{
        if(S.page === "stats" && !S.isAdmin && !S.statsOp) renderOpGoalPage({ soft: true, refreshed: true });
      }).catch(()=>null).finally(()=>{
        S.__opLoadPending = false;
      });
    }
    return;
  }

  paintOpGoalPage();
  if(!soft && hasProgress) markStatsContentReady();

  if(canPaint && !S.__opStatsRefreshPending && !refreshed){
    const refreshJobs = buildOpGoalBackgroundJobs();
    if(refreshJobs.length){
      S.__opStatsRefreshPending = true;
      void Promise.all(refreshJobs.map((job) => Promise.resolve(job).catch(() => null))).then(() => {
        if(S.page === "stats" && !S.isAdmin && !S.statsOp) renderOpGoalPage({ soft: true, refreshed: true });
      }).finally(()=>{
        S.__opStatsRefreshPending = false;
      });
    }
  }
}

function renderAdminStats(){
  const el=document.getElementById("page-stats");
  const progress = typeof getTeamProgressFromVm === "function" ? getTeamProgressFromVm() : null;
  if(!progress){
    if(el) el.innerHTML = `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка статистики...</div></div>`;
    if(typeof loadScreenData === "function") loadScreenData("stats", { force: false }).then(()=>renderStats()).catch(()=>null);
    return;
  }
  const teamTotal = progress.teamTotal;
  const teamGoal = progress.teamGoal;
  const teamPct = progress.teamPct;
  const tempoPct = progress.tempoPct;
  const teamDaily = progress.daily;
  const teamBestDay = progress.bestDay;
  const teamWorstDay = progress.worstDay;
  const sorted=[...OPS]
    .map(o=>({...o, earned:getTeamOperatorTarget(o).total}))
    .sort((a,b)=>b.earned-a.earned);

  // Темп
  let tempoClass="ontrack", tempoIcon="⚡", tempoText="";
  if(tempoPct>=10){ tempoClass="ahead"; tempoIcon="📈"; tempoText=`Опережение на ${tempoPct}%`; }
  else if(tempoPct<=-10){ tempoClass="behind"; tempoIcon="⚠️"; tempoText=`Отстаёте от плана на ${Math.abs(tempoPct)}%`; }
  else { tempoText=`Идёте по плану (${tempoPct>=0?"+":""}${tempoPct}%)`; }

  const goalInfo = getTeamGoalPeriodInfo();
  const dailySeries = teamDaily.length
    ? {
        labels: teamDaily.map(x=>{
          const d = parseIsoDate(String(x.date || ""));
          return d ? d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}) : "-";
        }),
        totals: teamDaily.map(x=>Math.round(Number(x.amount||0))),
      }
    : buildTeamGoalDailySeries();
  const dailyTotals = dailySeries.totals;
  const avgDay = Math.round(teamTotal / Math.max(goalInfo.daysElapsed, 1));
  const bestDay = teamBestDay ? {
    date: parseIsoDate(String(teamBestDay.date || "")),
    total: Math.round(Number(teamBestDay.amount || 0)),
  } : (() => {
    const bestIdx = dailyTotals.length ? dailyTotals.indexOf(Math.max(...dailyTotals, 0)) : -1;
    const fromBase = new Date(goalInfo.from);
    const bestDate = bestIdx>=0 ? new Date(fromBase.getFullYear(), fromBase.getMonth(), fromBase.getDate()+bestIdx) : null;
    return { date: bestDate, total: bestIdx>=0 ? dailyTotals[bestIdx] : 0 };
  })();
  const worstDay = teamWorstDay ? {
    date: parseIsoDate(String(teamWorstDay.date || "")),
    total: Math.round(Number(teamWorstDay.amount || 0)),
  } : (() => {
    const worstCandidate = dailyTotals.filter(v=>v>0);
    const worstVal = worstCandidate.length ? Math.min(...worstCandidate) : 0;
    const worstIdx = dailyTotals.findIndex(v=>v===worstVal);
    const fromBase = new Date(goalInfo.from);
    const worstDate = worstIdx>=0 ? new Date(fromBase.getFullYear(), fromBase.getMonth(), fromBase.getDate()+worstIdx) : null;
    return { date: worstDate, total: worstIdx>=0 ? dailyTotals[worstIdx] : 0 };
  })();
  const avgPerOp = Math.round(teamTotal / OPS.length);
  const onlineCount = OPS.filter(o=>o.online).length;
  const monthName = NOW.toLocaleString("ru",{month:"long"});

  // Командная цель
  const goalReached = teamGoal > 0 && teamTotal >= teamGoal;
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
  const teamTempoHtml=`<div style="background:rgba(59,130,246,.10);border:1px solid rgba(59,130,246,.24);border-top:none;border-radius:0 0 14px 14px;padding:9px 13px;margin:0 0 10px;color:var(--c-93c5fd,#93c5fd);font-size:12px;font-weight:900;display:flex;align-items:center;gap:8px">
    <span>${tempoIcon}</span><span>${tempoText}</span>
  </div>`;
  const teamGoalCard=`<div style="background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.28);border-radius:14px 14px 0 0;padding:13px 14px;margin-bottom:0">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <span style="font-size:13px;font-weight:700">🏆 Цель команды</span>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        <span style="font-size:11px;color:var(--hint)">${goalInfo.daysLeft} дн. осталось</span>
        <button onclick="showTeamGoalHistorySheet()" style="background:var(--wa-60);border:1px solid var(--wa-140);color:var(--hint);font-size:11px;font-weight:700;padding:3px 8px;border-radius:8px;cursor:pointer" title="История целей">📜</button>
        <button onclick="showGoalEditSheet()" style="background:rgba(37,99,235,.25);border:1px solid rgba(37,99,235,.5);color:var(--blue);font-size:11px;font-weight:700;padding:3px 10px;border-radius:8px;cursor:pointer">✏️ Изменить</button>
      </div>
    </div>
    <div style="font-size:26px;font-weight:800;color:var(--green);margin-bottom:8px">${fmtA(teamTotal)} <span style="font-size:14px;color:var(--gold);font-weight:400">/ ${fmtA(teamGoal)}</span></div>
    <div style="height:8px;background:var(--wa-80);border-radius:4px;overflow:hidden;margin-bottom:6px">
      <div style="height:100%;width:${teamPct}%;background:linear-gradient(90deg,#2563eb,#60a5fa);border-radius:4px;transition:width .6s"></div>
    </div>
    <div style="display:flex;justify-content:space-between">
      <span style="font-size:12px;color:var(--hint)">Осталось ${fmtA(Math.max(0, teamGoal-teamTotal))}</span>
      <span style="font-size:13px;font-weight:700;color:var(--gold)">${teamPct}%</span>
    </div>
    ${fixButtonHtml}
  </div>${teamTempoHtml}`;

  // Горизонтальная полоса статов
  const statsGrid=`<div class="card" style="margin-bottom:10px">
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:0;text-align:center">
      <div style="padding:8px 4px;border-right:1px solid var(--wa-70)">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:5px">📊 СР. В ДЕНЬ</div>
        <div style="font-size:16px;font-weight:700;color:var(--green)">${fmtA(avgDay)}</div>
      </div>
      <div style="padding:8px 4px;border-right:1px solid var(--wa-70);cursor:pointer" onclick="${bestDay.date?`showDayStatsSheet(${bestDay.date.getDate()},${bestDay.date.getFullYear()},${bestDay.date.getMonth()})`:'void 0'}">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:5px">🔥 ЛУЧШИЙ</div>
        <div style="font-size:16px;font-weight:700;color:var(--green)">${fmtA(bestDay.total)}</div>
        <div style="font-size:9px;color:var(--hint);margin-top:2px">${bestDay.date?bestDay.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-"}</div>
      </div>
      <div style="padding:8px 4px;border-right:1px solid var(--wa-70);cursor:pointer" onclick="${worstDay.date?`showDayStatsSheet(${worstDay.date.getDate()},${worstDay.date.getFullYear()},${worstDay.date.getMonth()})`:'void 0'}">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:5px">📉 ХУДШИЙ</div>
        <div style="font-size:16px;font-weight:700;color:var(--red)">${fmtA(worstDay.total)}</div>
        <div style="font-size:9px;color:var(--hint);margin-top:2px">${worstDay.date?worstDay.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-"}</div>
      </div>
      <div style="padding:8px 4px">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:5px"><span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--green);animation:pulse 2s infinite;vertical-align:middle;margin-right:2px"></span>ОНЛАЙН</div>
        <div style="font-size:16px;font-weight:700;color:var(--green)">${onlineCount}<span style="font-size:12px;color:var(--hint);font-weight:400"> / ${OPS.length}</span></div>
      </div>
    </div>
  </div>`;

  // График — сроки задачи
  const dLabels=dailySeries.labels;
  const planData=dLabels.map(()=>Math.round(teamGoal/Math.max(goalInfo.daysTotal,1)));

  const chartHtml=`<div class="card">
    <div class="ct">Временная линия ${fmtGoalDate(goalInfo.from)} - ${fmtGoalDate(goalInfo.to)}</div>
    <div style="position:relative;height:140px;width:100%;overflow:hidden"><canvas id="daily-chart"></canvas></div>
    <div style="display:flex;gap:12px;margin-top:10px;font-size:11px;color:var(--hint)">
      <span style="display:flex;align-items:center;gap:4px"><span style="display:inline-block;width:12px;height:10px;background:rgba(251,146,60,.55);border-radius:2px"></span>Факт</span>
      <span style="display:flex;align-items:center;gap:4px"><span style="display:inline-block;width:12px;height:3px;background:var(--wa-300);border-radius:2px;border:1px dashed rgba(255,255,255,.5)"></span>План</span>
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
        <div style="background:var(--wa-60);border-radius:6px 6px 0 0;height:${heights[i]}px;display:flex;align-items:flex-end;justify-content:center;padding-bottom:5px;margin-top:3px">
          <span style="font-size:10px;font-weight:700;color:var(--green)">${fmtA(op.earned)}</span>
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
          <div style="font-size:16px;font-weight:700;color:var(--green)">${fmtA(op.earned)}</div>
          <div style="font-size:11px;font-weight:600;color:${pct>=100?"var(--green)":"var(--hint)"}">${pct}%</div>
        </div>
      </div>
      <div style="height:5px;background:var(--wa-80);border-radius:3px;overflow:hidden;position:relative">
        <div style="height:100%;width:${Math.min(pct,100)}%;background:${pct>=100?"var(--green)":"var(--btn)"};border-radius:3px;transition:width .6s"></div>
        <div style="position:absolute;left:${Math.min(pct,100)-0.5}%;top:-1px;width:2px;height:7px;background:${pct>=100?"var(--green)":"var(--blue)"}55;border-radius:1px"></div>
      </div>
      <div style="display:flex;justify-content:space-between;margin-top:4px;font-size:9px;color:var(--hint)">
        <span>${fmtA(0)}</span>
        <span style="color:var(--hint)">цель ${fmtA(opGoal)}</span>
      </div>
    </div>`;
  }).join("");

  el.innerHTML=`${renderAgencyGoalCard()}${teamGoalCard}${statsGrid}${chartHtml}${opsHtml}<div id="insight-banners-admin" class="insight-banners-stack"></div>`;
  renderAdminInsightBanners();

  // Рисуем график
  if(_dailyChartInst){ _dailyChartInst.destroy(); _dailyChartInst=null; }
  const ctx=document.getElementById("daily-chart");
  if(ctx){
    const drawDailyChart = () => {
    _dailyChartInst=new Chart(ctx,{
      type:"bar",
      data:{
        labels:dLabels,
        datasets:[
          {label:"Факт",data:dailyTotals,backgroundColor:(window.OfUiDesign&&OfUiDesign.design()==="clean")?"#12b886":"rgba(251,146,60,.55)",borderColor:(window.OfUiDesign&&OfUiDesign.design()==="clean")?"#12b886":"#fb923c",borderWidth:(window.OfUiDesign&&OfUiDesign.design()==="clean")?0:1,borderRadius:(window.OfUiDesign&&OfUiDesign.design()==="clean")?8:3},
          {label:"План",data:planData,type:"line",borderColor:(window.OfUiDesign?OfUiDesign.ink(.3):"rgba(255,255,255,.3)"),borderDash:[5,4],borderWidth:1.5,fill:false,tension:0,pointRadius:0},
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
          x:{grid:{display:false},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.3):"rgba(255,255,255,.3)"),font:{size:10},maxTicksLimit:8}},
          y:{grid:{color:(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.3):"rgba(255,255,255,.3)"),font:{size:10},callback:v=>fmtA(v)}},
        }
      }
    });
    };
    if(window.MiniAppChartLoader){
      MiniAppChartLoader.ensureChartJs().then(drawDailyChart).catch(()=>{});
    } else {
      drawDailyChart();
    }
  }
}

// ── Sheets для главной страницы команды ──

function showGoalEditSheet(){
  const kpiLabels = teamKpiSheetLabels();
  const opRows=OPS.map(op=>`
    <div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--wa-50)">
      ${opAva(op,30)}
      <div style="flex:1">
        <div style="font-weight:600;font-size:13px">${op.name}</div>
        <div style="font-size:11px;color:var(--hint)">Факт за период: ${fmtA(getTeamOperatorTarget(op).total||0)}</div>
      </div>
      <label style="font-size:11px;color:var(--hint);width:112px">Цель $
        <input class="team-goal-target-input" data-op="${op._uuid}" type="number" min="0" step="1" value="${Math.round(getTeamOperatorTarget(op).targetAmount||0)}" oninput="updateTeamGoalSumPreview()" style="width:100%;margin-top:4px;background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:8px;padding:7px 8px;font-size:13px;font-weight:800;outline:none;text-align:right">
      </label>
    </div>`).join("");

  const kpiRows=OPS.map(op=>{
    const goals=KPI_GOALS[String(op._uuid)] || {};
    return `<div style="background:var(--wa-35);border:1px solid var(--wa-70);border-radius:12px;padding:10px;margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        ${opAva(op,24)}
        <div style="font-size:13px;font-weight:700">${op.name}</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        ${kpiLabels.map(label=>`
          <label style="font-size:11px;color:var(--hint)">
            ${label}
            <input class="kpi-goal-input" data-op="${op._uuid}" data-subtype="${label}" type="number" min="0" value="${goals[label]||0}" style="width:100%;margin-top:4px;background:var(--wa-60);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:8px;font-size:13px;font-weight:700;outline:none">
          </label>`).join("")}
      </div>
    </div>`;
  }).join("");

  // Операторы из базы, которых нет в команде — для примера показываем что база = OPS
  showSheet(`<h3>✏️ Цель команды & Операторы</h3>
    <div style="background:rgba(37,99,235,.10);border:1px solid rgba(37,99,235,.22);border-radius:12px;padding:12px;margin-bottom:12px">
      <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Общая цель считается автоматически</div>
      <div id="team-goal-sum-preview" style="font-size:24px;font-weight:900;color:var(--gold)">${fmtA(TEAM_GOAL)}</div>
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
    let stLabel = "-";
    if(tgt>0){
      if(t >= tgt*1.0001){ stColor="var(--green)"; stLabel="перевыполнил"; }
      else if(t >= tgt){ stColor="var(--green)"; stLabel="выполнил"; }
      else { stColor="var(--red)"; stLabel="не выполнил"; }
    }
    return `<div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px solid var(--wa-50)">
      <div style="flex:1">
        <div style="font-size:12px;font-weight:700">${o.name||"Оператор"}</div>
        <div style="font-size:10px;color:${stColor};margin-top:2px">${stLabel} · ${opPct}%</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:12px;font-weight:700">${fmtMoneyByRole(t, "earned", t, tgt)}</div>
        <div style="font-size:10px;color:var(--hint)">из ${fmtMoneyByRole(tgt, "goal", t, tgt)}</div>
      </div>
    </div>`;
  }).join("");

  let stateBanner = "";
  if(reached){
    stateBanner = `<div style="background:rgba(34,197,94,.1);border:1px solid rgba(34,197,94,.28);color:var(--green);border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:12px;font-weight:700">🏆 Цель достигнута досрочно</div>`;
  } else if(expired){
    stateBanner = `<div style="background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.32);color:var(--c-fbbf24,#fbbf24);border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:12px;font-weight:700">⏳ Срок цели истёк: цель не выполнена. Сохраним результат и зададим новую.</div>`;
  } else {
    stateBanner = `<div style="background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.28);color:var(--red);border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:12px;font-weight:700">Зафиксировать можно после достижения цели или после истечения срока. Если хотите завершить досрочно вручную: поменяйте дату окончания цели на сегодня или раньше через "✏️ Изменить".</div>`;
  }

  const totalColor = reached ? "var(--green)" : (expired ? "var(--gold)" : "var(--text)");
  const daysTotalSnap = Number(snap?.days_total || 0);
  const daysUsedSnap = Number(snap?.days_used ?? snap?.days_elapsed ?? 0);
  const daysAheadSnap = (snap?.days_ahead != null)
    ? Number(snap.days_ahead)
    : (reached && snap?.days_left != null ? Math.max(0, Number(snap.days_left)) : 0);
  const aheadInfo = reached && daysAheadSnap>0 ? ` · опережение на ${daysAheadSnap} дн.` : "";
  const periodInfo = snap ? `${daysTotalSnap} дн. (использовано ${daysUsedSnap})${aheadInfo}` : "-";

  showSheet(`<h3>Завершить цель и задать новую</h3>
    ${stateBanner}
    <div style="background:var(--wa-30);border:1px solid var(--wa-80);border-radius:12px;padding:10px 12px;margin-bottom:12px">
      <div style="font-size:12px;color:var(--hint);margin-bottom:4px">Команда заработала</div>
      <div style="font-size:22px;font-weight:900">${fmtMoneyByRole(total, "earned", total, goal)} <span style="font-size:12px;font-weight:400">/ ${fmtMoneyByRole(goal, "goal", total, goal)}</span></div>
      <div style="font-size:12px;color:var(--hint);margin-top:4px">${pct}% · ${periodInfo}</div>
    </div>
    <div style="font-size:11px;font-weight:800;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">Операторы</div>
    <div style="background:var(--wa-30);border:1px solid var(--wa-70);border-radius:10px;padding:4px 12px;margin-bottom:12px">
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
      const sLabel = status==="overperformed" ? "перевыполнил" : status==="completed" ? "выполнил" : status==="underperformed" ? "не выполнил" : "-";
      return `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--wa-50);font-size:12px">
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
    const fixedAt = h.fixed_at ? new Date(h.fixed_at).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}) : "-";
    const ahead = Number(h.days_ahead||0);
    const ds = h.date_from ? String(h.date_from).slice(0,10) : "";
    const de = h.date_to ? String(h.date_to).slice(0,10) : "";
    return `<div class="card" style="margin-bottom:10px;cursor:pointer" onclick="document.getElementById('hist-det-${idx}').classList.toggle('hidden')">
      <div style="display:flex;justify-content:space-between;align-items:start;gap:10px">
        <div style="flex:1">
          <div style="font-size:13px;font-weight:800">${fmtA(h.team_total||0)} <span style="font-size:11px;color:var(--hint);font-weight:400">/ ${fmtA(h.goal_amount||0)} · ${h.team_pct||0}%</span></div>
          <div style="font-size:11px;color:var(--hint);margin-top:2px">${ds} - ${de}${ahead>0?` · −${ahead} дн.`:""}</div>
          <div style="font-size:10px;color:var(--hint);margin-top:1px">Зафиксировано: ${fixedAt}</div>
        </div>
        <div style="font-size:12px;color:var(--blue)">▾</div>
      </div>
      <div id="hist-det-${idx}" class="hidden" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--wa-70)">
        <div style="font-size:11px;font-weight:800;color:var(--hint);text-transform:uppercase;margin-bottom:6px">Операторы</div>
        ${opsHtml || `<div style="font-size:12px;color:var(--hint)">Нет данных</div>`}
      </div>
    </div>`;
  }).join("");
  openJournalSubpage("team-goal-history", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900">История целей команды</div>
    </div>
    <div class="journal-list">${items.length ? cards : `<div style="font-size:12px;color:var(--hint);padding:14px 0;text-align:center">История пуста: пока ни одна цель не зафиксирована</div>`}</div>
  </div>`);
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


function showTeamDayStatsSheet(teamId, dayNum, yearArg=null, monthArg=null){
  const team=(getLoadedTeamDashboard().teams||[]).find(t=>String(t.id)===String(teamId));
  if(!team) return;
  const tgSet=new Set((team.members||[]).map(m=>String(m.telegram_id||m.tg||"")).filter(Boolean));
  const y=Number.isInteger(yearArg)?yearArg:NOW.getFullYear();
  const m=Number.isInteger(monthArg)?monthArg:NOW.getMonth();
  const targetStart=new Date(y,m,dayNum,0,0,0,0);
  const targetEnd=new Date(y,m,dayNum,23,59,59,999);
  const dayEntries=(INCOME_HISTORY||[]).filter(h=>{
    if((h.status||"")!=="approved") return false;
    if(!tgSet.has(String(h.tg||""))) return false;
    const d=_entryDate(h);
    if(!d) return false;
    return d>=targetStart && d<=targetEnd;
  });
  const dayTotal=dayEntries.reduce((s,h)=>s+Math.max(0,Number(h.amt||0)),0);
  const mn=targetStart.toLocaleString("ru",{month:"long"});
  const working=(team.members||[]).filter(mem=>{
    const tg=String(mem.telegram_id||mem.tg||"");
    return tg && dayEntries.some(e=>String(e.tg)===tg);
  }).map(mem=>{
    const op=OPS.find(o=>String(o.tg)===String(mem.telegram_id||mem.tg||""))||{ name:mem.name||"?", tg:mem.telegram_id||mem.tg, color:ownerTeamColorV2(team) };
    return { mem, op };
  });
  const rowsHtml=working.map(({mem,op})=>{
    const tg=String(mem.telegram_id||mem.tg||"");
    const opDayEntries=dayEntries.filter(e=>String(e.tg)===tg);
    const dayAmt=opDayEntries.reduce((s,e)=>s+Math.max(0,Number(e.amt||0)),0);
    const models=buildModelBreakdown(opDayEntries, dayAmt).slice(0,4);
    const types=buildTypeBreakdown(opDayEntries, dayAmt);
    return `<div style="background:var(--wa-40);border-radius:12px;padding:12px;margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
        ${opAva(op,30)}
        <div style="font-weight:600;font-size:14px">${op.name||mem.name}</div>
        <div style="margin-left:auto;font-size:17px;font-weight:700;color:var(--green)">${fmtA(dayAmt)}</div>
      </div>
      <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:5px">Модели</div>
      ${models.length?models.map(x=>`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--wa-40)"><span style="font-size:13px">${x.name}</span><span style="font-size:13px;font-weight:600;color:var(--green)">${fmtA(x.amount)}</span></div>`).join(""):`<div style="font-size:11px;color:var(--hint);padding:4px 0">Нет подтвержденных записей</div>`}
      <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin:8px 0 5px">Типы дохода</div>
      ${types.map(e=>`<div style="display:flex;justify-content:space-between;padding:4px 0"><span style="font-size:12px;color:var(--hint)">${e.name}</span><span style="font-size:12px;font-weight:600;color:${e.color}">${fmtA(e.amount)}</span></div>`).join("")}
      <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid var(--wa-70);margin-top:4px"><div style="font-size:11px;font-weight:700;color:var(--hint)">ИТОГО</div><div style="font-size:15px;font-weight:800;color:var(--green)">${fmtA(dayAmt)}</div></div>
    </div>`;
  }).join("")||`<div class="empty"><div class="empty-icon">📭</div><div>Нет подтвержденных данных за этот день</div></div>`;
  openJournalSubpage(`team-day-${teamId}-${dayNum}-${y}-${m}`, ()=>`<div class="journal-shell"><div class="journal-header"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px"><div style="font-size:14px;font-weight:900">📅 ${dayNum} ${mn} ${y}</div></div><div style="background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.25);border-radius:12px;padding:12px 14px"><div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">${ownerTeamNameV2(team)} · общий доход</div><div style="font-size:28px;font-weight:800;color:var(--green)">${fmtA(dayTotal)}</div><div style="font-size:12px;color:var(--hint);margin-top:4px">${working.length} оператор(а)</div></div></div><div class="journal-list">${rowsHtml}</div></div>`, { replace:false });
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
    const types = buildTypeBreakdown(opDayEntries, dayAmt);
    return `<div style="background:var(--wa-40);border-radius:12px;padding:12px;margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
        ${opAva(op,30)}
        <div style="font-weight:600;font-size:14px">${op.name}</div>
        <div style="margin-left:auto;font-size:17px;font-weight:700;color:var(--green)">${fmtA(dayAmt)}</div>
      </div>
      <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:5px">Модели</div>
      ${models.length ? models.map(m=>`<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--wa-40)">
        <span style="font-size:13px">${m.name}</span>
        <span style="font-size:13px;font-weight:600;color:var(--green)">${fmtA(m.amount)}</span>
      </div>`).join("") : `<div style="font-size:11px;color:var(--hint);padding:4px 0">Нет подтвержденных записей</div>`}
      <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin:8px 0 5px">Типы дохода</div>
      ${types.map(e=>`<div style="display:flex;justify-content:space-between;padding:4px 0">
        <span style="font-size:12px;color:var(--hint)">${e.name}</span>
        <span style="font-size:12px;font-weight:600;color:${e.color}">${fmtA(e.amount)}</span>
      </div>`).join("")}
      <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid var(--wa-70);margin-top:4px">
        <div style="font-size:11px;font-weight:700;color:var(--hint)">ИТОГО</div>
        <div style="font-size:15px;font-weight:800;color:var(--green)">${fmtA(dayAmt)}</div>
      </div>
    </div>`;
  }).join("")||`<div class="empty"><div class="empty-icon">📭</div><div>Нет подтвержденных данных за этот день</div></div>`;

  openJournalSubpage(`stats-day-${dayNum}`, () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">📅 ${dayNum} ${mn} ${y}</div>
      </div>
      <div style="background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.25);border-radius:12px;padding:12px 14px">
        <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Общий доход</div>
        <div style="font-size:28px;font-weight:800;color:var(--green)">${fmtA(dayTotal)}</div>
        <div style="font-size:12px;color:var(--hint);margin-top:4px">${working.length} оператор(а) работали</div>
      </div>
    </div>
    <div class="journal-list">${rowsHtml}</div>
  </div>`, { replace: false });
}

function showAllDaysSheet(){
  const totals=_ALL_DAILY;
  const mn=NOW.toLocaleString("ru",{month:"long"});
  const rows=totals.map((total,i)=>{
    const d=i+1;
    const ds=`${d<10?"0"+d:d} ${mn}`;
    const isBest=i===_bestDayIdx, isWorst=i===_worstDayIdx;
    return `<div onclick="showDayStatsSheet(${d})" style="display:flex;justify-content:space-between;align-items:center;padding:10px 8px;border-radius:10px;cursor:pointer;border-bottom:1px solid var(--wa-40)" ontouchstart="this.style.background=(window.OfUiDesign?OfUiDesign.ink(.06):'rgba(255,255,255,.06)')" ontouchend="this.style.background='transparent'">
      <div style="font-size:13px;color:var(--hint)">${ds}${isBest?" 🔥":isWorst?" 📉":""}</div>
      <div style="display:flex;align-items:center;gap:8px">
        <div style="font-size:14px;font-weight:700;color:var(--green)">${fmtA(total)}</div>
        <span style="color:var(--hint)">›</span>
      </div>
    </div>`;
  }).join("");

  openJournalSubpage("stats-all-days", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">📆 Все дни</div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--hint)">
        <span>${DAY_OF_MONTH} дней данных</span>
        <span>Всего: <b style="color:var(--green)">${fmtA(TEAM_TOTAL)}</b></span>
      </div>
    </div>
    <div class="journal-list">${rows}</div>
  </div>`);
}



let _donutInst=null;
let _incomeDonutInst=null;
let _opBarInst=null;

function openTeamOpStats(tg, teamId, operatorId){
  setStatsOperatorContext({ scope: "team", teamId: String(teamId || ""), operatorId: String(operatorId || "") });
  S.statsOp=tg;
  const op=OPS.find(o=>o.tg===tg);
  const ctxTeam=resolveActiveCtxTeam(String(teamId || ""), String(operatorId || ""));
  const goalInfo=ctxTeam ? getGoalPeriodInfoFromDates(ctxTeam.goal?.date_from, ctxTeam.goal?.date_to) : getTeamGoalPeriodInfo();
  const prep=[];
  if(S.isAdmin && op && goalInfo && typeof ensureAdminOperatorPeriodEntries === "function"){
    prep.push(ensureAdminOperatorPeriodEntries(op, goalInfo));
  }
  const open=()=>pushSubpage({
    key:"team-op:"+tg,
    render:()=>buildOpStatsHtml({ showBack:false }),
    afterRender:()=>mountOpStatsCharts(),
    onClose:()=>{ clearStatsOperatorContext(); S.statsOp=null; },
  });
  if(prep.length){
    Promise.all(prep.map(p=>Promise.resolve(p).catch(()=>null))).finally(open);
    return;
  }
  open();
}

function openOpStats(tg){
  clearStatsOperatorContext();
  S.statsOp=tg;
  const op=OPS.find(o=>o.tg===tg);
  const goalInfo=getTeamGoalPeriodInfo();
  const prep=[];
  if(S.isAdmin && op && goalInfo && typeof ensureAdminOperatorPeriodEntries === "function"){
    prep.push(ensureAdminOperatorPeriodEntries(op, goalInfo));
  }
  const open=()=>renderOpStats();
  if(prep.length){
    Promise.all(prep.map(p=>Promise.resolve(p).catch(()=>null))).finally(open);
    return;
  }
  open();
}

let _opStatsVm=null;
function resolveActiveCtxTeam(teamId, operatorId){
  const teams=(getLoadedTeamDashboard().teams||[]);
  if(teamId){
    const direct=teams.find(t=>String(t.id)===String(teamId));
    if(direct) return direct;
  }
  if(operatorId){
    return teams.find(t=>(t.members||[]).some(m=>String(m.operator_id||"")===String(operatorId)))||null;
  }
  return null;
}
function collectOpStatsViewModel(){
  const op=OPS.find(o=>o.tg===S.statsOp);
  if(!op) return null;
  const ctx = S.statsOpContext || null;
  const ctxTeam = ctx && ctx.scope === "team"
    ? resolveActiveCtxTeam(ctx.teamId, ctx.operatorId || op._uuid)
    : null;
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
  const opChangeBadge=`<span style="background:${opChange===null?(window.OfUiDesign?OfUiDesign.ink(.06):"rgba(255,255,255,.06)"):opChange>=0?"rgba(74,222,128,.15)":"rgba(248,113,113,.15)"};color:${changeBadgeColor(opChange)};font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px">${changeBadgeText(opChange)}</span>`;

  const opApprovedEntries = goalInfo
    ? getApprovedEntriesByRange(goalInfo.from, goalInfo.to, { opTg: op.tg, opId: op._uuid })
    : getApprovedEntries({ opTg: op.tg, opId: op._uuid });
  const kpiPack = ctxMember
    ? buildKpiRowsForMember(ctxMember, op, goalInfo)
    : { hasGoal: false, rows: [], totalDone: 0, totalTarget: 0 };
  const kpiBreakdown = kpiPack.hasGoal
    ? kpiPack.rows.map((row, idx)=>({
        type: row.name,
        done: row.count,
        target: row.target,
        color: MODEL_COLOR_POOL[idx % MODEL_COLOR_POOL.length],
      }))
    : [];
  const kpiAssignBtn = ctxTeam && canEditTeam(ctxTeam)
    ? `<button class="btn dark" style="margin-top:10px;padding:8px 12px;font-size:12px" onclick="showOwnerTeamGoalSheetV2('${ctxTeam.id}')">Задать KPI</button>`
    : "";

  // По типам/моделям — только реальные approved записи из БД
  const incomeTypes = buildTypeBreakdown(opApprovedEntries, opEarned);
  const modelShare = buildModelBreakdown(opApprovedEntries, opEarned).slice(0,6);
  return {
    op, ctxTeam, goalInfo, opGoal, opEarned, opDaysLeft, pct, goalReached, goalTargetColor,
    tClass, tIcon, tText, opChangeBadge, kpiPack, kpiBreakdown, kpiAssignBtn, incomeTypes, modelShare,
  };
}
function buildOpStatsHtml(opts){
  const vm=collectOpStatsViewModel();
  if(!vm) return `<div class="card"><div class="small muted">Оператор не найден</div></div>`;
  _opStatsVm=vm;
  const showBack=!(opts&&opts.showBack===false);
  const {
    op, goalInfo, opGoal, opEarned, opDaysLeft, pct, goalReached, goalTargetColor,
    tClass, tIcon, tText, opChangeBadge, kpiPack, kpiBreakdown, kpiAssignBtn, incomeTypes, modelShare,
  }=vm;
  const backBtn=showBack
    ? `<button class="backbtn" onclick="clearStatsOperatorContext();S.statsOp=null;renderStats()">← Все операторы</button>`
    : "";
  return `${backBtn}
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
      <div style="font-size:32px;font-weight:800;color:var(--green)">${fmtA(opEarned)}</div>
      <div style="font-size:12px;color:var(--hint);margin-top:4px">${fmtGoalDate(goalInfo.from)} - ${fmtGoalDate(goalInfo.to)} · план ${fmtA(opGoal)}</div>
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
          <div class="grow"><span>В день нужно</span><span style="color:var(--gold)">${fmtA(Math.max(0,opGoal-opEarned)/Math.max(opDaysLeft,1))}</span></div>
          <div class="grow"><span>Дней осталось</span><span>${opDaysLeft}</span></div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="ct">По моделям</div>
      ${modelShare.length ? modelShare.map(m=>{
        const amt=Math.round(m.amount||0);
        const pctL=Math.round((m.pct||0)*100);
        const typeLines=(m.kinds||[]).map(k=>`<div style="display:flex;justify-content:space-between;font-size:10px;color:var(--hint);padding:2px 0"><span>${escapeHtml(k.label)}</span><span>${fmtA(Math.round(k.amount))} · ${k.pct}%</span></div>`).join("");
        return `<div style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
            <span>${escapeHtml(m.name)}</span>
            <span style="font-weight:700">${fmtA(amt)} <span style="color:var(--hint);font-weight:400">(${pctL}%)</span></span>
          </div>
          <div style="height:5px;background:var(--wa-80);border-radius:3px;overflow:hidden;margin-bottom:4px">
            <div style="height:100%;width:${Math.max(4,pctL)}%;background:${m.color||'var(--btn)'};border-radius:3px"></div>
          </div>
          ${typeLines}
        </div>`;
      }).join("") : `<div style="font-size:12px;color:var(--hint)">Нет данных</div>`}
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <div class="ct" style="margin-bottom:0;text-transform:uppercase;font-size:11px;color:var(--hint);letter-spacing:.4px">По дням</div>
        <div style="font-size:11px;color:var(--hint)">Дней осталось <b style="color:var(--text)">${opDaysLeft}</b></div>
      </div>
      <div style="position:relative;height:150px;width:100%;overflow:hidden"><canvas id="op-chart"></canvas></div>
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <div class="ct" style="margin-bottom:0">KPI выполнение</div>
        ${kpiPack.hasGoal ? `<span style="font-size:12px;font-weight:900;color:var(--green)">${kpiPack.totalDone}/${kpiPack.totalTarget}</span>` : ""}
      </div>
      ${kpiPack.hasGoal ? kpiBreakdown.map(k=>{
        const maxDots=Math.max(k.target,k.done,1);
        const dots=Array.from({length:maxDots},(_,i)=>
          `<span style="width:13px;height:13px;border-radius:50%;display:inline-block;flex-shrink:0;background:${i<k.done?k.color:(window.OfUiDesign?OfUiDesign.ink(.1):"rgba(255,255,255,.1)")}"></span>`
        ).join("");
        return `<div style="display:flex;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--wa-50)">
          <span style="background:${k.color}22;color:${k.color};font-size:11px;padding:3px 8px;border-radius:6px;min-width:72px;text-align:center;font-weight:600;flex-shrink:0">${k.type}</span>
          <div style="flex:1;display:flex;gap:3px;flex-wrap:wrap">${dots}</div>
          <div style="font-size:12px;font-weight:700;color:${k.target>0&&k.done>=k.target?"var(--green)":"var(--hint)"};min-width:28px;text-align:right">${k.done}/${k.target}</div>
        </div>`;
      }).join("") : `<div style="font-size:12px;color:var(--hint);line-height:1.45">KPI цели не заданы.</div>${kpiAssignBtn}`}
    </div>
    ${op._uuid && typeof operatorBonusMountHtml === "function" ? operatorBonusMountHtml(op._uuid) : ""}
    </div>`;
}
function mountOpStatsCharts(){
  const vm=_opStatsVm;
  if(!vm) return;
  const { op, ctxTeam, goalInfo, opGoal, opEarned, pct }=vm;
  const draw = () => {
    if(_donutInst){_donutInst.destroy();_donutInst=null;}
    const dc2=document.getElementById("dc2");
    if(dc2 && typeof Chart !== "undefined"){
      _donutInst=new Chart(dc2,{type:"doughnut",data:{datasets:[{data:[pct,100-pct],backgroundColor:[pct>=100?"#22c55e":op.color,(window.OfUiDesign?OfUiDesign.ink(.06):"rgba(255,255,255,.06)")],borderWidth:0}]},options:{cutout:"72%",plugins:{legend:{display:false},tooltip:{enabled:false}},animation:{duration:400}}});
    }
    if(goalInfo){
      drawGoalPeriodBarChart("op-chart", buildOperatorGoalPeriodDailySeries(op, goalInfo), opEarned, {
        goalAmount: opGoal,
        daysTotal: goalInfo.daysTotal,
        periodFrom: goalInfo.from,
      });
      return;
    }
    const today=DAY_OF_MONTH;
    const dLabels=Array.from({length:today},(_,i)=>i+1);
    const dData=dLabels.map(d=>op.spark[d-1]||0);
    drawGoalPeriodBarChart("op-chart", { labels: dLabels, totals: dData }, op.earned, {
      goalAmount: opGoal,
      daysTotal: Math.max(dLabels.length, 1),
    });
  };
  const prep=[];
  if(S.isAdmin && goalInfo && typeof ensureAdminOperatorPeriodEntries === "function"){
    prep.push(ensureAdminOperatorPeriodEntries(op, goalInfo));
  }
  if(window.MiniAppChartLoader){
    prep.push(window.MiniAppChartLoader.ensureChartJs());
  }
  Promise.all(prep.map(p=>Promise.resolve(p).catch(()=>null)))
    .then(()=>setTimeout(draw, 50))
    .catch(()=>setTimeout(draw, 50));
}
function renderOpStats(){
  const el=document.getElementById("page-stats");
  if(!el) return;
  el.innerHTML=buildOpStatsHtml({ showBack:true });
  mountOpStatsCharts();
}

window.repaintTeamOperatorsMemberList = repaintTeamOperatorsMemberList;

