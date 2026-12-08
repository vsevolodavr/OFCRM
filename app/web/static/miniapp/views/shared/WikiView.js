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
    <div class="ds-page-title">📚 Обучение и вики</div>

    <div class="card ds-wiki-card">
      <div class="ct">Темы</div>
      <div class="ds-wiki-topics">
        ${WIKI_TOPICS.map(t=>`
          <button class="ds-wiki-topic" onclick="toast('Раздел в разработке 🛠')">
            <div class="ds-wiki-topic-icon">${t.icon}</div>
            <div class="ds-wiki-topic-title">${t.title}</div>
            <div class="ds-wiki-topic-sub">${t.sub}</div>
          </button>`).join("")}
      </div>
    </div>

    <div class="card">
      <div class="ds-wiki-head">
        <div class="ct ds-wiki-heading">👋 Онбординг новичка</div>
        <button class="ds-primary-button" onclick="toast('Онбординг в разработке 🛠')">Начать →</button>
      </div>
      ${ONBOARDING_STEPS.map((s,i)=>`
        <div class="ds-wiki-step${i===ONBOARDING_STEPS.length-1?" is-last":""}">
          <div class="ds-wiki-step-number">${s.n}</div>
          <div class="ds-wiki-step-copy">
            <div class="ds-wiki-step-title">${s.title}</div>
            <div class="ds-wiki-step-desc">${s.desc}</div>
          </div>
        </div>`).join("")}
    </div>`;
}

