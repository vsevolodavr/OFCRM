// Owner Dashboard — VM-driven live sections + static mock blocks
let __ownerDashActiveRadar = null;
let __ownerDashActiveWaterfall = null;
let __ownerDashActiveMoneyGroup = null;
let __ownerDashExpensesOpen = false;
let __ownerDashExpensesGroup = null;
let __ownerDashHealthOpen = false;
let __ownerDashActiveHealthDetail = null;
let __ownerDashTopbotOpen = false;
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
  const opId = String(row?.operator_id || row?._uuid || "");
  const tg = Number(row?.telegram_id || row?.tg || 0);
  const fromOps = (typeof OPS !== "undefined" && Array.isArray(OPS))
    ? OPS.find((op) => (opId && String(op._uuid) === opId) || (tg && Number(op.tg) === tg))
    : null;
  const photo = String(row?.photo_url || fromOps?.photo_url || "").trim();
  const color = row?.avatar_color || row?.color || fromOps?.color || "#4f8cff";
  const name = row?.name || fromOps?.name || "Оператор";
  if (typeof personAva === "function") {
    return personAva(
      {
        name,
        photo_url: photo,
        color,
        avatar_color: color,
      },
      size,
      color
    );
  }
  return `<div class="chatter-avatar" style="background:rgba(79,140,255,0.15);color:var(--blue)">${_odEsc(_odInitials(name))}</div>`;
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

function _dashboardComparison(vm) {
  const radar = vm?.radar || {};
  const comparison = radar.comparison;
  if (comparison?.current && comparison?.previous) return comparison;
  return {
    current: radar.today || {},
    previous: radar.yesterday || {},
  };
}

function _buildComparisonColumnHtml(item, accent) {
  const rows = Array.isArray(item?.operators) ? item.operators : [];
  const body = rows.length
    ? rows.map((row) => `<div class="period-compare-row">
        ${_odPersonAva(row, 28)}
        <span class="period-compare-name">${_odEsc(row.name || "Оператор")}</span>
        <b>${_odFmt(row.amount)}</b>
      </div>`).join("")
    : `<div class="period-compare-empty">Нет данных</div>`;
  const range = item?.from && item?.to
    ? `${_odEsc(item.from)}${item.from === item.to ? "" : ` — ${_odEsc(item.to)}`}`
    : "";
  return `<div class="period-compare-column" style="--compare-accent:${accent}">
    <div class="period-compare-head">
      <div><strong>${_odEsc(item?.label || "Период")}</strong><small>${range}</small></div>
      <b>${_odFmtCompact(item?.amount)}</b>
    </div>
    <div class="period-compare-list">${body}</div>
  </div>`;
}

function _buildPeriodComparisonHtml(comparison) {
  const current = comparison?.current || {};
  const previous = comparison?.previous || {};
  return `<div class="period-comparison">
    <div class="period-comparison-summary">
      <span>Выбранный период vs предыдущий</span>
      ${_odDeltaBadge(current.delta_pct, "изменение")}
    </div>
    <div class="period-comparison-columns">
      ${_buildComparisonColumnHtml(current, "var(--blue)")}
      ${_buildComparisonColumnHtml(previous, "var(--text3)")}
    </div>
  </div>`;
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
        <div class="chatter-right"><div ${valStyle}>${_odFmt(row.total)}</div><div ${pctStyle}>${row.overrun_amount > 0 ? `${_odFmt(row.overrun_amount)} · ${Number(row.overrun_percent || 0)}% сверх` : `${Number(row.pace_percent || row.pct || 0)}% темпа`}</div></div>
      </div>`;
    });
  });
  return html || `<div style="font-size:12px;color:var(--text3)">Нет операторов с целями</div>`;
}

function _buildChatterRowsHtml(rows, cls) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => Number(row.amount) > 0)
    .map((row, index) => `<div class="tb-row all-chatter-row">
    <div class="tb-rank ${cls === "bottom" ? "silver-rank" : (index < 3 ? "gold-rank" : "silver-rank")}">${index + 1}</div>
    ${_odPersonAva(row, 28)}
    <div class="tb-name">${_odEsc(row.name || "Чатер")}</div>
    <div class="tb-right"><div class="tb-val ${cls === "bottom" ? "red" : "green"}">${_odFmt(row.amount)}</div></div>
  </div>`).join("");
}

function _buildAllChattersHtml(topRows, bottomRows, allRows) {
  const top = Array.isArray(topRows) ? topRows : [];
  const all = (Array.isArray(allRows) ? allRows : [])
    .filter((row) => Number(row.amount) > 0)
    .slice()
    .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
  if (!all.length) return `<div class="tb-row"><div class="tb-name dim">Нет чатеров с доходом за период</div></div>`;
  const topRowsResolved = top.length ? top : all.slice(0, 3);
  const bottomRowsResolved = Array.isArray(bottomRows) && bottomRows.length
    ? bottomRows
    : all.slice(-Math.min(3, all.length)).reverse();
  const topHtml = _buildChatterRowsHtml(topRowsResolved, "top");
  const bottomHtml = _buildChatterRowsHtml(bottomRowsResolved, "bottom");
  return `<div class="tb-ranking-label tb-ranking-label--top">Лучшие</div>${topHtml}
    ${bottomHtml ? `<div class="tb-ranking-label tb-ranking-label--bottom">Худшие</div>${bottomHtml}` : ""}`;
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
      <div class="wf-label">Выручка</div>
      <div class="wf-value green">${_odFmt(revAmount)}</div>
      <div class="wf-arrow">⌄</div>
    </div>
    <div class="wf-children" id="wf-revenue">${revenueChildren}</div>
    <div class="wf-row wf-total expandable" onclick="toggleWaterfall('net_profit')">
      <div class="wf-label">Чистая прибыль</div>
      <div class="wf-value">${_odFmt(netAmount)}</div>
      <div class="wf-arrow">⌄</div>
    </div>
    <div class="wf-children" id="wf-net_profit">${channelChildren || `<div class="wf-child-row"><div class="wf-child-label dim">Нет данных по каналам</div></div>`}</div>
  </div></div>`;
}

function _odHealthTone(tone) {
  if (tone === "green") return "var(--green)";
  if (tone === "red") return "var(--red)";
  if (tone === "gold") return "var(--gold)";
  return "var(--blue)";
}

function _healthStatusLabel(status) {
  if (status === "good") return "Норма";
  if (status === "risk") return "Риск";
  return "Внимание";
}

function _healthMetricTone(item) {
  return _odHealthTone(item?.tone || (item?.status === "risk" ? "red" : item?.status === "attention" ? "gold" : "green"));
}

function _healthBarPct(value) {
  return Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
}

function _healthBarHtml(value, tone) {
  const pct = _healthBarPct(value);
  return `<div class="health-bar"><span style="width:${pct}%;background:${_odHealthTone(tone)}"></span></div>`;
}

function _buildLegacyHealthHtml(items) {
  const rows = Array.isArray(items) && items.length ? items : [{ label: "Нет данных", tone: "gold", text: "" }];
  return `<div class="health-wrap"><div class="health-card">${rows.map((row) => `
    <div class="health-item">
      <div class="health-dot" style="background:${_odHealthTone(row.tone)}"></div>
      <span>${_odEsc(row.label)}${row.text ? " " + _odEsc(row.text) : ""}</span>
    </div>`).join("")}
  </div></div>`;
}

function _buildHealthHtml(health) {
  if (!health || Array.isArray(health)) return _buildLegacyHealthHtml(health);
  const score = Number(health.score || 0);
  const status = health.status || "attention";
  const metrics = [
    { key: "revenue", label: "Выручка", value: `${Number(health.revenue?.score || 0)}`, bar: Number(health.revenue?.percent || health.revenue?.score || 0) },
    { key: "margin", label: "Маржа", value: `${Number(health.margin?.percent || 0)}%`, bar: Number(health.margin?.percent || 0) },
    { key: "team", label: "Команда", value: `${Number(health.team?.score || 0)}`, bar: Number(health.team?.score || 0), expandable: true },
    { key: "models", label: "Модели", value: `${Number(health.models?.score || 0)}`, bar: Number(health.models?.score || 0), expandable: true },
  ];
  const attention = Number(health.attention_count || 0);
  const teams = Array.isArray(health.team?.teams) ? health.team.teams : [];
  const operators = Array.isArray(health.team?.operators) ? health.team.operators : [];
  const models = Array.isArray(health.models?.items) ? health.models.items : [];
  const teamRows = teams.map((team) => `
    <div class="health-row">
      <div class="health-row-main">
        <span>${_odEsc(team.name || "Команда")}</span>
        <small>${_odFmt(team.total)} / ${_odFmt(team.target)}</small>
        ${_healthBarHtml(team.pct, team.tone)}
      </div>
      <b class="health-row-val">${Number(team.pct || 0)}%</b>
    </div>`).join("") || `<div class="health-empty">Нет командных целей</div>`;
  const operatorRows = operators.slice(0, 8).map((operator) => `
    <div class="health-row health-row--person">
      ${_odPersonAva(operator, 28)}
      <div class="health-row-main">
        <span>${_odEsc(operator.name || "Оператор")}</span>
        <small>${_odEsc(operator.team_name || "")}</small>
        ${_healthBarHtml(operator.pct, operator.tone || "red")}
      </div>
      <b class="health-row-val ${operator.status === "risk" ? "red" : "gold"}">${Number(operator.pct || 0)}%</b>
    </div>`).join("") || `<div class="health-empty">Нет операторов, требующих внимания</div>`;
  const modelRows = models.slice(0, 8).map((model) => {
    const deltaNum = model.delta_percent;
    const delta = deltaNum == null ? "—" : `${Number(deltaNum) >= 0 ? "+" : ""}${Number(deltaNum)}%`;
    const tone = model.status === "risk" ? "red" : model.status === "attention" ? "gold" : "green";
    return `<div class="health-row">
      <div class="health-row-main">
        <span>${_odEsc(model.name || "Модель")}</span>
      </div>
      <b class="health-row-val ${tone}">${delta}</b>
    </div>`;
  }).join("") || `<div class="health-empty">Нет данных по моделям</div>`;
  return `<div class="health-wrap">
    <article class="health-panel health-panel--${_odEsc(status)}${__ownerDashHealthOpen ? " open" : ""}">
      <div class="health-toggle">
        <div class="health-score" style="--health-p:${_healthBarPct(score)};--health-c:${_healthMetricTone(health)}">
          <b>${score}</b>
          <small>/100</small>
        </div>
        <div class="health-toggle-copy">
          <strong>Состояние агентства</strong>
          <span class="health-status health-status--${_odEsc(status)}">${_healthStatusLabel(status)}</span>
        </div>
      </div>
      <div class="health-metrics">${metrics.map((metric) => {
        const item = health[metric.key] || {};
        const tag = metric.expandable ? "button" : "div";
        const attrs = metric.expandable
          ? ` type="button" aria-expanded="${__ownerDashActiveHealthDetail === metric.key}" onclick="event.stopPropagation();toggleAgencyHealthDetail('${metric.key}')"`
          : "";
        return `<${tag} class="health-metric${metric.expandable ? " health-metric--expandable" : ""}${__ownerDashActiveHealthDetail === metric.key ? " active" : ""}"${attrs}>
          <em>${metric.label}</em>
          <b>${metric.value}</b>
          ${_healthBarHtml(metric.bar, item.tone)}
          ${metric.expandable ? "<i>⌄</i>" : ""}
        </${tag}>`;
      }).join("")}</div>
      <div class="health-flag ${attention ? "warn" : "ok"}">${attention ? `${attention} ${attention === 1 ? "зона требует" : attention < 5 ? "зоны требуют" : "зон требуют"} внимания` : "Критических зон нет"}</div>
      <div class="health-details${__ownerDashHealthOpen ? " open" : ""}">
        <section class="health-block health-detail-panel${__ownerDashActiveHealthDetail === "team" ? " open" : ""}" id="health-detail-team">
          <div class="health-block-title">Команды</div>
          ${teamRows}
          <div class="health-block-title">Операторы</div>
          ${operatorRows}
        </section>
        <section class="health-block health-detail-panel${__ownerDashActiveHealthDetail === "models" ? " open" : ""}" id="health-detail-models">
          <div class="health-block-title">Модели · vs прошл. период</div>
          ${modelRows}
        </section>
      </div>
    </article>
  </div>`;
}

function _odExpenseBusinessDateKey(row) {
  const raw = String(row?.occurred_at || row?.occurredAt || row?.createdAt || "").trim();
  if (!raw) return "";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date).reduce((out, part) => {
    if (part.type !== "literal") out[part.type] = part.value;
    return out;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function _ownerDashboardExpenseBreakdown(vm) {
  const fromVm = vm?.snapshot?.expenses?.breakdown;
  if (fromVm && (fromVm.models || fromVm.other)) return fromVm;
  const period = vm?.period || {};
  const from = String(period.from || "").slice(0, 10);
  const to = String(period.data_to || period.to || "").slice(0, 10);
  const rows = (typeof EXPENSES !== "undefined" && Array.isArray(EXPENSES)) ? EXPENSES : [];
  const filtered = rows.filter((row) => {
    if (!from || !to) return true;
    const key = _odExpenseBusinessDateKey(row);
    return key && key >= from && key <= to;
  });
  const modelsGroups = new Map();
  const otherGroups = new Map();
  let modelsTotal = 0;
  let otherTotal = 0;
  filtered.forEach((row) => {
    const amount = Math.max(0, Number(row.amount || 0));
    if (amount <= 0) return;
    const model = String(row.model || "").trim();
    const type = String(row.type || "Прочее").trim() || "Прочее";
    const item = {
      id: String(row.id || ""),
      amount,
      type,
      model,
      comment: String(row.comment || "").trim(),
      social: String(row.social || "").trim(),
      occurred_at: _odExpenseBusinessDateKey(row),
    };
    if (model) {
      if (!modelsGroups.has(model)) modelsGroups.set(model, { key: model, label: model, total: 0, items: [] });
      const group = modelsGroups.get(model);
      group.total = Math.round(group.total + amount);
      group.items.push(item);
      modelsTotal += amount;
      return;
    }
    if (!otherGroups.has(type)) otherGroups.set(type, { key: type, label: type, total: 0, items: [] });
    const group = otherGroups.get(type);
    group.total = Math.round(group.total + amount);
    group.items.push(item);
    otherTotal += amount;
  });
  const sortGroups = (entries) => entries.sort((a, b) => Number(b.total || 0) - Number(a.total || 0));
  return {
    models: { total: Math.round(modelsTotal), groups: sortGroups([...modelsGroups.values()]) },
    other: { total: Math.round(otherTotal), groups: sortGroups([...otherGroups.values()]) },
    operating_total: Math.round(modelsTotal + otherTotal),
  };
}

function _buildExpenseItemRows(items, groupLabel) {
  const rows = Array.isArray(items) ? items : [];
  if (!rows.length) return `<div class="snapshot-expenses-empty">Нет расходов</div>`;
  return rows.map((row) => {
    const label = String(groupLabel || row.model || "").trim();
    const meta = [row.type, row.comment, row.social].filter(Boolean);
    const parts = [];
    if (label && label !== meta[0]) parts.push(label);
    meta.forEach((part) => {
      if (!parts.includes(part)) parts.push(part);
    });
    const text = parts.join(" · ") || "Расход";
    const date = row.occurred_at || "—";
    return `<div class="snapshot-expenses-item">
      <span class="snapshot-expenses-item-text">${_odEsc(text)}</span>
      <b>${_odFmt(Number(row.amount || 0))}</b>
      <span class="snapshot-expenses-item-date">${_odEsc(date)}</span>
    </div>`;
  }).join("");
}

function _buildExpenseGroupSection(key, label, section) {
  const groups = Array.isArray(section?.groups) ? section.groups : [];
  const total = Number(section?.total || 0);
  if (!groups.length) {
    return `<section class="snapshot-expenses-group" data-expenses-group="${key}">
      <button type="button" class="snapshot-expenses-group-toggle" aria-expanded="false" onclick="toggleOwnerDashboardExpenseGroup(this)">
        <span>${label}</span><b>${_odFmt(total)}</b><i>⌄</i>
      </button>
      <div class="snapshot-expenses-group-details"><div class="snapshot-expenses-empty">Нет расходов</div></div>
    </section>`;
  }
  const details = groups.map((group) => _buildExpenseItemRows(group.items, group.label)).join("");
  return `<section class="snapshot-expenses-group" data-expenses-group="${key}">
    <button type="button" class="snapshot-expenses-group-toggle" aria-expanded="false" onclick="toggleOwnerDashboardExpenseGroup(this)">
      <span>${label}</span><b>${_odFmt(total)}</b><i>⌄</i>
    </button>
    <div class="snapshot-expenses-group-details">${details}</div>
  </section>`;
}

function _buildExpensesDetailHtml(vm) {
  const expenses = vm?.snapshot?.expenses || {};
  const breakdown = _ownerDashboardExpenseBreakdown(vm);
  const payroll = Number(expenses.payroll || 0);
  const operating = Number(expenses.operating || breakdown.operating_total || 0);
  return `<div class="snapshot-expenses-panel">
    <div class="snapshot-expenses-summary">
      <div class="snapshot-expenses-line"><span>Зарплаты</span><b>${_odFmt(payroll)}</b></div>
      <div class="snapshot-expenses-line"><span>Операционные</span><b>${_odFmt(operating)}</b></div>
    </div>
    <div class="snapshot-expenses-groups">
      ${_buildExpenseGroupSection("models", "На моделей", breakdown.models)}
      ${_buildExpenseGroupSection("other", "Прочее", breakdown.other)}
    </div>
  </div>`;
}

function _buildMoneyMapHtml(moneyMap) {
  const total = Number((moneyMap || {}).total || 0);
  const channels = Array.isArray((moneyMap || {}).channels) ? moneyMap.channels : [];
  const onlyfansModels = Array.isArray((moneyMap || {}).onlyfans_models) ? moneyMap.onlyfans_models : [];
  const groups = { onlyfans: [], crypto: [] };
  if (onlyfansModels.length) {
    onlyfansModels.forEach((row) => groups.onlyfans.push({
      ...row,
      label: row.label || row.model_name || "Модель",
    }));
  } else {
    channels.filter((row) => String(row.channel_key || row.key || "").toLowerCase() === "standard")
      .forEach((row) => groups.onlyfans.push(row));
  }
  channels.filter((row) => String(row.channel_key || row.key || "").toLowerCase() !== "standard")
    .forEach((row) => groups.crypto.push(row));
  const groupHtml = (key, label, rows) => {
    const amount = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    const children = rows.map((row) => `<div class="money-map-child">
      <span>${_odEsc(row.model || row.label || row.key || "Канал")}</span>
      <b>${_odFmt(Number(row.amount) || 0)}</b>
    </div>`).join("") || `<div class="money-map-empty">Нет данных</div>`;
    return `<section class="money-map-group" data-money-group="${key}">
      <button type="button" class="money-map-group-toggle" aria-expanded="false" onclick="toggleMoneyMapGroup(this)">
        <span>${label}</span><b>${_odFmt(amount)}</b><i>⌄</i>
      </button>
      <div class="money-map-group-details">${children}</div>
    </section>`;
  };
  return `<div class="money-wrap">
    <div class="money-map-panel">
    <div class="money-total">
      <div><div class="money-total-label">Детализация за период</div></div>
      <div class="money-total-val" data-od="money-total">${_odFmt(total)}</div>
    </div>
    <div class="money-map-groups">
      ${groupHtml("onlyfans", "OnlyFans", groups.onlyfans)}
      ${groupHtml("crypto", "Crypto", groups.crypto)}
    </div>
    </div>
  </div>`;
}

function _buildAlertsHtml(alerts) {
  const rows = Array.isArray(alerts) && alerts.length ? alerts : [{
    tone: "info", icon: "🔵", title: "Нет алертов", desc: "За выбранный период", time: "—",
  }];
  return `<div class="alerts-wrap"><div class="alert-card">${rows.map((row) => `
    <div class="alert-item alert-${_odEsc(row.tone || "info")}">
      <div class="alert-icon">${_odEsc(row.icon || "🔵")}</div>
      <div class="alert-text">
        <div class="alert-title">${_odEsc(row.title || "Алерт")}</div>
        <div class="alert-desc">${_odEsc(row.desc || "")}</div>
      </div>
      <div class="alert-time">${_odEsc(row.time || "")}</div>
    </div>`).join("")}
  </div></div>`;
}

function buildDashboardHtml(vm) {
  const period = vm.period || {};
  const selectedPeriod = _ownerDashboardPeriod();
  const periodLabel = _ownerDashboardPeriodLabel(selectedPeriod) || period.label || "Период";
  const radar = vm.radar || {};
  const comparison = _dashboardComparison(vm);
  const comparisonCurrent = comparison.current || {};
  const comparisonPrevious = comparison.previous || {};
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
  const forecastProgressPct = goalAmount > 0 ? Math.round((projected / goalAmount) * 100) : 0;
  const forecastGap = goalAmount > 0 ? Math.max(0, Math.round(goalAmount - projected)) : 0;
  const todayForForecast = new Date();
  todayForForecast.setHours(0,0,0,0);
  const periodEndForForecast = period.to ? new Date(`${period.to}T00:00:00`) : todayForForecast;
  const daysUntilPeriodEnd = Math.max(0, Math.round((periodEndForForecast - todayForForecast) / 86400000));
  const fallbackDaysLeft = daysUntilPeriodEnd;
  const forecastDaysLeft = Math.max(0, forecast.days_left == null ? fallbackDaysLeft : Number(forecast.days_left));
  const forecastDailyNeeded = forecastDaysLeft > 0 && forecastGap > 0
    ? Math.round(forecastGap / forecastDaysLeft)
    : 0;
  const forecastIncomeLabel = period.kind === "today"
    ? "Доход за день"
    : period.kind === "first_half"
      ? "Доход 1–15"
      : period.kind === "second_half"
        ? "Доход 16–конец"
        : period.kind === "custom"
          ? "Доход выбранного периода"
          : "Доход месяца";
  const forecastSectionLabel = period.kind === "today"
    ? "Оценка дня"
    : period.kind === "custom"
      ? "Прогноз выбранного периода"
      : period.kind === "month"
        ? "Прогноз месяца"
        : "Прогноз текущего периода";
  const topBottom = vm.top_bottom || {};
  const topRows = (topBottom.models || []).slice(0, 3);
  const bottomRows = (topBottom.models || []).slice(-2).reverse();
  const allChatters = topBottom.operators || [];
  const topChatters = topBottom.operator_top || [];
  const bottomChatters = topBottom.operator_bottom || [];
  const renderRankRows = (rows, cls) => (rows || []).map((row, i) => `<div class="tb-row">
    <div class="tb-rank ${cls || (i === 0 ? "gold-rank" : "silver-rank")}">${i + 1}</div>
    <div class="tb-name">${_odEsc(row.name)}</div>
    <div class="tb-right"><div class="tb-val ${cls === "bottom" ? "red" : "green"}">${_odFmt(row.amount)}</div></div>
  </div>`).join("") || `<div class="tb-row"><div class="tb-name dim">Нет данных за период</div></div>`;
  const paceForecastHtml = `<div class="forecast-block">
    <div class="forecast-label">${forecastSectionLabel}</div>
    <div class="forecast-main-grid">
      <div class="forecast-row"><span class="forecast-key">${forecastIncomeLabel}</span><span class="forecast-val">${_odFmt(projected)}</span></div>
      <div class="forecast-row"><span class="forecast-key">Чистая прибыль</span><span class="forecast-val">${_odFmt(forecast.net_profit_projected)}</span></div>
      <div class="forecast-row"><span class="forecast-key">Выполнение плана</span><span class="forecast-val">${forecastProgressPct}%</span></div>
    </div>
    <div class="forecast-need">
      <div class="forecast-need-title">Чтобы выполнить план</div>
      <div class="forecast-need-row"><span class="dim">Ещё нужно</span><span class="fval">${_odFmt(forecastGap)}</span></div>
      <div class="forecast-need-row"><span class="dim">Дней осталось</span><span class="fval">${forecastDaysLeft}</span></div>
      <div class="forecast-need-row"><span class="dim">Нужно в день</span><span class="fval">${_odFmt(forecastDailyNeeded)}</span></div>
    </div>
  </div>`;

  return `<div class="phone-wrap"><div class="phone">
  <div class="od-dashboard-periods">
    ${[["today","Сегодня"],["first_half","1–15"],["second_half","16–конец"],["month","Месяц"],["custom","Период"]].map(([kind,label])=>`<button type="button" class="${selectedPeriod.kind===kind?"active":""}" data-od-quick="${kind}">${label}</button>`).join("")}
  </div>
  <div class="scroll-area" id="owner-dashboard-body">
    <div class="section-label">Финансовый снимок</div>
    <div class="snapshot-wrap">
      <div class="snapshot-grid">
        <div class="snap-card" style="--snap-color: var(--green)">
          <div class="snap-icon">💰</div>
          <div class="snap-label">Выручка</div>
          <div class="snap-value" data-od="snap-revenue">${_odFmtCompact(revenue.amount)}</div>
          <div class="snap-sub">${_odDeltaBadge(revenue.delta_pct, "vs прошл. мес")}</div>
        </div>
        <div class="snap-card" style="--snap-color: var(--blue)">
          <div class="snap-icon">📈</div>
          <div class="snap-label">Чистая прибыль</div>
          <div class="snap-value green">${_odFmtCompact(netProfit.amount)}</div>
          <div class="snap-sub"><span class="margin-chip">${Number(netProfit.margin_pct || 0)}%</span></div>
        </div>
        <button type="button" class="snap-card snap-card--expenses${__ownerDashExpensesOpen ? " open" : ""}" style="--snap-color: var(--gold)" aria-expanded="${__ownerDashExpensesOpen}" onclick="toggleOwnerDashboardExpenses(this)">
          <div class="snap-icon">💸</div>
          <div class="snap-label">Расходы</div>
          <div class="snap-value gold">${_odFmtCompact(expenses.total)}</div>
          <div class="snap-sub"><span class="dim">зарплата + расходы</span><i class="snap-expenses-chevron">⌄</i></div>
        </button>
      </div>
      <div class="snapshot-expenses-detail${__ownerDashExpensesOpen ? " open" : ""}" id="snapshot-expenses-detail"${__ownerDashExpensesOpen ? "" : " hidden"}>${_buildExpensesDetailHtml({ snapshot: { expenses }, period })}</div>
    </div>

    <div class="section-label">Agency Health</div>
    ${_buildHealthHtml(vm.health)}
    
    <div class="section-label">Radar</div>
    <div class="radar-wrap">
      <div class="radar-grid">
        <div class="radar-card radar-card-comparison" data-radar="comparison" style="--accent-color: var(--blue)" onclick="toggleRadar('comparison')">
          <div class="radar-card-heading"><div class="radar-card-label">Сравнение периодов</div><span class="radar-card-chevron">⌄</span></div>
          <div class="radar-period-grid">
            <div class="radar-period-stat radar-period-stat--current">
              <span>Текущий период</span>
              <small>${_odEsc(comparisonCurrent.label || "Выбранный период")}</small>
              <b data-od="radar-current">${_odFmtCompact(comparisonCurrent.amount)}</b>
            </div>
            <div class="radar-period-stat">
              <span>Предыдущий период</span>
              <small>${_odEsc(comparisonPrevious.label || "Предыдущий период")}</small>
              <b>${_odFmtCompact(comparisonPrevious.amount)}</b>
            </div>
          </div>
          <div class="radar-card-sub">${_odDeltaBadge(comparisonCurrent.delta_pct, "к предыдущему")}</div>
        </div>
        <div class="radar-card" data-radar="pace" style="--accent-color: var(--green)" onclick="toggleRadar('pace')">
          <div class="radar-card-heading"><div class="radar-card-label">Прогноз и темп</div><span class="radar-card-chevron">⌄</span></div>
          <div class="radar-period-grid">
            <div class="radar-period-stat radar-period-stat--current">
              <span>Прогноз</span>
              <small>до конца периода</small>
              <b>${_odFmtCompact(projected)}</b>
            </div>
            <div class="radar-period-stat">
              <span>Цель</span>
              <small>${goalAmount > 0 ? "за период" : "не задана"}</small>
              <b>${goalAmount > 0 ? _odFmtCompact(goalAmount) : "—"}</b>
            </div>
          </div>
          <div class="radar-progress"><span style="width:${Math.min(100, Math.max(0, forecastProgressPct))}%"></span></div>
          <div class="radar-card-sub">${goalAmount > 0 ? `${forecastProgressPct}% от цели` : "Цель не задана"}</div>
        </div>
      </div>
      <div class="radar-expand-slot">
        <div class="radar-expand" id="radar-comparison">
          <div class="radar-expand-inner">${_buildPeriodComparisonHtml(comparison)}</div>
        </div>
        <div class="radar-expand radar-pace-expand" id="radar-pace">
          <div class="radar-expand-inner">${paceForecastHtml}<div class="pace-operators-heading">Темп операторов</div>${_buildPaceOperatorsHtml(pace.operators)}</div>
        </div>
      </div>
    </div>
    <div class="section-label">Источники выручки</div>
    ${_buildMoneyMapHtml(vm.money_map || { total: revenue.amount, channels: (vm.waterfall && vm.waterfall.net_profit && vm.waterfall.net_profit.channels) || [] })}
    <div class="topbot-wrap${__ownerDashTopbotOpen ? " open" : ""}">
      <button type="button" class="topbot-toggle" aria-expanded="${__ownerDashTopbotOpen}" onclick="toggleTopbot(this)">
        <span>Лучшие и худшие</span><i>⌄</i>
      </button>
      <div class="topbot-body">
        <div class="topbot-tabs">
          <button type="button" class="tb-tab active" data-tab="chatters" onclick="event.stopPropagation();switchTab(this,'chatters')">Чатеры</button>
          <button type="button" class="tb-tab" data-tab="models" onclick="event.stopPropagation();switchTab(this,'models')">Модели</button>
        </div>
        <div class="tb-panel active" id="tab-chatters">
          <div class="tb-card">
            ${_buildAllChattersHtml(topChatters, bottomChatters, allChatters)}
          </div>
        </div>
        <div class="tb-panel" id="tab-models">
          <div class="tb-card">
            <div style="padding:8px 14px 4px;font-size:10px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--green)">Топ</div>
            ${renderRankRows(topRows)}
            <div style="padding:8px 14px 4px;font-size:10px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:var(--red);border-top:1px solid var(--border)">Аутсайдеры</div>
            ${renderRankRows(bottomRows, "bottom")}
          </div>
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
  const period = vm.period || {};
  return [
    period.kind,
    period.from,
    period.to,
    radar.comparison?.current?.label || radar.today?.label,
    radar.comparison?.current?.amount || radar.today?.amount,
    radar.comparison?.previous?.label || radar.yesterday?.label,
    radar.comparison?.previous?.amount || radar.yesterday?.amount,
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
  return {
    radar: __ownerDashActiveRadar,
    waterfall: __ownerDashActiveWaterfall,
    scrollTop: scroll ? scroll.scrollTop : 0,
    moneyMapGroup: __ownerDashActiveMoneyGroup,
    healthOpen: __ownerDashHealthOpen,
    healthDetail: __ownerDashActiveHealthDetail,
    expensesOpen: __ownerDashExpensesOpen,
    expensesGroup: __ownerDashExpensesGroup,
    topbotOpen: __ownerDashTopbotOpen,
    topbotTab: activeTab?.getAttribute("data-tab") || "chatters",
  };
}

function _applyOwnerDashboardUiState(state) {
  if (!state) return;
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  if (state.radar) {
    const radarId = state.radar === "forecast"
      ? "pace"
      : (state.radar === "today" || state.radar === "yesterday" ? "comparison" : state.radar);
    const panel = root.querySelector("#radar-" + radarId);
    const card = root.querySelector(`.radar-card[data-radar="${radarId}"]`);
    if (panel) panel.classList.add("open");
    if (card) card.classList.add("active");
    __ownerDashActiveRadar = radarId;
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
  if (state.moneyMapGroup) {
    const group = root.querySelector(`.money-map-group[data-money-group="${state.moneyMapGroup}"]`);
    const button = group?.querySelector(".money-map-group-toggle");
    if (group) group.classList.add("open");
    if (button) button.setAttribute("aria-expanded", "true");
  }
  __ownerDashHealthOpen = Boolean(state.healthOpen);
  __ownerDashActiveHealthDetail = state.healthDetail || null;
  const healthPanel = root.querySelector(".health-panel");
  const healthToggle = root.querySelector(".health-toggle");
  const healthDetails = root.querySelector(".health-details");
  if (healthPanel) healthPanel.classList.toggle("open", __ownerDashHealthOpen);
  if (healthToggle) healthToggle.setAttribute("aria-expanded", String(__ownerDashHealthOpen));
  if (healthDetails) healthDetails.classList.toggle("open", __ownerDashHealthOpen);
  root.querySelectorAll(".health-detail-panel").forEach((panel) => {
    panel.classList.toggle("open", panel.id === `health-detail-${__ownerDashActiveHealthDetail}`);
  });
  root.querySelectorAll(".health-metric--expandable").forEach((button) => {
    const key = button.querySelector("em")?.textContent === "Модели" ? "models" : "team";
    button.classList.toggle("active", key === __ownerDashActiveHealthDetail);
    button.setAttribute("aria-expanded", String(key === __ownerDashActiveHealthDetail));
  });
  __ownerDashExpensesOpen = Boolean(state.expensesOpen);
  const expensesCard = root.querySelector(".snap-card--expenses");
  const expensesDetail = root.querySelector(".snapshot-expenses-detail");
  if (expensesCard) {
    expensesCard.classList.toggle("open", __ownerDashExpensesOpen);
    expensesCard.setAttribute("aria-expanded", String(__ownerDashExpensesOpen));
  }
  if (expensesDetail) {
    expensesDetail.classList.toggle("open", __ownerDashExpensesOpen);
    expensesDetail.hidden = !__ownerDashExpensesOpen;
  }
  if (state.expensesGroup) {
    const group = root.querySelector(`.snapshot-expenses-group[data-expenses-group="${state.expensesGroup}"]`);
    const button = group?.querySelector(".snapshot-expenses-group-toggle");
    if (group) group.classList.add("open");
    if (button) button.setAttribute("aria-expanded", "true");
    __ownerDashExpensesGroup = state.expensesGroup;
  }
  __ownerDashTopbotOpen = Boolean(state.topbotOpen);
  const topbotWrap = root.querySelector(".topbot-wrap");
  const topbotToggle = root.querySelector(".topbot-toggle");
  if (topbotWrap) topbotWrap.classList.toggle("open", __ownerDashTopbotOpen);
  if (topbotToggle) topbotToggle.setAttribute("aria-expanded", String(__ownerDashTopbotOpen));
  if (state.topbotTab) {
    const tab = root.querySelector(`.tb-tab[data-tab="${state.topbotTab}"]`);
    if (tab) switchTab(tab, state.topbotTab);
  }
  const scroll = root.querySelector(".scroll-area");
  if (scroll && state.scrollTop > 0) scroll.scrollTop = state.scrollTop;
}

let __ownerDashApplying = false;
let __ownerDashApplyGen = 0;
let __ownerDashPaintedToken = "";
let __ownerDashApplyTimer = 0;
let __ownerDashAbort = null;
let __ownerDashApplyLockTimer = 0;

function _ownerDashboardIsAbortError(err) {
  return !!err && (
    err.name === "AbortError"
    || err.code === 20
    || /abort/i.test(String(err.message || ""))
  );
}

function _ownerDashboardPeriodToken(p) {
  const period = p || _ownerDashboardPeriod();
  return [
    period.kind || "today",
    period.month || "",
    period.from || "",
    period.to || "",
  ].join("|");
}

function _syncOwnerDashboardPeriodChips(root) {
  const el = root || document.getElementById("page-dashboard");
  const wrap = el?.querySelector?.(".od-dashboard-periods");
  if (!wrap) return;
  const selected = _ownerDashboardPeriod().kind;
  wrap.querySelectorAll("[data-od-quick]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-od-quick") === selected);
  });
}

function _setOwnerDashboardPeriodLoading(on) {
  const el = document.getElementById("page-dashboard");
  if (el) el.classList.toggle("od-period-loading", !!on);
}

function _releaseOwnerDashboardApplyLock(gen) {
  if (gen != null && gen !== __ownerDashApplyGen) return;
  __ownerDashApplying = false;
  window.__ownerDashApplying = false;
  _setOwnerDashboardPeriodLoading(false);
  if (__ownerDashApplyLockTimer) {
    clearTimeout(__ownerDashApplyLockTimer);
    __ownerDashApplyLockTimer = 0;
  }
}

function _cancelOwnerDashboardPeriodLoad() {
  if (__ownerDashApplyTimer) {
    clearTimeout(__ownerDashApplyTimer);
    __ownerDashApplyTimer = 0;
  }
  __ownerDashApplyGen += 1;
  if (typeof bumpDashboardFetchSeq === "function") bumpDashboardFetchSeq();
  if (__ownerDashAbort) {
    try { __ownerDashAbort.abort(); } catch (_e) {}
    __ownerDashAbort = null;
  }
  _releaseOwnerDashboardApplyLock();
}

function _ownerDashboardVmMatchesSelected(vm) {
  if (typeof dashboardVmMatchesPeriod === "function") return dashboardVmMatchesPeriod(vm);
  return !!(vm && vm.ok);
}

function _paintOwnerDashboardPeriodLabel(p) {
  const label = _ownerDashboardPeriodLabel(p || _ownerDashboardPeriod());
  const root = document.getElementById("page-dashboard");
  if (!root) return label;
  const badge = root.querySelector(".period-badge");
  if (badge) badge.textContent = label + " ▾";
  const sub = root.querySelector(".header-sub");
  if (sub) sub.textContent = label;
  return label;
}

function renderOwnerDashboard(options) {
  const opts = options || {};
  if (typeof canAccessDashboard === "function" && !canAccessDashboard()) {
    goPage("stats");
    return;
  }
  const el = document.getElementById("page-dashboard");
  if (!el) return;
  const vm = opts.vm || (typeof getDashboardScreenVm === "function" ? getDashboardScreenVm() : null);
  const vmMatches = _ownerDashboardVmMatchesSelected(vm);
  const ready = vm && vmMatches && (typeof dashboardScreenReady === "function" ? dashboardScreenReady(vm) : !!vm.ok);
  const hasContent = !!el.querySelector(".phone-wrap");
  if (__ownerDashApplying && !vmMatches) return;
  if (vm && vm.ok && !vmMatches) {
    if (hasContent) return;
  }
  if (!ready) {
    if (opts.skipLoad || __ownerDashApplying) {
      if (vm && vm.ok && vmMatches) applyOwnerDashboardVm(vm);
      return;
    }
    const err = typeof screenLoadError === "function" ? screenLoadError("dashboard") : null;
    const staleForbidden = _dashboardErrIsStaleForbidden(err)
      && typeof canAccessDashboard === "function"
      && canAccessDashboard();
    if (hasContent && !staleForbidden) {
      if (typeof ensureScreenLoaded === "function") {
        ensureScreenLoaded("dashboard", { tries: 1, force: false, keepStale: true })
          .then(() => renderOwnerDashboard({ force: true }))
          .catch(() => null);
      }
      return;
    }
    if (err && !staleForbidden && typeof screenErrorHtml === "function") {
      el.innerHTML = screenErrorHtml("dashboard", "Dashboard", err);
      return;
    }
    if (staleForbidden && typeof invalidateDashboardScreenCache === "function") {
      invalidateDashboardScreenCache();
    }
    el.innerHTML = `<div class="card" style="margin:12px"><div class="spin" style="width:22px;height:22px;border-width:2px;margin:8px auto"></div><div style="text-align:center;color:var(--hint);font-size:12px">Загрузка dashboard...</div></div>`;
    const forceLoad = !!staleForbidden || !!opts.force;
    if (typeof ensureScreenLoaded === "function") {
      ensureScreenLoaded("dashboard", { tries: 2, force: forceLoad, keepStale: !forceLoad })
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
  __ownerDashPaintedToken = _ownerDashboardPeriodToken();
  applyOwnerDashboardVm(vm, uiState);
}

function _ownerDashboardDefaultPeriod() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date()).reduce((out, part) => {
    if (part.type !== "literal") out[part.type] = part.value;
    return out;
  }, {});
  return {
    kind: Number(parts.day || 1) <= 15 ? "first_half" : "second_half",
    month: `${parts.year}-${parts.month}`,
    from: "",
    to: "",
  };
}

function _ownerDashboardPeriod() {
  if (typeof ensureOwnerDashboardPeriod === "function") return ensureOwnerDashboardPeriod();
  if (!S.ownerDashboardPeriod) S.ownerDashboardPeriod = _ownerDashboardDefaultPeriod();
  return S.ownerDashboardPeriod;
}

function _ownerDashboardPeriodLabel(p) {
  if (p.kind === "today") return "Сегодня";
  if (p.kind === "custom") return `${p.from || "—"} — ${p.to || "—"}`;
  const month = p.month || new Date().toISOString().slice(0, 7);
  const [year, mon] = month.split("-");
  const names = ["Янв","Фев","Мар","Апр","Май","Июн","Июл","Авг","Сен","Окт","Ноя","Дек"];
  const monLabel = names[Number(mon) - 1] || mon;
  if (p.kind === "first_half") return `1–15 ${monLabel} ${year}`;
  if (p.kind === "second_half") return `16–конец ${monLabel} ${year}`;
  if (p.kind === "month") return `Месяц ${monLabel} ${year}`;
  return "Период";
}

function setOwnerDashboardPeriodQuick(kind) {
  const p = _ownerDashboardPeriod();
  p.kind = ["today", "first_half", "second_half", "month", "custom"].includes(kind) ? kind : "month";
  if (p.kind !== "custom") {
    p.month = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Kyiv",
      year: "numeric",
      month: "2-digit",
    }).format(new Date()).replace("/", "-");
    p.from = "";
    p.to = "";
    applyOwnerDashboardPeriod();
  } else {
    openOwnerDashboardPeriodPicker();
  }
}

function openOwnerDashboardPeriodPicker() {
  _renderOwnerDashboardPeriodPicker();
}

function _renderOwnerDashboardPeriodPicker() {
  const p = _ownerDashboardPeriod();
  const month = p.month || new Date().toISOString().slice(0, 7);
  const options = [
    ["today", "Сегодня"],
    ["first_half", "1–15"],
    ["second_half", "16–конец"],
    ["month", "Месяц"],
    ["custom", "Свой"],
  ];
  const needsMonth = p.kind === "first_half" || p.kind === "second_half" || p.kind === "month";
  showSheet(`<h3 style="margin-bottom:10px">Период</h3>
    <div class="od-period-row">
      ${options.map(([kind, label]) =>
        `<button type="button" class="od-period-chip${p.kind === kind ? " active" : ""}" data-od-kind="${kind}">${label}</button>`
      ).join("")}
    </div>
    <div id="owner-dashboard-month-wrap" style="display:${needsMonth ? "block" : "none"};margin-top:10px">
      <div style="color:var(--hint);font-size:11px;margin-bottom:4px">Месяц</div>
      <input id="owner-dashboard-month" type="month" value="${month}" class="input" style="padding:8px;font-size:13px">
    </div>
    <div id="owner-dashboard-custom" style="display:${p.kind === "custom" ? "grid" : "none"};grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
      <div><div style="font-size:11px;color:var(--hint);margin-bottom:4px">С</div><input id="owner-dashboard-from" type="date" value="${p.from || ""}" class="input" style="padding:8px;font-size:13px"></div>
      <div><div style="font-size:11px;color:var(--hint);margin-bottom:4px">По</div><input id="owner-dashboard-to" type="date" value="${p.to || ""}" class="input" style="padding:8px;font-size:13px"></div>
    </div>
    <button type="button" class="sheetbtn" style="margin-top:12px;padding:11px;font-size:14px" onclick="applyOwnerDashboardPeriod()">Применить</button>
    <button type="button" class="sheetbtn cancel" style="padding:11px;font-size:14px" onclick="closeSheet()">Отмена</button>`);
}

function _readOwnerDashboardPeriodFromSheet(p) {
  const period = p || _ownerDashboardPeriod();
  period.month = document.getElementById("owner-dashboard-month")?.value || period.month || new Date().toISOString().slice(0, 7);
  period.from = document.getElementById("owner-dashboard-from")?.value || period.from || "";
  period.to = document.getElementById("owner-dashboard-to")?.value || period.to || "";
  if (period.kind !== "custom") {
    period.from = "";
    period.to = "";
  }
  return period;
}

function selectOwnerDashboardPeriodKind(kind) {
  const p = _ownerDashboardPeriod();
  p.kind = kind;
  _readOwnerDashboardPeriodFromSheet(p);
  const sheet = document.getElementById("sheet");
  if (sheet) {
    sheet.querySelectorAll(".od-period-chip").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-od-kind") === kind);
    });
    const monthWrap = document.getElementById("owner-dashboard-month-wrap");
    const customWrap = document.getElementById("owner-dashboard-custom");
    const needsMonth = kind === "first_half" || kind === "second_half" || kind === "month";
    if (monthWrap) monthWrap.style.display = needsMonth ? "block" : "none";
    if (customWrap) customWrap.style.display = kind === "custom" ? "grid" : "none";
  }
  _paintOwnerDashboardPeriodLabel(p);
  if (kind !== "custom") applyOwnerDashboardPeriod();
}

function applyOwnerDashboardVm(vm, uiState) {
  const el = document.getElementById("page-dashboard");
  if (!el || !vm || !vm.ok) return false;
  const state = uiState || _captureOwnerDashboardUiState();
  __ownerDashVmSnap = _ownerDashVmSnapshot(vm);
  __ownerDashPaintedToken = _ownerDashboardPeriodToken(vm.period || _ownerDashboardPeriod());
  const html = buildDashboardHtml(vm);
  const existingChrome = el.querySelector(".od-dashboard-periods");
  const existingBody = el.querySelector(".scroll-area");
  if (existingChrome && existingBody) {
    const tmp = document.createElement("template");
    tmp.innerHTML = html;
    const nextBody = tmp.content.querySelector(".scroll-area");
    if (nextBody) {
      existingBody.replaceWith(nextBody);
      _syncOwnerDashboardPeriodChips(el);
      _applyOwnerDashboardUiState(state);
      return true;
    }
  }
  el.innerHTML = html;
  _applyOwnerDashboardUiState(state);
  return true;
}

function _commitOwnerDashboardPayload(data, token) {
  if (token && token !== _ownerDashboardPeriodToken()) return false;
  if (typeof dashboardVmMatchesPeriod === "function" && !dashboardVmMatchesPeriod(data)) return false;
  if (typeof applyScreenPayload === "function") applyScreenPayload("dashboard", data);
  window.MiniAppStore?.setScreenData?.("dashboard", data);
  const keyFn = typeof _screenQueryKey === "function" ? _screenQueryKey : window._screenQueryKey;
  if (typeof keyFn === "function") {
    window.MiniAppQueryClient?.setQueryData?.(keyFn("dashboard"), data);
  }
  return true;
}

async function fetchOwnerDashboardVm(period, opts) {
  const options = opts || {};
  const p = period || _ownerDashboardPeriod();
  const token = options.token || _ownerDashboardPeriodToken(p);
  const signal = options.signal;
  let r;
  if (typeof ScreenApi !== "undefined" && ScreenApi.load) {
    r = await ScreenApi.load("dashboard", {
      period: p.kind || "today",
      periodMonth: p.month || "",
      customFrom: p.kind === "custom" ? p.from : "",
      customTo: p.kind === "custom" ? p.to : "",
      miniappPriority: "critical",
      miniappTimeoutMs: 25000,
      signal,
    });
  } else {
    const params = new URLSearchParams();
    params.set("period", p.kind || "today");
    if (p.month) params.set("period_month", p.month);
    if (p.kind === "custom" && p.from) params.set("from", p.from);
    if (p.kind === "custom" && p.to) params.set("to", p.to);
    params.set("_ts", String(Date.now()));
    r = await fetch("/api/miniapp/screens/dashboard?" + params.toString(), {
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
  }
  const data = await r.json().catch(() => ({}));
  if (signal && signal.aborted) {
    const err = new Error("aborted");
    err.name = "AbortError";
    throw err;
  }
  if (!r.ok || !data.ok) {
    const err = new Error(data.error || "dashboard_load_failed");
    err.status = r.status;
    throw err;
  }
  _commitOwnerDashboardPayload(data, token);
  return data;
}

async function _runOwnerDashboardPeriodLoad(token) {
  const p = _ownerDashboardPeriod();
  if (token && token !== _ownerDashboardPeriodToken(p)) {
    _releaseOwnerDashboardApplyLock();
    return;
  }
  const gen = ++__ownerDashApplyGen;
  if (typeof bumpDashboardFetchSeq === "function") bumpDashboardFetchSeq();
  if (__ownerDashAbort) {
    try { __ownerDashAbort.abort(); } catch (_e) {}
  }
  __ownerDashAbort = typeof AbortController !== "undefined" ? new AbortController() : null;
  __ownerDashApplying = true;
  window.__ownerDashApplying = true;
  __ownerDashVmSnap = "";
  _setOwnerDashboardPeriodLoading(true);
  _syncOwnerDashboardPeriodChips();
  _paintOwnerDashboardPeriodLabel(p);
  const badge = document.querySelector("#page-dashboard .period-badge");
  if (badge) badge.textContent = _ownerDashboardPeriodLabel(p) + " …";
  if (__ownerDashApplyLockTimer) clearTimeout(__ownerDashApplyLockTimer);
  __ownerDashApplyLockTimer = setTimeout(() => _releaseOwnerDashboardApplyLock(gen), 25000);
  try {
    const data = await fetchOwnerDashboardVm(p, {
      signal: __ownerDashAbort && __ownerDashAbort.signal,
      token,
    });
    if (gen !== __ownerDashApplyGen) return;
    if (token !== _ownerDashboardPeriodToken()) return;
    applyOwnerDashboardVm(data);
  } catch (err) {
    if (gen !== __ownerDashApplyGen || _ownerDashboardIsAbortError(err)) return;
    if (typeof toast === "function") toast("Не удалось применить период");
    console.error("dashboard period load failed", err);
    _paintOwnerDashboardPeriodLabel(p);
  } finally {
    if (gen === __ownerDashApplyGen) _releaseOwnerDashboardApplyLock(gen);
  }
}

function applyOwnerDashboardPeriod() {
  const p = _readOwnerDashboardPeriodFromSheet(_ownerDashboardPeriod());
  if (p.kind === "custom" && (!p.from || !p.to || p.from > p.to)) {
    if (typeof toast === "function") toast("Укажите корректные даты");
    return;
  }
  closeSheet();
  _syncOwnerDashboardPeriodChips();
  _paintOwnerDashboardPeriodLabel(p);
  _cancelOwnerDashboardPeriodLoad();
  __ownerDashApplying = true;
  window.__ownerDashApplying = true;
  _setOwnerDashboardPeriodLoading(true);
  const token = _ownerDashboardPeriodToken(p);
  __ownerDashApplyTimer = setTimeout(() => {
    __ownerDashApplyTimer = 0;
    _runOwnerDashboardPeriodLoad(token);
  }, 180);
}

window.openOwnerDashboardPeriodPicker = openOwnerDashboardPeriodPicker;
window.selectOwnerDashboardPeriodKind = selectOwnerDashboardPeriodKind;
window.setOwnerDashboardPeriodQuick = setOwnerDashboardPeriodQuick;
window.applyOwnerDashboardPeriod = applyOwnerDashboardPeriod;
window.fetchOwnerDashboardVm = fetchOwnerDashboardVm;
window.renderOwnerDashboard = renderOwnerDashboard;
window.toggleAgencyHealth = toggleAgencyHealth;
window.toggleAgencyHealthDetail = toggleAgencyHealthDetail;

if (!window.__ownerDashSheetBound) {
  window.__ownerDashSheetBound = true;
  document.addEventListener("click", (event) => {
    const quick = event.target && event.target.closest && event.target.closest("#page-dashboard [data-od-quick]");
    if (quick) {
      event.preventDefault();
      event.stopPropagation();
      setOwnerDashboardPeriodQuick(quick.getAttribute("data-od-quick"));
      return;
    }
    const chip = event.target && event.target.closest && event.target.closest("#sheet [data-od-kind]");
    if (!chip) return;
    event.preventDefault();
    event.stopPropagation();
    selectOwnerDashboardPeriodKind(chip.getAttribute("data-od-kind"));
  }, true);
}


function toggleOwnerDashboardExpenses(button) {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  __ownerDashExpensesOpen = !__ownerDashExpensesOpen;
  const card = button?.closest(".snap-card--expenses") || root.querySelector(".snap-card--expenses");
  const detail = root.querySelector(".snapshot-expenses-detail");
  if (card) {
    card.classList.toggle("open", __ownerDashExpensesOpen);
    card.setAttribute("aria-expanded", String(__ownerDashExpensesOpen));
  }
  if (detail) {
    detail.classList.toggle("open", __ownerDashExpensesOpen);
    detail.hidden = !__ownerDashExpensesOpen;
  }
  if (!__ownerDashExpensesOpen) __ownerDashExpensesGroup = null;
}

function toggleOwnerDashboardExpenseGroup(button) {
  const root = document.getElementById("page-dashboard");
  const group = button?.closest(".snapshot-expenses-group");
  if (!root || !group) return;
  const open = group.classList.toggle("open");
  root.querySelectorAll(".snapshot-expenses-group").forEach((item) => {
    if (item === group) return;
    item.classList.remove("open");
    const itemButton = item.querySelector(".snapshot-expenses-group-toggle");
    if (itemButton) itemButton.setAttribute("aria-expanded", "false");
  });
  root.querySelectorAll(".snapshot-expenses-group-toggle").forEach((item) => {
    item.setAttribute("aria-expanded", String(item.closest(".snapshot-expenses-group") === group && open));
  });
  __ownerDashExpensesGroup = open ? group.dataset.expensesGroup : null;
}

function toggleAgencyHealth() {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  __ownerDashHealthOpen = !__ownerDashHealthOpen;
  const panel = root.querySelector(".health-panel");
  const toggle = root.querySelector(".health-toggle");
  const details = root.querySelector(".health-details");
  if (panel) panel.classList.toggle("open", __ownerDashHealthOpen);
  if (toggle) toggle.setAttribute("aria-expanded", String(__ownerDashHealthOpen));
  if (details) details.classList.toggle("open", __ownerDashHealthOpen);
}

function toggleAgencyHealthDetail(id) {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  const next = __ownerDashActiveHealthDetail === id ? null : id;
  __ownerDashActiveHealthDetail = next;
  __ownerDashHealthOpen = Boolean(next);
  const panel = root.querySelector(".health-panel");
  const details = root.querySelector(".health-details");
  const toggle = root.querySelector(".health-toggle");
  if (panel) panel.classList.toggle("open", __ownerDashHealthOpen);
  if (details) details.classList.toggle("open", __ownerDashHealthOpen);
  if (toggle) toggle.setAttribute("aria-expanded", String(__ownerDashHealthOpen));
  root.querySelectorAll(".health-detail-panel").forEach((item) => {
    item.classList.toggle("open", item.id === `health-detail-${next}`);
  });
  root.querySelectorAll(".health-metric--expandable").forEach((button) => {
    const key = button.querySelector("em")?.textContent === "Модели" ? "models" : "team";
    button.classList.toggle("active", key === next);
    button.setAttribute("aria-expanded", String(key === next));
  });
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
  const radarId = id === "today" || id === "yesterday" ? "comparison" : (id === "forecast" ? "pace" : id);
  const panel = root.querySelector("#radar-" + radarId);
  const card = root.querySelector(`.radar-card[data-radar="${radarId}"]`);
  if (!panel) return;
  if (__ownerDashActiveRadar === radarId) {
    panel.classList.remove("open");
    if (card) card.classList.remove("active");
    __ownerDashActiveRadar = null;
    return;
  }
  root.querySelectorAll(".radar-expand").forEach((p) => p.classList.remove("open"));
  root.querySelectorAll(".radar-card").forEach((c) => c.classList.remove("active"));
  panel.classList.add("open");
  if (card) card.classList.add("active");
  __ownerDashActiveRadar = radarId;
}

function toggleMoneyMap(button) {
  const root = document.getElementById("page-dashboard");
  if (!root) return;
  const panel = button?.closest(".money-map-panel");
  if (!panel) return;
  const open = panel.classList.toggle("open");
  button.setAttribute("aria-expanded", String(open));
}

function toggleMoneyMapGroup(button) {
  const root = document.getElementById("page-dashboard");
  const group = button?.closest(".money-map-group");
  if (!root || !group) return;
  const open = group.classList.toggle("open");
  root.querySelectorAll(".money-map-group").forEach((item) => {
    if (item !== group) item.classList.remove("open");
  });
  root.querySelectorAll(".money-map-group-toggle").forEach((item) => {
    item.setAttribute("aria-expanded", String(item.closest(".money-map-group") === group && open));
  });
  __ownerDashActiveMoneyGroup = open ? group.dataset.moneyGroup : null;
}

function toggleTopbot(button) {
  const root = document.getElementById("page-dashboard");
  const wrap = button?.closest(".topbot-wrap") || root?.querySelector(".topbot-wrap");
  if (!wrap) return;
  __ownerDashTopbotOpen = wrap.classList.toggle("open");
  const toggle = wrap.querySelector(".topbot-toggle");
  if (toggle) toggle.setAttribute("aria-expanded", String(__ownerDashTopbotOpen));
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
