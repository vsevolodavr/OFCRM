/* Admin: requisites tree (Crypto), KPI catalog, OnlyFans info. */
const REQ_BUCKET_TABS = [
  ["onlyfans", "Площадки"],
  ["kpi", "KPI"],
  ["crypto", "Crypto"],
];
let REQ_ADMIN_SELECTED_GROUP = "";

function _findReqGroupInTree(id){
  const buckets = PAYMENT_REQUISITES_TREE.buckets || [];
  function walk(nodes){
    for(const n of nodes||[]){
      if(String(n.id)===String(id)) return n;
      const c = walk(n.children);
      if(c) return c;
    }
    return null;
  }
  for(const b of buckets){
    const f = walk(b.groups);
    if(f) return f;
  }
  return null;
}
function _reqAdminToggleInactive(){
  REQ_SHOW_INACTIVE = !REQ_SHOW_INACTIVE;
  Promise.all([loadPaymentRequisites(REQ_SHOW_INACTIVE), loadReqPlatforms()]).then(()=>renderRequisitesAdmin());
}
function setReqAdminBucket(bucket){
  REQ_ADMIN_BUCKET = String(bucket || "crypto");
  REQ_ADMIN_SELECTED_GROUP = "";
  renderRequisitesAdmin();
  if(REQ_ADMIN_BUCKET === "onlyfans") loadReqPlatforms().then(()=>{ if(REQ_ADMIN_BUCKET === "onlyfans") renderRequisitesAdmin(); });
}
function _reqBucketTabHtml(){
  return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
    ${REQ_BUCKET_TABS.map(([id,label])=>`<button type="button" onclick="setReqAdminBucket('${id}')" style="flex:1;min-width:90px;background:${REQ_ADMIN_BUCKET===id?"rgba(74,222,128,.18)":(window.OfUiDesign?OfUiDesign.ink(.04):"rgba(255,255,255,.04)")};border:1px solid ${REQ_ADMIN_BUCKET===id?"rgba(74,222,128,.35)":(window.OfUiDesign?OfUiDesign.ink(.1):"rgba(255,255,255,.1)")};color:${REQ_ADMIN_BUCKET===id?"var(--green)":"var(--text)"};border-radius:10px;padding:8px 6px;font-size:11px;font-weight:900;cursor:pointer">${escapeHtml(label)}</button>`).join("")}
  </div>
  <label style="display:flex;align-items:center;gap:8px;font-size:11px;color:var(--hint);margin-bottom:8px;cursor:pointer">
    <input type="checkbox" ${REQ_SHOW_INACTIVE?"checked":""} onchange="_reqAdminToggleInactive()" style="width:14px;height:14px">
    Показать удалённые
  </label>`;
}
function _isProtectedReqGroup(g, groupId=""){
  if(!g) return false;
  if(g.is_protected === true) return true;
  const kind = String(g.match_kind || "").trim();
  if(kind === "paypal" || kind === "card") return true;
  const gid = String(groupId || g.id || "");
  if(gid){
    const req = (PAYMENT_REQUISITES || []).find(r => String(r.group_id || "") === gid);
    const reqKind = String(req?.match_kind || "").trim();
    if(reqKind === "paypal" || reqKind === "card") return true;
  }
  if(!g.parent_id){
    const name = String(g.name || "").trim().toLowerCase();
    if(name === "paypal" || name === "карта") return true;
  }
  return false;
}
function _renderReqGroupDeleteActions(g, groupIdArg){
  if(_isProtectedReqGroup(g, g?.id)) return "";
  if(g.is_active === false){
    return _renderReqActionButton("Восстановить", `restoreReqGroup(${groupIdArg})`, "green");
  }
  return _renderReqActionButton("Удалить тип", `deleteReqGroup(${groupIdArg})`, "red");
}
function _reqGroupMatchHint(g){
  const kind = String(g.match_kind || "").trim();
  if(kind==="paypal") return "PayPal";
  if(kind==="card") return "Карта";
  if(kind==="crypto_network") return String(g.match_value || "");
  return "";
}
function _reqGroupDirectReqs(g){
  return (g && Array.isArray(g.requisites)) ? g.requisites : [];
}
function _reqGroupChildren(g){
  return (g && Array.isArray(g.children)) ? g.children : [];
}
function _reqGroupBranchReqCount(g){
  return _reqGroupDirectReqs(g).length + _reqGroupChildren(g).reduce((sum, ch)=>sum + _reqGroupBranchReqCount(ch), 0);
}
function _reqGroupPath(id){
  const buckets = PAYMENT_REQUISITES_TREE.buckets || [];
  function walk(nodes, path){
    for(const n of nodes||[]){
      const next = path.concat([n.name || ""]);
      if(String(n.id)===String(id)) return next;
      const found = walk(n.children, next);
      if(found) return found;
    }
    return null;
  }
  for(const b of buckets){
    const found = walk(b.groups, []);
    if(found) return found;
  }
  return [];
}
function _reqGroupParentId(id){
  const buckets = PAYMENT_REQUISITES_TREE.buckets || [];
  function walk(nodes){
    for(const n of nodes||[]){
      if(String(n.id)===String(id)) return n.parent_id || "";
      const found = walk(n.children);
      if(found !== null) return found;
    }
    return null;
  }
  for(const b of buckets){
    const found = walk(b.groups);
    if(found !== null) return found || "";
  }
  return "";
}
function _reqGroupMetaLine(g){
  const reqCount = _reqGroupDirectReqs(g).length;
  const childCount = _reqGroupChildren(g).length;
  const branchReqCount = _reqGroupBranchReqCount(g);
  const parts = [`${reqCount} рекв.`];
  if(!_isProtectedReqGroup(g, g?.id)){
    if(childCount) parts.push(`${childCount} подтип.`);
    if(branchReqCount !== reqCount) parts.push(`${branchReqCount} всего`);
  }
  return parts.join(" · ");
}
function _renderReqGroupActions(g, groupIdArg){
  if(_isProtectedReqGroup(g, g?.id)){
    return _renderReqActionButton("+ Реквизит", `showEditPaymentRequisiteSheet("",${groupIdArg})`, "green");
  }
  return [
    _renderReqActionButton("Изменить тип", `showEditReqGroupSheet(${groupIdArg})`, "blue"),
    _renderReqGroupDeleteActions(g, groupIdArg),
    _renderReqActionButton("+ Подтип", `showEditReqGroupSheet("",${jsArg("crypto")},${groupIdArg})`),
    _renderReqActionButton("+ Реквизит", `showEditPaymentRequisiteSheet("",${groupIdArg})`, "green"),
  ].join("");
}
function _renderReqGroupSubtypesSection(g, children){
  if(_isProtectedReqGroup(g, g?.id)) return "";
  const childHtml = children.length
    ? children.map(ch=>_renderReqGroupCard(ch, {showPath:false})).join("")
    : `<div class="req-admin-empty req-admin-empty--compact">Подтипов пока нет.</div>`;
  return `<div class="req-admin-section">
    <div class="req-admin-section-title">Подтипы</div>
    <div class="req-admin-type-list">${childHtml}</div>
  </div>`;
}
function _renderReqGroupCard(g, opts={}){
  const inactive = g.is_active === false;
  const path = opts.showPath ? _reqGroupPath(g.id).join(" → ") : "";
  return `<button type="button" class="req-admin-type-card ${inactive?"is-inactive":""}" onclick='openReqGroupDetailSubpage(${escapeHtml(jsArg(g.id))}, false)'>
    <div class="req-admin-type-main">
      <div class="req-admin-type-title">${escapeHtml(g.name||"—")}${inactive?" · удалён":""}</div>
      ${path?`<div class="req-admin-type-path">${escapeHtml(path)}</div>`:""}
      <div class="req-admin-type-meta">${escapeHtml(_reqGroupMetaLine(g))}</div>
    </div>
    <span class="req-admin-type-arrow">›</span>
  </button>`;
}
function _renderReqActionButton(label, onClick, tone=""){
  return `<button type="button" class="req-admin-action ${tone?`req-admin-action--${tone}`:""}" onclick='${onClick}'>${label}</button>`;
}
function _renderReqCard(r, idx, groupId){
  const inactive = r.is_active === false;
  return `<div class="req-admin-wallet-card ${inactive?"is-inactive":""}">
    <div class="req-admin-wallet-body">
      <div class="req-admin-wallet-title">${escapeHtml(reqWalletTitle(r, idx))}${inactive?" · удалён":""}</div>
      <button type="button" class="req-admin-wallet-value" onclick='copyToClipboard(${escapeHtml(jsArg(r.value))})'>${escapeHtml(r.value)}</button>
      ${r.note?`<div class="req-admin-wallet-note">${escapeHtml(r.note)}</div>`:""}
    </div>
    <div class="req-admin-wallet-actions">
      <button type="button" class="req-admin-mini-btn req-admin-mini-btn--blue" onclick='showEditPaymentRequisiteSheet(${escapeHtml(jsArg(r.id))},${escapeHtml(jsArg(groupId))})'>Изм.</button>
      ${inactive
        ? `<button type="button" class="req-admin-mini-btn req-admin-mini-btn--green" onclick='restorePaymentRequisite(${escapeHtml(jsArg(r.id))})'>Восст.</button>`
        : `<button type="button" class="req-admin-mini-btn req-admin-mini-btn--red" onclick='deletePaymentRequisite(${escapeHtml(jsArg(r.id))})'>Удалить</button>`}
    </div>
  </div>`;
}
// ---- Spec item 2: platforms (OnlyFans, Fansly, ...) — a button each in the income form ----
let REQ_PLATFORMS = null;
async function loadReqPlatforms(){
  if(!S.isAdmin || typeof TeamApi === "undefined" || !TeamApi.listPlatforms) return;
  try{
    const r = await TeamApi.listPlatforms();
    const d = await r.json().catch(()=>({}));
    if(r.ok && d.ok){
      REQ_PLATFORMS = d.platforms || [];
      // the income form and filters use the active list
      if(typeof applyPlatformsFromApi === "function") applyPlatformsFromApi(REQ_PLATFORMS.filter(p=>!p.archived));
    }
  }catch(_e){}
}
function _platformErrorText(d){
  const e = String((d && d.error) || "");
  if(e === "name_taken") return d.archived ? "Такая площадка есть среди удалённых — включите «Показать удалённые» и верните её" : "Такая площадка уже есть";
  if(e === "system_platform") return "OnlyFans — основная площадка, её нельзя переименовать или удалить";
  if(e === "name_required") return "Введите название";
  return humanizeApiError(e, d && d.message);
}
function _renderOnlyfansAdmin(){
  if(REQ_PLATFORMS === null) return `<div style="font-size:12px;color:var(--hint);padding:14px;text-align:center">Загрузка...</div>`;
  const rows = REQ_PLATFORMS.filter(p=>REQ_SHOW_INACTIVE || !p.archived);
  const btn = (label, onClick, tone)=>{
    const c = tone === "red" ? ["rgba(248,113,113,.12)","rgba(248,113,113,.28)","var(--red)"]
      : tone === "green" ? ["rgba(74,222,128,.12)","rgba(74,222,128,.28)","var(--green)"]
      : ["rgba(37,99,235,.14)","rgba(37,99,235,.28)","var(--blue)"];
    return `<button type="button" onclick='${onClick}' style="background:${c[0]};border:1px solid ${c[1]};color:${c[2]};border-radius:8px;padding:6px 10px;font-size:11px;font-weight:800;cursor:pointer">${label}</button>`;
  };
  const list = rows.map(p=>{
    const id = escapeHtml(jsArg(p.id));
    const meta = p.is_system ? "Основная · записей: " + Number(p.entries_count||0)
      : `Записей: ${Number(p.entries_count||0)}${p.archived ? " · удалена, в форме не показывается" : ""}`;
    const pagesBtn = p.archived ? "" : btn("Страницы", `showReqPlatformPagesSheet(${id})`);
    const actions = p.is_system ? pagesBtn : (p.archived
      ? btn("Вернуть", `restoreReqPlatform(${id})`, "green")
      : pagesBtn + btn("Изменить", `showReqPlatformSheet(${id})`) + btn("Удалить", `deleteReqPlatform(${id})`, "red"));
    // Owner, 2026-12-11: pages belong to a platform; the income form shows only its pages.
    const pages = _reqPlatformPages(p);
    const pagesLine = p.archived ? "" : `<div class="req-platform-pages">${pages.length
      ? pages.map(m=>`<span class="req-platform-page">${escapeHtml(m.name)}</span>`).join("")
      : `<span style="color:var(--hint)">Страниц нет</span>`}</div>`;
    return `<div style="background:var(--wa-30);border:1px solid var(--wa-80);border-radius:12px;padding:10px;margin-bottom:8px;display:flex;justify-content:space-between;gap:8px;align-items:center;${p.archived?"opacity:.6":""}">
      <div style="min-width:0">
        <div style="font-size:14px;font-weight:900;display:flex;align-items:center;gap:7px">${typeof incomeSourceIconHtml === "function" ? incomeSourceIconHtml(p.name).replace('class="src-ico', 'class="src-ico req-platform-ico') : "💵"} ${escapeHtml(p.name)}</div>
        <div style="font-size:10px;color:var(--hint);margin-top:2px">${meta}</div>
        ${pagesLine}
      </div>
      <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;max-width:45%">${actions}</div>
    </div>`;
  }).join("");
  return `<div>
    <div style="font-size:11px;color:var(--hint);line-height:1.45;margin-bottom:10px">В форме дохода оператор сначала выбирает площадку, потом страницу: показываются только страницы этой площадки (у KPI и Crypto — все). Новая страница попадает на OnlyFans, перенести её можно кнопкой «Страницы».</div>
    <div style="font-size:11px;color:var(--hint);line-height:1.45;margin-bottom:10px">Площадка — кнопка в форме дохода рядом с KPI и Crypto. Оператор вносит сумму и скрин, как для OnlyFans; долеты засчитываются сразу. В журнале и аналитике каждая площадка отдельно.</div>
    ${list}
    <button class="addbtn" onclick="showReqPlatformSheet('')">+ Добавить площадку</button>
  </div>`;
}
function showReqPlatformSheet(id=""){
  const p = (REQ_PLATFORMS||[]).find(x=>String(x.id)===String(id));
  showSheet(`<h3>${p ? "Изменить площадку" : "Новая площадка"}</h3>
    <div class="field"><label>Название</label><input id="req-platform-name" maxlength="40" autocomplete="off" value="${escapeHtml(p ? p.name : "")}" placeholder="Fansly"></div>
    ${p && Number(p.entries_count||0) ? `<div style="font-size:11px;color:var(--hint);margin:-4px 0 10px">Старые записи (${Number(p.entries_count)}) получат новое название.</div>` : ""}
    <button class="sheetbtn" onclick='saveReqPlatform(${escapeHtml(jsArg(id||""))})'>Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet();renderRequisitesAdmin()">Назад</button>`);
  setTimeout(()=>document.getElementById("req-platform-name")?.focus(), 50);
}
async function saveReqPlatform(id=""){
  const name = (document.getElementById("req-platform-name")?.value || "").trim();
  if(!name){ toast("Введите название"); return; }
  try{
    const r = id ? await TeamApi.updatePlatform(id, { name }) : await TeamApi.createPlatform({ name });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast(_platformErrorText(d)); return; }
    await loadReqPlatforms();
    closeSheet();
    toast(id ? "Площадка переименована ✓" : `${name} добавлена ✓`);
    renderRequisitesAdmin();
  }catch(_e){ toast("Ошибка соединения"); }
}
async function deleteReqPlatform(id){
  const p = (REQ_PLATFORMS||[]).find(x=>String(x.id)===String(id));
  if(!p) return;
  const n = Number(p.entries_count||0);
  const text = n
    ? `Удалить площадку «${p.name}»? Кнопка пропадёт из формы дохода. Старые записи (${n}) останутся с этим названием, площадку можно будет вернуть.`
    : `Удалить площадку «${p.name}»?`;
  if(!confirm(text)) return;
  try{
    const r = await TeamApi.deletePlatform(id);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast(_platformErrorText(d)); return; }
    await loadReqPlatforms();
    toast("Площадка удалена ✓");
    renderRequisitesAdmin();
  }catch(_e){ toast("Ошибка соединения"); }
}
async function restoreReqPlatform(id){
  try{
    const r = await TeamApi.updatePlatform(id, { archived: false });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast(_platformErrorText(d)); return; }
    await loadReqPlatforms();
    toast("Площадка возвращена ✓");
    renderRequisitesAdmin();
  }catch(_e){ toast("Ошибка соединения"); }
}
window.showReqPlatformSheet = showReqPlatformSheet;
window.saveReqPlatform = saveReqPlatform;
window.deleteReqPlatform = deleteReqPlatform;
window.restoreReqPlatform = restoreReqPlatform;
function _renderKpiAdmin(){
  const rows = (KPI_SUBTYPES||[]).slice().sort((a,b)=>(a.sort_order-b.sort_order)||a.label.localeCompare(b.label));
  const list = rows.length ? rows.map(s=>`
    <div style="background:var(--wa-30);border:1px solid var(--wa-80);border-radius:12px;padding:10px;margin-bottom:8px;display:flex;justify-content:space-between;gap:8px;align-items:center">
      <div>
        <div style="font-size:13px;font-weight:900">${escapeHtml(s.icon||"🎯")} ${escapeHtml(s.label)}${s.is_active?"":" · выкл"}</div>
        <div style="font-size:10px;color:var(--hint);margin-top:2px">id: ${escapeHtml(s.external_id||"—")}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:4px">
        <button type="button" onclick='showEditKpiSubtypeSheet(${escapeHtml(jsArg(s.id))})' style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.28);color:var(--blue);border-radius:8px;padding:5px 7px;font-size:10px;font-weight:800;cursor:pointer">Изм.</button>
        ${s.is_active?`<button type="button" onclick='deleteKpiSubtype(${escapeHtml(jsArg(s.id))})' style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.28);color:var(--red);border-radius:8px;padding:5px 7px;font-size:10px;font-weight:800;cursor:pointer">Удалить</button>`:
          `<button type="button" onclick='restoreKpiSubtype(${escapeHtml(jsArg(s.id))})' style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.28);color:var(--green);border-radius:8px;padding:5px 7px;font-size:10px;font-weight:800;cursor:pointer">Восст.</button>`}
      </div>
    </div>`).join("") : `<div style="font-size:12px;color:var(--hint);text-align:center;padding:14px">Нет подтипов KPI. Добавьте первый.</div>`;
  return `<div>${list}</div>
    <button class="sheetbtn" style="margin-top:10px" onclick="showEditKpiSubtypeSheet('')">+ Подтип KPI</button>`;
}
function _renderCryptoAdmin(){
  const bucket = (PAYMENT_REQUISITES_TREE.buckets||[]).find(b=>b.id==="crypto")||{groups:[]};
  const groups = bucket.groups||[];
  const listHtml = groups.length
    ? groups.map(g=>_renderReqGroupCard(g)).join("")
    : `<div class="req-admin-empty">Типов пока нет. Добавьте первый тип внутри Crypto.</div>`;
  return `<div class="req-admin-crypto">
    <div class="req-admin-type-list">${listHtml}</div>
    <button class="sheetbtn" style="margin-top:10px" onclick='showEditReqGroupSheet("",${escapeHtml(jsArg("crypto"))})'>+ Тип в Crypto</button>
  </div>`;
}
function _renderReqGroupDetailSubpage(groupId){
  const g = _findReqGroupInTree(groupId);
  if(!g){
    return `<div class="journal-shell"><div class="journal-header"><div style="font-size:15px;font-weight:900">Тип не найден</div></div><div class="journal-list"><div class="req-admin-empty">Обновите список реквизитов.</div></div></div>`;
  }
  const path = _reqGroupPath(groupId);
  const children = _reqGroupChildren(g);
  const reqs = _reqGroupDirectReqs(g);
  const protectedGroup = _isProtectedReqGroup(g, groupId);
  const reqHtml = reqs.length
    ? reqs.map((r,idx)=>_renderReqCard(r, idx, g.id)).join("")
    : `<div class="req-admin-empty req-admin-empty--compact">Реквизитов пока нет. Добавьте реквизит в эту ветку.</div>`;
  const groupIdArg = jsArg(g.id);
  return `<div class="journal-shell req-admin-detail">
    <div class="journal-header">
      <div class="req-admin-detail-kicker">Crypto</div>
      <div class="req-admin-detail-title">${escapeHtml(g.name||"—")}${g.is_active===false?" · удалён":""}</div>
      <div class="req-admin-detail-path">${escapeHtml(path.join(" → ") || "Crypto")}</div>
      ${protectedGroup?`<div class="req-admin-detail-path" style="margin-top:6px">Системный тип · только кошельки</div>`:""}
      <div class="req-admin-actions">
        ${_renderReqGroupActions(g, groupIdArg)}
      </div>
    </div>
    <div class="journal-list">
      ${_renderReqGroupSubtypesSection(g, children)}
      <div class="req-admin-section">
        <div class="req-admin-section-title">Реквизиты</div>
        <div class="req-admin-wallet-list">${reqHtml}</div>
      </div>
    </div>
  </div>`;
}
function openReqGroupDetailSubpage(groupId, replace=true){
  REQ_ADMIN_SELECTED_GROUP = String(groupId || "");
  return openJournalSubpage(`payment-req-group-${REQ_ADMIN_SELECTED_GROUP}`, () => _renderReqGroupDetailSubpage(REQ_ADMIN_SELECTED_GROUP), { replace: replace !== false });
}
function showPaymentRequisitesSheet(){
  if(!S.isAdmin) return;
  Promise.all([
    loadPaymentRequisites(REQ_SHOW_INACTIVE),
    typeof loadKpiSubtypes === "function" ? loadKpiSubtypes(REQ_SHOW_INACTIVE) : Promise.resolve(),
    loadReqPlatforms(),
  ]).then(()=>renderRequisitesAdmin());
}
function renderRequisitesAdmin(){
  if(!(PAYMENT_REQUISITES_TREE.buckets||[]).some(b=>(b.groups||[]).length) && PAYMENT_REQUISITES.length){
    setPaymentRequisitesTree(buildRequisitesTreeClient([], PAYMENT_REQUISITES.slice()));
  }
  let body = "";
  if(REQ_ADMIN_BUCKET === "onlyfans") body = _renderOnlyfansAdmin();
  else if(REQ_ADMIN_BUCKET === "kpi") body = _renderKpiAdmin();
  else body = _renderCryptoAdmin();
  openJournalSubpage("payment-requisites", ()=>`<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:15px;font-weight:900">Реквизиты</div>
      ${_reqBucketTabHtml()}
    </div>
    <div class="journal-list">${body}</div>
  </div>`);
}
function showEditKpiSubtypeSheet(id=""){
  const s = (KPI_SUBTYPES||[]).find(x=>String(x.id)===String(id)) || { label:"", icon:"🎯", sort_order:100, external_id:"" };
  showSheet(`<h3>${id?"Изменить":"Добавить"} подтип KPI</h3>
    <div class="field"><label>Название</label><input id="kpi-sub-label" value="${escapeHtml(s.label||"")}" placeholder="Лестница"></div>
    <div class="field"><label>Иконка</label><input id="kpi-sub-icon" value="${escapeHtml(s.icon||"🎯")}" placeholder="📈"></div>
    <div class="field"><label>Порядок</label><input id="kpi-sub-sort" type="number" value="${Number(s.sort_order||100)}"></div>
    <button class="sheetbtn" onclick="saveKpiSubtype('${escapeHtml(id)}')">Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet();renderRequisitesAdmin()">Назад</button>`);
}
async function saveKpiSubtype(id=""){
  const payload = {
    label: document.getElementById("kpi-sub-label")?.value?.trim() || "",
    icon: document.getElementById("kpi-sub-icon")?.value?.trim() || "🎯",
    sort_order: parseInt(document.getElementById("kpi-sub-sort")?.value||"100", 10) || 100,
  };
  if(!payload.label){ toast("Введите название"); return; }
  try{
    const r = await KpiSubtypeApi.save(id, payload);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status)); return; }
    await loadKpiSubtypes(REQ_SHOW_INACTIVE);
    closeSheet();
    toast("Подтип KPI сохранён ✓");
    renderRequisitesAdmin();
  }catch(e){ toast("Ошибка соединения"); }
}
async function deleteKpiSubtype(id){
  if(!confirm("Удалить подтип KPI?")) return;
  try{
    const r = await KpiSubtypeApi.remove(id);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status)); return; }
    await loadKpiSubtypes(REQ_SHOW_INACTIVE);
    toast("Подтип удалён ✓");
    renderRequisitesAdmin();
  }catch(e){ toast("Ошибка соединения"); }
}
async function restoreKpiSubtype(id){
  try{
    const r = await KpiSubtypeApi.save(id, { is_active: true });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status)); return; }
    await loadKpiSubtypes(REQ_SHOW_INACTIVE);
    toast("Подтип восстановлен ✓");
    renderRequisitesAdmin();
  }catch(e){ toast("Ошибка соединения"); }
}
async function restoreReqGroup(id){
  try{
    const r = await RequisiteApi.restoreGroup(id);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status)); return; }
    await loadPaymentRequisites(REQ_SHOW_INACTIVE);
    toast("Тип восстановлен ✓");
    if(typeof _refreshReqAdminView === "function") _refreshReqAdminView(id);
    else renderRequisitesAdmin();
  }catch(e){ toast("Ошибка соединения"); }
}
async function restorePaymentRequisite(id){
  const current = PAYMENT_REQUISITES.find(x=>String(x.id)===String(id)) || {};
  const groupId = current.group_id || "";
  try{
    const r = await RequisiteApi.restore(id);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status)); return; }
    await loadPaymentRequisites(REQ_SHOW_INACTIVE);
    toast("Кошелёк восстановлен ✓");
    if(typeof _refreshReqAdminView === "function") _refreshReqAdminView(groupId);
    else renderRequisitesAdmin();
  }catch(e){ toast("Ошибка соединения"); }
}

// Owner, 2026-12-11: pages belong to a platform (Реквизиты → Площадки → «Страницы»).
function _reqActivePages(){
  return (typeof MODELS !== "undefined" ? MODELS : []).filter(m=>m.active)
    .slice().sort((a,b)=>String(a.name).localeCompare(String(b.name), "ru"));
}
function _reqPlatformPages(p){
  const ids = new Set((p.page_ids || []).map(String));
  return _reqActivePages().filter(m=>ids.has(String(m._uuid)));
}
function showReqPlatformPagesSheet(id){
  const p = (REQ_PLATFORMS||[]).find(x=>String(x.id)===String(id));
  if(!p) return;
  const ids = new Set((p.page_ids || []).map(String));
  const owner = {};
  (REQ_PLATFORMS||[]).forEach(x=>(x.page_ids||[]).forEach(mid=>{ owner[String(mid)] = x.name; }));
  const rows = _reqActivePages().map(m=>{
    const on = ids.has(String(m._uuid));
    const lock = on && p.is_system;
    const other = !on && owner[String(m._uuid)] ? ` <span style="color:var(--hint);font-weight:600">· сейчас ${escapeHtml(owner[String(m._uuid)])}</span>` : "";
    return `<label class="req-platform-pick${lock?" locked":""}">
      <input type="checkbox" data-page="${escapeHtml(String(m._uuid))}" ${on?"checked":""} ${lock?"disabled":""}>
      <span>${escapeHtml(m.name)}${other}</span>
    </label>`;
  }).join("");
  showSheet(`<h3>Страницы · ${escapeHtml(p.name)}</h3>
    <div style="font-size:11px;color:var(--hint);line-height:1.45;margin:-4px 0 10px">${p.is_system
      ? "Отмеченная страница переедет на OnlyFans. Чтобы убрать страницу с OnlyFans, отметьте её у другой площадки."
      : "Отмеченные страницы переедут на эту площадку. Снятые вернутся на OnlyFans."}</div>
    <div class="req-platform-pick-list">${rows || `<div style="font-size:12px;color:var(--hint)">Нет активных страниц</div>`}</div>
    <button class="sheetbtn" onclick='saveReqPlatformPages(${escapeHtml(jsArg(id))})'>Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet();renderRequisitesAdmin()">Назад</button>`);
}
async function saveReqPlatformPages(id){
  const ids = [...document.querySelectorAll(".req-platform-pick input[data-page]")].filter(x=>x.checked).map(x=>x.dataset.page);
  try{
    const r = await MiniAppApi.request(`/api/miniapp/platforms/${encodeURIComponent(id)}/pages`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model_ids: ids }),
    });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast(_platformErrorText(d)); return; }
    await loadReqPlatforms();
    if(typeof loadPeopleDomain === "function") await loadPeopleDomain(true).catch(()=>null);
    closeSheet();
    toast((d.changes||[]).length ? `Страницы сохранены ✓ (${d.changes.length})` : "Без изменений");
    renderRequisitesAdmin();
  }catch(_e){ toast("Ошибка соединения"); }
}
window.showReqPlatformPagesSheet = showReqPlatformPagesSheet;
window.saveReqPlatformPages = saveReqPlatformPages;
