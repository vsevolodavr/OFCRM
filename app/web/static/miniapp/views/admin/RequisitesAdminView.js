/* Admin: requisites tree (Crypto), KPI catalog, OnlyFans info. */
const REQ_BUCKET_TABS = [
  ["onlyfans", "OnlyFans"],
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
  loadPaymentRequisites(REQ_SHOW_INACTIVE).then(()=>renderRequisitesAdmin());
}
function setReqAdminBucket(bucket){
  REQ_ADMIN_BUCKET = String(bucket || "crypto");
  REQ_ADMIN_SELECTED_GROUP = "";
  renderRequisitesAdmin();
}
function _reqBucketTabHtml(){
  return `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
    ${REQ_BUCKET_TABS.map(([id,label])=>`<button type="button" onclick="setReqAdminBucket('${id}')" style="flex:1;min-width:90px;background:${REQ_ADMIN_BUCKET===id?"rgba(74,222,128,.18)":"rgba(255,255,255,.04)"};border:1px solid ${REQ_ADMIN_BUCKET===id?"rgba(74,222,128,.35)":"rgba(255,255,255,.1)"};color:${REQ_ADMIN_BUCKET===id?"var(--green)":"var(--text)"};border-radius:10px;padding:8px 6px;font-size:11px;font-weight:900;cursor:pointer">${escapeHtml(label)}</button>`).join("")}
  </div>
  <label style="display:flex;align-items:center;gap:8px;font-size:11px;color:var(--hint);margin-bottom:8px;cursor:pointer">
    <input type="checkbox" ${REQ_SHOW_INACTIVE?"checked":""} onchange="_reqAdminToggleInactive()" style="width:14px;height:14px">
    Показать удалённые
  </label>`;
}
function _reqGroupMatchHint(g){
  const kind = String(g.match_kind || "").trim();
  if(kind==="paypal") return "PayPal";
  if(kind==="card") return "Карта";
  if(kind==="crypto_network") return String(g.match_value || "");
  return "";
}
function _reqAdminSelectGroup(id){
  REQ_ADMIN_SELECTED_GROUP = String(id||"");
  renderRequisitesAdmin();
}
function _renderReqTreeNode(g, depth){
  const pad = depth * 10;
  const sel = String(REQ_ADMIN_SELECTED_GROUP)===String(g.id);
  const hint = _reqGroupMatchHint(g);
  const childCount = (g.children||[]).length;
  const reqCount = (g.requisites||[]).length;
  return `<div style="margin-left:${pad}px;margin-top:6px">
    <button type="button" onclick='_reqAdminSelectGroup(${escapeHtml(jsArg(g.id))})' style="width:100%;text-align:left;background:${sel?"rgba(74,222,128,.14)":"rgba(255,255,255,.03)"};border:1px solid ${sel?"rgba(74,222,128,.32)":"rgba(255,255,255,.08)"};border-radius:10px;padding:8px 9px;cursor:pointer;color:var(--text)">
      <div style="font-size:12px;font-weight:900;color:${g.is_active?"var(--green)":"var(--red)"}">${escapeHtml(g.name||"—")}${g.is_active?"":" · удалён"}</div>
      ${hint?`<div style="font-size:10px;color:var(--hint);margin-top:2px">${escapeHtml(hint)}</div>`:""}
      <div style="font-size:10px;color:var(--hint);margin-top:2px">${reqCount} кош. · ${childCount} подтип.</div>
    </button>
    ${(g.children||[]).map(ch=>_renderReqTreeNode(ch, depth+1)).join("")}
  </div>`;
}
function _renderOnlyfansAdmin(){
  return `<div style="padding:16px 12px;text-align:center">
    <div style="font-size:28px;margin-bottom:8px">💵</div>
    <div style="font-size:14px;font-weight:800;margin-bottom:6px">OnlyFans — без реквизитов</div>
    <div style="font-size:12px;color:var(--hint);line-height:1.45">Оператор вносит сумму и скрин. Кошельки и карты здесь не настраиваются.</div>
  </div>`;
}
function _renderKpiAdmin(){
  const rows = (KPI_SUBTYPES||[]).slice().sort((a,b)=>(a.sort_order-b.sort_order)||a.label.localeCompare(b.label));
  const list = rows.length ? rows.map(s=>`
    <div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:10px;margin-bottom:8px;display:flex;justify-content:space-between;gap:8px;align-items:center">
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
  const sel = REQ_ADMIN_SELECTED_GROUP ? _findReqGroupInTree(REQ_ADMIN_SELECTED_GROUP) : null;
  const treeHtml = groups.length
    ? groups.map(g=>_renderReqTreeNode(g,0)).join("")
    : `<div style="font-size:12px;color:var(--hint);padding:12px">Нет типов. Добавьте PayPal, Карту или сеть.</div>`;
  let panel = `<div style="font-size:12px;color:var(--hint);padding:14px;text-align:center">Выберите тип слева</div>`;
  if(sel){
    const reqs = (sel.requisites||[]);
    const hint = _reqGroupMatchHint(sel);
    const canWallet = !!String(sel.match_kind||"").trim();
    panel = `<div style="padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.06)">
      <div style="font-size:14px;font-weight:950;color:var(--green)">${escapeHtml(sel.name)}</div>
      ${hint?`<div style="font-size:11px;color:var(--hint);margin-top:4px">${escapeHtml(hint)}</div>`:""}
      <div style="display:flex;flex-wrap:gap:6px;margin-top:10px">
        <button type="button" onclick='showEditReqGroupSheet(${escapeHtml(jsArg(sel.id))})' style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.28);color:var(--blue);border-radius:8px;padding:6px 9px;font-size:10px;font-weight:800;cursor:pointer">Изменить тип</button>
        ${sel.is_active?`<button type="button" onclick='deleteReqGroup(${escapeHtml(jsArg(sel.id))})' style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.28);color:var(--red);border-radius:8px;padding:6px 9px;font-size:10px;font-weight:800;cursor:pointer">Удалить тип</button>`:
          `<button type="button" onclick='restoreReqGroup(${escapeHtml(jsArg(sel.id))})' style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.28);color:var(--green);border-radius:8px;padding:6px 9px;font-size:10px;font-weight:800;cursor:pointer">Восстановить</button>`}
        <button type="button" onclick='showEditReqGroupSheet("",${escapeHtml(jsArg("crypto"))},${escapeHtml(jsArg(sel.id))})' style="background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:var(--text);border-radius:8px;padding:6px 9px;font-size:10px;font-weight:800;cursor:pointer">+ Подтип</button>
        ${canWallet?`<button type="button" onclick='showEditPaymentRequisiteSheet("",${escapeHtml(jsArg(sel.id))})' style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.28);color:var(--green);border-radius:8px;padding:6px 9px;font-size:10px;font-weight:800;cursor:pointer">+ Кошелёк</button>`:""}
      </div>
    </div>
    <div style="padding:8px 10px">${reqs.map((r,idx)=>`
      <div style="background:${r.is_active?"rgba(255,255,255,.04)":"rgba(248,113,113,.06)"};border:1px solid ${r.is_active?"rgba(255,255,255,.08)":"rgba(248,113,113,.18)"};border-radius:10px;padding:8px;margin-bottom:7px">
        <div style="display:flex;justify-content:space-between;gap:8px">
          <div style="min-width:0;flex:1">
            <div style="font-size:12px;font-weight:900">${escapeHtml(reqWalletTitle(r, idx))}${r.is_active?"":" · удалён"}</div>
            <button type="button" onclick='copyToClipboard(${escapeHtml(jsArg(r.value))})' style="margin-top:5px;width:100%;text-align:left;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:8px;color:var(--text);padding:6px 8px;font-size:11px;overflow-wrap:anywhere;cursor:pointer">${escapeHtml(r.value)}</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px">
            <button type="button" onclick='showEditPaymentRequisiteSheet(${escapeHtml(jsArg(r.id))},${escapeHtml(jsArg(sel.id))})' style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.28);color:var(--blue);border-radius:8px;padding:5px 7px;font-size:10px;font-weight:800;cursor:pointer">Изм.</button>
            ${r.is_active?`<button type="button" onclick='deletePaymentRequisite(${escapeHtml(jsArg(r.id))})' style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.28);color:var(--red);border-radius:8px;padding:5px 7px;font-size:10px;font-weight:800;cursor:pointer">Удалить</button>`:
              `<button type="button" onclick='restorePaymentRequisite(${escapeHtml(jsArg(r.id))})' style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.28);color:var(--green);border-radius:8px;padding:5px 7px;font-size:10px;font-weight:800;cursor:pointer">Восст.</button>`}
          </div>
        </div>
      </div>`).join("")||`<div style="font-size:11px;color:var(--hint);padding:8px">${canWallet?"Кошельков пока нет":"Добавьте кошельки только в тип с привязкой PayPal / Карта / Сеть"}</div>`}
    </div>`;
  }
  return `<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:10px;align-items:start">
    <div style="min-width:0">${treeHtml}</div>
    <div style="min-width:0;background:rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.08);border-radius:12px;overflow:hidden">${panel}</div>
  </div>
  <button class="sheetbtn" style="margin-top:10px" onclick='showEditReqGroupSheet("",${escapeHtml(jsArg("crypto"))})'>+ Тип в Crypto</button>`;
}
function showPaymentRequisitesSheet(){
  if(!S.isAdmin) return;
  Promise.all([
    loadPaymentRequisites(REQ_SHOW_INACTIVE),
    typeof loadKpiSubtypes === "function" ? loadKpiSubtypes(REQ_SHOW_INACTIVE) : Promise.resolve(),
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
      <div style="font-size:11px;color:var(--hint);margin-top:4px">Crypto — кошельки; KPI — подтипы; OnlyFans — справка.</div>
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
    renderRequisitesAdmin();
  }catch(e){ toast("Ошибка соединения"); }
}
async function restorePaymentRequisite(id){
  try{
    const r = await RequisiteApi.restore(id);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status)); return; }
    await loadPaymentRequisites(REQ_SHOW_INACTIVE);
    toast("Кошелёк восстановлен ✓");
    renderRequisitesAdmin();
  }catch(e){ toast("Ошибка соединения"); }
}
