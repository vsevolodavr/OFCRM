// Owner Dashboard v2 — static UI mock (design from owner dashboard v2.html)
let __ownerDashActiveRadar = null;

const OWNER_DASHBOARD_HTML = `<div class="phone-wrap"><div class="phone">
<!-- HEADER -->
  <div class="header">
    <div class="header-left">
      <div class="logo-dot">M</div>
      <div>
        <div class="header-title">Owner Dashboard</div>
        <div class="header-sub">Июнь 2026</div>
      </div>
    </div>
    <div class="header-right">
      <div class="period-badge">Июнь ▾</div>
      <div class="alert-btn" onclick="scrollToAlerts()">
        🔔
        <div class="alert-dot"></div>
      </div>
    </div>
  </div>

  <div class="scroll-area">

    <!-- ── AGENCY HEALTH ── -->
    <div class="section-label">Agency Health</div>
    <div class="health-wrap">
      <div class="health-card">
        <div class="health-item">
          <div class="health-dot" style="background:var(--green)"></div>
          <span>Доход</span>
        </div>
        <div class="health-item">
          <div class="health-dot" style="background:var(--green)"></div>
          <span>Ликвидность</span>
        </div>
        <div class="health-item">
          <div class="health-dot" style="background:var(--gold)"></div>
          <span>План 87%</span>
        </div>
        <div class="health-item">
          <div class="health-dot" style="background:var(--red)"></div>
          <span>Diana ↓</span>
        </div>
      </div>
    </div>

    <!-- ── RADAR ── -->
    <div class="section-label">Radar</div>
    <div class="radar-wrap">
      <div class="radar-grid">

        <div class="radar-card" style="--accent-color: var(--blue)" onclick="toggleRadar('today')">
          <div class="radar-card-icon">📅</div>
          <div class="radar-card-label">Сегодня</div>
          <div class="radar-card-value">$3 420</div>
          <div class="radar-card-sub"><span class="badge-up">↑ +12%</span> vs вчера</div>
        </div>

        <div class="radar-card" style="--accent-color: var(--text3)" onclick="toggleRadar('yesterday')">
          <div class="radar-card-icon">📆</div>
          <div class="radar-card-label">Вчера</div>
          <div class="radar-card-value">$3 051</div>
          <div class="radar-card-sub"><span class="badge-down">↓ −3%</span> vs позавчера</div>
        </div>

        <div class="radar-card" style="--accent-color: var(--gold)" onclick="toggleRadar('pace')">
          <div class="radar-card-icon">⚡</div>
          <div class="radar-card-label">Темп</div>
          <div class="radar-card-value gold">87%</div>
          <div class="radar-card-sub">плана месяца</div>
        </div>

        <div class="radar-card" style="--accent-color: var(--green)" onclick="toggleRadar('forecast')">
          <div class="radar-card-icon">🎯</div>
          <div class="radar-card-label">Прогноз</div>
          <div class="radar-card-value green">$78.2K</div>
          <div class="radar-card-sub">из $90K цели</div>
        </div>

      </div>

      <!-- Expand panels -->
      <div class="radar-expand" id="radar-today">
        <div class="radar-expand-inner">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--text3);margin-bottom:12px">Чатеры сегодня</div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:rgba(34,197,94,0.15);color:var(--green)">АМ</div>
            <div>
              <div class="chatter-name">Alex M.</div>
              <div class="chatter-meta">OnlyFans · Binance</div>
            </div>
            <div class="chatter-right">
              <div class="chatter-val green">$890</div>
              <div class="chatter-pct badge-up">↑ 118%</div>
              <div class="mini-bar-wrap"><div class="mini-bar-fill" style="width:95%;background:var(--green)"></div></div>
            </div>
          </div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:rgba(99,102,241,0.15);color:var(--blue)">МК</div>
            <div>
              <div class="chatter-name">Maria K.</div>
              <div class="chatter-meta">OnlyFans · PayPal</div>
            </div>
            <div class="chatter-right">
              <div class="chatter-val" style="color:var(--blue)">$741</div>
              <div class="chatter-pct" style="color:var(--blue)">↑ 98%</div>
              <div class="mini-bar-wrap"><div class="mini-bar-fill" style="width:78%;background:var(--blue)"></div></div>
            </div>
          </div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:rgba(245,158,11,0.15);color:var(--gold)">ВС</div>
            <div>
              <div class="chatter-name">Влад С.</div>
              <div class="chatter-meta">Fansly · USDT</div>
            </div>
            <div class="chatter-right">
              <div class="chatter-val gold">$612</div>
              <div class="chatter-pct badge-down">↓ 74%</div>
              <div class="mini-bar-wrap"><div class="mini-bar-fill" style="width:61%;background:var(--gold)"></div></div>
            </div>
          </div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:var(--red-dim);color:var(--red)">ДП</div>
            <div>
              <div class="chatter-name">Дима П.</div>
              <div class="chatter-meta">OnlyFans · PayPal</div>
            </div>
            <div class="chatter-right">
              <div class="chatter-val red">$398</div>
              <div class="chatter-pct badge-down">↓ 48%</div>
              <div class="mini-bar-wrap"><div class="mini-bar-fill" style="width:40%;background:var(--red)"></div></div>
            </div>
          </div>
        </div>
      </div>

      <div class="radar-expand" id="radar-yesterday">
        <div class="radar-expand-inner">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--text3);margin-bottom:12px">Чатеры вчера</div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:rgba(34,197,94,0.15);color:var(--green)">АМ</div>
            <div><div class="chatter-name">Alex M.</div><div class="chatter-meta">OnlyFans</div></div>
            <div class="chatter-right"><div class="chatter-val green">$795</div><div class="mini-bar-wrap"><div class="mini-bar-fill" style="width:83%;background:var(--green)"></div></div></div>
          </div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:rgba(99,102,241,0.15);color:var(--blue)">МК</div>
            <div><div class="chatter-name">Maria K.</div><div class="chatter-meta">OnlyFans</div></div>
            <div class="chatter-right"><div class="chatter-val" style="color:var(--blue)">$756</div><div class="mini-bar-wrap"><div class="mini-bar-fill" style="width:79%;background:var(--blue)"></div></div></div>
          </div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:rgba(245,158,11,0.15);color:var(--gold)">ВС</div>
            <div><div class="chatter-name">Влад С.</div><div class="chatter-meta">Fansly</div></div>
            <div class="chatter-right"><div class="chatter-val gold">$830</div><div class="mini-bar-wrap"><div class="mini-bar-fill" style="width:87%;background:var(--gold)"></div></div></div>
          </div>
        </div>
      </div>

      <div class="radar-expand" id="radar-pace">
        <div class="radar-expand-inner">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--green);margin-bottom:10px">🏃 Обгоняют план</div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:rgba(34,197,94,0.15);color:var(--green)">АМ</div>
            <div><div class="chatter-name">Alex M.</div><div class="chatter-meta">Цель $22 000</div></div>
            <div class="chatter-right"><div class="chatter-val green">$19 800</div><div class="chatter-pct badge-up">118%</div></div>
          </div>
          <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--gold);margin:12px 0 10px">⚡ Идут в темп</div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:rgba(99,102,241,0.15);color:var(--blue)">МК</div>
            <div><div class="chatter-name">Maria K.</div><div class="chatter-meta">Цель $20 000</div></div>
            <div class="chatter-right"><div class="chatter-val" style="color:var(--blue)">$18 200</div><div class="chatter-pct" style="color:var(--blue)">91%</div></div>
          </div>
          <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--red);margin:12px 0 10px">⚠️ Отстают</div>
          <div class="chatter-row">
            <div class="chatter-avatar" style="background:var(--red-dim);color:var(--red)">ВС</div>
            <div><div class="chatter-name">Влад С.</div><div class="chatter-meta">Цель $18 000</div></div>
            <div class="chatter-right"><div class="chatter-val red">$13 320</div><div class="chatter-pct badge-down">74%  −$4 680</div></div>
          </div>
        </div>
      </div>

      <div class="radar-expand" id="radar-forecast">
        <div class="radar-expand-inner">
          <div class="forecast-block">
            <div class="forecast-label">Если ничего не менять</div>
            <div class="forecast-row"><span class="forecast-key">Доход месяца</span><span class="forecast-val">$78 200</span></div>
            <div class="forecast-row"><span class="forecast-key">Чистая прибыль</span><span class="forecast-val">$31 400</span></div>
            <div class="forecast-row"><span class="forecast-key">Выполнение плана</span><span class="forecast-val">87%</span></div>
            <div class="forecast-need">
              <div class="forecast-need-title">Чтобы выполнить план</div>
              <div class="forecast-need-row"><span class="dim">Ещё нужно</span><span class="fval">$11 800</span></div>
              <div class="forecast-need-row"><span class="dim">Дней осталось</span><span class="fval">18</span></div>
              <div class="forecast-need-row"><span class="dim">Нужно в день</span><span class="fval">$655</span></div>
            </div>
          </div>
        </div>
      </div>

    </div><!-- /radar-wrap -->

    <!-- ── AGENCY SNAPSHOT ── -->
    <div class="section-label">Финансовый снимок</div>
    <div class="snapshot-wrap">
      <div class="snapshot-grid">
        <div class="snap-card" style="--snap-color: var(--green)">
          <div class="snap-icon">💰</div>
          <div class="snap-label">Выручка</div>
          <div class="snap-value">$54K</div>
          <div class="snap-sub"><span class="badge-up">↑ +14%</span> <span class="dim">vs май</span></div>
        </div>
        <div class="snap-card" style="--snap-color: var(--blue)">
          <div class="snap-icon">📈</div>
          <div class="snap-label">Чистая прибыль</div>
          <div class="snap-value green">$21.8K</div>
          <div class="snap-sub"><span class="margin-chip">40.4%</span></div>
        </div>
        <div class="snap-card" style="--snap-color: var(--gold)">
          <div class="snap-icon">🏦</div>
          <div class="snap-label">Ликвидность</div>
          <div class="snap-value gold">$38.4K</div>
          <div class="snap-sub"><span class="dim">все кошельки</span></div>
        </div>
        <div class="snap-card" style="--snap-color: var(--gold)">
          <div class="snap-icon">🎯</div>
          <div class="snap-label">Выполнение</div>
          <div class="snap-value">87%</div>
          <div class="snap-sub"><span class="dim">из $90 000</span></div>
        </div>
      </div>
    </div>

    <!-- ── PROFIT WATERFALL ── -->
    <div class="section-label">Profit Waterfall</div>
    <div class="waterfall-wrap">
      <div class="waterfall-card">
        <div class="wf-row">
          <div class="wf-arrow">▶</div>
          <div class="wf-label">Выручка</div>
          <div class="wf-bar-wrap"><div class="wf-bar" style="width:100%;background:var(--green)"></div></div>
          <div class="wf-value green">$54 000</div>
        </div>
        <div class="wf-row">
          <div class="wf-arrow">↓</div>
          <div class="wf-label">Зарплаты</div>
          <div class="wf-bar-wrap"><div class="wf-bar" style="width:48%;background:var(--red)"></div></div>
          <div class="wf-value red">−$18 500</div>
        </div>
        <div class="wf-row">
          <div class="wf-arrow">↓</div>
          <div class="wf-label">Расходы</div>
          <div class="wf-bar-wrap"><div class="wf-bar" style="width:22%;background:var(--red)"></div></div>
          <div class="wf-value red">−$13 700</div>
        </div>
        <div class="wf-row wf-total">
          <div class="wf-arrow">★</div>
          <div class="wf-label">Чистая прибыль</div>
          <div class="wf-bar-wrap"><div class="wf-bar" style="width:40%;background:var(--green)"></div></div>
          <div class="wf-value">$21 800 <span class="margin-chip">40%</span></div>
        </div>
      </div>
    </div>

    <!-- ── MONEY MAP ── -->
    <div class="section-label">Money Map</div>
    <div class="money-wrap">
      <div class="money-total">
        <div>
          <div class="money-total-label">Всего в системе</div>
        </div>
        <div class="money-total-val">$38 420</div>
      </div>
      <div class="wallet-list">

        <div class="wallet-item" id="wallet-binance">
          <div class="wallet-header" onclick="toggleWallet('binance')">
            <div class="wallet-icon" style="background:rgba(243,186,47,0.12)">🟡</div>
            <div>
              <div class="wallet-name">Binance / USDT</div>
              <div class="wallet-count">2 кошелька</div>
            </div>
            <div class="wallet-balance gold">$14 200</div>
            <div class="wallet-chevron">▼</div>
          </div>
          <div class="wallet-accounts">
            <div class="account-row">
              <div class="status-dot" style="background:var(--green)"></div>
              <div class="account-name">Main Wallet</div>
              <div class="acc-bar-wrap"><div class="acc-bar" style="width:80%;background:var(--gold)"></div></div>
              <div class="account-balance gold">$11 400</div>
            </div>
            <div class="account-row">
              <div class="status-dot" style="background:var(--green)"></div>
              <div class="account-name">Reserve</div>
              <div class="acc-bar-wrap"><div class="acc-bar" style="width:20%;background:var(--gold)"></div></div>
              <div class="account-balance gold">$2 800</div>
            </div>
          </div>
        </div>

        <div class="wallet-item" id="wallet-paypal">
          <div class="wallet-header" onclick="toggleWallet('paypal')">
            <div class="wallet-icon" style="background:rgba(0,112,240,0.1)">🔵</div>
            <div>
              <div class="wallet-name">PayPal</div>
              <div class="wallet-count">4 аккаунта</div>
            </div>
            <div class="wallet-balance" style="color:#4A9EFF">$9 620</div>
            <div class="wallet-chevron">▼</div>
          </div>
          <div class="wallet-accounts">
            <div class="account-row">
              <div class="status-dot" style="background:var(--green)"></div>
              <div class="account-name">filinavaleriia7</div>
              <div class="acc-bar-wrap"><div class="acc-bar" style="width:70%;background:#4A9EFF"></div></div>
              <div class="account-balance" style="color:#4A9EFF">$3 200</div>
            </div>
            <div class="account-row">
              <div class="status-dot" style="background:var(--green)"></div>
              <div class="account-name">glushak506</div>
              <div class="acc-bar-wrap"><div class="acc-bar" style="width:45%;background:#4A9EFF"></div></div>
              <div class="account-balance" style="color:#4A9EFF">$2 780</div>
            </div>
            <div class="account-row">
              <div class="status-dot" style="background:var(--gold)"></div>
              <div class="account-name">hottiebird69</div>
              <div class="acc-bar-wrap"><div class="acc-bar" style="width:35%;background:#4A9EFF"></div></div>
              <div class="account-balance" style="color:#4A9EFF">$2 140</div>
            </div>
            <div class="account-row">
              <div class="status-dot" style="background:var(--red)"></div>
              <div class="account-name">anastasia.shulyak</div>
              <div class="acc-bar-wrap"><div class="acc-bar" style="width:10%;background:var(--red)"></div></div>
              <div class="account-balance red">$1 500</div>
            </div>
          </div>
        </div>

        <div class="wallet-item" id="wallet-paxum">
          <div class="wallet-header" onclick="toggleWallet('paxum')">
            <div class="wallet-icon" style="background:rgba(34,197,94,0.1)">🟢</div>
            <div>
              <div class="wallet-name">Paxum</div>
              <div class="wallet-count">1 аккаунт</div>
            </div>
            <div class="wallet-balance green">$4 100</div>
            <div class="wallet-chevron">▼</div>
          </div>
          <div class="wallet-accounts">
            <div class="account-row">
              <div class="status-dot" style="background:var(--green)"></div>
              <div class="account-name">agency@paxum.com</div>
              <div class="acc-bar-wrap"><div class="acc-bar" style="width:90%;background:var(--green)"></div></div>
              <div class="account-balance green">$4 100</div>
            </div>
          </div>
        </div>

        <div class="wallet-item" id="wallet-of">
          <div class="wallet-header" onclick="toggleWallet('of')">
            <div class="wallet-icon" style="background:rgba(0,174,239,0.1)">💎</div>
            <div>
              <div class="wallet-name">OnlyFans балансы</div>
              <div class="wallet-count">7 моделей</div>
            </div>
            <div class="wallet-balance" style="color:#00AEFF">$10 500</div>
            <div class="wallet-chevron">▼</div>
          </div>
          <div class="wallet-accounts">
            <div class="account-row"><div class="status-dot" style="background:var(--green)"></div><div class="account-name">Alex Ginger</div><div class="acc-bar-wrap"><div class="acc-bar" style="width:85%;background:#00AEFF"></div></div><div class="account-balance" style="color:#00AEFF">$2 900</div></div>
            <div class="account-row"><div class="status-dot" style="background:var(--green)"></div><div class="account-name">Sandra Fox</div><div class="acc-bar-wrap"><div class="acc-bar" style="width:70%;background:#00AEFF"></div></div><div class="account-balance" style="color:#00AEFF">$2 400</div></div>
            <div class="account-row"><div class="status-dot" style="background:var(--green)"></div><div class="account-name">IZA NOIR</div><div class="acc-bar-wrap"><div class="acc-bar" style="width:50%;background:#00AEFF"></div></div><div class="account-balance" style="color:#00AEFF">$1 800</div></div>
            <div class="account-row"><div class="status-dot" style="background:var(--gold)"></div><div class="account-name">Diana</div><div class="acc-bar-wrap"><div class="acc-bar" style="width:30%;background:var(--red)"></div></div><div class="account-balance red">$900</div></div>
            <div class="account-row"><div class="status-dot" style="background:var(--green)"></div><div class="account-name">Lily Cutie</div><div class="acc-bar-wrap"><div class="acc-bar" style="width:55%;background:#00AEFF"></div></div><div class="account-balance" style="color:#00AEFF">$1 200</div></div>
            <div class="account-row"><div class="status-dot" style="background:var(--green)"></div><div class="account-name">Lena Belle</div><div class="acc-bar-wrap"><div class="acc-bar" style="width:25%;background:#00AEFF"></div></div><div class="account-balance" style="color:#00AEFF">$800</div></div>
            <div class="account-row"><div class="status-dot" style="background:var(--green)"></div><div class="account-name">Dear Alex</div><div class="acc-bar-wrap"><div class="acc-bar" style="width:15%;background:#00AEFF"></div></div><div class="account-balance" style="color:#00AEFF">$500</div></div>
          </div>
        </div>

      </div>
    </div>

    <!-- ── OWNER ALERTS ── -->
    <div class="section-label" id="alerts-anchor">Owner Alerts</div>
    <div class="alerts-wrap">
      <div class="alert-card">
        <div class="alert-item alert-critical">
          <div class="alert-icon">🔴</div>
          <div class="alert-text">
            <div class="alert-title">Diana — маржа упала до 12%</div>
            <div class="alert-desc">Порог: 20%. Нужно пересмотреть расходы модели</div>
          </div>
          <div class="alert-time">сейчас</div>
        </div>
        <div class="alert-item alert-warn">
          <div class="alert-icon">🟡</div>
          <div class="alert-text">
            <div class="alert-title">Влад С. отстаёт на 26%</div>
            <div class="alert-desc">$13 320 из $18 000 цели. Осталось 18 дней</div>
          </div>
          <div class="alert-time">1ч назад</div>
        </div>
        <div class="alert-item alert-warn">
          <div class="alert-icon">🟡</div>
          <div class="alert-text">
            <div class="alert-title">PayPal №2 не выводился 6 дней</div>
            <div class="alert-desc">Баланс $1 500. Рекомендуется вывод</div>
          </div>
          <div class="alert-time">6д назад</div>
        </div>
        <div class="alert-item alert-info">
          <div class="alert-icon">🔵</div>
          <div class="alert-text">
            <div class="alert-title">Прогноз ниже цели месяца</div>
            <div class="alert-desc">$78 200 из $90 000. Дефицит $11 800</div>
          </div>
          <div class="alert-time">сегодня</div>
        </div>
      </div>
    </div>

    <!-- ── TOP / BOTTOM ── -->
    <div class="section-label">Top / Bottom</div>
    <div class="topbot-wrap">
      <div class="topbot-tabs">
        <div class="tb-tab active" onclick="switchTab(this,'models')">Модели</div>
        <div class="tb-tab" onclick="switchTab(this,'chatters')">Чатеры</div>
      </div>

      <div class="tb-panel active" id="tab-models">
        <div class="tb-card">
          <div style="padding:8px 14px 4px;font-size:10px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--green)">Топ</div>
          <div class="tb-row">
            <div class="tb-rank gold-rank">1</div>
            <div class="tb-name">Alex Ginger</div>
            <div class="tb-right"><div class="tb-val green">$14 200</div><div class="tb-margin green">Маржа 52%</div></div>
          </div>
          <div class="tb-row">
            <div class="tb-rank silver-rank">2</div>
            <div class="tb-name">Sandra Fox</div>
            <div class="tb-right"><div class="tb-val green">$12 800</div><div class="tb-margin green">Маржа 47%</div></div>
          </div>
          <div class="tb-row">
            <div class="tb-rank bronze-rank">3</div>
            <div class="tb-name">IZA NOIR</div>
            <div class="tb-right"><div class="tb-val green">$9 400</div><div class="tb-margin green">Маржа 44%</div></div>
          </div>
          <div style="padding:8px 14px 4px;font-size:10px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--red);border-top:1px solid var(--border)">Аутсайдеры</div>
          <div class="tb-row">
            <div class="tb-rank bad-rank">↓</div>
            <div class="tb-name">Diana</div>
            <div class="tb-right"><div class="tb-val red">$3 100</div><div class="tb-margin red">Маржа 12%</div></div>
          </div>
          <div class="tb-row">
            <div class="tb-rank bad-rank">↓</div>
            <div class="tb-name">Lena Belle</div>
            <div class="tb-right"><div class="tb-val red">$4 200</div><div class="tb-margin red">Маржа 21%</div></div>
          </div>
        </div>
      </div>

      <div class="tb-panel" id="tab-chatters">
        <div class="tb-card">
          <div style="padding:8px 14px 4px;font-size:10px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--green)">Топ чатеры</div>
          <div class="tb-row">
            <div class="tb-rank gold-rank">1</div>
            <div class="tb-name">Alex M.</div>
            <div class="tb-right"><div class="tb-val green">$19 800</div><div class="tb-margin badge-up">↑ 118%</div></div>
          </div>
          <div class="tb-row">
            <div class="tb-rank silver-rank">2</div>
            <div class="tb-name">Maria K.</div>
            <div class="tb-right"><div class="tb-val" style="color:var(--blue)">$18 200</div><div class="tb-margin" style="color:var(--blue)">91%</div></div>
          </div>
          <div style="padding:8px 14px 4px;font-size:10px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--red);border-top:1px solid var(--border)">Отстают</div>
          <div class="tb-row">
            <div class="tb-rank bad-rank">↓</div>
            <div class="tb-name">Влад С.</div>
            <div class="tb-right"><div class="tb-val red">$13 320</div><div class="tb-margin badge-down">↓ 74%</div></div>
          </div>
          <div class="tb-row">
            <div class="tb-rank bad-rank">↓</div>
            <div class="tb-name">Дима П.</div>
            <div class="tb-right"><div class="tb-val red">$9 600</div><div class="tb-margin badge-down">↓ 53%</div></div>
          </div>
        </div>
      </div>
    </div>

    <!-- ── FORECAST BOTTOM ── -->
    <div class="section-label">Прогноз месяца</div>
    <div class="forecast-wrap">
      <div class="fc-card">
        <div class="fc-header">
          <div class="fc-header-label">Если ничего не менять</div>
          <div class="fc-header-badge">87% плана</div>
        </div>
        <div class="fc-row"><span class="fc-key">Доход</span><span class="fc-val">$78 200</span></div>
        <div class="fc-row"><span class="fc-key">Прибыль</span><span class="fc-val">$31 400</span></div>
        <div class="fc-row" style="border-bottom:none"><span class="fc-key">Выполнение</span><span class="fc-val">87%</span></div>
        <div class="fc-divider">
          <div class="fc-div-label">Чтобы выполнить план</div>
          <div class="fc-div-row"><span class="dim">Ещё нужно</span><span class="fc-div-val">$11 800</span></div>
          <div class="fc-div-row"><span class="dim">Дней осталось</span><span class="fc-div-val">18</span></div>
          <div class="fc-div-row"><span class="dim">Нужно в день</span><span class="fc-div-val">$655</span></div>
        </div>
      </div>
    </div>

    <div class="spacer" style="height:40px"></div>
  </div><!-- /scroll-area -->

</div></div>`;

function renderOwnerDashboard() {
  if (!isCurrentOwner()) {
    goPage("stats");
    return;
  }
  const el = document.getElementById("page-dashboard");
  if (!el) return;
  el.innerHTML = OWNER_DASHBOARD_HTML;
  __ownerDashActiveRadar = null;
}

function toggleRadar(id) {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  const panel = root.querySelector("#radar-" + id);
  const cards = root.querySelectorAll(".radar-card");
  if (!panel) return;
  if (__ownerDashActiveRadar === id) {
    panel.classList.remove("open");
    cards.forEach((c) => c.classList.remove("active"));
    __ownerDashActiveRadar = null;
  } else {
    root.querySelectorAll(".radar-expand").forEach((p) => p.classList.remove("open"));
    cards.forEach((c) => c.classList.remove("active"));
    panel.classList.add("open");
    const idx = ["today", "yesterday", "pace", "forecast"].indexOf(id);
    if (idx >= 0 && cards[idx]) cards[idx].classList.add("active");
    __ownerDashActiveRadar = id;
  }
}

function toggleWallet(id) {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  const item = root.querySelector("#wallet-" + id);
  if (item) item.classList.toggle("open");
}

function switchTab(el, tabId) {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  root.querySelectorAll(".tb-tab").forEach((t) => t.classList.remove("active"));
  root.querySelectorAll(".tb-panel").forEach((p) => p.classList.remove("active"));
  if (el) el.classList.add("active");
  const panel = root.querySelector("#tab-" + tabId);
  if (panel) panel.classList.add("active");
}

function scrollToAlerts() {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  const anchor = root.querySelector("#alerts-anchor");
  if (anchor) anchor.scrollIntoView({ behavior: "smooth" });
}
