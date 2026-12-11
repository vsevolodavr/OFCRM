// ═══════════════════════════════════════════════════════════════
// Spec item 27: roles (position + pay, not access).
// Управление → Команда → Роли: teamleads (each may get a role), people without login, «Список ролей».
// ═══════════════════════════════════════════════════════════════

const ROLE_PERMISSION_LABELS = [
  ["notifications_enabled", "Уведомления"],
  ["can_approve", "Апрув оплат"],
  ["can_delete_income", "Удаление доходов и расходов"],
  ["can_manage_admins", "Управление тимлидами и ролями"],
  ["can_manage_payroll", "Зарплаты"],
  ["can_view_other_teams", "Просмотр чужих команд"],
  ["can_view_analytics", "Аналитика"],
];
const ROLE_PAY_TYPES = [
  ["none", "Без выплаты"],
  ["rate", "Ставка"],
  ["rate_percent", "Ставка + %"],
  ["percent", "Только %"],
];

function rolesState(){
  S.rolesData = S.rolesData || { data: null, loading: false, error: false };
  return S.rolesData;
}

async function loadRoles(force){
  const st = rolesState();
  if(st.loading || (st.data && !force)) return st.data;
  st.loading = true;
  try{
    const r = await MiniAppApi.request(`/api/miniapp/roles?_ts=${Date.now()}`, { cache: "no-store" });
    const d = await r.json().catch(()=>({}));
    if(r.ok && d.ok){ st.data = d; st.error = false; } else st.error = true;
  }catch(_e){ st.error = true; }
  finally{ st.loading = false; }
  return st.data;
}

function ensureRolesLoaded(rerender){
  const st = rolesState();
  if(st.data || st.loading || st.error) return;
  loadRoles(false).then(()=>{ if(typeof rerender === "function") rerender(); });
}

function rolesList(){ return (rolesState().data && rolesState().data.roles) || []; }
function rolesPeople(){ return (rolesState().data && rolesState().data.people) || []; }
function roleById(id){ return rolesList().find(r=>String(r.id)===String(id)) || null; }
function rolesCanEditPay(){ return !!(rolesState().data && rolesState().data.can_edit_pay); }

async function _rolesRequest(path, method, body){
  const r = await MiniAppApi.request(`/api/miniapp${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body || {}),
  });
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok){
    const msg = {
      role_name_required: "Введите название роли",
      role_name_taken: "Роль с таким названием уже есть",
      invalid_rate: "Проверьте ставку",
      invalid_percent: "Процент от 0 до 100",
      percent_base_id_required: "Выберите, с кого считать %",
      can_manage_payroll_disabled: "Нет доступа к зарплатам",
      name_required: "Введите имя",
      role_not_found: "Роль не найдена",
      already_paid: "Уже выплачено",
      roles_payroll_disabled: "ЗП по ролям выключена",
    }[d.error];
    throw new Error(msg || (typeof humanizeApiError === "function" ? humanizeApiError(d.error, d.message) : (d.error || r.status)));
  }
  return d;
}

function _rerenderRolesScreens(){
  if(typeof isSubpageStackActive === "function" && isSubpageStackActive() && typeof updateActiveSubpageRender === "function"){
    updateActiveSubpageRender("roles-list", _renderRolesListPage);
  }
  if(S.page === "project" && typeof renderProject === "function") renderProject();
}

async function _afterRolesChange(){
  await loadRoles(true);
  _rerenderRolesScreens();
}

// ---- Команда → Роли: role row on a teamlead card ----
function adminRoleRowHtml(a, canEdit){
  const st = rolesState();
  if(!st.data) return "";
  const person = rolesPeople().find(p=>String(p.user_id||"")===String(a._uuid));
  const roleId = person && person.role_id ? person.role_id : "";
  const role = roleId ? roleById(roleId) : null;
  if(!canEdit){
    return role ? `<div class="role-row"><span class="role-row-label">Роль</span><span class="role-chip">${escapeHtml(role.name)}</span></div>` : "";
  }
  return `<label class="role-row">
    <span class="role-row-label">Роль</span>
    <select onchange="assignAdminRole('${a._uuid}', this.value, this)">
      <option value="">Тимлид (без роли)</option>
      ${rolesList().map(r=>`<option value="${escapeHtml(r.id)}" ${String(r.id)===String(roleId)?"selected":""}>${escapeHtml(r.name)}</option>`).join("")}
    </select>
  </label>`;
}

async function assignAdminRole(userId, roleId, input){
  const role = roleId ? roleById(roleId) : null;
  if(role && role.app_access && !confirm(`Права тимлида станут такими, как в роли «${role.name}». Продолжить?`)){
    await _afterRolesChange();
    return;
  }
  if(input) input.disabled = true;
  try{
    await _rolesRequest("/roles/assign", "POST", { user_id: userId, role_id: roleId || null });
    toast(role ? `Роль «${role.name}» выдана` : "Роль снята");
    if(role && role.app_access && typeof loadPeopleDomain === "function") await loadPeopleDomain(true).catch(()=>null);
    await _afterRolesChange();
  }catch(e){ toast(e.message || "Ошибка"); await _afterRolesChange(); }
}

// ---- Команда → Роли: people without login ----
function rolePeopleSectionHtml(){
  const st = rolesState();
  if(!st.data){
    return `<div class="role-section-title">Сотрудники без входа</div>
      <div class="role-empty">${st.error ? "Не удалось загрузить роли" : "Загрузка..."}</div>`;
  }
  const people = rolesPeople().filter(p=>!p.has_login);
  const cards = people.map(p=>{
    const role = p.role_id ? roleById(p.role_id) : null;
    return `<div class="role-person-card">
      <div class="role-person-head">
        <div style="min-width:0">
          <div class="role-person-name">${escapeHtml(p.name)}</div>
          <div class="role-person-user">${p.telegram_username ? "@"+escapeHtml(p.telegram_username) : "без username"}</div>
        </div>
        <span class="role-chip ${role ? "" : "muted"}">${role ? escapeHtml(role.name) : "Без роли"}</span>
      </div>
      ${role && role.summary ? `<div class="role-person-line">${escapeHtml(role.summary)}</div>` : ""}
      ${p.requisites ? `<div class="role-person-line">Реквизиты: ${escapeHtml(p.requisites)}</div>` : ""}
      ${p.note ? `<div class="role-person-line">${escapeHtml(p.note)}</div>` : ""}
      <button class="role-btn" onclick="showRolePersonSheet('${p.id}')">Изменить</button>
    </div>`;
  }).join("");
  return `<div class="role-section-title">Сотрудники без входа · ${people.length}</div>
    ${cards || `<div class="role-empty">Тут будут люди с ролью без доступа к приложению: контент-менеджер, рекламщик и т. п.</div>`}
    <button class="addbtn" onclick="showRolePersonSheet('')">+ Добавить сотрудника</button>`;
}

function rolesTopButtonHtml(){
  const n = rolesList().length;
  return `<button class="addbtn role-list-btn" onclick="openRolesListPage()">Список ролей${n ? ` · ${n}` : ""}</button>`;
}

function _roleOptionsHtml(selected){
  return `<option value="">Без роли</option>` + rolesList().map(r=>`<option value="${escapeHtml(r.id)}" ${String(r.id)===String(selected||"")?"selected":""}>${escapeHtml(r.name)}${r.app_access?" · вход":""}</option>`).join("");
}

function showRolePersonSheet(personId){
  const p = personId ? rolesPeople().find(x=>String(x.id)===String(personId)) : null;
  const canPay = rolesCanEditPay();
  S.__rolePersonId = p ? p.id : "";
  showSheet(`<h3>${p ? "Сотрудник" : "Новый сотрудник"}</h3>
    <div class="field"><label>Роль</label>
      <select id="rp-role" onchange="_rolePersonRoleChanged()">${_roleOptionsHtml(p ? p.role_id : "")}</select></div>
    <div id="rp-access-hint" class="role-hint" style="display:none">У этой роли есть доступ к приложению: сотрудник будет добавлен как тимлид по Telegram ID.</div>
    <div class="field" id="rp-tg-wrap" style="display:none"><label>Telegram ID <span style="color:var(--red)">*</span></label>
      <input type="number" id="rp-tg" placeholder="123456789"></div>
    <div class="field"><label>Имя <span style="color:var(--red)">*</span></label>
      <input type="text" id="rp-name" value="${escapeHtml(p ? p.name : "")}" placeholder="Имя"></div>
    <div class="field" id="rp-user-wrap"><label>Telegram @username</label>
      <input type="text" id="rp-user" value="${escapeHtml(p && p.telegram_username ? "@"+p.telegram_username : "")}" placeholder="@username"></div>
    ${canPay ? `<div class="field" id="rp-req-wrap"><label>Реквизиты для выплаты</label>
      <input type="text" id="rp-req" value="${escapeHtml(p ? p.requisites : "")}" placeholder="USDT TRC20 / карта"></div>` : ""}
    <div class="field"><label>Заметка</label>
      <input type="text" id="rp-note" value="${escapeHtml(p ? p.note : "")}" placeholder="Необязательно"></div>
    <button class="sheetbtn" onclick="saveRolePerson('${p ? p.id : ""}')">Сохранить</button>
    ${p ? `<button class="sheetbtn cancel" style="color:var(--red)" onclick="removeRolePerson('${p.id}')">Убрать сотрудника</button>` : ""}
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
  _rolePersonRoleChanged();
}

function _rolePersonRoleChanged(){
  const roleId = document.getElementById("rp-role")?.value || "";
  const role = roleId ? roleById(roleId) : null;
  const isNew = !S.__rolePersonId;
  const access = !!(role && role.app_access && isNew);
  const show = (id, on)=>{ const el = document.getElementById(id); if(el) el.style.display = on ? "" : "none"; };
  show("rp-access-hint", access);
  show("rp-tg-wrap", access);
  show("rp-user-wrap", !access);
}

async function saveRolePerson(personId){
  const val = (id)=> (document.getElementById(id)?.value || "").trim();
  const roleId = val("rp-role");
  const role = roleId ? roleById(roleId) : null;
  try{
    if(!personId && role && role.app_access){
      // A role with app access: the person gets a login as a teamlead, then the role.
      const tg = val("rp-tg");
      if(!tg){ toast("Введите Telegram ID"); return; }
      const r = await TeamApi.createAdminUser({ telegram_id: parseInt(tg, 10), role: "admin", display_name: val("rp-name") || null });
      const d = await r.json().catch(()=>({}));
      if(!r.ok || !d.ok){ toast("Ошибка: "+humanizeApiError(d.error, d.message)); return; }
      const uid = (d.user && d.user.id) || d.user_id;
      if(uid){
        await _rolesRequest("/roles/assign", "POST", { user_id: uid, role_id: roleId });
        const extra = { note: val("rp-note") };
        if(document.getElementById("rp-req")) extra.requisites = val("rp-req");
        if(extra.note || extra.requisites){
          await loadRoles(true);
          const person = rolesPeople().find(x=>String(x.user_id||"")===String(uid));
          if(person) await _rolesRequest(`/roles/people/${person.id}`, "PUT", extra);
        }
      }
      if(typeof loadPeopleDomain === "function") await loadPeopleDomain(true).catch(()=>null);
    }else{
      if(!val("rp-name")){ toast("Введите имя"); return; }
      const body = { name: val("rp-name"), telegram_username: val("rp-user"), role_id: roleId || null, note: val("rp-note") };
      if(document.getElementById("rp-req")) body.requisites = val("rp-req");
      if(personId) await _rolesRequest(`/roles/people/${personId}`, "PUT", body);
      else await _rolesRequest("/roles/people", "POST", body);
    }
    closeSheet();
    toast("Сохранено ✓");
    await _afterRolesChange();
  }catch(e){ toast(e.message || "Ошибка"); }
}

async function removeRolePerson(personId){
  if(!confirm("Убрать сотрудника из списка?")) return;
  try{
    await _rolesRequest(`/roles/people/${personId}`, "DELETE");
    closeSheet();
    toast("Сотрудник убран");
    await _afterRolesChange();
  }catch(e){ toast(e.message || "Ошибка"); }
}

// ---- «Список ролей» page ----
function openRolesListPage(){
  if(typeof openJournalSubpage === "function") openJournalSubpage("roles-list", _renderRolesListPage, { replace: true });
  loadRoles(true).then(()=>_rerenderRolesScreens());
}

function _renderRolesListPage(){
  const st = rolesState();
  const d = st.data;
  const head = `<div class="journal-header">
      <div style="font-size:14px;font-weight:900">Список ролей</div>
      <div style="font-size:11px;color:var(--hint);margin-top:4px;line-height:1.4">Роль — это должность и оплата. Доступы новой роли выключены, включайте только нужное.</div>
    </div>`;
  let list;
  if(!d) list = `<div class="role-empty">${st.error ? "Не удалось загрузить роли" : "Загрузка..."}</div>`;
  else{
    const roles = d.roles || [];
    list = (roles.length ? roles.map(r=>{
      const perms = Object.entries(r.permissions || {}).filter(([,v])=>v).length;
      return `<button class="role-card" onclick="showRoleSheet('${r.id}')">
        <div class="role-card-top">
          <span class="role-card-name">${escapeHtml(r.name)}</span>
          <span class="role-chip ${r.app_access ? "" : "muted"}">${r.app_access ? "Вход в приложение" : "Без входа"}</span>
        </div>
        ${r.summary !== undefined ? `<div class="role-card-line">${escapeHtml((r.summary || "").replace(" · доступ к приложению",""))}</div>` : ""}
        <div class="role-card-line">Сотрудников: ${r.people_count || 0}${r.app_access ? ` · доступов включено: ${perms} из ${ROLE_PERMISSION_LABELS.length}` : ""}</div>
      </button>`;
    }).join("") : `<div class="role-empty">Ролей пока нет. Например: Контент-менеджер, Рекламщик.</div>`)
      + `<button class="addbtn" onclick="showRoleSheet('')">+ Новая роль</button>`
      + (d.can_edit_pay ? _rolesPayrollToggleHtml(d) : "");
  }
  return `<div class="journal-shell">${head}<div class="journal-list">${list}</div></div>`;
}

function _rolesPayrollToggleHtml(d){
  const on = !!d.roles_payroll_enabled;
  return `<label class="role-switch-row" style="margin-top:12px">
    <span style="flex:1;min-width:0"><span class="role-switch-title">Начислять ЗП по ролям</span>
      <span class="role-switch-sub">${on ? "Включено: в Финансах → Зарплата есть вкладка «Роли»." : "Выключено: ставки и % ролей нигде не начисляются."}</span></span>
    <input type="checkbox" ${on?"checked":""} onchange="setRolesPayrollEnabled(this.checked, this)">
  </label>`;
}

async function setRolesPayrollEnabled(on, input){
  if(on && !confirm("Включить начисление зарплаты по ролям? Ставки и % ролей появятся в Финансах → Зарплата → Роли с текущего периода.")){
    if(input) input.checked = false;
    return;
  }
  try{
    await _rolesRequest("/roles/payroll-enabled", "POST", { enabled: !!on });
    toast(on ? "ЗП по ролям включена" : "ЗП по ролям выключена");
    S.rolesPayroll = null;
    await _afterRolesChange();
  }catch(e){ toast(e.message || "Ошибка"); if(input) input.checked = !on; }
}

function _roleBaseOptionsHtml(base, baseId){
  const teams = (S.teamDashboard && Array.isArray(S.teamDashboard.teams)) ? S.teamDashboard.teams : [];
  const groups = typeof modelGroupsList === "function" ? modelGroupsList() : [];
  const items = base === "team" ? teams.map(t=>[t.id, t.name]) : (base === "model_group" ? groups.map(g=>[g.id, g.name]) : []);
  return `<option value="">— выберите —</option>` + items.map(([id,name])=>`<option value="${escapeHtml(id)}" ${String(id)===String(baseId||"")?"selected":""}>${escapeHtml(name)}</option>`).join("");
}

function showRoleSheet(roleId){
  const r = roleId ? roleById(roleId) : null;
  const canPay = rolesCanEditPay();
  const pay = r ? (r.pay_type || "none") : "none";
  const pct = r && r.percent ? +(r.percent * 100).toFixed(2) : "";
  const perms = (r && r.permissions) || {};
  const base = (r && r.percent_base) || "agency";
  showSheet(`<h3>${r ? "Роль" : "Новая роль"}</h3>
    <div class="field"><label>Название <span style="color:var(--red)">*</span></label>
      <input type="text" id="role-name" value="${escapeHtml(r ? r.name : "")}" placeholder="Контент-менеджер"></div>
    ${canPay ? `<div class="field"><label>Оплата</label>
      <select id="role-pay" onchange="_roleSheetSync()">${ROLE_PAY_TYPES.map(([id,l])=>`<option value="${id}" ${pay===id?"selected":""}>${l}</option>`).join("")}</select></div>
    <div class="field" id="role-rate-wrap"><label>Ставка за период (1–15 и 16–конец месяца), $</label>
      <input type="number" inputmode="decimal" min="0" step="0.01" id="role-rate" value="${r && r.rate ? r.rate : ""}" placeholder="0"></div>
    <div id="role-pct-wrap">
      <div class="field"><label>Процент, %</label>
        <input type="number" inputmode="decimal" min="0" max="100" step="0.01" id="role-pct" value="${pct}" placeholder="0"></div>
      <div class="field"><label>С кого %</label>
        <select id="role-base" onchange="_roleSheetSync(true)">
          <option value="agency" ${base==="agency"?"selected":""}>Доход агентства</option>
          <option value="team" ${base==="team"?"selected":""}>Доход команды</option>
          <option value="model_group" ${base==="model_group"?"selected":""}>Доход модели</option>
        </select></div>
      <div class="field" id="role-base-id-wrap"><label id="role-base-id-label">Какой</label>
        <select id="role-base-id">${_roleBaseOptionsHtml(base, r && r.percent_base_id)}</select></div>
    </div>` : `<div class="role-hint">Оплату роли меняет тот, у кого есть доступ к зарплатам.</div>`}
    <label class="role-switch-row">
      <span style="flex:1;min-width:0"><span class="role-switch-title">Доступ к приложению</span>
        <span class="role-switch-sub">Выключен — только карточка: имя, @username, реквизиты, ставка. Не касается тимлидов и операторов, у них свой вход.</span></span>
      <input type="checkbox" id="role-access" ${r && r.app_access ? "checked" : ""} onchange="_roleSheetSync()">
    </label>
    <div id="role-perms" class="role-perms">
      <div class="role-perms-title">Что доступно (по умолчанию всё выключено)</div>
      ${ROLE_PERMISSION_LABELS.map(([k,l])=>`<label class="role-perm"><input type="checkbox" data-perm="${k}" ${perms[k]?"checked":""}><span>${l}</span></label>`).join("")}
    </div>
    <button class="sheetbtn" onclick="saveRole('${r ? r.id : ""}')">Сохранить</button>
    ${r ? `<button class="sheetbtn cancel" style="color:var(--red)" onclick="deleteRole('${r.id}')">Удалить роль</button>` : ""}
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
  _roleSheetSync();
}

function _roleSheetSync(baseChanged){
  const pay = document.getElementById("role-pay")?.value || "none";
  const show = (id, on)=>{ const el = document.getElementById(id); if(el) el.style.display = on ? "" : "none"; };
  show("role-rate-wrap", pay === "rate" || pay === "rate_percent");
  show("role-pct-wrap", pay === "rate_percent" || pay === "percent");
  const base = document.getElementById("role-base")?.value || "agency";
  show("role-base-id-wrap", base !== "agency");
  const lbl = document.getElementById("role-base-id-label");
  if(lbl) lbl.textContent = base === "team" ? "Какая команда" : "Какая модель";
  if(baseChanged){
    const sel = document.getElementById("role-base-id");
    if(sel) sel.innerHTML = _roleBaseOptionsHtml(base, "");
  }
  show("role-perms", !!document.getElementById("role-access")?.checked);
}

async function saveRole(roleId){
  const val = (id)=> (document.getElementById(id)?.value || "").trim();
  const body = { name: val("role-name"), app_access: !!document.getElementById("role-access")?.checked, permissions: {} };
  document.querySelectorAll("#role-perms [data-perm]").forEach(el=>{ body.permissions[el.dataset.perm] = !!el.checked; });
  if(!body.name){ toast("Введите название роли"); return; }
  if(document.getElementById("role-pay")){
    body.pay_type = val("role-pay");
    body.rate = val("role-rate") || "0";
    body.percent_value = val("role-pct") || "0";
    body.percent_base = val("role-base") || "agency";
    body.percent_base_id = body.percent_base === "agency" ? "" : val("role-base-id");
  }
  const cur = roleId ? roleById(roleId) : null;
  if(cur && cur.app_access && body.app_access && cur.people_count && JSON.stringify(cur.permissions) !== JSON.stringify({...cur.permissions, ...body.permissions})
     && !confirm("Доступы изменятся у всех тимлидов с этой ролью. Продолжить?")) return;
  try{
    if(roleId) await _rolesRequest(`/roles/${roleId}`, "PUT", body);
    else await _rolesRequest("/roles", "POST", body);
    closeSheet();
    toast("Роль сохранена ✓");
    await _afterRolesChange();
  }catch(e){ toast(e.message || "Ошибка"); }
}

async function deleteRole(roleId){
  const r = roleById(roleId);
  if(!confirm(`Удалить роль «${r ? r.name : ""}»? Сотрудники останутся, но без роли.`)) return;
  try{
    await _rolesRequest(`/roles/${roleId}`, "DELETE");
    closeSheet();
    toast("Роль удалена");
    await _afterRolesChange();
  }catch(e){ toast(e.message || "Ошибка"); }
}

Object.assign(window, {
  loadRoles, ensureRolesLoaded, adminRoleRowHtml, assignAdminRole, rolePeopleSectionHtml, rolesTopButtonHtml,
  showRolePersonSheet, _rolePersonRoleChanged, saveRolePerson, removeRolePerson, openRolesListPage,
  setRolesPayrollEnabled, showRoleSheet, _roleSheetSync, saveRole, deleteRole,
});

// ---- Item 27, part 4: Финансы → Зарплата → «Роли» (only when switched on) ----
function ensureRolesPayrollLoaded(force){
  if(typeof canManagePayroll === "function" && !canManagePayroll()) return;
  S.rolesPayroll = S.rolesPayroll || { data: null, loading: false };
  const st = S.rolesPayroll;
  if(st.loading || (st.data && !force)) return;
  st.loading = true;
  MiniAppApi.request(`/api/miniapp/roles/payroll?_ts=${Date.now()}`, { cache: "no-store" })
    .then(r=>r.json().then(d=>({ r, d })))
    .then(({ r, d })=>{ if(r.ok && d.ok) st.data = d; })
    .catch(()=>null)
    .finally(()=>{
      st.loading = false;
      if(S.page === "salary" && typeof renderSalary === "function" && (S.salaryTab === "roles" || (st.data && st.data.enabled))) renderSalary();
    });
}

function rolesPayrollTabVisible(){
  return !!(S.rolesPayroll && S.rolesPayroll.data && S.rolesPayroll.data.enabled);
}

function rolesPayrollHtml(){
  const st = S.rolesPayroll || {};
  const d = st.data;
  if(!d) return `<div class="role-empty">Загрузка...</div>`;
  if(!d.enabled) return `<div class="role-empty">ЗП по ролям выключена. Включается в Управление → Команда → Роли → «Список ролей».</div>`;
  if(!(d.periods || []).length) return `<div class="role-empty">Пока нет периодов.</div>`;
  const money = (v)=> typeof fmtA === "function" ? fmtA(Number(v||0)) : `$${Number(v||0).toFixed(2)}`;
  return d.periods.map(p=>{
    const people = p.people || [];
    const rows = people.length ? people.map(x=>{
      const pct = x.percent ? `${+(x.percent*100).toFixed(2)}% с ${escapeHtml(x.base_label)} (${money(x.base_amount)}) = ${money(x.percent_amount)}` : "";
      const parts = [x.rate_amount ? `ставка ${money(x.rate_amount)}` : "", pct].filter(Boolean).join(" + ");
      const paid = x.status === "paid";
      return `<div class="role-pay-row">
        <div class="role-pay-main">
          <div style="min-width:0">
            <div class="role-person-name">${escapeHtml(x.name)}</div>
            <div class="role-person-line">${escapeHtml(x.role_name)}${x.telegram_username ? ` · @${escapeHtml(x.telegram_username)}` : ""}</div>
          </div>
          <div class="role-pay-amount ${paid ? "paid" : ""}">${money(x.amount)}</div>
        </div>
        <div class="role-person-line">${parts || "—"}</div>
        ${x.requisites ? `<div class="role-person-line">Реквизиты: ${escapeHtml(x.requisites)}</div>` : ""}
        ${paid
          ? `<div class="role-pay-status">✓ Выплачено${x.paid_by_name ? ` · ${escapeHtml(x.paid_by_name)}` : ""}${x.paid_at && typeof fmtDT === "function" ? ` · ${fmtDT(x.paid_at)}` : ""}</div>`
          : `<button class="role-btn role-pay-btn" onclick="payRolePerson('${x.person_id}','${escapeHtml(String(p.from))}','${escapeHtml(x.name).replace(/'/g,"&#39;")}',${Number(x.amount||0)},${p.is_current?1:0})">Выплатить ${money(x.amount)}</button>`}
      </div>`;
    }).join("") : `<div class="role-empty">Нет сотрудников с оплачиваемой ролью.</div>`;
    return `<div class="role-pay-period">
      <div class="role-pay-period-head">
        <span>${escapeHtml(p.label)}${p.is_current ? " · идёт" : ""}</span>
        <span>${p.pending_total ? `к выплате ${money(p.pending_total)}` : "всё выплачено"}</span>
      </div>
      ${rows}
    </div>`;
  }).join("");
}

async function payRolePerson(personId, periodFrom, name, amount, isCurrent){
  const money = typeof fmtA === "function" ? fmtA(amount) : `$${amount}`;
  const warn = isCurrent ? "\nПериод ещё идёт: сумма зафиксируется на сегодня и потом не изменится." : "";
  if(!confirm(`Выплатить ${name} ${money}?${warn}`)) return;
  try{
    await _rolesRequest("/roles/payroll/pay", "POST", { person_id: personId, period_from: periodFrom });
    toast("Выплата записана ✓");
    ensureRolesPayrollLoaded(true);
  }catch(e){ toast(e.message || "Ошибка"); }
}

Object.assign(window, { ensureRolesPayrollLoaded, rolesPayrollTabVisible, rolesPayrollHtml, payRolePerson });
