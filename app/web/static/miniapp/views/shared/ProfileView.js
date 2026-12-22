// ═══════════════════════════════════════════════════════════════
// PROFILE PAGE
// ═══════════════════════════════════════════════════════════════
function renderProfile(targetId=(S.isAdmin && S.page==="project" && S.managementTab==="journal" ? "management-journal" : "page-profile")){
  const profileVm = typeof getProfileScreenVm === "function" ? getProfileScreenVm() : null;
  if(!profileVm){
    const el=document.getElementById(targetId);
    if(el) el.innerHTML = `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка профиля...</div></div>`;
    const loadProfile = typeof ensureScreenLoaded === "function"
      ? ()=>ensureScreenLoaded("profile", { tries: 4, delayMs: 1200 })
      : (typeof loadScreenData === "function" ? ()=>loadScreenData("profile", { force: true, keepStale: true }) : null);
    if(loadProfile){
      loadProfile()
        .then(()=>renderProfile(targetId))
        .catch(()=>setTimeout(()=>{ if(S.page==="profile" || targetId==="management-journal") renderProfile(targetId); }, 2000));
    }
    return;
  }
  if(!S.isAdmin){ renderOpProfile(); return; }

  const profileNotifRows=getAdminProfileNotifications();
  const shiftNotifRows=getAdminShiftNotifications();
  const allNotifs=profileNotifRows.map(x=>x.a);
  const actionNotifs=allNotifs.filter(a=>a.requireAction);
  const shiftPendingCount=shiftNotifRows.filter(x=>x.a.requireAction && (x.a.status||"new")==="new").length;
  const pendingCount=actionNotifs.filter(a=>(a.status||"new")==="new").length;
  const streamItems=(S.adminRealtimeStream||[]).slice(0,10).map((a)=>{
    const dt = new Date(a.time || Date.now());
    const time = Number.isNaN(dt.getTime())
      ? "--:--:--"
      : dt.toLocaleTimeString("ru-RU",{hour12:false,hour:"2-digit",minute:"2-digit",second:"2-digit"});
    const subtype = (a.subtype || "Событие");
    const amount = Number(a.amount || 0);
    const isNegative = !!a.isNegative;
    const t = (a.typeId || "standard").trim();
    const amountColor = isNegative ? "var(--red)" : (t==="kpi" ? "var(--c-c4b5fd,#c4b5fd)" : "var(--green)");
    const amountText = t==="kpi" ? "KPI" : (amount ? `${isNegative?"-":"+"}${fmtPay(amount)}` : "-");
    const typeMeta = t==="kpi"
      ? { dot:"#a78bfa", text:"var(--c-c4b5fd,#c4b5fd)", bg:"rgba(167,139,250,.12)", bd:"rgba(167,139,250,.34)" }
      : t==="alt"
      ? { dot:"#f59e0b", text:(window.OfUiDesign?OfUiDesign.accent("#fbbf24"):(window.OfUiDesign?OfUiDesign.accent("#fbbf24"):"#fbbf24")), bg:"rgba(245,158,11,.12)", bd:"rgba(245,158,11,.34)" }
      : { dot:"#38bdf8", text:(window.OfUiDesign?OfUiDesign.accent("#7dd3fc"):"#7dd3fc"), bg:"rgba(14,165,233,.12)", bd:"rgba(14,165,233,.32)" };
    const tagBg = isNegative ? "rgba(248,113,113,.10)" : typeMeta.bg;
    const tagBorder = isNegative ? "rgba(248,113,113,.28)" : typeMeta.bd;
    const tagColor = isNegative ? "var(--red)" : typeMeta.text;
    const tagDot = isNegative ? "var(--red)" : typeMeta.dot;
    return `<div style="display:grid;grid-template-columns:70px 1fr auto auto;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid var(--wa-40)">
      <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;color:var(--hint)">${time}</span>
      <span style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${a.operator || "Оператор"}</span>
      <span style="display:inline-flex;align-items:center;gap:5px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:${tagColor};background:${tagBg};border:1px solid ${tagBorder};border-radius:4px;padding:2px 6px">
        <span style="width:6px;height:6px;border-radius:50%;background:${tagDot};box-shadow:0 0 6px ${tagDot}"></span>
        ${subtype}
      </span>
      <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:18px;font-weight:900;line-height:1;color:${amountColor};white-space:nowrap">${amountText}</span>
    </div>`;
  }).join("");
  const streamHtml = `<div class="card admin-live-stream-card" style="padding:9px 10px">
    <div class="admin-live-stream-head" style="display:flex;align-items:center;justify-content:flex-start;gap:8px;margin-bottom:6px">
      <div style="display:flex;align-items:center;gap:8px;min-width:0">
        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--green);box-shadow:0 0 8px rgba(74,222,128,.8);animation:blinkDot 1.1s ease-in-out infinite"></span>
        <span style="font-size:12px;font-weight:800;color:var(--text)">Последние транзакции</span>
      </div>
    </div>
    <div style="background:linear-gradient(180deg,rgba(3,18,40,.54),rgba(3,12,28,.35));border:1px solid rgba(56,189,248,.14);border-radius:10px;padding:6px 8px">
      ${streamItems || `<div style="font-size:12px;color:var(--hint);padding:8px 4px">Поток пока пуст</div>`}
    </div>
  </div>`;
  // Spec item 1: the queue holds only what the admin decides. Platform late income (OnlyFans) is counted at once
  // (require_action=false) and stays visible in the journal ("Тип записи: Долеты"), not here.
  const visibleApprovalRows = profileNotifRows.filter(x=>x.a.requireAction || S.adminCanApprove===false);
  // The queue shows the 5 latest; the rest open with "Показать ещё N". A decided card leaves the list and the
  // next one moves up at once, so the frame always holds 5 while there are 5.
  const QUEUE_VISIBLE = 5;
  const queueHidden = Math.max(0, visibleApprovalRows.length - QUEUE_VISIBLE);
  const queueRows = S.adminQueueExpanded ? visibleApprovalRows : visibleApprovalRows.slice(0, QUEUE_VISIBLE);
  const queueMoreHtml = queueHidden
    ? `<button class="queue-more-btn" onclick="toggleAdminQueueExpanded()">${S.adminQueueExpanded ? "Свернуть" : `Показать ещё ${queueHidden}`}</button>`
    : "";
  const approvalsHtml=visibleApprovalRows.length
      ?queueRows.map(({a,idx})=>{
        const status=a.status||"new";
        const isAction=a.requireAction;
        const isKpi=a.kind==="kpi_info" || a.typeId==="kpi";
        const isCancelRequest=a.kind==="cancel" && isAction && status==="new";
        const isSplitReview=a.kind==="split" && isAction && status==="new";
        const isLateIncome=!!a.isLateIncome;
        const statusBadge=status==="approved"
          ?incomeStatusBadgeHtml("approved","подтв.")
          :status==="rejected"
          ?incomeStatusBadgeHtml("rejected","откл.")
          :isCancelRequest
          ?`<span style="font-size:9px;font-weight:800;color:var(--red);background:rgba(248,113,113,.14);padding:2px 6px;border-radius:999px">запрос на отмену</span>`
          :isAction
          ?incomeStatusBadgeHtml("pending_admin","на подтверждении")
          :`<span style="font-size:9px;font-weight:800;color:var(--hint);background:var(--wa-70);padding:2px 6px;border-radius:999px">инфо</span>`;
        const cancelBadge=(a.kind==="cancel" || isCancelRequest)
          ?`<span style="font-size:9px;font-weight:900;color:var(--red);background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.35);padding:2px 7px;border-radius:999px;text-transform:uppercase">отмена</span>`
          :"";
        const lateBadge=isLateIncome
          ?lateIncomeBadgeHtml()
          :"";
        const amountColor=isKpi?"var(--num-neutral)":((status==="rejected"||isCancelRequest||a.kind==="cancel")?"var(--red)":(isLateIncome?"var(--gold)":"var(--green)"));
        const cardBg = isSplitReview ? "linear-gradient(180deg,rgba(56,189,248,.16),rgba(56,189,248,.08))" : (isCancelRequest ? "linear-gradient(180deg,rgba(248,113,113,.14),rgba(248,113,113,.07))" : (isLateIncome?"linear-gradient(180deg,rgba(99,102,241,.12),rgba(99,102,241,.05))":(status==='rejected'?'rgba(248,113,113,.06)':status==='approved'?'rgba(74,222,128,.06)':(window.OfUiDesign?OfUiDesign.ink(.03):'rgba(255,255,255,.03)'))));
        const cardBorder = isSplitReview ? "rgba(56,189,248,.42)" : (isCancelRequest ? "rgba(248,113,113,.45)" : (isLateIncome?"rgba(99,102,241,.38)":(status==='rejected'?'rgba(248,113,113,.2)':status==='approved'?'rgba(74,222,128,.2)':(window.OfUiDesign?OfUiDesign.ink(.08):'rgba(255,255,255,.08)'))));
        const cardShadow = "";
        const standardOcrText = a.standardOcrReview
          ? ` · OCR ${fmtPay(parseFloat(a.standardOcrReview.detected_total||0))} / ${a.standardOcrReview.detected_count||0} сумм`
          : "";
        const splitLine = isSplitReview ? `РАЗДЕЛЕНИЕ ЧЕКА · ${fmtPay(a.amt)} · с ${a.splitWithName||"коллегой"} · ` : "";
        const detailsLine = `${splitLine}${isCancelRequest?"ЗАПРОС НА ОТМЕНУ · ":isLateIncome?"ДОЛЕТ · ":""}${a.model} · ${a.type}${a.subtype?` · ${a.subtype}`:""}${a.amt?` · ${fmtPay(a.amt)}`:""}${standardOcrText}`;
        const extraDetailsHtml = renderIncomeNoteDetails(a.note || "", {margin:"6px 0 0", size:"10px", requisite:a.requisite});
        const lateIncomeHtml = isLateIncome
          ? `<div style="margin-top:6px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:var(--c-fbbf24,#fbbf24);font-weight:800">Фактическое поступление: ${fmtDT(a.lateIncomeOccurredAt || a.createdAt)}</div>`
          : "";
        const actionHtml = `${a.hasScreen?`<button onclick="openIncomeScreen('${a.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Скрин</button>`:""}
          <button onclick="openTelegramChat(${a.operatorTgId||0},'${(a.operatorUsername||"").replace(/'/g,"&#39;")}')" style="background:rgba(14,165,233,.16);border:1px solid rgba(14,165,233,.3);color:var(--c-38bdf8,#38bdf8);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">✈ Telegram</button>
          ${isAction && status==="new"
            ?`<button onclick="confirmAdminNotificationAction(${idx},'approve')" style="background:rgba(74,222,128,.16);border:1px solid rgba(74,222,128,.28);color:var(--green);font-size:10px;font-weight:800;padding:5px 9px;border-radius:8px;cursor:pointer">✓</button>
               <button onclick="confirmAdminNotificationAction(${idx},'reject')" style="background:rgba(248,113,113,.14);border:1px solid rgba(248,113,113,.24);color:var(--red);font-size:10px;font-weight:800;padding:5px 9px;border-radius:8px;cursor:pointer">✕</button>`
            :(!isAction?`<button onclick="dismissAdminPayment(${idx})" style="background:var(--wa-60);border:1px solid var(--wa-120);color:var(--hint);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">✕</button>`:"")}`;
        return `<div style="background:${cardBg};border:1px solid ${cardBorder};${cardShadow}border-radius:12px;padding:8px 9px;margin-bottom:7px">
          <div style="display:flex;align-items:flex-start;gap:8px">
            ${personAva({name:a.operator,color:a.color,telegram_id:a.operatorTgId}, 28)}
            <div style="flex:1;min-width:0">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <span style="font-size:12px;font-weight:700">${a.operator}</span>
                ${statusBadge}
                ${cancelBadge}
                ${lateBadge}
              </div>
              <div style="font-size:11px;color:var(--text);margin-top:2px">${detailsLine}</div>
              ${a.comment?`<div style="font-size:10px;color:var(--hint);margin-top:2px">${a.comment}</div>`:""}
              ${extraDetailsHtml}
              ${lateIncomeHtml}
              <div style="font-size:10px;color:var(--hint);margin-top:3px">Отправка: ${fmtDT(a.createdAt)}${a.resolvedAt?` · Решение: ${fmtDT(a.resolvedAt)}${a.resolvedByName?` · ${escapeHtml(a.resolvedByName)}`:""}`:""}</div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
                ${actionHtml}
              </div>
            </div>
            ${a.amt?`<div style="flex-shrink:0;font-size:19px;font-weight:800;color:${amountColor};line-height:1;text-align:right">${isKpi?"":((a.kind==="cancel"||isCancelRequest)?"-":"+")}${fmtPay(a.amt)}</div>`:""}
          </div>
        </div>`;
      }).join("")
    :`<div style="text-align:center;padding:18px 10px">
        <div style="font-size:12px;color:var(--hint);margin-bottom:10px">Новых уведомлений от операторов нет</div>
      </div>`;

  document.getElementById(targetId).innerHTML=`
    ${streamHtml}

    <div class="adm-links" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
      <button onclick="openAdminJournal('all')" style="background:rgba(245,158,11,.16);border:1px solid rgba(245,158,11,.36);color:var(--c-fbbf24,#fbbf24);font-size:12px;font-weight:900;padding:10px 8px;border-radius:10px;cursor:pointer">📒 Журнал</button>
      <button onclick="showPaymentRequisitesSheet()" style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.3);color:var(--green);font-size:11px;font-weight:900;padding:9px 8px;border-radius:10px;cursor:pointer">Реквизиты</button>
    </div>

    <div class="card adm-queue">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
        <div class="ct" style="margin-bottom:0">Подтверждение оплат</div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">
          <span style="font-size:10px;font-weight:800;color:${pendingCount?"var(--blue)":"var(--hint)"};background:${pendingCount?"rgba(37,99,235,.14)":(window.OfUiDesign?OfUiDesign.ink(.05):"rgba(255,255,255,.05)")};border:1px solid ${pendingCount?"rgba(37,99,235,.24)":(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)")};padding:4px 8px;border-radius:999px">${pendingCount} новых</span>
        </div>
      </div>
      ${approvalsHtml}
      ${queueMoreHtml}
      ${shiftPendingCount?`
        <button onclick="setManagementShifts();goPage('project')" style="width:100%;margin-top:8px;background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.28);color:var(--blue);border-radius:10px;padding:10px 12px;font-size:12px;font-weight:800;cursor:pointer">
          ${shiftPendingCount} заявк${shiftPendingCount===1?"а":"и"} на смены: открыть вкладку "Смены"
        </button>`:""}
    </div>

    <button class="adm-wiki" onclick="goPage('wiki')" style="width:100%;display:flex;align-items:center;gap:12px;background:var(--sec);border:1px solid var(--wa-80);border-radius:14px;padding:16px;cursor:pointer;text-align:left;color:var(--text);margin-bottom:10px">
      <span style="font-size:24px">📚</span>
      <div style="flex:1">
        <div style="font-weight:600;font-size:15px">Обучение и вики</div>
        <div style="font-size:12px;color:var(--hint);margin-top:2px">Скрипты, гайды, онбординг</div>
      </div>
      <span style="color:var(--hint);font-size:18px">›</span>
    </div>`;
  if(window.OfUiDesign && typeof OfUiDesign.mountSettings==="function") OfUiDesign.mountSettings(document.getElementById(targetId));
  schedulePersist();
}

/* Requisites admin UI: see RequisitesAdminView.js (showPaymentRequisitesSheet, renderRequisitesAdmin). */
function _reqGroupMatchFieldsHtml(bucket, g){
  return "";
}
function _refreshReqAdminView(groupId=""){
  const gid = String(groupId || "");
  if(gid && typeof openReqGroupDetailSubpage === "function" && typeof _findReqGroupInTree === "function" && _findReqGroupInTree(gid)){
    openReqGroupDetailSubpage(gid, true);
    return;
  }
  renderRequisitesAdmin();
}
function _closeReqAdminSheet(groupId=""){
  closeSheet();
  _refreshReqAdminView(groupId);
}
function _reqAdminGroupPathLabel(groupId, fallback="-"){
  if(typeof _reqGroupPath === "function"){
    const path = _reqGroupPath(groupId);
    if(path && path.length) return path.join(" → ");
  }
  return fallback;
}
function showEditReqGroupSheet(id="", bucket="", parentId=""){
  if(id && typeof _findReqGroupInTree === "function" && typeof isProtectedReqGroup === "function"){
    const current = _findReqGroupInTree(id);
    if(isProtectedReqGroup(current, id)){
      toast("Системный тип PayPal / Карта нельзя изменять.");
      return;
    }
  }
  if(!id && parentId && typeof _findReqGroupInTree === "function" && typeof isProtectedReqGroup === "function"){
    const parent = _findReqGroupInTree(parentId);
    if(isProtectedReqGroup(parent, parentId)){
      toast("В PayPal / Карта нельзя добавлять подтипы.");
      return;
    }
  }
  const b = bucket || REQ_ADMIN_BUCKET;
  const groups = PAYMENT_REQUISITES_TREE.buckets || [];
  const found = id ? (function find(nodes){
    for(const n of nodes||[]){
      if(String(n.id)===String(id)) return n;
      const c = find(n.children);
      if(c) return c;
    }
    return null;
  })(groups.flatMap(x=>x.groups)) : null;
  const g = found || { name:"", match_kind:"", match_value:"", is_active:true };
  const returnGroupId = id || parentId || "";
  showSheet(`<h3>${id?"Изменить тип":"Добавить тип"}</h3>
    <div style="font-size:11px;color:var(--hint);margin-bottom:10px">Раздел: <b>${escapeHtml((REQ_BUCKET_TABS.find(x=>x[0]===b)||["",b])[1])}</b>${parentId?` · внутри <b>${escapeHtml(_reqAdminGroupPathLabel(parentId))}</b>`:""}</div>
    <div class="field"><label>Название типа</label><input id="req-grp-name" value="${escapeHtml(g.name||"")}" placeholder="PayPal / USDT / Основной"></div>
    <button class="sheetbtn" onclick="saveReqGroup('${escapeHtml(id)}','${escapeHtml(b)}','${escapeHtml(parentId)}')">Сохранить</button>
    <button class="sheetbtn cancel" onclick="_closeReqAdminSheet('${escapeHtml(returnGroupId)}')">Назад</button>`);
}
async function saveReqGroup(id="", bucket="", parentId=""){
  if(id && typeof _findReqGroupInTree === "function" && typeof isProtectedReqGroup === "function"){
    const current = _findReqGroupInTree(id);
    if(isProtectedReqGroup(current, id)){
      toast("Системный тип PayPal / Карта нельзя изменять.");
      return;
    }
  }
  if(!id && parentId && typeof _findReqGroupInTree === "function" && typeof isProtectedReqGroup === "function"){
    const parent = _findReqGroupInTree(parentId);
    if(isProtectedReqGroup(parent, parentId)){
      toast("В PayPal / Карта нельзя добавлять подтипы.");
      return;
    }
  }
  const name = document.getElementById("req-grp-name")?.value?.trim() || "";
  if(!name){ toast("Введите название типа"); return; }
  const payload = { name, sort_order: 100 };
  if(!id){
    payload.bucket = bucket || REQ_ADMIN_BUCKET;
    if(parentId) payload.parent_id = parentId;
  }
  const cryptoBucket = (payload.bucket || bucket || REQ_ADMIN_BUCKET) === "crypto";
  if(cryptoBucket){
    payload.match_kind = "crypto_network";
    payload.match_value = name;
  }
  try{
    const r = await RequisiteApi.saveGroup(id, payload);
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status)); return; }
    await loadPaymentRequisites(REQ_SHOW_INACTIVE);
    closeSheet();
    toast("Тип сохранён ✓");
    _refreshReqAdminView(id || parentId || d.group?.id || "");
  }catch(e){ toast("Ошибка соединения"); }
}
async function deleteReqGroup(id){
  const g = typeof _findReqGroupInTree === "function" ? _findReqGroupInTree(id) : null;
  if(typeof isProtectedReqGroup === "function" && isProtectedReqGroup(g, id)){
    toast("Системный тип PayPal / Карта нельзя удалить.");
    return;
  }
  const parentId = typeof _reqGroupParentId === "function" ? _reqGroupParentId(id) : "";
  const reqs = (g?.requisites||[]).filter(r=>r.is_active).length || 0;
  const kids = (g?.children||[]).filter(c=>c.is_active!==false).length || 0;
  const total = reqs + kids;
  let cascade = false;
  if(total > 0){
    cascade = confirm(`Удалить тип «${g?.name||""}» и всё внутри (${reqs} кошельков${kids?`, ${kids} подтипов`:""})?`);
    if(!cascade) return;
  } else if(!confirm("Удалить тип?")) return;
  try{
    const r = await RequisiteApi.removeGroup(id, { cascade });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){
      if(d.error === "group_has_active_children" && !cascade){
        toast(reqAdminErrorText(d.error, d, r.status));
        return;
      }
      toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status));
      return;
    }
    await loadPaymentRequisites(REQ_SHOW_INACTIVE);
    REQ_ADMIN_SELECTED_GROUP = "";
    toast("Тип удалён ✓");
    _refreshReqAdminView(parentId);
  }catch(e){ toast("Ошибка соединения"); }
}
function showEditPaymentRequisiteSheet(id="", groupId=""){
  const r = PAYMENT_REQUISITES.find(x=>String(x.id)===String(id)) || {title:"",value:"",note:"",group_id:groupId};
  const gid = groupId || r.group_id || "";
  const grpPath = (r.group_path || []).join(" → ") || _reqAdminGroupPathLabel(gid);
  showSheet(`<h3>${id?"Изменить":"Добавить"} реквизит</h3>
    ${gid?`<div style="font-size:11px;color:var(--hint);margin-bottom:10px">Группа: <b>${escapeHtml(grpPath||"-")}</b></div>`:"<div style='color:var(--red);font-size:12px;margin-bottom:8px'>Выберите группу из дерева</div>"}
    <input type="hidden" id="req-group-id" value="${escapeHtml(gid)}">
    <div class="field"><label>Название</label><input id="req-title" value="${escapeHtml(r.title||"")}" placeholder="Основной / Резервный"></div>
    <div class="field"><label>Адрес / почта / карта</label><input id="req-value" value="${escapeHtml(r.value||"")}" placeholder="Реквизит"></div>
    <div class="field"><label>Заметка</label><input id="req-note" value="${escapeHtml(r.note||"")}" placeholder="Необязательно"></div>
    <button class="sheetbtn" onclick="savePaymentRequisite('${escapeHtml(id)}')">Сохранить</button>
    <button class="sheetbtn cancel" onclick="_closeReqAdminSheet('${escapeHtml(gid)}')">Назад</button>`);
}
async function savePaymentRequisite(id=""){
  const group_id = document.getElementById("req-group-id")?.value?.trim() || "";
  if(!group_id){ toast("Выберите группу для реквизита"); return; }
  const group = typeof _findReqGroupInTree === "function" ? _findReqGroupInTree(group_id) : null;
  const current = PAYMENT_REQUISITES.find(x=>String(x.id)===String(id)) || {};
  const matchKind = String(group?.match_kind || current.match_kind || "").trim();
  const matchValue = String(group?.match_value || current.match_value || group?.name || "").trim();
  const payload={
    group_id,
    title:document.getElementById("req-title")?.value?.trim()||"",
    value:document.getElementById("req-value")?.value?.trim()||"",
    note:document.getElementById("req-note")?.value?.trim()||"",
  };
  if(matchKind==="paypal"){
    payload.payment_type = "paypal";
  }else if(matchKind==="card"){
    payload.payment_type = "card";
  }else{
    payload.payment_type = current.payment_type || "crypto";
    payload.network = current.network || matchValue || group?.name || "Crypto";
  }
  if(!payload.value){ toast("Введите реквизит"); return; }
  try{
    const r=await RequisiteApi.save(id, payload);
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status)); return; }
    await loadPaymentRequisites(REQ_SHOW_INACTIVE);
    closeSheet();
    toast("Реквизит сохранён ✓");
    _refreshReqAdminView(group_id);
  }catch(e){ toast("Ошибка соединения"); }
}
async function deletePaymentRequisite(id){
  if(!confirm("Удалить кошелёк?")) return;
  const current = PAYMENT_REQUISITES.find(x=>String(x.id)===String(id)) || {};
  const groupId = current.group_id || "";
  try{
    const r=await RequisiteApi.remove(id);
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+reqAdminErrorText(d.error, d, r.status)); return; }
    await loadPaymentRequisites(REQ_SHOW_INACTIVE);
    toast("Кошелёк удалён ✓");
    _refreshReqAdminView(groupId);
  }catch(e){ toast("Ошибка соединения"); }
}

const ADMIN_JOURNAL_KIND_OPTIONS = [
  ["all","Все"],
  ["standard","OnlyFans"],
  ["alt","Crypto"],
  ["kpi","KPI"],
  ["late","Долеты"],
  ["split","Разделение"],
  ["cancel","Отмены"],
];
function _adminJournalKindLabel(kind){
  return (ADMIN_JOURNAL_KIND_OPTIONS.find(x=>x[0]===kind)||ADMIN_JOURNAL_KIND_OPTIONS[0])[1];
}

function _parseIncomeNote(note){
  const raw = String(note||"").trim();
  let ofLink = "";
  let tgLink = "";
  let paypalSender = "";
  let cardComment = "";
  const extra = [];
  if(!raw) return { ofLink, tgLink, paypalSender, cardComment, raw, extraRaw:"" };
  raw.split(/\s*\|\s*/).forEach(part=>{
    const p = String(part||"").trim();
    if(!p) return;
    if(/^OF:/i.test(p)){ ofLink = p.replace(/^OF:/i,"").trim(); return; }
    if(/^TG:/i.test(p)){ tgLink = p.replace(/^TG:/i,"").trim(); return; }
    if(/^paypal_recipient:/i.test(p)){ return; }
    if(/^paypal_sender:/i.test(p)){ paypalSender = p.replace(/^paypal_sender:/i,"").trim(); return; }
    if(/^card_comment:/i.test(p)){ cardComment = p.replace(/^card_comment:/i,"").trim(); return; }
    if(/^comment:/i.test(p)){ cardComment = p.replace(/^comment:/i,"").trim(); return; }
    extra.push(p);
  });
  return { ofLink, tgLink, paypalSender, cardComment, raw, extraRaw:extra.join(" | ") };
}

function renderIncomeNoteDetails(note, opts={}){
  const n = typeof note === "object" && note ? note : _parseIncomeNote(note || "");
  const rows = [];
  if(n.paypalSender) rows.push(["Имя отправителя", n.paypalSender]);
  if(n.cardComment) rows.push(["Комментарий", n.cardComment]);
  if(n.ofLink) rows.push(["OnlyFans", n.ofLink]);
  if(n.tgLink) rows.push(["Telegram", n.tgLink]);
  const req = opts.requisite || n.requisite || null;
  if(req && (req.value || req.title || req.network) && opts.showRequisite !== false){
    const path = Array.isArray(req.group_path) && req.group_path.length ? req.group_path.join(" → ") + " · " : "";
    const title = req.title || req.network || req.payment_type || "Реквизит";
    const value = req.value ? `${path}${title}: ${req.value}` : `${path}${title}`;
    rows.push(["Реквизит", value]);
  }
  if(n.extraRaw) rows.push(["Доп. инфо", n.extraRaw]);
  if(!rows.length) return "";
  const margin = opts.margin || "6px 0 0";
  const size = opts.size || "10px";
  return `<div style="display:grid;gap:5px;margin:${margin}">
    ${rows.map(([label,value])=>`<button type="button" onclick='copyToClipboard(${escapeHtml(jsArg(value))})' title="Скопировать" style="display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:3px 8px;width:100%;text-align:left;background:var(--wa-45);border:1px solid var(--wa-80);border-radius:9px;padding:7px 8px;color:var(--text);cursor:pointer">
      <span style="font-size:${size};font-weight:800;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;min-width:0">${escapeHtml(label)}</span>
      <span style="font-size:9px;color:var(--blue);font-weight:800;white-space:nowrap">копия</span>
      <span style="grid-column:1 / -1;font-size:${size};font-weight:700;line-height:1.25;overflow-wrap:anywhere;word-break:normal;min-width:0">${escapeHtml(value)}</span>
    </button>`).join("")}
  </div>`;
}

function renderAgencyGoalCard(){
  if(typeof ownerAgencyGoalV3 === "function") return ownerAgencyGoalV3();
  if(!AGENCY_GOAL && !AGENCY_GOAL_CAN_EDIT) return "";
  const g = AGENCY_GOAL || {};
  const goal = Number(g.goal_amount || 0);
  const total = Number(g.total || 0);
  if(goal <= 0 && !AGENCY_GOAL_CAN_EDIT) return "";
  const pctRaw = goal > 0 ? Math.round(total / goal * 100) : 0;
  const pct = Math.max(0, Math.min(100, pctRaw));
  const filled = Math.max(0, Math.min(10, Math.round(pct / 10)));
  const done = goal > 0 && total >= goal;
  const canFix = !!g.can_fix;
  const finishLabel = g.reached ? "Завершить достигнутую цель" : "Завершить истекшую цель";
  const finishBtn = canFix && AGENCY_GOAL_CAN_EDIT
    ? `<button onclick="fixAgencyGoal()" style="margin-top:9px;width:100%;background:linear-gradient(90deg,#16a34a,#22c55e);border:none;color:#fff;font-size:12px;font-weight:900;padding:9px 10px;border-radius:10px;cursor:pointer">${finishLabel}</button>`
    : "";
  const segments = Array.from({length:10},(_,i)=>`<span style="height:7px;border-radius:999px;background:${i<filled?(done?"linear-gradient(90deg,#22c55e,#86efac)":"linear-gradient(90deg,#f59e0b,#fbbf24)"):(window.OfUiDesign?OfUiDesign.ink(.09):"rgba(255,255,255,.09)")};box-shadow:${i<filled?"0 0 10px rgba(245,158,11,.25)":"none"}"></span>`).join("");
  const editBtn = AGENCY_GOAL_CAN_EDIT
    ? `<button onclick="showAgencyGoalHistorySheet()" style="background:var(--wa-60);border:1px solid var(--wa-140);color:var(--hint);font-size:11px;font-weight:900;padding:5px 8px;border-radius:9px;cursor:pointer">История</button>
       <button onclick="showAgencyGoalEditSheet()" style="background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.35);color:var(--c-fbbf24,#fbbf24);font-size:11px;font-weight:900;padding:5px 9px;border-radius:9px;cursor:pointer">Изменить</button>`
    : "";
  return `<div style="background:${done?"rgba(34,197,94,.10)":"rgba(245,158,11,.08)"};border:1px solid ${done?"rgba(34,197,94,.28)":"rgba(245,158,11,.30)"};border-radius:14px;padding:12px 13px;margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:9px">
      <div style="font-size:13px;font-weight:900;color:${done?"var(--green)":(window.OfUiDesign?OfUiDesign.accent("#fbbf24"):"#fbbf24")}">⚡ Цель агентства</div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">${editBtn}</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:stretch;margin-bottom:9px">
      <div style="background:var(--wa-55);border:1px solid var(--wa-90);border-radius:11px;padding:8px 9px">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;font-weight:900;margin-bottom:3px">Внесено</div>
        <div style="font-size:20px;line-height:1;font-weight:950">${fmtMoneyByRole(total, "earned", total, goal)}</div>
      </div>
      <div style="background:rgba(245,158,11,.09);border:1px solid rgba(245,158,11,.22);border-radius:11px;padding:8px 9px">
        <div style="font-size:9px;color:var(--c-fbbf24,#fbbf24);text-transform:uppercase;font-weight:900;margin-bottom:3px">Цель</div>
        <div style="font-size:20px;line-height:1;font-weight:950;color:var(--gold)">${fmtA(goal)}</div>
      </div>
      <div style="min-width:58px;display:flex;align-items:center;justify-content:center;background:var(--wa-45);border:1px solid var(--wa-80);border-radius:11px;color:${done?"var(--green)":"var(--gold)"};font-size:18px;font-weight:950">${pctRaw}%</div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(10,1fr);gap:4px;margin-bottom:8px">${segments}</div>
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:11px;color:var(--hint)">
      <span>${fmtAgencyGoalDate(g.date_from)} - ${fmtAgencyGoalDate(g.date_to)}</span>
      <span>${done?"цель достигнута":goal>0?`Осталось ${Number(g.days_left||0)} дн.`:"цель не задана"}</span>
    </div>
    ${finishBtn}
  </div>`;
}

function showAgencyGoalEditSheet(){
  if(!AGENCY_GOAL_CAN_EDIT){ toast("Нет доступа"); return; }
  const g = AGENCY_GOAL || {};
  if(!S.agencyGoalEditDraft || S.agencyGoalEditDraft._goalKey !== `${g.goal_amount}|${g.first_half_goal_amount}|${g.date_from}|${g.date_to}`){
    S.agencyGoalEditDraft = {
      _goalKey: `${g.goal_amount}|${g.first_half_goal_amount}|${g.date_from}|${g.date_to}`,
      photoUrl: String(g.photo_url || ""),
    };
  }
  const draftPhoto = S.agencyGoalEditDraft.photoUrl;
  const photoPreview = typeof agencyGoalEditPhotoPreviewHtml === "function"
    ? agencyGoalEditPhotoPreviewHtml(draftPhoto)
    : (draftPhoto ? `<img src="${draftPhoto}" style="width:52px;height:52px;border-radius:12px;object-fit:cover">` : `<div class="avatar agency-goal-avatar" style="width:52px;height:52px">⚡</div>`);
  showSheet(`<h3>Цель агентства</h3>
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
      <div id="agency-goal-edit-photo-preview">${photoPreview}</div>
      <div style="display:flex;flex-direction:column;gap:6px">
        <button type="button" class="btn dark" onclick="pickAgencyGoalPhoto()">Выбрать фото</button>
        <button type="button" id="agency-goal-edit-photo-remove" class="btn dark" onclick="clearAgencyGoalEditPhoto()" style="${draftPhoto ? "" : "display:none"}">Убрать фото</button>
      </div>
    </div>
    <input type="file" id="agency-goal-edit-photo-input" accept="image/*" style="display:none" onchange="onAgencyGoalPhotoPicked(event)">
    <div class="field"><label>1–15</label><input id="agency-goal-first-half" type="number" min="0" step="1" value="${Math.round(Number(g.first_half_goal_amount || 0))}"></div>
    <div class="field"><label>16–31</label><input id="agency-goal-amount" type="number" min="0" step="1" value="${Math.round(Number(g.goal_amount||0))}"></div>
    <div class="field"><label>Начало периода</label><input id="agency-goal-from" type="date" value="${g.date_from || toIsoDate(new Date())}"></div>
    <div class="field"><label>Конец периода</label><input id="agency-goal-to" type="date" value="${g.date_to || toIsoDate(new Date())}"></div>
    <button class="sheetbtn" onclick="saveAgencyGoal()">Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

async function saveAgencyGoal(){
  const amount = parseFloat(document.getElementById("agency-goal-amount")?.value || "0") || 0;
  const firstHalfAmount = parseFloat(document.getElementById("agency-goal-first-half")?.value || "0") || 0;
  const dateFrom = (document.getElementById("agency-goal-from")?.value || "").trim();
  const dateTo = (document.getElementById("agency-goal-to")?.value || "").trim();
  if(amount < 0 || firstHalfAmount < 0){ toast("Сумма не может быть меньше 0"); return; }
  if(!dateFrom || !dateTo){ toast("Укажите даты"); return; }
  try{
    const r = await GoalApi.saveAgencyGoal({
      goal_amount:amount,
      first_half_goal_amount:firstHalfAmount,
      date_from:dateFrom,
      date_to:dateTo,
      photo_url: String((S.agencyGoalEditDraft && "photoUrl" in S.agencyGoalEditDraft)
        ? (S.agencyGoalEditDraft.photoUrl || "")
        : ((AGENCY_GOAL || {}).photo_url || "")),
    });
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не сохранено")); return; }
    S.agencyGoalEditDraft = null;
    await loadAgencyGoal();
    closeSheet();
    renderStats();
    toast("Цель агентства сохранена");
  }catch(e){ toast("Ошибка соединения"); }
}

async function fixAgencyGoal(){
  if(!AGENCY_GOAL_CAN_EDIT){ toast("Нет доступа"); return; }
  try{
    const r = await GoalApi.fixAgencyGoal();
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не зафиксировано")); return; }
    await loadAgencyGoal();
    renderStats();
    toast("Цель агентства завершена");
  }catch(e){ toast("Ошибка соединения"); }
}

async function showAgencyGoalHistorySheet(){
  if(!AGENCY_GOAL_CAN_EDIT){ toast("Нет доступа"); return; }
  let items=[];
  try{
    const r = await GoalApi.agencyHistory();
    const d = await r.json().catch(()=>({}));
    if(r.ok && d.ok) items=d.items||[];
  }catch(e){}
  const rows = items.length ? items.map((x,idx)=>{
    const total=Number(x.agency_total||0);
    const goal=Number(x.goal_amount||0);
    const pct=Number(x.agency_pct||0);
    const teams=Array.isArray(x.teams)?x.teams:[];
    const teamRows=teams.map((t)=>{
      const teamTotal=Number(t.team_total||0), teamGoal=Number(t.goal_amount||0);
      const teamColor=teamTotal>=teamGoal?"var(--green)":"var(--gold)";
      const coverage=Array.isArray(t.covered_periods)?t.covered_periods:[];
      const coverageLabel=coverage.includes("full_month")?"полный месяц":coverage.length===2?"1–15 + 16–конец":coverage.includes("first_half")?"только 1–15":coverage.includes("second_half")?"только 16–конец":"период";
      return `<div class="agency-history-team"><div class="agency-history-team-head"><span><b>${escapeHtml(t.team_name||"Команда")}</b><small>${escapeHtml(coverageLabel)} · ${escapeHtml(String(t.date_from||""))} - ${escapeHtml(String(t.date_to||""))}</small></span><strong style="color:${teamColor}">${fmtA(teamTotal)} / ${fmtA(teamGoal)}</strong></div><div class="agency-history-team-meta">OnlyFans ${fmtA(t.standard_amount||0)} · Crypto ${fmtA(t.alt_amount||0)} · KPI ${Number(t.kpi_count||0)}</div></div>`;
    }).join("");
    const unplanned=Array.isArray(x.unplanned_goals)?x.unplanned_goals:[];
    const unplannedRows=unplanned.map((t)=>`<div class="agency-history-team agency-history-team--no-goal"><div class="agency-history-team-head"><span><b>${escapeHtml(t.team_name||"Команда")}</b><small>${escapeHtml(String(t.date_from||""))} - ${escapeHtml(String(t.date_to||""))} · завершено без заданной цели</small></span><strong>${fmtA(Number(t.team_total||0))}</strong></div><div class="agency-history-team-meta">Цель не была задана · OnlyFans ${fmtA(t.standard_amount||0)} · Crypto ${fmtA(t.alt_amount||0)} · KPI ${Number(t.kpi_count||0)}</div></div>`).join("");
    const details=(teamRows||unplannedRows)?`${teamRows}${unplannedRows}`:`<div class="agency-history-muted">Командные цели за этот период ещё не зафиксированы</div>`;
    const fixedAt=fmtDT(x.fixed_at);
    const unallocated=Number(x.unallocated_amount||0);
    const reconciliation=unallocated>0?`<div class="agency-history-reconcile">Без завершённой командной цели: ${fmtA(unallocated)}</div>`:"";
    return `<div class="agency-history-card">
      <button type="button" class="agency-history-toggle" aria-expanded="false" aria-controls="agency-history-detail-${idx}" onclick="toggleAgencyGoalHistoryCard(this,'agency-history-detail-${idx}')">
        <span><b>${fmtAgencyGoalDate(x.date_from)} - ${fmtAgencyGoalDate(x.date_to)}</b><small>Завершено: ${escapeHtml(fixedAt)}</small></span><strong>${pct}%</strong><i>▾</i>
      </button>
      <div class="agency-history-summary">
        <div><small>Факт</small><b>${fmtMoneyByRole(total, "earned", total, goal)}</b></div>
        <div><small>Цель</small><b>${fmtA(goal)}</b></div>
      </div>
      <div id="agency-history-detail-${idx}" class="agency-history-detail" hidden>
        <div class="agency-history-detail-title">Команды</div>${details}${reconciliation}
      </div>
    </div>`;
  }).join("") : `<div style="font-size:12px;color:var(--hint);padding:10px 0">Истории пока нет</div>`;
  openJournalSubpage("agency-goal-history", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900">История целей агентства</div>
    </div>
    <div class="journal-list">${rows}</div>
  </div>`);
}

function toggleAgencyGoalHistoryCard(button, detailId){
  const detail=document.getElementById(detailId);
  if(!detail) return;
  const expanded=button.getAttribute("aria-expanded")==="true";
  button.setAttribute("aria-expanded",expanded?"false":"true");
  detail.hidden=expanded;
}

function _adminJournalRange(){
  const mode = S.adminJournalMode || "day";
  const today = parseIsoDate(__TODAY_ISO) || new Date();
  const anchor = parseIsoDate(S.adminJournalAnchor || __TODAY_ISO) || today;
  if(mode==="day"){
    return { from:_startOfDay(anchor), to:_endOfDay(anchor), label:anchor.toLocaleDateString("ru-RU",{day:"2-digit",month:"long",year:"numeric"}) };
  }
  if(mode==="week"){
    const to = _endOfDay(anchor);
    const from = _startOfDay(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate()-6));
    return { from, to, label:`${from.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"})} - ${to.toLocaleDateString("ru-RU",{day:"2-digit",month:"short",year:"numeric"})}` };
  }
  if(mode==="month"){
    const from = _startOfDay(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
    const monthEnd = new Date(anchor.getFullYear(), anchor.getMonth()+1, 0);
    const to = _endOfDay(monthEnd > today ? today : monthEnd);
    return { from, to, label:anchor.toLocaleDateString("ru-RU",{month:"long",year:"numeric"}) };
  }
  if(mode==="range"){
    const a = parseIsoDate(S.adminJournalRangeFrom || "");
    const b = parseIsoDate(S.adminJournalRangeTo || S.adminJournalRangeFrom || "");
    if(!a || !b){
      return { from:_startOfDay(today), to:_endOfDay(today), label:today.toLocaleDateString("ru-RU",{day:"2-digit",month:"long",year:"numeric"}) };
    }
    const from = a<=b ? _startOfDay(a) : _startOfDay(b);
    const to = a<=b ? _endOfDay(b) : _endOfDay(a);
    return { from, to, label:`${from.toLocaleDateString("ru-RU")} - ${to.toLocaleDateString("ru-RU")}` };
  }
  return { from:null, to:_endOfDay(today), label:"Все время" };
}

function _adminJournalCanGoNext(){
  const mode = S.adminJournalMode || "day";
  if(mode==="range") return false;
  const today = parseIsoDate(__TODAY_ISO) || new Date();
  const anchor = parseIsoDate(S.adminJournalAnchor || __TODAY_ISO) || today;
  if(mode==="day") return anchor < _startOfDay(today);
  if(mode==="week") return anchor < _startOfDay(today);
  if(mode==="month"){
    return (anchor.getFullYear() < today.getFullYear()) || (anchor.getFullYear()===today.getFullYear() && anchor.getMonth() < today.getMonth());
  }
  return false;
}

function _adminJournalStep(delta){
  const mode = S.adminJournalMode || "day";
  if(mode==="range") return;
  const today = parseIsoDate(__TODAY_ISO) || new Date();
  const anchor = parseIsoDate(S.adminJournalAnchor || __TODAY_ISO) || today;
  let next = new Date(anchor);
  if(mode==="day") next.setDate(next.getDate() + delta);
  else if(mode==="week") next.setDate(next.getDate() + (delta * 7));
  else if(mode==="month") next.setMonth(next.getMonth() + delta);
  const todayStart = _startOfDay(today);
  if(next > todayStart) next = todayStart;
  S.adminJournalAnchor = toIsoDate(next);
  resetAmountSortDir("adminJournal");
  renderAdminJournal();
}

function _adminJournalModeButtonLabel(){
  const m = S.adminJournalMode || "day";
  if(m==="day") return "Неделя";
  if(m==="week") return "Месяц";
  return "День";
}

function _adminJournalToggleMode(){
  const m = S.adminJournalMode || "day";
  if(m==="day") S.adminJournalMode = "week";
  else if(m==="week") S.adminJournalMode = "month";
  else S.adminJournalMode = "day";
  S.adminJournalRangeFrom = "";
  S.adminJournalRangeTo = "";
  resetAmountSortDir("adminJournal");
  renderAdminJournal();
}

function _adminJournalSetMode(mode){
  S.adminJournalMode = ["day","week","month"].includes(mode) ? mode : "day";
  S.adminJournalRangeFrom = "";
  S.adminJournalRangeTo = "";
  resetAmountSortDir("adminJournal");
  renderAdminJournal();
}

function _adminJournalModeButtonsHtml(){
  const cur = S.adminJournalMode || "day";
  const labels = [["day","День"],["week","Неделя"],["month","Месяц"]];
  return `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px">
    ${labels.map(([id,label])=>`<button onclick="_adminJournalSetMode('${id}')" style="background:${cur===id?"rgba(37,99,235,.2)":(window.OfUiDesign?OfUiDesign.ink(.06):"rgba(255,255,255,.06)")};border:1px solid ${cur===id?"rgba(37,99,235,.4)":(window.OfUiDesign?OfUiDesign.ink(.14):"rgba(255,255,255,.14)")};color:${cur===id?"var(--blue)":"var(--text)"};font-size:10px;font-weight:900;padding:8px 6px;border-radius:10px;cursor:pointer">${label}</button>`).join("")}
  </div>`;
}

function _adminJournalMarkedDaySet(kind, y, m){
  return new Set();
}

function _adminJournalPickCalendarDate(iso){
  if(!S.adminJournalRangeFrom || (S.adminJournalRangeFrom && S.adminJournalRangeTo)){
    S.adminJournalRangeFrom = iso;
    S.adminJournalRangeTo = "";
  }else{
    if(iso < S.adminJournalRangeFrom){
      S.adminJournalRangeTo = S.adminJournalRangeFrom;
      S.adminJournalRangeFrom = iso;
    }else{
      S.adminJournalRangeTo = iso;
    }
  }
  showAdminJournalCalendar();
}

function showAdminJournalCalendar(){
  const kind = S.adminJournalKind || "kpi";
  const y = S.adminJournalCalYear;
  const m = S.adminJournalCalMonth;
  const firstDow = (new Date(y,m,1).getDay()+6)%7;
  const daysInMon = new Date(y,m+1,0).getDate();
  const marks = _adminJournalMarkedDaySet(kind, y, m);
  const wk = ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  let cells = "";
  for(let i=0;i<firstDow;i++) cells += `<div style="aspect-ratio:1"></div>`;
  for(let d=1; d<=daysInMon; d++){
    const iso = `${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
    const inRange = S.adminJournalRangeFrom && (
      (!S.adminJournalRangeTo && iso===S.adminJournalRangeFrom) ||
      (S.adminJournalRangeTo && iso>=S.adminJournalRangeFrom && iso<=S.adminJournalRangeTo)
    );
    const hasMark = marks.has(d);
    cells += `<button onclick="_adminJournalPickCalendarDate('${iso}')" style="position:relative;aspect-ratio:1;border-radius:10px;border:1px solid ${inRange?'rgba(59,130,246,.45)':(window.OfUiDesign?OfUiDesign.ink(.08):'rgba(255,255,255,.08)')};background:${inRange?'rgba(37,99,235,.18)':(window.OfUiDesign?OfUiDesign.ink(.04):'rgba(255,255,255,.04)')};color:${inRange?'#93c5fd':'var(--text)'};font-size:12px;font-weight:700;cursor:pointer">
      ${d}
      ${hasMark?`<span style="position:absolute;left:50%;bottom:5px;transform:translateX(-50%);width:6px;height:6px;border-radius:50%;background:#22c55e;box-shadow:0 0 6px rgba(34,197,94,.55)"></span>`:""}
    </button>`;
  }
  showSheet(`<h3>Календарь: ${_adminJournalKindLabel(kind)}</h3>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
      <button class="sheetbtn" style="max-width:56px;padding:8px 0" onclick="S.adminJournalCalMonth--;if(S.adminJournalCalMonth<0){S.adminJournalCalMonth=11;S.adminJournalCalYear--;}showAdminJournalCalendar()">‹</button>
      <div style="font-size:13px;font-weight:800">${new Date(y,m,1).toLocaleDateString("ru-RU",{month:"long",year:"numeric"})}</div>
      <button class="sheetbtn" style="max-width:56px;padding:8px 0" onclick="S.adminJournalCalMonth++;if(S.adminJournalCalMonth>11){S.adminJournalCalMonth=0;S.adminJournalCalYear++;}showAdminJournalCalendar()">›</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:6px">${wk.map(w=>`<div style="text-align:center;font-size:10px;color:var(--hint);font-weight:700">${w}</div>`).join("")}</div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${cells}</div>
    <div style="font-size:11px;color:var(--hint);margin-top:10px">Выберите период от/до.</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
      <button class="sheetbtn" onclick="S.adminJournalMode='day';S.adminJournalAnchor=S.adminJournalRangeFrom||S.adminJournalAnchor;resetAmountSortDir('adminJournal');closeSheet();renderAdminJournal()">Открыть день</button>
      <button class="sheetbtn" onclick="S.adminJournalMode='range';resetAmountSortDir('adminJournal');closeSheet();renderAdminJournal()">Применить период</button>
    </div>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

function _ensureAdminJournalFilters(){
  const J = window.JournalFilterSheets;
  if(!J) return { types: new Set(), models: new Set(), operators: new Set(), requisites: new Set(), kpiSubtypes: new Set() };
  if(!S.adminJournalFilters) S.adminJournalFilters = J.createJournalFilterState();
  if(!S.adminJournalFilters.kpiSubtypes) S.adminJournalFilters.kpiSubtypes = new Set();
  return S.adminJournalFilters;
}

function _adminJournalFilterIncludesCrypto(state){
  return !!(state && state.types && state.types.has("alt"));
}

function _adminJournalFilterIncludesKpi(state){
  return !!(state && state.types && state.types.has("kpi"));
}

// Spec item 14: same-named requisites (six "TG Wallet") get their wallet: "TG Wallet: Женя @janeswettt",
// long addresses shortened "USDT TRC20: TAc...o9h" — for every requisite (Vlad, 2026-12-11).
function _journalRequisiteTitle(req){
  return String(req?.title || req?.network || req?.value || "Реквизит").trim() || "Реквизит";
}
function _journalRequisiteWithWallet(req){
  const title = _journalRequisiteTitle(req);
  let value = String(req?.value || "").trim();
  if(!value || value === title) return title;
  if(!/\s/.test(value) && value.length > 14) value = `${value.slice(0, 3)}...${value.slice(-3)}`;
  return `${title}: ${value}`;
}

function buildAdminJournalRequisiteOptions(allRows){
  const reqs = new Map();
  (typeof PAYMENT_REQUISITES !== "undefined" ? PAYMENT_REQUISITES : []).forEach((r)=>{
    const id = String(r.id || "").trim();
    if(id) reqs.set(id, r);
  });
  (allRows || []).forEach((row)=>{
    const req = row && row.requisite;
    const id = req && req.id ? String(req.id).trim() : "";
    if(id && !reqs.has(id)) reqs.set(id, req);
  });
  return [...reqs.entries()].map(([id, r])=>{
    // Vlad's comment on item 14: the wallet (first...last 3) is shown for every requisite, not only TG Wallet / USDT.
    return [id, _journalRequisiteWithWallet(r)];
  }).sort((a, b)=>a[1].localeCompare(b[1], "ru"));
}

function buildAdminJournalKpiSubtypeOptions(allRows){
  const map = new Map();
  const aliases = new Map();
  const add = (id, label) => {
    const key = String(id || "").trim();
    if(!key) return;
    const title = String(label || key).trim() || key;
    const normalized = title.toLocaleLowerCase("ru");
    const existing = aliases.get(normalized);
    if(existing){
      aliases.set(key.toLocaleLowerCase("ru"), existing);
      return;
    }
    if(map.has(key)) return;
    map.set(key, title);
    aliases.set(normalized, key);
  };
  const catalog = [];
  if(typeof KPI_SUBTYPES !== "undefined" && Array.isArray(KPI_SUBTYPES)){
    catalog.push(...KPI_SUBTYPES);
  }
  const vmRows = window.MiniAppStore?.getScreenVm?.("income")?.kpi_subtypes;
  if(Array.isArray(vmRows)) catalog.push(...vmRows);
  catalog.forEach((s)=>{
    if(!s || s.is_active === false) return;
    const id = String(s.label || s.external_id || s.id || "").trim();
    add(id, s.label || id);
    if(s.external_id) aliases.set(String(s.external_id).trim().toLocaleLowerCase("ru"), id);
  });
  const typeOf = window.JournalFilterSheets?.journalEntryBaseType;
  (allRows || []).forEach((row)=>{
    const isKpi = typeOf ? typeOf(row) === "kpi" : (row.kind === "kpi_info" || row.typeId === "kpi");
    if(!isKpi) return;
    const id = String(row.subtypeId || row.subtype || "").trim();
    const label = String(row.subtype || row.subtypeId || "").trim();
    const canonical = aliases.get(label.toLocaleLowerCase("ru")) || id;
    add(canonical, label || canonical);
  });
  return [...map.entries()].sort((a, b)=>a[1].localeCompare(b[1], "ru"));
}

function _syncAdminJournalFilterState(){
  const state = _ensureAdminJournalFilters();
  if(S.adminJournalKind && S.adminJournalKind !== "all" && !state.types.size){
    state.types.add(String(S.adminJournalKind));
  }
  if(S.adminJournalOperatorFilter && !state.operators.size){
    state.operators.add(String(S.adminJournalOperatorFilter));
  }
  if(S.adminJournalModelFilter && !state.models.size){
    state.models.add(String(S.adminJournalModelFilter));
  }
}

function _adminJournalSingleOperatorId(){
  const state = _ensureAdminJournalFilters();
  if(state.operators && state.operators.size === 1){
    return [...state.operators][0];
  }
  return S.adminJournalOperatorFilter || "";
}

function _mirrorAdminJournalFilterState(state){
  const types = state && state.types ? [...state.types] : [];
  S.adminJournalKind = types.length === 1 ? types[0] : "all";
  const ops = state && state.operators ? [...state.operators] : [];
  S.adminJournalOperatorFilter = ops.length === 1 ? ops[0] : "";
  const models = state && state.models ? [...state.models] : [];
  S.adminJournalModelFilter = models.length === 1 ? models[0] : "";
}

function _adminJournalTypeLabelMap(){
  // Spec item 2: one option per platform (OnlyFans, Fansly, ... from Управление → Реквизиты → Площадки).
  const shown = typeof platformsList === "function" ? platformsList() : [];
  const out = [];
  ADMIN_JOURNAL_KIND_OPTIONS.filter(x=>x[0]!=="all").forEach(([id,label])=>{
    if(id === "standard" && shown.length){
      out.push(["standard", shown[0].name]);
      shown.slice(1).forEach(p=>out.push([`platform:${p.name}`, p.name]));
    } else out.push([id,label]);
  });
  return Object.fromEntries(out);
}

function _resetAdminJournalFilters(){
  const J = window.JournalFilterSheets;
  if(J){
    J.closeJournalFilterPopover();
    S.adminJournalFilters = J.createJournalFilterState();
  }
  S.adminJournalVisibleCount = 60;
  resetAmountSortDir("adminJournal");
  _repaintAdminJournalFilters();
  _repaintAdminJournalList();
}

function _repaintAdminJournalFilters(){
  const filterBar=document.getElementById("admin-journal-filter-bar");
  if(filterBar) filterBar.innerHTML = _adminJournalFilterBarInnerHtml();
}

function _repaintAdminJournalList(){
  const J = window.JournalFilterSheets;
  const all = S.adminJournalAllRows || [];
  const batchSize = 60;
  const rowsRaw = J
    ? J.applyJournalFilters(all, _ensureAdminJournalFilters(), {
        typeOf: J.adminJournalTypeOf,
        modelOf: (r) => journalModelFilterKey(r),
        operatorOf: (r) => r.operatorId || "",
        requisiteOf: J.journalRowRequisiteId,
      })
    : all;
  const rows = sortByAmountDir(rowsRaw, (n) => Math.abs(Number(n.amt || 0)), "adminJournal");
  if(!S.adminJournalVisibleCount) S.adminJournalVisibleCount = batchSize;
  const visibleCount = Math.min(rows.length, Number(S.adminJournalVisibleCount || batchSize));
  const visibleRows = rows.slice(0, visibleCount);
  const countHint = rows.length !== all.length
    ? `<div style="font-size:11px;color:var(--hint);margin:0 0 8px">Показано ${visibleCount} из ${rows.length} (всего ${all.length})</div>`
    : (rows.length ? `<div style="font-size:11px;color:var(--hint);margin:0 0 8px">Показано ${visibleCount} из ${rows.length}</div>` : "");
  const moreHint = visibleCount < rows.length
    ? `<button type="button" onclick="S.adminJournalVisibleCount=Math.min((S.adminJournalAllRows||[]).length,(S.adminJournalVisibleCount||60)+60);_repaintAdminJournalList()" style="width:100%;background:var(--wa-40);border:1px dashed var(--wa-160);color:var(--blue);font-size:12px;font-weight:800;text-align:center;padding:11px 10px;border-radius:11px;cursor:pointer">Нажми чтобы загрузить ещё</button>`
    : "";
  const listHtml = rows.length ? countHint + visibleRows.map(n=>{
    const st=adminJournalCardStyle(n);
    const isShift=n.kind==="shift";
    const splitPrefix = n.kind==="split"
      ? `Разделение · ${fmtPay(n.halfAmount||n.amt||0)}${n.splitWithName?` · с ${n.splitWithName}`:""} · `
      : "";
    const detailsLine = isShift
      ? `Период ${n.shiftPeriodStart||"-"} - ${n.shiftPeriodEnd||"-"}${(n.shiftDates||[]).length?` · ${n.shiftDates.length} дн.`:""}`
      : `${splitPrefix}${n.model||"-"} · ${n.type||"-"}${n.subtype?` · ${n.subtype}`:""}${n.amt && n.kind!=="split"?` · ${fmtPay(n.amt)}`:""}`;
    const extraDetailsHtml = renderIncomeNoteDetails(n.note || "", {margin:"6px 0 0", size:"10px", requisite:n.requisite});
    const lateHtml = n.isLateIncome ? `<div style="margin-top:6px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:var(--c-fbbf24,#fbbf24);font-weight:800">Фактическое поступление: ${fmtDT(n.lateIncomeOccurredAt || n.createdAt)}</div>` : "";
    const cancelHtml = n.kind==="cancel" ? `<div style="margin-top:6px;background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:var(--red);font-weight:800">Платеж удален: ${fmtDT(n.resolvedAt || n.createdAt)}</div>` : "";
    const statusText = typeof journalRowStatusLabel === "function" ? journalRowStatusLabel(n) : (String(n.entryStatus || n.status || "").toLowerCase()==="approved" ? "подтверждено" : String(n.status || "").toLowerCase()==="dismissed" ? "закрыто" : "новое");
    return `<div style="background:${st.bg};border:1px solid ${st.border};border-radius:12px;padding:9px 10px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
        <div style="min-width:0">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="font-size:12px;font-weight:900">${escapeHtml(n.operator||"Оператор")}</span>
            <span style="font-size:9px;font-weight:900;color:${st.color};background:var(--wa-60);border:1px solid ${st.border};padding:2px 7px;border-radius:999px;text-transform:uppercase">${st.label}</span>
            ${incomeStatusBadgeHtml(typeof incomeRowEntryStatus === "function" ? incomeRowEntryStatus(n) : (n.entryStatus || n.status), statusText)}
          </div>
          <div style="font-size:11px;color:var(--text);margin-top:3px">${escapeHtml(detailsLine)}</div>
        </div>
        ${n.amt?`<div style="font-size:16px;font-weight:900;color:${journalAmountColor(n)};white-space:nowrap">${n.kind==="cancel"?"-":"+"}${fmtPay(n.amt)}</div>`:""}
      </div>
      ${n.body?`<div style="font-size:10px;color:var(--hint);margin-top:3px">${escapeHtml(n.body)}</div>`:""}
      ${typeof rejectReasonHtml === "function" ? rejectReasonHtml(n, {size:"10px"}) : ""}
      ${extraDetailsHtml}
      ${lateHtml}
      ${cancelHtml}
      <div style="font-size:10px;color:var(--hint);margin-top:5px">Отправка: ${fmtDT(n.createdAt)}${n.resolvedAt?` · Решение: ${fmtDT(n.resolvedAt)}${n.resolvedByName?` · ${escapeHtml(n.resolvedByName)}`:""}`:""}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">
        ${n.screenToken?`<button onclick="openIncomeScreen('${n.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Скрин</button>`:""}
        ${canDeleteIncomeRow(n)?incomeDeleteButtonHtml(n.entryId,"Удалить"):""}
      </div>
    </div>`;
  }).join("") + moreHint : `<div style="font-size:12px;color:var(--hint);padding:10px 0">Записей за выбранный период нет</div>`;
  const el=document.getElementById("admin-journal-list");
  if(el){
    el.innerHTML=listHtml;
  }
}

function _adminJournalSubpageAfterRender(){
  _repaintAdminJournalFilters();
  if(Array.isArray(S.adminJournalAllRows)) _repaintAdminJournalList();
}

function _applyAdminJournalFilters(draft, reload){
  if(!_adminJournalFilterIncludesCrypto(draft)){
    if(draft.requisites) draft.requisites.clear();
  }
  if(!_adminJournalFilterIncludesKpi(draft)){
    if(draft.kpiSubtypes) draft.kpiSubtypes.clear();
  }
  S.adminJournalFilters = draft;
  _mirrorAdminJournalFilterState(draft);
  resetAmountSortDir("adminJournal");
  S.adminJournalVisibleCount = 60;
  _repaintAdminJournalFilters();
  if(reload) void renderAdminJournalLoad();
  else _repaintAdminJournalList();
}

function showAdminJournalFilterSheet(dimension, anchorBtn){
  const J = window.JournalFilterSheets;
  if(!J || !anchorBtn) return;
  const state = _ensureAdminJournalFilters();
  if(dimension==="type"){
    J.showJournalFilterPopover("type", {
      title: "Тип записи",
      items: Object.entries(_adminJournalTypeLabelMap()),
      nested: {
        alt: { title: "Реквизиты", dimension: "requisite" },
        kpi: { title: "Типы KPI", dimension: "kpiSubtype" },
      },
      resolveNestedItems: (typeKey)=>{
        if(String(typeKey) === "alt") return buildAdminJournalRequisiteOptions(S.adminJournalAllRows);
        if(String(typeKey) === "kpi") return buildAdminJournalKpiSubtypeOptions(S.adminJournalAllRows);
        return [];
      },
    }, state, _applyAdminJournalFilters, anchorBtn);
    return;
  }
  if(dimension==="operator"){
    const ops = (OPS || []).map(o=>[String(o._uuid), o.name]);
    J.showJournalFilterPopover("operator", {
      title: "Оператор",
      items: ops,
      listFooter: { label: "Удаленные", nestedKey: "__deleted_ops__" },
      nested: {
        __deleted_ops__: { title: "Удаленные", dimension: "operator" },
      },
      resolveNestedItems: (key)=>{
        if(String(key) !== "__deleted_ops__") return [];
        return (DELETED_OPS || []).map(o=>[String(o._uuid), o.name]);
      },
    }, state, (draft) => _applyAdminJournalFilters(draft, true), anchorBtn);
    return;
  }
  if(dimension==="model"){
    const items = (S.adminJournalModelOptions || []).map(o=>[String(o.id), String(o.name)]);
    J.showJournalFilterPopover("model", { title: "Модель", items }, state, _applyAdminJournalFilters, anchorBtn);
  }
}

function openAdminJournal(kind, opts){
  try{
    const preserveRange = !!(opts && opts.preserveRange);
    const J = window.JournalFilterSheets;
    resetAmountSortDir("adminJournal");
    S.adminJournalKind = ADMIN_JOURNAL_KIND_OPTIONS.some(x=>x[0]===kind) ? kind : "all";
    if(!preserveRange){
      S.adminJournalMode = "day";
      S.adminJournalAnchor = __TODAY_ISO;
      S.adminJournalRangeFrom = "";
      S.adminJournalRangeTo = "";
      S.adminJournalCalMonth = (new Date()).getMonth();
      S.adminJournalCalYear = (new Date()).getFullYear();
    }
    if(J){
      if(!preserveRange || !S.adminJournalFilters){
        S.adminJournalFilters = J.createJournalFilterState();
      }
      if(kind && kind !== "all") S.adminJournalFilters.types.add(kind);
    }
    _syncAdminJournalFilterState();
    renderAdminJournalShell();
    void renderAdminJournalLoad();
  }catch(e){
    console.error("openAdminJournal", e);
    toast("Не удалось открыть журнал");
  }
}

function renderAdminJournalShell(){
  const rg = _adminJournalRange();
  const modeLabel = S.adminJournalMode==="range" ? "Период" : rg.label;
  const canNext = _adminJournalCanGoNext();
  let filterBar = "";
  try{ filterBar = _adminJournalFilterBarHtml(); }catch(_e){ filterBar = _legacyJournalFilterSelectsHtml(S.adminJournalKind, S.adminJournalOperatorFilter, "admin-journal-model-filter", "setAdminJournalFilter"); }
  const opened = openJournalSubpage("admin-journal", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">Журнал</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none" onclick="_adminJournalStep(-1)">‹</button>
        <div style="flex:1;text-align:center;font-size:12px;font-weight:800;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${modeLabel}</div>
        <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none;opacity:${canNext?1:.45}" ${canNext?`onclick="_adminJournalStep(1)"`:"disabled"}>›</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr auto;gap:8px">
        ${_adminJournalModeButtonsHtml()}
        <button onclick="showAdminJournalCalendar()" style="background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Календарь</button>
      </div>
      <div class="jf-filter-row">
        <div id="admin-journal-filter-bar" class="jf-filter-row-main">${filterBar}</div>
        ${amountSortToggleBtn("adminJournal", "_repaintAdminJournalList")}
      </div>
    </div>
    <div class="journal-list" id="admin-journal-list"><div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div></div>
  </div>`, {
    replace: !isSubpageStackActive(),
    afterRender: _adminJournalSubpageAfterRender,
  });
  if(opened === false) toast("Не удалось открыть журнал");
}

async function renderAdminJournalLoad(){
  S.adminJournalAllRows = null;
  const listEl = document.getElementById("admin-journal-list");
  if(listEl) listEl.innerHTML = `<div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div>`;
  const rg = _adminJournalRange();
  try{
    if(typeof loadPaymentRequisites === "function"){
      await loadPaymentRequisites(false).catch(()=>null);
    }
    if(typeof loadDeletedOperators === "function"){
      await loadDeletedOperators().catch(()=>null);
    }
    _syncAdminJournalFilterState();
    const all = await fetchAdminJournalRows("all", rg);
    S.adminJournalAllRows = all;
    S.adminJournalModelOptions = buildJournalModelOptions(all);
    S.adminJournalVisibleCount = 60;
    const modelSelect=document.getElementById("admin-journal-model-filter");
    if(modelSelect){
      modelSelect.innerHTML = `<option value="">Все модели</option>` + S.adminJournalModelOptions.map(o=>`<option value="${escapeHtml(o.id)}" ${String(S.adminJournalModelFilter)===String(o.id)?"selected":""}>${escapeHtml(o.name)}</option>`).join("");
    }
    _repaintAdminJournalFilters();
    _repaintAdminJournalList();
  }catch(e){
    const el=document.getElementById("admin-journal-list");
    if(el) el.innerHTML=`<div style="font-size:12px;color:var(--red);padding:10px 0">Ошибка загрузки журнала</div>`;
  }
}

async function renderAdminJournal(){
  S.adminJournalAllRows = null;
  renderAdminJournalShell();
  await renderAdminJournalLoad();
}

async function fetchAdminJournalRows(kind, rg){
  const from = toIsoDate(rg.from || new Date());
  const to = toIsoDate(rg.to || rg.from || new Date());
  const q = new URLSearchParams({date_from:from, date_to:to, kind:kind||"all", _ts:String(Date.now())});
  const operatorId = _adminJournalSingleOperatorId();
  if(operatorId) q.set("operator_id", operatorId);
  const r = await NotificationApi.adminHistory(q);
  if(r.status===401){
    const ok = await initAuth();
    if(!ok) return [];
    return fetchAdminJournalRows(kind, rg);
  }
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok) throw new Error(d.error || "journal_failed");
  return (d.notifications||[]).map(mapAdminNotificationRow);
}

function adminJournalCardStyle(n){
  if(n.kind==="split") return {bg:"rgba(56,189,248,.1)", border:"rgba(56,189,248,.32)", color:(window.OfUiDesign?OfUiDesign.accent("#38bdf8"):"#38bdf8"), label:"Разделение"};
  if(n.kind==="cancel") return {bg:"rgba(248,113,113,.07)", border:"rgba(248,113,113,.24)", color:"var(--red)", label:"Отмена"};
  if(n.isLateIncome) return {bg:"rgba(99,102,241,.07)", border:"rgba(99,102,241,.30)", color:LATE_INCOME_BADGE_TONE.fg, label:"Долет"};
  if(n.kind==="kpi_info") return {bg:"rgba(139,92,246,.07)", border:"rgba(139,92,246,.24)", color:"var(--c-c4b5fd,#c4b5fd)", label:"KPI"};
  if(n.typeId==="alt") return {bg:"rgba(245,158,11,.06)", border:"rgba(245,158,11,.22)", color:(window.OfUiDesign?OfUiDesign.accent("#fbbf24"):(window.OfUiDesign?OfUiDesign.accent("#fbbf24"):"#fbbf24")), label:"Crypto"};
  if(n.typeId==="kpi") return {bg:"rgba(196,181,253,.08)", border:"rgba(196,181,253,.22)", color:"var(--c-c4b5fd,#c4b5fd)", label:"KPI"};
  return {bg:(window.OfUiDesign?OfUiDesign.ink(.035):"rgba(255,255,255,.035)"), border:(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)"), color:"var(--green)", label:"OnlyFans"};
}

function _legacyJournalFilterSelectsHtml(kind, opFilter, modelFilterId, setFnName){
  const kindVal = kind || "all";
  return `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:8px">
    <select onchange="${setFnName}('type', this.value)" style="min-width:0;background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
      ${ADMIN_JOURNAL_KIND_OPTIONS.map(([id,label])=>`<option value="${id}" ${String(kindVal)===id?"selected":""}>${label}</option>`).join("")}
    </select>
    <select onchange="${setFnName}('op', this.value)" style="min-width:0;background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
      <option value="">Все операторы</option>
      ${(OPS||[]).map(o=>`<option value="${o._uuid}" ${String(opFilter)===String(o._uuid)?"selected":""}>${escapeHtml(o.name)}</option>`).join("")}
    </select>
    <select id="${modelFilterId}" onchange="${setFnName}('model', this.value)" style="min-width:0;background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
      <option value="">Все модели</option>
    </select>
  </div>`;
}

function _legacyOperatorJournalFilterSelectsHtml(kind){
  const kindVal = kind || "all";
  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">
    <select onchange="setOperatorJournalFilter('type', this.value)" style="min-width:0;background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
      ${ADMIN_JOURNAL_KIND_OPTIONS.map(([id,label])=>`<option value="${id}" ${String(kindVal)===id?"selected":""}>${label}</option>`).join("")}
    </select>
    <select id="operator-journal-model-filter" onchange="setOperatorJournalFilter('model', this.value)" style="min-width:0;background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
      <option value="">Все модели</option>
    </select>
  </div>`;
}

function setAdminJournalFilter(kind, value){
  if(!window.JournalFilterSheets) return _legacySetAdminJournalFilter(kind, value);
  const state = _ensureAdminJournalFilters();
  if(kind==="type"){
    state.types.clear();
    if(value && value !== "all") state.types.add(String(value));
    if(!state.types.has("alt")) state.requisites?.clear();
    if(!state.types.has("kpi")) state.kpiSubtypes?.clear();
  }else if(kind==="op"){
    state.operators.clear();
    if(value) state.operators.add(String(value));
  }else if(kind==="model"){
    state.models.clear();
    if(value) state.models.add(String(value));
  }
  _mirrorAdminJournalFilterState(state);
  resetAmountSortDir("adminJournal");
  if(kind==="op") void renderAdminJournalLoad();
  else{
    _repaintAdminJournalFilters();
    _repaintAdminJournalList();
  }
}

function _legacySetAdminJournalFilter(kind, value){
  if(kind==="op") S.adminJournalOperatorFilter = value || "";
  if(kind==="model") S.adminJournalModelFilter = value || "";
  if(kind==="type") S.adminJournalKind = value || "all";
  resetAmountSortDir("adminJournal");
  renderAdminJournal();
}

function setOperatorJournalFilter(kind, value){
  if(!window.JournalFilterSheets) return _legacySetOperatorJournalFilter(kind, value);
  const state = _ensureOperatorJournalFilters();
  if(kind==="type"){
    state.types.clear();
    if(value && value !== "all") state.types.add(String(value));
  }else if(kind==="model"){
    state.models.clear();
    if(value) state.models.add(String(value));
  }
  renderOperatorJournal();
}

function _legacySetOperatorJournalFilter(kind, value){
  if(kind==="model") S.operatorJournalModelFilter = value || "";
  if(kind==="type") S.operatorJournalKind = value || "all";
  renderOperatorJournal();
}

function _adminJournalFilterBarInnerHtml(){
  const J = window.JournalFilterSheets;
  if(!J) return _legacyJournalFilterSelectsHtml(S.adminJournalKind, S.adminJournalOperatorFilter, "admin-journal-model-filter", "setAdminJournalFilter");
  const opMap = {};
  (OPS||[]).forEach((o)=>{
    opMap[String(o._uuid)] = o.name;
  });
  (DELETED_OPS||[]).forEach((o)=>{
    opMap[String(o._uuid)] = `${o.name} [уволен]`;
  });
  const modelMap = Object.fromEntries((S.adminJournalModelOptions||[]).map((o)=>[String(o.id), String(o.name)]));
  const state = _ensureAdminJournalFilters();
  const dimensions = [
    { id: "type", all: "Все типы", map: _adminJournalTypeLabelMap() },
    { id: "operator", all: "Все операторы", map: opMap },
    { id: "model", all: "Все модели", map: modelMap },
  ];
  return J.renderFilterBar(state, dimensions, {
    open: (dim) => `showAdminJournalFilterSheet('${dim.id}', this)`,
    reset: "_resetAdminJournalFilters()",
  });
}

function _adminJournalFilterBarHtml(){
  return _adminJournalFilterBarInnerHtml();
}

function showOperatorNotificationsHistory(){
  const items = (S.operatorNotifications||[]);
  openJournalSubpage("operator-notifications", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900">История уведомлений</div>
    </div>
    <div class="journal-list">
      ${items.length?items.map(n=>{
        const detailsLine = n.isShift
          ? `Период ${n.shiftPeriodStart||"-"} - ${n.shiftPeriodEnd||"-"}${(n.shiftDates||[]).length?` · ${n.shiftDates.length} дн.`:""}`
          : `${n.model||"-"} · ${n.type||"-"}${n.subtype?` · ${n.subtype}`:""}${n.amount?` · ${fmtPay(n.amount)}`:""}`;
        const extraDetailsHtml = renderIncomeNoteDetails(n.note || "", {margin:"6px 0 0", size:"10px"});
        const shiftChips = n.isShift && (n.shiftDates||[]).length
          ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">${n.shiftDates.map(ds=>`<span style="font-size:10px;font-weight:700;color:var(--blue);background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.24);padding:2px 7px;border-radius:999px">${ds}</span>`).join("")}</div>`
          : "";
        return `<div style="background:${n.kind.includes('rejected')?'rgba(248,113,113,.06)':n.kind.includes('approved')?'rgba(74,222,128,.06)':(window.OfUiDesign?OfUiDesign.ink(.03):'rgba(255,255,255,.03)')};border:1px solid ${n.kind.includes('rejected')?'rgba(248,113,113,.2)':n.kind.includes('approved')?'rgba(74,222,128,.2)':(window.OfUiDesign?OfUiDesign.ink(.07):'rgba(255,255,255,.07)')};border-radius:12px;padding:10px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:8px">
          <div style="font-size:12px;font-weight:700">${n.title||"Уведомление"}</div>
          <span style="font-size:10px;color:${n.status==='new'?'var(--blue)':'var(--hint)'}">${n.status==='new'?'новое':'прочитано'}</span>
        </div>
        <div style="font-size:11px;color:var(--hint);margin-top:3px">${n.body||""}</div>
        <div style="font-size:11px;color:var(--text);margin-top:3px">${detailsLine}</div>
        ${extraDetailsHtml}
        ${shiftChips}
        <div style="font-size:10px;color:var(--hint);margin-top:2px">Отправка: ${fmtDT(n.requestedAt||n.createdAt)}${n.decisionAt?` · Решение: ${fmtDT(n.decisionAt)}`:""}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">
          ${n.screenToken?`<button onclick="openIncomeScreen('${n.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:6px 9px;border-radius:9px;cursor:pointer">Скрин</button>`:""}
          ${n.operatorTgId?`<button onclick="openTelegramChat(${n.operatorTgId||0},'')" style="background:rgba(14,165,233,.16);border:1px solid rgba(14,165,233,.3);color:var(--c-38bdf8,#38bdf8);font-size:10px;font-weight:700;padding:6px 9px;border-radius:9px;cursor:pointer">✈ Telegram</button>`:""}
        </div>
      </div>`;}).join(""):`<div style="font-size:12px;color:var(--hint);padding:10px 0">Уведомлений пока нет</div>`}
    </div>
  </div>`);
}

function _operatorJournalRange(){
  const mode = S.operatorJournalMode || "day";
  const today = parseIsoDate(__TODAY_ISO) || new Date();
  const anchor = parseIsoDate(S.operatorJournalAnchor || __TODAY_ISO) || today;
  if(mode==="day"){
    return { from:_startOfDay(anchor), to:_endOfDay(anchor), label:anchor.toLocaleDateString("ru-RU",{day:"2-digit",month:"long",year:"numeric"}) };
  }
  if(mode==="week"){
    const to = _endOfDay(anchor);
    const from = _startOfDay(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate()-6));
    return { from, to, label:`${from.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"})} - ${to.toLocaleDateString("ru-RU",{day:"2-digit",month:"short",year:"numeric"})}` };
  }
  if(mode==="month"){
    const from = _startOfDay(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
    const monthEnd = new Date(anchor.getFullYear(), anchor.getMonth()+1, 0);
    const to = _endOfDay(monthEnd > today ? today : monthEnd);
    return { from, to, label:anchor.toLocaleDateString("ru-RU",{month:"long",year:"numeric"}) };
  }
  if(mode==="range"){
    const a = parseIsoDate(S.operatorJournalRangeFrom || "");
    const b = parseIsoDate(S.operatorJournalRangeTo || S.operatorJournalRangeFrom || "");
    if(!a || !b){
      return { from:_startOfDay(today), to:_endOfDay(today), label:today.toLocaleDateString("ru-RU",{day:"2-digit",month:"long",year:"numeric"}) };
    }
    const from = a<=b ? _startOfDay(a) : _startOfDay(b);
    const to = a<=b ? _endOfDay(b) : _endOfDay(a);
    return { from, to, label:`${from.toLocaleDateString("ru-RU")} - ${to.toLocaleDateString("ru-RU")}` };
  }
  return { from:null, to:_endOfDay(today), label:"Все время" };
}

function _operatorJournalCanGoNext(){
  const mode = S.operatorJournalMode || "day";
  if(mode==="range") return false;
  const today = parseIsoDate(__TODAY_ISO) || new Date();
  const anchor = parseIsoDate(S.operatorJournalAnchor || __TODAY_ISO) || today;
  if(mode==="day") return anchor < _startOfDay(today);
  if(mode==="week") return anchor < _startOfDay(today);
  if(mode==="month"){
    return (anchor.getFullYear() < today.getFullYear()) || (anchor.getFullYear()===today.getFullYear() && anchor.getMonth() < today.getMonth());
  }
  return false;
}

function _operatorJournalStep(delta){
  const mode = S.operatorJournalMode || "day";
  if(mode==="range") return;
  const today = parseIsoDate(__TODAY_ISO) || new Date();
  const anchor = parseIsoDate(S.operatorJournalAnchor || __TODAY_ISO) || today;
  let next = new Date(anchor);
  if(mode==="day") next.setDate(next.getDate() + delta);
  else if(mode==="week") next.setDate(next.getDate() + (delta * 7));
  else if(mode==="month") next.setMonth(next.getMonth() + delta);
  const todayStart = _startOfDay(today);
  if(next > todayStart) next = todayStart;
  S.operatorJournalAnchor = toIsoDate(next);
  renderOperatorJournal();
}

function _operatorJournalModeButtonLabel(){
  const m = S.operatorJournalMode || "day";
  if(m==="day") return "Неделя";
  if(m==="week") return "Месяц";
  return "День";
}

function _operatorJournalToggleMode(){
  const m = S.operatorJournalMode || "day";
  if(m==="day") S.operatorJournalMode = "week";
  else if(m==="week") S.operatorJournalMode = "month";
  else S.operatorJournalMode = "day";
  S.operatorJournalRangeFrom = "";
  S.operatorJournalRangeTo = "";
  renderOperatorJournal();
}

function _operatorJournalMarkedDaySet(kind, y, m){
  return new Set();
}

function _operatorJournalPickCalendarDate(iso){
  if(!S.operatorJournalRangeFrom || (S.operatorJournalRangeFrom && S.operatorJournalRangeTo)){
    S.operatorJournalRangeFrom = iso;
    S.operatorJournalRangeTo = "";
  }else{
    if(iso < S.operatorJournalRangeFrom){
      S.operatorJournalRangeTo = S.operatorJournalRangeFrom;
      S.operatorJournalRangeFrom = iso;
    }else{
      S.operatorJournalRangeTo = iso;
    }
  }
  showOperatorJournalCalendar();
}

function _operatorJournalCalendarHtml(){
  const kind = S.operatorJournalKind || "all";
  const y = S.operatorJournalCalYear;
  const m = S.operatorJournalCalMonth;
  const first = new Date(y, m, 1);
  const days = new Date(y, m + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const marks = _operatorJournalMarkedDaySet(kind, y, m);
  const wk = ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  let cells = "";
  for(let i=0;i<lead;i++) cells += `<div></div>`;
  for(let d=1; d<=days; d++){
    const iso = toIsoDate(new Date(y, m, d));
    const inRange = S.operatorJournalRangeFrom && (
      (!S.operatorJournalRangeTo && iso===S.operatorJournalRangeFrom) ||
      (S.operatorJournalRangeTo && iso>=S.operatorJournalRangeFrom && iso<=S.operatorJournalRangeTo)
    );
    const marked = marks.has(iso);
    cells += `<button onclick="_operatorJournalPickCalendarDate('${iso}')" style="position:relative;aspect-ratio:1;border-radius:10px;border:1px solid ${inRange?'rgba(59,130,246,.45)':(window.OfUiDesign?OfUiDesign.ink(.08):'rgba(255,255,255,.08)')};background:${inRange?'rgba(37,99,235,.18)':(window.OfUiDesign?OfUiDesign.ink(.04):'rgba(255,255,255,.04)')};color:${inRange?'#93c5fd':'var(--text)'};font-size:12px;font-weight:700;cursor:pointer">
      ${d}
      ${marked?`<span style="position:absolute;right:6px;top:5px;width:5px;height:5px;border-radius:999px;background:#fbbf24"></span>`:""}
    </button>`;
  }
  return `<div class="journal-shell">
    <div class="journal-header">
      <div style="font-size:14px;font-weight:900">Календарь: ${_adminJournalKindLabel(kind)}</div>
      <div style="font-size:11px;color:var(--hint);margin-top:4px">Выберите день или диапазон дат</div>
      <div style="display:flex;align-items:center;gap:8px;margin-top:10px">
        <button class="sheetbtn" style="max-width:56px;padding:8px 0;margin:0;box-shadow:none" onclick="S.operatorJournalCalMonth--;if(S.operatorJournalCalMonth<0){S.operatorJournalCalMonth=11;S.operatorJournalCalYear--;}showOperatorJournalCalendar()">‹</button>
        <div style="flex:1;text-align:center;font-size:13px;font-weight:900">${new Date(y,m,1).toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</div>
        <button class="sheetbtn" style="max-width:56px;padding:8px 0;margin:0;box-shadow:none" onclick="S.operatorJournalCalMonth++;if(S.operatorJournalCalMonth>11){S.operatorJournalCalMonth=0;S.operatorJournalCalYear++;}showOperatorJournalCalendar()">›</button>
      </div>
    </div>
    <div class="journal-list">
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:6px">${wk.map(x=>`<div style="text-align:center;font-size:10px;color:var(--hint)">${x}</div>`).join("")}</div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${cells}</div>
    </div>
    <div class="journal-footer" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <button class="sheetbtn" style="margin:0" onclick="_operatorJournalApplyCalendar('day')">Открыть день</button>
      <button class="sheetbtn" style="margin:0" onclick="_operatorJournalApplyCalendar('range')">Применить период</button>
    </div>
  </div>`;
}

function showOperatorJournalCalendar(){
  openJournalSubpage("operator-journal-cal", () => _operatorJournalCalendarHtml(), { replace: false });
}

function _operatorJournalApplyCalendar(mode){
  if(mode==="day"){
    S.operatorJournalMode="day";
    S.operatorJournalAnchor=S.operatorJournalRangeFrom||S.operatorJournalAnchor;
  }else{
    S.operatorJournalMode="range";
  }
  if(typeof isSubpageStackActive==="function" && isSubpageStackActive() && typeof popSubpage==="function"){
    popSubpage();
  }
  renderOperatorJournal();
}

function _ensureOperatorJournalFilters(){
  const J = window.JournalFilterSheets;
  if(!J) return { types: new Set(), models: new Set(), operators: new Set() };
  if(!S.operatorJournalFilters) S.operatorJournalFilters = J.createJournalFilterState();
  return S.operatorJournalFilters;
}

function _resetOperatorJournalFilters(){
  const J = window.JournalFilterSheets;
  if(J){
    J.closeJournalFilterPopover();
    S.operatorJournalFilters = J.createJournalFilterState();
  }
  S.operatorJournalVisibleCount = 60;
  _repaintOperatorJournalFilters();
  _repaintOperatorJournalList();
}

function _repaintOperatorJournalFilters(){
  const filterBar=document.getElementById("operator-journal-filter-bar");
  if(filterBar) filterBar.innerHTML = _operatorJournalFilterBarInnerHtml();
}

function _repaintOperatorJournalList(){
  const J = window.JournalFilterSheets;
  const all = S.operatorJournalAllRows || [];
  const batchSize = 60;
  // Spec item 21: Crypto kinds are filtered here (not via state.requisites), so "OnlyFans + Crypto · USDT"
  // shows both; the kind set only narrows Crypto rows.
  const opState = _ensureOperatorJournalFilters();
  const kindSet = opState.requisites && opState.requisites.size ? opState.requisites : null;
  const rows = J
    ? J.applyJournalFilters(all, Object.assign({}, opState, { requisites: new Set() }), {
        typeOf: J.adminJournalTypeOf,
        modelOf: (r) => journalModelFilterKey(r),
        operatorOf: () => true,
      }).filter((r) => !kindSet || _operatorJournalBaseType(r) !== "alt" || kindSet.has(_operatorJournalCryptoKindKey(r)))
    : all;
  const cryptoTotalHtml = _operatorJournalCryptoTotalHtml(rows, opState);
  if(!S.operatorJournalVisibleCount) S.operatorJournalVisibleCount = batchSize;
  const visibleCount = Math.min(rows.length, Number(S.operatorJournalVisibleCount || batchSize));
  const visibleRows = rows.slice(0, visibleCount);
  const countHint = rows.length ? `<div style="font-size:11px;color:var(--hint);margin:0 0 8px">Показано ${visibleCount} из ${rows.length}</div>` : "";
  const moreHint = visibleCount < rows.length
    ? `<button type="button" onclick="S.operatorJournalVisibleCount=Math.min((S.operatorJournalAllRows||[]).length,(S.operatorJournalVisibleCount||60)+60);_repaintOperatorJournalList()" style="width:100%;background:var(--wa-40);border:1px dashed var(--wa-160);color:var(--blue);font-size:12px;font-weight:800;text-align:center;padding:11px 10px;border-radius:11px;cursor:pointer">Нажми чтобы загрузить ещё</button>`
    : "";
  const listHtml = cryptoTotalHtml + (rows.length ? countHint + visibleRows.map(n=>{
    const st=adminJournalCardStyle(n);
    const detailsLine = `${n.model||"-"} · ${n.type||"-"}${n.subtype?` · ${n.subtype}`:""}${n.amt?` · ${fmtPay(n.amt)}`:""}`;
    const extraDetailsHtml = renderIncomeNoteDetails(n.note || "", {margin:"6px 0 0", size:"10px", requisite:n.requisite});
    const lateHtml = n.isLateIncome ? `<div style="margin-top:6px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:var(--c-fbbf24,#fbbf24);font-weight:800">Фактическое поступление: ${fmtDT(n.lateIncomeOccurredAt || n.createdAt)}</div>` : "";
    const cancelHtml = n.kind==="cancel" ? `<div style="margin-top:6px;background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:var(--red);font-weight:800">Платеж удален: ${fmtDT(n.resolvedAt || n.createdAt)}</div>` : "";
    const statusText = typeof journalRowStatusLabel === "function" ? journalRowStatusLabel(n) : (String(n.entryStatus || n.status || "").toLowerCase()==="approved" ? "подтверждено" : String(n.status || "").toLowerCase()==="dismissed" ? "закрыто" : "новое");
    return `<div style="background:${st.bg};border:1px solid ${st.border};border-radius:12px;padding:9px 10px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
        <div style="min-width:0">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="font-size:12px;font-weight:900">${escapeHtml(n.operator||"Оператор")}</span>
            <span style="font-size:9px;font-weight:900;color:${st.color};background:var(--wa-60);border:1px solid ${st.border};padding:2px 7px;border-radius:999px;text-transform:uppercase">${st.label}</span>
            ${incomeStatusBadgeHtml(typeof incomeRowEntryStatus === "function" ? incomeRowEntryStatus(n) : (n.entryStatus || n.status), statusText)}
          </div>
          <div style="font-size:11px;color:var(--text);margin-top:3px">${escapeHtml(detailsLine)}</div>
        </div>
        ${n.amt?`<div style="font-size:16px;font-weight:900;color:${journalAmountColor(n)};white-space:nowrap">${n.kind==="cancel"?"-":"+"}${fmtPay(n.amt)}</div>`:""}
      </div>
      ${n.body?`<div style="font-size:10px;color:var(--hint);margin-top:3px">${escapeHtml(n.body)}</div>`:""}
      ${typeof rejectReasonHtml === "function" ? rejectReasonHtml(n, {size:"10px"}) : ""}
      ${extraDetailsHtml}
      ${lateHtml}
      ${cancelHtml}
      <div style="font-size:10px;color:var(--hint);margin-top:5px">Отправка: ${fmtDT(n.createdAt)}${n.resolvedAt?` · Решение: ${fmtDT(n.resolvedAt)}${n.resolvedByName?` · ${escapeHtml(n.resolvedByName)}`:""}`:""}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">
        ${n.screenToken?`<button onclick="openIncomeScreen('${n.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Скрин</button>`:""}
      </div>
    </div>`;
  }).join("") + moreHint : `<div style="font-size:12px;color:var(--hint);padding:10px 0">Записей за выбранный период нет</div>`);
  const el=document.getElementById("operator-journal-list");
  if(el){
    el.innerHTML=listHtml;
  }
}

function _operatorJournalSubpageAfterRender(){
  _repaintOperatorJournalFilters();
  if(Array.isArray(S.operatorJournalAllRows)) _repaintOperatorJournalList();
}

function _operatorJournalBaseType(row){
  const J = window.JournalFilterSheets;
  return J && typeof J.adminJournalTypeOf === "function" ? J.adminJournalTypeOf(row) : String(row?.typeId || "");
}
function _operatorJournalCryptoKindKey(row){
  return typeof incomeKindOf === "function" ? incomeKindOf({ ...row, typeId: "alt" }).key : "alt";
}
function _operatorJournalCryptoKindOptions(rows){
  const map = new Map();
  (rows || []).forEach((r)=>{
    if(_operatorJournalBaseType(r) !== "alt" || typeof incomeKindOf !== "function") return;
    const k = incomeKindOf({ ...r, typeId: "alt" });
    if(!map.has(k.key)) map.set(k.key, k.label);
  });
  return [...map.entries()].sort((a,b)=>a[1].localeCompare(b[1], "ru"));
}
// "Итого за период" over the shown Crypto rows, only confirmed money (spec item 21).
function _operatorJournalCryptoTotalHtml(rows, state){
  const kindsPicked = !!(state && state.requisites && state.requisites.size);
  const altPicked = !!(state && state.types && state.types.has("alt"));
  if(!kindsPicked && !altPicked) return "";
  const byKind = new Map();
  let total = 0;
  (rows || []).forEach((r)=>{
    if(_operatorJournalBaseType(r) !== "alt" || r.kind === "cancel") return;
    const st = typeof incomeRowEntryStatus === "function" ? incomeRowEntryStatus(r) : String(r.entryStatus || r.status || "");
    if(st !== "approved") return;
    const amt = Math.max(0, Number(r.amt || 0));
    if(!amt) return;
    const k = incomeKindOf({ ...r, typeId: "alt" });
    const prev = byKind.get(k.key) || { label: k.label.replace(/^Crypto · /, ""), amount: 0 };
    prev.amount += amt;
    byKind.set(k.key, prev);
    total += amt;
  });
  const parts = [...byKind.values()].sort((a,b)=>b.amount-a.amount).map(x=>`${escapeHtml(x.label)} ${fmtPay(x.amount)}`).join(" · ");
  return `<div style="border:1px solid rgba(37,99,235,.45);background:rgba(37,99,235,.08);border-radius:12px;padding:9px 11px;margin:0 0 10px">
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
      <span style="font-size:10px;font-weight:900;letter-spacing:.6px;text-transform:uppercase;color:var(--blue)">Итого Crypto за период</span>
      <span style="font-size:15px;font-weight:900;color:var(--text);white-space:nowrap">${fmtPay(total)}</span>
    </div>
    <div style="font-size:10px;color:var(--hint);margin-top:3px">${parts || "Подтверждённых записей нет"}</div>
  </div>`;
}

function _applyOperatorJournalFilters(draft){
  if(!(draft && draft.types && draft.types.has("alt")) && draft && draft.requisites) draft.requisites.clear();
  S.operatorJournalFilters = draft;
  S.operatorJournalVisibleCount = 60;
  _repaintOperatorJournalFilters();
  _repaintOperatorJournalList();
}

function showOperatorJournalFilterSheet(dimension, anchorBtn){
  const J = window.JournalFilterSheets;
  if(!J || !anchorBtn) return;
  const state = _ensureOperatorJournalFilters();
  if(dimension==="type"){
    J.showJournalFilterPopover("type", {
      title: "Тип записи",
      items: Object.entries(_adminJournalTypeLabelMap()),
      nested: { alt: { title: "Виды Crypto", dimension: "requisite" } },
      resolveNestedItems: (typeKey)=> String(typeKey) === "alt" ? _operatorJournalCryptoKindOptions(S.operatorJournalAllRows) : [],
    }, state, _applyOperatorJournalFilters, anchorBtn);
    return;
  }
  if(dimension==="model"){
    const items = (S.operatorJournalModelOptions || []).map(o=>[String(o.id), String(o.name)]);
    J.showJournalFilterPopover("model", { title: "Модель", items }, state, _applyOperatorJournalFilters, anchorBtn);
  }
}

function _operatorJournalFilterBarInnerHtml(){
  const J = window.JournalFilterSheets;
  if(!J) return _legacyOperatorJournalFilterSelectsHtml(S.operatorJournalKind);
  const modelMap = Object.fromEntries((S.operatorJournalModelOptions||[]).map((o)=>[String(o.id), String(o.name)]));
  return J.renderFilterBar(_ensureOperatorJournalFilters(), [
    { id: "type", all: "Все типы", map: _adminJournalTypeLabelMap() },
    { id: "model", all: "Все модели", map: modelMap },
  ], {
    open: (dim) => `showOperatorJournalFilterSheet('${dim.id}', this)`,
    reset: "_resetOperatorJournalFilters()",
  });
}

function _operatorJournalFilterBarHtml(){
  return _operatorJournalFilterBarInnerHtml();
}

function openOperatorJournal(kind){
  try{
    const J = window.JournalFilterSheets;
    S.operatorJournalKind = ADMIN_JOURNAL_KIND_OPTIONS.some(x=>x[0]===kind) ? kind : "all";
    S.operatorJournalModelFilter = S.operatorJournalModelFilter || "";
    S.operatorJournalMode = "day";
    S.operatorJournalAnchor = __TODAY_ISO;
    S.operatorJournalRangeFrom = "";
    S.operatorJournalRangeTo = "";
    S.operatorJournalCalMonth = (new Date()).getMonth();
    S.operatorJournalCalYear = (new Date()).getFullYear();
    if(J){
      S.operatorJournalFilters = J.createJournalFilterState();
      if(kind && kind !== "all") S.operatorJournalFilters.types.add(kind);
    }
    renderOperatorJournalShell();
    void renderOperatorJournalLoad();
  }catch(e){
    console.error("openOperatorJournal", e);
    toast("Не удалось открыть журнал");
  }
}

function renderOperatorJournalShell(){
  const rg = _operatorJournalRange();
  const modeLabel = S.operatorJournalMode==="range" ? "Период" : rg.label;
  const canNext = _operatorJournalCanGoNext();
  let filterBar = "";
  try{ filterBar = _operatorJournalFilterBarHtml(); }catch(_e){ filterBar = _legacyOperatorJournalFilterSelectsHtml(S.operatorJournalKind); }
  openJournalSubpage("operator-journal", () => `<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">Журнал</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none" onclick="_operatorJournalStep(-1)">‹</button>
        <div style="flex:1;text-align:center;font-size:12px;font-weight:800;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${modeLabel}</div>
        <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none;opacity:${canNext?1:.45}" ${canNext?`onclick="_operatorJournalStep(1)"`:"disabled"}>›</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr auto;gap:8px">
        <button onclick="_operatorJournalToggleMode()" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.26);color:var(--blue);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">${_operatorJournalModeButtonLabel()}</button>
        <button onclick="showOperatorJournalCalendar()" style="background:var(--wa-60);border:1px solid var(--wa-140);color:var(--text);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Календарь</button>
      </div>
      <div id="operator-journal-filter-bar">${filterBar}</div>
    </div>
    <div class="journal-list" id="operator-journal-list"><div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div></div>
  </div>`, {
    replace: !isSubpageStackActive(),
    afterRender: _operatorJournalSubpageAfterRender,
  });
}

async function renderOperatorJournalLoad(){
  S.operatorJournalAllRows = null;
  const listEl = document.getElementById("operator-journal-list");
  if(listEl) listEl.innerHTML = `<div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div>`;
  const rg = _operatorJournalRange();
  try{
    const all = await fetchOperatorJournalRows("all", rg);
    S.operatorJournalAllRows = all;
    S.operatorJournalModelOptions = buildJournalModelOptions(all);
    S.operatorJournalVisibleCount = 60;
    _repaintOperatorJournalFilters();
    _repaintOperatorJournalList();
  }catch(e){
    const el=document.getElementById("operator-journal-list");
    if(el) el.innerHTML=`<div style="font-size:12px;color:var(--red);padding:10px 0">Ошибка загрузки журнала</div>`;
  }
}

async function renderOperatorJournal(){
  S.operatorJournalAllRows = null;
  renderOperatorJournalShell();
  await renderOperatorJournalLoad();
}

async function fetchOperatorJournalRows(kind, rg){
  const from = toIsoDate(rg.from || new Date());
  const to = toIsoDate(rg.to || rg.from || new Date());
  const q = new URLSearchParams({date_from:from, date_to:to, kind:kind||"all", _ts:String(Date.now())});
  const r = await NotificationApi.operatorHistory(q);
  if(r.status===401){
    const ok = await initAuth();
    if(!ok) return [];
    return fetchOperatorJournalRows(kind, rg);
  }
  const d = await r.json().catch(()=>({}));
  if(!r.ok || !d.ok) throw new Error(d.error || "journal_failed");
  return (d.notifications||[]).map(mapAdminNotificationRow);
}

function _buildDailyTotalsForMonth(entries, monthDate){
  const y = monthDate.getFullYear();
  const m = monthDate.getMonth();
  const daysInMon = new Date(y, m + 1, 0).getDate();
  const totals = Array(daysInMon).fill(0);
  (entries || []).forEach(e=>{
    const d = _entryDate(e);
    if(!d) return;
    if(d.getFullYear()!==y || d.getMonth()!==m) return;
    const idx = d.getDate() - 1;
    totals[idx] += Math.max(0, Number(e.amt || 0));
  });
  return totals;
}

function _financeForecast(totalCurrentMonth, daysPassed, daysInMon){
  const avg = daysPassed > 0 ? (totalCurrentMonth / daysPassed) : 0;
  const projected = Math.round(avg * daysInMon);
  const goalAmount = Number((typeof getTeamProgressFromVm === "function" ? getTeamProgressFromVm() : null)?.teamGoal || TEAM_GOAL || 0);
  const remainToGoal = Math.max(0, goalAmount - totalCurrentMonth);
  const daysToGoal = avg > 0 ? Math.ceil(remainToGoal / avg) : null;
  const left = Math.max(0, daysInMon - daysPassed);
  return { avg, projected, remainToGoal, daysToGoal, left };
}

window.openAdminJournal = openAdminJournal;
window.openOperatorJournal = openOperatorJournal;
window._repaintAdminJournalList = _repaintAdminJournalList;

function toggleAdminQueueExpanded(){
  S.adminQueueExpanded = !S.adminQueueExpanded;
  renderProfile();
}
window.toggleAdminQueueExpanded = toggleAdminQueueExpanded;
