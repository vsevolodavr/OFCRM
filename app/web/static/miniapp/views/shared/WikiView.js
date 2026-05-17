// WIKI / ОБУЧЕНИЕ
// ═══════════════════════════════════════════════════════════════
const WIKI_TOPICS = [
  {icon:"💬", title:"Как отвечать новым фанам",   sub:"Первый контакт, разогрев, удержание"},
  {icon:"🎭", title:"Тон и стиль моделей",        sub:"Персонажи, голос, эмоции"},
  {icon:"💸", title:"Скрипты продаж PPV",          sub:"Питч, дожим, апсейл"},
  {icon:"🧠", title:"Работа с токсичными",         sub:"Границы, бан, разрядка конфликта"},
  {icon:"📋", title:"Чеклист смены",               sub:"Что проверить при открытии и закрытии"},
  {icon:"🏆", title:"KPI и лесенки",               sub:"Механика целей и бонусов"},
];
const ONBOARDING_STEPS = [
  {n:"01", title:"Знакомство с системой",   desc:"Как устроен бот, панель и мини-апп"},
  {n:"02", title:"Первая смена",            desc:"Вход, выход, что делать в начале дня"},
  {n:"03", title:"Внесение дохода",         desc:"Стандарт, KPI, альт — разбор типов"},
  {n:"04", title:"Работа с целями",         desc:"Как читать прогресс и планировать день"},
  {n:"05", title:"Правила и политики",      desc:"Чего нельзя, что обязательно, санкции"},
];
function renderWiki(){
  document.getElementById("page-wiki").innerHTML=`
    <button class="backbtn" onclick="goPage('profile')">← Назад</button>
    <div style="font-weight:700;font-size:18px;margin-bottom:16px">📚 Обучение и вики</div>

    <div class="card" style="margin-bottom:10px">
      <div class="ct">Темы</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        ${WIKI_TOPICS.map(t=>`
          <button onclick="toast('Раздел в разработке 🛠')" style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px 10px;text-align:left;cursor:pointer;color:var(--text)">
            <div style="font-size:22px;margin-bottom:6px">${t.icon}</div>
            <div style="font-size:12px;font-weight:600;line-height:1.3;margin-bottom:3px">${t.title}</div>
            <div style="font-size:10px;color:var(--hint);line-height:1.3">${t.sub}</div>
          </button>`).join("")}
      </div>
    </div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <div class="ct" style="margin:0">👋 Онбординг новичка</div>
        <button onclick="toast('Онбординг в разработке 🛠')" style="background:var(--btn);color:#fff;border:none;border-radius:8px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer">Начать →</button>
      </div>
      ${ONBOARDING_STEPS.map((s,i)=>`
        <div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.05)${i===ONBOARDING_STEPS.length-1?";border:none":""}">
          <div style="width:32px;height:32px;border-radius:50%;background:rgba(37,99,235,.2);color:var(--blue);font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">${s.n}</div>
          <div>
            <div style="font-size:13px;font-weight:600">${s.title}</div>
            <div style="font-size:11px;color:var(--hint);margin-top:2px">${s.desc}</div>
          </div>
        </div>`).join("")}
    </div>`;
}

