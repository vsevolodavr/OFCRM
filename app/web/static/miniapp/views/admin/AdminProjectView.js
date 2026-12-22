// PROJECT PAGE — SHIFTS GRID
// ═══════════════════════════════════════════════════════════════

function projectShiftsLoading(){
  const qc=window.MiniAppQueryClient;
  if(!qc) return false;
  const entry=qc.ensureEntry("shifts");
  if(entry?.inFlight || entry?.status==="loading") return true;
  if(entry?.status==="ready" || entry?.status==="error") return false;
  return true;
}

function renderProjectOnlineBlock(){
  if(projectShiftsLoading()){
    return `<div class="card" style="margin-bottom:10px">
      <div class="ct">🟢 Сейчас на смене</div>
      <div style="padding:10px 2px;display:flex;align-items:center;gap:10px;color:var(--hint);font-size:12px;font-weight:600">
        <div class="spin" style="width:16px;height:16px;border-width:2px;flex-shrink:0"></div>
        <span>Загрузка...</span>
      </div>
    </div>`;
  }
  const byTg = new Map((OPS||[]).map(o=>[String(parseInt(o.tg || 0) || 0), o]));
  const byOpId = new Map((OPS||[]).map(o=>[String(o._uuid || ""), o]));
  const activeSessions = Array.isArray(SHIFT_ACTIVE_SESSIONS) ? SHIFT_ACTIVE_SESSIONS : [];
  const online = activeSessions.length
    ? activeSessions.map(s=>{
        const tg = String(parseInt(s.telegram_id || 0) || 0);
        const opId = String(s.operator_id || "");
        return byTg.get(tg) || byOpId.get(opId) || {
          tg: parseInt(s.telegram_id || 0) || 0,
          _uuid: opId,
          name: s.operator_name || "Оператор",
          username: s.username || "",
          photo_url: s.photo_url || "",
          color: s.avatar_color || "#2563eb",
        };
      })
    : OPS.filter(o=>o.online);
  if(!online.length) return "";
  return `<div class="card" style="margin-bottom:10px">
    <div class="ct">🟢 Сейчас на смене</div>
    ${online.map(o=>`<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--wa-50)">
      ${personAva(o, 24)}
      <div style="flex:1;font-weight:600;font-size:13px">${o.name}</div>
      <span class="online-dot"></span>
      <span style="font-size:11px;color:var(--green)">онлайн</span>
    </div>`).join("")}
  </div>`;
}

function ensureProjectShiftsLoaded(){
  if(!window.MiniAppQueryClient?.isFresh?.("shifts", 20000) && !projectShiftsLoading()){
    void (typeof loadShiftsDomain === "function" ? loadShiftsDomain(false) : loadShifts())
      .then(()=>{ if(S.page==="project" && S.projTab==="shifts") renderProject(); })
      .catch(()=>null);
  }
}

function renderProject(){
  const el=document.getElementById("page-project");
  const projectVm = typeof getProjectScreenVm === "function" ? getProjectScreenVm() : window.MiniAppStore?.getScreenVm?.("project");
  if(!projectVm){
    if(el) el.innerHTML = `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка проекта...</div></div>`;
    const loadProject = typeof ensureScreenLoaded === "function"
      ? ()=>ensureScreenLoaded("project", { tries: 4, delayMs: 1200 })
      : (typeof loadScreenData === "function" ? ()=>loadScreenData("project", { force: true, keepStale: true }) : null);
    if(loadProject){
      loadProject()
        .then(()=>renderProject())
        .catch(()=>setTimeout(()=>{ if(S.page==="project") renderProject(); }, 2000));
    }
    return;
  }
  // Управление: two tabs, "Журнал" and "Команда"; inside Команда: Операторы | Модели | Роли.
  if(S.managementTab==="models"){ S.managementTab="people"; S.projectPeopleTab="models"; }
  if(!["journal","people"].includes(S.managementTab)) S.managementTab="journal";
  const managementTab=S.managementTab;
  const t=managementTab==="people" ? (S.projectPeopleTab==="models" ? "mods" : "ops") : (S.managementSubtab==="shifts" ? "shifts" : "journal");
  const days=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const todayDow=(new Date().getDay()+6)%7; // 0=Пн
  const shiftPendingTotal=(SHIFT_SUBMISSIONS||[]).filter(s=>(s.status||"")==="submitted").length;

  const tabs=`<div class="tabs management-tabs">
    <button class="tab ${managementTab==="journal"&&t!=="shifts"?"active":""}" onclick="setManagementTab('journal')">Журнал</button>
    <button class="tab ${managementTab==="people"?"active":""}" onclick="setManagementTab('people')">Команда</button>
  </div>`;

  if(managementTab==="journal" && t==="journal"){
    // Item 27: the teamlead is also an operator — same account, operator screens one tap away.
    const leadOpBar = "";  // operator pages are in the bottom menu ("Доход", "Профиль")
    el.innerHTML=tabs+leadOpBar+`<div id="management-journal"></div>
      <button class="addbtn management-shifts-link" onclick="setManagementShifts();renderProject()">Смены${shiftPendingTotal?` · ${shiftPendingTotal}`:""}</button>
      <button class="addbtn management-shifts-link" onclick="openFixationsPage()">Закрепы</button>
      ${S.isAdmin ? `<button class="addbtn management-shifts-link" onclick="openSettingsLogPage()">Лог изменений</button>` : ""}`;
    if(typeof renderProfile==="function") renderProfile("management-journal");
    schedulePersist();
    return;
  }


  if(t==="shifts"){
    ensureProjectShiftsLoaded();
    const offset=Math.max(-3,Math.min(3,S.shiftWeekOffset||0));
    S.shiftWeekOffset=offset;
    // Вычисляем начало текущей недели (понедельник)
    const today=new Date();
    const curMon=new Date(today);
    curMon.setDate(today.getDate()-((today.getDay()+6)%7)+offset*7);

    // 3 недели: [0..20] — 3 строки по 7 дней
    const weekStart=new Date(curMon);
    const dates=Array.from({length:7},(_,i)=>{
      const d=new Date(weekStart);
      d.setDate(weekStart.getDate()+i);
      return d;
    });

    const dayNames=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
    const week=dates;
    const isToday=(d)=>d.getDate()===today.getDate()&&d.getMonth()===today.getMonth()&&d.getFullYear()===today.getFullYear();

    // Approved shifts are rendered from DB assignments, not from stale UI state.
    function opHasShift(op, date){
      const key=getShiftKey(date);
      const opId=String(op?._uuid||"");
      const tg=String(op?.tg||"");
      return (SHIFT_ASSIGNMENTS||[]).some(a=>{
        if((a.status||"")!=="approved") return false;
        if(String(a.shift_date||"").slice(0,10)!==key) return false;
        return String(a.operator_id||"")===opId || String(a.telegram_id||"")===tg;
      });
    }
    // Был ли реально открыт shift_session оператором за этот день?
    function opWorkedOnDate(op, date){
      const key=getShiftKey(date);
      const opId=String(op?._uuid||"");
      return (SHIFT_WORKED_DATES||[]).some(w=>
        String(w.operator_id||"")===opId && String(w.shift_date||"").slice(0,10)===key
      );
    }
    // Статус ячейки: approved + прошедший день + не было session = "missed"
    const _today=new Date(); _today.setHours(0,0,0,0);
    function opCellStatus(op, date){
      const has=opHasShift(op,date);
      if(!has) return "none";
      const d=new Date(date); d.setHours(0,0,0,0);
      const past=d < _today;
      const worked=opWorkedOnDate(op,date);
      if(worked) return "worked";
      if(past) return "missed";
      return "planned";
    }

    // Заголовок недели
    function weekLabel(week){
      const a=week[0], b=week[6];
      const fmt=(d)=>`${d.getDate()} ${d.toLocaleString("ru",{month:"short"})}`;
      return `${fmt(a)} - ${fmt(b)}`;
    }

    const calHTML=`
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
        <button onclick="if((S.shiftWeekOffset||0)>-3){S.shiftWeekOffset=(S.shiftWeekOffset||0)-1;renderProject()}" ${offset<=-3?'disabled style="background:var(--wa-30);border:1.5px solid var(--wa-80);color:var(--wa-240);width:40px;height:40px;border-radius:12px;cursor:default;font-size:20px;display:flex;align-items:center;justify-content:center;flex-shrink:0"':'style="background:var(--sec);border:1.5px solid var(--wa-120);color:var(--text);width:40px;height:40px;border-radius:12px;cursor:pointer;font-size:20px;display:flex;align-items:center;justify-content:center;flex-shrink:0"'}>‹</button>
        <div style="text-align:center">
          <div style="font-size:13px;font-weight:700">${weekLabel(week)}</div>
          <div style="font-size:11px;color:var(--hint);margin-top:2px">1 неделя · вперед и назад на 3 недели</div>
        </div>
        <button onclick="if((S.shiftWeekOffset||0)<3){S.shiftWeekOffset=(S.shiftWeekOffset||0)+1;renderProject()}" ${offset>=3?'disabled style="background:var(--wa-30);border:1.5px solid var(--wa-80);color:var(--wa-240);width:40px;height:40px;border-radius:12px;cursor:default;font-size:20px;display:flex;align-items:center;justify-content:center;flex-shrink:0"':'style="background:var(--sec);border:1.5px solid var(--wa-120);color:var(--text);width:40px;height:40px;border-radius:12px;cursor:pointer;font-size:20px;display:flex;align-items:center;justify-content:center;flex-shrink:0"'}>›</button>
      </div>
      ${offset!==0?`<button onclick="S.shiftWeekOffset=0;renderProject()" style="width:100%;margin-bottom:10px;background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.3);color:var(--blue);border-radius:8px;padding:6px;font-size:12px;font-weight:600;cursor:pointer">↩ К текущей неделе</button>`:""}
      <div style="margin-bottom:14px">
        <div style="overflow-x:hidden">
          <table style="width:100%;border-collapse:separate;border-spacing:2px;table-layout:fixed">
            <thead>
              <tr>
                <td style="width:58px;font-size:9px;color:var(--hint)"></td>
                ${week.map(d=>`<td style="text-align:center;padding:3px 1px">
                  <div style="font-size:9px;color:var(--hint);font-weight:600">${dayNames[(d.getDay()+6)%7]}</div>
                  <div style="font-size:11px;font-weight:700;color:${isToday(d)?"var(--blue)":"var(--text)"};margin-top:1px">${d.getDate()}</div>
                </td>`).join("")}
              </tr>
            </thead>
            <tbody>
              ${OPS.map(op=>`<tr>
                <td style="padding:2px 4px 2px 0">
                  <div style="display:flex;align-items:center;gap:4px">
                    ${opAva(op,16)}
                    <span style="font-size:9px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:36px">${op.name.replace("@","")}</span>
                  </div>
                </td>
                ${week.map(d=>{
                  const status=opCellStatus(op,d);
                  const tod=isToday(d);
                  let bg, border, marker, color;
                  if(status==="worked"){
                    bg="rgba(34,197,94,.32)"; border="rgba(34,197,94,.7)"; marker="✓"; color="#fff";
                  } else if(status==="missed"){
                    bg="rgba(248,113,113,.22)"; border="rgba(248,113,113,.65)"; marker="✕"; color="#fca5a5";
                  } else if(status==="planned"){
                    bg=op.color+"55"; border=op.color+"99"; marker="✓"; color="#fff";
                  } else {
                    bg=(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)"); border="transparent"; marker=""; color=(window.OfUiDesign?OfUiDesign.ink(.2):"rgba(255,255,255,.2)");
                  }
                  if(tod) border="var(--blue)";
                  return `<td style="padding:2px 1px;text-align:center" title="${status==='missed'?'пропущена':status==='worked'?'отработана':status==='planned'?'запланирована':''}">
                    <div style="width:100%;aspect-ratio:1;border-radius:6px;background:${bg};border:1px solid ${border};display:flex;align-items:center;justify-content:center;font-size:8px;font-weight:800;color:${color}">${marker}</div>
                  </td>`;
                }).join("")}
              </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:10px;color:var(--hint);margin-top:6px;padding:6px 8px;background:var(--wa-30);border-radius:8px">
        <span style="display:flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:3px;background:rgba(34,197,94,.32);border:1px solid rgba(34,197,94,.7)"></span>отработана</span>
        <span style="display:flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:3px;background:var(--wa-60);border:1px solid var(--wa-200)"></span>запланирована</span>
        <span style="display:flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:3px;background:rgba(248,113,113,.22);border:1px solid rgba(248,113,113,.65)"></span>пропущена</span>
      </div>`;

    // ── Панель уведомлений: заявки операторов ──
    const notifWeek=week;
    const weekStartKey=getShiftKey(week[0]);
    const weekEndKey=getShiftKey(week[6]);
    const weekSubmissions=(SHIFT_SUBMISSIONS||[]).filter(s=>
      String(s.period_end||"").slice(0,10) >= weekStartKey && String(s.period_start||"").slice(0,10) <= weekEndKey
    );
    const pendingSubs=(SHIFT_SUBMISSIONS||[]).filter(s=>(s.status||"")==="submitted");
    const approvedSubs=weekSubmissions.filter(s=>(s.status||"")==="approved");

    function opNotifRow(sub, approved){
      const op=OPS.find(o=>String(o._uuid)===String(sub.operator_id)) || {tg:sub.telegram_id,name:sub.operator_name,color:"#2563eb"};
      const subDates = Array.isArray(sub.payload_json?.dates) ? sub.payload_json.dates : [];
      const squares = subDates.length
        ? subDates.map(ds=>{
            const d=new Date(String(ds).slice(0,10)+"T00:00:00");
            const label=Number.isNaN(d.getTime()) ? String(ds).slice(5) : `${dayNames[(d.getDay()+6)%7]} ${d.getDate()}`;
            return `<div title="${ds}" style="min-width:34px;height:24px;border-radius:7px;background:${approved?"rgba(74,222,128,.20)":"rgba(37,99,235,.20)"};border:1px solid ${approved?"rgba(74,222,128,.45)":"rgba(37,99,235,.42)"};display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;line-height:1;color:${approved?"var(--green)":"var(--blue)"};flex:0 0 auto">${label}</div>`;
          }).join("")
        : notifWeek.map((d,i)=>{
            const sel=opHasShift(op,d);
            return `<div title="${dayNames[i]} ${d.getDate()}" style="width:22px;height:22px;border-radius:6px;background:${sel?(approved?"rgba(74,222,128,.26)":"rgba(37,99,235,.28)"):(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")};border:1px solid ${sel?(approved?"rgba(74,222,128,.5)":"rgba(37,99,235,.45)"):(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)")};display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:${sel?"800":"600"};line-height:1;color:${sel?(approved?"var(--green)":"var(--blue)"):"rgba(255,255,255,.34)"};flex:0 0 auto">${d.getDate()}</div>`;
          }).join("");
      const periodLine = `${String(sub.period_start||"").slice(0,10)} - ${String(sub.period_end||"").slice(0,10)}`;
      return `<div style="background:${approved?"rgba(74,222,128,.05)":"rgba(37,99,235,.06)"};border:1px solid ${approved?"rgba(74,222,128,.2)":"rgba(37,99,235,.2)"};border-radius:12px;padding:8px 10px;margin-bottom:6px">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
          ${opAva(op,20)}
          <span style="font-size:12px;font-weight:600;flex:1">${op.name}<span style="display:block;font-size:10px;color:var(--hint);font-weight:600;margin-top:1px">${periodLine}</span></span>
          ${approved
            ?`<div style="display:flex;gap:6px">
                <button style="background:rgba(74,222,128,.15);border:1px solid rgba(74,222,128,.35);color:var(--green);border-radius:8px;padding:3px 8px;font-size:10px;font-weight:700;cursor:default">✓ Утверждено</button>
              </div>`
            : S.adminCanApprove===false
            ?`<div style="display:flex;gap:6px">
                <button style="background:var(--wa-60);border:1px solid var(--wa-100);color:var(--hint);border-radius:8px;padding:4px 10px;font-size:11px;font-weight:700;cursor:default">без апрува</button>
              </div>`
            :`<div style="display:flex;gap:6px">
                <button onclick="approveShiftSubmission('${sub.id}')" style="background:rgba(74,222,128,.2);border:1.5px solid rgba(74,222,128,.45);color:var(--green);border-radius:8px;padding:4px 10px;font-size:11px;font-weight:700;cursor:pointer">✓ Утвердить</button>
                <button onclick="rejectShiftSubmission('${sub.id}')" style="background:rgba(248,113,113,.14);border:1px solid rgba(248,113,113,.32);color:var(--red);border-radius:8px;padding:4px 9px;font-size:11px;font-weight:700;cursor:pointer">Ч</button>
              </div>`}
        </div>
        <div style="display:flex;gap:4px;flex-wrap:wrap">${squares}</div>
      </div>`;
    }

    const notifHTML=`<div style="margin-top:14px">
      <div style="font-size:11px;font-weight:700;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px">📬 Заявки на смены</div>
      ${pendingSubs.length?`<div style="font-size:11px;color:var(--orange);font-weight:600;margin-bottom:6px">⏳ Ожидают утверждения (${pendingSubs.length})</div>${pendingSubs.map(s=>opNotifRow(s,false)).join("")}`:""}
      ${approvedSubs.length?`<div style="font-size:11px;color:var(--green);font-weight:600;margin-bottom:6px;margin-top:${pendingSubs.length?10:0}px">✓ Утверждено (${approvedSubs.length})</div>${approvedSubs.map(s=>opNotifRow(s,true)).join("")}`:""}
      ${(!pendingSubs.length&&!approvedSubs.length)?`<div class="empty" style="padding:18px 10px">Заявок пока нет</div>`:""}
    </div>`;

    const onlineBlock=renderProjectOnlineBlock();

    el.innerHTML=tabs+(t==="shifts"?`<button class="addbtn management-back-link" onclick="setManagementTab('journal')">← Вернуться в журнал</button>`:"")+onlineBlock+notifHTML;
    schedulePersist();
  }

  else if(t==="ops"){
    const canManageLeads = canManageAdmins();
    let peopleTab = S.projectPeopleTab || "operators";
    if(!["operators","admins"].includes(peopleTab)) peopleTab = "operators";
    if(!canManageLeads && peopleTab === "admins") peopleTab = "operators";
    S.projectPeopleTab = peopleTab;
    if(canManageLeads && peopleTab === "admins" && !ADMINS.length && !S.__managementAdminsLoading && typeof loadPeopleDomain === "function"){
      S.__managementAdminsLoading = true;
      loadPeopleDomain(true).then(()=>{
        if(S.page==="project" && S.managementTab==="people" && S.projectPeopleTab==="admins") renderProject();
      }).catch(()=>null).finally(()=>{ S.__managementAdminsLoading = false; });
    }
    const peopleTabs = managementPeopleTabsHtml(peopleTab);
    const cards=peopleTab==="operators" ? OPS.map(op=>{
      const dur=workDuration(op.joined);
      const dispName = op.name || op.tg_contact || "Оператор";
      const normName = (op.name || "").trim().replace(/^@/, "").toLowerCase();
      const normUser = (op.tg_contact || "").trim().replace(/^@/, "").toLowerCase();
      const hasRealName = !!(op.name && normName && normName !== normUser);
      const subLine  = op.tg_contact && hasRealName
        ? `<div style="font-size:11px;color:var(--blue);margin-top:1px">${op.tg_contact}</div>`
        : (op.tg ? `<div style="font-size:11px;color:var(--hint);margin-top:1px">ID: ${op.tg}</div>` : "");
      return `<div style="background:var(--sec);border-radius:14px;padding:10px;margin-bottom:7px">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:7px;min-height:36px">
          ${opAva(op,34)}
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${dispName}</div>
            ${subLine ? subLine.replace('font-size:11px','font-size:10px') : ""}
          </div>
          <div style="display:flex;gap:6px">
            <button class="pbtn blue" onclick="openOpStats(${op.tg});goPage('stats')" title="Статистика">📊</button>
            <button class="pbtn red" onclick="showDeleteOperatorSheet(${escapeHtml(jsArg(op._uuid))})" title="Удалить оператора">🗑</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:7px">
          <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px;min-height:50px">
            <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">⏱ В КОМАНДЕ</div>
            <div style="font-size:11px;font-weight:600;color:var(--text);line-height:1.3">${dur||"-"}</div>
          </div>
          <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px;min-height:50px">
            <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">💰 ВСЕГО ВНЕСЕНО</div>
            <div style="font-size:12px;font-weight:700;color:var(--green)">${fmtA(op.alltime_earned||0)}</div>
          </div>
        </div>
        <button onclick="showOpProfileSheet(${op.tg})" style="width:100%;height:32px;background:rgba(37,99,235,.12);border:1.5px solid rgba(37,99,235,.3);color:var(--blue);border-radius:9px;padding:6px;font-size:11px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>
          Профиль
        </button>
      </div>`;
    }).join("") : "";
    const adminsSection = peopleTab==="admins" ? `<div style="margin:4px 0 8px;font-size:11px;font-weight:700;color:var(--hint);text-transform:uppercase;letter-spacing:.5px">Тимлиды</div>
      ${(ADMINS.length ? ADMINS : []).map(a=>{
        const usernameLine = a.username ? `@${a.username}` : "username не задан";
        const isOwner = a.is_owner === true;
        const canEditThisAdmin = isCurrentOwner() || !isOwner;
        const notifyOn = a.notifications_enabled !== false;
        const approveOn = a.can_approve !== false;
        const manageAdminsOn = a.can_manage_admins !== false;
        const managePayrollOn = a.can_manage_payroll !== false;
        const viewOtherTeamsOn = a.can_view_other_teams !== false;
        const viewAnalyticsOn = a.can_view_analytics !== false;
        const deleteIncomeOn = a.can_delete_income === true;
        const accessLines = [
          `Уведомления: ${notifyOn ? "включены" : "выключены"}`,
          `Апрув оплат: ${approveOn ? "включен" : "выключен"}`,
          `Удаление доходов и расходов: ${deleteIncomeOn ? "включено" : "выключено"}`,
          `Управление тимлидами: ${manageAdminsOn ? "включено" : "выключено"}`,
          `Зарплаты: ${managePayrollOn ? "включены" : "выключены"}`,
          `Просмотр чужих команд: ${viewOtherTeamsOn ? "включен" : "выключен"}`,
          `Аналитика: ${viewAnalyticsOn ? "включена" : "выключена"}`,
        ].map(line=>`<div style="font-size:11px;color:var(--hint);line-height:1.4">${line}</div>`).join("");
        return `<div style="background:var(--sec);border-radius:14px;padding:10px;margin-bottom:7px">
          <div class="admin-card-head">
            <div class="admin-card-id">
              ${adminAva(a,34)}
              <div class="admin-card-id-text">
                <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${a.name || (isOwner ? "Owner" : "Тимлид")}${isOwner ? `<span style="margin-left:6px;font-size:9px;font-weight:900;color:var(--c-22c55e,#22c55e);background:rgba(34,197,94,.14);border:1px solid rgba(34,197,94,.35);padding:2px 6px;border-radius:999px;vertical-align:middle">OWNER</span>` : ""}</div>
                <div style="font-size:10px;color:var(--blue);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${usernameLine}</div>
                <div style="font-size:10px;color:var(--hint);margin-top:1px">ID: ${a.tg || "?"}</div>
              </div>
            </div>
            ${canEditThisAdmin ? `<div class="admin-perm-actions"><button class="pbtn ${notifyOn?"green":"red"}" onclick="toggleAdminSetting('${a._uuid}','notifications_enabled',${notifyOn?0:1})" title="Уведомления">🔔</button>
            <button class="pbtn ${approveOn?"green":"red"}" onclick="toggleAdminSetting('${a._uuid}','can_approve',${approveOn?0:1})" title="Апрув оплат">✓</button>
            <button class="pbtn ${manageAdminsOn?"green":"red"}" onclick="toggleAdminSetting('${a._uuid}','can_manage_admins',${manageAdminsOn?0:1})" title="Управление тимлидами">TL</button>
            <button class="pbtn ${managePayrollOn?"green":"red"}" onclick="toggleAdminSetting('${a._uuid}','can_manage_payroll',${managePayrollOn?0:1})" title="Доступ к зарплатам">$</button>
            <button class="pbtn ${viewOtherTeamsOn?"green":"red"}" onclick="toggleAdminSetting('${a._uuid}','can_view_other_teams',${viewOtherTeamsOn?0:1})" title="Просмотр чужих команд">👁</button>
            <button class="pbtn ${viewAnalyticsOn?"green":"red"}" onclick="toggleAdminSetting('${a._uuid}','can_view_analytics',${viewAnalyticsOn?0:1})" title="Доступ к аналитике">📈</button>
            <button class="pbtn ${deleteIncomeOn?"green":"red"}" onclick="toggleAdminSetting('${a._uuid}','can_delete_income',${deleteIncomeOn?0:1})" title="Удаление доходов и расходов">🗑</button>
            <button class="pbtn red" onclick="showRemoveAdminSheet('${a._uuid}','${(a.name||'Тимлид').replace(/'/g,'&#39;')}')" title="Убрать тимлида">✕</button></div>` : ""}
          </div>
          <div style="background:var(--wa-50);border-radius:9px;padding:9px 10px;margin-bottom:7px">
            <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px">Доступы</div>
            <div style="font-size:11px;font-weight:700;color:var(--text);margin-bottom:6px">${isOwner ? "owner" : "teamlead"}</div>
            ${accessLines}
          </div>
          ${typeof adminRoleRowHtml === "function" ? adminRoleRowHtml(a, canEditThisAdmin) : ""}
          ${canEditThisAdmin ? `<label class="lead-op-toggle" style="display:flex;align-items:center;gap:9px;background:var(--wa-50);border-radius:9px;padding:9px 10px;margin-bottom:7px;cursor:pointer">
            <input type="checkbox" ${a.lead_operator_id?"checked":""} onchange="toggleLeadOperator('${a._uuid}', this.checked, this)" style="width:18px;height:18px;accent-color:var(--orange)">
            <span style="flex:1;min-width:0"><span style="display:block;font-size:12px;font-weight:700;color:var(--text)">Сделать оператором</span>
            <span style="display:block;font-size:10px;color:var(--hint);line-height:1.35">Внесение дохода и профиль оператора в том же аккаунте</span></span>
          </label>` : (a.lead_operator_id ? `<div style="font-size:11px;color:var(--hint);margin:0 2px 7px">Также оператор</div>` : "")}
          <button onclick="showAdminProfileSheet('${a._uuid}')" style="width:100%;height:32px;background:rgba(37,99,235,.12);border:1.5px solid rgba(37,99,235,.3);color:var(--blue);border-radius:9px;padding:6px;font-size:11px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>
            Профиль
          </button>
        </div>`;
      }).join("") || `<div style="background:var(--sec);border-radius:var(--r);padding:12px;color:var(--hint);font-size:12px">Тимлидов пока нет.</div>`}
      <button class="addbtn" onclick="showAddAdminSheet()">+ Добавить тимлида</button>` : "";
    const opsGrid = cards ? `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">${cards}</div>` : "";
    const operatorActions = `<button class="addbtn" onclick="showAddOpToDBSheet()">+ Добавить оператора в базу</button><button class="addbtn" onclick="showDeletedOperatorsSheet()" style="margin-top:8px;background:rgba(248,113,113,.12);border-color:rgba(248,113,113,.28);color:var(--c-fca5a5,#fca5a5)">Удаленные</button>`;
    // Item 27: Роли = «Список ролей», teamleads (each may hold a role), people without login.
    if(peopleTab==="admins" && typeof ensureRolesLoaded === "function"){
      ensureRolesLoaded(()=>{ if(S.page==="project" && S.managementTab==="people" && S.projectPeopleTab==="admins") renderProject(); });
    }
    const rolesTop = peopleTab==="admins" && typeof rolesTopButtonHtml === "function" ? rolesTopButtonHtml() : "";
    const rolePeople = peopleTab==="admins" && typeof rolePeopleSectionHtml === "function" ? rolePeopleSectionHtml() : "";
    el.innerHTML=tabs+peopleTabs+(peopleTab==="admins"?rolesTop+adminsSection+rolePeople:opsGrid+operatorActions);
    schedulePersist();
  }

  else if(t==="mods"){
    // Item 17: a group is the model (person) with its pages; pages without a group are listed on their own.
    const groups = (typeof modelGroupsList === "function" ? modelGroupsList() : []);
    const groupIds = new Set(groups.map(g=>String(g.id)));
    const loose = sortModelsByActiveThenName(MODELS).filter(m=>!m.groupId || !groupIds.has(String(m.groupId)));
    const groupCards = groups.map(g=>modelGroupCardHtml(g)).join("");
    const looseCards = loose.map(m=>modelPageCardHtml(m)).join("");
    const intro = S.isAdmin ? `<div class="mg-actions">
        <button class="addbtn" onclick="showModelGroupSheet('')">+ Объединить страницы в модель</button>
        <button class="addbtn" onclick="showAddModelSheet()">+ Добавить страницу</button>
      </div>` : "";
    el.innerHTML=tabs+managementPeopleTabsHtml("models")+intro
      +(groupCards ? `<div class="mg-section-title">Модели · ${groups.length}</div>${groupCards}` : "")
      +(looseCards ? `<div class="mg-section-title">${groupCards ? "Страницы без модели" : "Модели"} · ${loose.length}</div>${looseCards}` : "")
      +(S.isAdmin ? "" : `<button class="addbtn" onclick="showAddModelSheet()">+ Добавить модель</button>`);
    schedulePersist();
    if(S.isAdmin && typeof loadModelGroupsFull === "function" && !modelPagePercentsKnown() && !S.__mgPctLoading){
      S.__mgPctLoading = true;
      loadModelGroupsFull().then(()=>{ S.__mgPctLoading = false; if(S.page==="project" && S.managementTab==="people" && S.projectPeopleTab==="models") renderProject(); });
    }
  }
}
const OPERATOR_COLOR_POOL=["#6366f1","#ec4899","#f59e0b","#10b981","#8b5cf6","#06b6d4","#f97316","#84cc16","#a855f7","#0ea5e9"];

function openDeletedOperatorJournal(operatorId){
  const J = window.JournalFilterSheets;
  S.adminJournalOperatorFilter = String(operatorId || "");
  S.adminJournalKind = "all";
  S.adminJournalMode = "month";
  S.adminJournalAnchor = __TODAY_ISO;
  S.adminJournalRangeFrom = "";
  S.adminJournalRangeTo = "";
  S.adminJournalModelFilter = "";
  S.adminJournalCalMonth = (new Date()).getMonth();
  S.adminJournalCalYear = (new Date()).getFullYear();
  if(J){
    S.adminJournalFilters = J.createJournalFilterState();
    if(operatorId) S.adminJournalFilters.operators.add(String(operatorId));
  }
  if(typeof openAdminJournal === "function") openAdminJournal("all", { preserveRange: true });
  else renderAdminJournal();
}

async function showDeletedOperatorsSheet(){
  openJournalSubpage("deleted-operators", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">Удаленные операторы</div>
      </div>
      <div style="font-size:11px;color:var(--hint)">Деактивированные операторы остаются в доходах, командах и выплатах.</div>
    </div>
    <div class="journal-list" id="deleted-operators-list"><div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div></div>
  </div>`);
  try{
    const items = await loadDeletedOperators();
    const html = items.length ? items.map(op=>{
      const pending = Number(op.pending_total || 0);
      const subLine = op.tg_contact
        ? `<div style="font-size:10px;color:var(--blue);margin-top:1px">${escapeHtml(op.tg_contact)}</div>`
        : (op.tg ? `<div style="font-size:10px;color:var(--hint);margin-top:1px">ID: ${op.tg}</div>` : "");
      return `<div style="background:var(--sec);border-radius:14px;padding:11px 11px 12px;margin-bottom:9px;border:1px solid rgba(248,113,113,.14)">
        <div style="display:flex;align-items:center;gap:9px;margin-bottom:8px">
          ${opAva(op,34)}
          <div style="flex:1;min-width:0">
            <div style="font-weight:800;font-size:13px;display:flex;align-items:center;gap:7px;flex-wrap:wrap">${escapeHtml(op.name)}<span style="font-size:9px;font-weight:900;color:var(--c-fca5a5,#fca5a5);background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.24);padding:2px 7px;border-radius:999px">УВОЛЕН</span></div>
            ${subLine}
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:7px">
          <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Добавлен</div><div style="font-size:11px;font-weight:700;color:var(--text)">${op.joined || "-"}</div></div>
          <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Удален</div><div style="font-size:11px;font-weight:700;color:var(--c-fca5a5,#fca5a5)">${op.removed || "-"}</div></div>
          <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Проработал</div><div style="font-size:11px;font-weight:700;color:var(--text)">${op.days_worked || 0} дн.</div></div>
          <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Заработано</div><div style="font-size:12px;font-weight:800;color:var(--green)">${fmtA(op.alltime_earned || 0)}</div></div>
          <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Выплачено</div><div style="font-size:12px;font-weight:800;color:var(--green)">${fmtA(op.paid_total || 0)}</div></div>
          <div style="background:var(--wa-50);border-radius:9px;padding:7px 9px"><div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">Ожидает</div><div style="font-size:12px;font-weight:800;color:${pending>0?'var(--red)':'var(--text)'}">${fmtA(pending)}</div></div>
        </div>
        <div style="display:grid;grid-template-columns:${pending>0?'1fr 1fr':'1fr'};gap:8px">
          ${pending>0?`<button onclick="showDeletedOperatorPayHistory('${op._uuid}')" style="height:34px;background:rgba(245,158,11,.15);border:1px solid rgba(245,158,11,.28);color:var(--orange);border-radius:10px;padding:6px 10px;font-size:11px;font-weight:800;cursor:pointer">К выплатам${op.pending_count?` (${op.pending_count})`:""}</button>`:""}
          <button onclick="openDeletedOperatorJournal('${op._uuid}')" style="height:34px;background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.28);color:var(--blue);border-radius:10px;padding:6px 10px;font-size:11px;font-weight:800;cursor:pointer">Журнал</button>
        </div>
      </div>`;
    }).join("") : `<div class="empty"><div class="empty-icon">×</div><div>Удаленных операторов пока нет</div></div>`;
    const el = document.getElementById("deleted-operators-list");
    if(el) el.innerHTML = html;
  }catch(_e){
    const el = document.getElementById("deleted-operators-list");
    if(el) el.innerHTML = `<div style="font-size:12px;color:var(--red);padding:10px 0">Не удалось загрузить список удаленных операторов</div>`;
  }
}

async function showDeletedOperatorPayHistory(operatorId){
  const op = (DELETED_OPS || []).find(x=>String(x._uuid)===String(operatorId));
  if(!op?._uuid) return;
  let payouts=[];
  try{
    const r=await PayrollApi.operatorHistory(op._uuid);
    const d=await r.json().catch(()=>({}));
    if(r.ok && d.ok) payouts=d.payouts||[];
  }catch(_e){}
  const filter=S.payoutFilter||"pending";
  const visible=payouts.filter(p=>filter==="all" || (p.status||"pending")===filter);
  const rows = payouts.length
    ? visible.map(p=>{
      const paid=(p.status||"pending")==="paid";
      const period=p.period_label || `${p.period_from?new Date(p.period_from).toLocaleDateString("ru-RU"):"-"} - ${p.period_to?new Date(p.period_to).toLocaleDateString("ru-RU"):"-"}`;
      return `<div style="background:var(--wa-35);border:1px solid var(--wa-80);border-radius:12px;padding:10px 11px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
          <div>
            <div style="color:var(--text);font-size:13px;font-weight:900">${period}</div>
            <div style="color:var(--hint);font-size:10px;margin-top:3px">Внесено ${fmtA(p.revenue_amount||0)} · расчет по процентам моделей</div>
          </div>
          <div style="font-weight:900;color:${paid?"var(--green)":"var(--red)"}">${fmtA(p.total_amount||0)}</div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
          <span style="font-size:10px;font-weight:800;color:${paid?"var(--green)":"var(--orange)"};background:${paid?"rgba(74,222,128,.12)":"rgba(245,158,11,.12)"};border:1px solid ${paid?"rgba(74,222,128,.24)":"rgba(245,158,11,.24)"};padding:4px 8px;border-radius:999px">${paid?"Выплачено":"Ожидает"}</span>
          <button onclick="markDeletedOperatorPaid('${op._uuid}','${String(p.id||"").replace(/'/g,"\\'")}')" ${paid?"disabled":""} style="background:${paid?"rgba(74,222,128,.14)":"rgba(245,158,11,.18)"};border:1px solid ${paid?"rgba(74,222,128,.26)":"rgba(245,158,11,.34)"};color:${paid?"var(--green)":"var(--orange)"};font-size:11px;font-weight:900;padding:7px 10px;border-radius:10px;cursor:${paid?"default":"pointer"}">${paid?"Выплачено":"Выплатить"}</button>
        </div>
      </div>`;
    }).join("")
    : `<div class="empty"><div class="empty-icon">₽</div><div>Выплат еще не было</div></div>`;
  const pendingTotal=payouts.filter(p=>(p.status||"pending")==="pending").reduce((s,p)=>s+Number(p.total_amount||0),0);
  openJournalSubpage(`deleted-pay-${operatorId}`, () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">К выплатам: ${escapeHtml(op.name)}</div>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:8px">
        ${[["pending","Ожидает"],["paid","Выплачено"],["all","Все"]].map(([id,label])=>`<button onclick="S.payoutFilter='${id}';showDeletedOperatorPayHistory('${op._uuid}')" style="flex:1;background:${filter===id?"rgba(245,158,11,.18)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1px solid ${filter===id?"rgba(245,158,11,.38)":(window.OfUiDesign?OfUiDesign.ink(.09):"rgba(255,255,255,.09)")};color:${filter===id?"var(--orange)":"var(--text)"};font-size:11px;font-weight:800;padding:8px;border-radius:10px;cursor:pointer">${label}</button>`).join("")}
      </div>
      <div style="padding-top:2px;display:flex;justify-content:space-between">
        <span style="color:var(--hint);font-size:13px">Ожидает:</span>
        <span style="font-weight:700;color:var(--red)">${fmtA(pendingTotal)}</span>
      </div>
    </div>
    <div class="journal-list">${visible.length?rows:`<div class="empty"><div class="empty-icon">₽</div><div>По фильтру записей нет</div></div>`}</div>
  </div>`, { replace: false });
}

function markDeletedOperatorPaid(operatorId, payoutId=""){
  const op=(DELETED_OPS||[]).find(x=>String(x._uuid)===String(operatorId));
  if(!op?._uuid) return;
  const owedAmount=Number(op.pending_total||0);
  if(owedAmount<=0){ toast("Уже выплачено"); return; }
  showSheet(`<h3>Подтвердить выплату</h3>
    <div style="text-align:center;padding:16px 0">
      <div style="font-size:24px;font-weight:800;color:var(--green)">${fmtA(owedAmount)}</div>
      <div style="color:var(--hint);font-size:13px;margin-top:4px">${escapeHtml(op.name)}</div>
    </div>
    <button class="sheetbtn" onclick="confirmDeletedOperatorPay('${op._uuid}','${String(payoutId).replace(/'/g,"\\'")}')">Подтвердить выплату</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function confirmDeletedOperatorPay(operatorId, payoutId=""){
  const op=(DELETED_OPS||[]).find(x=>String(x._uuid)===String(operatorId));
  if(!op?._uuid) return;
  try{
    const r=await PayrollApi.operatorPay(op._uuid, payoutId);
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      toast("Ошибка: "+(d.error==="nothing_to_pay"?"нечего выплачивать":(d.error||"выплата не сохранена")));
      return;
    }
    await loadDeletedOperators();
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    closeSheet();
    pushNotif(`Выплата ${op.name} подтверждена`, "success", "$");
    showDeletedOperatorsSheet();
  }catch(_e){
    toast("Ошибка соединения при выплате");
  }
}

function _getOperatorColorCounts(){
  const counts = new Map();
  const norm = (c)=>String(c||"").trim().toLowerCase();
  const all = [...(OPS||[]), ...(DB_OPS||[])];
  const seen = new Set();
  for(const op of all){
    const tg = op?.tg;
    if(!tg || seen.has(String(tg))) continue;
    seen.add(String(tg));
    const c = norm(op?.color || "#6366f1");
    if(c) counts.set(c, (counts.get(c)||0)+1);
  }
  return counts;
}

function showAddOpToDBSheet(){
  const colors=OPERATOR_COLOR_POOL;
  const counts = _getOperatorColorCounts();
  const firstColor = colors[0];
  const colorPickers=colors.map((c,i)=>{
    const cnt = counts.get(c.toLowerCase()) || 0;
    const badge = cnt>0
      ? `<span style="position:absolute;right:-5px;top:-7px;min-width:17px;height:17px;padding:0 4px;border-radius:999px;background:rgba(7,13,28,.94);border:1px solid rgba(255,255,255,.45);color:#fff;font-size:10px;font-weight:900;line-height:15px;text-align:center;box-shadow:0 4px 10px rgba(0,0,0,.35)">${cnt}</span>`
      : "";
    return `<button id="color-pick-${i}" onclick="selectOpColor('${c}',${i})" title="${cnt} операторов с этим цветом" style="position:relative;width:30px;height:30px;border-radius:50%;background:${c};border:2px solid ${i===0?'#fff':'transparent'};cursor:pointer;transition:border-color .15s;box-shadow:inset 0 0 0 1px var(--wa-180)">${badge}</button>`;
  }).join("");
  showSheet(`<h3>Новый оператор</h3>
    <div class="field">
      <label>Telegram ID <span style="color:var(--red)">*</span></label>
      <input type="number" id="new-op-tgid" placeholder="123456789" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
      <div style="font-size:11px;color:var(--hint);margin-top:4px">Узнать ID можно написав в боте /myid</div>
    </div>
    <div class="field">
      <label>Имя<span style="color:var(--hint);font-weight:400">: по желанию, подтянется из Telegram при входе</span></label>
      <input type="text" id="new-op-name" placeholder="Имя оператора" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div class="field">
      <label>Контакт<span style="color:var(--hint);font-weight:400">: телефон, ссылка...</span></label>
      <input type="text" id="new-op-contact" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div class="field">
      <label>Комментарий</label>
      <input type="text" id="new-op-note" placeholder="Заметка об операторе" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div class="field">
      <label>Цвет аватара<span style="color:var(--hint);font-weight:400">: цифра показывает сколько операторов уже с этим цветом</span></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px" id="color-pickers">${colorPickers}</div>
      <input type="hidden" id="new-op-color" value="${firstColor}">
    </div>
    <button class="sheetbtn" onclick="confirmAddOpToDB()">Добавить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

function selectOpColor(color, idx){
  document.getElementById("new-op-color").value=color;
  document.querySelectorAll("[id^='color-pick-']").forEach(b=>b.style.borderColor="transparent");
  document.getElementById("color-pick-"+idx).style.borderColor="#fff";
}

async function confirmAddOpToDB(){
  const tgid    = document.getElementById("new-op-tgid")?.value?.trim()||"";
  const name    = document.getElementById("new-op-name")?.value?.trim()||"";
  const contact = document.getElementById("new-op-contact")?.value?.trim()||"";
  const note    = document.getElementById("new-op-note")?.value?.trim()||"";
  const color   = document.getElementById("new-op-color")?.value||"#6366f1";
  if(!tgid){ toast("Введите Telegram ID ❗"); return; }
  try {
    const oRes = await TeamApi.createOperator({telegram_id:parseInt(tgid), display_name:name||null, avatar_color:color, other_contact:contact, note:note});
    const oData = await oRes.json();
    if(!oData.ok){ toast("Ошибка: "+humanizeApiError(oData.error, oData.message)); return; }
    closeSheet();
    // Перезагружаем список с сервера — получаем актуальные данные включая фото
    await (typeof loadPeopleDomain === "function" ? loadPeopleDomain(true) : loadRealData());
    renderProject();
    toast("Оператор добавлен ✓");
  } catch(e){ toast("Ошибка соединения"); }
}

function showAddAdminSheet(){
  if(!canManageAdmins()){ toast("No access"); return; }
  showSheet(`<h3>Новый тимлид</h3>
    <div class="field">
      <label>Telegram ID <span style="color:var(--red)">*</span></label>
      <input type="number" id="new-admin-tgid" placeholder="123456789" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div class="field">
      <label>Имя (необязательно)</label>
      <input type="text" id="new-admin-name" placeholder="Имя тимлида" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div style="font-size:11px;color:var(--hint);margin:-2px 0 10px">Username подтянется автоматически из Telegram.</div>
    <button class="sheetbtn" onclick="confirmAddAdmin()">Добавить тимлида</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function confirmAddAdmin(){
  const tgid = document.getElementById("new-admin-tgid")?.value?.trim() || "";
  const name = document.getElementById("new-admin-name")?.value?.trim() || "";
  if(!tgid){ toast("Введите Telegram ID"); return; }
  try{
    const r = await TeamApi.createAdminUser({telegram_id:parseInt(tgid), role:"admin", display_name:name || null});
    const d = await r.json();
    if(!d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
    closeSheet();
    await (typeof loadPeopleDomain === "function" ? loadPeopleDomain(true) : loadRealData());
    renderProject();
    toast(d.promoted_operator_id ? "Оператор стал тимлидом и остаётся оператором ✓" : "Тимлид добавлен ✓");
  }catch(e){ toast("Ошибка соединения"); }
}

function showRemoveAdminSheet(adminId, adminName){
  if(!canManageAdmins()){ toast("No access"); return; }
  const a = ADMINS.find(x => String(x._uuid) === String(adminId));
  if(a && a.is_owner === true && !isCurrentOwner()){ toast("Тимлиды не могут изменять owner"); return; }
  showSheet(`<h3>Убрать тимлида?</h3>
    <div style="text-align:center;padding:14px 0 18px">
      <div style="font-size:34px;margin-bottom:8px">⚠️</div>
      <div style="font-size:16px;font-weight:700">${adminName || "Тимлид"}</div>
      <div style="font-size:12px;color:var(--hint);margin-top:6px">Доступ тимлида будет отключен.</div>
    </div>
    <button class="sheetbtn" style="background:rgba(248,113,113,.2);border:1px solid rgba(248,113,113,.4);color:var(--red)" onclick="confirmRemoveAdmin('${adminId}')">Убрать тимлида</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function confirmRemoveAdmin(adminId){
  if(!adminId){ toast("Некорректный teamlead id"); return; }
  try{
    const r = await TeamApi.deleteAdminUser(adminId);
    const d = await r.json();
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
    closeSheet();
    await (typeof loadPeopleDomain === "function" ? loadPeopleDomain(true) : loadRealData());
    renderProject();
    toast("Тимлид убран ✓");
  }catch(e){ toast("Ошибка соединения"); }
}

function showAdminProfileSheet(adminId){
  const a = ADMINS.find(x => String(x._uuid) === String(adminId));
  if(!a) return;
  const isOwner = a.is_owner === true;
  const canEditThisAdmin = isCurrentOwner() || !isOwner;
  const dispName = (a.name || "").trim() || "Тимлид";
  const uname = (a.username || "").replace(/^@/, "");
  showSheet(`
    <div style="text-align:center;padding:8px 0 18px">
      <div style="margin:0 auto;width:80px">${adminAva(a,80)}</div>
      <div
        onclick="copyToClipboard(${escapeHtml(jsArg(dispName))})"
        title="Скопировать полное имя"
        style="display:inline-flex;align-items:center;gap:5px;max-width:100%;margin-top:12px;font-size:20px;font-weight:800;line-height:1.2;cursor:pointer"
      >
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis">${escapeHtml(dispName)}</span>
        <span style="font-size:12px;color:var(--hint);flex-shrink:0">⧉</span>
      </div>
    </div>
    ${uname?`<button onclick="(window.Telegram&&window.Telegram.WebApp?window.Telegram.WebApp.openTelegramLink('https://t.me/${uname}'):window.open('https://t.me/${uname}','_blank'))" style="display:flex;align-items:center;justify-content:center;gap:8px;width:100%;background:rgba(37,99,235,.18);border:1.5px solid rgba(37,99,235,.4);color:var(--blue);border-radius:12px;padding:12px;font-size:14px;font-weight:700;cursor:pointer;margin-bottom:14px;box-sizing:border-box">
      ✈️ Написать в Telegram
    </button>`:""}
    <div style="background:var(--wa-40);border-radius:14px;overflow:hidden;margin-bottom:12px">
      ${uname?`<div onclick="copyToClipboard('@${uname}')" style="display:flex;align-items:center;gap:12px;padding:13px 14px;cursor:pointer;border-bottom:1px solid var(--wa-50)">
        <span style="width:28px;text-align:center;font-size:16px;color:var(--blue);font-weight:700">@</span>
        <div style="flex:1">
          <div style="font-size:10px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:2px">Username</div>
          <div style="font-size:14px;font-weight:600;color:var(--blue)">@${uname}</div>
        </div>
        <span style="color:var(--hint);font-size:12px">скопировать</span>
      </div>`:""}
      ${a.tg?`<div onclick="copyToClipboard('${a.tg}')" style="display:flex;align-items:center;gap:12px;padding:13px 14px;cursor:pointer">
        <span style="width:28px;text-align:center;font-size:16px">🪪</span>
        <div style="flex:1">
          <div style="font-size:10px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:2px">Telegram ID</div>
          <div style="font-size:14px;font-weight:600">${a.tg}</div>
        </div>
        <span style="color:var(--hint);font-size:12px">скопировать</span>
      </div>`:""}
      ${a.contact_other?`<div onclick="copyToClipboard('${a.contact_other}')" style="display:flex;align-items:center;gap:12px;padding:13px 14px;cursor:pointer">
        <span style="width:28px;text-align:center;font-size:16px">📞</span>
        <div style="flex:1">
          <div style="font-size:10px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:2px">Телефон / контакт</div>
          <div style="font-size:14px;font-weight:600">${a.contact_other}</div>
        </div>
        <span style="color:var(--hint);font-size:12px">скопировать</span>
      </div>`:""}
    </div>
    ${a.profile_note?`<div style="background:var(--wa-40);border-radius:12px;padding:13px 14px;margin-bottom:12px">
      <div style="font-size:10px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">Комментарий</div>
      <div style="font-size:13px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word">${a.profile_note}</div>
    </div>`:""}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px">
      <div style="background:rgba(37,99,235,.08);border-radius:12px;padding:12px">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">РОЛЬ</div>
        <div style="font-size:13px;font-weight:700">${isOwner ? "owner" : "teamlead"}</div>
      </div>
      <div style="background:rgba(74,222,128,.06);border-radius:12px;padding:12px">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">СТАТУС</div>
        <div style="font-size:13px;font-weight:700;color:${(a.status||'active')==='active'?'var(--green)':'var(--hint)'}">${a.status||'active'}</div>
      </div>
    </div>
    ${canEditThisAdmin ? `<button class="sheetbtn" onclick="closeSheet();showEditAdminSheet('${a._uuid}')" style="background:rgba(37,99,235,.15);border:1px solid rgba(37,99,235,.3);color:var(--blue)">Редактировать</button>
    <button class="sheetbtn" onclick="closeSheet();showRemoveAdminSheet('${a._uuid}','${(dispName||'Тимлид').replace(/'/g,'&#39;')}')" style="background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.3);color:var(--red)">Убрать из тимлидов</button>` : ""}
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>
  `);
}

function showEditAdminSheet(adminId){
  if(!canManageAdmins()){ toast("No access"); return; }
  const a = ADMINS.find(x => String(x._uuid) === String(adminId));
  if(!a) return;
  if(a.is_owner === true && !isCurrentOwner()){ toast("Тимлиды не могут изменять owner"); return; }
  const colors=["#2563eb","#6366f1","#ec4899","#f59e0b","#10b981","#8b5cf6","#06b6d4","#f97316","#84cc16","#a855f7"];
  const curColor=a.color||"#2563eb";
  const colorPickers=colors.map((c,i)=>`<button id="eac-${i}" onclick="selectEditAdminColor('${c}',${i})" style="width:28px;height:28px;border-radius:50%;background:${c};border:2px solid ${curColor===c?'#fff':'transparent'};cursor:pointer"></button>`).join("");
  showSheet(`<h3>✏️ Редактировать тимлида</h3>
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px;padding:12px;background:var(--wa-40);border-radius:12px">
      ${adminAva(a,44)}
      <div style="min-width:0">
        <div style="font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${a.name||"Тимлид"}</div>
        ${a.username?`<div style="font-size:11px;color:var(--blue);margin-top:2px">@${a.username}</div>`:""}
        <div style="font-size:11px;color:var(--hint);margin-top:1px">ID: ${a.tg||"-"}</div>
      </div>
    </div>
    <div class="field">
      <label>Имя</label>
      <input type="text" id="edit-admin-name" value="${(a.name||'').replace(/"/g,'&quot;')}" placeholder="Имя тимлида" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div class="field">
      <label>Контакт <span style="color:var(--hint);font-weight:400">(по желанию)</span></label>
      <input type="text" id="edit-admin-contact" value="${(a.contact_other||'').replace(/"/g,'&quot;')}" placeholder="телефон, ссылка..." style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div class="field">
      <label>Комментарий <span style="color:var(--hint);font-weight:400">(по желанию)</span></label>
      <input type="text" id="edit-admin-note" value="${(a.profile_note||'').replace(/"/g,'&quot;')}" placeholder="Заметка" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div class="field">
      <label>Цвет аватара</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">${colorPickers}</div>
      <input type="hidden" id="edit-admin-color" value="${curColor}">
    </div>
    <button class="sheetbtn" onclick="confirmEditAdmin('${a._uuid}')">Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

function selectEditAdminColor(color,idx){
  document.getElementById("edit-admin-color").value=color;
  document.querySelectorAll("[id^='eac-']").forEach(b=>b.style.borderColor="transparent");
  document.getElementById("eac-"+idx).style.borderColor="#fff";
}

async function confirmEditAdmin(adminId){
  const name  = document.getElementById("edit-admin-name")?.value?.trim()||"";
  const contact = document.getElementById("edit-admin-contact")?.value?.trim()||"";
  const note = document.getElementById("edit-admin-note")?.value?.trim()||"";
  const color = document.getElementById("edit-admin-color")?.value||"#2563eb";
  if(!adminId){ toast("Некорректный teamlead id"); return; }
  try{
    const r = await TeamApi.updateAdminUser(adminId, {display_name:name||null, avatar_color:color, other_contact:contact||null, note:note||null});
    const d = await r.json();
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
    await (typeof loadPeopleDomain === "function" ? loadPeopleDomain(true) : loadRealData());
    closeSheet();
    renderProject();
    toast("Сохранено ✓");
  }catch(e){ toast("Ошибка соединения"); }
}

async function toggleAdminSetting(adminId, field, value){
  if(!canManageAdmins()){ toast("No access"); return; }
  const a = ADMINS.find(x => String(x._uuid) === String(adminId));
  if(!a) return;
  if(a.is_owner === true && !isCurrentOwner()){ toast("Тимлиды не могут изменять owner"); return; }
  const payload = {
    admin_notifications_enabled: a.notifications_enabled !== false,
    admin_can_approve: a.can_approve !== false,
    admin_can_manage_admins: a.can_manage_admins !== false,
    admin_can_manage_payroll: a.can_manage_payroll !== false,
    admin_can_view_other_teams: a.can_view_other_teams !== false,
    admin_can_view_analytics: a.can_view_analytics !== false,
    admin_can_delete_income: a.can_delete_income === true,
  };
  if(field === "notifications_enabled") payload.admin_notifications_enabled = !!value;
  if(field === "can_approve") payload.admin_can_approve = !!value;
  if(field === "can_manage_admins") payload.admin_can_manage_admins = !!value;
  if(field === "can_manage_payroll") payload.admin_can_manage_payroll = !!value;
  if(field === "can_view_other_teams") payload.admin_can_view_other_teams = !!value;
  if(field === "can_view_analytics") payload.admin_can_view_analytics = !!value;
  if(field === "can_delete_income") payload.admin_can_delete_income = !!value;
  try{
    const r = await TeamApi.updateAdminUser(adminId, payload);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
    const updated = d.user || {};
    if(String(adminId) === String(S.meUserId)){
      S.adminCanDeleteIncome = updated.admin_can_delete_income === true;
      S.adminCanApprove = updated.admin_can_approve !== false;
      if(S.adminPermissions){
        S.adminPermissions.notifications_enabled = updated.admin_notifications_enabled !== false;
        S.adminPermissions.can_approve = updated.admin_can_approve !== false;
        S.adminPermissions.can_manage_admins = updated.admin_can_manage_admins !== false;
        S.adminPermissions.can_manage_payroll = updated.admin_can_manage_payroll !== false;
        S.adminPermissions.can_view_other_teams = updated.admin_can_view_other_teams !== false;
        S.adminPermissions.can_view_analytics = updated.admin_can_view_analytics !== false;
        S.adminPermissions.can_delete_income = updated.admin_can_delete_income === true;
      }
    }
    await (typeof loadPeopleDomain === "function" ? loadPeopleDomain(true) : loadRealData());
    renderProject();
    toast("Настройки тимлида сохранены ✓");
  }catch(e){
    toast("Ошибка соединения");
  }
}

function showDeleteOperatorSheet(operatorId){
  const op = OPS.find(item => String(item._uuid) === String(operatorId));
  if(!op) return;
  showSheet(`<h3>Удалить оператора?</h3>
    <div style="text-align:center;padding:16px 0">
      <div style="font-size:36px;margin-bottom:8px">⚠️</div>
      <div style="font-size:16px;font-weight:700">${escapeHtml(op.name || "Оператор")}</div>
      <div style="color:var(--hint);font-size:13px;margin-top:6px">Оператор исчезнет из активных списков.<br>Исторические суммы сохранятся.</div>
    </div>
    <button class="sheetbtn" style="background:rgba(248,113,113,.2);border:1px solid rgba(248,113,113,.4);color:var(--red)" onclick="confirmDeleteOperator(${escapeHtml(jsArg(operatorId))})">Удалить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function confirmDeleteOperator(operatorId){
  try{
    const r = await TeamApi.deleteOperator(operatorId);
    const d = await r.json().catch(() => ({}));
    if(!r.ok || !d.ok){
      toast("Ошибка: "+humanizeApiError(d.error, d.message || "не удалось удалить оператора"));
      return;
    }
    upsertOperatorFromApi(d.operator || { id: operatorId, is_active: false });
    if(typeof invalidateDeletedOperatorsCache === "function") invalidateDeletedOperatorsCache();
    if(S.incOp && String(S.incOp._uuid)===String(operatorId) && typeof resetIncomeFlow === "function") resetIncomeFlow();
    ["people","teams","screen:project","screen:stats","screen:salary","screen:analytics","screen:dashboard","screen:income"].forEach((key)=>{
      window.MiniAppQueryClient?.invalidate?.(key);
    });
    await (typeof loadPeopleDomain === "function" ? loadPeopleDomain(true) : loadRealData());
    await (typeof loadTeamsDomain === "function" ? loadTeamsDomain(true) : loadTeamDashboard(true));
    closeSheet();
    renderProject();
    if(S.page==="income" && typeof renderIncome === "function") renderIncome();
    if(S.page==="salary" && typeof renderSalary === "function") renderSalary();
    toast("Оператор удалён из активных ✓");
  }catch(e){
    toast("Ошибка соединения");
  }
}

function selectClipboardText(field){
  field.focus({preventScroll:true});
  field.select();
  field.setSelectionRange(0, field.value.length);
}

function tryLegacyClipboardCopy(text){
  if(typeof document.execCommand !== "function") return false;
  const previousFocus = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.tabIndex = -1;
  field.className = "clipboard-copy-buffer";
  document.body.appendChild(field);
  try{
    selectClipboardText(field);
    return document.execCommand("copy") === true;
  }catch(_err){
    return false;
  }finally{
    field.remove();
    if(previousFocus?.isConnected) previousFocus.focus({preventScroll:true});
  }
}

function showManualClipboardCopy(text){
  if(document.getElementById("clipboard-copy-dialog")) return;
  const previousFocus = document.activeElement;
  const overlay = document.createElement("div");
  overlay.id = "clipboard-copy-dialog";
  overlay.className = "clipboard-copy-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Копирование");
  overlay.innerHTML = '<div class="card clipboard-copy-card">'
    + '<p>Нажмите и удерживайте текст, затем выберите «Копировать».</p>'
    + '<textarea rows="3" readonly aria-label="Текст для копирования"></textarea>'
    + '<button type="button" class="addbtn">Закрыть</button></div>';
  const field = overlay.querySelector("textarea");
  field.value = text;
  const close = ()=>{
    overlay.remove();
    if(previousFocus?.isConnected) previousFocus.focus({preventScroll:true});
  };
  overlay.querySelector("button").addEventListener("click", close);
  overlay.addEventListener("keydown", event=>{
    if(event.key === "Escape") close();
  });
  document.body.appendChild(overlay);
  selectClipboardText(field);
}

async function copyToClipboard(text){
  const value = String(text ?? "");
  if(!value) return;
  if(typeof navigator.clipboard?.writeText === "function"){
    try{
      await navigator.clipboard.writeText(value);
      toast("Скопировано ✓");
      return;
    }catch(_err){}
  }
  if(tryLegacyClipboardCopy(value)){
    toast("Скопировано ✓");
    return;
  }
  showManualClipboardCopy(value);
}
function escapeHtml(s){
  return String(s??"").replace(/[&<>"']/g, ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function jsArg(s){
  return JSON.stringify(String(s??""));
}

function opAva(op, size=52){
  return personAva(op, size, op?.color || "#2563eb");
}

function adminAva(a, size=34){
  return personAva(a, size, a?.color || "#2563eb");
}

function showOpProfileSheet(tg){
  const op=OPS.find(o=>o.tg===tg)||DB_OPS.find(o=>o.tg===tg);
  if(!op) return;
  const dur      = workDuration(op.joined);
  const rawName = (op.name || "").trim().replace(/^@+/, "");
  const uname    = op.username || (op.tg_contact||"").replace(/^@/,"");
  const nameNormalized = rawName.replace(/^@/, "").toLowerCase();
  const isUsernameName = !!(uname && nameNormalized === uname.toLowerCase());
  const realName = (rawName && !rawName.startsWith("@") && !isUsernameName) ? rawName : "";
  const dispName = realName || (uname ? "@"+uname : "Оператор");

  // Открыть чат в Telegram: используем WebApp API если доступен
  const openTgChat = uname
    ? `(window.Telegram&&window.Telegram.WebApp?window.Telegram.WebApp.openTelegramLink('https://t.me/${uname}'):window.open('https://t.me/${uname}','_blank'))`
    : "";

  // Фото + цветная аватарка под ним (fallback)
  const photoHtml = op.photo_url
    ? `<div style="position:relative;width:80px;height:80px;margin:0 auto">
        ${ava(dispName,op.color,80).replace('flex-shrink:0','position:absolute;top:0;left:0')}
        <img src="${op.photo_url}" style="position:absolute;top:0;left:0;width:80px;height:80px;border-radius:50%;object-fit:cover;border:3px solid var(--wa-150)" onerror="this.remove()">
      </div>`
    : `<div style="margin:0 auto;width:80px">${ava(dispName,op.color,80)}</div>`;

  showSheet(`
    <div style="text-align:center;padding:8px 0 18px">
      ${photoHtml}
      <div
        onclick="copyToClipboard(${escapeHtml(jsArg(dispName))})"
        title="Скопировать полное имя"
        style="display:inline-flex;align-items:center;gap:5px;max-width:100%;margin-top:12px;font-size:20px;font-weight:800;line-height:1.2;cursor:pointer"
      >
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis">${escapeHtml(dispName)}</span>
        <span style="font-size:12px;color:var(--hint);flex-shrink:0">⧉</span>
      </div>
    </div>

    ${uname?`<button onclick="${openTgChat}" style="display:flex;align-items:center;justify-content:center;gap:8px;width:100%;background:rgba(37,99,235,.18);border:1.5px solid rgba(37,99,235,.4);color:var(--blue);border-radius:12px;padding:12px;font-size:14px;font-weight:700;cursor:pointer;margin-bottom:14px;box-sizing:border-box">
      ✈️ Написать в Telegram
    </button>`:""}

    <div style="background:var(--wa-40);border-radius:14px;overflow:hidden;margin-bottom:12px">
      ${uname?`<div onclick="copyToClipboard('@${uname}')" style="display:flex;align-items:center;gap:12px;padding:13px 14px;cursor:pointer;border-bottom:1px solid var(--wa-50)">
        <span style="width:28px;text-align:center;font-size:16px;color:var(--blue);font-weight:700">@</span>
        <div style="flex:1">
          <div style="font-size:10px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:2px">Username</div>
          <div style="font-size:14px;font-weight:600;color:var(--blue)">@${uname}</div>
        </div>
        <span style="color:var(--hint);font-size:12px">скопировать</span>
      </div>`:""}
      ${op.tg?`<div onclick="copyToClipboard('${op.tg}')" style="display:flex;align-items:center;gap:12px;padding:13px 14px;cursor:pointer;${op.contact_other?'border-bottom:1px solid var(--wa-50)':''}">
        <span style="width:28px;text-align:center;font-size:16px">🪪</span>
        <div style="flex:1">
          <div style="font-size:10px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:2px">Telegram ID</div>
          <div style="font-size:14px;font-weight:600">${op.tg}</div>
        </div>
        <span style="color:var(--hint);font-size:12px">скопировать</span>
      </div>`:""}
      ${op.contact_other?`<div onclick="copyToClipboard('${op.contact_other}')" style="display:flex;align-items:center;gap:12px;padding:13px 14px;cursor:pointer">
        <span style="width:28px;text-align:center;font-size:16px">📞</span>
        <div style="flex:1">
          <div style="font-size:10px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:2px">Телефон / контакт</div>
          <div style="font-size:14px;font-weight:600">${op.contact_other}</div>
        </div>
        <span style="color:var(--hint);font-size:12px">скопировать</span>
      </div>`:""}
    </div>

    ${op.profile_note?`<div style="background:var(--wa-40);border-radius:12px;padding:13px 14px;margin-bottom:12px">
      <div style="font-size:10px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">Комментарий</div>
      <div style="font-size:13px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word">${op.profile_note}</div>
    </div>`:""}

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px">
      <div style="background:rgba(37,99,235,.08);border-radius:12px;padding:12px">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">В КОМАНДЕ</div>
        <div style="font-size:13px;font-weight:700">${dur||"-"}</div>
        ${op.joined?`<div style="font-size:10px;color:var(--hint);margin-top:2px">с ${op.joined}</div>`:""}
      </div>
      <div style="background:rgba(74,222,128,.06);border-radius:12px;padding:12px;grid-column:1/-1">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">ДОХОД · за всё время</div>
        ${operatorIncomeDetailHtml(op)}
      </div>
    </div>

    ${typeof canManagePayroll !== "function" || canManagePayroll() ? `<button class="sheetbtn" onclick="closeSheet();showPayrollHistory('operator', ${escapeHtml(jsArg(op._uuid))})" style="background:rgba(74,222,128,.10);border:1px solid rgba(74,222,128,.28);color:var(--green)">История ЗП</button>` : ""}
    <button class="sheetbtn" onclick="closeSheet();showEditOpSheet(${tg})" style="background:rgba(37,99,235,.15);border:1px solid rgba(37,99,235,.3);color:var(--blue)">Редактировать</button>
    ${canPromoteOperator(op) ? `<button class="sheetbtn" onclick="showPromoteOperatorSheet(${tg})" style="background:rgba(251,146,60,.12);border:1px solid rgba(251,146,60,.32);color:var(--orange)">Повысить до тимлида</button>` : ""}
    <button class="sheetbtn" onclick="closeSheet();showDeleteOperatorSheet(${escapeHtml(jsArg(op._uuid))})" style="background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.3);color:var(--red)">Удалить оператора</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

async function showEditOpSheet(tg){
  const op=OPS.find(o=>o.tg===tg)||DB_OPS.find(o=>o.tg===tg);
  if(!op) return;
  const colors=OPERATOR_COLOR_POOL;
  const curColor=op.color||"#6366f1";
  const counts = _getOperatorColorCounts();
  const colorPickers=colors.map((c,i)=>{
    const cnt = counts.get(String(c).toLowerCase()) || 0;
    const badge = cnt>0
      ? `<span style="position:absolute;right:-5px;top:-7px;min-width:17px;height:17px;padding:0 4px;border-radius:999px;background:rgba(7,13,28,.94);border:1px solid rgba(255,255,255,.45);color:#fff;font-size:10px;font-weight:900;line-height:15px;text-align:center;box-shadow:0 4px 10px rgba(0,0,0,.35)">${cnt}</span>`
      : "";
    return `<button id="ecp-${i}" onclick="selectEditOpColor('${c}',${i})" title="${cnt} операторов с этим цветом" style="position:relative;width:30px;height:30px;border-radius:50%;background:${c};border:2px solid ${curColor===c?'#fff':'transparent'};cursor:pointer;box-shadow:inset 0 0 0 1px var(--wa-180)">${badge}</button>`;
  }).join("");
  const curUsername = op.username || (op.tg_contact||"").replace(/^@/,"");
  const dispName    = op.name || op.tg_contact || "Новый оператор";
  showSheet(`<h3>✏️ Редактировать оператора</h3>
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:18px;padding:12px;background:var(--wa-40);border-radius:12px">
      ${opAva(op,44)}
      <div style="min-width:0">
        <div style="font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${dispName}</div>
        ${curUsername?`<div style="font-size:11px;color:var(--blue);margin-top:2px">@${curUsername}</div>`:""}
        <div style="font-size:11px;color:var(--hint);margin-top:1px">ID: ${op.tg}</div>
      </div>
    </div>
    <div class="field">
      <label>Имя <span style="color:var(--hint);font-weight:400">(если не задать: из Telegram)</span></label>
      <input type="text" id="edit-op-name" value="${(op.name||'').replace(/"/g,'&quot;')}" placeholder="Имя оператора" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div style="font-size:11px;color:var(--hint);margin:-2px 0 10px">@username берется автоматически из Telegram-аккаунта.</div>
    <div class="field">
      <label>Контакт <span style="color:var(--hint);font-weight:400">(по желанию)</span></label>
      <input type="text" id="edit-op-contact" value="${(op.contact_other||'').replace(/"/g,'&quot;')}" placeholder="телефон, ссылка..." style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div class="field">
      <label>Комментарий <span style="color:var(--hint);font-weight:400">(по желанию)</span></label>
      <input type="text" id="edit-op-note" value="${(op.profile_note||'').replace(/"/g,'&quot;')}" placeholder="Заметка" style="background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none;width:100%">
    </div>
    <div class="field">
      <label>Цвет аватара<span style="color:var(--hint);font-weight:400">: цифра показывает сколько операторов уже с этим цветом</span></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">${colorPickers}</div>
      <input type="hidden" id="edit-op-color" value="${curColor}">
    </div>
    <button class="sheetbtn" onclick="confirmEditOp('${op._uuid||''}',${tg})">Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}
function selectEditOpColor(color,idx){
  document.getElementById("edit-op-color").value=color;
  document.querySelectorAll("[id^='ecp-']").forEach(b=>b.style.borderColor="transparent");
  document.getElementById("ecp-"+idx).style.borderColor="#fff";
}
async function confirmEditOp(uuid,tg){
  const name    = document.getElementById("edit-op-name")?.value?.trim()||"";
  const contact = document.getElementById("edit-op-contact")?.value?.trim()||"";
  const note    = document.getElementById("edit-op-note")?.value?.trim()||"";
  const color   = document.getElementById("edit-op-color")?.value||"#6366f1";
  const payload = {other_contact:contact, note, avatar_color:color};
  if(name) payload.display_name = name;
  try{
    if(uuid){
      const r=await TeamApi.updateOperator(uuid, payload);
      const d=await r.json();
      if(!d.ok){ toast("Ошибка: "+(d.error||"")); return; }
    }
    [OPS,DB_OPS].forEach(arr=>{
      const o=arr.find(x=>x.tg===tg);
      if(o){
        if(name) o.name=name;
        o.contact_other=contact;
        o.profile_note=note;
        o.color=color;
      }
    });
    toast("Сохранено ✓");
    closeSheet();
    renderProject();
    renderIncome && renderIncome();
    renderSalary && renderSalary();
  }catch(e){toast("Ошибка соединения");}
}

async function toggleModelActive(modelUuid, activeInt){
  const m = MODELS.find(x=>String(x._uuid)===String(modelUuid));
  if(!m) return;
  const nextActive = !!activeInt;
  try{
    const r = await TeamApi.updateModel(modelUuid, {is_active: nextActive});
    const d = await r.json();
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
    upsertModelFromApi(d.model);
    if(!nextActive && !S.isAdmin && S.incMod && String(S.incMod._uuid)===String(modelUuid)){
      resetIncomeFlow();
    }
    toast(`${m.name}: ${nextActive ? "включена" : "выключена"}`);
    renderProject();
    if(S.page==="income") renderIncome();
  }catch(e){
    toast("Ошибка соединения");
  }
}

function showDeleteModelSheet(modelUuid){
  const m = MODELS.find(x=>String(x._uuid)===String(modelUuid));
  if(!m) return;
  showSheet(`<h3>Удалить модель?</h3>
    <div style="background:rgba(248,113,113,.08);border:1px solid rgba(248,113,113,.24);border-radius:12px;padding:12px;margin-bottom:12px">
      <div style="font-size:15px;font-weight:900;color:var(--text)">${m.name}</div>
      <div style="font-size:12px;color:var(--hint);margin-top:5px">Модель станет неактивной и больше не будет участвовать в новых вводах. Старые доходы и метрики сохранятся.</div>
    </div>
    <button class="sheetbtn" onclick="confirmDeleteModel('${String(modelUuid).replace(/'/g,'&#39;')}')" style="background:rgba(248,113,113,.18);border:1px solid rgba(248,113,113,.38);color:var(--red)">Удалить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function confirmDeleteModel(modelUuid){
  try{
    const r = await TeamApi.deleteModel(modelUuid);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
    upsertModelFromApi(d.model);
    if(S.incMod && String(S.incMod._uuid)===String(modelUuid)) resetIncomeFlow();
    closeSheet();
    renderProject();
    if(S.page==="income") renderIncome();
    toast("Модель удалена из активных ✓");
  }catch(e){
    toast("Ошибка соединения");
  }
}

function showModelProfileSheet(modelUuid){
  const m=MODELS.find(x=>String(x._uuid)===String(modelUuid));
  if(!m) return;
  const dur=workDuration(m.joined);
  showSheet(`
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:20px">
      <div style="width:52px;height:52px;border-radius:50%;background:var(--wa-80);border:2px solid var(--wa-200);display:flex;align-items:center;justify-content:center;font-size:24px;flex-shrink:0">⭐</div>
      <div>
        <div style="font-size:20px;font-weight:800">${m.name}</div>
        <div style="font-size:12px;margin-top:3px;color:${m.active?"var(--green)":"var(--hint)"}">● ${m.active?"Активна":"Неактивна"}</div>
        ${m.groupName?`<div style="font-size:12px;margin-top:3px;color:var(--hint)">Модель: <b style="color:var(--text)">${escapeHtml(m.groupName)}</b></div>`:""}
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:16px">
      <div style="background:rgba(37,99,235,.1);border:1px solid rgba(37,99,235,.2);border-radius:12px;padding:12px">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">⏱ С НАМИ</div>
        <div style="font-size:13px;font-weight:600">${dur}</div>
        <div style="font-size:10px;color:var(--hint);margin-top:2px">с ${m.joined||"-"}</div>
      </div>
      <div style="background:rgba(74,222,128,.08);border:1px solid rgba(74,222,128,.2);border-radius:12px;padding:12px;grid-column:1/-1">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">💰 Доход</div>
        ${modelIncomeDetailHtml(m)}
      </div>
    </div>

    <div style="font-size:12px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px">Контакты</div>
    <div style="background:var(--wa-40);border-radius:12px;padding:12px;margin-bottom:12px">
      <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--wa-60)">
        <span style="font-size:18px">🔗</span>
        <div style="flex:1">
          <div style="font-size:10px;color:var(--hint);margin-bottom:2px">Линк</div>
          <div style="font-size:14px;font-weight:600">${m.tg_contact||"-"}</div>
        </div>
      </div>
      ${m.contact_other?`<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--wa-60)">
        <span style="font-size:18px">📞</span>
        <div style="flex:1">
          <div style="font-size:10px;color:var(--hint);margin-bottom:2px">Другой контакт</div>
          <div style="font-size:14px;font-weight:600">${m.contact_other}</div>
        </div>
      </div>`:""}
      ${m.profile_note?`<div style="display:flex;align-items:flex-start;gap:10px;padding:8px 0">
        <span style="font-size:18px">📝</span>
        <div style="flex:1">
          <div style="font-size:10px;color:var(--hint);margin-bottom:2px">Заметка</div>
          <div style="font-size:13px;color:var(--text);line-height:1.4">${m.profile_note}</div>
        </div>
      </div>`:""}
    </div>

    ${typeof canManagePayroll !== "function" || canManagePayroll() ? `<button class="sheetbtn" onclick="closeSheet();showPayrollHistory('model', '${String(m._uuid).replace(/'/g,'&#39;')}')" style="background:rgba(74,222,128,.10);border:1px solid rgba(74,222,128,.28);color:var(--green)">История ЗП</button>` : ""}
    <button class="sheetbtn" onclick="showEditModelSheet('${String(m._uuid).replace(/'/g,'&#39;')}')">Редактировать</button>
    <button class="sheetbtn" onclick="showDeleteModelSheet('${String(m._uuid).replace(/'/g,'&#39;')}')" style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.3);color:var(--red)">Удалить модель</button>
    <button class="sheetbtn cancel" onclick="toggleModelActive('${String(m._uuid).replace(/'/g,'&#39;')}', ${m.active?0:1})">${m.active?"Выключить модель":"Включить модель"}</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

function showEditModelSheet(modelUuid){
  const m=MODELS.find(x=>String(x._uuid)===String(modelUuid));
  if(!m) return;
  showSheet(`<h3>Редактировать модель</h3>
    <div class="field"><label>Имя модели</label>
      <input type="text" id="edit-mod-name" value="${(m.name||"").replace(/"/g,"&quot;")}"></div>
    <div class="field"><label>Линк</label>
      <input type="text" id="edit-mod-tg" placeholder="https://..." value="${(m.tg_contact||"").replace(/"/g,"&quot;")}"></div>
    <div class="field"><label>Другой контакт</label>
      <input type="text" id="edit-mod-contact" value="${(m.contact_other||"").replace(/"/g,"&quot;")}"></div>
    <div class="field"><label>Комментарий</label>
      <input type="text" id="edit-mod-note" value="${(m.profile_note||"").replace(/"/g,"&quot;")}"></div>
    <div class="field"><label>Статус</label>
      <select id="edit-mod-active">
        <option value="1" ${m.active?"selected":""}>Активна</option>
        <option value="0" ${!m.active?"selected":""}>Неактивна</option>
      </select>
    </div>
    <button class="sheetbtn" onclick="confirmEditModel('${String(m._uuid).replace(/'/g,'&#39;')}')">Сохранить</button>
    <button class="sheetbtn cancel" onclick="showModelProfileSheet('${String(m._uuid).replace(/'/g,'&#39;')}')">Назад</button>`);
}

async function confirmEditModel(modelUuid){
  const name = document.getElementById("edit-mod-name")?.value?.trim() || "";
  const tg = document.getElementById("edit-mod-tg")?.value?.trim() || "";
  const contact = document.getElementById("edit-mod-contact")?.value?.trim() || "";
  const note = document.getElementById("edit-mod-note")?.value?.trim() || "";
  const active = (document.getElementById("edit-mod-active")?.value || "1") === "1";
  if(!name){ toast("Введите имя модели"); return; }
  try{
    const r = await TeamApi.updateModel(modelUuid, {
      name,
      telegram_contact: tg,
      other_contact: contact,
      note,
      is_active: active,
    });
    const d = await r.json();
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
    upsertModelFromApi(d.model);
    toast("Модель обновлена ✓");
    showModelProfileSheet(modelUuid);
    renderProject();
    if(S.page==="income") renderIncome();
  }catch(e){
    toast("Ошибка соединения");
  }
}

function showAddModelSheet(){
  showSheet(`<h3>➕ Новая модель</h3>
    <div class="field"><label>Имя / псевдоним</label>
      <input type="text" id="new-mod-name" placeholder="Имя модели" style="width:100%;background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none"></div>
    <div class="field"><label>Линк</label>
      <input type="text" id="new-mod-tg" placeholder="https://..." style="width:100%;background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none"></div>
    <div class="field"><label>Другой контакт</label>
      <input type="text" id="new-mod-contact" placeholder="Телефон или другое" style="width:100%;background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none"></div>
    <div class="field"><label>Заметка</label>
      <input type="text" id="new-mod-note" placeholder="Описание, специализация..." style="width:100%;background:var(--wa-70);border:1px solid var(--wa-100);color:#fff;border-radius:10px;padding:11px 12px;font-size:14px;outline:none"></div>
    <button class="sheetbtn" onclick="confirmAddModel()">Добавить модель</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function confirmAddModel(){
  const name    = document.getElementById("new-mod-name")?.value?.trim()||"";
  if(!name){ toast("Введите имя модели"); return; }
  const tg      = document.getElementById("new-mod-tg")?.value?.trim()||"";
  const contact = document.getElementById("new-mod-contact")?.value?.trim()||"";
  const note    = document.getElementById("new-mod-note")?.value?.trim()||"";
  try{
    const r = await TeamApi.createModel({name,telegram_contact:tg,other_contact:contact,note});
    const d = await r.json();
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
    upsertModelFromApi(d.model);
    toast(`${name} добавлена ✓`);
    closeSheet();
    renderProject();
  }catch(e){ toast("Ошибка соединения"); }
}

async function approveShiftSubmission(id){
  if(S.adminCanApprove===false){ toast("У этого тимлида апрув выключен"); return; }
  if(!id) return;
  try{
    const r=await ShiftApi.approveSubmission(id);
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast((typeof bonusError === "function" && bonusError(d.error)) || "Ошибка: "+(d.error||"не удалось утвердить")); return; }
    await (typeof loadShiftsDomain === "function" ? loadShiftsDomain(true) : loadShifts());
    if(S.isAdmin) await (typeof loadNotificationsDomain === "function" ? loadNotificationsDomain(true) : loadAdminNotifications());
    toast("Расписание утверждено ✓");
    renderProject();
  }catch(e){
    toast("Ошибка соединения");
  }
}

async function rejectShiftSubmission(id){
  if(S.adminCanApprove===false){ toast("У этого тимлида апрув выключен"); return; }
  if(!id) return;
  try{
    const r=await ShiftApi.rejectSubmission(id);
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast((typeof bonusError === "function" && bonusError(d.error)) || "Ошибка: "+(d.error||"не удалось вернуть")); return; }
    await (typeof loadShiftsDomain === "function" ? loadShiftsDomain(true) : loadShifts());
    if(S.isAdmin) await (typeof loadNotificationsDomain === "function" ? loadNotificationsDomain(true) : loadAdminNotifications());
    toast("Расписание возвращено на правку");
    renderProject();
  }catch(e){
    toast("Ошибка соединения");
  }
}

function setProjTab(t){
  S.projTab=t;
  if(t==="shifts") setManagementShifts();
  renderProject();
  if(t==="shifts"){
    (typeof loadShiftsDomain === "function" ? loadShiftsDomain(false) : loadShifts()).then(()=>{
      if(S.page==="project" && S.projTab==="shifts") renderProject();
    }).catch(()=>null);
  }
}

function setManagementTab(tab){
  let next=["journal","people","models"].includes(String(tab)) ? String(tab) : "journal";
  if(next==="models"){ next="people"; S.projectPeopleTab="models"; }
  S.managementTab=next;
  S.managementSubtab="";
  if(next==="people") S.projTab=S.projectPeopleTab==="models" ? "mods" : "ops";
  renderProject();
}

// Управление → Команда: Операторы | Модели | Роли ("Роли" = former "Тимлиды", for those who manage leads).
function managementPeopleTabsHtml(active){
  const canLeads = typeof canManageAdmins === "function" && canManageAdmins();
  const items = [["operators","Операторы"],["models","Модели"]].concat(canLeads ? [["admins","Роли"]] : []);
  return `<div class="tabs management-people-tabs" style="display:grid;grid-template-columns:repeat(${items.length},minmax(0,1fr));gap:7px;margin-bottom:10px">
    ${items.map(([id,label])=>`<button class="tab ${active===id?"active":""}" onclick="setManagementPeopleTab('${id}')" style="${active===id?"background:rgba(245,158,11,.18);border-color:rgba(245,158,11,.42);color:var(--orange)":""}">${label}</button>`).join("")}
  </div>`;
}
function setManagementPeopleTab(id){
  S.managementTab="people";
  S.managementSubtab="";
  S.projectPeopleTab=id;
  S.projTab=id==="models" ? "mods" : "ops";
  renderProject();
}
window.setManagementPeopleTab = setManagementPeopleTab;

function setManagementShifts(){
  S.managementTab="journal";
  S.managementSubtab="shifts";
  S.projTab="shifts";
}

// ---- Spec item 26: "Лог изменений" of money settings (owner, team leads) ----
function _settingsLogText(e){
  const q = (s)=>`«${escapeHtml(s)}»`;
  const b = escapeHtml(e.before_value || ""), a = escapeHtml(e.after_value || ""), s = escapeHtml(e.subject || "");
  switch(String(e.setting || "")){
    case "expense_category_create": return `Категория ${q(e.after_value || e.subject)} создана`;
    case "expense_category_rename": return `Категория ${q(e.before_value)} → ${q(e.after_value)}`;
    case "expense_category_merge": return `Категория ${q(e.before_value)} объединена с ${q(e.after_value)}`;
    case "expense_category_archive": return `Категория ${q(e.subject)} в архив`;
    case "expense_category_unarchive": return `Категория ${q(e.subject)} возвращена из архива`;
    case "expense_category_delete": return `Категория ${q(e.subject)} удалена`;
    case "page_group":
      if(!e.before_value) return `Страница ${s} добавлена к модели ${q(e.after_value)}`;
      if(!e.after_value) return `Страница ${s} убрана из модели ${q(e.before_value)}`;
      return `Страница ${s} перенесена: ${q(e.before_value)} → ${q(e.after_value)}`;
    case "page_model_rename": return `Модель ${q(e.before_value)} → ${q(e.after_value)}`;
    case "page_model_delete": return `Страницы модели ${q(e.subject)} разъединены`;
    case "page_model_percent": return e.before_value ? `% модели ${s}: ${escapeHtml(e.before_value)} → ${escapeHtml(e.after_value)}` : `% модели ${s}: ${escapeHtml(e.after_value)}`;
    case "page_percent": return `% страницы ${s}: ${escapeHtml(e.before_value || "-")} → ${escapeHtml(e.after_value)}`;
    case "page_platform": return `Страница ${s}: площадка ${q(e.before_value)} → ${q(e.after_value)}`;
    case "role_operator": return e.after_value ? `${s}: теперь также оператор` : `${s}: больше не оператор`;
    case "role_create": return `Новая роль ${q(e.subject)}: ${a}`;
    case "role_update": return `Роль ${q(e.subject)}: ${b} → ${a}`;
    case "role_delete": return `Роль ${q(e.subject)} удалена`;
    case "role_assign": return e.after_value ? `${s}: роль ${q(e.after_value)}${e.before_value ? ` (была ${q(e.before_value)})` : ""}` : `${s}: роль ${q(e.before_value)} снята`;
    case "role_payroll": return `ЗП по ролям: ${b} → ${a}`;
    case "team_lead": return e.after_value ? `Команда ${q(e.subject)}: тимлид ${a}` : `Команда ${q(e.subject)}: тимлид ${b} снят`;
    case "role_person": return e.after_value ? `Добавлен ${s} (${a})` : `Убран ${s}`;
    case "commission_pct": return `Комиссия с выплаты: ${b} → ${a}`;
    case "bonus_rules": return `Бонусы KPI, ${escapeHtml(({tiger_levels:"Tiger Bonus",fix_levels:"бонус за закрепы",shift_min:"смена",shift_high:"смена x2",fix_days:"дней на закреп",fix_min:"право на закреп",fix_target:"подтверждение закрепа",growth_amount:"развитие",remind_days:"дни напоминаний",back_days:"дата назад",day_limit:"лимит 2 тигрика в день"})[e.subject] || e.subject)}: ${b} → ${a}`;
    case "bonus_team_scheme": return `Команда ${s}: бонусы ${b} → ${a}`;
    case "bonus_operator_scheme": return `Чатер ${s}: бонусы ${b} → ${a}`;
    case "bonus_period": return `Период бонусов ${s}: ${b} → ${a}`;
    case "bonus_fixation": return `Закреп ${s}: ${e.after_value === "confirmed" ? "подтверждён" : "снят"} вручную`;
    case "commission_operator": return e.after_value === "да" ? `${s}: без комиссии` : `${s}: с комиссией`;
    case "split_any_team": return `Разделение платежа с другими командами: ${b} → ${a}`;
    case "payout_bonus": return e.after_value ? `${s}: бонус ${a}` : `${s}: бонус убран (${b})`;
    case "payout_deduction": return e.after_value ? `${s}: вычет ${a}` : `${s}: вычет убран (${b})`;
    case "payout_requisites": return `${s}: реквизиты для выплаты изменены`;
    case "platform_create": return `Новая площадка ${q(e.after_value)}`;
    case "platform_rename": return `Площадка ${q(e.before_value)} → ${q(e.after_value)}`;
    case "platform_delete": return `Площадка ${q(e.subject)} удалена`;
    case "platform_restore": return `Площадка ${q(e.subject)} возвращена`;
    default: return `${escapeHtml(e.setting)} ${s}: ${b} → ${a}`;
  }
}

function _renderSettingsLogPage(){
  const st = S.settingsLog || {};
  const d = st.data;
  const head = `<div class="journal-header">
      <div style="font-size:14px;font-weight:900;margin-bottom:8px">Лог изменений</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <select onchange="setSettingsLogFilter('group', this.value)">
          <option value="">Все настройки</option>
          ${((d && d.groups) || []).map(g=>`<option value="${escapeHtml(g.id)}" ${st.group===g.id?"selected":""}>${escapeHtml(g.label)}</option>`).join("")}
        </select>
        <select onchange="setSettingsLogFilter('user', this.value)">
          <option value="">Все сотрудники</option>
          ${((d && d.authors) || []).map(u=>`<option value="${escapeHtml(u.id)}" ${st.user===u.id?"selected":""}>${escapeHtml(u.name || "-")}</option>`).join("")}
        </select>
      </div>
    </div>`;
  let list;
  if(!d) list = `<div style="font-size:12px;color:var(--hint);padding:12px 4px">${st.error ? "Не удалось загрузить лог" : "Загрузка..."}</div>`;
  else if(!(d.entries || []).length) list = `<div class="empty"><div class="empty-icon">📭</div><div>Изменений пока нет</div></div>`;
  else list = `<div class="card" style="padding:2px 12px">${d.entries.map(e=>`<div style="display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--wa-50)">
      <div style="min-width:0">
        <div style="font-size:12px;font-weight:800;line-height:1.35">${_settingsLogText(e)}</div>
        <div style="font-size:10px;color:var(--hint);margin-top:2px">${escapeHtml(e.user_name || "-")}</div>
      </div>
      <div style="font-size:10px;color:var(--hint);white-space:nowrap">${typeof fmtDT === "function" ? fmtDT(e.created_at) : escapeHtml(String(e.created_at || ""))}</div>
    </div>`).join("")}</div>`;
  return `<div class="journal-shell">${head}<div class="journal-list">${list}</div></div>`;
}

function _paintSettingsLogPage(){
  if(typeof openJournalSubpage === "function") openJournalSubpage("settings-log", _renderSettingsLogPage, { replace: true });
}

async function openSettingsLogPage(){
  S.settingsLog = S.settingsLog || { group: "", user: "" };
  S.settingsLog.data = null; S.settingsLog.error = false;
  _paintSettingsLogPage();
  const st = S.settingsLog;
  const q = new URLSearchParams({ group: st.group || "", user: st.user || "", _ts: String(Date.now()) });
  try{
    const r = await MiniAppApi.request(`/api/miniapp/settings-log?${q.toString()}`, { cache: "no-store" });
    const d = await r.json().catch(()=>({}));
    if(r.ok && d.ok) st.data = d; else st.error = true;
  }catch(_e){ st.error = true; }
  _paintSettingsLogPage();
}

function setSettingsLogFilter(kind, value){
  S.settingsLog = S.settingsLog || {};
  S.settingsLog[kind === "user" ? "user" : "group"] = String(value || "");
  openSettingsLogPage();
}

window.openSettingsLogPage = openSettingsLogPage;
window.setSettingsLogFilter = setSettingsLogFilter;


// ---- Spec item 17: a group = the model (person) with several pages. Pages only matter for entering
// income; % of payout, payroll, expenses and analytics work on the group as a whole. ----
function _modelGroupMembers(groupId){
  return sortModelsByActiveThenName((MODELS || []).filter(m=>String(m.groupId || "") === String(groupId)));
}
function modelPageCardHtml(m){
      const linkText = (m.tg_contact || "").trim();
      const linkCopy = linkText.replace(/'/g, "\\'");
      return `<div style="background:var(--sec);border-radius:12px;padding:10px 11px;margin-bottom:8px;border:1px solid var(--wa-60)">
        <div style="display:flex;align-items:center;gap:9px">
          <div style="width:30px;height:30px;border-radius:50%;background:var(--wa-80);border:1.5px solid var(--wa-150);display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0">⭐</div>
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${m.name}</div>
            ${linkText ? `<div onclick="copyToClipboard('${linkCopy}')" style="font-size:10px;color:var(--blue);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer" title="Скопировать линк">🔗 ${linkText}</div>` : ""}
            <div style="font-size:10px;margin-top:1px;color:${m.active?"var(--green)":"var(--red)"}">● ${m.active?"Активна":"Неактивна"}</div>
            ${m.groupName?`<div style="font-size:10px;margin-top:1px;color:var(--hint)">Модель: <b style="color:var(--text)">${escapeHtml(m.groupName)}</b></div>`:""}
          </div>
          <button class="pbtn ${m.active?"red":"green"}" onclick="toggleModelActive('${String(m._uuid).replace(/'/g,'&#39;')}', ${m.active?0:1})">${m.active?"Откл.":"Вкл."}</button>
          <button class="pbtn red" onclick="showDeleteModelSheet('${String(m._uuid).replace(/'/g,'&#39;')}')" title="Удалить модель">🗑</button>
        </div>
        <button onclick="showModelProfileSheet('${String(m._uuid).replace(/'/g,'&#39;')}')" style="width:100%;margin-top:8px;height:30px;background:rgba(96,165,250,.1);border:1.5px solid rgba(96,165,250,.3);color:var(--blue);border-radius:9px;padding:6px;font-size:11px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px">
          Профиль
        </button>
      </div>`;
    }
function _pctText(p){ return p == null ? "" : `${Math.round(Number(p) * 1000) / 10}%`; }
function modelGroupCardHtml(g){
  const members = _modelGroupMembers(g.id);
  const active = members.filter(m=>m.active);
  const color = modelColorByName(g.name);
  const pct = typeof modelGroupPercent === "function" ? modelGroupPercent(g.id) : null;
  const gid = escapeHtml(jsArg(g.id));
  const pages = members.map(m=>{
    const mid = String(m._uuid).replace(/'/g,'&#39;');
    return `<div class="mg-page">
      <span class="mg-dot" style="background:${m.active?"var(--green)":"var(--red)"}"></span>
      <button type="button" class="mg-page-name" onclick="showModelProfileSheet('${mid}')">${escapeHtml(m.name)}</button>
      ${m.active?"":`<span class="mg-page-off">откл.</span>`}
      <button class="pbtn ${m.active?"red":"green"}" onclick="toggleModelActive('${mid}', ${m.active?0:1})">${m.active?"Откл.":"Вкл."}</button>
    </div>`;
  }).join("");
  return `<div class="mg-card" style="--mg-color:${color}">
    <div class="mg-head">
      <div class="mg-avatar">${escapeHtml(String(g.name || "?").replace(/[^\p{L}\p{N}]/gu,"").slice(0,1).toUpperCase() || "⭐")}</div>
      <div class="mg-title">
        <b>${escapeHtml(g.name)}</b>
        <span>${active.length} ${active.length===1?"страница":(active.length>=2&&active.length<=4?"страницы":"страниц")}${members.length>active.length?` · откл. ${members.length-active.length}`:""}</span>
      </div>
      ${pct != null ? `<button type="button" class="mg-pct" title="Процент выплаты модели" onclick='showModelGroupPctSheet(${gid})'>${_pctText(pct)}</button>` : ""}
    </div>
    <div class="mg-pages">${pages || `<div class="mg-empty">Нет страниц</div>`}</div>
    <div class="mg-foot">
      <button type="button" onclick='openModelGroupAnalytics(${gid})'>Аналитика</button>
      ${typeof canManagePayroll === "function" && canManagePayroll() ? `<button type="button" onclick='openModelGroupPayroll(${gid})'>Зарплата</button>` : ""}
      <button type="button" onclick='showModelGroupSheet(${gid})'>Изменить</button>
    </div>
  </div>`;
}
function openModelGroupAnalytics(groupId){
  if(!(S.analyticsOpenModelGroups instanceof Set)) S.analyticsOpenModelGroups = new Set();
  S.analyticsOpenModelGroups.add(String(groupId));
  S.analyticsTab = "models";
  goPage("analytics");
}
function openModelGroupPayroll(groupId){
  S.salaryTabRequested = "mods";
  S.salaryOpenModelGroup = String(groupId);
  S.__salaryScrolledGroup = false;
  goPage("salary");
}
function _groupPctPickerHtml(cur){
  const curPct = cur == null ? "" : Math.round(Number(cur) * 1000) / 10;
  return `<div class="field"><label>Процент выплаты модели</label>
      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-bottom:8px">
        ${[10,15,20,25,30].map(p=>`<button type="button" class="sbtn ${Number(curPct)===p?"active":""}" onclick="document.getElementById('model-group-pct').value=${p};this.parentNode.querySelectorAll('.sbtn').forEach(b=>b.classList.toggle('active',b===this))">${p}%</button>`).join("")}
      </div>
      <input id="model-group-pct" type="number" inputmode="decimal" min="0" max="100" step="0.5" placeholder="${cur == null ? "не задан" : ""}" value="${curPct}">
      <div style="font-size:10px;color:var(--hint);margin-top:4px">Один процент на все страницы модели. Расходы на ЗП не влияют. Закрытые периоды не пересчитываются.</div>
    </div>`;
}
function _readGroupPct(){
  const raw = String(document.getElementById("model-group-pct")?.value ?? "").trim().replace(",", ".");
  if(raw === "") return { empty: true };
  const v = Number(raw);
  if(!isFinite(v) || v < 0 || v > 100) return { error: true };
  return { value: Math.round(v * 100) / 10000 };
}
function showModelGroupPctSheet(groupId){
  const g = modelGroupsList().find(x=>String(x.id)===String(groupId));
  if(!g) return;
  showSheet(`<h3>Процент: ${escapeHtml(g.name)}</h3>
    ${_groupPctPickerHtml(typeof modelGroupPercent === "function" ? modelGroupPercent(g.id) : null)}
    <button class="sheetbtn" onclick='saveModelGroupPct(${escapeHtml(jsArg(g.id))})'>Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}
async function saveModelGroupPct(groupId){
  const p = _readGroupPct();
  if(p.empty || p.error){ toast("Введите процент от 0 до 100"); return; }
  try{
    const r = await TeamApi.updateModelGroup(groupId, { payout_percent: p.value });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast(_modelGroupErrorText(d)); return; }
    await _afterModelGroupChange("Процент сохранён ✓");
  }catch(_e){ toast("Ошибка соединения"); }
}
function showModelGroupSheet(groupId=""){
  const g = groupId ? (modelGroupsList().find(x=>String(x.id)===String(groupId)) || null) : null;
  if(groupId && !g){ toast("Группа не найдена"); return; }
  const models = sortModelsByActiveThenName((MODELS || []).slice());
  const rows = models.map(m=>{
    const checked = g ? String(m.groupId || "") === String(g.id) : false;
    const other = m.groupName && (!g || String(m.groupId) !== String(g.id)) ? `<span style="font-size:10px;color:var(--gold)">сейчас у модели «${escapeHtml(m.groupName)}»</span>` : "";
    return `<label style="display:flex;align-items:center;gap:10px;padding:9px 4px;border-bottom:1px solid var(--wa-50);cursor:pointer">
      <input type="checkbox" class="model-group-pick" value="${escapeHtml(m._uuid)}" ${checked?"checked":""} style="width:18px;height:18px;flex-shrink:0">
      <span style="flex:1;min-width:0">
        <span style="display:block;font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(m.name)}${m.active?"":` <span style="color:var(--hint);font-weight:600">· неактивна</span>`}</span>
        ${other}
      </span>
    </label>`;
  }).join("");
  const showPct = typeof canManagePayroll === "function" && canManagePayroll() && typeof modelPagePercentsKnown === "function" && modelPagePercentsKnown();
  showSheet(`<h3>${g ? `Модель «${escapeHtml(g.name)}»` : "Объединить страницы в модель"}</h3>
    <div class="field"><label>Имя модели</label>
      <input id="model-group-name" maxlength="60" autocomplete="off" placeholder="Например, Саша" value="${escapeHtml(g ? g.name : "")}"></div>
    ${showPct ? _groupPctPickerHtml(g ? modelGroupPercent(g.id) : null) : ""}
    <div class="field"><label>Страницы модели</label>
      <div style="max-height:46vh;overflow:auto;background:var(--wa-30);border:1px solid var(--wa-80);border-radius:12px;padding:2px 10px">${rows || `<div style="padding:10px;color:var(--hint);font-size:12px">Нет моделей</div>`}</div>
    </div>
    <div style="font-size:10px;color:var(--hint);margin:-4px 0 10px">Страница может быть только у одной модели. Чатеры вносят доход на страницу, как раньше.</div>
    <button class="sheetbtn" onclick='saveModelGroup(${escapeHtml(jsArg(groupId||""))})'>Сохранить</button>
    ${g ? `<button class="sheetbtn sheetbtn-danger" onclick='deleteModelGroupConfirm(${escapeHtml(jsArg(g.id))})'>Разъединить страницы</button>` : ""}
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}
function _modelGroupErrorText(d){
  const e = String((d && d.error) || "");
  if(e === "name_taken") return "Модель с таким именем уже есть";
  if(e === "name_required") return "Введите имя модели";
  if(e === "models_required") return "Отметьте хотя бы одну страницу";
  if(e === "invalid_percent") return "Процент от 0 до 100";
  if(e === "can_manage_payroll_disabled") return "Нет доступа к зарплатам: процент не изменить";
  return humanizeApiError(e, d && d.message);
}
async function _afterModelGroupChange(message){
  if(typeof loadModelsOnly === "function") await loadModelsOnly();
  if(typeof loadModelGroupsFull === "function") await loadModelGroupsFull(true);
  if(typeof S !== "undefined") S.modelPayrollStale = true;
  closeSheet();
  toast(message);
  if(S.page === "salary" && typeof refreshSalaryScreen === "function"){
    await refreshSalaryScreen({ force: true, serverRefresh: true });
    renderSalary();
  } else {
    renderProject();
  }
}
async function saveModelGroup(groupId=""){
  const name = (document.getElementById("model-group-name")?.value || "").trim();
  const modelIds = [...document.querySelectorAll(".model-group-pick:checked")].map(x=>x.value);
  if(!name){ toast("Введите имя модели"); return; }
  if(!groupId && !modelIds.length){ toast("Отметьте хотя бы одну страницу"); return; }
  if(groupId && !modelIds.length && !confirm("Ни одна страница не отмечена: модель будет разъединена. Продолжить?")) return;
  const payload = { name, model_ids: modelIds };
  if(document.getElementById("model-group-pct")){
    const p = _readGroupPct();
    if(p.error){ toast("Процент от 0 до 100"); return; }
    const cur = groupId && typeof modelGroupPercent === "function" ? modelGroupPercent(groupId) : null;
    if(!p.empty && (cur == null || Math.abs(cur - p.value) > 1e-9)) payload.payout_percent = p.value;
  }
  try{
    const r = groupId
      ? await TeamApi.updateModelGroup(groupId, payload)
      : await TeamApi.createModelGroup(payload);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast(_modelGroupErrorText(d)); return; }
    await _afterModelGroupChange(groupId ? "Модель сохранена ✓" : `Модель «${name}» создана ✓`);
  }catch(_e){ toast("Ошибка соединения"); }
}
async function deleteModelGroupConfirm(groupId){
  if(!confirm("Разъединить страницы? Страницы и их записи останутся, просто перестанут считаться одной моделью.")) return;
  try{
    const r = await TeamApi.deleteModelGroup(groupId);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast(_modelGroupErrorText(d)); return; }
    await _afterModelGroupChange("Страницы разъединены ✓");
  }catch(_e){ toast("Ошибка соединения"); }
}
window.showModelGroupSheet = showModelGroupSheet;
window.showModelGroupPctSheet = showModelGroupPctSheet;
window.saveModelGroupPct = saveModelGroupPct;
window.openModelGroupAnalytics = openModelGroupAnalytics;
window.openModelGroupPayroll = openModelGroupPayroll;
window.saveModelGroup = saveModelGroup;
window.deleteModelGroupConfirm = deleteModelGroupConfirm;


// Item 27: "Сделать оператором" — the teamlead gets an operator profile in the same account.
async function toggleLeadOperator(adminId, enabled, input){
  if(!canManageAdmins()){ toast("No access"); if(input) input.checked=!enabled; return; }
  const a = ADMINS.find(x => String(x._uuid) === String(adminId));
  if(input) input.disabled = true;
  try{
    const r = await TeamApi.setLeadOperator(adminId, enabled);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); if(input) input.checked=!enabled; return; }
    if(a) a.lead_operator_id = d.operator_id || null;
    toast(enabled ? (d.team ? `Оператор в команде «${d.team.name}»` : "Теперь также оператор") : "Больше не оператор");
    if(String(adminId)===String(S.meUserId)) S.canOperatorMode = !!enabled;
    if(typeof loadPeopleDomain === "function") loadPeopleDomain(true).catch(()=>null);
    renderProject();
  }catch(_e){
    toast("Нет связи"); if(input) input.checked=!enabled;
  }finally{ if(input) input.disabled = false; }
}
window.toggleLeadOperator = toggleLeadOperator;

// "Повысить до тимлида": the same as adding a teamlead by this operator's Telegram ID (the operator
// keeps his operator profile, income and payroll), plus, if asked, his operator role is taken away.
function canPromoteOperator(op){
  if(!op || !op.tg || typeof canManageAdmins !== "function" || !canManageAdmins()) return false;
  return !(ADMINS || []).some(a => Number(a.tg) === Number(op.tg) || (a.lead_operator_id && String(a.lead_operator_id) === String(op._uuid)));
}
function showPromoteOperatorSheet(tg){
  const op = OPS.find(o=>o.tg===tg) || DB_OPS.find(o=>o.tg===tg);
  if(!canPromoteOperator(op)){ toast("Уже тимлид"); return; }
  showSheet(`<h3>Повысить до тимлида</h3>
    <div style="text-align:center;padding:6px 0 14px">
      <div style="font-size:16px;font-weight:700">${escapeHtml(op.name || op.tg_contact || "Оператор")}</div>
    </div>
    <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--wa-40);border-radius:12px;padding:12px 14px;margin-bottom:12px;cursor:pointer">
      <span style="font-size:14px;font-weight:600">Оставить оператором</span>
      <input type="checkbox" id="promote-keep-op" checked style="width:20px;height:20px;accent-color:var(--orange)">
    </label>
    <button class="sheetbtn" id="promote-op-btn" onclick="confirmPromoteOperator(${tg})" style="background:rgba(251,146,60,.18);border:1px solid rgba(251,146,60,.4);color:var(--orange)">Повысить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}
async function confirmPromoteOperator(tg){
  const op = OPS.find(o=>o.tg===tg) || DB_OPS.find(o=>o.tg===tg);
  if(!canPromoteOperator(op)){ toast("Уже тимлид"); return; }
  const keep = document.getElementById("promote-keep-op")?.checked !== false;
  const btn = document.getElementById("promote-op-btn");
  if(btn){ if(btn.disabled) return; btn.disabled = true; }
  try{
    const r = await TeamApi.createAdminUser({ telegram_id: Number(op.tg), role: "admin", display_name: op.name || null });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
    const uid = (d.user && d.user.id) || d.user_id;
    let opRemoved = false;
    if(!keep && uid){
      const r2 = await TeamApi.setLeadOperator(uid, false);
      const d2 = await r2.json().catch(()=>({}));
      if(!r2.ok || !d2.ok){ toast("Тимлид добавлен, но роль оператора не снята: "+humanizeApiError(d2.error, d2.message)); }
      else opRemoved = true;
    }
    closeSheet();
    await (typeof loadPeopleDomain === "function" ? loadPeopleDomain(true) : loadRealData()).catch(()=>null);
    renderProject();
    if(keep || opRemoved) toast(opRemoved ? "Теперь тимлид, больше не оператор ✓" : "Теперь тимлид и остаётся оператором ✓");
  }catch(_e){ toast("Нет связи"); }
  finally{ if(btn) btn.disabled = false; }
}
window.canPromoteOperator = canPromoteOperator;
window.showPromoteOperatorSheet = showPromoteOperatorSheet;
window.confirmPromoteOperator = confirmPromoteOperator;
