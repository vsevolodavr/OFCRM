/* Spec item 9: bonus system — tiger points (тигрики), fixations (закрепы), Tiger Bonus.
   Profile / goals blocks for the chatter and his teamlead, the KPI form parts, the shift 100+/250+ window,
   the agency table of fixations, the team scheme and the agency settings. */
(function(global){
  const esc = (v)=> (typeof escapeHtml === "function" ? escapeHtml(v) : String(v == null ? "" : v));
  const money = (v)=> "$" + (Math.round(Number(v || 0) * 100) / 100).toLocaleString("ru-RU");
  const api = (url, init)=> MiniAppApi.request(url, Object.assign({ cache: "no-store" }, init || {}));
  const postJson = (url, body)=> api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });

  const STATUS = {
    pending_new: ["на подтверждении", "var(--orange)"],
    active: ["активен", "var(--blue)"],
    pending_confirm: ["подтверждение 150", "var(--orange)"],
    confirmed: ["подтверждён", "var(--green)"],
    overdue: ["просрочен", "var(--red)"],
    released: ["снят", "var(--hint)"],
    rejected: ["отклонён", "var(--hint)"],
  };
  const COLOR = { green: "var(--green)", yellow: "#f59e0b", red: "var(--red)" };
  const KIND = { shift100: "Смена 100+", shift250: "Смена 250+", fix_new: "Новый закреп", fix_confirm: "Закреп 80→150", fix_growth: "Развитие закрепа" };

  function plural(n, one, few, many){
    const a = Math.abs(n) % 100, b = a % 10;
    if(a > 10 && a < 20) return many;
    if(b > 1 && b < 5) return few;
    if(b === 1) return one;
    return many;
  }

  // ---------------------------------------------------------------- data
  async function loadBonusMe(force){
    if(S.isAdmin || !S.operatorId) return null;
    if(!force && S.bonusMe && Date.now() - (S.__bonusMeAt || 0) < 20000) return S.bonusMe;
    try{
      const r = await api("/api/miniapp/bonus/me");
      const d = await r.json().catch(()=>({}));
      if(r.ok && d.ok){ S.bonusMe = d.bonus; S.__bonusMeAt = Date.now(); }
    }catch(_e){}
    return S.bonusMe || null;
  }

  async function loadBonusOperator(opId){
    S.bonusByOp = S.bonusByOp || {};
    try{
      const r = await api(`/api/miniapp/bonus/operators/${encodeURIComponent(opId)}`);
      const d = await r.json().catch(()=>({}));
      if(r.ok && d.ok) S.bonusByOp[opId] = d.bonus;
    }catch(_e){}
    return S.bonusByOp[opId] || null;
  }

  // ---------------------------------------------------------------- profile blocks
  function ladderHtml(count, levels, unit){
    return `<div class="bonus-ladder">${(levels || []).map(([need, amount])=>{
      const done = count >= need;
      const next = !done && (levels.find(([n])=>count < n) || [])[0] === need;
      return `<div class="bonus-step ${done ? "done" : ""} ${next ? "next" : ""}">
        <div class="bonus-step-need">${done ? "✓ " : ""}${need}</div>
        <div class="bonus-step-amt">+${money(amount)}</div>
        ${next ? `<div class="bonus-step-left">ещё ${need - count}</div>` : ""}
      </div>`;
    }).join("")}</div>`;
  }

  function fixRowHtml(f, opts){
    const st = STATUS[f.status] || [f.status, "var(--hint)"];
    const days = f.days_left;
    const daysTxt = ["active", "pending_new", "pending_confirm"].includes(f.status) && days != null
      ? (days > 0 ? `${days} ${plural(days, "день", "дня", "дней")}` : (days === 0 ? "последний день" : "срок вышел"))
      : "";
    const dot = f.color ? `<span class="bonus-dot" style="background:${COLOR[f.color]}"></span>` : "";
    const who = opts && opts.withOperator ? `<div class="bonus-fix-sub">${esc(f.operator_name)} · ${esc(f.team_name || "")}</div>` : "";
    return `<div class="bonus-fix-row" ${opts && opts.onclick ? `onclick="${opts.onclick}"` : ""}>
      <div class="bonus-fix-main">
        <div class="bonus-fix-fan">${dot}${esc(f.fan)}</div>
        ${who}
        <div class="bonus-fix-sub">${esc(f.model_name || "")}${f.reached80_on ? ` · $80 ${esc(f.reached80_on.split("-").reverse().join("."))}` : ""}</div>
      </div>
      <div class="bonus-fix-side">
        <div style="color:${st[1]};font-weight:800">${st[0]}</div>
        ${daysTxt ? `<div class="bonus-fix-sub">${daysTxt}</div>` : ""}
      </div>
    </div>`;
  }

  // Spec item 9 mockup: a line with the thresholds (done ✓, next with "ещё N"), the current bonus as rows,
  // open fixations as short rows with a coloured term chip.
  function trackHtml(count, levels){
    const lv = (levels || []).filter(x=>Array.isArray(x) && x.length >= 2);
    if(!lv.length) return "";
    const max = Number(lv[lv.length - 1][0]) || 1;
    const pct = Math.max(0, Math.min(100, count / max * 100));
    const nextNeed = (lv.find(([n])=>count < n) || [])[0];
    const marks = lv.map(([need, amount], i)=>{
      const left = Math.max(0, Math.min(100, need / max * 100));
      const done = count >= need;
      const next = need === nextNeed;
      const edge = i === lv.length - 1 ? "end" : (left < 8 ? "start" : "");
      return `<div class="bt-mark ${done ? "done" : ""} ${next ? "next" : ""} ${edge}" style="left:${left}%">
        <i></i><b>${need}</b><span>+${money(amount)}${done ? " ✓" : ""}</span>${next ? `<em>ещё ${need - count}</em>` : ""}
      </div>`;
    }).join("");
    return `<div class="bt-track"><div class="bt-line"><div class="bt-fill" style="width:${pct}%"></div></div>${marks}</div>`;
  }

  function termChip(f){
    const open = ["pending_new", "active", "pending_confirm", "overdue"].includes(f.status);
    if(!open) return "";
    const d = f.days_left;
    if(f.status === "overdue" || (d != null && d < 0)) return `<span class="bt-chip red">просрочен</span>`;
    if(d == null) return "";
    if(d === 0) return `<span class="bt-chip red">последний день</span>`;
    const cls = d <= 1 ? "red" : (d <= 3 ? "yellow" : "green");
    return `<span class="bt-chip ${cls}">${d} ${plural(d, "день", "дня", "дн.")}</span>`;
  }

  function renderBonusCard(b){
    if(!b || !b.scheme || b.scheme === "none") return "";
    const tiger = b.tiger_on != null ? !!b.tiger_on : (b.scheme === "tiger" || b.scheme === "tiger_only");
    const fixOn = b.fix_on != null ? !!b.fix_on : b.scheme !== "tiger_only";
    const parts = [];
    const missed = b.shift_missed || [];
    if(missed.length){
      parts.push(`<div class="bt-rows bt-missed">${missed.map((st, i)=>`<div class="bt-row">
        <div><div class="bt-row-t">Смена ${esc(shiftDayLabel(st))} не зафиксирована</div><div class="bt-row-s">${money(st.total)} net · ${st.level}+</div></div>
        <button class="bt-pill" onclick="showMissedShift(${i})">Зафиксировать</button></div>`).join("")}</div>`);
    }
    if(tiger){
      const n = b.tigers || 0;
      const br = b.tigers_breakdown || {};
      parts.push(`<div class="bt-head ${missed.length ? "bt-gap" : ""}"><span class="bt-cap">Тигрики за период</span><b class="bt-big">${n} 🐯</b></div>
        <div class="bt-sub">смены ${br.shifts || 0} · закрепы ${br.fixes || 0} · развитие ${br.growth || 0}</div>
        ${trackHtml(n, b.tiger_levels)}`);
    }
    const fc = b.confirmed_fixations || 0;
    if(fixOn) parts.push(`<div class="bt-head ${tiger || missed.length ? "bt-gap" : ""}"><span class="bt-cap">Подтверждённые закрепы</span><b class="bt-mid">${fc}</b></div>
      ${trackHtml(fc, b.fix_levels)}`);
    const pend = b.pending || [];
    const kinds = {};
    pend.forEach(p=>{ const k = KIND[p.kind] || p.subtype || "Событие"; kinds[k] = (kinds[k] || 0) + 1; });
    const pendSub = Object.entries(kinds).map(([k, c])=>`${esc(k)}${c > 1 ? ` ×${c}` : ""}`).join(" · ");
    parts.push(`<div class="bt-rows">
      <div class="bt-row"><div><div class="bt-row-t">Текущий бонус</div><div class="bt-row-s">${tiger && fixOn ? `Tiger ${money(b.tiger_bonus)} · закрепы ${money(b.fix_bonus)}` : (tiger ? `Tiger ${money(b.tiger_bonus)}` : `за закрепы ${money(b.fix_bonus)}`)}</div></div><b class="bt-green">${money(b.bonus_total)}</b></div>
      ${pend.length ? `<div class="bt-row"><div><div class="bt-row-t">На подтверждении</div><div class="bt-row-s">${pendSub}</div></div><b class="bt-orange">${tiger && b.pending_points ? `+${b.pending_points} 🐯` : pend.length}</b></div>` : ""}
    </div>`);
    const open = (b.fixations || []).filter(f=>["pending_new", "active", "pending_confirm", "overdue"].includes(f.status));
    if(open.length){
      parts.push(`<div class="bt-head bt-gap"><span class="bt-cap">Активные закрепы</span><b class="bt-mid">${open.length}</b></div>
        <div class="bt-fixes">${open.map(f=>`<div class="bt-fix">
          <div class="bt-fix-main"><b>${esc(f.fan)}</b><span>${esc(f.model_name || "")}${f.status === "pending_new" ? " · на подтверждении" : ""}</span></div>
          ${termChip(f)}
        </div>`).join("")}</div>`);
    }
    return `<div class="card bonus-card bt-card">${parts.join("")}</div>`;
  }

  function bonusMountHtml(id){ return `<div id="${id}" class="bonus-mount">${renderBonusCard(S.bonusMe)}</div>`; }

  function refreshBonusMounts(){
    const html = renderBonusCard(S.bonusMe);
    document.querySelectorAll(".bonus-mount[data-me], #bonus-mount-profile, #bonus-mount-goals").forEach(el=>{
      if(el.__html !== html){ el.innerHTML = html; el.__html = html; }
    });
  }

  function mountMyBonus(){
    loadBonusMe(false).then(refreshBonusMounts).catch(()=>null);
  }

  function operatorBonusMountHtml(opId){
    const b = (S.bonusByOp || {})[opId];
    S.__bonusOpAt = S.__bonusOpAt || {};
    if(Date.now() - (S.__bonusOpAt[opId] || 0) < 20000) return `<div id="bonus-mount-op-${esc(opId)}" class="bonus-mount">${renderBonusCard(b)}</div>`;
    S.__bonusOpAt[opId] = Date.now();
    setTimeout(()=>{
      loadBonusOperator(opId).then((nb)=>{
        const el = document.getElementById(`bonus-mount-op-${opId}`);
        if(el) el.innerHTML = renderBonusCard(nb);
      });
    }, 0);
    return `<div id="bonus-mount-op-${esc(opId)}" class="bonus-mount">${renderBonusCard(b)}</div>`;
  }

  // ---------------------------------------------------------------- KPI form
  function isAutoShiftSub(sub){ return sub && (String(sub.id) === "100" || String(sub.id) === "200"); }

  function kpiSubtypesFilter(list){
    return (list || []).filter(s=>!isAutoShiftSub(s));
  }

  function kpiFormHtml(sub){
    const id = String(sub && sub.id || "");
    S.incMeta = S.incMeta || {};
    if(id === "80"){
      const today = new Date().toISOString().slice(0, 10);
      if(!S.incMeta.fanDate) S.incMeta.fanDate = today;
      const back = Number((S.bonusMe && S.bonusMe.back_days) ?? 3);
      const minDay = new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
      return `<div class="field" style="padding:0 14px 10px"><label>Фан (username или ID)</label>
          <input id="fan-input" placeholder="username" autocapitalize="off" value="${esc(S.incMeta.fan || "")}" oninput="S.incMeta.fan=this.value"></div>
        <div class="field" style="padding:0 14px 10px"><label>Когда фан занёс $80 net</label>
          <input id="fan-date" type="date" max="${today}" min="${minDay}" value="${esc(S.incMeta.fanDate)}" onchange="S.incMeta.fanDate=this.value"></div>`;
    }
    if(id === "80_150" || id === "150"){
      const need = id === "80_150" ? ["active", "overdue"] : ["confirmed"];
      const list = ((S.bonusMe && S.bonusMe.fixations) || []).filter(f=>need.includes(f.status));
      if(!S.bonusMe){ loadBonusMe(true).then(()=>{ if(typeof renderIncome === "function") renderIncome(); }); }
      const rows = list.length ? list.map(f=>`<button class="sbtn bonus-pick ${S.incMeta.fixationId === f.id ? "active" : ""}" onclick="S.incMeta.fixationId='${f.id}';renderIncome()">
            <b>${esc(f.fan)}</b><span>${esc(f.model_name || "")}${f.days_left != null && id === "80_150" ? ` · ${f.days_left >= 0 ? f.days_left + " дн." : "срок вышел"}` : ""}</span></button>`).join("")
        : `<div style="font-size:12px;color:var(--hint);padding:4px 2px">${id === "80_150" ? "Нет активных закрепов" : "Нет подтверждённых закрепов"}</div>`;
      return `<div style="padding:0 14px 10px"><div class="bonus-pick-title">${id === "80_150" ? "Закреп из активных" : "Закреп из подтверждённых"}</div><div class="bonus-pick-list">${rows}</div></div>
        <div class="field" style="padding:0 14px 10px"><label>Ссылка на чат (по желанию)</label><input id="link-input" placeholder="https://onlyfans.com/..." value="${esc(S.incMeta.link || "")}" oninput="S.incMeta.link=this.value"></div>`;
    }
    return "";
  }

  /** Extra fields of the KPI save payload; returns an error text or "" */
  function kpiPayloadExtras(sub, payload){
    const id = String(sub && sub.id || "");
    if(id === "80"){
      const fan = String(document.getElementById("fan-input")?.value || S.incMeta.fan || "").trim();
      if(!fan) return "Укажите фана";
      if(!S.incScreenToken) return "Нужен скрин, где видно фана и $80 net";
      payload.fan = fan;
      payload.fan_reached_at = S.incMeta.fanDate || "";
      payload.note = payload.note || ("Фан: " + fan);
    }
    if(id === "80_150" || id === "150"){
      if(!S.incMeta.fixationId) return "Выберите закреп";
      payload.fixation_id = S.incMeta.fixationId;
      const f = ((S.bonusMe && S.bonusMe.fixations) || []).find(x=>x.id === S.incMeta.fixationId);
      const link = String(document.getElementById("link-input")?.value || "").trim();
      payload.note = [f ? "Фан: " + f.fan : "", link ? "OF:" + link : ""].filter(Boolean).join(" | ");
      if(!S.incScreenToken && !link) return "Нужен скрин или ссылка";
    }
    return "";
  }

  const ERR = {
    fan_required: "Укажите фана", fan_taken: "Этот фан уже закреплён за другим чатером", fan_already_yours: "Этот фан уже закреплён за вами",
    invalid_fan_date: "Неверная дата $80", fixation_required: "Выберите закреп", fixation_not_found: "Закреп не найден",
    fixation_wrong_status: "Закреп уже в другом статусе", shift_kpi_is_automatic: "Смены 100+ и 250+ засчитываются сами по платежам",
    king_events_owner_only: "В этой команде бонусные события подтверждает только владелец", not_your_chatter: "Это чатер другого тимлида",
    comment_required: "Нужен комментарий", wrong_status: "Закреп уже в другом статусе", nothing_to_fix: "Порог смены ещё не достигнут",
    fan_date_too_old: "Дата $80 слишком старая", proof_required: "Нужен скрин, где видно фана и $80 net",
    proof_or_link_required: "Нужен скрин или ссылка", reason_required: "Укажите причину", not_closed: "Период не закрыт",
    period_running: "Период ещё идёт", already_closed: "Период уже закрыт", no_chat: "Нет чата с ботом", send_failed: "Не удалось отправить файл",
    no_shift: "Смена не открыта", shift_too_old: "Смена слишком давняя", no_payments: "В смене нет платежей", invalid_rules: "Проверьте числа", invalid_scheme: "Неверная схема",
  };
  function bonusError(code){ return ERR[code] || ""; }

  // ---------------------------------------------------------------- shift 100+/250+
  async function checkShiftKpi(opts){
    if(S.isAdmin || !S.operatorId) return null;
    try{
      const r = await api("/api/miniapp/bonus/shift-kpi");
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok) return null;
      const prev = S.shiftKpi || {};
      const prevMissed = (S.shiftKpiMissed || []).length;
      S.shiftKpi = d;
      S.shiftKpiMissed = Array.isArray(d.missed) ? d.missed : [];
      if(opts && opts.popup){
        // The current shift first; otherwise a closed shift that a late payment (долет) brought to 100+/250+.
        const st = d.can_fix ? d : S.shiftKpiMissed[0];
        const popKey = st ? `${st.shift_id}:${st.level}` : "";
        if(st && S.__shiftKpiPopped !== popKey){
          S.__shiftKpiPopped = popKey;
          showShiftKpiSheet(null, st);
        }
      }
      if((prev.can_fix !== d.can_fix || prevMissed !== S.shiftKpiMissed.length) && S.page === "income" && typeof renderIncome === "function") renderIncome();
      return d;
    }catch(_e){ return null; }
  }

  function shiftDayLabel(st){
    const d = new Date(String(st && st.date || "") + "T12:00:00");
    return isNaN(d.getTime()) ? "" : d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
  }

  function showMissedShift(i){
    const st = (S.shiftKpiMissed || [])[i] || ((S.bonusMe || {}).shift_missed || [])[i];
    if(st) showShiftKpiSheet(null, st);
  }

  function showShiftKpiSheet(onLater, state){
    const d = state || S.shiftKpi || {};
    S.__shiftKpiSheet = d;
    const is250 = d.level === 250;
    const past = !!d.closed;
    S.__shiftKpiLater = onLater || null;
    // Payments of this shift from the chatter's own list (the server total stays the number that counts).
    const since = past ? new Date(d.started_at || 0).getTime() : Number(S.shiftStart || 0);
    const until = past ? new Date(d.ended_at || 0).getTime() : Infinity;
    const pays = since ? (typeof INCOME_HISTORY !== "undefined" ? INCOME_HISTORY : []).filter(h=>{
      const t = new Date(h.occurredAt || h.createdAt || 0).getTime();
      return t >= since && t <= until && h.status !== "rejected" && h.typeId !== "kpi" && h.rawTypeId !== "kpi" && Number(h.amt) > 0;
    }).slice(0, 8) : [];
    const min = Number(d.shift_min || 100), high = Number(d.shift_high || 250);
    const goal = is250 ? high : min;
    const pct = Math.max(0, Math.min(100, Number(d.total || 0) / (high || 1) * 100));
    const title = `${is250 ? "Смена 250+" : "Смена 100+"}${past ? ` · ${shiftDayLabel(d)}` : ""}`;
    showSheet(`<div class="sheet-handle"></div>
      <div class="bt-shift">
        <div class="bt-cap bt-green">KPI выполнен</div>
        <div class="bt-shift-head"><b>${title}</b><span class="bt-chip yellow">+${is250 ? 2 : 1} 🐯</span></div>
        <div class="bt-row-s">${past ? "С долётами за смену" : "За смену"} внесено <b class="bt-green">${money(d.total)} net</b> из ${money(goal)}.</div>
        <div class="bt-line bt-shift-line"><div class="bt-fill" style="width:${pct}%"></div></div>
        ${pays.length ? `<div class="bt-pays">${pays.map(h=>`<div class="bt-pay"><div><b>${esc(h.model || "")} · ${esc(h.platform || h.type || "")}</b><span>${esc(h.time || "")}</span></div><b>${money(h.amt)}</b></div>`).join("")}</div>` : ""}
        <button class="okbtn bt-shift-btn" onclick="fixShiftKpi()">${is250 ? "Зафиксировать 250+" : "Зафиксировать KPI"}</button>
        <button class="sbtn bt-later" onclick="closeSheet();if(S.__shiftKpiLater){const f=S.__shiftKpiLater;S.__shiftKpiLater=null;f();}">Позже</button>
      </div>`);
  }

  async function fixShiftKpi(){
    const st = S.__shiftKpiSheet || S.shiftKpi || {};
    try{
      const r = await postJson("/api/miniapp/bonus/shift-kpi/fix", { shift_id: st.shift_id });
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){ toast(bonusError(d.error) || "Не удалось зафиксировать"); return; }
      if(!st.closed) S.shiftKpi = d.state;
      S.shiftKpiMissed = (S.shiftKpiMissed || []).filter(x=>x.shift_id !== st.shift_id);
      closeSheet();
      toast("KPI смены зафиксирован ✓");
      loadBonusMe(true).then(refreshBonusMounts);
      checkShiftKpi({ popup: false });
      if(S.page === "income" && typeof renderIncome === "function") renderIncome();
      if(S.__shiftKpiLater){ const f = S.__shiftKpiLater; S.__shiftKpiLater = null; f(); }
    }catch(_e){ toast("Нет связи"); }
  }

  function shiftKpiButtonHtml(){
    const d = S.shiftKpi;
    const cur = d && d.can_fix
      ? `<button class="addbtn bonus-shift-btn" onclick="showShiftKpiSheet()">🐯 Зафиксировать KPI · ${d.level === 250 ? "смена 250+" : "смена 100+"}</button>` : "";
    const missed = (S.shiftKpiMissed || []).map((st, i)=>
      `<button class="addbtn bonus-shift-btn" onclick="showMissedShift(${i})">🐯 Зафиксировать KPI · смена ${esc(shiftDayLabel(st))} ${st.level}+</button>`).join("");
    return cur + missed;
  }

  /** Called by "Закончить смену": one reminder when the shift KPI is not fixed yet. */
  function beforeShiftClose(proceed){
    const d = S.shiftKpi;
    if(d && d.can_fix && !S.__shiftKpiCloseAsked){
      S.__shiftKpiCloseAsked = true;
      showShiftKpiSheet(proceed);
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- fixations table (admins, teamleads, owner)
  function fixState(){
    S.fixTable = S.fixTable || { scope: "mine", q: "", team: "", status: "", term: "", model: "", sort: "days", dir: 1, data: null };
    return S.fixTable;
  }

  async function openFixationsPage(){
    const st = fixState();
    paintFixations();
    try{
      const r = await api(`/api/miniapp/bonus/fixations?scope=${st.scope}`);
      const d = await r.json().catch(()=>({}));
      st.data = r.ok && d.ok ? d : { error: true };
    }catch(_e){ st.data = { error: true }; }
    paintFixations();
  }

  function paintFixations(){
    if(typeof openJournalSubpage === "function") openJournalSubpage("fixations", renderFixationsPage, { replace: true });
  }

  function setFixFilter(k, v){ const st = fixState(); st[k] = v; if(k === "scope"){ st.data = null; openFixationsPage(); } else paintFixations(); }
  function sortFix(col){ const st = fixState(); if(st.sort === col) st.dir = -st.dir; else { st.sort = col; st.dir = 1; } paintFixations(); }

  function termOf(f){
    if(!["pending_new", "active", "overdue"].includes(f.status)) return "closed";
    if(f.status === "overdue" || (f.days_left != null && f.days_left < 0)) return "overdue";
    if(f.days_left === 0) return "today";
    if(f.days_left != null && f.days_left <= 3) return "1-3";
    return "3+";
  }

  // Spec item 9 mockup «Закрепы · все»: search, filter chips in one row, a count line, two-line rows with a term chip.
  const FIX_TERMS = [["today", "Сегодня истекает"], ["1-3", "1–3 дня"], ["3+", "Больше 3 дней"], ["overdue", "Просрочен"]];
  const FIX_SORTS = [["days", "по сроку"], ["date", "по дате $80"], ["net", "по net"]];
  function fixFilterOptions(k){
    const st = fixState(); const d = st.data || {};
    if(k === "team") return [["", "Все команды"]].concat((d.teams || []).map(t=>[t.id, t.name]));
    if(k === "model") return [["", "Все модели"]].concat(Array.from(new Set((d.fixations || []).map(f=>f.model_name).filter(Boolean))).sort().map(m=>[m, m]));
    if(k === "op") return [["", "Все чатеры"]].concat(Array.from(new Set((d.fixations || []).map(f=>f.operator_name).filter(Boolean))).sort().map(m=>[m, m]));
    if(k === "status") return [["", "Все статусы"]].concat(Object.entries(STATUS).map(([s, v])=>[s, v[0]]));
    if(k === "term") return [["", "Любой срок"]].concat(FIX_TERMS);
    if(k === "scope") return [["mine", "Моя команда"], ["all", "Всё агентство"]];
    return [];
  }
  const FIX_CHIP_TITLE = { op: "Чатер", model: "Модель", team: "Команда", status: "Статус", term: "Срок", scope: "Показать" };
  function showFixFilter(k){
    const st = fixState();
    const cur = String(st[k] || "");
    showSheet(`<h3>${FIX_CHIP_TITLE[k] || ""}</h3><div class="bt-opts">${fixFilterOptions(k).map(([v, l])=>
      `<button type="button" class="bt-opt ${cur === String(v) ? "on" : ""}" onclick="closeSheet();setFixFilter('${k}', ${esc(JSON.stringify(String(v)))})"><span>${esc(l)}</span>${cur === String(v) ? "<b>✓</b>" : ""}</button>`).join("")}</div>
      <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
  }
  function cycleFixSort(){
    const st = fixState();
    const i = FIX_SORTS.findIndex(([k])=>k === st.sort);
    st.sort = FIX_SORTS[(i + 1) % FIX_SORTS.length][0]; st.dir = 1;
    paintFixations();
  }

  function renderFixationsPage(){
    const st = fixState();
    const d = st.data;
    const head = `<div class="journal-header"><div class="bt-page-head"><div class="bt-page-title">Закрепы</div><button class="bt-pill" onclick="openTeamNowPage()">Сводка за период</button></div>`;
    if(!d) return head + `</div><div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div></div>`;
    if(d.error) return head + `</div><div class="card" style="color:var(--red)">Не удалось загрузить</div>`;
    let rows = (d.fixations || []).filter(f=>!["released", "rejected"].includes(f.status) || st.status === f.status);
    const q = String(st.q || "").trim().toLowerCase().replace(/^@/, "");
    if(q) rows = rows.filter(f=>(f.fan || "").toLowerCase().includes(q) || (f.operator_name || "").toLowerCase().includes(q));
    if(st.team) rows = rows.filter(f=>f.team_id === st.team);
    if(st.op) rows = rows.filter(f=>(f.operator_name || "") === st.op);
    if(st.status) rows = rows.filter(f=>f.status === st.status);
    if(st.model) rows = rows.filter(f=>(f.model_name || "") === st.model);
    if(st.term) rows = rows.filter(f=>termOf(f) === st.term);
    const key = { days: f=>f.days_left == null ? 9999 : f.days_left, date: f=>f.reached80_on || "", net: f=>-(f.fan_net || 0) }[st.sort] || (f=>f.days_left);
    rows.sort((a, b)=>{ const x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * st.dir; });
    const label = (k)=>{ const v = String(st[k] || ""); const o = fixFilterOptions(k).find(([x])=>String(x) === v); return v && o ? o[1] : FIX_CHIP_TITLE[k]; };
    const chip = (k)=>`<button type="button" class="bt-fchip ${st[k] && k !== "scope" ? "on" : ""}" onclick="showFixFilter('${k}')">${esc(label(k))} ▾</button>`;
    const today = rows.filter(f=>termOf(f) === "today").length;
    const filters = `<input class="bonus-search" placeholder="Поиск по фану или чатеру" value="${esc(st.q)}" oninput="S.fixTable.q=this.value;clearTimeout(window.__fixQ);window.__fixQ=setTimeout(()=>{paintFixationsKeepFocus()},250)">
      <div class="bt-fchips">${d.can_switch ? chip("scope") : ""}${chip("op")}${chip("model")}${chip("team")}${chip("status")}${chip("term")}</div>
      <div class="bt-count"><span>Всего ${rows.length}${today ? ` · истекают сегодня ${today}` : ""}</span><button type="button" onclick="cycleFixSort()">↑ ${esc((FIX_SORTS.find(([k])=>k === st.sort) || FIX_SORTS[0])[1])}</button></div>`;
    const list = rows.length ? `<div class="bt-fixlist">${rows.map(f=>{
        const s = STATUS[f.status] || [f.status, "var(--hint)"];
        return `<div class="bt-fixrow" onclick="openFixationCard('${f.id}')">
          <div class="bt-fix-main"><b>${esc(f.fan)}${f.model_name ? ` <i>· ${esc(f.model_name)}</i>` : ""}</b>
            <span>${esc(f.operator_name || "")}${f.team_name ? ` · ${esc(f.team_name)}` : ""} · ${money(f.fan_net)} net${f.times_fixed > 1 ? ` · ${f.times_fixed}-й раз` : ""}</span></div>
          <div class="bt-fix-side">${termChip(f)}<span style="color:${s[1]}">${s[0]}</span></div>
        </div>`;
      }).join("")}</div>` : `<div class="card" style="color:var(--hint);font-size:12px">Закрепов нет</div>`;
    return head + filters + `</div>` + list;
  }

  function paintFixationsKeepFocus(){
    const pos = document.activeElement && document.activeElement.selectionStart;
    paintFixations();
    const inp = document.querySelector(".bonus-search");
    if(inp){ inp.focus(); try{ inp.setSelectionRange(pos, pos); }catch(_e){} }
  }

  function openFixationCard(id){
    const st = fixState();
    const f = ((st.data && st.data.fixations) || []).find(x=>x.id === id);
    if(!f) return;
    const s = STATUS[f.status] || [f.status, "var(--hint)"];
    const canAct = f.can_decide && ["active", "overdue"].includes(f.status);
    showSheet(`<div class="sheet-handle"></div><div style="padding:4px 16px 16px">
      <div style="font-size:16px;font-weight:900">${esc(f.fan)}</div>
      <div class="bonus-fix-sub" style="margin-bottom:10px">${esc(f.operator_name)} · ${esc(f.team_name || "")} · ${esc(f.model_name || "")}</div>
      <div class="bonus-kv"><span>Статус</span><b style="color:${s[1]}">${s[0]}</b></div>
      <div class="bonus-kv"><span>$80 net</span><b>${esc((f.reached80_on || "").split("-").reverse().join("."))}</b></div>
      <div class="bonus-kv"><span>Дедлайн</span><b>${f.deadline_at ? new Date(f.deadline_at).toLocaleDateString("ru-RU") : "-"}</b></div>
      <div class="bonus-kv"><span>Net по фану</span><b>${money(f.fan_net)}</b></div>
      <div class="bonus-kv"><span>Закреплялся</span><b>${f.times_fixed} раз</b></div>
      ${f.decision_comment ? `<div class="bonus-fix-sub" style="margin-top:6px">${esc(f.decision_comment)}</div>` : ""}
      <div id="fix-history" class="bonus-fix-list"></div>
      ${canAct ? `<div class="field" style="margin-top:12px"><label>Комментарий (для «Подтверждаю» обязателен)</label><input id="fix-comment"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">
          <button class="okbtn" style="margin:0" onclick="decideFixation('${f.id}','confirm')">Подтверждаю</button>
          <button class="sbtn" onclick="decideFixation('${f.id}','release')">Снимаю</button>
        </div>` : ""}
    </div>`);
    loadFanHistory(f.fan);
  }

  // Spec: in the fan card — how many times and by whom the fan was fixed.
  async function loadFanHistory(fan){
    try{
      const r = await api(`/api/miniapp/bonus/fans/${encodeURIComponent(fan)}`);
      const d = await r.json().catch(()=>({}));
      const el = document.getElementById("fix-history");
      if(!el || !r.ok || !d.ok || !(d.history || []).length) return;
      el.innerHTML = `<div style="font-size:12px;font-weight:800;margin:12px 0 2px">История фана</div>` + d.history.map(h=>{
        const s = STATUS[h.status] || [h.status, "var(--hint)"];
        return `<div class="bonus-fix-row"><div><b>${esc(h.operator_name)}</b><div class="bonus-fix-sub">$80: ${esc((h.reached80_on || "").split("-").reverse().join("."))}</div></div>
          <div class="bonus-fix-side" style="color:${s[1]};font-weight:800">${s[0]}</div></div>`;
      }).join("");
    }catch(_e){}
  }

  async function decideFixation(id, decision){
    const comment = String(document.getElementById("fix-comment")?.value || "").trim();
    if(decision === "confirm" && !comment){ toast("Нужен комментарий"); return; }
    try{
      const r = await postJson(`/api/miniapp/bonus/fixations/${encodeURIComponent(id)}/decide`, { decision, comment });
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){ toast(bonusError(d.error) || "Ошибка"); return; }
      closeSheet();
      toast(decision === "confirm" ? "Закреп подтверждён ✓" : "Закреп снят");
      openFixationsPage();
    }catch(_e){ toast("Нет связи"); }
  }

  // ---------------------------------------------------------------- «Команда сейчас» / итог периода
  function tnState(){ S.teamNow = S.teamNow || { period: "current", scope: "mine", data: null }; return S.teamNow; }

  async function openTeamNowPage(){
    const st = tnState();
    st.data = null;
    paintTeamNow();
    try{
      const r = await api(`/api/miniapp/bonus/team-now?period=${st.period}&scope=${st.scope}`);
      const d = await r.json().catch(()=>({}));
      st.data = r.ok && d.ok ? d : { error: true };
    }catch(_e){ st.data = { error: true }; }
    paintTeamNow();
  }
  function paintTeamNow(){ if(typeof openJournalSubpage === "function") openJournalSubpage("bonus-team-now", renderTeamNow, { replace: true }); }
  function setTeamNow(k, v){ const st = tnState(); st[k] = v; openTeamNowPage(); }

  function renderTeamNow(){
    const st = tnState();
    const d = st.data;
    const tab = (k, l)=>`<button class="tab ${st.period === k ? "active" : ""}" onclick="setTeamNow('period','${k}')">${l}</button>`;
    let head = `<div class="journal-header"><div class="bt-page-head"><div class="bt-page-title">Сводка за период</div>${d && !d.error && (d.rows || []).length ? `<button class="bt-pill" onclick="exportTeamNow()">CSV</button>` : ""}</div>
      <div class="tabs" style="margin-bottom:8px">${tab("current", "Текущий")}${tab("previous", "Прошлый")}</div>`;
    if(!d) return head + `</div><div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div></div>`;
    if(d.error) return head + `</div><div class="card" style="color:var(--red)">Не удалось загрузить</div>`;
    const p = d.period || {};
    const left = p.which === "current" && p.days_left != null ? ` · ${p.days_left} ${plural(p.days_left, "день", "дня", "дней")} до закрытия` : (d.closed ? " · закрыт" : (d.reopened ? " · переоткрыт" : ""));
    head += `${d.can_switch ? `<select class="bonus-scope" onchange="setTeamNow('scope',this.value)"><option value="mine" ${st.scope === "mine" ? "selected" : ""}>Моя команда</option><option value="all" ${st.scope === "all" ? "selected" : ""}>Всё агентство</option></select>` : ""}
      <div class="bt-cap">${esc(p.label || "")}${esc(left)}</div></div>`;
    const rows = d.rows || [];
    const multiTeam = new Set(rows.map(r=>r.team_name || "")).size > 1;
    const right = (r)=>(r.scheme === "tiger" || r.scheme === "tiger_only") ? `${r.tigers} 🐯 · ${money(r.total)}` : money(r.total);
    const list = rows.length ? `<div class="bt-tn">${rows.map(r=>`<div class="bt-tn-row">
        <div class="bt-fix-main"><b>${esc(r.name)}</b><span>закрепов ${r.confirmed}${r.rate ? ` · ставка ${esc(r.rate)}` : ""}${multiTeam && r.team_name ? ` · ${esc(r.team_name)}` : ""}</span></div>
        <b class="bt-tn-sum">${right(r)}</b></div>`).join("")}
      <div class="bt-tn-row bt-tn-total"><div class="bt-fix-main"><b>Итого</b><span>закрепов ${d.total.confirmed}</span></div><b class="bt-tn-sum">${d.total.tigers} 🐯 · ${money(d.total.total)}</b></div>
    </div>` : `<div class="card" style="color:var(--hint);font-size:12px">Нет чатеров с бонусной схемой</div>`;
    let extra = "";
    if(p.which === "current"){
      const hot = d.hot || [];
      const pend = d.pending_by || [];
      const pendN = pend.reduce((a, x)=>a + x.count, 0);
      if(hot.length) extra += `<div class="bt-box red"><div class="bt-cap">Горит</div>${hot.map(h=>`<div class="bt-box-row"><b>${esc(h.fan)}</b><span>${esc(h.operator_name || "")} · ${h.status === "overdue" ? "просрочен" : "последний день"}</span></div>`).join("")}</div>`;
      if(pendN) extra += `<div class="bt-box yellow"><div class="bt-box-head"><span class="bt-cap">На подтверждении</span><b>${pendN} ${plural(pendN, "событие", "события", "событий")}</b></div>${pend.map(x=>`<div class="bt-box-row bt-box-kv"><span>${esc(x.name)}</span><b>${x.count}</b></div>`).join("")}</div>`;
    }
    const owner = d.can_reopen ? (d.closed
      ? `<button class="sbtn" style="width:100%;margin-top:10px" onclick="reopenBonusPeriod('${esc(p.from)}')">Переоткрыть период</button>`
      : `<button class="sbtn" style="width:100%;margin-top:10px" onclick="closeBonusPeriod('${esc(p.from)}')">Закрыть период</button>`) : "";
    return head + list + extra + owner;
  }

  async function exportTeamNow(){
    const st = tnState();
    const scope = (st.data && st.data.mine) ? "mine" : "all";
    if(window.Telegram && Telegram.WebApp && Telegram.WebApp.initData){
      // A mini app cannot save files: the bot sends the CSV to the chat.
      try{
        const r = await postJson("/api/miniapp/bonus/team-now/send-csv", { period: st.period, scope });
        const d = await r.json().catch(()=>({}));
        toast(r.ok && d.ok ? "Файл отправлен в чат с ботом" : (bonusError(d.error) || "Ошибка"));
      }catch(_e){ toast("Нет связи"); }
      return;
    }
    try{
      const r = await api(`/api/miniapp/bonus/team-now.csv?period=${st.period}&scope=${scope}`);
      if(!r.ok){ toast("Ошибка"); return; }
      const blob = await r.blob();
      const name = ((r.headers.get("Content-Disposition") || "").match(/filename="([^"]+)"/) || [])[1] || "bonus.csv";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
      setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }catch(_e){ toast("Нет связи"); }
  }

  function reopenBonusPeriod(from){
    showSheet(`<div class="sheet-handle"></div><div style="padding:4px 16px 16px">
      <div style="font-size:16px;font-weight:900;margin-bottom:10px">Переоткрыть период</div>
      <div class="field"><label>Причина</label><input id="bp-reason"></div>
      <button class="okbtn" onclick="doReopenBonusPeriod('${esc(from)}')">Переоткрыть</button></div>`);
  }
  async function doReopenBonusPeriod(from){
    const reason = String(document.getElementById("bp-reason")?.value || "").trim();
    if(!reason){ toast("Укажите причину"); return; }
    try{
      const r = await postJson("/api/miniapp/bonus/periods/reopen", { period_from: from, reason });
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){ toast(bonusError(d.error) || "Ошибка"); return; }
      closeSheet(); toast("Период переоткрыт"); openTeamNowPage();
    }catch(_e){ toast("Нет связи"); }
  }
  async function closeBonusPeriod(from){
    try{
      const r = await postJson("/api/miniapp/bonus/periods/close", { period_from: from });
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){ toast(bonusError(d.error) || "Ошибка"); return; }
      toast("Период закрыт"); openTeamNowPage();
    }catch(_e){ toast("Нет связи"); }
  }

  // ---------------------------------------------------------------- team scheme
  const SCHEME_LABEL = { tiger: "Тигрики + закрепы", king: "Только закрепы", none: "Без бонусов" };
  function teamSchemeOf(team){ const s = team && (team.bonus_scheme || (team.payload_json || {}).bonus_scheme); return SCHEME_LABEL[s] ? s : "none"; }

  function showTeamSchemeSheet(teamId, current){
    const cur = SCHEME_LABEL[current] ? current : "none";
    const team = typeof getLoadedTeamDashboard === "function" ? (getLoadedTeamDashboard().teams || []).find(t=>String(t.id) === String(teamId)) : null;
    const teamName = team ? String(team.name || "").trim() : "";
    showSheet(`<div class="sheet-handle"></div><div style="padding:4px 16px 16px">
      <div style="font-size:16px;font-weight:900;margin-bottom:10px">Бонусы команды${teamName ? ` ${esc(teamName)}` : ""}</div>
      ${["tiger", "king", "none"].map(k=>`<button class="sbtn bonus-scheme-opt ${cur === k ? "active" : ""}" onclick="saveTeamScheme('${teamId}','${k}')">
        <b>${SCHEME_LABEL[k]}</b></button>`).join("")}
    </div>`);
  }

  async function saveTeamScheme(teamId, scheme){
    try{
      const r = await postJson(`/api/miniapp/teams/${encodeURIComponent(teamId)}/bonus-scheme`, { scheme });
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){ toast(bonusError(d.error) || "Ошибка"); return; }
      S.teamBonusScheme = S.teamBonusScheme || {};
      S.teamBonusScheme[teamId] = scheme;
      closeSheet();
      toast("Сохранено ✓");
      if(typeof renderStats === "function" && S.page === "stats") renderStats();
    }catch(_e){ toast("Нет связи"); }
  }

  // ---------------------------------------------------------------- agency settings (in the payroll gear)
  function levelsText(levels){ return (levels || []).map(([a, b])=>`${a}:${b}`).join(", "); }

  async function bonusRulesHtml(){
    let rules = S.bonusRules;
    if(!rules){
      try{
        const r = await api("/api/miniapp/bonus/rules");
        const d = await r.json().catch(()=>({}));
        if(r.ok && d.ok) rules = S.bonusRules = d.rules;
      }catch(_e){}
    }
    if(!rules) return "";
    return `<div class="bonus-rules">
      <div style="font-size:13px;font-weight:900;margin:14px 0 8px">Бонусы KPI</div>
      <div class="field"><label>Tiger Bonus: тигрики:сумма</label><input id="br-tiger" value="${esc(levelsText(rules.tiger_levels))}"></div>
      <div class="field"><label>Бонус за закрепы: закрепы:сумма</label><input id="br-fix" value="${esc(levelsText(rules.fix_levels))}"></div>
      <div class="bonus-rules-grid" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
        <div class="field"><label>Смена, $</label><input id="br-min" inputmode="numeric" value="${esc(rules.shift_min)}"></div>
        <div class="field"><label>Смена x2, $</label><input id="br-high" inputmode="numeric" value="${esc(rules.shift_high)}"></div>
        <div class="field"><label>Дней на закреп</label><input id="br-days" inputmode="numeric" value="${esc(rules.fix_days)}"></div>
      </div>
      <div class="bonus-rules-grid" style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
        <div class="field"><label>Право на закреп, $</label><input id="br-fmin" inputmode="numeric" value="${esc(rules.fix_min)}"></div>
        <div class="field"><label>Подтверждение, $</label><input id="br-ftarget" inputmode="numeric" value="${esc(rules.fix_target)}"></div>
        <div class="field"><label>Развитие, $</label><input id="br-growth" inputmode="numeric" value="${esc(rules.growth_amount)}"></div>
      </div>
      <div class="bonus-rules-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <div class="field"><label>Дни напоминаний</label><input id="br-remind" value="${esc((rules.remind_days || []).join(", "))}"></div>
        <div class="field"><label>Дата назад, дней</label><input id="br-back" inputmode="numeric" value="${esc(rules.back_days)}"></div>
      </div>
      <label class="payout-person-toggle"><input type="checkbox" id="br-daylimit" ${rules.day_limit ? "checked" : ""}><span>Не больше 2 тигриков за день</span></label>
    </div>`;
  }

  async function saveBonusRules(){
    if(!document.getElementById("br-tiger")) return true;
    const body = {
      tiger_levels: document.getElementById("br-tiger").value,
      fix_levels: document.getElementById("br-fix").value,
      shift_min: document.getElementById("br-min").value,
      shift_high: document.getElementById("br-high").value,
      fix_days: document.getElementById("br-days").value,
      fix_min: document.getElementById("br-fmin").value,
      fix_target: document.getElementById("br-ftarget").value,
      growth_amount: document.getElementById("br-growth").value,
      remind_days: document.getElementById("br-remind").value,
      back_days: document.getElementById("br-back").value,
      day_limit: !!document.getElementById("br-daylimit").checked,
    };
    try{
      const r = await postJson("/api/miniapp/bonus/rules", body);
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){ toast(bonusError(d.error) || "Ошибка в бонусах KPI"); return false; }
      S.bonusRules = d.rules;
      return true;
    }catch(_e){ toast("Нет связи"); return false; }
  }

  Object.assign(global, {
    loadBonusMe, loadBonusOperator, renderBonusCard, bonusMountHtml, mountMyBonus, refreshBonusMounts, operatorBonusMountHtml,
    kpiSubtypesFilter, kpiFormHtml, kpiPayloadExtras, bonusError, isAutoShiftSub,
    checkShiftKpi, showShiftKpiSheet, showMissedShift, fixShiftKpi, shiftKpiButtonHtml, beforeShiftClose,
    openTeamNowPage, setTeamNow, exportTeamNow, reopenBonusPeriod, doReopenBonusPeriod, closeBonusPeriod,
    openFixationsPage, setFixFilter, showFixFilter, cycleFixSort, sortFixations: sortFix, openFixationCard, decideFixation, paintFixationsKeepFocus,
    showTeamSchemeSheet, saveTeamScheme, teamSchemeOf, bonusRulesHtml, saveBonusRules,
  });
})(window);
