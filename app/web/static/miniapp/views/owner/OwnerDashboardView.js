// Owner Dashboard — VM-driven live sections + static mock blocks
let __ownerDashActiveRadar = null;
let __ownerDashActiveWaterfall = null;
let __ownerDashVmSnap = "";

function _odEsc(v) {
  return typeof escapeHtml === "function" ? escapeHtml(String(v ?? "")) : String(v ?? "");
}
function _odFmt(n) {
  return typeof fmtA === "function" ? fmtA(Number(n) || 0) : ("$" + Math.round(Number(n) || 0));
}
function _odFmtCompact(n) {
  const v = Math.round(Number(n) || 0);
  if (Math.abs(v) >= 1000000) return "$" + (v / 1000000).toFixed(1).replace(".", ",") + "M";
  if (Math.abs(v) >= 1000) return "$" + (v / 1000).toFixed(1).replace(".", ",") + "K";
  return _odFmt(v);
}
function _odDeltaBadge(pct, suffix) {
  if (pct == null || pct === "") return `<span class="dim">${suffix || "—"}</span>`;
  const n = Number(pct);
  if (n >= 0) return `<span class="badge-up">↑ +${n}%</span> <span class="dim">${suffix || ""}</span>`;
  return `<span class="badge-down">↓ ${n}%</span> <span class="dim">${suffix || ""}</span>`;
}
function _odInitials(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
function _odBarWidth(value, maxValue) {
  const max = Math.max(Number(maxValue) || 0, 1);
  return Math.max(4, Math.min(100, Math.round((Math.abs(Number(value) || 0) / max) * 100)));
}

function _odPersonAva(row, size = 34) {
  if (typeof personAva === "function") {
    return personAva(
      {
        name: row.name,
        photo_url: row.photo_url,
        color: row.avatar_color || row.color,
        avatar_color: row.avatar_color,
      },
      size,
      row.avatar_color || "#6366f1"
    );
  }
  return `<div class="chatter-avatar" style="background:rgba(99,102,241,0.15);color:var(--blue)">${_odEsc(_odInitials(row.name))}</div>`;
}

function _buildDayOperatorsHtml(operators, title) {
  const rows = Array.isArray(operators) ? operators : [];
  if (!rows.length) {
    return `<div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--text3);margin-bottom:12px">${_odEsc(title)}</div>
      <div style="font-size:12px;color:var(--text3)">Нет доходов за день</div>`;
  }
  let html = `<div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--text3);margin-bottom:12px">${_odEsc(title)}</div>`;
  rows.forEach((row) => {
    const amount = Number(row.amount || 0);
    const delta = row.delta_pct;
    const barPct = Math.max(4, Math.min(100, Number(row.bar_pct) || 0));
    let valClass = "";
    let barColor = "var(--blue)";
    if (delta != null && delta >= 0) {
      valClass = "green";
      barColor = "var(--green)";
    } else if (delta != null && delta < 0) {
      valClass = "red";
      barColor = "var(--red)";
    }
    const pctHtml = delta == null
      ? ""
      : (delta >= 0
        ? `<div class="chatter-pct badge-up">↑ ${delta}%</div>`
        : `<div class="chatter-pct badge-down">↓ ${Math.abs(delta)}%</div>`);
    const valStyle = valClass ? `class="chatter-val ${valClass}"` : 'style="color:var(--blue)"';
    html += `<div class="chatter-row">
      ${_odPersonAva(row)}
      <div>
        <div class="chatter-name">${_odEsc(row.name)}</div>
        <div class="chatter-meta">${_odEsc(row.meta || "—")}</div>
      </div>
      <div class="chatter-right">
        <div ${valStyle}>${_odFmt(amount)}</div>
        ${pctHtml}
        <div class="mini-bar-wrap"><div class="mini-bar-fill" style="width:${barPct}%;background:${barColor}"></div></div>
      </div>
    </div>`;
  });
  return html;
}

function _buildPaceOperatorsHtml(operators) {
  const ops = operators || {};
  const sections = [
    { key: "ahead", title: "🏃 Обгоняют план", color: "var(--green)", valClass: "green", pctClass: "badge-up" },
    { key: "on_track", title: "⚡ Идут в темп", color: "var(--gold)", valClass: "", pctClass: "" },
    { key: "behind", title: "⚠️ Отстают", color: "var(--red)", valClass: "red", pctClass: "badge-down" },
  ];
  let html = "";
  sections.forEach((sec, idx) => {
    const rows = Array.isArray(ops[sec.key]) ? ops[sec.key] : [];
    if (!rows.length) return;
    html += `<div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:${sec.color};margin:${idx === 0 ? "0 0 10px" : "12px 0 10px"}">${sec.title}</div>`;
    rows.forEach((row) => {
      const valStyle = sec.valClass === "" ? 'style="color:var(--blue)"' : `class="chatter-val ${sec.valClass}"`;
      const pctStyle = sec.pctClass ? `class="chatter-pct ${sec.pctClass}"` : 'style="color:var(--blue)"';
      html += `<div class="chatter-row">
        ${_odPersonAva(row)}
        <div><div class="chatter-name">${_odEsc(row.name)}</div><div class="chatter-meta">Цель ${_odFmt(row.target)}</div></div>
        <div class="chatter-right"><div ${valStyle}>${_odFmt(row.total)}</div><div ${pctStyle}>${Number(row.pct || 0)}%</div></div>
      </div>`;
    });
  });
  return html || `<div style="font-size:12px;color:var(--text3)">Нет операторов с целями</div>`;
}

function _buildWaterfallHtml(waterfall) {
  const wf = waterfall || {};
  const revenue = wf.revenue || {};
  const net = wf.net_profit || {};
  const revAmount = Number(revenue.amount || 0);
  const childRows = Array.isArray(revenue.children) ? revenue.children : [];
  const channelRows = Array.isArray(net.channels) ? net.channels : [];
  const maxChild = Math.max(revAmount, ...childRows.map((c) => Math.abs(Number(c.amount) || 0)), 1);
  const maxChannel = Math.max(...channelRows.map((c) => Number(c.amount) || 0), 1);

  const revenueChildren = childRows.map((row) => {
    const amt = Number(row.amount) || 0;
    return `<div class="wf-child-row">
      <div class="wf-child-label">${_odEsc(row.label || row.key)}</div>
      <div class="wf-child-bar-wrap"><div class="wf-bar" style="width:${_odBarWidth(amt, maxChild)}%;background:var(--red)"></div></div>
      <div class="wf-child-value red">${amt < 0 ? "−" : ""}${_odFmt(Math.abs(amt))}</div>
    </div>`;
  }).join("");

  const channelChildren = channelRows.map((row) => {
    const amt = Number(row.amount) || 0;
    return `<div class="wf-child-row">
      <div class="wf-child-label">${_odEsc(row.label || row.key)} <span class="dim">${Number(row.pct || 0)}%</span></div>
      <div class="wf-child-bar-wrap"><div class="wf-bar" style="width:${_odBarWidth(amt, maxChannel)}%;background:var(--green)"></div></div>
      <div class="wf-child-value green">${_odFmt(amt)}</div>
    </div>`;
  }).join("");

  const netAmount = Number(net.amount || 0);
  const margin = Number(net.margin_pct || 0);

  return `<div class="waterfall-wrap"><div class="waterfall-card">
    <div class="wf-row wf-total expandable" onclick="toggleWaterfall('revenue')">
      <div class="wf-arrow">▶</div>
      <div class="wf-label">Выручка</div>
      <div class="wf-bar-wrap"><div class="wf-bar" style="width:100%;background:var(--green)"></div></div>
      <div class="wf-value green">${_odFmt(revAmount)}</div>
    </div>
    <div class="wf-children" id="wf-revenue">${revenueChildren}</div>
    <div class="wf-row wf-total expandable" onclick="toggleWaterfall('net_profit')">
      <div class="wf-arrow">★</div>
      <div class="wf-label">Чистая прибыль</div>
      <div class="wf-bar-wrap"><div class="wf-bar" style="width:${_odBarWidth(netAmount, revAmount)}%;background:var(--green)"></div></div>
      <div class="wf-value">${_odFmt(netAmount)} <span class="margin-chip">${margin}%</span></div>
    </div>
    <div class="wf-children" id="wf-net_profit">${channelChildren || `<div class="wf-child-row"><div class="wf-child-label dim">Нет данных по каналам</div></div>`}</div>
  </div></div>`;
}

function buildDashboardHtml(vm) {
  const period = vm.period || {};
  const radar = vm.radar || {};
  const today = radar.today || {};
  const yesterday = radar.yesterday || {};
  const pace = radar.pace || {};
  const forecast = radar.forecast || {};
  const snapshot = vm.snapshot || {};
  const revenue = snapshot.revenue || {};
  const netProfit = snapshot.net_profit || {};
  const expenses = snapshot.expenses || {};
  const goalAmount = Number(pace.goal_amount || 0);
  const progressPct = Number(pace.progress_pct || 0);
  const doneAmount = Number(pace.done_amount || 0);
  const projected = Number(forecast.projected || 0);

  return `<div class="phone-wrap"><div class="phone">
  <div class="header">
    <div class="header-left">
      <div class="logo-dot">M</div>
      <div>
        <div class="header-title">Owner Dashboard</div>
        <div class="header-sub">${_odEsc(period.label || "Период")}</div>
      </div>
    </div>
    <div class="header-right">
      <div class="period-badge">${_odEsc((period.label || "Период").split(" ")[0] || "Период")} ▾</div>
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

    
    <div class="section-label">Radar</div>
    <div class="radar-wrap">
      <div class="radar-grid">
        <div class="radar-card" data-radar="today" style="--accent-color: var(--blue)" onclick="toggleRadar('today')">
          <div class="radar-card-icon">📅</div>
          <div class="radar-card-label">Сегодня</div>
          <div class="radar-card-value">${_odFmt(today.amount)}</div>
          <div class="radar-card-sub">${_odDeltaBadge(today.delta_pct, "vs вчера")}</div>
        </div>
        <div class="radar-card" data-radar="yesterday" style="--accent-color: var(--text3)" onclick="toggleRadar('yesterday')">
          <div class="radar-card-icon">📆</div>
          <div class="radar-card-label">Вчера</div>
          <div class="radar-card-value">${_odFmt(yesterday.amount)}</div>
          <div class="radar-card-sub">${_odDeltaBadge(yesterday.delta_pct, "vs позавчера")}</div>
        </div>
        <div class="radar-card" data-radar="pace" style="--accent-color: var(--gold)" onclick="toggleRadar('pace')">
          <div class="radar-card-icon">⚡</div>
          <div class="radar-card-label">Темп</div>
          <div class="radar-card-value gold">${goalAmount > 0 ? progressPct + "%" : "—"}</div>
          <div class="radar-card-sub">${goalAmount > 0 ? `${_odFmt(doneAmount)} из ${_odFmt(goalAmount)}` : "план не задан"}</div>
        </div>
        <div class="radar-card" data-radar="forecast" style="--accent-color: var(--green)" onclick="toggleRadar('forecast')">
          <div class="radar-card-icon">🎯</div>
          <div class="radar-card-label">Прогноз</div>
          <div class="radar-card-value green">${_odFmtCompact(projected)}</div>
          <div class="radar-card-sub">${goalAmount > 0 ? `из ${_odFmtCompact(goalAmount)} цели` : "цель не задана"}</div>
        </div>
      </div>
      <div class="radar-expand-slot">
        <div class="radar-expand" id="radar-today">
          <div class="radar-expand-inner">${_buildDayOperatorsHtml(today.operators, "Чатеры сегодня")}</div>
        </div>
        <div class="radar-expand" id="radar-yesterday">
          <div class="radar-expand-inner">${_buildDayOperatorsHtml(yesterday.operators, "Чатеры вчера")}</div>
        </div>
        <div class="radar-expand" id="radar-pace">
          <div class="radar-expand-inner">${_buildPaceOperatorsHtml(pace.operators)}</div>
        </div>
        <div class="radar-expand" id="radar-forecast">
          <div class="radar-expand-inner">
            <div class="forecast-block">
              <div class="forecast-label">Если ничего не менять</div>
              <div class="forecast-row"><span class="forecast-key">Доход месяца</span><span class="forecast-val">${_odFmt(projected)}</span></div>
              <div class="forecast-row"><span class="forecast-key">Чистая прибыль</span><span class="forecast-val">${_odFmt(forecast.net_profit_projected)}</span></div>
              <div class="forecast-row"><span class="forecast-key">Выполнение плана</span><span class="forecast-val">${Number(forecast.progress_pct || 0)}%</span></div>
              <div class="forecast-need">
                <div class="forecast-need-title">Чтобы выполнить план</div>
                <div class="forecast-need-row"><span class="dim">Ещё нужно</span><span class="fval">${_odFmt(forecast.gap)}</span></div>
                <div class="forecast-need-row"><span class="dim">Дней осталось</span><span class="fval">${Number(forecast.days_left || 0)}</span></div>
                <div class="forecast-need-row"><span class="dim">Нужно в день</span><span class="fval">${_odFmt(forecast.daily_needed)}</span></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="section-label">Финансовый снимок</div>
    <div class="snapshot-wrap">
      <div class="snapshot-grid">
        <div class="snap-card" style="--snap-color: var(--green)">
          <div class="snap-icon">💰</div>
          <div class="snap-label">Выручка</div>
          <div class="snap-value">${_odFmtCompact(revenue.amount)}</div>
          <div class="snap-sub">${_odDeltaBadge(revenue.delta_pct, "vs прошл. мес")}</div>
        </div>
        <div class="snap-card" style="--snap-color: var(--blue)">
          <div class="snap-icon">📈</div>
          <div class="snap-label">Чистая прибыль</div>
          <div class="snap-value green">${_odFmtCompact(netProfit.amount)}</div>
          <div class="snap-sub"><span class="margin-chip">${Number(netProfit.margin_pct || 0)}%</span></div>
        </div>
        <div class="snap-card" style="--snap-color: var(--gold)">
          <div class="snap-icon">💸</div>
          <div class="snap-label">Расходы</div>
          <div class="snap-value gold">${_odFmtCompact(expenses.total)}</div>
          <div class="snap-sub"><span class="dim">зарплата + расходы</span></div>
        </div>
      </div>
    </div>
    <div class="section-label">Profit Waterfall</div>
    ${_buildWaterfallHtml(vm.waterfall)}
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
  </div>
</div></div>`;
}

function _ownerDashVmSnapshot(vm) {
  const radar = vm.radar || {};
  const snap = vm.snapshot || {};
  const wf = vm.waterfall || {};
  return [
    radar.today?.amount,
    radar.yesterday?.amount,
    radar.pace?.progress_pct,
    radar.forecast?.projected,
    snap.revenue?.amount,
    snap.net_profit?.amount,
    wf.net_profit?.amount,
  ].join("|");
}

function _captureOwnerDashboardUiState() {
  const root = document.getElementById("page-dashboard");
  if (!root || !root.querySelector(".phone-wrap")) return null;
  const scroll = root.querySelector(".scroll-area");
  const activeTab = root.querySelector(".tb-tab.active");
  const tabMatch = activeTab?.getAttribute("onclick")?.match(/'([^']+)'/);
  return {
    radar: __ownerDashActiveRadar,
    waterfall: __ownerDashActiveWaterfall,
    scrollTop: scroll ? scroll.scrollTop : 0,
    openWallets: [...root.querySelectorAll(".wallet-item.open")].map((el) => el.id.replace("wallet-", "")),
    topbotTab: tabMatch ? tabMatch[1] : "models",
  };
}

function _applyOwnerDashboardUiState(state) {
  if (!state) return;
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  if (state.radar) {
    const panel = root.querySelector("#radar-" + state.radar);
    const card = root.querySelector(`.radar-card[data-radar="${state.radar}"]`);
    if (panel) panel.classList.add("open");
    if (card) card.classList.add("active");
    __ownerDashActiveRadar = state.radar;
  }
  if (state.waterfall) {
    const panel = root.querySelector("#wf-" + state.waterfall);
    const row = root.querySelector(`.wf-row.expandable[onclick*="${state.waterfall}"]`);
    root.querySelectorAll(".wf-children").forEach((p) => p.classList.remove("open"));
    root.querySelectorAll(".wf-row.expandable").forEach((r) => r.classList.remove("open"));
    if (panel) panel.classList.add("open");
    if (row) row.classList.add("open");
    __ownerDashActiveWaterfall = state.waterfall;
  }
  (state.openWallets || []).forEach((id) => {
    const item = root.querySelector("#wallet-" + id);
    if (item) item.classList.add("open");
  });
  if (state.topbotTab && state.topbotTab !== "models") {
    const tab = root.querySelector(`.tb-tab[onclick*="${state.topbotTab}"]`);
    if (tab) switchTab(tab, state.topbotTab);
  }
  const scroll = root.querySelector(".scroll-area");
  if (scroll && state.scrollTop > 0) scroll.scrollTop = state.scrollTop;
}

function renderOwnerDashboard(options) {
  const opts = options || {};
  if (!isCurrentOwner()) {
    goPage("stats");
    return;
  }
  const el = document.getElementById("page-dashboard");
  if (!el) return;
  const vm = typeof getDashboardScreenVm === "function" ? getDashboardScreenVm() : null;
  const ready = vm && (typeof dashboardScreenReady === "function" ? dashboardScreenReady(vm) : !!vm.ok);
  const hasContent = !!el.querySelector(".phone-wrap");
  if (!ready) {
    const err = typeof screenLoadError === "function" ? screenLoadError("dashboard") : null;
    if (hasContent) {
      if (typeof ensureScreenLoaded === "function") {
        ensureScreenLoaded("dashboard", { tries: 2, force: false, keepStale: true })
          .then(() => renderOwnerDashboard({ force: true }))
          .catch(() => null);
      }
      return;
    }
    if (err && typeof screenErrorHtml === "function") {
      el.innerHTML = screenErrorHtml("dashboard", "Dashboard", err);
      return;
    }
    el.innerHTML = `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка dashboard...</div></div>`;
    if (typeof ensureScreenLoaded === "function") {
      ensureScreenLoaded("dashboard", { tries: 3, force: false, keepStale: true })
        .then(() => renderOwnerDashboard({ force: true }))
        .catch(() => renderOwnerDashboard({ force: true }));
    } else if (typeof loadScreenData === "function") {
      loadScreenData("dashboard", { force: true })
        .then(() => renderOwnerDashboard({ force: true }))
        .catch(() => renderOwnerDashboard({ force: true }));
    }
    return;
  }
  const uiState = _captureOwnerDashboardUiState();
  const vmSnap = _ownerDashVmSnapshot(vm);
  if (!opts.force && hasContent && __ownerDashVmSnap === vmSnap) {
    _applyOwnerDashboardUiState(uiState);
    return;
  }
  __ownerDashVmSnap = vmSnap;
  el.innerHTML = buildDashboardHtml(vm);
  _applyOwnerDashboardUiState(uiState);
}


function toggleWaterfall(id) {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  const panel = root.querySelector("#wf-" + id);
  const rows = root.querySelectorAll(".wf-row.expandable");
  if (!panel) return;
  if (__ownerDashActiveWaterfall === id) {
    panel.classList.remove("open");
    rows.forEach((r) => r.classList.remove("open"));
    __ownerDashActiveWaterfall = null;
    return;
  }
  root.querySelectorAll(".wf-children").forEach((p) => p.classList.remove("open"));
  rows.forEach((r) => r.classList.remove("open"));
  panel.classList.add("open");
  const row = root.querySelector(`.wf-row.expandable[onclick*="${id}"]`);
  if (row) row.classList.add("open");
  __ownerDashActiveWaterfall = id;
}

function toggleRadar(id) {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  const panel = root.querySelector("#radar-" + id);
  const card = root.querySelector(`.radar-card[data-radar="${id}"]`);
  if (!panel) return;
  if (__ownerDashActiveRadar === id) {
    panel.classList.remove("open");
    if (card) card.classList.remove("active");
    __ownerDashActiveRadar = null;
    return;
  }
  root.querySelectorAll(".radar-expand").forEach((p) => p.classList.remove("open"));
  root.querySelectorAll(".radar-card").forEach((c) => c.classList.remove("active"));
  panel.classList.add("open");
  if (card) card.classList.add("active");
  __ownerDashActiveRadar = id;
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
