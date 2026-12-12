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

  function renderBonusCard(b){
    if(!b || !b.scheme || b.scheme === "none") return "";
    const tiger = b.scheme === "tiger";
    const parts = [];
    if(tiger){
      const n = b.tigers || 0, nx = b.tiger_next, max = b.tiger_max || 0;
      const line = [`${n} ${plural(n, "тигрик", "тигрика", "тигриков")}`];
      if(nx) line.push(`до +${money(nx.amount)} осталось ${nx.left}`);
      if(max && n < max){
        const top = (b.tiger_levels || []).slice(-1)[0];
        if(top && (!nx || nx.need !== top[0])) line.push(`до максимума +${money(top[1])} осталось ${max - n}`);
      }
      const br = b.tigers_breakdown || {};
      parts.push(`<div class="bonus-head"><span>🐯 Тигрики за период</span><b>${n}</b></div>
        <div class="bonus-line">${line.join(" · ")}</div>
        ${ladderHtml(n, b.tiger_levels)}
        <div class="bonus-sub">смены ${br.shifts || 0} · закрепы ${br.fixes || 0} · развитие ${br.growth || 0}${b.pending_points ? ` · <span style="color:var(--orange)">ожидает подтверждения: +${b.pending_points}</span>` : ""}</div>`);
    }
    const fc = b.confirmed_fixations || 0;
    parts.push(`<div class="bonus-head" style="margin-top:${tiger ? 12 : 0}px"><span>✊ Подтверждённые закрепы</span><b>${fc}</b></div>
      ${ladderHtml(fc, b.fix_levels)}`);
    const bonusLine = tiger
      ? `Tiger Bonus ${money(b.tiger_bonus)} + закрепы ${money(b.fix_bonus)}`
      : `Бонус за закрепы ${money(b.fix_bonus)}`;
    parts.push(`<div class="bonus-total"><span>Текущий бонус</span><b>${money(b.bonus_total)}</b></div>
      <div class="bonus-sub">${bonusLine}</div>`);
    const open = (b.fixations || []).filter(f=>["pending_new", "active", "pending_confirm", "overdue"].includes(f.status));
    if(open.length){
      parts.push(`<div class="bonus-head" style="margin-top:12px"><span>Активные закрепы</span><b>${open.length}</b></div>
        <div class="bonus-fix-list">${open.map(f=>fixRowHtml(f)).join("")}</div>`);
    }
    const pend = b.pending || [];
    if(pend.length){
      parts.push(`<div class="bonus-head" style="margin-top:12px"><span>На подтверждении</span><b>${pend.length}</b></div>
        <div class="bonus-sub">${pend.slice(0, 8).map(p=>`${esc(KIND[p.kind] || p.subtype || "")}${p.points ? ` (+${p.points})` : ""}`).join(" · ")}</div>`);
    }
    return `<div class="card bonus-card">${parts.join("")}</div>`;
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
    no_shift: "Смена не открыта", no_payments: "В смене нет платежей", invalid_rules: "Проверьте числа", invalid_scheme: "Неверная схема",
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
      S.shiftKpi = d;
      const popKey = `${d.shift_id}:${d.level}`;
      if(d.can_fix && (opts && opts.popup) && S.__shiftKpiPopped !== popKey){
        S.__shiftKpiPopped = popKey;
        showShiftKpiSheet();
      }
      if(prev.can_fix !== d.can_fix && S.page === "income" && typeof renderIncome === "function") renderIncome();
      return d;
    }catch(_e){ return null; }
  }

  function showShiftKpiSheet(onLater){
    const d = S.shiftKpi || {};
    const title = d.level === 250 ? "Смена 250+, нажми, чтобы зафиксировать" : "Ты выполнил KPI: смена 100+. Нажми, чтобы зафиксировать";
    S.__shiftKpiLater = onLater || null;
    showSheet(`<div class="sheet-handle"></div>
      <div style="padding:6px 16px 16px;text-align:center">
        <div style="font-size:34px">🐯</div>
        <div style="font-size:16px;font-weight:900;margin:6px 0 4px">${esc(title)}</div>
        <div style="font-size:12px;color:var(--hint);margin-bottom:14px">Сумма смены ${money(d.total)} net</div>
        <button class="okbtn" style="margin:0 0 8px" onclick="fixShiftKpi()">Зафиксировать KPI</button>
        <button class="sbtn" style="width:100%" onclick="closeSheet();if(S.__shiftKpiLater){const f=S.__shiftKpiLater;S.__shiftKpiLater=null;f();}">Позже</button>
      </div>`);
  }

  async function fixShiftKpi(){
    try{
      const r = await postJson("/api/miniapp/bonus/shift-kpi/fix", { shift_id: (S.shiftKpi || {}).shift_id });
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){ toast(bonusError(d.error) || "Не удалось зафиксировать"); return; }
      S.shiftKpi = d.state;
      closeSheet();
      toast("KPI смены зафиксирован ✓");
      loadBonusMe(true).then(refreshBonusMounts);
      if(S.page === "income" && typeof renderIncome === "function") renderIncome();
      if(S.__shiftKpiLater){ const f = S.__shiftKpiLater; S.__shiftKpiLater = null; f(); }
    }catch(_e){ toast("Нет связи"); }
  }

  function shiftKpiButtonHtml(){
    const d = S.shiftKpi;
    if(!d || !d.can_fix) return "";
    return `<button class="addbtn bonus-shift-btn" onclick="showShiftKpiSheet()">🐯 Зафиксировать KPI · ${d.level === 250 ? "смена 250+" : "смена 100+"}</button>`;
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

  function renderFixationsPage(){
    const st = fixState();
    const d = st.data;
    const head = `<div class="journal-header"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px"><div style="font-size:14px;font-weight:900">Закрепы</div><button class="sbtn bonus-head-btn" onclick="openTeamNowPage()">Сводка за период</button></div>`;
    if(!d) return head + `</div><div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div></div>`;
    if(d.error) return head + `</div><div class="card" style="color:var(--red)">Не удалось загрузить</div>`;
    let rows = (d.fixations || []).filter(f=>!["released", "rejected"].includes(f.status) || st.status === f.status);
    const q = String(st.q || "").trim().toLowerCase().replace(/^@/, "");
    if(q) rows = rows.filter(f=>(f.fan || "").includes(q) || (f.operator_name || "").toLowerCase().includes(q));
    if(st.team) rows = rows.filter(f=>f.team_id === st.team);
    if(st.status) rows = rows.filter(f=>f.status === st.status);
    if(st.model) rows = rows.filter(f=>(f.model_name || "") === st.model);
    if(st.term) rows = rows.filter(f=>termOf(f) === st.term);
    const key = { days: f=>f.days_left == null ? 9999 : f.days_left, op: f=>f.operator_name || "", fan: f=>f.fan || "",
      model: f=>f.model_name || "", date: f=>f.reached80_on || "", status: f=>f.status || "", net: f=>f.fan_net || 0 }[st.sort] || (f=>f.days_left);
    rows.sort((a, b)=>{ const x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * st.dir; });
    const models = Array.from(new Set((d.fixations || []).map(f=>f.model_name).filter(Boolean))).sort();
    const opt = (v, l, cur)=>`<option value="${esc(v)}" ${cur === v ? "selected" : ""}>${esc(l)}</option>`;
    const filters = `<input class="bonus-search" placeholder="Поиск по фану или чатеру" value="${esc(st.q)}" oninput="S.fixTable.q=this.value;clearTimeout(window.__fixQ);window.__fixQ=setTimeout(()=>{paintFixationsKeepFocus()},250)">
      <div class="bonus-filters">
        ${d.can_switch ? `<select onchange="setFixFilter('scope',this.value)">${opt("mine", "Моя команда", st.scope)}${opt("all", "Всё агентство", st.scope)}</select>` : ""}
        <select onchange="setFixFilter('team',this.value)">${opt("", "Все команды", st.team)}${(d.teams || []).map(t=>opt(t.id, t.name, st.team)).join("")}</select>
        <select onchange="setFixFilter('model',this.value)">${opt("", "Все модели", st.model)}${models.map(m=>opt(m, m, st.model)).join("")}</select>
        <select onchange="setFixFilter('status',this.value)">${opt("", "Все статусы", st.status)}${Object.entries(STATUS).map(([k, v])=>opt(k, v[0], st.status)).join("")}</select>
        <select onchange="setFixFilter('term',this.value)">${opt("", "Любой срок", st.term)}${opt("today", "Сегодня истекает", st.term)}${opt("1-3", "1–3 дня", st.term)}${opt("3+", "Больше 3 дней", st.term)}${opt("overdue", "Просрочен", st.term)}</select>
      </div>`;
    const th = (col, label)=>`<th onclick="sortFixations('${col}')">${label}${st.sort === col ? (st.dir > 0 ? " ▲" : " ▼") : ""}</th>`;
    const table = rows.length ? `<div class="bonus-table-wrap"><table class="bonus-table">
        <thead><tr>${th("fan", "Фан · чатер")}${th("days", "Осталось")}${th("status", "Статус")}${th("model", "Модель")}${th("date", "$80")}${th("net", "Net")}</tr></thead>
        <tbody>${rows.map(f=>{
          const s = STATUS[f.status] || [f.status, "var(--hint)"];
          const open = ["pending_new", "active", "overdue"].includes(f.status);
          const days = !open || f.days_left == null ? "—" : (f.days_left < 0 ? "просрочен" : `${f.days_left} дн`);
          return `<tr onclick="openFixationCard('${f.id}')">
            <td><b>${esc(f.fan)}</b><div class="bonus-fix-sub">${esc(f.operator_name)}${f.team_name ? ` · ${esc(f.team_name)}` : ""}</div>${f.times_fixed > 1 ? `<div class="bonus-fix-sub">закреплялся ${f.times_fixed} раз</div>` : ""}</td>
            <td style="white-space:nowrap">${open && f.color ? `<span class="bonus-dot" style="background:${COLOR[f.color]}"></span>` : ""}${days}</td>
            <td style="color:${s[1]};font-weight:800">${s[0]}</td>
            <td>${esc(f.model_name || "")}</td>
            <td>${f.reached80_on ? esc(f.reached80_on.split("-").reverse().slice(0, 2).join(".")) : ""}</td>
            <td>${money(f.fan_net)}</td></tr>`;
        }).join("")}</tbody></table></div>` : `<div class="card" style="color:var(--hint);font-size:12px">Закрепов нет</div>`;
    return head + filters + `</div>` + table;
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
      <div class="bonus-kv"><span>Дедлайн</span><b>${f.deadline_at ? new Date(f.deadline_at).toLocaleDateString("ru-RU") : "—"}</b></div>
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
    let head = `<div class="journal-header"><div style="font-size:14px;font-weight:900;margin-bottom:8px">Сводка за период</div>
      <div class="tabs" style="margin-bottom:8px">${tab("current", "Текущий")}${tab("previous", "Прошлый")}</div>`;
    if(!d) return head + `</div><div class="card"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div></div>`;
    if(d.error) return head + `</div><div class="card" style="color:var(--red)">Не удалось загрузить</div>`;
    const p = d.period || {};
    head += `${d.can_switch ? `<select class="bonus-scope" onchange="setTeamNow('scope',this.value)"><option value="mine" ${st.scope === "mine" ? "selected" : ""}>Моя команда</option><option value="all" ${st.scope === "all" ? "selected" : ""}>Всё агентство</option></select>` : ""}
      <div class="bonus-kv"><span>Период</span><b>${esc(p.label)}${p.which === "current" ? ` · до закрытия ${p.days_left} дн.` : (d.closed ? " · закрыт" : (d.reopened ? " · переоткрыт" : ""))}</b></div></div>`;
    const rows = d.rows || [];
    const table = rows.length ? `<div class="bonus-table-wrap"><table class="bonus-table">
      <thead><tr><th>Чатер</th><th>Тигрики</th><th>Закрепы</th><th>Tiger Bonus</th><th>За закрепы</th><th>Итого</th><th>Ставка</th></tr></thead>
      <tbody>${rows.map(r=>`<tr style="cursor:default"><td><b>${esc(r.name)}</b><div class="bonus-fix-sub">${esc(r.team_name || "")}</div></td>
        <td>${r.scheme === "tiger" ? r.tigers : "—"}</td><td>${r.confirmed}</td><td>${money(r.tiger_bonus)}</td><td>${money(r.fix_bonus)}</td>
        <td><b>${money(r.total)}</b></td><td>${esc(r.rate || "—")}</td></tr>`).join("")}
        <tr style="cursor:default"><td><b>Итого</b></td><td><b>${d.total.tigers}</b></td><td><b>${d.total.confirmed}</b></td><td><b>${money(d.total.tiger_bonus)}</b></td><td><b>${money(d.total.fix_bonus)}</b></td><td><b>${money(d.total.total)}</b></td><td></td></tr>
      </tbody></table></div>` : `<div class="card" style="color:var(--hint);font-size:12px">Нет чатеров с бонусной схемой</div>`;
    const hot = p.which === "current" ? `<div class="card" style="margin-top:10px"><div class="bonus-head"><span>🔥 Горит</span><b>${(d.hot || []).length}</b></div>
      ${(d.hot || []).map(h=>`<div class="bonus-fix-row"><div><b>${esc(h.fan)}</b><div class="bonus-fix-sub">${esc(h.operator_name)}</div></div>
        <div class="bonus-fix-side" style="color:${h.status === "overdue" ? "#ef4444" : "#f59e0b"};font-weight:800">${h.status === "overdue" ? "просрочен" : "последний день"}</div></div>`).join("") || `<div class="bonus-sub">Нет</div>`}</div>
      <div class="card" style="margin-top:10px"><div class="bonus-head"><span>На подтверждении</span><b>${(d.pending_by || []).reduce((a, x)=>a + x.count, 0)}</b></div>
      ${(d.pending_by || []).map(x=>`<div class="bonus-kv"><span>${esc(x.name)}</span><b>${x.count}</b></div>`).join("") || `<div class="bonus-sub">Нет</div>`}</div>` : "";
    const owner = d.can_reopen ? (d.closed
      ? `<button class="sbtn" style="width:100%;margin-top:8px" onclick="reopenBonusPeriod('${esc(p.from)}')">Переоткрыть период</button>`
      : `<button class="sbtn" style="width:100%;margin-top:8px" onclick="closeBonusPeriod('${esc(p.from)}')">Закрыть период</button>`) : "";
    return head + table + hot + `<button class="okbtn" style="width:100%;margin-top:12px" onclick="exportTeamNow()">Выгрузить CSV</button>` + owner;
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
    checkShiftKpi, showShiftKpiSheet, fixShiftKpi, shiftKpiButtonHtml, beforeShiftClose,
    openTeamNowPage, setTeamNow, exportTeamNow, reopenBonusPeriod, doReopenBonusPeriod, closeBonusPeriod,
    openFixationsPage, setFixFilter, sortFixations: sortFix, openFixationCard, decideFixation, paintFixationsKeepFocus,
    showTeamSchemeSheet, saveTeamScheme, teamSchemeOf, bonusRulesHtml, saveBonusRules,
  });
})(window);
