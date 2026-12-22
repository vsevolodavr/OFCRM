/* PC pages, part 2: Финансы (operators, models, roles, expenses). */
(function initPcFinance() {
  const { esc, arg, money, icon, btn, seg, head, stat, stats, panel, tag, table, empty } = Pc;
  const shortLabel = (l)=>(String(l || "").match(/\b\d{1,2}-\d{1,2}\b/) || [""])[0];

  function operatorRows(vm){
    const payrollOps = Array.isArray(vm.operators) ? vm.operators : [];
    const known = [...(OPS || []), ...(typeof DELETED_OPS !== "undefined" ? DELETED_OPS : [])];
    const ops = [...known, ...payrollOps.filter(p=>!known.some(o=>String(o._uuid) === String(p.operator_id)))
      .map(p=>({ _uuid: p.operator_id, tg: Number(p.telegram_id || 0), name: p.operator_name || "Оператор", is_active: false }))]
      .filter((o, i, a)=>a.findIndex(x=>String(x._uuid) === String(o._uuid)) === i)
      .filter(o=>payrollOps.some(p=>String(p.operator_id) === String(o._uuid)));
    // Same figures as the phone cards (AdminPayrollView.js).
    return ops.map(op=>{
      const pay = findOperatorPayroll(op);
      const deleted = op.is_active === false || (typeof isDeletedOperatorUuid === "function" && isDeletedOperatorUuid(op._uuid));
      const rev = Number(pay.revenue_amount ?? 0), base = Number(pay.base_amount ?? pay.total_amount ?? 0);
      const count = Number(pay.pending_payouts_count || 0);
      const prev = deleted && count > 0 && rev <= 0 && Number(pay.previous_period_revenue || 0) > 0;
      const role = Number(pay.role_current_amount || 0);
      return {
        op, pay, deleted, prev, count,
        revenue: prev ? Number(pay.previous_period_revenue || 0) : rev,
        std: Number(pay.period_standard_earned || 0), alt: Number(pay.period_alt_earned || 0), kpi: Number(pay.period_kpi_count || 0),
        base: prev ? Number(pay.previous_period_total || 0) : base, role: prev ? 0 : role, roleName: pay.role_name || "",
        total: (prev ? Number(pay.previous_period_total || 0) : base) + (prev ? 0 : role),
        pending: Number(pay.pending_payouts_total || 0) + Number(pay.role_pending_total || 0),
        noPct: rev > 0 && base <= 0,
      };
    });
  }
  const sum = (rows, k)=>rows.reduce((s, r)=>s + Number(r[k] || 0), 0);
  const pendingTag = (v)=>v > 0 ? tag(money(v), "gold") : `<span class="x-dim">нет</span>`;

  function operatorsTable(rows){
    const id = (r)=>String(r.op._uuid);
    const hasRole = rows.some(r=>r.role > 0 || r.roleName);
    return table("salOps", [
      { k: "name", t: "Оператор", val: r=>operatorNameOnly(r.op), cell: r=>Pc.person(opAva(r.op, 32), esc(operatorNameOnly(r.op)), r.deleted ? "уволен" : (r.prev ? "прошлый период" : "")) },
      { k: "rev", t: "Внесено", num: 1, val: r=>r.revenue, cell: r=>`<b class="x-green">${money(r.revenue)}</b>` },
      { k: "std", t: "OnlyFans", num: 1, val: r=>r.std, cell: r=>money(r.std) },
      { k: "alt", t: "Crypto", num: 1, val: r=>r.alt, cell: r=>money(r.alt) },
      { k: "kpi", t: "KPI", num: 1, val: r=>r.kpi, cell: r=>r.kpi },
      { k: "base", t: "ЗП чатера", num: 1, val: r=>r.base, cell: r=>r.noPct ? `<span class="x-red" title="Проверьте проценты по моделям: без % база не начисляется">нет %</span>` : money(r.base) },
      hasRole && { k: "role", t: "Роль", num: 1, val: r=>r.role, cell: r=>r.role > 0 ? `<span title="${esc(r.roleName)}">${money(r.role)}</span>` : `<span class="x-dim">-</span>` },
      { k: "total", t: "Начислено", num: 1, val: r=>r.total, cell: r=>`<b>${money(r.total)}</b>` },
      { k: "pend", t: "Ждёт выплаты", num: 1, val: r=>r.pending, cell: r=>pendingTag(r.pending) },
      { k: "act", acts: 1, w: "1%", cell: r=>`<div class="x-acts">${btn("К выплатам", r.deleted ? `showDeletedOperatorPayHistory(${arg(id(r))})` : `openOperatorPayoutHistory(${Number(r.op.tg)})`, { badge: r.count || "", kind: r.pending > 0 ? "soft" : "" })}${btn("", `showPayrollHistory('operator',${arg(id(r))})`, { icon: "clock", title: "История ЗП" })}${r.deleted ? "" : btn("", `showOperatorModelPctSheet(${Number(r.op.tg)})`, { icon: "percent", title: "Проценты по моделям" })}</div>` },
    ], rows, {
      sort: ["rev", -1], empty: "Нет начислений за период",
      foot: { name: `Всего ${rows.length}`, rev: money(sum(rows, "revenue")), std: money(sum(rows, "std")), alt: money(sum(rows, "alt")), kpi: sum(rows, "kpi"), base: money(sum(rows, "base")), role: money(sum(rows, "role")), total: money(sum(rows, "total")), pend: money(sum(rows, "pending")) },
    });
  }

  function modelsTable(){
    const rows = _payrollModelUnits(MODELS.filter(m=>m.active)).map(u=>{
      if(u.type === "group") return { ...u, color: modelColorByName(u.name), pct: typeof modelGroupPercent === "function" ? modelGroupPercent(u.id) : null };
      const m = u.model, p = findModelPayroll(m._uuid);
      return { type: "page", id: String(m._uuid), name: m.name, color: modelColorByName(m.name), pages: [], revenue: Number(p.revenue_amount || 0), owed: Number(p.total_amount || 0),
        standard: Number(p.period_standard_earned || 0), alt: Number(p.period_alt_earned || 0), kpi: Number(p.period_kpi_count || 0), pct: Number(p.payout_percent || 0),
        pendingTotal: Number(p.pending_payouts_total || 0), pendingCount: Number(p.pending_payouts_count || 0) };
    });
    if(typeof modelPagePercentsKnown === "function" && !modelPagePercentsKnown() && !S.__mgPctLoadingSalary && typeof loadModelGroupsFull === "function"){
      S.__mgPctLoadingSalary = true;
      loadModelGroupsFull().then(()=>{ S.__mgPctLoadingSalary = false; if(S.page === "salary" && S.salaryTab === "mods") renderSalary(); });
    }
    if(S.salaryOpenModelGroup && !S.__salaryScrolledGroup){ S.__salaryScrolledGroup = true; Pc.opened.add("salMods:group:" + S.salaryOpenModelGroup); }
    const g = (r)=>r.type === "group";
    return table("salMods", [
      { k: "name", t: "Модель", val: r=>r.name, cell: r=>Pc.person(`<i class="x-dot" style="background:${r.color}"></i>`, esc(r.name), g(r) ? `${r.pages.length} стр.` : "страница") },
      { k: "rev", t: "Внесено", num: 1, val: r=>r.revenue, cell: r=>`<b class="x-green">${money(r.revenue)}</b>` },
      { k: "std", t: "OnlyFans", num: 1, val: r=>r.standard, cell: r=>money(r.standard) },
      { k: "alt", t: "Crypto", num: 1, val: r=>r.alt, cell: r=>money(r.alt) },
      { k: "kpi", t: "KPI", num: 1, val: r=>r.kpi, cell: r=>r.kpi },
      { k: "pct", t: "Процент", num: 1, val: r=>Number(r.pct || 0), cell: r=>`<button type="button" class="x-link" title="Изменить процент" onclick="event.stopPropagation();${g(r) ? `showPayrollModelGroupPct(${arg(r.id)})` : `showModelPctSheet(${arg(r.id)})`}">${r.pct == null ? "задать" : `${Math.round(r.pct * 1000) / 10}%`}</button>` },
      { k: "owed", t: "Начислено", num: 1, val: r=>r.owed, cell: r=>`<b>${money(r.owed)}</b>` },
      { k: "pend", t: "Ждёт выплаты", num: 1, val: r=>r.pendingTotal, cell: r=>pendingTag(r.pendingTotal) },
      { k: "act", acts: 1, w: "1%", cell: r=>`<div class="x-acts">${btn("К выплатам", g(r) ? `showModelGroupPayHistory(${arg(r.id)})` : `openModelPayoutHistory(${arg(r.id)})`, { badge: r.pendingCount || "", kind: r.pendingTotal > 0 ? "soft" : "" })}${btn("", g(r) ? `showPayrollHistory('modelgroup',${arg(r.id)})` : `showPayrollHistory('model',${arg(r.id)})`, { icon: "clock", title: "История ЗП" })}</div>` },
    ], rows, {
      sort: ["rev", -1], key: r=>r.type + ":" + r.id,
      open: r=>r.pages.length ? `<table class="x-sub"><tbody>${r.pages.slice().sort((a, b)=>Number(b.pay.revenue_amount || 0) - Number(a.pay.revenue_amount || 0)).map(({ model, pay })=>`<tr><td>${esc(model.name)}</td><td class="num">внесено <b>${money(pay.revenue_amount)}</b></td><td class="num">OnlyFans ${money(pay.period_standard_earned)}</td><td class="num">Crypto ${money(pay.period_alt_earned)}</td><td class="num">начислено <b>${money(pay.total_amount)}</b></td></tr>`).join("")}</tbody></table>` : "",
      foot: { name: `Всего ${rows.length}`, rev: money(sum(rows, "revenue")), std: money(sum(rows, "standard")), alt: money(sum(rows, "alt")), kpi: sum(rows, "kpi"), owed: money(sum(rows, "owed")), pend: money(sum(rows, "pendingTotal")) },
    });
  }

  function rolesTables(){
    const d = (S.rolesPayroll || {}).data;
    if(!d) return panel("", "", Pc.loading());
    if(!(d.periods || []).length) return panel("", "", empty("Пока нет периодов"));
    return d.periods.map((p, i)=>panel(`${esc(p.label)}${p.is_current ? ` ${tag("идёт", "green")}` : ""}`, p.pending_total ? `к выплате <b>${money(p.pending_total)}</b>` : `<span class="x-dim">всё выплачено</span>`,
      table("salRoles" + i, [
        { k: "name", t: "Сотрудник", val: x=>x.name, cell: x=>Pc.person("", esc(x.name), x.telegram_username ? "@" + esc(x.telegram_username) : "") },
        { k: "role", t: "Роль", val: x=>x.role_name, cell: x=>esc(x.role_name) },
        { k: "rate", t: "Ставка", num: 1, val: x=>Number(x.rate_amount || 0), cell: x=>x.rate_amount ? money(x.rate_amount) : "-" },
        { k: "pct", t: "Процент", num: 1, val: x=>Number(x.percent_amount || 0), cell: x=>x.percent ? `<span title="с ${esc(x.base_label)}: ${money(x.base_amount)}">${+(x.percent * 100).toFixed(2)}% · ${money(x.percent_amount)}</span>` : "-" },
        { k: "req", t: "Реквизиты", cell: x=>x.requisites ? `<span class="x-cut">${esc(x.requisites)}</span>` : `<span class="x-dim">-</span>` },
        { k: "sum", t: "Итого", num: 1, val: x=>Number(x.amount || 0), cell: x=>`<b>${money(x.amount)}</b>` },
        { k: "act", acts: 1, w: "1%", cell: x=>x.status === "paid" ? tag(`выплачено${x.paid_at ? " " + esc(fmtDT(x.paid_at)) : ""}`, "green")
          : btn("Выплатить", `payRolePerson(${arg(x.person_id)},${arg(String(p.from))},${arg(x.name)},${Number(x.amount || 0)},${p.is_current ? 1 : 0})`, { kind: "soft" }) },
      ], p.people || [], { empty: "Нет сотрудников с оплачиваемой ролью" }))).join("");
  }

  function pageHead(t){
    const items = [["ops", "Операторы"], ["mods", "Модели"], typeof rolesPayrollTabVisible === "function" && rolesPayrollTabVisible() ? ["roles", "Роли"] : null, ["expenses", "Расходы"]];
    const right = t === "expenses"
      ? btn("Категории", "openExpenseCategoriesPage()", { icon: "layers" }) + btn("Журнал", "showExpensesJournal()", { icon: "list" }) + btn("Добавить расход", "showExpensesAddChooser()", { icon: "plus", kind: "primary" })
      : btn("", "showPayrollSettingsSheet()", { icon: "gear", title: "Настройки выплат" }) + btn("История ЗП", "showAllPayrollHistory()", { icon: "clock" }) + btn("Выплатить", "showPayrollSummary()", { icon: "wallet", kind: "primary" });
    return head("Финансы", seg(items, t, (v)=>`S.salaryTab='${v}';renderSalary()${v === "ops" || v === "mods" ? ";prefetchBulkPayrollData()" : ""}`), right);
  }

  function monthStats(vm, t){
    const f = vm.finance_summary || {};
    const list = t === "mods" ? (vm.models || []) : (vm.operators || []);
    const S1 = (k)=>list.reduce((s, p)=>s + Number(p[k] || 0), 0);
    const cur = list.find(p=>p.period_label), prev = list.find(p=>p.previous_period_label);
    const curPay = t === "mods" ? S1("total_amount") : list.reduce((s, p)=>s + Number(p.base_amount ?? p.total_amount ?? 0), 0);
    const waiting = S1("previous_period_pending_count") > 0;
    const pay = Number(f.payroll_total || 0), exp = Number(f.expense_total || 0), com = Number(f.commission_total || 0);
    return stats([
      stat(`Период ${esc(shortLabel(cur && cur.period_label) || "сейчас")}`, `<span class="x-green">${money(S1("revenue_amount"))}</span>`, `ЗП ${money(curPay)}`, { main: 1 }),
      stat(`Период ${esc(shortLabel(prev && prev.previous_period_label) || "прошлый")}`, `<span class="x-green">${money(S1("previous_period_revenue"))}</span>`, `ЗП ${money(S1("previous_period_total"))}${waiting ? ` · <b class="x-gold">ждёт выплаты</b>` : ""}`, { click: "showPayrollSummary()" }),
      stat("Зарплаты за месяц", money(pay), com > 0 ? `комиссия ${fmtPay(com)}` : ""),
      stat("Расходы за месяц", money(exp), "", { click: "S.salaryTab='expenses';renderSalary()" }),
      stat("Всего ушло за месяц", money(pay + exp), "зарплаты и расходы"),
    ]);
  }

  Pc.wrap("renderSalary", function(orig){
    const el = document.getElementById("page-salary");
    const vm = getSalaryScreenVm();
    const ready = vm && (typeof salaryScreenReady === "function" ? salaryScreenReady(vm) : !!vm.ok);
    if(!el || !ready) return orig();
    const t = S.salaryTab || "ops";
    if(typeof ensureRolesPayrollLoaded === "function") ensureRolesPayrollLoaded();
    if(t === "expenses"){
      if(!el.querySelector(".x-page--exp")){
        el.innerHTML = `<div class="x-page x-page--exp">${pageHead(t)}<div id="salary-content-mount"></div></div>`;
        el.__pcHtml = "";
      }
      renderExpensesPage();
      return;
    }
    Pc.paint(el, `<div class="x-page">${pageHead(t)}${t === "roles" ? "" : monthStats(vm, t)}${t === "roles" ? rolesTables() : panel("", "", t === "mods" ? modelsTable() : operatorsTable(operatorRows(vm)))}</div>`);
    schedulePersist();
    if(S.page === "salary" && typeof prefetchBulkPayrollData === "function") prefetchBulkPayrollData();
  });

  // «История ЗП»: every period is a row, a click opens the people.
  Pc.wrap("_allPayrollHistoryHtml", function(orig, d){
    const GROUPS = [["operators", "Чатеры"], ["models", "Модели"], ["roles", "Роли"]], f = S.allPayHistFilter || "all";
    const top = (right)=>`<div class="x-page x-page--sub">${head("История ЗП", seg([["all", "Все"], ...GROUPS], f, v=>`setAllPayrollHistoryFilter('${v}')`), right || "")}`;
    if(!d) return top() + panel("", "", Pc.loading()) + "</div>";
    if(d.failed) return top() + panel("", "", empty("Не удалось загрузить историю")) + "</div>";
    const t = d.totals || {}, shown = f === "all" ? GROUPS : GROUPS.filter(g=>g[0] === f);
    const g = (p, k)=>Number((p.groups[k] || {}).total || 0), sumP = (p)=>shown.reduce((s, [k])=>s + g(p, k), 0);
    const rows = (d.periods || []).filter(p=>shown.some(([k])=>((p.groups[k] || {}).rows || []).length));
    if(!(S.allPayHistOpen instanceof Set)) S.allPayHistOpen = new Set();
    const people = (p)=>`<div class="x-pages">${shown.map(([k, l])=>{
      const list = (p.groups[k] || {}).rows || [];
      return list.length ? `<div><h4>${l}<b>${fmtPay(g(p, k))}</b></h4><div class="x-kinds">${list.map(r=>`<div><span>${esc(r.name)}${r.detail ? ` <em class="x-dim">${esc(r.detail)}</em>` : ""}${r.role_amount ? ` <em class="x-dim">+ роль ${fmtPay(r.role_amount)}</em>` : ""}${r.with_chatter ? ` <em class="x-dim">+ ЗП чатера</em>` : ""}</span><b>${fmtPay(r.amount)}</b><i>${r.paid_at ? new Date(r.paid_at).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }) : ""}</i></div>`).join("")}</div></div>` : "";
    }).join("")}</div>`;
    const tr = (p)=>{ const o = S.allPayHistOpen.has(p.key); return `<tr class="x-click${o ? " open" : ""}" onclick="toggleAllPayrollHistoryPeriod(${arg(p.key)})"><td><span class="x-tw"><i class="x-chev">${icon("right")}</i><b>${esc(p.label || "")}</b></span></td>${shown.map(([k])=>`<td class="num">${((p.groups[k] || {}).rows || []).length || `<span class="x-dim">-</span>`}</td><td class="num">${g(p, k) ? fmtPay(g(p, k)) : `<span class="x-dim">-</span>`}</td>`).join("")}<td class="num"><b class="x-green">${fmtPay(sumP(p))}</b></td></tr>${o ? `<tr class="x-detail"><td colspan="${shown.length * 2 + 2}">${people(p)}</td></tr>` : ""}`; };
    return top() + stats([stat("Выплачено за всё время", `<span class="x-green">${fmtPay(f === "all" ? t.all : t[f])}</span>`, `${rows.length} периодов`, { main: 1 }), ...(f === "all" ? GROUPS.map(([k, l])=>stat(l, fmtPay(t[k] || 0), "")) : [])])
      + panel("", "", rows.length ? `<div class="x-tablewrap"><table class="x-table"><thead><tr><th>Период</th>${shown.map(([, l])=>`<th class="num">${l}, чел.</th><th class="num">${l}, сумма</th>`).join("")}<th class="num">Итого</th></tr></thead><tbody>${rows.map(tr).join("")}</tbody></table></div>` : empty("Выплат ещё не было")) + "</div>";
  });

  // Expenses: the phone view loads and counts, PC lays out the same donut and chart and adds the list as a table.
  Pc.wrap("renderExpensesPage", async function(orig){
    await orig();
    const el = document.getElementById("salary-content-mount");
    if(!el || !Pc.on() || !el.querySelector(".expenses-view-body")) return;
    const rows = __expensesViewRows || [];
    const year = S.expensesViewMode === "year";
    const total = rows.reduce((s, r)=>s + Math.max(0, Number(r.amount || 0)), 0);
    const model = rows.filter(r=>r.model).reduce((s, r)=>s + Number(r.amount || 0), 0);
    const label = year ? String(S.expensesViewYear || NOW.getFullYear()) : _expensesViewPeriodLabel();
    const step = (d)=>year ? `_expensesViewMoveYear(${d})` : `_expensesViewMove(${d})`;
    const canDelete = typeof canDeleteIncomeNow === "function" && canDeleteIncomeNow();
    const pie = el.querySelector(".expenses-pie-card"), chart = el.querySelector(".expenses-chart-card");
    const box = document.createElement("div");
    box.className = "x-exp expenses-view-body";
    box.innerHTML = `<div class="x-toolbar"><div class="x-stepper">${btn("", step(-1), { icon: "left", title: "Назад" })}<b>${esc(label)}</b>${btn("", step(1), { icon: "right", title: "Вперёд" })}</div>
      ${seg([["month", "Месяц"], ["year", "Год"]], year ? "year" : "month", (v)=>`_expensesChartResetView();S.expensesViewMode='${v}';${v === "year" ? `S.expensesViewYear=${Number(S.expensesViewYear || NOW.getFullYear())};` : ""}renderExpensesPage()`)}
      <div class="x-toolbar-r">Всего <b>${money(total)}</b><span class="x-dim">на моделей ${money(model)} · прочие ${money(total - model)}</span></div></div>
      <div class="x-exp-top"></div>${panel("Все расходы за период", `${rows.length}`, table("expenses", [
        { k: "date", t: "Дата", w: "130px", val: r=>_expenseBusinessDateKey(r) || "", cell: r=>{ const k = _expenseBusinessDateKey(r) || r.date || "-"; return esc(k.split("-").reverse().join(".")); } },
        { k: "type", t: "Категория", val: r=>String(r.type || "Прочее"), cell: r=>`<b>${esc(r.type || "Прочее")}</b>` },
        { k: "model", t: "Модель", val: r=>r.model ? expenseModelLabel(r) : "", cell: r=>r.model ? esc(expenseModelLabel(r)) : `<span class="x-dim">общий</span>` },
        { k: "comment", t: "Комментарий", cell: r=>esc(r.comment || "") },
        { k: "sum", t: "Сумма", num: 1, val: r=>Number(r.amount || 0), cell: r=>`<b class="x-red">${money(r.amount)}</b>` },
        canDelete && { k: "act", acts: 1, w: "1%", cell: r=>r.id ? btn("", `confirmDeleteExpensesViewRow(${arg(String(r.id))})`, { icon: "trash", kind: "quiet", title: "Удалить" }) : "" },
      ], rows, { sort: ["date", -1], empty: "За выбранный период расходов нет" }))}`;
    const top = box.querySelector(".x-exp-top");
    if(pie) top.appendChild(pie);
    if(chart) top.appendChild(chart);
    el.innerHTML = "";
    el.appendChild(box);
    if(typeof bindExpensesChartGestures === "function") bindExpensesChartGestures();
  });
})();
