// ═══════════════════════════════════════════════════════════════
// OPERATOR PROFILE  (только когда !S.isAdmin)
// ═══════════════════════════════════════════════════════════════
let _opProfChart=null, _opProfStatsChart=null, _opProfDonut=null;

function currentPayPeriodRange(){
  const n=new Date(), first=n.getDate()<=15;
  return { from:new Date(n.getFullYear(),n.getMonth(),first?1:16), to:first?new Date(n.getFullYear(),n.getMonth(),15):new Date(n.getFullYear(),n.getMonth()+1,0) };
}

function renderOpProfile(){
  const profileVm = typeof getProfileScreenVm === "function" ? getProfileScreenVm() : null;
  const el=document.getElementById("page-profile");
  if(!profileVm){
    if(el) el.innerHTML = `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка профиля...</div></div>`;
    const loadProfile = typeof ensureScreenLoaded === "function"
      ? ()=>ensureScreenLoaded("profile", { tries: 4, delayMs: 1200 })
      : (typeof loadScreenData === "function" ? ()=>loadScreenData("profile", { force: true, keepStale: true }) : null);
    if(loadProfile){
      loadProfile()
        .then(()=>renderProfile())
        .catch(()=>setTimeout(()=>{ if(S.page==="profile") renderProfile(); }, 2000));
    }
    return;
  }
  const op=getCurrentOperator();
  const payrollPack = profileVm?.payroll || {};
  const currentPay = payrollPack.payroll || MY_PAYROLL || {};
  const revenuePay = Number(currentPay.revenue_amount ?? op.earned ?? 0);
  const totalPay = Number(
    currentPay.operator_visible_amount ?? currentPay.display_amount ?? currentPay.base_amount ?? currentPay.total_amount ?? op.salary ?? 0
  );
  const lastPaidAt = currentPay.last_payout?.created_at || "";
  const payoutSource = Array.isArray(payrollPack.payouts) ? payrollPack.payouts : (Array.isArray(profileVm?.payouts) ? profileVm.payouts : MY_PAYOUTS);
  const payRows=(payoutSource.length ? payoutSource : (op.paid_history||[])).slice(0,10).map(p=>{
    const total = Number(p.total_amount ?? p.amt ?? 0);
    const revenue = Number(p.revenue_amount ?? p.revenue ?? 0);
    const paid=(p.status||"pending")==="paid";
    const period=p.period_label || p.periodLabel || "";
    const dateLabel=p.created_at
      ? new Date(p.created_at).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",year:"2-digit",hour:"2-digit",minute:"2-digit"})
      : (p.date || "");
    return `<div style="display:grid;grid-template-columns:1.1fr .9fr .8fr;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--wa-60)">
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--text)">${fmtA(total)}</div>
        <div style="font-size:10px;color:var(--hint)">${period?period+" · ":""}Доход ${fmtA(revenue)} · по процентам моделей</div>
      </div>
      <div style="font-size:11px;color:var(--hint)">${dateLabel}</div>
      <div style="justify-self:end;font-size:10px;font-weight:700;color:${paid?"var(--green)":"var(--orange)"};background:${paid?"rgba(74,222,128,.12)":"rgba(245,158,11,.12)"};border:1px solid ${paid?"rgba(74,222,128,.24)":"rgba(245,158,11,.24)"};padding:4px 8px;border-radius:999px">${paid?"Выплачено":"Не выплачено"}</div>
    </div>`;
  }).join("");

  // ── Шапка ──
  // Current pay period up to today against the same dates of the previous month (owner, 2026-12-22).
  const payPeriod=currentPayPeriodRange();
  const ownDiff=typeof ownChange === "function" ? ownChange(payPeriod.from, payPeriod.to) : null;
  const opChange=ownDiff ? ownDiff.pct : null;
  const changeBadge=!ownDiff ? "" : `<span style="background:${opChange===null?(window.OfUiDesign?OfUiDesign.ink(.06):"rgba(255,255,255,.06)"):opChange>=0?"rgba(74,222,128,.15)":"rgba(248,113,113,.15)"};color:${changeBadgeColor(opChange)};font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px">${changeBadgeText(opChange, ownDiff.label ? "к "+ownDiff.label : "")}</span>`;

  const header=`<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px">
    ${opAva(op,48)}
    <div>
      <div style="font-size:18px;font-weight:700">${op.name}</div>
      <div style="display:flex;align-items:center;gap:6px;margin-top:3px">
        <span style="font-size:11px;color:var(--hint)">🔧 Оператор</span>
        ${changeBadge}
      </div>
    </div>
    ${op.online?`<span style="margin-left:auto;display:flex;align-items:center;gap:5px;font-size:12px;color:var(--green)"><span class="online-dot"></span>онлайн</span>`:""}
  </div>`;

  // ── Текущая выплата ──
  const payCard=`<div style="background:rgba(74,222,128,.08);border:1.5px solid rgba(74,222,128,.22);border-radius:14px;padding:14px;margin-bottom:12px">
    <div style="font-size:11px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;font-weight:700;margin-bottom:8px">Текущая выплата</div>
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin-bottom:12px">
      <div>
        <div style="font-size:31px;font-weight:800;color:var(--green)">${fmtA(totalPay)}</div>
        <div style="font-size:11px;color:var(--hint);margin-top:3px">${currentPay.period_label||"Текущий период"} · расчет по процентам моделей</div>
      </div>
      ${lastPaidAt?`<div style="font-size:11px;color:var(--hint);text-align:right">Последняя выплата<br><b style="color:var(--text)">${new Date(lastPaidAt).toLocaleDateString("ru-RU")}</b></div>`:`<div style="font-size:11px;color:var(--hint);text-align:right">Выплат ещё не было</div>`}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
      <div style="background:var(--wa-50);border:1px solid var(--wa-60);border-radius:12px;padding:10px 12px">
        <div style="font-size:10px;color:var(--hint);margin-bottom:4px">Доход</div>
        <div style="font-size:15px;font-weight:700;color:var(--green)">${fmtA(revenuePay)}</div>
      </div>
      <div style="background:var(--wa-50);border:1px solid var(--wa-60);border-radius:12px;padding:10px 12px">
        <div style="font-size:10px;color:var(--hint);margin-bottom:4px">К выплате</div>
        <div style="font-size:15px;font-weight:700;color:var(--green)">${fmtA(totalPay)}</div>
      </div>
    </div>
    <button onclick="toggleOpPayDetails()" style="width:100%;background:var(--wa-60);border:1px solid var(--wa-80);color:var(--text);border-radius:12px;padding:10px 12px;font-size:12px;font-weight:700;cursor:pointer">
      ${S.opPayDetailsOpen?"Скрыть детализацию":"Детализация"}
    </button>
    ${S.opPayDetailsOpen?`<div style="margin-top:10px;background:rgba(7,13,25,.22);border:1px solid var(--wa-60);border-radius:14px;padding:10px 12px">
      <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;font-weight:700;margin-bottom:6px">Последние 10 выплат</div>
      ${payRows||`<div style="font-size:12px;color:var(--hint);padding:8px 0">Выплат ещё не было</div>`}
    </div>`:""}
  </div>`;

  const opNotifs = (S.operatorNotifications||[]);
  const opNewCount = opNotifs.filter(n=>n.status==="new").length;
  const opRecent = opNotifs.filter(n=>n.status==="new").slice(0,10);
  const topActions = `<div class="adm-links" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px">
      <button onclick="openOperatorJournal('all')" style="background:rgba(245,158,11,.16);border:1px solid rgba(245,158,11,.36);color:var(--c-fbbf24,#fbbf24);font-size:12px;font-weight:900;padding:10px 8px;border-radius:10px;cursor:pointer">📒 Журнал</button>
      <button onclick="showOperatorNotificationsHistory()" style="background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:11px;font-weight:700;padding:10px 8px;border-radius:10px;cursor:pointer">История</button>
    </div>`;

  const notifCard = `<div class="card" style="margin-bottom:12px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px">
      <div class="ct" style="margin-bottom:0">Уведомления</div>
      <div style="display:flex;align-items:center;gap:8px">
        <span style="font-size:11px;color:${opNewCount?'var(--blue)':'var(--hint)'}">${opNewCount} новых</span>
        <button onclick="markOperatorNotificationsReadAll()" style="background:var(--wa-60);border:1px solid var(--wa-120);color:var(--hint);font-size:10px;font-weight:800;padding:4px 8px;border-radius:999px;cursor:pointer">${opNewCount?"Прочитать все":"Прочитано"}</button>
      </div>
    </div>
    ${opRecent.length?opRecent.map(n=>{
      const detailsLine = n.isShift
        ? `Период ${n.shiftPeriodStart||"-"} - ${n.shiftPeriodEnd||"-"}${(n.shiftDates||[]).length?` · ${n.shiftDates.length} дн.`:""}`
        : `${n.model||"-"} · ${n.type||"-"}${n.subtype?` · ${n.subtype}`:""}${n.amount?` · ${fmtPay(n.amount)}`:""}`;
      const extraDetailsHtml = renderIncomeNoteDetails(n.note || "", {margin:"6px 0 0", size:"10px"});
      const shiftChips = n.isShift && (n.shiftDates||[]).length
        ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">${n.shiftDates.map(ds=>`<span style="font-size:10px;font-weight:700;color:var(--blue);background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.24);padding:2px 7px;border-radius:999px">${ds}</span>`).join("")}</div>`
        : "";
      const isPayrollPaid=(n.kind||"").includes("payroll_paid");
      const isPositive=(n.kind||"").includes("approved")||isPayrollPaid;
      return `<div style="background:${n.kind.includes('rejected')?'rgba(248,113,113,.06)':isPositive?'rgba(74,222,128,.06)':(window.OfUiDesign?OfUiDesign.ink(.03):'rgba(255,255,255,.03)')};border:1px solid ${n.kind.includes('rejected')?'rgba(248,113,113,.2)':isPositive?'rgba(74,222,128,.2)':(window.OfUiDesign?OfUiDesign.ink(.07):'rgba(255,255,255,.07)')};border-radius:11px;padding:8px 9px;margin-bottom:6px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="font-size:12px;font-weight:700">${n.title||"Уведомление"}</div>
        <span style="font-size:10px;color:${n.status==='new'?'var(--blue)':'var(--hint)'}">${n.status==='new'?'новое':'прочитано'}</span>
      </div>
      <div style="font-size:11px;color:var(--hint);margin-top:2px">${n.body||""}</div>
      <div style="font-size:11px;color:var(--text);margin-top:2px">${detailsLine}</div>
      ${extraDetailsHtml}
      ${shiftChips}
      <div style="font-size:10px;color:var(--hint);margin-top:2px">Отправка: ${fmtDT(n.requestedAt||n.createdAt)}${n.decisionAt?` · Решение: ${fmtDT(n.decisionAt)}`:""}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
        ${n.screenToken?`<button onclick="openIncomeScreen('${n.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:6px 9px;border-radius:9px;cursor:pointer">Скрин</button>`:""}
        ${n.operatorTgId?`<button onclick="openTelegramChat(${n.operatorTgId||0},'')" style="background:rgba(14,165,233,.16);border:1px solid rgba(14,165,233,.3);color:var(--c-38bdf8,#38bdf8);font-size:10px;font-weight:700;padding:6px 9px;border-radius:9px;cursor:pointer">✈ Telegram</button>`:""}
      </div>
    </div>`;}).join(""):`<div style="font-size:12px;color:var(--hint);padding:8px 0">Пока нет уведомлений</div>`}
  </div>`;

  el.innerHTML=header+payCard+topActions+renderOperatorPendingCard(op)+notifCard+renderOperatorKpiExecutionCard(op)+_opBonusMount("bonus-mount-profile")+`<div id="shift-cal-container" style="margin-bottom:12px;max-width:100%;overflow:hidden">${buildShiftCalHTML()}</div>`;
  // Spec item 18: the chatter chooses design and theme too (stored in the account).
  if(!S.isAdmin && window.OfUiDesign && typeof OfUiDesign.mountSettings==="function") OfUiDesign.mountSettings(el);
  schedulePersist();
}

// Spec item 3: the chatter's own entries waiting for the admin (payments and KPI). Not part of "Мой доход"
// until approved; an entry leaves the block as soon as the admin decides.
let _opPendingFetchAt = 0;
let _opPendingFetching = false;
function _refreshOperatorPendingEntries(){
  if(_opPendingFetching || Date.now() - _opPendingFetchAt < 15000) return;
  if(!window.MiniAppApi || typeof MiniAppApi.request !== "function") return;
  _opPendingFetching = true;
  MiniAppApi.request(`/api/miniapp/income/pending?_ts=${Date.now()}`, { cache: "no-store" })
    .then((r)=>r.ok ? r.json() : null)
    .then((d)=>{
      if(!d || !d.ok || !Array.isArray(d.entries)) return;
      const next = d.entries.map((e)=>typeof mapIncomeEntryFromApi === "function" ? mapIncomeEntryFromApi(e) : e);
      const sig = (rows)=>JSON.stringify((rows||[]).map(h=>[h._uuid, h.status, h.amt]));
      const changed = sig(next) !== sig(S.opPendingEntries);
      S.opPendingEntries = next;
      if(changed && S.page==="profile" && !S.isAdmin) renderProfile();
    })
    .catch(()=>{})
    .finally(()=>{ _opPendingFetching = false; _opPendingFetchAt = Date.now(); });
}
function renderOperatorPendingCard(op){
  _refreshOperatorPendingEntries();
  const ownId = String(op?._uuid || S.operatorId || "");
  const source = Array.isArray(S.opPendingEntries)
    ? S.opPendingEntries
    : (Array.isArray(INCOME_HISTORY) ? INCOME_HISTORY : []);
  const rows = source
    .filter(h=>String(h.status||"")==="pending_admin" && (!ownId || !h.operatorId || String(h.operatorId)===ownId))
    .sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
  if(!rows.length) return "";
  const total = rows.reduce((s,h)=>s+Math.max(0, Number(h.amt||0)),0);
  const fmtSent = (v)=>{
    const d = new Date(v || "");
    return isNaN(d.getTime()) ? "-" : `${d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"})}, ${d.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit",hour12:false})}`;
  };
  const list = rows.map((h)=>{
    const base = String(h.rawTypeId || h.typeId || "");
    const isKpi = base === "kpi";
    const tag = isKpi
      ? `<span style="font-size:9px;font-weight:900;color:var(--c-c4b5fd,#a78bfa);background:rgba(139,92,246,.14);border:1px solid rgba(139,92,246,.32);padding:2px 6px;border-radius:6px">KPI</span>`
      : `<span style="font-size:9px;font-weight:900;color:var(--gold);background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.34);padding:2px 6px;border-radius:6px">${escapeHtml(base==="standard" ? "OnlyFans" : "Crypto")}</span>`;
    const what = [h.model && h.model!=="-" && h.model!=="\u2014" ? h.model : "", h.subtype || ""].filter(Boolean).join(" · ") || (h.type || "Запись");
    const amt = Number(h.amt || 0);
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--wa-40)">
      <div style="min-width:0">
        <div style="display:flex;align-items:center;gap:6px;min-width:0">${tag}<span style="font-size:12px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(what)}</span></div>
        <div style="font-size:10px;color:var(--hint);margin-top:2px">отправлено ${fmtSent(h.createdAt)}</div>
      </div>
      <div style="font-size:13px;font-weight:900;white-space:nowrap">${amt>0 ? fmtPay(amt) : "-"}</div>
    </div>`;
  }).join("");
  return `<div class="card" style="margin-bottom:12px;border:1.5px solid rgba(245,158,11,.45)">
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:4px">
      <div style="font-size:10px;font-weight:900;letter-spacing:.6px;text-transform:uppercase;color:var(--gold)">На подтверждении</div>
      <div style="font-size:13px;font-weight:900;color:var(--gold);white-space:nowrap">${rows.length} · ${fmtPay(total)}</div>
    </div>
    <div style="font-size:10px;color:var(--hint);margin-bottom:2px">Не входит в доход и выплату, пока админ не подтвердит</div>
    ${list}
  </div>`;
}

// Spec item 19: rating of the chatter's own team for the current period. Only confirmed income (the same
// member metrics that make up the team "Внесено"); no salary or bonus of other chatters is shown.
function operatorTeamMemberMetrics(ownTeam){
  const teamCtx = window.MiniAppStore?.getScreenVm?.("stats")?.team_context;
  if(Array.isArray(teamCtx?.member_metrics) && teamCtx.member_metrics.length) return teamCtx.member_metrics;
  const members = Array.isArray(ownTeam?.members) ? ownTeam.members : [];
  return members.some(m=>m && m.metrics) ? members : [];
}

function renderOperatorTeamRatingCard(op, ownTeam, goalInfo){
  const members = operatorTeamMemberMetrics(ownTeam);
  if(!members.length) return "";
  const rows = members
    .filter(Boolean)
    .map(m=>{
      const mt = m.metrics || {};
      const standard = Number(mt.standard_amount || 0);
      const alt = Number(mt.alt_amount || 0);
      return { m, standard, alt, total: standard + alt, goal: Number(m.target_amount || 0) };
    })
    // Everyone whose income is in the team total stays (so rows add up to "Внесено"); inactive with $0 drop out.
    .filter(r=>r.total > 0 || r.m.is_active !== false)
    .sort((a,b)=>b.total-a.total || String(a.m.name||"").localeCompare(String(b.m.name||""), "ru"));
  if(!rows.length) return "";
  const teamTotal = rows.reduce((s,r)=>s+r.total,0);
  const ownId = String(op?._uuid || S.operatorId || "");
  const ownTg = String(op?.tg || "");
  const medal = (i)=>i===0?"🥇":i===1?"🥈":i===2?"🥉":`${i+1}.`;
  const fmtPeriod = ()=>{
    if(!goalInfo?.from || !goalInfo?.to) return "";
    const f = new Date(goalInfo.from), to = new Date(goalInfo.to);
    return `${f.getDate()}-${to.getDate()}.${String(to.getMonth()+1).padStart(2,"0")}`;
  };
  const list = rows.map((r, i)=>{
    const mine = (ownId && String(r.m.operator_id||"")===ownId) || (ownTg && String(r.m.telegram_id||"")===ownTg);
    const share = teamTotal > 0 ? Math.round(r.total / teamTotal * 100) : 0;
    const goalPct = r.goal > 0 ? Math.min(100, Math.round(r.total / r.goal * 100)) : 0;
    const name = String(r.m.name || "Оператор");
    return `<div style="border:1px solid ${mine ? "rgba(37,99,235,.65)" : "var(--wa-60)"};background:${mine ? "rgba(37,99,235,.08)" : "var(--wa-30, transparent)"};border-radius:12px;padding:10px 11px;margin-top:8px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
        <div style="min-width:0">
          <div style="font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${medal(i)} ${escapeHtml(name)}${mine ? ` <span style="color:var(--hint);font-weight:600">(я)</span>` : ""}</div>
          ${r.goal > 0 ? `<div style="font-size:10px;color:var(--hint);margin-top:2px">цель <span style="color:var(--gold);font-weight:700">${fmtA(r.goal)}</span></div>` : ""}
        </div>
        <div style="text-align:right;white-space:nowrap">
          <div style="font-size:16px;font-weight:900;color:var(--green)">${fmtA(r.total)}</div>
          <div style="font-size:10px;color:var(--hint)">${share}%</div>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:800;letter-spacing:.3px;margin-top:6px;color:var(--hint)">
        <span>ONLYFANS <span style="color:var(--green)">${fmtA(r.standard)}</span></span>
        <span>CRYPTO <span style="color:var(--gold)">${fmtA(r.alt)}</span></span>
      </div>
      ${r.goal > 0 ? `<div style="height:4px;background:var(--wa-70);border-radius:2px;overflow:hidden;margin-top:6px"><div style="height:100%;width:${Math.max(3, goalPct)}%;background:var(--blue);border-radius:2px"></div></div>` : ""}
    </div>`;
  }).join("");
  return `<div class="card" style="margin-bottom:10px">
    <div class="ct" style="margin-bottom:0">Рейтинг${fmtPeriod() ? ` · ${fmtPeriod()}` : ""}</div>
    ${list}
  </div>`;
}

// ── TAB: МОИ УСПЕХИ ──────────────────────────────────────────
function getOperatorTeamContext(op){
  if(!S.isAdmin){
    const statsVm = window.MiniAppStore?.getScreenVm?.("stats");
    const teamCtx = statsVm?.team_context;
    const ownTeam = teamCtx?.primary_team || statsVm?.operator_progress?.team || null;
    if(ownTeam){
      const goalInfo = getGoalPeriodInfoFromDates(ownTeam.goal?.date_from, ownTeam.goal?.date_to);
      return { ownTeam, goalInfo };
    }
  }
  const ctx = typeof getOperatorTeamMember === "function" ? getOperatorTeamMember(op) : null;
  if(ctx && ctx.team){
    const goalInfo = getGoalPeriodInfoFromDates(ctx.team.goal?.date_from, ctx.team.goal?.date_to);
    return { ownTeam: ctx.team, goalInfo };
  }
  const dash = S.teamDashboard || {};
  const teams = Array.isArray(dash.teams) ? dash.teams : [];
  let ownTeam = null;
  if(dash.primary_team_id){
    ownTeam = teams.find(t => String(t.id) === String(dash.primary_team_id)) || null;
  }
  if(!ownTeam && teams.length === 1){
    ownTeam = teams[0];
  }
  const goalInfo = ownTeam
    ? getGoalPeriodInfoFromDates(ownTeam.goal?.date_from, ownTeam.goal?.date_to)
    : getTeamGoalPeriodInfo();
  return { ownTeam, goalInfo };
}

function operatorTeamRankTone(rank){
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  if (rank <= 7) return "green";
  return "red";
}

function resolveOperatorTeamRank(op, ownTeam, totalsByTg){
  const teamMembers = ownTeam && Array.isArray(ownTeam.members) && ownTeam.members.length
    ? ownTeam.members
    : OPS;
  const ranked = (teamMembers || [])
    .filter(member => member && member.is_active !== false)
    .map((member) => {
      const telegramId = String(member.telegram_id || member.tg || "");
      const operatorId = String(member.operator_id || member._uuid || "");
      const earned = totalsByTg.has(telegramId)
        ? totalsByTg.get(telegramId)
        : Number(member.earned || 0);
      return {
        telegramId,
        operatorId,
        name: String(member.name || ""),
        earned,
      };
    })
    .sort((a, b) => (
      (b.earned - a.earned) ||
      a.name.localeCompare(b.name, "ru") ||
      a.telegramId.localeCompare(b.telegramId)
    ));
  const rank = ranked.findIndex(member =>
    member.telegramId === String(op.tg || "") ||
    member.operatorId === String(op._uuid || "")
  ) + 1;
  return {
    rank: Math.max(rank, 1),
    total: Math.max(ranked.length, 1),
  };
}

function renderOperatorTeamRankBadge(rank, total){
  const tone = operatorTeamRankTone(rank);
  return `<span class="goal-rank-badge goal-rank-badge--${tone}">#${rank} из ${total}</span>`;
}

function _renderOpTeamTab(op){
  const hasTeam = typeof operatorHasTeam === "function" ? operatorHasTeam(op) : false;
  const targetInfo=getTeamOperatorTarget(op);
  const { ownTeam, goalInfo } = getOperatorTeamContext(op);
  const dailySeries = buildOperatorGoalPeriodDailySeries(op, goalInfo);
  const vmProgress = typeof getTeamProgressFromVm === "function" ? getTeamProgressFromVm() : null;
  const teamTotal = hasTeam && ownTeam ? Number(ownTeam.metrics?.total_amount || 0) : 0;
  const teamGoal = hasTeam && ownTeam ? Number(ownTeam.goal?.goal_amount || 0) : 0;
  const teamPct = hasTeam && ownTeam ? Number(ownTeam.metrics?.goal_percent || 0) : 0;
  const teamRemaining = Math.max(0, teamGoal - teamTotal);
  const opPeriodEarned=Number(targetInfo.total || dailySeries.totals.reduce((sum, value)=>sum + value, 0) || op.earned || 0);
  const opPersonalGoal=Number(targetInfo.targetAmount||op.goal||0);
  const opRemaining=Math.max(0,opPersonalGoal-opPeriodEarned);
  const opShiftDaysLeft=Number(targetInfo.shiftDaysLeft||0);
  const opDailyNeed=opShiftDaysLeft>0 ? opRemaining/opShiftDaysLeft : 0;
  const pct=opPersonalGoal>0?Math.min(Math.round(opPeriodEarned/opPersonalGoal*100),100):0;
  const opGoalReached=opPersonalGoal>0 && opPeriodEarned>=opPersonalGoal;
  const opGoalTargetColor=opGoalReached?"var(--green)":"var(--orange)";
  const operatorTotals = hasTeam ? (vmProgress?.operatorTotals || TEAM_OPERATOR_PERIOD_TOTALS || []) : [];
  // The badge uses the same confirmed per-member totals as the team card and the rating (spec item 19);
  // team_progress.operators can describe an older agency goal period.
  const memberMetrics = operatorTeamMemberMetrics(ownTeam);
  const totalsByTg = memberMetrics.length
    ? new Map(memberMetrics.map(m=>[String(m.telegram_id||""), Number(m.metrics?.standard_amount||0) + Number(m.metrics?.alt_amount||0)]))
    : new Map(operatorTotals.map(x=>[String(x.telegram_id||""), Number(x.total||0)]));
  const rankInfo = hasTeam ? resolveOperatorTeamRank(op, ownTeam, totalsByTg) : { rank: 0, total: 0 };
  const rankBadge = hasTeam ? renderOperatorTeamRankBadge(rankInfo.rank, rankInfo.total) : "";

  const teamCard=!hasTeam
    ? `<div class="card" style="padding:16px 14px;text-align:center;border-color:rgba(248,113,113,.28);background:rgba(248,113,113,.08);margin-bottom:10px">
      <div style="font-size:28px;margin-bottom:8px">👥</div>
      <div style="font-size:14px;font-weight:800;margin-bottom:6px">Вы не в команде</div>
      <div style="font-size:12px;color:var(--hint);line-height:1.45">Командная цель и рейтинг появятся после добавления в состав команды.</div>
    </div>`
    : ownTeam
    ? renderTeamGoalCardV3(ownTeam, { canEdit:false, showEdit:false, showClose:false, hideWarn:true, hideMetrics:true, headExtra:rankBadge, hideRing:true, headTitle:"Моя команда", goalLabel:"Цель команды" })
    : `<div class="goal-card-v3 team" style="--team-color:var(--blue)">
      <div class="goal-v3-head"><div class="goal-v3-head-main"><div class="goal-v3-head-text"><div class="goal-v3-title">Моя команда</div></div></div><div class="goal-v3-actions">${rankBadge}<div class="goal-v3-period">${goalInfo.daysLeft} дн. осталось</div></div></div>
      ${renderTeamGoalMetricsRow(teamTotal, teamGoal, {hideRing:true, goalLabel:"Цель команды"})}
    </div>`;

  const goalCard=renderOperatorPersonalGoalV3(op, {
    goal: opPersonalGoal,
    earned: opPeriodEarned,
    pct,
    reached: opGoalReached,
    daysLeft: goalInfo.daysLeft,
    shiftDaysLeft: opShiftDaysLeft,
    dailyNeed: opDailyNeed,
    color: op.color || "var(--blue)",
  });

  // Одна длинная плашка — ср/лучший/худший
  const dayRows=dailySeries.rows && dailySeries.rows.length
    ? dailySeries.rows
    : buildDailyRowsFromEntries(
      typeof getOperatorGoalPeriodEntries === "function" ? getOperatorGoalPeriodEntries(op, goalInfo) : getApprovedEntriesByRange(goalInfo.from, goalInfo.to, { opTg: op.tg }),
      goalInfo.from,
      goalInfo.to
    );
  const dData=dayRows.map(r=>Math.round(Number(r.value||0)));
  const avgDay=Math.round(opPeriodEarned/Math.max(dData.length,1));
  const positive=dayRows.filter(r=>Number(r.value||0)>0);
  const bestRow=positive.length?positive.reduce((a,b)=>b.value>a.value?b:a):null;
  const worstRow=positive.length?positive.reduce((a,b)=>b.value<a.value?b:a):null;
  const bestVal=bestRow?Math.round(Number(bestRow.value||0)):0;
  const worstVal=worstRow?Math.round(Number(worstRow.value||0)):0;
  const bestClick=bestRow&&bestVal>0?`showOpDayDetailSheet(${bestRow.date.getDate()}, ${bestRow.date.getFullYear()}, ${bestRow.date.getMonth()})`:"";
  const worstClick=worstRow&&worstVal>0?`showOpDayDetailSheet(${worstRow.date.getDate()}, ${worstRow.date.getFullYear()}, ${worstRow.date.getMonth()})`:"";

  const statStrip=renderPeriodStatsStrip({
    avg: avgDay,
    best: bestVal,
    bestDate: bestRow?bestRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"",
    worst: worstVal,
    worstDate: worstRow?worstRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"",
  }, { bestClick, worstClick });

  // График по дням + кнопка Детали
  const chartCard=`<div class="card" style="margin-bottom:10px">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
      <div class="ct" style="margin-bottom:0">По дням</div>
      <button onclick="showOpAllDaysSheet()" style="background:rgba(37,99,235,.2);border:1px solid rgba(37,99,235,.4);color:var(--blue);font-size:11px;font-weight:700;padding:4px 12px;border-radius:8px;cursor:pointer">Детали</button>
    </div>
    <div style="position:relative;height:120px;width:100%;overflow:hidden"><canvas id="op-prof-chart"></canvas></div>
  </div>`;

  const opMonthEntries = typeof getOperatorGoalPeriodEntries === "function"
    ? getOperatorGoalPeriodEntries(op, goalInfo)
    : getApprovedEntriesByRange(goalInfo.from, goalInfo.to, { opTg: op.tg });

  const teamMemberCtx = getOperatorTeamMember(op);
  const kpiPack = buildKpiRowsForMember(teamMemberCtx?.member, op, goalInfo);
  const kpiCard=`<div class="card" style="margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <span style="font-size:13px;font-weight:700">🎯 KPI периода цели</span>
      <span style="font-size:13px;font-weight:800;color:${kpiPack.hasGoal?"var(--green)":"var(--hint)"}">${kpiPack.hasGoal?`${kpiPack.totalDone}/${kpiPack.totalTarget}`:"KPI цели не заданы"}</span>
    </div>
    ${kpiPack.hasGoal ? kpiPack.rows.map(row=>{
      const reached=row.count>=row.target;
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--wa-50)">
      <span style="font-size:12px;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${row.name}</span>
      <span style="flex-shrink:0;background:${reached?"rgba(34,197,94,.18)":"rgba(34,197,94,.1)"};border:1px solid ${reached?"rgba(34,197,94,.35)":"rgba(34,197,94,.1)"};color:var(--green);font-size:12px;font-weight:900;padding:5px 10px;border-radius:9px">${row.count}/${row.target}</span>
    </div>`;
    }).join("") : `<div style="font-size:12px;color:var(--hint);line-height:1.45">KPI цели не заданы. Попросите тимлида или овнера задать KPI в цели вашей команды.</div>`}
  </div>`;

  const altMap = new Map();
  opMonthEntries.filter(e=>(e.typeId||"")==="alt").forEach(e=>{
    const key = (e.subtype || "Crypto").trim() || "Crypto";
    altMap.set(key, (altMap.get(key) || 0) + Math.max(0, Number(e.amt || 0)));
  });
  const altPay = Array.from(altMap.entries())
    .map(([name, amt])=>({ name, amt }))
    .sort((a,b)=>b.amt-a.amt);
  const altTotal=altPay.reduce((s,p)=>s+p.amt,0);
  const altCard=`<div class="card">
    <div class="ct">Альтернативные платежи</div>
    <div style="font-size:22px;font-weight:800;color:var(--gold);margin-bottom:10px">${fmtA(altTotal)}</div>
    ${altPay.length ? altPay.map(p=>{
      const pctA=altTotal>0?Math.round(p.amt/altTotal*100):0;
      return `<div style="margin-bottom:9px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px">
          <span style="font-size:12px;font-weight:600">${p.name}</span>
          <span style="font-size:12px;font-weight:700;color:var(--gold)">${fmtA(p.amt)} <span style="color:var(--hint);font-weight:400">(${pctA}%)</span></span>
        </div>
        <div style="height:4px;background:var(--wa-70);border-radius:2px;overflow:hidden">
          <div style="height:100%;width:${Math.max(4,pctA)}%;background:#f59e0b;border-radius:2px"></div>
        </div>
      </div>`;
    }).join("") : `<div style="font-size:12px;color:var(--hint)">Альтернативных платежей нет</div>`}
  </div>`;

  const agencyCard = typeof ownerAgencyGoalV3 === "function" ? ownerAgencyGoalV3() : renderAgencyGoalCard();
  const ratingCard = hasTeam ? renderOperatorTeamRatingCard(op, ownTeam, goalInfo) : "";
  // Spec item 9: the same bonus blocks for the chatter and in his card for the teamlead.
   const bonusCard = S.isAdmin
     ? (op && op._uuid && typeof operatorBonusMountHtml === "function" ? operatorBonusMountHtml(op._uuid) : "")
     : _opBonusMount("bonus-mount-goals");
   return `<div class="goal-cards-scope">${agencyCard}${goalCard}${statStrip}${teamCard}${ratingCard}${chartCard}${kpiCard}${bonusCard}${altCard}</div>`;
}

function _drawOpTeamChart(op, retry=0){
  if(_opProfDonut){_opProfDonut.destroy();_opProfDonut=null;}
  if(_opProfChart){_opProfChart.destroy();_opProfChart=null;}
  const cc=document.getElementById("op-prof-chart");
  if(!cc) return;
  const host = cc.parentElement;
  if(host && host.clientWidth < 2 && retry < 4){
    setTimeout(()=>_drawOpTeamChart(op, retry + 1), 60);
    return;
  }
  const targetInfo=getTeamOperatorTarget(op);
  const { goalInfo } = getOperatorTeamContext(op);
  const dailySeries = buildOperatorGoalPeriodDailySeries(op, goalInfo);
  const earned=Number(targetInfo.total || dailySeries.totals.reduce((sum, value)=>sum + value, 0) || op.earned || 0);
  const opGoal=Number(targetInfo.targetAmount||op.goal||0);
  const drawChart = ()=>{
    if(typeof drawGoalPeriodBarChart === "function"){
      _opProfChart = drawGoalPeriodBarChart("op-prof-chart", dailySeries, earned, {
        goalAmount: opGoal,
        daysTotal: goalInfo?.daysTotal,
        periodFrom: goalInfo?.from,
      });
      return;
    }
    if(typeof Chart === "undefined") return;
  const dayRows=dailySeries.rows && dailySeries.rows.length
    ? dailySeries.rows
    : buildDailyRowsFromEntries(
      typeof getOperatorGoalPeriodEntries === "function" ? getOperatorGoalPeriodEntries(op, goalInfo) : getApprovedEntriesByRange(goalInfo.from, goalInfo.to, { opTg: op.tg }),
      goalInfo.from,
      goalInfo.to
    );
  const dLabels=dailySeries.labels && dailySeries.labels.length
    ? dailySeries.labels
    : dayRows.map(r=>r.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}));
  const dData=dailySeries.totals && dailySeries.totals.length
    ? dailySeries.totals
    : dayRows.map(r=>Math.round(Number(r.value||0)));
  const avgVal=Math.round(earned/Math.max(dLabels.length,1));
    _opProfChart=new Chart(cc,{type:"bar",data:{labels:dLabels,datasets:[
      {label:"Факт",data:dData,backgroundColor:"rgba(251,146,60,.55)",borderColor:"#fb923c",borderWidth:1,borderRadius:3},
      {label:"Среднее",data:dLabels.map(()=>avgVal),type:"line",borderColor:(window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"),borderDash:[4,3],borderWidth:1.5,fill:false,pointRadius:0},
    ]},options:{responsive:true,maintainAspectRatio:false,animation:{duration:300},plugins:{legend:{display:false}},scales:{
      x:{grid:{display:false},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"),font:{size:9},maxTicksLimit:10}},
      y:{grid:{color:(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"),font:{size:9},callback:v=>"$"+v}}
    }}});
  };
  if(window.MiniAppChartLoader){
    window.MiniAppChartLoader.ensureChartJs().then(drawChart).catch(()=>{});
  }else{
    drawChart();
  }
}

// ── Детали дней (оператор видит только свою стату) ──
function showOpAllDaysSheet(){
  const op=getCurrentOperator();
  const { goalInfo } = getOperatorTeamContext(op);
  const dailySeries=buildOperatorGoalPeriodDailySeries(op, goalInfo);
  const dayRows=dailySeries.rows && dailySeries.rows.length
    ? dailySeries.rows
    : buildDailyRowsFromEntries(
      typeof getOperatorGoalPeriodEntries === "function" ? getOperatorGoalPeriodEntries(op, goalInfo) : getApprovedEntriesByRange(goalInfo.from, goalInfo.to, { opTg: op.tg }),
      goalInfo.from,
      goalInfo.to
    );
  const positive=dayRows.filter(r=>Number(r.value||0)>0);
  const bestRow=positive.length?positive.reduce((a,b)=>b.value>a.value?b:a):null;
  const worstRow=positive.length?positive.reduce((a,b)=>b.value<a.value?b:a):null;
  const rows=dayRows.map((row)=>{
    const total=Math.round(Number(row.value||0));
    const d=row.date;
    const ds=d.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"});
    const isBest=bestRow && row.key===bestRow.key;
    const isWorst=worstRow && row.key===worstRow.key;
    const click=total>0?`showOpDayDetailSheet(${d.getDate()}, ${d.getFullYear()}, ${d.getMonth()})`:"void 0";
    return `<div onclick="${click}" style="display:flex;justify-content:space-between;align-items:center;padding:10px 8px;border-radius:10px;cursor:${total>0?"pointer":"default"};border-bottom:1px solid var(--wa-40)" ontouchstart="this.style.background=(window.OfUiDesign?OfUiDesign.ink(.06):'rgba(255,255,255,.06)')" ontouchend="this.style.background='transparent'">
      <div style="font-size:13px;color:var(--hint)">${ds}${isBest?" 🔥":isWorst?" 📉":""}</div>
      <div style="display:flex;align-items:center;gap:8px">
        <div style="font-size:14px;font-weight:700;color:${total>0?"var(--blue)":(window.OfUiDesign?OfUiDesign.ink(.2):"rgba(255,255,255,.2)")}">${total>0?fmtA(total):"-"}</div>
        ${total>0?`<span style="color:var(--hint)">›</span>`:""}
      </div>
    </div>`;
  }).join("");
  const myTotal=dayRows.reduce((s,r)=>s+Number(r.value||0),0);
  const rangeLabel=`${goalInfo.from.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"})} - ${goalInfo.to.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"})}`;
  openJournalSubpage("op-all-days", () => `<div class="journal-shell"><div class="journal-header"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px"><div style="font-size:14px;font-weight:900">📅 Мои дни</div></div><div style="display:flex;justify-content:space-between;font-size:12px;color:var(--hint)"><span>${rangeLabel}</span><span>Итого: <b style="color:var(--green)">${fmtA(myTotal)}</b></span></div></div><div class="journal-list">${rows}</div></div>`);
}

function renderOperatorFinanceCalendar(op){
  const offset=Math.min(0, S.opStatsDetailMonthOffset||0);
  S.opStatsDetailMonthOffset=offset;
  const monthDate=new Date(NOW.getFullYear(), NOW.getMonth()+offset, 1);
  const y=monthDate.getFullYear();
  const m=monthDate.getMonth();
  const firstDow=(new Date(y,m,1).getDay()+6)%7;
  const daysInMon=new Date(y,m+1,0).getDate();
  const wk=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const entries=getApprovedEntries({ opTg: op.tg });
  const dailyTotals=_buildDailyTotalsForMonth(entries, monthDate);
  const maxVal=Math.max(...dailyTotals,1);
  let cells="";
  for(let i=0;i<firstDow;i++) cells+=`<div style="aspect-ratio:1;border-radius:8px;background:var(--wa-20)"></div>`;
  for(let d=1; d<=daysInMon; d++){
    const val=dailyTotals[d-1]||0;
    const isFuture=offset===0 && d>NOW.getDate();
    const intensity=val>0?Math.min(val/maxVal,1):0;
    const bg=isFuture?(window.OfUiDesign?OfUiDesign.ink(.03):"rgba(255,255,255,.03)"):val>0?`rgba(37,99,235,${0.1+intensity*0.45})`:(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)");
    const click=(!isFuture && val>0)?`showOpDayDetailSheet(${d}, ${y}, ${m})`:"void 0";
    cells+=`<div onclick="${click}" style="aspect-ratio:1;border-radius:8px;background:${bg};border:1px solid var(--wa-60);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:${(!isFuture && val>0)?"pointer":"default"}"><span style="font-size:9px;color:${isFuture?(window.OfUiDesign?OfUiDesign.ink(.2):"rgba(255,255,255,.2)"):"rgba(255,255,255,.65)"}">${d}</span>${val>0?`<span style="font-size:8px;font-weight:700;color:#fff">$${val>=1000?(val/1000).toFixed(1)+"k":Math.round(val)}</span>`:""}</div>`;
  }
  return `<div style="margin-top:10px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><button onclick="S.opStatsDetailMonthOffset=Math.min(0,(S.opStatsDetailMonthOffset||0)-1);renderStats();" style="background:var(--wa-80);border:1px solid var(--wa-140);color:#fff;border-radius:9px;padding:7px 11px;cursor:pointer">←</button><div style="flex:1;text-align:center;font-size:12px;font-weight:700;color:var(--blue);text-transform:capitalize">${monthDate.toLocaleString("ru-RU",{month:"long",year:"numeric"})}</div><button onclick="if((S.opStatsDetailMonthOffset||0)<0){S.opStatsDetailMonthOffset=(S.opStatsDetailMonthOffset||0)+1;renderStats();}" ${(S.opStatsDetailMonthOffset||0)>=0?"disabled":""} style="background:${(S.opStatsDetailMonthOffset||0)>=0?(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)"):(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)")};border:1px solid var(--wa-140);color:${(S.opStatsDetailMonthOffset||0)>=0?"var(--hint)":"#fff"};border-radius:9px;padding:7px 11px;cursor:${(S.opStatsDetailMonthOffset||0)>=0?"default":"pointer"}">→</button></div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:4px">${wk.map(w=>`<div style="text-align:center;font-size:9px;color:var(--hint);font-weight:600;padding:4px 0">${w}</div>`).join("")}</div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">${cells}</div></div>`;
}

function renderOpStatsDetailToolbar(surface){
  const btn=`<button onclick="S.opStatsDetailOpen=!S.opStatsDetailOpen; ${surface==="profile"?"renderProfile()":"renderStats();"}" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.24);color:var(--blue);font-size:11px;font-weight:800;padding:7px 10px;border-radius:10px;cursor:pointer;white-space:nowrap">${S.opStatsDetailOpen?"Скрыть детализацию":"Быстрая детализация"}</button>`;
  return btn;
}

function showOpDayDetailSheet(dayNum, yearArg=null, monthArg=null){
  const op=getCurrentOperator();
  const y=Number.isInteger(yearArg)?yearArg:NOW.getFullYear();
  const m=Number.isInteger(monthArg)?monthArg:NOW.getMonth();
  const targetStart=new Date(y,m,dayNum,0,0,0,0);
  const targetEnd=new Date(y,m,dayNum,23,59,59,999);
  const mn=targetStart.toLocaleString("ru",{month:"long"});
  const entries=getApprovedEntriesByExplicitRange(targetStart, targetEnd, { opTg: op.tg });
  const dayAmt=entries.reduce((s,e)=>s+Math.max(0,Number(e.amt||0)),0);
  const models = buildModelBreakdown(entries, dayAmt).slice(0,4);
  const types = buildTypeBreakdown(entries, dayAmt);
  const listRows = `
    <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">Модели</div>
    ${models.length ? models.map(m=>`<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--wa-50)">
      <span style="font-size:13px">${m.name}</span>
      <span style="font-size:13px;font-weight:600;color:var(--green)">${fmtA(m.amount)}</span>
    </div>`).join("") : `<div style="font-size:12px;color:var(--hint);padding:6px 0">Нет подтвержденных записей</div>`}
    <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin:10px 0 6px">Типы дохода</div>
    ${types.map(e=>`<div style="display:flex;justify-content:space-between;padding:5px 0">
      <span style="font-size:12px;color:var(--hint)">${escapeHtml(e.name)}</span>
      <span style="font-size:12px;font-weight:600;color:${e.color}">${fmtA(e.amount)} <span style="color:var(--hint);font-weight:400">· ${e.pct}%</span></span>
    </div>`).join("")}
    <div style="display:flex;justify-content:space-between;padding:10px 0 0;border-top:1px solid var(--wa-80);margin-top:6px">
      <span style="font-size:12px;font-weight:700;color:var(--hint)">ИТОГО</span>
      <span style="font-size:16px;font-weight:800;color:var(--green)">${fmtA(dayAmt)}</span>
    </div>`;
  openJournalSubpage(`op-day-${dayNum}`, () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">📅 ${dayNum} ${mn} ${y}: мои данные</div>
      </div>
      <div style="background:rgba(37,99,235,.1);border:1px solid rgba(37,99,235,.22);border-radius:12px;padding:12px 14px">
        <div style="font-size:10px;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">Мой доход за день</div>
        <div style="font-size:28px;font-weight:800;color:var(--green)">${fmtA(dayAmt)}</div>
      </div>
    </div>
    <div class="journal-list">${listRows}</div>
  </div>`, { replace: false });
}

function _opStatsDateToKey(d){
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function _opStatsDateFromKey(v){
  const s=String(v||"").trim();
  let m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(m) return new Date(Number(m[1]), Number(m[2])-1, Number(m[3]));
  m=s.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/);
  if(m) return new Date(Number(m[3]||NOW.getFullYear()), Number(m[2])-1, Number(m[1]));
  return null;
}
function _opStatsFormatDate(d){
  if(!d || isNaN(d.getTime())) return "";
  return d.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"});
}
function _opStatsPeriodLabel(){
  const p=S.opStatsPeriod;
  if(p==="yesterday") return "Вчера";
  if(p==="week") return "Неделя";
  if(p==="month") return "Месяц";
  if(p==="custom"){
    const a=_opStatsDateFromKey(S.opStatsPeriodCustomFrom);
    const b=_opStatsDateFromKey(S.opStatsPeriodCustomTo||S.opStatsPeriodCustomFrom);
    if(a && b) return `${_opStatsFormatDate(a)} - ${_opStatsFormatDate(b)}`;
    return "Период";
  }
  return "Месяц";
}
function _opStatsRange(){
  const p=S.opStatsPeriod;
  const now=new Date();
  if(p==="yesterday"){
    const y=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
    return {from:_startOfDay(y),to:_endOfDay(y)};
  }
  if(p==="week"){
    const from=new Date(now.getFullYear(),now.getMonth(),now.getDate()-6);
    return {from:_startOfDay(from),to:_endOfDay(now)};
  }
  if(p==="custom"){
    const a=_opStatsDateFromKey(S.opStatsPeriodCustomFrom);
    const b=_opStatsDateFromKey(S.opStatsPeriodCustomTo||S.opStatsPeriodCustomFrom);
    if(a && b) return {
      from:_startOfDay(a<=b?a:b),
      to:_endOfDay(a<=b?b:a),
    };
  }
  const from=new Date(now.getFullYear(),now.getMonth(),1);
  return {from:_startOfDay(from),to:_endOfDay(now)};
}
function setOpStatsPeriod(period, surface){
  S.opStatsPeriod=period;
  if(period!=="custom"){
    S.opStatsPeriodCustomFrom="";
    S.opStatsPeriodCustomTo="";
  }
  if(surface==="profile") renderProfile();
  else renderStats();
}
function renderOpStatsPeriodChips(surface){
  const items=[
    {id:"yesterday",l:"Вчера"},
    {id:"week",l:"Неделя"},
    {id:"month",l:"Месяц"},
    {id:"custom",l:"Период"},
  ];
  return `<div style="display:flex;gap:6px;margin-bottom:10px;overflow-x:auto;padding-bottom:2px">
    ${items.map(pp=>{
      const action = pp.id==="custom" ? `showOpCustomPeriodSheet('${surface}')` : `setOpStatsPeriod('${pp.id}','${surface}')`;
      return `<button onclick="${action}"
      style="flex-shrink:0;padding:7px 14px;border-radius:20px;border:1.5px solid ${S.opStatsPeriod===pp.id?"var(--btn)":(window.OfUiDesign?OfUiDesign.ink(.1):"rgba(255,255,255,.1)")};background:${S.opStatsPeriod===pp.id?"rgba(37,99,235,.2)":"transparent"};color:${S.opStatsPeriod===pp.id?"var(--blue)":"var(--hint)"};font-size:12px;font-weight:700;cursor:pointer">${pp.l}</button>`;
    }).join("")}
  </div>`;
}
function opChangeLineHtml(stat){
  if(stat.loading) return "";
  return `<span style="font-size:11px;color:${changeBadgeColor(stat.periodChange)}">${changeBadgeText(stat.periodChange, stat.changeLabel ? "к "+stat.changeLabel : "")}</span>`;
}
function buildOpStatsSummary(op){
  const range=_opStatsRange();
  if(!S.isAdmin && typeof getOwnApprovedEntries === "function"){
    // Counted from the chatter's own entries of exactly this range: the screens carry only the current half.
    const own=getOwnApprovedEntries(range.from, range.to);
    const entries=own || [];
    const total=sumEntriesAmount(entries);
    const dayRows=buildDailyRowsFromEntries(entries, range.from, range.to);
    const days=elapsedDaysInRange(range.from, range.to);
    const positiveRows=dayRows.filter(r=>r.value>0);
    const change=ownChange(range.from, range.to);
    return {
      range, entries, total, dayRows, days, loading:!own,
      avgDay:Math.round(total/days),
      bestRow:positiveRows.length?positiveRows.reduce((x,y)=>y.value>x.value?y:x,positiveRows[0]):null,
      worstRow:positiveRows.length?positiveRows.reduce((x,y)=>y.value<x.value?y:x,positiveRows[0]):null,
      periodChange:change?change.pct:null, changeLabel:change?change.label:"",
    };
  }
  const analytics = !S.isAdmin && typeof getOperatorStatsAnalyticsVm === "function"
    ? getOperatorStatsAnalyticsVm()
    : (!S.isAdmin ? window.MiniAppStore?.getScreenVm?.("stats")?.income_analytics : null);
  const rangeFromKey = dateKey(range.from);
  const rangeToKey = dateKey(range.to);
  const analyticsPeriod = analytics?.period || {};
  const analyticsMatchesRange = analytics
    && String(analyticsPeriod.from || "").slice(0,10) === rangeFromKey
    && String(analyticsPeriod.to || "").slice(0,10) === rangeToKey;
  if(Array.isArray(analytics?.daily)){
    const map = new Map(
      analytics.daily.map(row => [normalizeAnalyticsDayKey(row.day || row.date), Number(row.amount || 0)])
        .filter(([key]) => !!key)
    );
    const dayRows = [];
    for(let d=_startOfDay(range.from); d<=range.to; d.setDate(d.getDate()+1)){
      const key = dateKey(d);
      dayRows.push({ date:new Date(d), value: map.get(key) || 0 });
    }
    const total = analyticsMatchesRange
      ? Number(analytics.total || 0)
      : dayRows.reduce((sum, row) => sum + Number(row.value || 0), 0);
    const days=elapsedDaysInRange(range.from, range.to);
    const avgDay=Math.round(total/days);
    const positiveRows=dayRows.filter(r=>r.value>0);
    const bestRow=positiveRows.length?positiveRows.reduce((a,b)=>b.value>a.value?b:a,positiveRows[0]):null;
    const worstRow=positiveRows.length?positiveRows.reduce((a,b)=>b.value<a.value?b:a,positiveRows[0]):null;
    const prevRange=getPreviousRange(range.from, range.to);
    const prevEntries=typeof getOperatorGoalPeriodEntries === "function"
      ? getOperatorGoalPeriodEntries(op, prevRange)
      : getApprovedEntriesByExplicitRange(prevRange.from, prevRange.to, { opTg: op.tg });
    const monthStart=new Date(NOW.getFullYear(),NOW.getMonth(),1);
    const monthEntries=typeof getOperatorGoalPeriodEntries === "function"
      ? getOperatorGoalPeriodEntries(op, { from: monthStart, to: NOW })
      : getApprovedEntriesByExplicitRange(monthStart, _endOfDay(NOW), { opTg: op.tg });
    return {
      range,
      entries: typeof getOperatorGoalPeriodEntries === "function"
        ? getOperatorGoalPeriodEntries(op, { from: range.from, to: range.to })
        : getApprovedEntriesByExplicitRange(range.from, range.to, { opTg: op.tg }),
      total,
      dayRows,
      days,
      avgDay,
      bestRow,
      worstRow,
      periodChange: analyticsMatchesRange ? analytics.change_percent : changePct(total, sumEntriesAmount(prevEntries)),
      monthChange: analytics.change_percent,
      monthTotal: sumEntriesAmount(monthEntries),
    };
  }
  const entries=typeof getOperatorGoalPeriodEntries === "function"
    ? getOperatorGoalPeriodEntries(op, { from: range.from, to: range.to })
    : getApprovedEntriesByExplicitRange(range.from, range.to, {opTg: op.tg});
  const total=sumEntriesAmount(entries);
  const dayRows=buildDailyRowsFromEntries(entries, range.from, range.to);
  const days=elapsedDaysInRange(range.from, range.to);
  const avgDay=Math.round(total/days);
  const positiveRows=dayRows.filter(r=>r.value>0);
  const bestRow=positiveRows.length?positiveRows.reduce((a,b)=>b.value>a.value?b:a,positiveRows[0]):null;
  const worstRow=positiveRows.length?positiveRows.reduce((a,b)=>b.value<a.value?b:a,positiveRows[0]):null;
  const prev=getPreviousRange(range.from, range.to);
  const prevTotal=sumEntriesAmount(getApprovedEntriesByExplicitRange(prev.from, prev.to, {opTg: op.tg}));
  const periodChange=changePct(total, prevTotal);
  const monthStart=new Date(NOW.getFullYear(),NOW.getMonth(),1);
  const monthEntries=getApprovedEntriesByExplicitRange(monthStart,_endOfDay(NOW),{opTg:op.tg});
  const monthTotal=sumEntriesAmount(monthEntries);
  const prevMonthStart=new Date(NOW.getFullYear(),NOW.getMonth()-1,1);
  const prevMonthEnd=new Date(NOW.getFullYear(),NOW.getMonth(),0,23,59,59,999);
  const prevMonthTotal=sumEntriesAmount(getApprovedEntriesByExplicitRange(prevMonthStart,prevMonthEnd,{opTg:op.tg}));
  const monthChange=changePct(monthTotal, prevMonthTotal);
  return {range,entries,total,dayRows,days,avgDay,bestRow,worstRow,periodChange,monthChange,monthTotal};
}
// Spec item 9: tigers / fixations / current bonus next to the KPI blocks (refreshed in place, no re-render).
function _opBonusMount(id){
  if(S.isAdmin || typeof bonusMountHtml !== "function") return "";
  setTimeout(()=>{ if(typeof mountMyBonus === "function") mountMyBonus(); }, 0);
  return bonusMountHtml(id);
}
function renderOperatorKpiExecutionCard(op){
  if(!op) return "";
  const { goalInfo } = getOperatorTeamContext(op);
  const entries=typeof getOperatorGoalPeriodEntries === "function"
    ? getOperatorGoalPeriodEntries(op, goalInfo)
    : getApprovedEntriesByRange(goalInfo.from, goalInfo.to, {opTg:op.tg});
  const counts=new Map();
  entries.filter(e=>(e.typeId||"")==="kpi").forEach(e=>{
    const key=(e.subtype||"Без подтипа").trim();
    counts.set(key,(counts.get(key)||0)+1);
  });
  const teamMemberCtx = getOperatorTeamMember(op);
  const kpiPack = buildKpiRowsForMember(teamMemberCtx?.member, op, goalInfo);
  if(!kpiPack.hasGoal){
    return `<div class="card" style="margin-bottom:10px">
      <div class="ct" style="margin-bottom:0">KPI выполнение</div>
      <div style="font-size:12px;color:var(--hint);margin-top:8px;line-height:1.45">KPI цели не заданы.</div>
    </div>`;
  }
  kpiPack.rows.forEach(row=>{ counts.set(row.name, row.count); });
  const rows=Array.from(counts.entries())
    .map(([name,done],idx)=>{
      const row = kpiPack.rows.find(r=>r.name===name);
      return {
        name,
        done,
        target: row ? row.target : 0,
        color:MODEL_COLOR_POOL[idx % MODEL_COLOR_POOL.length],
      };
    })
    .sort((a,b)=>b.target-a.target || b.done-a.done || a.name.localeCompare(b.name));
  const totalDone=rows.reduce((s,r)=>s+r.done,0);
  const totalTarget=rows.reduce((s,r)=>s+r.target,0);
  const hasGoal=totalTarget>0;
  return `<div class="card" style="margin-bottom:10px">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
      <div class="ct" style="margin-bottom:0">KPI выполнение</div>
      <span style="background:${hasGoal?"rgba(34,197,94,.14)":(window.OfUiDesign?OfUiDesign.ink(.06):"rgba(255,255,255,.06)")};border:1px solid ${hasGoal?"rgba(34,197,94,.3)":(window.OfUiDesign?OfUiDesign.ink(.1):"rgba(255,255,255,.1)")};color:${hasGoal?"var(--green)":"var(--hint)"};font-size:12px;font-weight:900;padding:5px 10px;border-radius:9px">${hasGoal?`${totalDone}/${totalTarget}`:"цель не задана"}</span>
    </div>
    ${rows.length?rows.map(row=>{
      const reached=row.target>0 && row.done>=row.target;
      const maxDots=Math.max(row.target,row.done,1);
      const dots=Array.from({length:maxDots},(_,i)=>`<span style="width:12px;height:12px;border-radius:50%;display:inline-block;flex-shrink:0;background:${i<row.done?row.color:(window.OfUiDesign?OfUiDesign.ink(.1):"rgba(255,255,255,.1)")}"></span>`).join("");
      return `<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--wa-50)">
        <span style="background:${row.color}22;color:${row.color};font-size:11px;padding:3px 8px;border-radius:7px;min-width:74px;text-align:center;font-weight:700;flex-shrink:0">${row.name}</span>
        <div style="flex:1;display:flex;gap:3px;flex-wrap:wrap">${dots}</div>
        <span style="font-size:12px;font-weight:900;color:${row.target>0?(reached?"var(--green)":"var(--hint)"):"var(--hint)"};min-width:36px;text-align:right">${row.target>0?`${row.done}/${row.target}`:"-"}</span>
      </div>`;
    }).join(""):`<div style="font-size:12px;color:var(--hint)">KPI за период цели нет</div>`}
  </div>`;
}

function _renderOpGoalsTab(op){
  const { goalInfo } = getOperatorTeamContext(op);
  const opMonthEntries = typeof getOperatorGoalPeriodEntries === "function"
    ? getOperatorGoalPeriodEntries(op, goalInfo)
    : getApprovedEntriesByRange(goalInfo.from, goalInfo.to, { opTg: op.tg });
  const kpiMap = new Map();
  opMonthEntries.filter(e=>(e.typeId||"")==="kpi").forEach(e=>{
    const key = (e.subtype || "Без подтипа").trim();
    kpiMap.set(key, (kpiMap.get(key) || 0) + 1);
  });
  const teamMemberCtx = getOperatorTeamMember(op);
  const kpiPack = buildKpiRowsForMember(teamMemberCtx?.member, op, goalInfo);
  const kpi = kpiPack.hasGoal
    ? kpiPack.rows.map((row, idx)=>({
        type: row.name,
        done: row.count,
        target: row.target,
        color: MODEL_COLOR_POOL[idx % MODEL_COLOR_POOL.length],
      }))
    : [];
  const totalDone=kpi.reduce((s,k)=>s+k.done,0);
  const totalTarget=kpi.reduce((s,k)=>s+(k.target||0),0);
  const overallPct=totalTarget>0?Math.min(Math.round(totalDone/totalTarget*100),100):0;

  const overallCard=kpiPack.hasGoal?`<div style="background:rgba(37,99,235,.1);border:1px solid rgba(37,99,235,.22);border-radius:14px;padding:12px 14px;margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <span style="font-size:13px;font-weight:700">🎯 KPI периода цели</span>
      <span style="font-size:14px;font-weight:700;color:${overallPct>=100?"var(--green)":"var(--blue)"}">${overallPct}%</span>
    </div>
    <div style="height:7px;background:var(--wa-80);border-radius:4px;overflow:hidden;margin-bottom:6px">
      <div style="height:100%;width:${Math.min(overallPct,100)}%;background:${overallPct>=100?"var(--green)":"var(--btn)"};border-radius:4px;transition:width .5s"></div>
    </div>
    <div style="font-size:11px;color:var(--hint)">Выполнено ${totalDone} из ${totalTarget} KPI-событий</div>
  </div>`:`<div class="card" style="margin-bottom:10px"><div class="ct" style="margin-bottom:0">🎯 KPI периода цели</div><div style="font-size:12px;color:var(--hint);margin-top:8px;line-height:1.45">KPI цели не заданы.</div></div>`;

  const kpiRows=kpiPack.hasGoal?kpi.map(k=>{
    const maxDots=Math.max(k.target,k.done,1);
    const dots=Array.from({length:maxDots},(_,i)=>
      `<span style="width:14px;height:14px;border-radius:50%;display:inline-block;flex-shrink:0;background:${i<k.done?k.color:(window.OfUiDesign?OfUiDesign.ink(.1):"rgba(255,255,255,.1)")}"></span>`
    ).join("");
    const done=k.target>0 && k.done>=k.target;
    return `<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--wa-50)">
      <span style="background:${k.color}22;color:${k.color};font-size:11px;padding:4px 10px;border-radius:7px;min-width:74px;text-align:center;font-weight:700;flex-shrink:0">${k.type}</span>
      <div style="flex:1;display:flex;gap:3px;flex-wrap:wrap">${dots}</div>
      <span style="font-size:13px;font-weight:700;color:${done?"var(--green)":"var(--hint)"};min-width:32px;text-align:right">${k.done}/${k.target||"-"}</span>
      ${done?`<span style="font-size:13px">✅</span>`:`<span style="font-size:11px;color:var(--hint)">⏳</span>`}
    </div>`;
  }).join(""):"";

  const legend=kpiPack.hasGoal?`<div style="margin-top:12px;font-size:12px;color:var(--hint);display:flex;gap:14px;flex-wrap:wrap">
    <span style="display:flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:50%;background:var(--green);display:inline-block"></span>Выполнено</span>
    <span style="display:flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:50%;background:var(--wa-100);display:inline-block"></span>Осталось</span>
  </div>`:"";

  // ── Статистика ──
  const stat=buildOpStatsSummary(op);
  const total=stat.total;
  const avgDay=stat.avgDay;
  const bestVal=stat.bestRow?stat.bestRow.value:0;
  const worstVal=stat.worstRow?stat.worstRow.value:0;
  const bestDayNum=stat.bestRow?stat.bestRow.date.getDate():0;
  const worstDayNum=stat.worstRow?stat.worstRow.date.getDate():0;
  const bestDayLabel=stat.bestRow?stat.bestRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-";
  const worstDayLabel=stat.worstRow?stat.worstRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-";
  const periodLabel=_opStatsPeriodLabel();
  const chips=renderOpStatsPeriodChips("stats");
  const detailToolbar=`<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap"><div style="flex:1 1 270px;min-width:0;overflow-x:auto">${chips.replace('margin-bottom:10px','margin-bottom:0')}</div>${renderOpStatsDetailToolbar("stats")}</div>`;
  const detailCalendar=S.opStatsDetailOpen?`<div class="card" style="margin-bottom:10px">${renderOperatorFinanceCalendar(op)}</div>`:"";
  const daysListBtn=`<div class="op-stat-days" style="display:flex;justify-content:flex-end;margin:-4px 0 10px"><button onclick="showOpAllDaysSheet()" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.24);color:var(--blue);font-size:11px;font-weight:800;padding:7px 10px;border-radius:10px;cursor:pointer">Список дней</button></div>`;

  const totalCard=`<div class="op-stat-total" style="background:rgba(37,99,235,.1);border:1px solid rgba(37,99,235,.22);border-radius:14px;padding:12px 14px;margin-bottom:10px">
    <div style="font-size:11px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">📊 Статистика · ${periodLabel}</div>
    <div style="font-size:28px;font-weight:800;color:var(--green)">${stat.loading?"...":fmtA(total)}</div>
    <div style="display:flex;gap:10px;margin-top:6px">
      ${opChangeLineHtml(stat)}
    </div>
  </div>`;

  const bestClick=stat.bestRow&&bestVal>0?`showOpDayDetailSheet(${stat.bestRow.date.getDate()}, ${stat.bestRow.date.getFullYear()}, ${stat.bestRow.date.getMonth()})`:"";
  const worstClick=stat.worstRow&&worstVal>0?`showOpDayDetailSheet(${stat.worstRow.date.getDate()}, ${stat.worstRow.date.getFullYear()}, ${stat.worstRow.date.getMonth()})`:"";
  const statStrip=renderPeriodStatsStrip({
    avg: avgDay,
    best: bestVal,
    bestDate: bestDayLabel !== "-" ? bestDayLabel : "",
    worst: worstVal,
    worstDate: worstDayLabel !== "-" ? worstDayLabel : "",
  }, { bestClick, worstClick });

  const _entriesByPeriod = stat.entries;
  const incomeTypes=buildTypeBreakdown(_entriesByPeriod, total);
  const incomeCard=`<div class="card">
    <div class="ct">Структура дохода</div>
    ${incomeTypes.map(it=>{
      const amt=Math.round(it.amount||0);
      return `<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--wa-40)">
        <span style="font-size:14px;flex-shrink:0">${it.icon}</span>
        <div style="flex:1">
          <div style="display:flex;justify-content:space-between;margin-bottom:3px">
            <span style="font-size:12px">${it.name}</span>
            <span style="font-size:12px;font-weight:700;color:${it.color}">${fmtA(amt)} <span style="color:var(--hint);font-weight:400">(${it.pct}%)</span></span>
          </div>
          <div style="height:3px;background:var(--wa-70);border-radius:2px;overflow:hidden">
            <div style="height:100%;width:${Math.max(4,it.pct)}%;background:${it.color};border-radius:2px"></div>
          </div>
        </div>
      </div>`;
    }).join("")}
  </div>`;

  const modelShare=buildModelBreakdown(_entriesByPeriod, total);
  const modCard=`<div class="card">
    <div class="ct">По моделям</div>
    ${modelShare.map(m=>{
      const amt=Math.round(m.amount||0);
      const pctm=Math.round((m.pct||0)*100);
      return `<div style="margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
          <div style="display:flex;align-items:center;gap:6px">
            <span style="width:8px;height:8px;border-radius:50%;background:${m.color};display:inline-block"></span>
            <span style="font-size:13px;font-weight:600">${m.name}</span>
          </div>
          <span style="font-size:13px;font-weight:700;color:var(--green)">${fmtA(amt)} <span style="color:var(--hint);font-weight:400;font-size:11px">(${pctm}%)</span></span>
        </div>
        <div style="height:5px;background:var(--wa-80);border-radius:3px;overflow:hidden">
          <div style="height:100%;width:${Math.max(4,pctm)}%;background:${m.color};border-radius:3px"></div>
        </div>
      </div>`;
    }).join("")}
  </div>`;

  return `<div style="font-size:13px;font-weight:700;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin:0 0 10px">📊 Статистика</div>
    ${detailToolbar}${detailCalendar}${daysListBtn}${totalCard}${statStrip}${incomeCard}${modCard}`;
}

// ── Статистика (в профиле оператора) ─────────────────────────
function _renderOpStatsContent(op){
  const stat=buildOpStatsSummary(op);
  const total=stat.total;
  const avgDay=stat.avgDay;
  const bestVal=stat.bestRow?stat.bestRow.value:0;
  const worstVal=stat.worstRow?stat.worstRow.value:0;
  const bestDayNum=stat.bestRow?stat.bestRow.date.getDate():0;
  const worstDayNum=stat.worstRow?stat.worstRow.date.getDate():0;
  const bestDayLabel=stat.bestRow?stat.bestRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-";
  const worstDayLabel=stat.worstRow?stat.worstRow.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}):"-";

  const opEntries=stat.entries;
  const periodLabel = _opStatsPeriodLabel();
  const chips=renderOpStatsPeriodChips("profile");
  const detailToolbar=`<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap"><div style="flex:1 1 270px;min-width:0;overflow-x:auto">${chips.replace('margin-bottom:10px','margin-bottom:0')}</div>${renderOpStatsDetailToolbar("profile")}</div>`;
  const detailCalendar=S.opStatsDetailOpen?`<div class="card" style="margin-bottom:10px">${renderOperatorFinanceCalendar(op)}</div>`:"";
  const daysListBtn=`<div class="op-stat-days" style="display:flex;justify-content:flex-end;margin:-4px 0 10px"><button onclick="showOpAllDaysSheet()" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.24);color:var(--blue);font-size:11px;font-weight:800;padding:7px 10px;border-radius:10px;cursor:pointer">Список дней</button></div>`;

  const totalCard=`<div class="op-stat-total" style="background:rgba(37,99,235,.1);border:1px solid rgba(37,99,235,.22);border-radius:14px;padding:13px 14px;margin-bottom:10px">
    <div style="font-size:11px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">📊 Статистика · ${periodLabel}</div>
    <div style="font-size:32px;font-weight:800;color:var(--green)">${stat.loading?"...":fmtA(total)}</div>
    <div style="display:flex;gap:10px;margin-top:6px">
      ${opChangeLineHtml(stat)}
    </div>
  </div>`;

  const grid=`<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
    <div class="card" style="margin-bottom:0">
      <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">📊 СР. В ДЕНЬ</div>
      <div style="font-size:18px;font-weight:700;color:var(--green)">${fmtA(avgDay)}</div>
    </div>
    <div class="card" style="margin-bottom:0;cursor:pointer" onclick="showOpDayDetailSheet(${bestDayNum}, ${stat.bestRow?stat.bestRow.date.getFullYear():NOW.getFullYear()}, ${stat.bestRow?stat.bestRow.date.getMonth():NOW.getMonth()})">
      <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">🔥 ЛУЧШИЙ ДЕНЬ</div>
      <div style="font-size:18px;font-weight:700;color:var(--green)">${fmtA(bestVal)}</div>
      <div style="font-size:10px;color:var(--hint);margin-top:2px">${bestDayLabel}${bestDayNum?" →":""}</div>
    </div>
    <div class="card" style="margin-bottom:0;cursor:pointer" onclick="showOpDayDetailSheet(${worstDayNum}, ${stat.worstRow?stat.worstRow.date.getFullYear():NOW.getFullYear()}, ${stat.worstRow?stat.worstRow.date.getMonth():NOW.getMonth()})">
      <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">📉 ХУДШИЙ ДЕНЬ</div>
      <div style="font-size:18px;font-weight:700;color:var(--red)">${fmtA(worstVal)}</div>
      <div style="font-size:10px;color:var(--hint);margin-top:2px">${worstDayLabel}${worstDayNum?" →":""}</div>
    </div>
  </div>`;

  const incomeTypes=buildTypeBreakdown(opEntries, total);
  const incomeCard=`<div class="card">
    <div class="ct">Структура дохода</div>
    ${incomeTypes.map(it=>{
      const amt=Math.round(it.amount||0);
      return `<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid var(--wa-40)">
        <span style="font-size:14px;flex-shrink:0">${it.icon}</span>
        <div style="flex:1">
          <div style="display:flex;justify-content:space-between;margin-bottom:3px">
            <span style="font-size:12px">${it.name}</span>
            <span style="font-size:12px;font-weight:700;color:${it.color}">${fmtA(amt)} <span style="color:var(--hint);font-weight:400">(${it.pct}%)</span></span>
          </div>
          <div style="height:3px;background:var(--wa-70);border-radius:2px;overflow:hidden">
            <div style="height:100%;width:${Math.max(4,it.pct)}%;background:${it.color};border-radius:2px"></div>
          </div>
        </div>
      </div>`;
    }).join("")}
  </div>`;

  const modelShare=buildModelBreakdown(opEntries, total);
  const modCard=`<div class="card">
    <div class="ct">По моделям</div>
    ${modelShare.map(m=>{
      const amt=Math.round(m.amount||0);
      const pctm=Math.round((m.pct||0)*100);
      return `<div style="margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
          <div style="display:flex;align-items:center;gap:6px">
            <span style="width:8px;height:8px;border-radius:50%;background:${m.color};display:inline-block"></span>
            <span style="font-size:13px;font-weight:600">${m.name}</span>
          </div>
          <span style="font-size:13px;font-weight:700;color:var(--green)">${fmtA(amt)} <span style="color:var(--hint);font-weight:400;font-size:11px">(${pctm}%)</span></span>
        </div>
        <div style="height:5px;background:var(--wa-80);border-radius:3px;overflow:hidden">
          <div style="height:100%;width:${Math.max(4,pctm)}%;background:${m.color};border-radius:3px"></div>
        </div>
      </div>`;
    }).join("")}
  </div>`;

  const alltimeCard=`<div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div>
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">🏅 ЗА ВСЁ ВРЕМЯ</div>
        <div style="font-size:22px;font-weight:800;color:var(--green)">${fmtA(op.alltime_earned||0)}</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px;margin-bottom:4px">📅 В КОМАНДЕ</div>
        <div style="font-size:13px;font-weight:600">${workDuration(op.joined)}</div>
        <div style="font-size:10px;color:var(--hint);margin-top:1px">с ${op.joined||"-"}</div>
      </div>
    </div>
  </div>`;

  // Переход к календарю смен — в KPI вкладке
  const calBtn=`<button onclick="S.opGoalTab='kpi';renderStats();setTimeout(()=>{const el=document.getElementById('shift-cal-container');if(el)el.scrollIntoView({behavior:'smooth'});},100)" style="width:100%;display:flex;align-items:center;justify-content:center;gap:8px;background:rgba(37,99,235,.1);border:1.5px solid rgba(37,99,235,.25);color:var(--blue);border-radius:12px;padding:12px;font-size:13px;font-weight:600;cursor:pointer;margin-bottom:10px">
    📅 График смен →
  </button>`;

  return `<div style="font-size:13px;font-weight:700;color:var(--hint);text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px">📊 Статистика</div>
    ${detailToolbar}${detailCalendar}${daysListBtn}${totalCard}${grid}
    <div class="card" style="margin-bottom:10px">
      <div class="ct">По дням</div>
      <div style="position:relative;height:120px;width:100%;overflow:hidden"><canvas id="op-stats-chart"></canvas></div>
    </div>
    ${incomeCard}${modCard}${calBtn}${alltimeCard}`;
}

function _getCustomDays(){
  // Legacy fallback for month-only charts.
  const from=S.opStatsPeriodCustomFrom, to=S.opStatsPeriodCustomTo;
  if(!from) return Array.from({length:DAY_OF_MONTH},(_,i)=>i);
  const parseDay=str=>{
    const d = _opStatsDateFromKey(str);
    if(!d) return 0;
    return d.getDate()-1;
  };
  const f=Math.max(0,parseDay(from)), t=Math.min(DAY_OF_MONTH-1,parseDay(to||from));
  const res=[];for(let i=f;i<=t;i++)res.push(i);
  return res.length?res:Array.from({length:DAY_OF_MONTH},(_,i)=>i);
}

function _opCustomDayFromStr(v){
  const d = _opStatsDateFromKey(v);
  return d ? d.getDate() : null;
}
function _opCustomStrFromDay(d, year=S.opStatsCustomCalYear, month=S.opStatsCustomCalMonth){
  return _opStatsDateToKey(new Date(year, month, d));
}
function _opCustomIncomeDaySet(){
  const op = getCurrentOperator();
  const set = new Set();
  if(!op) return set;
  const y = S.opStatsCustomCalYear, m = S.opStatsCustomCalMonth;
  const entries = typeof getOperatorVmApprovedEntries === "function"
    ? (getOperatorVmApprovedEntries() || [])
    : [];
  entries.forEach(h=>{
    if((h.status||"")!=="approved") return;
    if(String(h.tg)!==String(op.tg)) return;
    const d = _entryDate(h);
    if(!d) return;
    if(d.getFullYear()!==y || d.getMonth()!==m) return;
    set.add(d.getDate());
  });
  return set;
}
function pickOpCustomPeriodDay(day){
  const picked = _opCustomStrFromDay(day);
  const pickedDate = _opStatsDateFromKey(picked);
  const curFromDate = _opStatsDateFromKey(S.opStatsPeriodCustomFrom);
  const curToDate = _opStatsDateFromKey(S.opStatsPeriodCustomTo);
  const curFrom = curFromDate ? curFromDate.getTime() : null;
  const curTo = curToDate ? curToDate.getTime() : null;
  if(!curFrom || (curFrom && curTo)){
    S.opStatsPeriodCustomFrom = picked;
    S.opStatsPeriodCustomTo = "";
  }else{
    if(pickedDate < curFromDate){
      S.opStatsPeriodCustomTo = S.opStatsPeriodCustomFrom;
      S.opStatsPeriodCustomFrom = picked;
    }else{
      S.opStatsPeriodCustomTo = picked;
    }
  }
  showOpCustomPeriodSheet(S.opStatsCustomSurface);
}
function applyOpCustomPeriod(){
  if(!S.opStatsPeriodCustomFrom){
    toast("Выберите хотя бы одну дату");
    return;
  }
  if(!S.opStatsPeriodCustomTo){
    S.opStatsPeriodCustomTo = S.opStatsPeriodCustomFrom;
  }
  S.opStatsPeriod = "custom";
  if(typeof isSubpageStackActive==="function" && isSubpageStackActive() && typeof popSubpage==="function"){
    popSubpage();
  }else{
    closeSheet();
  }
  if(S.opStatsCustomSurface==="profile") renderProfile();
  else renderStats();
}
function shiftOpCustomMonth(delta){
  const d=new Date(S.opStatsCustomCalYear, S.opStatsCustomCalMonth + delta, 1);
  S.opStatsCustomCalYear=d.getFullYear();
  S.opStatsCustomCalMonth=d.getMonth();
  showOpCustomPeriodSheet(S.opStatsCustomSurface);
}
function showOpCustomPeriodSheet(surface="stats"){
  S.opStatsCustomSurface=surface;
  const year=S.opStatsCustomCalYear, month=S.opStatsCustomCalMonth;
  const firstDow=(new Date(year,month,1).getDay()+6)%7;
  const daysInMon=new Date(year,month+1,0).getDate();
  const wk=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const fromDate=_opStatsDateFromKey(S.opStatsPeriodCustomFrom);
  const toDate=_opStatsDateFromKey(S.opStatsPeriodCustomTo||S.opStatsPeriodCustomFrom);
  const hasData=_opCustomIncomeDaySet();
  let cells="";
  for(let i=0;i<firstDow;i++) cells+=`<div style="aspect-ratio:1"></div>`;
  for(let d=1;d<=daysInMon;d++){
    const cellDate=new Date(year,month,d);
    const inRange = fromDate && toDate && cellDate>=new Date(Math.min(fromDate,toDate)) && cellDate<=new Date(Math.max(fromDate,toDate));
    const marked = hasData.has(d);
    cells+=`<button onclick="pickOpCustomPeriodDay(${d})" style="position:relative;aspect-ratio:1;border-radius:10px;border:1px solid ${inRange?"rgba(96,165,250,.45)":(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)")};background:${inRange?"rgba(37,99,235,.18)":(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")};color:${inRange?"var(--blue)":"var(--text)"};font-size:12px;font-weight:${inRange?"800":"600"};cursor:pointer">
      ${d}
      ${marked?`<span style="position:absolute;left:50%;bottom:5px;transform:translateX(-50%);width:6px;height:6px;border-radius:50%;background:#22c55e;box-shadow:0 0 6px rgba(34,197,94,.55)"></span>`:""}
    </button>`;
  }
  const rangeTxt = S.opStatsPeriodCustomFrom
    ? `${_opStatsFormatDate(_opStatsDateFromKey(S.opStatsPeriodCustomFrom))}${S.opStatsPeriodCustomTo?` - ${_opStatsFormatDate(_opStatsDateFromKey(S.opStatsPeriodCustomTo))}`:""}`
    : "Не выбран";
  openJournalSubpage(`op-custom-period-${surface}`, () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900">📅 Период: моя статистика</div>
      <div style="font-size:11px;color:var(--hint);margin-top:4px">Выберите диапазон дат</div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px;padding:8px 10px;background:rgba(37,99,235,.08);border:1px solid rgba(37,99,235,.2);border-radius:10px">
        <span style="font-size:11px;color:var(--hint);text-transform:uppercase;letter-spacing:.4px">Период</span>
        <span style="font-size:12px;font-weight:800;color:var(--blue)">${rangeTxt}</span>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-top:10px">
        <button onclick="shiftOpCustomMonth(-1)" style="background:var(--wa-60);border:1px solid var(--wa-120);color:var(--text);border-radius:9px;padding:7px 10px;font-size:13px;font-weight:800;cursor:pointer">‹</button>
        <div style="font-size:12px;font-weight:800;text-transform:capitalize">${new Date(year,month,1).toLocaleDateString("ru-RU",{month:"long",year:"numeric"})}</div>
        <button onclick="shiftOpCustomMonth(1)" style="background:var(--wa-60);border:1px solid var(--wa-120);color:var(--text);border-radius:9px;padding:7px 10px;font-size:13px;font-weight:800;cursor:pointer">›</button>
      </div>
    </div>
    <div class="journal-list">
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:6px">${wk.map(w=>`<div style="text-align:center;font-size:10px;color:var(--hint);font-weight:700">${w}</div>`).join("")}</div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${cells}</div>
      <div style="font-size:11px;color:var(--hint);margin-top:10px">Зелёная точка: в этот день есть подтверждённые записи.</div>
    </div>
    <div class="journal-footer" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <button class="sheetbtn" style="margin:0" onclick="applyOpCustomPeriod()">Применить</button>
      <button class="sheetbtn cancel" style="margin:0" onclick="S.opStatsPeriodCustomFrom='';S.opStatsPeriodCustomTo='';showOpCustomPeriodSheet(S.opStatsCustomSurface)">Сбросить</button>
    </div>
  </div>`);
}

// ═══════════════════════════════════════════════════════════════
// SHIFT CALENDAR (inline, operator profile KPI tab)
// ═══════════════════════════════════════════════════════════════

// Template: generate from existing SHIFTS data (day-of-week → approximate days)
function initMyShifts(){
  if(S.myShifts) return;
  const mine = (SHIFT_SUBMISSIONS||[])
    .filter(s=>String(s.operator_id||"")===String(S.operatorId||""))
    .sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")));
  const last = mine[0];
  const st = last?.status || "";
  const dates = Array.isArray(last?.payload_json?.dates) ? last.payload_json.dates : [];
  S.myShifts = (st==="submitted" || st==="rework") ? new Set(dates) : new Set();
  S.shiftDraftSourceId = String(last?.id || "");
  if(dates.length){
    const minOffset = Math.min(...dates.map(getShiftWeekOffsetFromKey));
    S.shiftCalDraftOffset = Number.isFinite(minOffset) ? minOffset : 0;
  }
}

function getShiftKey(dt){
  return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,"0")}-${String(dt.getDate()).padStart(2,"0")}`;
}

function getWeekStart(offset=0){
  const now=new Date();
  const base=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const dow=(base.getDay()+6)%7;
  base.setDate(base.getDate()-dow+(offset*7));
  base.setHours(0,0,0,0);
  return base;
}

function getShiftWeekOffsetFromKey(key){
  const dt = new Date(String(key).slice(0,10)+"T00:00:00");
  if(Number.isNaN(dt.getTime())) return 0;
  const base = getWeekStart(0).getTime();
  return Math.floor((dt.getTime() - base) / (7*24*60*60*1000));
}

function getApprovedShiftKeysForMe(){
  const latestByDate = new Map();
  (SHIFT_SUBMISSIONS||[])
    .filter(s=>String(s.operator_id||"")===String(S.operatorId||""))
    .slice()
    .sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))
    .forEach(s=>{
      const status = s.status || "";
      const dates = Array.isArray(s.payload_json?.dates) ? s.payload_json.dates : [];
      dates.forEach(ds=>{
        const key=String(ds).slice(0,10);
        if(key && !latestByDate.has(key)) latestByDate.set(key, status);
      });
    });
  return Array.from(latestByDate.entries())
    .filter(([,status])=>status==="approved")
    .map(([key])=>key)
    .sort();
}

function groupShiftKeysByWeek(keys){
  const groups = new Map();
  (keys||[]).forEach(k=>{
    const off = getShiftWeekOffsetFromKey(k);
    if(!groups.has(off)) groups.set(off, []);
    groups.get(off).push(k);
  });
  return Array.from(groups.entries())
    .sort((a,b)=>a[0]-b[0])
    .map(([offset, dates])=>({offset, dates: dates.sort(), set: new Set(dates)}));
}

function getNextShiftDraftOffset(){
  const groups = groupShiftKeysByWeek(getApprovedShiftKeysForMe());
  const last = groups.length ? groups[groups.length-1].offset : -1;
  return Math.max(0, last + 1);
}

function buildShiftCalHTML(){
  return buildShiftWeekCalHTML();
}

function buildShiftCalHTMLLegacy(){
  initMyShifts();
  const year=S.shiftCalYear, month=S.shiftCalMonth;
  const daysInMon=new Date(year,month+1,0).getDate();
  const firstDow=(new Date(year,month,1).getDay()+6)%7;
  const wk=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const monthName=new Date(year,month,1).toLocaleString("ru",{month:"long",year:"numeric"});
  const isCurrentMonth=(year===NOW.getFullYear()&&month===NOW.getMonth());

  // Other shifts (for coloring)
  const otherColors={};
  if(S.showOtherShifts && S.otherShiftsVisible.size>0){
    S.otherShiftsVisible.forEach(tg=>{
      const op=OPS.find(o=>o.tg===tg);
      if(!op) return;
      const opShifts=SHIFTS[tg]||{};
      for(let d=1;d<=daysInMon;d++){
        const dow=(new Date(year,month,d).getDay()+6)%7;
        if(opShifts[getShiftKey(dt)]){
          if(!otherColors[d]) otherColors[d]=[];
          otherColors[d].push(op.color);
        }
      }
    });
  }

  let cells="";
  for(let i=0;i<firstDow;i++) cells+=`<div style="aspect-ratio:1"></div>`;
  for(let d=1;d<=daysInMon;d++){
    const isShift=S.myShifts.has(d);
    const isToday=isCurrentMonth&&d===NOW.getDate();
    const isPast=isCurrentMonth&&d<NOW.getDate();
    const others=otherColors[d]||[];
    const canEdit=!S.shiftsSubmitted||S.shiftsEditing;

    // Build color segments: my shift (blue) + others
    const allColors=(isShift?["#2563eb"]:[] ).concat(others);
    let cellBg;
    if(allColors.length===0){
      cellBg=isPast?(window.OfUiDesign?OfUiDesign.ink(.03):"rgba(255,255,255,.03)"):(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)");
    } else if(allColors.length===1){
      cellBg=allColors[0]+"99";
    } else {
      const stops=[];
      allColors.forEach((c,i)=>{
        const f=Math.round(i/allColors.length*100);
        const t=Math.round((i+1)/allColors.length*100);
        stops.push(`${c}bb ${f}%`,`${c}bb ${t}%`);
      });
      cellBg=`linear-gradient(90deg,${stops.join(",")})`;
    }
    const numColor=allColors.length>0?"#fff":isToday?"var(--blue)":isPast?(window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"):"rgba(255,255,255,.55)";

    cells+=`<div onclick="${canEdit?`toggleShiftDay(${d})`:"void 0"}"
      style="aspect-ratio:1;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;position:relative;cursor:${canEdit?"pointer":"default"};
      background:${cellBg};
      border:2px solid ${isToday?"var(--blue)":isShift?"rgba(96,165,250,.5)":"transparent"};
      transition:transform .1s"
      ${canEdit?`ontouchstart="this.style.transform='scale(.92)'" ontouchend="this.style.transform='scale(1)'"`:""}>
      <span style="font-size:10px;font-weight:${isToday?"700":"400"};color:${numColor};text-shadow:${allColors.length>0?"0 1px 2px rgba(0,0,0,.6)":""}">${d}</span>
      ${isShift?`<span style="font-size:7px;color:var(--wa-850);text-shadow:0 1px 2px rgba(0,0,0,.5)">✓</span>`:""}
    </div>`;
  }

  const statusBg=S.shiftsSubmitted&&!S.shiftsEditing?"rgba(74,222,128,.1)":"rgba(37,99,235,.08)";
  const statusBorder=S.shiftsSubmitted&&!S.shiftsEditing?"rgba(74,222,128,.3)":"rgba(37,99,235,.2)";
  const statusText=S.shiftsSubmitted&&!S.shiftsEditing
    ?`<span style="color:var(--green);font-size:12px;font-weight:700">✓ График утверждён</span>`
    :S.shiftsEditing
    ?`<span style="color:var(--orange);font-size:12px;font-weight:700">✏️ Редактирование...</span>`
    :`<span style="color:var(--hint);font-size:12px">Отметьте рабочие дни</span>`;

  return `<div style="background:var(--sec);border-radius:16px;padding:14px;margin-bottom:10px">

    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
      <button onclick="navShiftCal(-1)" style="background:var(--wa-60);border:none;color:#fff;width:34px;height:34px;border-radius:10px;cursor:pointer;font-size:16px;display:flex;align-items:center;justify-content:center">‹</button>
      <span style="font-size:14px;font-weight:700;text-transform:capitalize">${monthName}</span>
      <button onclick="navShiftCal(1)" style="background:var(--wa-60);border:none;color:#fff;width:34px;height:34px;border-radius:10px;cursor:pointer;font-size:16px;display:flex;align-items:center;justify-content:center">›</button>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:6px">
        <span style="width:12px;height:12px;border-radius:3px;background:rgba(37,99,235,.5);display:inline-block"></span>
        <span style="font-size:11px;color:var(--hint)">Мои смены: <b style="color:var(--text)">${S.myShifts.size}</b></span>
      </div>
      <button id="other-shifts-btn" onclick="showOtherShiftsSelector(this)" style="display:flex;align-items:center;gap:5px;background:${S.showOtherShifts?"rgba(37,99,235,.2)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1.5px solid ${S.showOtherShifts?"var(--btn)":(window.OfUiDesign?OfUiDesign.ink(.1):"rgba(255,255,255,.1)")};color:${S.showOtherShifts?"var(--blue)":"var(--hint)"};font-size:11px;font-weight:600;padding:5px 10px;border-radius:8px;cursor:pointer">
        👥 Коллеги ${S.showOtherShifts&&S.otherShiftsVisible.size>0?`<span style="background:var(--btn);color:#fff;border-radius:4px;padding:0 4px;font-size:10px">${S.otherShiftsVisible.size}</span>`:""}
      </button>
    </div>

    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:3px;margin-bottom:3px">
      ${wk.map(w=>`<div style="text-align:center;font-size:9px;color:var(--hint);font-weight:600;padding:3px 0">${w}</div>`).join("")}
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:3px;margin-bottom:12px">${cells}</div>

    <div style="background:${statusBg};border:1px solid ${statusBorder};border-radius:10px;padding:8px 12px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between">
      ${statusText}
      <span style="font-size:11px;color:var(--hint)">${S.myShifts.size} дн.</span>
    </div>

    <div style="display:flex;gap:8px">
      ${(!S.shiftsSubmitted||S.shiftsEditing)?`
        <button onclick="submitShifts()" style="flex:2;background:var(--btn);color:#fff;border:none;border-radius:12px;padding:12px;font-size:14px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px">
          ✅ Утвердить
        </button>
        <button onclick="resetShifts()" style="flex:1;background:var(--wa-60);border:1.5px solid var(--wa-100);color:var(--hint);border-radius:12px;padding:12px;font-size:13px;font-weight:600;cursor:pointer">
          🔄 Сбросить
        </button>
      `:`
        <button onclick="editShifts()" style="flex:1;background:rgba(37,99,235,.15);border:1.5px solid rgba(37,99,235,.3);color:var(--blue);border-radius:12px;padding:12px;font-size:13px;font-weight:600;cursor:pointer">
          ✏️ Изменить
        </button>
      `}
    </div>
  </div>`;
}

function buildShiftWeekCalHTML(){
  initMyShifts();
  const wk=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  const now=new Date();
  const todayKey=getShiftKey(now);
  const todayDate=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const approvedGroups=groupShiftKeysByWeek(getApprovedShiftKeysForMe());
  const pending=(SHIFT_SUBMISSIONS||[])
    .filter(s=>String(s.operator_id||"")===String(S.operatorId||"") && (s.status||"")==="submitted")
    .sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))[0] || null;
  const pendingDates=Array.isArray(pending?.payload_json?.dates) ? pending.payload_json.dates : [];
  const hasApproved=approvedGroups.length>0;
  const isEditingApproved=!!S.shiftEditApproved;
  const pickerOpen=!!S.shiftPickerOpen || !!pending || isEditingApproved;

  function weekDays(offset){
    const start=getWeekStart(offset);
    return Array.from({length:7},(_,i)=>{ const d=new Date(start); d.setDate(start.getDate()+i); return d; });
  }
  function weekTitle(offset){
    const days=weekDays(offset);
    const fmt=d=>`${d.getDate()} ${d.toLocaleString("ru",{month:"short"})}`;
    return `${fmt(days[0])} - ${fmt(days[6])}`;
  }
  function renderWeekCard({offset, selectedSet, mode, title}){
    const editable=mode==="edit";
    const pendingMode=mode==="pending";
    const approvedMode=mode==="approved";
    const days=weekDays(offset);
    const bg=approvedMode?"rgba(74,222,128,.07)":pendingMode?"rgba(245,158,11,.08)":(window.OfUiDesign?OfUiDesign.ink(.035):"rgba(255,255,255,.035)");
    const border=approvedMode?"rgba(74,222,128,.24)":pendingMode?"rgba(245,158,11,.25)":(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)");
    const activeBg=approvedMode?"rgba(74,222,128,.22)":pendingMode?"rgba(245,158,11,.22)":"rgba(116,196,160,.18)";
    const activeBorder=approvedMode?"rgba(74,222,128,.55)":pendingMode?"rgba(245,158,11,.48)":"rgba(116,196,160,.48)";
    const activeColor=approvedMode?"#a8edc5":pendingMode?"#ffd28a":"#a8edc5";
    const cells=days.map(dt=>{
      const key=getShiftKey(dt);
      const selected=selectedSet.has(key);
      const isPast=dt<todayDate;
      const disabled=editable && !isEditingApproved && isPast;
      const clickable=editable && !disabled;
      const cellBg=selected?activeBg:(disabled?(window.OfUiDesign?OfUiDesign.ink(.025):"rgba(255,255,255,.025)"):(window.OfUiDesign?OfUiDesign.ink(.045):"rgba(255,255,255,.045)"));
      const cellBorder=selected?activeBorder:(key===todayKey?"rgba(157,189,255,.55)":(window.OfUiDesign?OfUiDesign.ink(.06):"rgba(255,255,255,.06)"));
      const color=selected?activeColor:(disabled?(window.OfUiDesign?OfUiDesign.ink(.24):"rgba(255,255,255,.24)"):key===todayKey?"var(--blue)":"rgba(255,255,255,.72)");
      return `<button type="button" ${clickable?`onclick="toggleShiftDay('${key}',event)"`:"disabled"}
        style="appearance:none;-webkit-appearance:none;width:100%;min-width:0;aspect-ratio:1;border-radius:10px;display:flex;align-items:center;justify-content:center;background:${cellBg};border:1px solid ${cellBorder};padding:0;min-height:34px;cursor:${clickable?"pointer":"default"};touch-action:manipulation;-webkit-tap-highlight-color:transparent;user-select:none">
        <span style="font-size:13px;font-weight:${selected?"900":"700"};color:${color}">${selected?"✓":dt.getDate()}</span>
      </button>`;
    }).join("");
    return `<div style="background:${bg};border:1px solid ${border};border-radius:14px;padding:9px;margin-bottom:9px;max-width:100%;overflow:hidden;box-sizing:border-box">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="font-size:12px;font-weight:800;color:var(--text)">${title}</div>
        <div style="font-size:10px;color:var(--hint);white-space:nowrap">${weekTitle(offset)}</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;margin-bottom:5px">${wk.map(w=>`<div style="text-align:center;font-size:10px;color:var(--hint);font-weight:700">${w}</div>`).join("")}</div>
      <div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px">${cells}</div>
    </div>`;
  }

  const approvedHtml=approvedGroups.map((g,i)=>renderWeekCard({
    offset:g.offset,
    selectedSet:isEditingApproved?S.myShifts:g.set,
    mode:isEditingApproved?"edit":"approved",
    title:i===0?"Утвержденная неделя":`Утвержденная неделя ${i+1}`
  })).join("");

  let editOffsets=[];
  if(isEditingApproved && approvedGroups.length){
    editOffsets=approvedGroups.map(g=>g.offset);
  }else if(pending){
    const offs=pendingDates.map(getShiftWeekOffsetFromKey);
    const unique=[...new Set(offs.filter(Number.isFinite))].sort((a,b)=>a-b);
    editOffsets=unique.length?unique:[0];
  }else if(pickerOpen){
    const first=S.shiftCalDraftOffset||0;
    const count=Math.max(1,S.shiftCalWeeksVisible||1);
    editOffsets=Array.from({length:count},(_,i)=>first+i);
  }
  const editHtml=editOffsets.map((off,i)=>renderWeekCard({
    offset:off,
    selectedSet:pending?new Set(pendingDates):S.myShifts,
    mode:pending?"pending":"edit",
    title:pending?"На утверждении":(isEditingApproved?`Редактирование ${i+1}`:"Выбор смен")
  })).join("");

  const selectedCount=[...(S.myShifts||new Set())].length;
  const currentWeekApproved=approvedGroups.some(g=>g.offset===0);
  const canChooseCurrent=!pickerOpen && !pending && !currentWeekApproved;
  const chooseBtn=canChooseCurrent
    ? `<button type="button" onclick="startShiftPickCurrentWeek()" style="width:100%;background:var(--btn);border:none;color:#fff;border-radius:12px;padding:12px;font-size:13px;font-weight:800;cursor:pointer;touch-action:manipulation">Выбрать смены</button>`
    : "";
  const actionBtns=(!pending && pickerOpen)
    ? `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px">
        <button type="button" onclick="addNextShiftWeek()" style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.28);color:var(--green);border-radius:12px;padding:11px 8px;font-size:12px;font-weight:900;cursor:pointer">+ неделя</button>
        <button type="button" onclick="removeNextShiftWeek()" ${(S.shiftCalWeeksVisible||1)<=1?'disabled style="background:var(--wa-40);border:1px solid var(--wa-80);color:var(--wa-280);border-radius:12px;padding:11px 8px;font-size:12px;font-weight:800;cursor:default"':'style="background:var(--wa-60);border:1px solid var(--wa-120);color:var(--hint);border-radius:12px;padding:11px 8px;font-size:12px;font-weight:800;cursor:pointer"'}>- неделя</button>
        <button type="button" onclick="submitShifts()" ${selectedCount===0?'disabled style="grid-column:1/-1;background:rgba(74,222,128,.16);color:var(--wa-450);border:none;border-radius:12px;padding:12px;font-size:13px;font-weight:800;cursor:default"':'style="grid-column:1/-1;background:var(--green);color:#0b1a14;border:none;border-radius:12px;padding:12px;font-size:13px;font-weight:900;cursor:pointer;touch-action:manipulation"'}>Отправить на утверждение</button>
      </div>`
    : "";
  const approvedBtns=hasApproved && !pending && !pickerOpen
    ? `<div style="display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-top:8px">
        <button type="button" onclick="startShiftPickNextWeek()" style="background:rgba(37,99,235,.15);border:1px solid rgba(37,99,235,.28);color:var(--blue);border-radius:12px;padding:12px;font-size:13px;font-weight:800;cursor:pointer">Добавить смены</button>
      </div>`
    : "";
  const pendingHint=pending?`<div style="background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.22);color:var(--c-ffd28a,#ffd28a);border-radius:12px;padding:9px 10px;font-size:12px;font-weight:800;margin-top:8px">Ожидает подтверждения админа</div>`:"";

  return `<div style="background:var(--sec);border-radius:16px;padding:10px;margin-bottom:10px;max-width:100%;overflow:hidden;box-sizing:border-box">
    ${approvedHtml}
    ${editHtml}
    ${chooseBtn}
    ${actionBtns}
    ${approvedBtns}
    ${pendingHint}
  </div>`;
}

function renderShiftCal(){
  const c=document.getElementById("shift-cal-container");
  if(c) c.innerHTML=buildShiftCalHTML();
}

function addNextShiftWeek(){
  if(S.shiftsSubmitted && !S.shiftsEditing){
    toast("Текущая заявка уже отправлена. Дождитесь решения админа или нажмите Изменить расписание.");
    return;
  }
  S.shiftCalWeeksVisible=Math.max(1,(S.shiftCalWeeksVisible||1)+1);
  renderShiftCal();
}

function startShiftPickCurrentWeek(){
  S.shiftPickerOpen=true;
  S.shiftEditApproved=false;
  S.shiftsSubmitted=false;
  S.shiftsEditing=false;
  S.shiftCalDraftOffset=0;
  S.shiftCalWeeksVisible=1;
  S.myShifts=new Set();
  S.shiftDraftDirty=true;
  S.shiftDraftSourceId="";
  renderShiftCal();
}

function startShiftPickNextWeek(){
  S.shiftPickerOpen=true;
  S.shiftEditApproved=false;
  S.shiftsSubmitted=false;
  S.shiftsEditing=false;
  S.shiftCalDraftOffset=getNextShiftDraftOffset();
  S.shiftCalWeeksVisible=1;
  S.myShifts=new Set();
  S.shiftDraftDirty=true;
  S.shiftDraftSourceId="";
  renderShiftCal();
}

function removeNextShiftWeek(){
  if(S.shiftsSubmitted && !S.shiftsEditing) return;
  S.shiftCalWeeksVisible=Math.max(1,(S.shiftCalWeeksVisible||1)-1);
  renderShiftCal();
}

function toggleOpPayDetails(){
  S.opPayDetailsOpen=!S.opPayDetailsOpen;
  renderProfile();
}

function navShiftCal(delta){
  S.shiftCalWeekOffset=(S.shiftCalWeekOffset||0)+delta;
  renderShiftCal();
}

function toggleShiftDay(d, ev){
  if(ev){
    ev.preventDefault();
    ev.stopPropagation();
  }
  if(!S.myShifts) initMyShifts();
  if(typeof S.shiftCalDraftOffset!=="number") S.shiftCalDraftOffset = 0;
  if(S.myShifts.has(d)) S.myShifts.delete(d);
  else S.myShifts.add(d);
  S.shiftDraftDirty = true;
  renderShiftCal();
}

async function submitShifts(){
  if(!S.myShifts || S.myShifts.size===0){
    toast("Сначала выберите смены");
    return;
  }
  try{
    const base=getWeekStart(S.shiftCalDraftOffset||0);
    const limit=getWeekStart((S.shiftCalDraftOffset||0)+(S.shiftCalWeeksVisible||1));
    const dates=[...S.myShifts].filter(k=>{
      const dt=new Date(k+"T00:00:00");
      return dt>=base && dt<limit;
    }).sort();
    if(!dates.length){
      toast("Выберите смены в новой заявке");
      return;
    }
    const r=await ShiftApi.submit({ dates });
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не удалось отправить расписание")); return; }
    S.shiftsSubmitted=true;
    S.shiftsEditing=false;
    S.shiftPickerOpen=true;
    S.shiftEditApproved=false;
    S.shiftDraftDirty=false;
    S.shiftDraftSourceId=String(d.submission?.id||S.shiftDraftSourceId||"");
    await (typeof loadShiftsDomain === "function" ? loadShiftsDomain(true) : loadShifts());
    toast(`Расписание на ${S.shiftCalWeeksVisible||1} нед. отправлено на утверждение ✓`);
    renderShiftCal();
  }catch(e){
    toast("Ошибка соединения");
  }
}

function editShifts(){
  const approved=getApprovedShiftKeysForMe();
  S.shiftEditApproved=true;
  S.shiftPickerOpen=true;
  S.shiftsEditing=false;
  S.shiftsSubmitted=false;
  S.myShifts = new Set(approved);
  S.shiftDraftDirty = true;
  S.shiftDraftSourceId = "";
  S.shiftCalDraftOffset = approved.length ? Math.min(...approved.map(getShiftWeekOffsetFromKey)) : 0;
  S.shiftCalWeeksVisible = Math.max(1, groupShiftKeysByWeek(approved).length);
  renderShiftCal();
}

function resetShifts(){
  S.myShifts=new Set();
  S.shiftsSubmitted=false;
  S.shiftsEditing=false;
  S.shiftDraftDirty=true;
  S.shiftCalWeeksVisible=1;
  S.shiftCalDraftOffset = getNextShiftDraftOffset();
  renderShiftCal();
}

function _buildOpPopoverRows(){
  const meTg = S.meTg || getCurrentOperator()?.tg;
  return OPS.filter(o=>o.tg!==meTg).map(op=>{
    const checked=S.otherShiftsVisible.has(op.tg);
    return `<div onclick="toggleOtherShiftOp(${op.tg})"
      style="display:flex;align-items:center;gap:10px;padding:8px 6px;border-radius:8px;cursor:pointer;transition:background .1s"
      ontouchstart="this.style.background=(window.OfUiDesign?OfUiDesign.ink(.06):'rgba(255,255,255,.06)')" ontouchend="this.style.background='transparent'">
      <span style="width:10px;height:10px;border-radius:3px;background:${op.color};display:inline-block;flex-shrink:0"></span>
      <div style="flex:1;font-size:13px;font-weight:600">${op.name}</div>
      <div style="width:18px;height:18px;border-radius:5px;border:1.5px solid ${checked?op.color:(window.OfUiDesign?OfUiDesign.ink(.2):"rgba(255,255,255,.2)")};background:${checked?op.color+"33":"transparent"};display:flex;align-items:center;justify-content:center;flex-shrink:0">
        ${checked?`<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="${op.color}" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>`:""}
      </div>
    </div>`;
  }).join("");
}

function showOtherShiftsSelector(btn){
  // Toggle: if popover exists — close it
  const existing=document.getElementById("shift-op-popover");
  if(existing){ existing.remove(); return; }

  const rect=btn.getBoundingClientRect();
  const pop=document.createElement("div");
  pop.id="shift-op-popover";
  pop.style.cssText=`position:fixed;z-index:9999;background:#1a2035;border:1.5px solid var(--wa-120);border-radius:14px;padding:10px 10px 8px;width:210px;box-shadow:0 8px 32px rgba(0,0,0,.6);`;
  pop.style.top=(rect.bottom+6)+"px";
  pop.style.right=(window.innerWidth-rect.right)+"px";
  pop.innerHTML=`
    <div style="font-size:11px;color:var(--hint);font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px;padding:0 4px">Смены коллег</div>
    <div id="shift-op-rows">${_buildOpPopoverRows()}</div>
    <div style="display:flex;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid var(--wa-70)">
      <button onclick="applyOtherShifts(true)" style="flex:1;background:rgba(37,99,235,.25);border:1px solid rgba(37,99,235,.4);color:var(--blue);border-radius:8px;padding:7px 4px;font-size:12px;font-weight:700;cursor:pointer">Показать</button>
      <button onclick="applyOtherShifts(false)" style="flex:1;background:var(--wa-50);border:1px solid var(--wa-100);color:var(--hint);border-radius:8px;padding:7px 4px;font-size:12px;font-weight:600;cursor:pointer">Скрыть все</button>
    </div>`;
  document.body.appendChild(pop);

  // Close on outside click
  setTimeout(()=>{
    document.addEventListener("click",function h(e){
      const p=document.getElementById("shift-op-popover");
      if(!p) return document.removeEventListener("click",h);
      if(!p.contains(e.target)&&e.target.id!=="other-shifts-btn"&&!e.target.closest("#other-shifts-btn")){
        p.remove(); document.removeEventListener("click",h);
      }
    });
  },10);
}

function toggleOtherShiftOp(tg){
  if(S.otherShiftsVisible.has(tg)) S.otherShiftsVisible.delete(tg);
  else S.otherShiftsVisible.add(tg);
  // Update just the rows inside the popover
  const rows=document.getElementById("shift-op-rows");
  if(rows) rows.innerHTML=_buildOpPopoverRows();
  renderShiftCal();
}

function applyOtherShifts(show){
  S.showOtherShifts=show;
  if(!show) S.otherShiftsVisible.clear();
  const p=document.getElementById("shift-op-popover");
  if(p) p.remove();
  renderShiftCal();
}

function showOpCalendarSheet(){
  // Legacy — redirects to inline calendar
  S.opGoalTab='kpi';
  renderStats();
}

function _drawOpStatsChart(op){
  if(_opProfStatsChart){_opProfStatsChart.destroy();_opProfStatsChart=null;}
  const stat=buildOpStatsSummary(op);
  const labels=stat.dayRows.map(r=>r.date.toLocaleDateString("ru-RU",{day:"2-digit",month:"2-digit"}));
  const data=stat.dayRows.map(r=>Math.round(Number(r.value||0)));
  const earned=Number(stat.total || data.reduce((a,b)=>a+b,0) || 0);
  const targetInfo=typeof getTeamOperatorTarget === "function" ? getTeamOperatorTarget(op) : null;
  const { goalInfo } = typeof getOperatorTeamContext === "function" ? getOperatorTeamContext(op) : {};
  const opGoal=Number(targetInfo?.targetAmount||op.goal||0);
  const draw = () => {
    if(typeof drawGoalPeriodBarChart === "function"){
      drawGoalPeriodBarChart("op-stats-chart", { labels, totals: data }, earned, {
        goalAmount: opGoal,
        daysTotal: goalInfo?.daysTotal,
      });
      return;
    }
    const cc=document.getElementById("op-stats-chart");
    if(!cc || typeof Chart === "undefined") return;
    const avg=Math.round(earned/Math.max(labels.length,1));
    _opProfStatsChart=new Chart(cc,{type:"bar",data:{labels,datasets:[
      {label:"Факт",data,backgroundColor:"rgba(96,165,250,.45)",borderColor:"#60a5fa",borderWidth:1,borderRadius:3},
      {label:"Среднее",data:labels.map(()=>avg),type:"line",borderColor:(window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"),borderDash:[4,3],borderWidth:1.5,fill:false,pointRadius:0},
    ]},options:{responsive:true,maintainAspectRatio:false,animation:{duration:300},plugins:{legend:{display:false}},scales:{
      x:{grid:{display:false},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"),font:{size:9},maxTicksLimit:10}},
      y:{grid:{color:(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")},ticks:{color:(window.OfUiDesign?OfUiDesign.ink(.25):"rgba(255,255,255,.25)"),font:{size:9},callback:v=>"$"+v}}
    }}});
  };
  if(window.MiniAppChartLoader){
    window.MiniAppChartLoader.ensureChartJs().then(draw).catch(()=>{});
    return;
  }
  draw();
}

// ═══════════════════════════════════════════════════════════════
