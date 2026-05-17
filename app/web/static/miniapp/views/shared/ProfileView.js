// ═══════════════════════════════════════════════════════════════
// PROFILE PAGE
// ═══════════════════════════════════════════════════════════════
function renderProfile(){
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
    const amountColor = isNegative ? "var(--red)" : (t==="kpi" ? "#c4b5fd" : "var(--green)");
    const amountText = t==="kpi" ? "KPI" : (amount ? `${isNegative?"-":"+"}${fmtPay(amount)}` : "—");
    const typeMeta = t==="kpi"
      ? { dot:"#a78bfa", text:"#c4b5fd", bg:"rgba(167,139,250,.12)", bd:"rgba(167,139,250,.34)" }
      : t==="alt"
      ? { dot:"#f59e0b", text:"#fbbf24", bg:"rgba(245,158,11,.12)", bd:"rgba(245,158,11,.34)" }
      : { dot:"#38bdf8", text:"#7dd3fc", bg:"rgba(14,165,233,.12)", bd:"rgba(14,165,233,.32)" };
    const tagBg = isNegative ? "rgba(248,113,113,.10)" : typeMeta.bg;
    const tagBorder = isNegative ? "rgba(248,113,113,.28)" : typeMeta.bd;
    const tagColor = isNegative ? "var(--red)" : typeMeta.text;
    const tagDot = isNegative ? "var(--red)" : typeMeta.dot;
    return `<div style="display:grid;grid-template-columns:70px 1fr auto auto;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.04)">
      <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;color:var(--hint)">${time}</span>
      <span style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${a.operator || "Оператор"}</span>
      <span style="display:inline-flex;align-items:center;gap:5px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:${tagColor};background:${tagBg};border:1px solid ${tagBorder};border-radius:4px;padding:2px 6px">
        <span style="width:6px;height:6px;border-radius:50%;background:${tagDot};box-shadow:0 0 6px ${tagDot}"></span>
        ${subtype}
      </span>
      <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:18px;font-weight:900;line-height:1;color:${amountColor};white-space:nowrap">${amountText}</span>
    </div>`;
  }).join("");
  const streamHtml = `<div class="card" style="padding:9px 10px">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px">
      <div style="display:flex;align-items:center;gap:8px;min-width:0">
        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--green);box-shadow:0 0 8px rgba(74,222,128,.8);animation:blinkDot 1.1s ease-in-out infinite"></span>
        <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;font-weight:900;letter-spacing:1.4px;color:#36d9ff">ПРЯМОЙ ЭФИР</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;background:rgba(37,99,235,.10);border:1px solid rgba(37,99,235,.22);border-radius:999px;padding:4px 8px;flex-shrink:0">
        <span style="display:inline-flex;align-items:center;justify-content:center;transform:scale(.56);transform-origin:left center;margin-right:-10px">${ava(S.me || "Admin","#2563eb",34)}</span>
        <div style="line-height:1.04">
          <div style="font-size:11px;font-weight:800;max-width:90px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${S.me || "Администратор"}</div>
          <div style="font-size:10px;color:var(--hint)">admin</div>
        </div>
      </div>
    </div>
    <div style="background:linear-gradient(180deg,rgba(3,18,40,.54),rgba(3,12,28,.35));border:1px solid rgba(56,189,248,.14);border-radius:10px;padding:6px 8px">
      ${streamItems || `<div style="font-size:12px;color:var(--hint);padding:8px 4px">Поток пока пуст</div>`}
    </div>
  </div>`;
  const visibleApprovalRows = profileNotifRows.filter(x=>x.a.requireAction || x.a.isLateIncome || S.adminCanApprove===false);
  const approvalsHtml=visibleApprovalRows.length
      ?visibleApprovalRows.map(({a,idx})=>{
        const status=a.status||"new";
        const isAction=a.requireAction;
        const isKpi=a.kind==="kpi_info";
        const isCancelRequest=a.kind==="cancel" && isAction && status==="new";
        const isLateIncome=!!a.isLateIncome;
        const statusBadge=status==="approved"
          ?`<span style="font-size:9px;font-weight:800;color:var(--green);background:rgba(74,222,128,.12);padding:2px 6px;border-radius:999px">подтв.</span>`
          :status==="rejected"
          ?`<span style="font-size:9px;font-weight:800;color:var(--red);background:rgba(248,113,113,.12);padding:2px 6px;border-radius:999px">откл.</span>`
          :isCancelRequest
          ?`<span style="font-size:9px;font-weight:800;color:var(--red);background:rgba(248,113,113,.14);padding:2px 6px;border-radius:999px">запрос на отмену</span>`
          :isAction
          ?`<span style="font-size:9px;font-weight:800;color:var(--blue);background:rgba(37,99,235,.12);padding:2px 6px;border-radius:999px">требует решения</span>`
          :`<span style="font-size:9px;font-weight:800;color:var(--hint);background:rgba(255,255,255,.07);padding:2px 6px;border-radius:999px">инфо</span>`;
        const cancelBadge=(a.kind==="cancel" || isCancelRequest)
          ?`<span style="font-size:9px;font-weight:900;color:var(--red);background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.35);padding:2px 7px;border-radius:999px;text-transform:uppercase">отмена</span>`
          :"";
        const lateBadge=isLateIncome
          ?`<span style="font-size:9px;font-weight:900;color:#fbbf24;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.38);padding:2px 7px;border-radius:999px;text-transform:uppercase">долет</span>`
          :"";
        const amountColor=isKpi?"var(--blue)":((status==="rejected"||isCancelRequest||a.kind==="cancel")?"var(--red)":(isLateIncome?"#fbbf24":"var(--green)"));
        const cardBg = isCancelRequest ? "linear-gradient(180deg,rgba(248,113,113,.14),rgba(248,113,113,.07))" : (isLateIncome?"linear-gradient(180deg,rgba(245,158,11,.13),rgba(245,158,11,.06))":(status==='rejected'?'rgba(248,113,113,.06)':status==='approved'?'rgba(74,222,128,.06)':'rgba(255,255,255,.03)'));
        const cardBorder = isCancelRequest ? "rgba(248,113,113,.45)" : (isLateIncome?"rgba(245,158,11,.42)":(status==='rejected'?'rgba(248,113,113,.2)':status==='approved'?'rgba(74,222,128,.2)':'rgba(255,255,255,.08)'));
        const cardShadow = "";
        const standardOcrText = a.standardOcrReview
          ? ` · OCR ${fmtPay(parseFloat(a.standardOcrReview.detected_total||0))} / ${a.standardOcrReview.detected_count||0} сумм`
          : "";
        const detailsLine = `${isCancelRequest?"ЗАПРОС НА ОТМЕНУ · ":isLateIncome?"ДОЛЕТ · ":""}${a.model} · ${a.type}${a.subtype?` · ${a.subtype}`:""}${a.amt?` · ${fmtPay(a.amt)}`:""}${standardOcrText}`;
        const extraDetailsHtml = renderIncomeNoteDetails(a.note || "", {margin:"6px 0 0", size:"10px", requisite:a.requisite});
        const lateIncomeHtml = isLateIncome
          ? `<div style="margin-top:6px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:#fbbf24;font-weight:800">Фактическое поступление: ${fmtDT(a.lateIncomeOccurredAt || a.createdAt)}</div>`
          : "";
        const actionHtml = `${a.hasScreen?`<button onclick="openIncomeScreen('${a.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Скрин</button>`:""}
          <button onclick="openTelegramChat(${a.operatorTgId||0},'${(a.operatorUsername||"").replace(/'/g,"&#39;")}')" style="background:rgba(14,165,233,.16);border:1px solid rgba(14,165,233,.3);color:#38bdf8;font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">✈ Telegram</button>
          ${isAction && status==="new"
            ?`<button onclick="confirmAdminNotificationAction(${idx},'approve')" style="background:rgba(74,222,128,.16);border:1px solid rgba(74,222,128,.28);color:var(--green);font-size:10px;font-weight:800;padding:5px 9px;border-radius:8px;cursor:pointer">✓</button>
               <button onclick="confirmAdminNotificationAction(${idx},'reject')" style="background:rgba(248,113,113,.14);border:1px solid rgba(248,113,113,.24);color:var(--red);font-size:10px;font-weight:800;padding:5px 9px;border-radius:8px;cursor:pointer">✕</button>`
            :(!isAction?`<button onclick="dismissAdminPayment(${idx})" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:var(--hint);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">✕</button>`:"")}`;
        return `<div style="background:${cardBg};border:1px solid ${cardBorder};${cardShadow}border-radius:12px;padding:8px 9px;margin-bottom:7px">
          <div style="display:flex;align-items:flex-start;gap:8px">
            ${ava(a.operator,a.color||"#2563eb",28)}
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
              <div style="font-size:10px;color:var(--hint);margin-top:3px">Отправка: ${fmtDT(a.createdAt)}${a.resolvedAt?` · Решение: ${fmtDT(a.resolvedAt)}`:""}</div>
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

  document.getElementById("page-profile").innerHTML=`
    ${streamHtml}

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
        <div class="ct" style="margin-bottom:0">Подтверждение оплат</div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">
          <span style="font-size:10px;font-weight:800;color:${pendingCount?"var(--blue)":"var(--hint)"};background:${pendingCount?"rgba(37,99,235,.14)":"rgba(255,255,255,.05)"};border:1px solid ${pendingCount?"rgba(37,99,235,.24)":"rgba(255,255,255,.08)"};padding:4px 8px;border-radius:999px">${pendingCount} новых</span>
        </div>
      </div>
      ${approvalsHtml}
      <div style="display:grid;grid-template-columns:1fr;gap:8px;margin-top:8px">
        <button onclick="openAdminJournal('all')" style="background:rgba(245,158,11,.16);border:1px solid rgba(245,158,11,.36);color:#fbbf24;font-size:12px;font-weight:900;padding:10px 8px;border-radius:10px;cursor:pointer">📒 Журнал</button>
        <button onclick="showPaymentRequisitesSheet()" style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.3);color:var(--green);font-size:11px;font-weight:900;padding:9px 8px;border-radius:10px;cursor:pointer">Управлять реквизитами</button>
      </div>
      ${shiftPendingCount?`
        <button onclick="S.projTab='shifts';goPage('project')" style="width:100%;margin-top:8px;background:rgba(37,99,235,.12);border:1px solid rgba(37,99,235,.28);color:var(--blue);border-radius:10px;padding:10px 12px;font-size:12px;font-weight:800;cursor:pointer">
          ${shiftPendingCount} заявк${shiftPendingCount===1?"а":"и"} на смены — открыть вкладку "Смены"
        </button>`:""}
    </div>

    <button onclick="goPage('wiki')" style="width:100%;display:flex;align-items:center;gap:12px;background:var(--sec);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:16px;cursor:pointer;text-align:left;color:var(--text);margin-bottom:10px">
      <span style="font-size:24px">📚</span>
      <div style="flex:1">
        <div style="font-weight:600;font-size:15px">Обучение и вики</div>
        <div style="font-size:12px;color:var(--hint);margin-top:2px">Скрипты, гайды, онбординг</div>
      </div>
      <span style="color:var(--hint);font-size:18px">›</span>
    </div>`;
  schedulePersist();
}

function reqTypeLabel(type){
  if(type==="paypal") return "PayPal";
  if(type==="crypto") return "Крипта";
  if(type==="card") return "Карта";
  return type || "—";
}
function reqPresetArgs(type, network=""){
  return `${escapeHtml(jsArg(type))},${escapeHtml(jsArg(network||""))}`;
}
function showPaymentRequisitesSheet(){
  if(!S.isAdmin) return;
  loadPaymentRequisites(true).then(()=>renderPaymentRequisitesSheet());
}
function renderPaymentRequisitesSheet(){
  const rows = PAYMENT_REQUISITES.slice().sort((a,b)=>{
    const ka=`${a.payment_type}:${a.network}:${a.sort_order}`;
    const kb=`${b.payment_type}:${b.network}:${b.sort_order}`;
    return ka.localeCompare(kb);
  });
  const groups = [];
  rows.forEach(r=>{
    const key=reqGroupKey(r);
    let g=groups.find(x=>x.key===key);
    if(!g){
      g={key, payment_type:normalizeReqType(r.payment_type), network:normalizeReqNetwork(r.payment_type, r.network), rows:[]};
      groups.push(g);
    }
    g.rows.push(r);
  });
  const groupOrder = {paypal:1, crypto:2, card:3};
  groups.sort((a,b)=>{
    const oa=groupOrder[a.payment_type]||9;
    const ob=groupOrder[b.payment_type]||9;
    if(oa!==ob) return oa-ob;
    return reqGroupLabel(a.payment_type,a.network).localeCompare(reqGroupLabel(b.payment_type,b.network));
  });
  const listHtml = groups.length ? groups.map(g=>{
    const activeCount = g.rows.filter(r=>r.is_active).length;
    return `<div style="background:rgba(255,255,255,.025);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:10px;margin-bottom:10px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
        <div style="min-width:0">
          <div style="font-size:13px;font-weight:950;color:var(--green)">${escapeHtml(reqGroupLabel(g.payment_type,g.network))}</div>
          <div style="font-size:10px;color:var(--hint);margin-top:2px">${activeCount} активн. / ${g.rows.length} всего</div>
        </div>
        <button onclick='showEditPaymentRequisiteSheet("",${reqPresetArgs(g.payment_type,g.network)})' style="background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.28);color:var(--green);border-radius:9px;padding:7px 9px;font-size:10px;font-weight:900;cursor:pointer;white-space:nowrap">+ в эту группу</button>
      </div>
      ${g.rows.map((r,idx)=>`
        <div style="background:${r.is_active?"rgba(255,255,255,.04)":"rgba(248,113,113,.06)"};border:1px solid ${r.is_active?"rgba(255,255,255,.08)":"rgba(248,113,113,.18)"};border-radius:11px;padding:8px 9px;margin-top:7px">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
            <div style="min-width:0;flex:1">
              <div style="font-size:12px;font-weight:900">${escapeHtml(reqWalletTitle(r, idx))}${r.is_active?"":" · отключен"}</div>
              <button type="button" onclick='copyToClipboard(${escapeHtml(jsArg(r.value))})' style="margin-top:6px;width:100%;text-align:left;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:9px;color:var(--text);padding:7px 8px;font-size:12px;overflow-wrap:anywhere;cursor:pointer">${escapeHtml(r.value)}</button>
              ${r.note?`<div style="font-size:10px;color:var(--hint);margin-top:5px">${escapeHtml(r.note)}</div>`:""}
              ${Number(r.limit_amount||0)>0?`<div style="font-size:10px;color:var(--orange);margin-top:5px;font-weight:800">Лимит: ${fmtA(r.limit_amount)}${r.limit_note?` · ${escapeHtml(r.limit_note)}`:""}</div>`:""}
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;flex-shrink:0">
              <button onclick='showEditPaymentRequisiteSheet(${escapeHtml(jsArg(r.id))})' style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.28);color:var(--blue);border-radius:8px;padding:6px 8px;font-size:10px;font-weight:800;cursor:pointer">Изм.</button>
              ${r.is_active?`<button onclick='deletePaymentRequisite(${escapeHtml(jsArg(r.id))})' style="background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.28);color:var(--red);border-radius:8px;padding:6px 8px;font-size:10px;font-weight:800;cursor:pointer">Удал.</button>`:""}
            </div>
          </div>
        </div>`).join("")}
    </div>`;
  }).join("") : `<div style="font-size:12px;color:var(--hint);text-align:center;padding:18px">Реквизитов пока нет</div>`;
  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="font-size:15px;font-weight:900">Реквизиты</div>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:none;color:var(--text);font-size:18px;width:28px;height:28px;border-radius:8px;cursor:pointer;line-height:1;padding:0">Ч</button>
      </div>
      <div style="font-size:11px;color:var(--hint);margin-top:4px">Активные реквизиты сразу появляются у операторов без перезагрузки приложения.</div>
    </div>
    <div class="journal-list">${listHtml}</div>
    <button class="sheetbtn" onclick="showEditPaymentRequisiteSheet()">Добавить реквизит</button>
  </div>`, {fullscreen:true});
}
function showEditPaymentRequisiteSheet(id=""){
  const presetType = arguments.length >= 2 ? normalizeReqType(arguments[1]) : "";
  const presetNetwork = arguments.length >= 3 ? normalizeReqNetwork(presetType, arguments[2]) : "";
  const r = PAYMENT_REQUISITES.find(x=>String(x.id)===String(id)) || {payment_type:presetType||"paypal",network:presetNetwork||"",title:"",value:"",note:"",limit_amount:0,limit_note:"",sort_order:100,is_active:true};
  const networkValue = normalizeReqNetwork("crypto", r.network||"") || REQUISITE_CRYPTO_NETWORKS[0];
  showSheet(`<h3>${id?"Изменить":"Добавить"} реквизит</h3>
    <div class="field"><label>Тип</label><select id="req-type" onchange="document.getElementById('req-network-wrap').style.display=this.value==='crypto'?'block':'none'" style="width:100%;background:#eaf2ff;color:#07111f;border:none;border-radius:12px;padding:12px;font-size:15px">
      <option value="paypal" ${r.payment_type==="paypal"?"selected":""}>PayPal</option>
      <option value="crypto" ${r.payment_type==="crypto"?"selected":""}>Крипта</option>
      <option value="card" ${r.payment_type==="card"?"selected":""}>Карта</option>
    </select></div>
    <div class="field" id="req-network-wrap" style="display:${r.payment_type==="crypto"?"block":"none"}"><label>Сеть / валюта</label><select id="req-network" style="width:100%;background:#eaf2ff;color:#07111f;border:none;border-radius:12px;padding:12px;font-size:15px">
      ${REQUISITE_CRYPTO_NETWORKS.map(n=>`<option value="${escapeHtml(n)}" ${networkValue===n?"selected":""}>${escapeHtml(n)}</option>`).join("")}
    </select></div>
    <div class="field"><label>Название внутри группы</label><input id="req-title" value="${escapeHtml(r.title||"")}" placeholder="Основной / Резервный / Кошелек 2"></div>
    <div class="field"><label>Адрес / почта / карта</label><input id="req-value" value="${escapeHtml(r.value||"")}" placeholder="Реквизит"></div>
    <div class="field"><label>Заметка</label><input id="req-note" value="${escapeHtml(r.note||"")}" placeholder="Необязательно"></div>
    <div class="field"><label>Лимит</label><input id="req-limit-amount" type="number" min="0" step="1" value="${Number(r.limit_amount||0)||""}" placeholder="0 = без лимита"></div>
    <div class="field"><label>Комментарий к лимиту</label><input id="req-limit-note" value="${escapeHtml(r.limit_note||"")}" placeholder="Например: до 500 в день"></div>
    <button class="sheetbtn" onclick="savePaymentRequisite('${escapeHtml(id)}')">Сохранить</button>
    <button class="sheetbtn cancel" onclick="renderPaymentRequisitesSheet()">Назад</button>`);
}
async function savePaymentRequisite(id=""){
  const payload={
    payment_type:document.getElementById("req-type")?.value||"paypal",
    network:document.getElementById("req-network")?.value?.trim()||"",
    title:document.getElementById("req-title")?.value?.trim()||"",
    value:document.getElementById("req-value")?.value?.trim()||"",
    note:document.getElementById("req-note")?.value?.trim()||"",
    limit_amount:parseFloat(document.getElementById("req-limit-amount")?.value||"0")||0,
    limit_note:document.getElementById("req-limit-note")?.value?.trim()||"",
  };
  if(!payload.value){ toast("Введите реквизит"); return; }
  try{
    const r=await RequisiteApi.save(id, payload);
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не сохранено")); return; }
    await loadPaymentRequisites(true);
    toast("Реквизиты сохранены ✓");
    renderPaymentRequisitesSheet();
  }catch(e){ toast("Ошибка соединения"); }
}
async function deletePaymentRequisite(id){
  if(!confirm("Удалить реквизит из активных?")) return;
  try{
    const r=await RequisiteApi.remove(id);
    const d=await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не удалено")); return; }
    await loadPaymentRequisites(true);
    toast("Реквизит отключен ✓");
    renderPaymentRequisitesSheet();
  }catch(e){ toast("Ошибка соединения"); }
}

const ADMIN_JOURNAL_KIND_OPTIONS = [
  ["all","Все"],
  ["standard","Стандарт"],
  ["alt","Реквизиты"],
  ["kpi","KPI"],
  ["late","Долеты"],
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
    const title = req.title || req.network || req.payment_type || "Реквизит";
    const value = req.value ? `${title}: ${req.value}` : title;
    rows.push(["Реквизит", value]);
  }
  if(n.extraRaw) rows.push(["Доп. инфо", n.extraRaw]);
  if(!rows.length) return "";
  const margin = opts.margin || "6px 0 0";
  const size = opts.size || "10px";
  return `<div style="display:grid;gap:5px;margin:${margin}">
    ${rows.map(([label,value])=>`<button type="button" onclick='copyToClipboard(${escapeHtml(jsArg(value))})' title="Скопировать" style="display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:3px 8px;width:100%;text-align:left;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.08);border-radius:9px;padding:7px 8px;color:var(--text);cursor:pointer">
      <span style="font-size:${size};font-weight:800;color:var(--hint);text-transform:uppercase;letter-spacing:.3px;min-width:0">${escapeHtml(label)}</span>
      <span style="font-size:9px;color:var(--blue);font-weight:800;white-space:nowrap">копия</span>
      <span style="grid-column:1 / -1;font-size:${size};font-weight:700;line-height:1.25;overflow-wrap:anywhere;word-break:normal;min-width:0">${escapeHtml(value)}</span>
    </button>`).join("")}
  </div>`;
}

function renderAgencyGoalCard(){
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
  const segments = Array.from({length:10},(_,i)=>`<span style="height:7px;border-radius:999px;background:${i<filled?(done?"linear-gradient(90deg,#22c55e,#86efac)":"linear-gradient(90deg,#f59e0b,#fbbf24)"):"rgba(255,255,255,.09)"};box-shadow:${i<filled?"0 0 10px rgba(245,158,11,.25)":"none"}"></span>`).join("");
  const editBtn = AGENCY_GOAL_CAN_EDIT
    ? `<button onclick="showAgencyGoalHistorySheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:900;padding:5px 8px;border-radius:9px;cursor:pointer">История</button>
       <button onclick="showAgencyGoalEditSheet()" style="background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.35);color:#fbbf24;font-size:11px;font-weight:900;padding:5px 9px;border-radius:9px;cursor:pointer">Изменить</button>`
    : "";
  return `<div style="background:${done?"rgba(34,197,94,.10)":"rgba(245,158,11,.08)"};border:1px solid ${done?"rgba(34,197,94,.28)":"rgba(245,158,11,.30)"};border-radius:14px;padding:12px 13px;margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:9px">
      <div style="font-size:13px;font-weight:900;color:${done?"var(--green)":"#fbbf24"}">⚡ Цель агентства</div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">${editBtn}</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:stretch;margin-bottom:9px">
      <div style="background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.09);border-radius:11px;padding:8px 9px">
        <div style="font-size:9px;color:var(--hint);text-transform:uppercase;font-weight:900;margin-bottom:3px">Внесено</div>
        <div style="font-size:20px;line-height:1;font-weight:950;color:${done?"var(--green)":"#93c5fd"}">${fmtA(total)}</div>
      </div>
      <div style="background:rgba(245,158,11,.09);border:1px solid rgba(245,158,11,.22);border-radius:11px;padding:8px 9px">
        <div style="font-size:9px;color:#fbbf24;text-transform:uppercase;font-weight:900;margin-bottom:3px">Цель</div>
        <div style="font-size:20px;line-height:1;font-weight:950;color:#fbbf24">${fmtA(goal)}</div>
      </div>
      <div style="min-width:58px;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.08);border-radius:11px;color:${done?"var(--green)":"#fbbf24"};font-size:18px;font-weight:950">${pctRaw}%</div>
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
  showSheet(`<h3>Цель агентства</h3>
    <div style="background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.24);border-radius:12px;padding:12px;margin-bottom:12px;font-size:12px;color:var(--hint)">В этой цели учитываются все approved доходы всех операторов за период.</div>
    <div class="field"><label>Сумма цели</label><input id="agency-goal-amount" type="number" min="0" step="1" value="${Math.round(Number(g.goal_amount||0))}"></div>
    <div class="field"><label>Начало периода</label><input id="agency-goal-from" type="date" value="${g.date_from || toIsoDate(new Date())}"></div>
    <div class="field"><label>Конец периода</label><input id="agency-goal-to" type="date" value="${g.date_to || toIsoDate(new Date())}"></div>
    <button class="sheetbtn" onclick="saveAgencyGoal()">Сохранить</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

async function saveAgencyGoal(){
  const amount = parseFloat(document.getElementById("agency-goal-amount")?.value || "0") || 0;
  const dateFrom = (document.getElementById("agency-goal-from")?.value || "").trim();
  const dateTo = (document.getElementById("agency-goal-to")?.value || "").trim();
  if(amount < 0){ toast("Сумма не может быть меньше 0"); return; }
  if(!dateFrom || !dateTo){ toast("Укажите даты"); return; }
  try{
    const r = await GoalApi.saveAgencyGoal({goal_amount:amount,date_from:dateFrom,date_to:dateTo});
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok){ toast("Ошибка: "+(d.error||"не сохранено")); return; }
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
  const rows = items.length ? items.map(x=>{
    const total=Number(x.agency_total||0);
    const goal=Number(x.goal_amount||0);
    const pct=Number(x.agency_pct||0);
    return `<div style="background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:10px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
        <div>
          <div style="font-size:12px;font-weight:900;color:#fbbf24">${fmtAgencyGoalDate(x.date_from)} - ${fmtAgencyGoalDate(x.date_to)}</div>
          <div style="font-size:10px;color:var(--hint);margin-top:3px">Завершено: ${fmtDT(x.fixed_at)}</div>
        </div>
        <div style="font-size:13px;font-weight:900;color:${total>=goal?"var(--green)":"#fbbf24"}">${pct}%</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:9px">
        <div style="background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:8px">
          <div style="font-size:9px;color:var(--hint);font-weight:900;text-transform:uppercase">Факт</div>
          <div style="font-size:16px;font-weight:900;color:var(--green)">${fmtA(total)}</div>
        </div>
        <div style="background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.22);border-radius:10px;padding:8px">
          <div style="font-size:9px;color:#fbbf24;font-weight:900;text-transform:uppercase">Цель</div>
          <div style="font-size:16px;font-weight:900;color:#fbbf24">${fmtA(goal)}</div>
        </div>
      </div>
    </div>`;
  }).join("") : `<div style="font-size:12px;color:var(--hint);padding:10px 0">Истории пока нет</div>`;
  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="font-size:14px;font-weight:900">История целей агентства</div>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Закрыть</button>
      </div>
    </div>
    <div class="journal-list">${rows}</div>
  </div>`, {fullscreen:true});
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
    return { from, to, label:`${from.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"})} — ${to.toLocaleDateString("ru-RU",{day:"2-digit",month:"short",year:"numeric"})}` };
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
    return { from, to, label:`${from.toLocaleDateString("ru-RU")} — ${to.toLocaleDateString("ru-RU")}` };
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
  renderAdminJournal();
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
    cells += `<button onclick="_adminJournalPickCalendarDate('${iso}')" style="position:relative;aspect-ratio:1;border-radius:10px;border:1px solid ${inRange?'rgba(59,130,246,.45)':'rgba(255,255,255,.08)'};background:${inRange?'rgba(37,99,235,.18)':'rgba(255,255,255,.04)'};color:${inRange?'#93c5fd':'var(--text)'};font-size:12px;font-weight:700;cursor:pointer">
      ${d}
      ${hasMark?`<span style="position:absolute;left:50%;bottom:5px;transform:translateX(-50%);width:6px;height:6px;border-radius:50%;background:#22c55e;box-shadow:0 0 6px rgba(34,197,94,.55)"></span>`:""}
    </button>`;
  }
  showSheet(`<h3>Календарь — ${_adminJournalKindLabel(kind)}</h3>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
      <button class="sheetbtn" style="max-width:56px;padding:8px 0" onclick="S.adminJournalCalMonth--;if(S.adminJournalCalMonth<0){S.adminJournalCalMonth=11;S.adminJournalCalYear--;}showAdminJournalCalendar()">‹</button>
      <div style="font-size:13px;font-weight:800">${new Date(y,m,1).toLocaleDateString("ru-RU",{month:"long",year:"numeric"})}</div>
      <button class="sheetbtn" style="max-width:56px;padding:8px 0" onclick="S.adminJournalCalMonth++;if(S.adminJournalCalMonth>11){S.adminJournalCalMonth=0;S.adminJournalCalYear++;}showAdminJournalCalendar()">›</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:6px">${wk.map(w=>`<div style="text-align:center;font-size:10px;color:var(--hint);font-weight:700">${w}</div>`).join("")}</div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${cells}</div>
    <div style="font-size:11px;color:var(--hint);margin-top:10px">Выберите период от/до.</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
      <button class="sheetbtn" onclick="S.adminJournalMode='day';S.adminJournalAnchor=S.adminJournalRangeFrom||S.adminJournalAnchor;closeSheet();renderAdminJournal()">Открыть день</button>
      <button class="sheetbtn" onclick="S.adminJournalMode='range';closeSheet();renderAdminJournal()">Применить период</button>
    </div>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`);
}

function openAdminJournal(kind){
  S.adminJournalKind = ADMIN_JOURNAL_KIND_OPTIONS.some(x=>x[0]===kind) ? kind : "all";
  S.adminJournalMode = "day";
  S.adminJournalAnchor = __TODAY_ISO;
  S.adminJournalRangeFrom = "";
  S.adminJournalRangeTo = "";
  S.adminJournalOperatorFilter = "";
  S.adminJournalModelFilter = "";
  S.adminJournalCalMonth = (new Date()).getMonth();
  S.adminJournalCalYear = (new Date()).getFullYear();
  renderAdminJournal();
}

function _adminJournalOpMatches(h){
  if(!S.adminJournalOperatorFilter) return true;
  return String(h.operatorId||"")===String(S.adminJournalOperatorFilter);
}
function _adminJournalModelMatches(h){
  if(!S.adminJournalModelFilter) return true;
  return String(h.model||"")===String(S.adminJournalModelFilter);
}
function setAdminJournalFilter(kind, value){
  if(kind==="op") S.adminJournalOperatorFilter = value || "";
  if(kind==="model") S.adminJournalModelFilter = value || "";
  if(kind==="type") S.adminJournalKind = value || "all";
  renderAdminJournal();
}

async function fetchAdminJournalRows(kind, rg){
  const from = toIsoDate(rg.from || new Date());
  const to = toIsoDate(rg.to || rg.from || new Date());
  const q = new URLSearchParams({date_from:from, date_to:to, kind:kind||"all", _ts:String(Date.now())});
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
  if(n.kind==="cancel") return {bg:"rgba(248,113,113,.07)", border:"rgba(248,113,113,.24)", color:"var(--red)", label:"Отмена"};
  if(n.isLateIncome) return {bg:"rgba(245,158,11,.08)", border:"rgba(245,158,11,.28)", color:"#fbbf24", label:"Долет"};
  if(n.kind==="kpi_info") return {bg:"rgba(139,92,246,.07)", border:"rgba(139,92,246,.24)", color:"#c4b5fd", label:"KPI"};
  if(n.typeId==="alt") return {bg:"rgba(245,158,11,.06)", border:"rgba(245,158,11,.22)", color:"#fbbf24", label:"Реквизиты"};
  return {bg:"rgba(255,255,255,.035)", border:"rgba(255,255,255,.08)", color:"var(--green)", label:"Стандарт"};
}

async function renderAdminJournal(){
  const kind = S.adminJournalKind || "all";
  const rg = _adminJournalRange();
  const modeLabel = S.adminJournalMode==="range" ? "Период" : rg.label;
  const canNext = _adminJournalCanGoNext();
  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">Журнал</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none" onclick="_adminJournalStep(-1)">‹</button>
        <div style="flex:1;text-align:center;font-size:12px;font-weight:800;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${modeLabel}</div>
        <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none;opacity:${canNext?1:.45}" ${canNext?`onclick="_adminJournalStep(1)"`:"disabled"}>›</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr auto auto;gap:8px">
        <button onclick="_adminJournalToggleMode()" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.26);color:var(--blue);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">${_adminJournalModeButtonLabel()}</button>
        <button onclick="showAdminJournalCalendar()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--text);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Календарь</button>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Закрыть</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:8px">
        <select onchange="setAdminJournalFilter('type', this.value)" style="min-width:0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
          ${ADMIN_JOURNAL_KIND_OPTIONS.map(([id,label])=>`<option value="${id}" ${String(kind)===id?"selected":""}>${label}</option>`).join("")}
        </select>
        <select onchange="setAdminJournalFilter('op', this.value)" style="min-width:0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
          <option value="">Все операторы</option>
          ${[...(OPS||[]), ...((DELETED_OPS||[]).filter(d=>!(OPS||[]).some(o=>String(o._uuid)===String(d._uuid))))].map(o=>`<option value="${o._uuid}" ${String(S.adminJournalOperatorFilter)===String(o._uuid)?"selected":""}>${escapeHtml(o.name)}${o.removed?" [уволен]":""}</option>`).join("")}
        </select>
        <select id="admin-journal-model-filter" onchange="setAdminJournalFilter('model', this.value)" style="min-width:0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
          <option value="">Все модели</option>
        </select>
      </div>
    </div>
    <div class="journal-list" id="admin-journal-list"><div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div></div>
  </div>`, { fullscreen:true });
  try{
    const all = await fetchAdminJournalRows(kind, rg);
    const modelNames = [...new Set(all.map(h=>h.model).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),"ru"));
    const modelSelect=document.getElementById("admin-journal-model-filter");
    if(modelSelect){
      modelSelect.innerHTML = `<option value="">Все модели</option>` + modelNames.map(name=>`<option value="${escapeHtml(name)}" ${String(S.adminJournalModelFilter)===String(name)?"selected":""}>${escapeHtml(name)}</option>`).join("");
    }
    const rows = all.filter(h=>_adminJournalOpMatches(h) && _adminJournalModelMatches(h));
    const listHtml = rows.length ? rows.map(n=>{
      const st=adminJournalCardStyle(n);
      const isShift=n.kind==="shift";
      const detailsLine = isShift
        ? `Период ${n.shiftPeriodStart||"—"} — ${n.shiftPeriodEnd||"—"}${(n.shiftDates||[]).length?` · ${n.shiftDates.length} дн.`:""}`
        : `${n.model||"—"} · ${n.type||"—"}${n.subtype?` · ${n.subtype}`:""}${n.amt?` · ${fmtPay(n.amt)}`:""}`;
      const extraDetailsHtml = renderIncomeNoteDetails(n.note || "", {margin:"6px 0 0", size:"10px", requisite:n.requisite});
      const lateHtml = n.isLateIncome ? `<div style="margin-top:6px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:#fbbf24;font-weight:800">Фактическое поступление: ${fmtDT(n.lateIncomeOccurredAt || n.createdAt)}</div>` : "";
      const cancelHtml = n.kind==="cancel" ? `<div style="margin-top:6px;background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:var(--red);font-weight:800">Платеж удален: ${fmtDT(n.resolvedAt || n.createdAt)}</div>` : "";
      const statusText = n.status==="approved" ? "подтверждено" : n.status==="rejected" ? "отклонено" : n.status==="dismissed" ? "закрыто" : "новое";
      return `<div style="background:${st.bg};border:1px solid ${st.border};border-radius:12px;padding:9px 10px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
          <div style="min-width:0">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span style="font-size:12px;font-weight:900">${escapeHtml(n.operator||"Оператор")}</span>
              <span style="font-size:9px;font-weight:900;color:${st.color};background:rgba(255,255,255,.06);border:1px solid ${st.border};padding:2px 7px;border-radius:999px;text-transform:uppercase">${st.label}</span>
              <span style="font-size:9px;font-weight:800;color:var(--hint);background:rgba(255,255,255,.05);padding:2px 6px;border-radius:999px">${statusText}</span>
            </div>
            <div style="font-size:11px;color:var(--text);margin-top:3px">${escapeHtml(detailsLine)}</div>
          </div>
          ${n.amt?`<div style="font-size:16px;font-weight:900;color:${st.color};white-space:nowrap">${n.kind==="cancel"?"-":"+"}${fmtPay(n.amt)}</div>`:""}
        </div>
        ${n.body?`<div style="font-size:10px;color:var(--hint);margin-top:3px">${escapeHtml(n.body)}</div>`:""}
        ${extraDetailsHtml}
        ${lateHtml}
        ${cancelHtml}
        <div style="font-size:10px;color:var(--hint);margin-top:5px">Отправка: ${fmtDT(n.createdAt)}${n.resolvedAt?` · Решение: ${fmtDT(n.resolvedAt)}`:""}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">
          ${n.screenToken?`<button onclick="openIncomeScreen('${n.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Скрин</button>`:""}
        </div>
      </div>`;
    }).join("") : `<div style="font-size:12px;color:var(--hint);padding:10px 0">Записей за выбранный период нет</div>`;
    const el=document.getElementById("admin-journal-list");
    if(el) el.innerHTML=listHtml;
  }catch(e){
    const el=document.getElementById("admin-journal-list");
    if(el) el.innerHTML=`<div style="font-size:12px;color:var(--red);padding:10px 0">Ошибка загрузки журнала</div>`;
  }
}

function showOperatorNotificationsHistory(){
  const items = (S.operatorNotifications||[]);
  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="font-size:14px;font-weight:900">История уведомлений</div>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Закрыть</button>
      </div>
    </div>
    <div class="journal-list">
      ${items.length?items.map(n=>{
        const detailsLine = n.isShift
          ? `Период ${n.shiftPeriodStart||"—"} — ${n.shiftPeriodEnd||"—"}${(n.shiftDates||[]).length?` · ${n.shiftDates.length} дн.`:""}`
          : `${n.model||"—"} · ${n.type||"—"}${n.subtype?` · ${n.subtype}`:""}${n.amount?` · ${fmtPay(n.amount)}`:""}`;
        const extraDetailsHtml = renderIncomeNoteDetails(n.note || "", {margin:"6px 0 0", size:"10px"});
        const shiftChips = n.isShift && (n.shiftDates||[]).length
          ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">${n.shiftDates.map(ds=>`<span style="font-size:10px;font-weight:700;color:var(--blue);background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.24);padding:2px 7px;border-radius:999px">${ds}</span>`).join("")}</div>`
          : "";
        return `<div style="background:${n.kind.includes('rejected')?'rgba(248,113,113,.06)':n.kind.includes('approved')?'rgba(74,222,128,.06)':'rgba(255,255,255,.03)'};border:1px solid ${n.kind.includes('rejected')?'rgba(248,113,113,.2)':n.kind.includes('approved')?'rgba(74,222,128,.2)':'rgba(255,255,255,.07)'};border-radius:12px;padding:10px;margin-bottom:8px">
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
          ${n.operatorTgId?`<button onclick="openTelegramChat(${n.operatorTgId||0},'')" style="background:rgba(14,165,233,.16);border:1px solid rgba(14,165,233,.3);color:#38bdf8;font-size:10px;font-weight:700;padding:6px 9px;border-radius:9px;cursor:pointer">✈ Telegram</button>`:""}
        </div>
      </div>`;}).join(""):`<div style="font-size:12px;color:var(--hint);padding:10px 0">Уведомлений пока нет</div>`}
    </div>
  </div>`, { fullscreen:true });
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
    return { from, to, label:`${from.toLocaleDateString("ru-RU",{day:"2-digit",month:"short"})} — ${to.toLocaleDateString("ru-RU",{day:"2-digit",month:"short",year:"numeric"})}` };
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
    return { from, to, label:`${from.toLocaleDateString("ru-RU")} — ${to.toLocaleDateString("ru-RU")}` };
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

function showOperatorJournalCalendar(){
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
    cells += `<button onclick="_operatorJournalPickCalendarDate('${iso}')" style="position:relative;aspect-ratio:1;border-radius:10px;border:1px solid ${inRange?'rgba(59,130,246,.45)':'rgba(255,255,255,.08)'};background:${inRange?'rgba(37,99,235,.18)':'rgba(255,255,255,.04)'};color:${inRange?'#93c5fd':'var(--text)'};font-size:12px;font-weight:700;cursor:pointer">
      ${d}
      ${marked?`<span style="position:absolute;right:6px;top:5px;width:5px;height:5px;border-radius:999px;background:#fbbf24"></span>`:""}
    </button>`;
  }
  showSheet(`<h3>Календарь — ${_adminJournalKindLabel(kind)}</h3>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
      <button class="sheetbtn" style="max-width:56px;padding:8px 0" onclick="S.operatorJournalCalMonth--;if(S.operatorJournalCalMonth<0){S.operatorJournalCalMonth=11;S.operatorJournalCalYear--;}showOperatorJournalCalendar()">‹</button>
      <div style="flex:1;text-align:center;font-size:13px;font-weight:900">${new Date(y,m,1).toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</div>
      <button class="sheetbtn" style="max-width:56px;padding:8px 0" onclick="S.operatorJournalCalMonth++;if(S.operatorJournalCalMonth>11){S.operatorJournalCalMonth=0;S.operatorJournalCalYear++;}showOperatorJournalCalendar()">›</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin-bottom:6px">${wk.map(x=>`<div style="text-align:center;font-size:10px;color:var(--hint)">${x}</div>`).join("")}</div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px">${cells}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px">
      <button class="sheetbtn" onclick="S.operatorJournalMode='day';S.operatorJournalAnchor=S.operatorJournalRangeFrom||S.operatorJournalAnchor;closeSheet();renderOperatorJournal()">Открыть день</button>
      <button class="sheetbtn" onclick="S.operatorJournalMode='range';closeSheet();renderOperatorJournal()">Применить период</button>
    </div>
    <button class="sheetbtn cancel" onclick="closeSheet()">Закрыть</button>`, {fullscreen:true});
}

function openOperatorJournal(kind){
  S.operatorJournalKind = ADMIN_JOURNAL_KIND_OPTIONS.some(x=>x[0]===kind) ? kind : "all";
  S.operatorJournalMode = "day";
  S.operatorJournalAnchor = __TODAY_ISO;
  S.operatorJournalRangeFrom = "";
  S.operatorJournalRangeTo = "";
  S.operatorJournalModelFilter = "";
  S.operatorJournalCalMonth = (new Date()).getMonth();
  S.operatorJournalCalYear = (new Date()).getFullYear();
  renderOperatorJournal();
}

function _operatorJournalModelMatches(h){
  if(!S.operatorJournalModelFilter) return true;
  return String(h.model||"")===String(S.operatorJournalModelFilter);
}

function setOperatorJournalFilter(kind, value){
  if(kind==="model") S.operatorJournalModelFilter = value || "";
  if(kind==="type") S.operatorJournalKind = value || "all";
  renderOperatorJournal();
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

async function renderOperatorJournal(){
  const kind = S.operatorJournalKind || "all";
  const rg = _operatorJournalRange();
  const modeLabel = S.operatorJournalMode==="range" ? "Период" : rg.label;
  const canNext = _operatorJournalCanGoNext();
  showSheet(`<div class="journal-shell">
    <div class="journal-header">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px">
        <div style="font-size:14px;font-weight:900">Журнал</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none" onclick="_operatorJournalStep(-1)">‹</button>
        <div style="flex:1;text-align:center;font-size:12px;font-weight:800;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${modeLabel}</div>
        <button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none;opacity:${canNext?1:.45}" ${canNext?`onclick="_operatorJournalStep(1)"`:"disabled"}>›</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr auto auto;gap:8px">
        <button onclick="_operatorJournalToggleMode()" style="background:rgba(37,99,235,.14);border:1px solid rgba(37,99,235,.26);color:var(--blue);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">${_operatorJournalModeButtonLabel()}</button>
        <button onclick="showOperatorJournalCalendar()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--text);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Календарь</button>
        <button onclick="closeSheet()" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--hint);font-size:11px;font-weight:800;padding:8px 10px;border-radius:10px;cursor:pointer">Закрыть</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">
        <select onchange="setOperatorJournalFilter('type', this.value)" style="min-width:0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
          ${ADMIN_JOURNAL_KIND_OPTIONS.map(([id,label])=>`<option value="${id}" ${String(kind)===id?"selected":""}>${label}</option>`).join("")}
        </select>
        <select id="operator-journal-model-filter" onchange="setOperatorJournalFilter('model', this.value)" style="min-width:0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--text);font-size:11px;font-weight:800;padding:8px 9px;border-radius:10px;outline:none">
          <option value="">Все модели</option>
        </select>
      </div>
    </div>
    <div class="journal-list" id="operator-journal-list"><div style="font-size:12px;color:var(--hint);padding:12px 4px">Загрузка...</div></div>
  </div>`, { fullscreen:true });
  try{
    const all = await fetchOperatorJournalRows(kind, rg);
    const modelNames = [...new Set(all.map(h=>h.model).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),"ru"));
    const modelSelect=document.getElementById("operator-journal-model-filter");
    if(modelSelect){
      modelSelect.innerHTML = `<option value="">Все модели</option>` + modelNames.map(name=>`<option value="${escapeHtml(name)}" ${String(S.operatorJournalModelFilter)===String(name)?"selected":""}>${escapeHtml(name)}</option>`).join("");
    }
    const rows = all.filter(h=>_operatorJournalModelMatches(h));
    const listHtml = rows.length ? rows.map(n=>{
      const st=adminJournalCardStyle(n);
      const detailsLine = `${n.model||"—"} · ${n.type||"—"}${n.subtype?` · ${n.subtype}`:""}${n.amt?` · ${fmtPay(n.amt)}`:""}`;
      const extraDetailsHtml = renderIncomeNoteDetails(n.note || "", {margin:"6px 0 0", size:"10px", requisite:n.requisite});
      const lateHtml = n.isLateIncome ? `<div style="margin-top:6px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:#fbbf24;font-weight:800">Фактическое поступление: ${fmtDT(n.lateIncomeOccurredAt || n.createdAt)}</div>` : "";
      const cancelHtml = n.kind==="cancel" ? `<div style="margin-top:6px;background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.24);border-radius:9px;padding:6px 8px;font-size:10px;color:var(--red);font-weight:800">Платеж удален: ${fmtDT(n.resolvedAt || n.createdAt)}</div>` : "";
      const statusText = n.status==="approved" ? "подтверждено" : n.status==="rejected" ? "отклонено" : n.status==="dismissed" ? "закрыто" : n.status==="pending_admin" ? "на подтверждении" : "новое";
      return `<div style="background:${st.bg};border:1px solid ${st.border};border-radius:12px;padding:9px 10px;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
          <div style="min-width:0">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span style="font-size:12px;font-weight:900">${escapeHtml(n.operator||"Оператор")}</span>
              <span style="font-size:9px;font-weight:900;color:${st.color};background:rgba(255,255,255,.06);border:1px solid ${st.border};padding:2px 7px;border-radius:999px;text-transform:uppercase">${st.label}</span>
              <span style="font-size:9px;font-weight:800;color:var(--hint);background:rgba(255,255,255,.05);padding:2px 6px;border-radius:999px">${statusText}</span>
            </div>
            <div style="font-size:11px;color:var(--text);margin-top:3px">${escapeHtml(detailsLine)}</div>
          </div>
          ${n.amt?`<div style="font-size:16px;font-weight:900;color:${st.color};white-space:nowrap">${n.kind==="cancel"?"-":"+"}${fmtPay(n.amt)}</div>`:""}
        </div>
        ${n.body?`<div style="font-size:10px;color:var(--hint);margin-top:3px">${escapeHtml(n.body)}</div>`:""}
        ${extraDetailsHtml}
        ${lateHtml}
        ${cancelHtml}
        <div style="font-size:10px;color:var(--hint);margin-top:5px">Отправка: ${fmtDT(n.createdAt)}${n.resolvedAt?` · Решение: ${fmtDT(n.resolvedAt)}`:""}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">
          ${n.screenToken?`<button onclick="openIncomeScreen('${n.screenToken}')" style="background:rgba(37,99,235,.16);border:1px solid rgba(37,99,235,.28);color:var(--blue);font-size:10px;font-weight:700;padding:5px 8px;border-radius:8px;cursor:pointer">Скрин</button>`:""}
        </div>
      </div>`;
    }).join("") : `<div style="font-size:12px;color:var(--hint);padding:10px 0">Записей за выбранный период нет</div>`;
    const el=document.getElementById("operator-journal-list");
    if(el) el.innerHTML=listHtml;
  }catch(e){
    const el=document.getElementById("operator-journal-list");
    if(el) el.innerHTML=`<div style="font-size:12px;color:var(--red);padding:10px 0">Ошибка загрузки журнала</div>`;
  }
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
  const remainToGoal = Math.max(0, TEAM_GOAL - totalCurrentMonth);
  const daysToGoal = avg > 0 ? Math.ceil(remainToGoal / avg) : null;
  const left = Math.max(0, daysInMon - daysPassed);
  return { avg, projected, remainToGoal, daysToGoal, left };
}
