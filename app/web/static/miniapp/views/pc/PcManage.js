/* PC pages, part 3: Управление (approval queue, chatters, models, roles and access, shifts) and the journal. */
(function initPcManage() {
  const { esc, arg, money, icon, btn, seg, head, panel, tag, table, empty } = Pc;

  function tabOf(){
    if(S.managementTab === "models"){ S.managementTab = "people"; S.projectPeopleTab = "models"; }
    if(S.managementTab === "people") return S.projectPeopleTab === "models" ? "models" : (S.projectPeopleTab === "admins" && canManageAdmins() ? "admins" : "operators");
    return S.managementSubtab === "shifts" ? "shifts" : "journal";
  }
  Pc.manageTab = function(t){
    if(t === "journal"){ setManagementTab("journal"); return; }
    if(t === "shifts"){ setManagementShifts(); renderProject(); return; }
    S.projectPeopleTab = t === "admins" ? "admins" : t;
    setManagementTab("people");
  };
  function pageHead(t){
    const waiting = getAdminProfileNotifications().filter(x=>x.a.requireAction && (x.a.status || "new") === "new").length;
    const shifts = (SHIFT_SUBMISSIONS || []).filter(s=>(s.status || "") === "submitted").length;
    const items = [["journal", "Подтверждения", waiting || ""], ["operators", "Операторы"], ["models", "Модели"], canManageAdmins() ? ["admins", "Роли и доступы"] : null, ["shifts", "Смены", shifts || ""]];
    const right = {
      journal: btn("Закрепы", "openFixationsPage()", { icon: "pin" }) + btn("Реквизиты", "showPaymentRequisitesSheet()", { icon: "card" }) + (S.isAdmin ? btn("", "openSettingsLogPage()", { icon: "book", title: "Лог изменений" }) : "") + btn("Журнал", "openAdminJournal('all')", { icon: "list", kind: "primary" }),
      operators: btn("Удалённые", "showDeletedOperatorsSheet()", { icon: "trash" }) + btn("Добавить оператора", "showAddOpToDBSheet()", { icon: "plus", kind: "primary" }),
      models: (S.isAdmin ? btn("Объединить страницы", "showModelGroupSheet('')", { icon: "layers" }) : "") + btn("Добавить страницу", "showAddModelSheet()", { icon: "plus", kind: "primary" }),
      admins: btn("Список ролей", "openRolesListPage()", { icon: "list" }) + btn("Добавить тимлида", "showAddAdminSheet()", { icon: "plus", kind: "primary" }),
      shifts: "",
    }[t];
    return head("Управление", seg(items, t, (v)=>`Pc.manageTab('${v}')`), right);
  }

  // ---- approval queue: one line per request. Colours of the cards are the owner's: same as on the phone.
  function queueRow({ a, idx }){
    const status = a.status || "new", isAction = a.requireAction, isKpi = a.kind === "kpi_info" || a.typeId === "kpi";
    const cancel = a.kind === "cancel" && isAction && status === "new", split = a.kind === "split" && isAction && status === "new", late = !!a.isLateIncome;
    const badge = status === "approved" ? incomeStatusBadgeHtml("approved", "подтв.")
      : status === "rejected" ? incomeStatusBadgeHtml("rejected", "откл.")
      : cancel ? `<span style="font-size:9px;font-weight:800;color:var(--red);background:rgba(248,113,113,.14);padding:2px 6px;border-radius:999px">запрос на отмену</span>`
      : isAction ? incomeStatusBadgeHtml("pending_admin", "на подтверждении")
      : `<span style="font-size:9px;font-weight:800;color:var(--hint);background:var(--wa-70);padding:2px 6px;border-radius:999px">инфо</span>`;
    const ink = window.OfUiDesign ? OfUiDesign.ink : (x)=>`rgba(255,255,255,${x})`;
    const bg = split ? "linear-gradient(180deg,rgba(56,189,248,.16),rgba(56,189,248,.08))" : cancel ? "linear-gradient(180deg,rgba(248,113,113,.14),rgba(248,113,113,.07))" : late ? "linear-gradient(180deg,rgba(99,102,241,.12),rgba(99,102,241,.05))"
      : status === "rejected" ? "rgba(248,113,113,.06)" : status === "approved" ? "rgba(74,222,128,.06)" : ink(.03);
    const border = split ? "rgba(56,189,248,.42)" : cancel ? "rgba(248,113,113,.45)" : late ? "rgba(99,102,241,.38)" : status === "rejected" ? "rgba(248,113,113,.2)" : status === "approved" ? "rgba(74,222,128,.2)" : ink(.08);
    const color = isKpi ? "var(--num-neutral)" : (status === "rejected" || cancel || a.kind === "cancel") ? "var(--red)" : late ? "var(--gold)" : "var(--green)";
    const ocr = a.standardOcrReview ? `<div class="x-dim">OCR ${fmtPay(parseFloat(a.standardOcrReview.detected_total || 0))} / ${a.standardOcrReview.detected_count || 0} сумм</div>` : "";
    const extra = Pc.note(a.note || "", a.requisite);
    const user = String(a.operatorUsername || "").replace(/'/g, "&#39;");
    return `<div class="x-q" style="background:${bg};border-color:${border}">
      <div class="x-q-who">${personAva({ name: a.operator, color: a.color, telegram_id: a.operatorTgId }, 34)}<div><b>${esc(a.operator)}</b><div class="x-q-badges">${badge}${late ? lateIncomeBadgeHtml() : ""}</div></div></div>
      <div class="x-q-what"><b>${esc(a.model)}</b><span>${split ? `Разделение с ${esc(a.splitWithName || "коллегой")} · ` : ""}${esc(a.type)}${a.subtype ? ` · ${esc(a.subtype)}` : ""}</span>${ocr}</div>
      <div class="x-q-more">${late ? `<div style="color:var(--c-fbbf24,#fbbf24);font-weight:600">Поступило ${fmtDT(a.lateIncomeOccurredAt || a.createdAt)}</div>` : ""}${a.comment ? `<div>${esc(a.comment)}</div>` : ""}${extra || (a.comment || late ? "" : `<span class="x-dim">без комментария</span>`)}</div>
      <div class="x-q-sum" style="color:${color}">${a.amt ? `${isKpi ? "" : (a.kind === "cancel" || cancel) ? "-" : "+"}${fmtPay(a.amt)}` : (isKpi ? "KPI" : "")}<small>${fmtDT(a.createdAt)}</small></div>
      <div class="x-q-acts">${a.hasScreen ? btn("", `openIncomeScreen(${arg(a.screenToken)})`, { icon: "image", title: "Скрин" }) : ""}${btn("", `openTelegramChat(${a.operatorTgId || 0},'${user}')`, { icon: "send", title: "Написать в Telegram" })}${isAction && status === "new"
        ? btn("", `confirmAdminNotificationAction(${idx},'approve')`, { icon: "check", kind: "ok", title: "Подтвердить" }) + btn("", `confirmAdminNotificationAction(${idx},'reject')`, { icon: "x", kind: "no", title: "Отклонить" })
        : (!isAction ? btn("", `dismissAdminPayment(${idx})`, { icon: "x", title: "Убрать" }) : "")}</div>
    </div>`;
  }
  function feed(){
    const rows = (S.adminRealtimeStream || []).slice(0, 16).map(a=>{
      const dt = new Date(a.time || Date.now());
      const time = Number.isNaN(dt.getTime()) ? "--:--" : dt.toLocaleTimeString("ru-RU", { hour12: false, hour: "2-digit", minute: "2-digit" });
      const t = (a.typeId || "standard").trim(), amount = Number(a.amount || 0);
      const tone = a.isNegative ? "x-red" : t === "kpi" ? "x-violet" : "x-green";
      return `<div class="x-feed"><time>${time}</time><div><b>${esc(a.operator || "Оператор")}</b><span>${esc(a.subtype || "Событие")}</span></div><strong class="${tone}">${t === "kpi" ? "KPI" : amount ? `${a.isNegative ? "-" : "+"}${fmtPay(amount)}` : "-"}</strong></div>`;
    }).join("");
    return panel(`<i class="x-live"></i>Последние транзакции`, "", rows || empty("Поток пока пуст"), "x-feedbox");
  }
  function journalTab(){
    const all = getAdminProfileNotifications().filter(x=>x.a.requireAction || S.adminCanApprove === false);
    const shown = S.adminQueueExpanded ? all : all.slice(0, 12);
    const rest = all.length - shown.length;
    return `<div class="x-cols x-cols--side"><div>${panel("Подтверждение оплат", all.length ? `${all.length} в очереди` : "", all.length
      ? `<div class="x-queue">${shown.map(queueRow).join("")}</div>${rest > 0 || S.adminQueueExpanded && all.length > 12 ? `<div class="x-more">${btn(S.adminQueueExpanded ? "Свернуть" : `Показать ещё ${rest}`, "toggleAdminQueueExpanded()")}</div>` : ""}`
      : empty("Всё разобрано: новых запросов нет"))}</div><aside>${feed()}</aside></div>`;
  }

  // ---- chatters
  function operatorsTab(){
    const q = String(Pc.ui.opsQ || "").trim().toLowerCase();
    const teams = (typeof getLoadedTeamDashboard === "function" && getLoadedTeamDashboard().teams) || (S.teamDashboard && S.teamDashboard.teams) || [];
    const teamOf = new Map();
    teams.forEach(t=>(t.members || []).forEach(m=>teamOf.set(String(m.operator_id || ""), t)));
    const rows = (OPS || []).filter(o=>!q || `${o.name} ${o.tg_contact || ""} ${o.tg || ""}`.toLowerCase().includes(q));
    const online = (o)=>teamOperatorIsOnShift({ operator_id: o._uuid, telegram_id: o.tg });
    return panel("", "", `<div class="x-toolbar">${Pc.search("pc-ops-q", Pc.ui.opsQ, "Имя, @username или ID", "Pc.set('opsQ',this.value)")}<div class="x-toolbar-r x-dim">${rows.length} чел. · на смене ${rows.filter(online).length}</div></div>` + table("people", [
      { k: "name", t: "Оператор", val: o=>String(o.name || ""), cell: o=>Pc.person(opAva(o, 34), esc(o.name || o.tg_contact || "Оператор"), o.tg_contact ? esc(o.tg_contact) : `ID ${o.tg || "?"}`) },
      { k: "team", t: "Команда", val: o=>{ const t = teamOf.get(String(o._uuid)); return t ? t.name : "яяя"; }, cell: o=>{ const t = teamOf.get(String(o._uuid)); return t ? `<span class="x-team"><i class="x-dot" style="background:${esc(ownerTeamColorV2(t))}"></i>${esc(t.name)}</span>` : tag("без команды", "red"); } },
      { k: "on", t: "Смена", val: o=>online(o) ? 0 : 1, cell: o=>online(o) ? tag("на смене", "green") : `<span class="x-dim">не на смене</span>` },
      { k: "dur", t: "В команде", val: o=>{ const p = String(o.joined || "").split("."); return p.length === 3 ? -Number(`${p[2].length === 2 ? "20" + p[2] : p[2]}${p[1]}${p[0]}`) : 0; }, cell: o=>esc(workDuration(o.joined) || "-") },
      { k: "all", t: "Внесено за всё время", num: 1, val: o=>Number(o.alltime_earned || 0), cell: o=>`<b class="x-green">${money(o.alltime_earned)}</b>` },
      { k: "act", acts: 1, w: "1%", cell: o=>`<div class="x-acts">${btn("Статистика", `Pc.openOperator(${arg(String(o._uuid))},${Number(o.tg)})`, { icon: "chart" })}${btn("", `showEditOpSheet(${Number(o.tg)})`, { icon: "edit", title: "Редактировать" })}${btn("", `showDeleteOperatorSheet(${arg(o._uuid)})`, { icon: "trash", kind: "quiet", title: "Удалить" })}</div>` },
    ], rows, { sort: ["all", -1], click: o=>`showOpProfileSheet(${Number(o.tg)})`, empty: "Никого не нашли" }));
  }

  // ---- models: the person and the pages under it
  function modelsTab(){
    const groups = modelGroupsList(), ids = new Set(groups.map(g=>String(g.id)));
    if(S.isAdmin && typeof loadModelGroupsFull === "function" && !modelPagePercentsKnown() && !S.__mgPctLoading){
      S.__mgPctLoading = true;
      loadModelGroupsFull().then(()=>{ S.__mgPctLoading = false; if(S.page === "project") renderProject(); });
    }
    const platform = (m)=>(platformsList().find(p=>String(p.id) === modelPlatformId(m)) || {}).name || "OnlyFans";
    const pageTr = (m)=>`<tr class="x-click" onclick="showModelProfileSheet(${arg(m._uuid)})"><td><span class="x-indent">${esc(m.name)}</span></td><td>${esc(platform(m))}</td><td>${m.tg_contact ? `<span class="x-cut">${esc(m.tg_contact)}</span>` : `<span class="x-dim">-</span>`}</td>
      <td onclick="event.stopPropagation()"><button type="button" class="x-switch${m.active ? " on" : ""}" role="switch" aria-checked="${!!m.active}" onclick="toggleModelActive(${arg(m._uuid)},${m.active ? 0 : 1})"><i></i>${m.active ? "активна" : "выключена"}</button></td>
      <td class="acts" onclick="event.stopPropagation()"><div class="x-acts">${btn("", `showEditModelSheet(${arg(m._uuid)})`, { icon: "edit", title: "Редактировать" })}${btn("", `showDeleteModelSheet(${arg(m._uuid)})`, { icon: "trash", kind: "quiet", title: "Удалить" })}</div></td></tr>`;
    const colg = `<thead><tr><th>Страница</th><th style="width:16%">Площадка</th><th style="width:26%">Ссылка</th><th style="width:14%">Статус</th><th style="width:1%"></th></tr></thead>`;
    const cards = groups.map(g=>{
      const pages = _modelGroupMembers(g.id), pct = modelGroupPercent(g.id);
      return panel(`<i class="x-dot" style="background:${modelColorByName(g.name)}"></i>${esc(g.name)}<em>${pages.length} стр.</em>`,
        `${pct != null ? btn(`Процент ${Math.round(pct * 1000) / 10}%`, `showModelGroupPctSheet(${arg(g.id)})`) : ""}${btn("Аналитика", `openModelGroupAnalytics(${arg(g.id)})`, { icon: "chart" })}${canManagePayroll() ? btn("Зарплата", `openModelGroupPayroll(${arg(g.id)})`, { icon: "wallet" }) : ""}${btn("", `showModelGroupSheet(${arg(g.id)})`, { icon: "edit", title: "Изменить модель" })}`,
        `<div class="x-tablewrap"><table class="x-table">${colg}<tbody>${pages.map(pageTr).join("") || `<tr><td colspan="5">${empty("Нет страниц")}</td></tr>`}</tbody></table></div>`);
    }).join("");
    const loose = sortModelsByActiveThenName(MODELS).filter(m=>!m.groupId || !ids.has(String(m.groupId)));
    return `<div class="x-stack">${cards}${loose.length ? panel(groups.length ? "Страницы без модели" : "Модели", `${loose.length}`, `<div class="x-tablewrap"><table class="x-table">${colg}<tbody>${loose.map(pageTr).join("")}</tbody></table></div>`) : ""}</div>`;
  }

  // ---- roles: access matrix
  const PERMS = [["notifications_enabled", "Уведом-ления", 1], ["can_approve", "Апрув оплат", 1], ["can_manage_admins", "Тимлиды и роли", 1], ["can_manage_payroll", "Зарплаты", 1], ["can_view_other_teams", "Чужие команды", 1], ["can_view_analytics", "Аналитика", 1], ["can_delete_income", "Удаление записей", 0]];
  function adminsTab(){
    if(!ADMINS.length && !S.__managementAdminsLoading && typeof loadPeopleDomain === "function"){
      S.__managementAdminsLoading = true;
      loadPeopleDomain(true).then(()=>{ if(S.page === "project") renderProject(); }).catch(()=>null).finally(()=>{ S.__managementAdminsLoading = false; });
    }
    ensureRolesLoaded(()=>{ if(S.page === "project") renderProject(); });
    const st = rolesState();
    const perm = (a, k, def)=>def ? a[k] !== false : a[k] === true;
    const canEdit = (a)=>isCurrentOwner() || a.is_owner !== true;
    const personOf = (a)=>rolesPeople().find(p=>String(p.user_id || "") === String(a._uuid));
    const team = table("admins", [
      { k: "name", t: "Тимлид", val: a=>String(a.name || ""), cell: a=>Pc.person(adminAva(a, 34), `${esc(a.name || "Тимлид")}${a.is_owner === true ? " " + tag("владелец", "green") : ""}`, a.username ? "@" + esc(a.username) : `ID ${a.tg || "?"}`) },
      { k: "role", t: "Роль", acts: 1, w: "190px", cell: a=>{
        const p = personOf(a), rid = p && p.role_id ? String(p.role_id) : "";
        if(!st.data) return `<span class="x-dim">...</span>`;
        if(!canEdit(a)) return esc((roleById(rid) || {}).name || "без роли");
        return `<select class="x-select" onchange="assignAdminRole(${arg(a._uuid)},this.value,this)"><option value="">Без роли</option>${rolesList().map(r=>`<option value="${esc(r.id)}"${String(r.id) === rid ? " selected" : ""}>${esc(r.name)}</option>`).join("")}</select>`; } },
      ...PERMS.map(([k, t, def])=>({ k, t: t.replace("-", "&shy;"), acts: 1, cell: a=>{
        const on = perm(a, k, def);
        return `<button type="button" class="x-check${on ? " on" : ""}" role="switch" aria-checked="${on}" ${canEdit(a) ? `onclick="toggleAdminSetting(${arg(a._uuid)},'${k}',${on ? 0 : 1})"` : "disabled"}>${on ? icon("check") : ""}</button>`; } })),
      { k: "op", t: "Ещё и чатер", acts: 1, cell: a=>canEdit(a) ? `<input type="checkbox" class="x-cb" ${a.lead_operator_id ? "checked" : ""} title="Внесение дохода и профиль оператора в том же аккаунте" onchange="toggleLeadOperator(${arg(a._uuid)},this.checked,this)">` : (a.lead_operator_id ? "да" : "-") },
      { k: "act", acts: 1, w: "1%", cell: a=>canEdit(a) ? `<div class="x-acts">${btn("", `showEditAdminSheet(${arg(a._uuid)})`, { icon: "edit", title: "Редактировать" })}${btn("", `showRemoveAdminSheet(${arg(a._uuid)},${arg(a.name || "Тимлид")})`, { icon: "trash", kind: "quiet", title: "Убрать тимлида" })}</div>` : "" },
    ], ADMINS, { click: a=>`showAdminProfileSheet(${arg(a._uuid)})`, empty: "Тимлидов пока нет" });
    const people = st.data ? rolesPeople().filter(p=>!p.has_login) : [];
    return `<div class="x-stack">${panel("Тимлиды и доступы", "", team, "x-matrix")}${panel("Сотрудники без входа в приложение", btn("Добавить", "showRolePersonSheet('')", { icon: "plus" }), table("staff", [
      { k: "name", t: "Сотрудник", val: p=>p.name, cell: p=>Pc.person("", esc(p.name), p.telegram_username ? "@" + esc(p.telegram_username) : "без username") },
      { k: "role", t: "Роль", cell: p=>{ const r = p.role_id ? roleById(p.role_id) : null; return r ? esc(r.name) : `<span class="x-dim">без роли</span>`; } },
      { k: "pay", t: "Оплата", cell: p=>{ const r = p.role_id ? roleById(p.role_id) : null; return r && r.summary ? esc(r.summary) : "-"; } },
      { k: "req", t: "Реквизиты", cell: p=>p.requisites ? `<span class="x-cut">${esc(p.requisites)}</span>` : "-" },
      { k: "act", acts: 1, w: "1%", cell: p=>btn("Изменить", `showRolePersonSheet(${arg(p.id)})`) },
    ], people, { empty: st.data ? "Здесь будут люди с ролью без доступа к приложению: контент-менеджер, рекламщик" : "Загрузка" }))}</div>`;
  }

  Pc.wrap("renderProject", function(orig){
    const el = document.getElementById("page-project");
    const vm = typeof getProjectScreenVm === "function" ? getProjectScreenVm() : null;
    if(!el || !vm) return orig();
    const t = tabOf();
    if(t === "shifts"){
      orig();
      el.querySelector(".management-tabs")?.remove();
      el.querySelector(".management-back-link")?.remove();
      const box = document.createElement("div");
      box.className = "x-page x-page--shifts";
      box.innerHTML = pageHead(t);
      while(el.firstChild) box.appendChild(el.firstChild);
      el.appendChild(box);
      el.__pcHtml = "";
      return;
    }
    if(t === "journal" && !(typeof getProfileScreenVm === "function" && getProfileScreenVm())){
      Pc.paint(el, `<div class="x-page">${pageHead(t)}${panel("", "", Pc.loading())}</div>`);
      ensureScreenLoaded("profile", { tries: 4, delayMs: 1200 }).then(()=>{ if(S.page === "project") renderProject(); }).catch(()=>null);
      return;
    }
    Pc.paint(el, `<div class="x-page">${pageHead(t)}${t === "operators" ? operatorsTab() : t === "models" ? modelsTab() : t === "admins" ? adminsTab() : journalTab()}</div>`);
    schedulePersist();
  });
  // Live updates of the queue call renderProfile: on PC the queue belongs to renderProject.
  Pc.wrap("renderProfile", function(orig, targetId){
    if(S.isAdmin && S.page === "project"){ if(tabOf() === "journal") renderProject(); return; }
    return targetId === undefined ? orig() : orig(targetId);
  });

  // ---- journal as a table
  Pc.wrap("_repaintAdminJournalList", function(orig){
    const el = document.getElementById("admin-journal-list");
    if(!el) return orig();
    const J = window.JournalFilterSheets, all = S.adminJournalAllRows || [];
    const raw = J ? J.applyJournalFilters(all, _ensureAdminJournalFilters(), { typeOf: J.adminJournalTypeOf, modelOf: r=>journalModelFilterKey(r), operatorOf: r=>r.operatorId || "", requisiteOf: J.journalRowRequisiteId }) : all;
    const rows = sortByAmountDir(raw, n=>Math.abs(Number(n.amt || 0)), "adminJournal");
    const count = Math.min(rows.length, Number(S.adminJournalVisibleCount || 60));
    const total = rows.reduce((s, n)=>s + (n.kind === "cancel" || String(typeof incomeRowEntryStatus === "function" ? incomeRowEntryStatus(n) : n.entryStatus) !== "approved" ? 0 : Number(n.amt || 0)), 0);
    const html = `<div class="x-toolbar"><span class="x-dim">Показано ${count} из ${rows.length}${rows.length !== all.length ? ` (всего ${all.length})` : ""}</span><div class="x-toolbar-r">Подтверждено <b class="x-green">${fmtPay(total)}</b></div></div>` + table("journal", [
      { k: "at", t: "Отправлено", w: "130px", cell: n=>`${fmtDT(n.createdAt)}${n.isLateIncome ? `<small class="x-gold">поступило ${fmtDT(n.lateIncomeOccurredAt || n.createdAt)}</small>` : ""}` },
      { k: "op", t: "Чатер", cell: n=>`<b>${esc(n.operator || "Оператор")}</b>` },
      { k: "kind", t: "Тип", cell: n=>{ const st = adminJournalCardStyle(n); return `<span class="x-tag" style="color:${st.color};background:${st.bg}">${st.label}</span>${n.kind === "split" && n.splitWithName ? `<small>с ${esc(n.splitWithName)}</small>` : ""}`; } },
      { k: "what", t: "Запись", cell: n=>n.kind === "shift" ? `Период ${esc(n.shiftPeriodStart || "-")} - ${esc(n.shiftPeriodEnd || "-")}` : `${esc(n.model || "-")}<small>${esc(n.type || "-")}${n.subtype ? ` · ${esc(n.subtype)}` : ""}</small>` },
      { k: "note", t: "Детали", w: "24%", cell: n=>`${typeof rejectReasonHtml === "function" ? rejectReasonHtml(n, { size: "11px" }) : ""}${Pc.note(n.note || "", n.requisite)}` },
      { k: "st", t: "Статус", cell: n=>`${incomeStatusBadgeHtml(typeof incomeRowEntryStatus === "function" ? incomeRowEntryStatus(n) : (n.entryStatus || n.status), typeof journalRowStatusLabel === "function" ? journalRowStatusLabel(n) : "")}${n.resolvedAt ? `<small>${fmtDT(n.resolvedAt)}${n.resolvedByName ? ` · ${esc(n.resolvedByName)}` : ""}</small>` : ""}` },
      { k: "sum", t: "Сумма", num: 1, cell: n=>n.amt ? `<b style="color:${journalAmountColor(n)}">${n.kind === "cancel" ? "-" : "+"}${fmtPay(n.amt)}</b>` : "-" },
      { k: "act", acts: 1, w: "1%", cell: n=>`<div class="x-acts">${n.screenToken ? btn("", `openIncomeScreen(${arg(n.screenToken)})`, { icon: "image", title: "Скрин" }) : ""}${canDeleteIncomeRow(n) ? incomeDeleteButtonHtml(n.entryId, "Удалить") : ""}</div>` },
    ], rows.slice(0, count), { empty: "Записей за выбранный период нет" }) + (count < rows.length ? `<div class="x-more">${btn("Загрузить ещё", "S.adminJournalVisibleCount=(S.adminJournalVisibleCount||60)+60;_repaintAdminJournalList()")}</div>` : "");
    el.innerHTML = `<section class="x-panel">${html}</section>`;
  });
})();
