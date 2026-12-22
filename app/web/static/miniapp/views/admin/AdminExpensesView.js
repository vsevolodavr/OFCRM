/* Expenses screen. Kept separate from payroll and analytics legacy views. */
let __expensesViewRows = [];
let __expensesViewCategoriesCache = [];
let __expensesViewRequest = 0;

// Amounts over the bars were pale yellow: unreadable on the light theme.
function _chartLight(){ return document.documentElement.classList.contains("ui-clean--light"); }
function _expenseBusinessDateKey(row){
  const raw=String(row?.occurredAt || row?.createdAt || "").trim();
  if(!raw) return "";
  const date=new Date(raw);
  if(Number.isNaN(date.getTime())) return "";
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Kyiv",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date).reduce((out,part)=>{
    if(part.type!=="literal") out[part.type]=part.value;
    return out;
  },{});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

async function fetchExpensesViewAll(){
  let response = await ExpenseApi.list("");
  if(response.status === 401){
    const authenticated = await initAuth();
    if(!authenticated) return [];
    response = await ExpenseApi.list("");
  }
  const payload = await response.json().catch(()=>({}));
  if(!response.ok || !payload.ok) throw new Error(payload.error || "expenses_load_failed");
  return (payload.expenses || []).map((row)=>typeof _mapApiExpense === "function" ? _mapApiExpense(row) : row);
}

function _expensesViewMonthDate(){
  const value = S.expensesViewMonth || "";
  if(/^\d{4}-\d{2}$/.test(value)){
    const [year, month] = value.split("-").map(Number);
    return new Date(year, month - 1, 1);
  }
  return new Date(NOW.getFullYear(), NOW.getMonth(), 1);
}

function _expensesViewMonthKey(){
  const d = _expensesViewMonthDate();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
}

function _expensesViewPeriodLabel(){
  const d = _expensesViewMonthDate();
  return d.toLocaleString("ru-RU", { month:"long", year:"numeric" });
}

function _expensesViewMove(delta){
  const d = _expensesViewMonthDate();
  d.setMonth(d.getMonth() + Number(delta || 0));
  S.expensesViewMonth = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
  S.expensesViewYear = d.getFullYear();
  _expensesChartResetView();
  renderExpensesPage();
}

function _expensesViewMoveYear(delta){
  S.expensesViewYear = Number(S.expensesViewYear || NOW.getFullYear()) + Number(delta || 0);
  _expensesChartResetView();
  renderExpensesPage();
}

function _expensesViewRowsForMode(){
  if(S.expensesViewMode !== "year") return __expensesViewRows;
  return __expensesViewRows;
}

const EXPENSES_CHART_ZOOM_MIN = 1;
const EXPENSES_CHART_ZOOM_DEFAULT = 1.72;
const EXPENSES_CHART_ZOOM_MAX = 8;
const __expensesChart = {
  items: [],
  pan: 0,
  zoom: 1.35,
  selected: -1,
  raf: 0,
  intro: 1,
  introFrom: 0,
  animateNext: true,
  domPrefix: "expenses",
};
function _expensesChartDomId(suffix){
  return `${__expensesChart.domPrefix || "expenses"}-${suffix}`;
}
function _expensesChartStateKey(name){
  return __expensesChart.domPrefix === "analytics"
    ? `analyticsFinanceChart${name}`
    : `expensesView${name}`;
}

function _expensesChartResetView(){
  __expensesChart.pan = 0;
  __expensesChart.zoom = EXPENSES_CHART_ZOOM_DEFAULT;
  __expensesChart.selected = __expensesChart.domPrefix === "analytics"
    ? Number.isInteger(Number(S.analyticsFinanceChartSelected)) ? Number(S.analyticsFinanceChartSelected) : -1
    : -1;
  if(__expensesChart.selected >= __expensesChart.items.length){
    __expensesChart.selected = -1;
    if(__expensesChart.domPrefix === "analytics") S.analyticsFinanceChartSelected = -1;
  }
  S[_expensesChartStateKey("Zoom")] = EXPENSES_CHART_ZOOM_DEFAULT;
  S[_expensesChartStateKey("Pan")] = 0;
  __expensesChart.animateNext = true;
}

function _expensesChartAmountLabel(value){
  const amount = Math.round(Number(value) || 0);
  if(amount >= 100000) return "$" + Math.round(amount / 1000) + "k";
  if(amount >= 1000) return "$" + (amount / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return "$" + amount;
}

function _expensesChartItems(rows){
  const mode = S.expensesViewMode || "month";
  const targetMonth = _expensesViewMonthKey();
  const targetYear = String(S.expensesViewYear || NOW.getFullYear());
  const count = mode === "year" ? 12 : new Date(_expensesViewMonthDate().getFullYear(), _expensesViewMonthDate().getMonth()+1, 0).getDate();
  const labels = mode === "year"
    ? ["Ян","Фев","Мар","Апр","Май","Июн","Июл","Авг","Сен","Окт","Ноя","Дек"]
    : Array.from({length:count}, (_, i)=>String(i+1));
  return labels.map((label, index)=>{
    const matching = (rows || []).filter((row)=>{
      const key = _expenseBusinessDateKey(row);
      if(!key) return false;
      if(mode === "year") return key.slice(0,4) === targetYear && Number(key.slice(5,7)) === index + 1;
      return key.slice(0,7) === targetMonth && Number(key.slice(8,10)) === index + 1;
    });
    const value = matching.reduce((sum, row)=>sum + Math.max(0, Number(row.amount || 0)), 0);
    return { label, value, rows: matching };
  });
}

function _expensesViewChart(rows, options={}){
  const mode = S.expensesViewMode || "month";
  __expensesChart.items = Array.isArray(options.items) ? options.items : _expensesChartItems(rows);
  const stateZoomKey = _expensesChartStateKey("Zoom");
  const statePanKey = _expensesChartStateKey("Pan");
  __expensesChart.pan = Number(S[statePanKey] || 0);
  if(!S[stateZoomKey] || Number(S[stateZoomKey]) <= 1 || Number(S[stateZoomKey]) === 1.35 || (stateZoomKey === "expensesViewZoom" && Number(S[stateZoomKey]) === 2.6)) S[stateZoomKey] = EXPENSES_CHART_ZOOM_DEFAULT;
  __expensesChart.zoom = Math.max(EXPENSES_CHART_ZOOM_MIN, Math.min(EXPENSES_CHART_ZOOM_MAX, Number(S[stateZoomKey] || EXPENSES_CHART_ZOOM_DEFAULT)));
  __expensesChart.selected = -1;
  if(__expensesChart.animateNext){
    __expensesChart.intro = 0;
    __expensesChart.introFrom = performance.now();
    __expensesChart.animateNext = false;
  }else{
    __expensesChart.intro = 1;
  }
  const prefix = __expensesChart.domPrefix || "expenses";
  const showMode = options.showMode !== false;
  const title = options.title || (mode==="year" ? "По месяцам" : "По дням");
  const controls = options.controlsHtml || (showMode?`<span class="expenses-chart-mode"><button type="button" class="${mode==="month"?"active":""}" onclick="_expensesChartResetView();S.expensesViewMode='month';renderExpensesPage()">Месяц</button><button type="button" class="${mode==="year"?"active":""}" onclick="_expensesChartResetView();S.expensesViewMode='year';S.expensesViewYear=${Number(S.expensesViewYear || NOW.getFullYear())};renderExpensesPage()">Год</button></span>`:"");
  return `<div class="expenses-chart-card">
    <div class="expenses-chart-head"><span>${title}</span>${controls}</div>
    <div class="expenses-chart-viewport" id="${prefix}-chart-viewport"><canvas id="${prefix}-chart-canvas" class="expenses-chart-canvas"></canvas></div>
    <div id="${prefix}-bucket-detail" class="expenses-bucket-detail" hidden></div>
  </div>`;
}

function _expensesChartMetrics(){
  const vp = document.getElementById(_expensesChartDomId("chart-viewport"));
  const items = __expensesChart.items || [];
  const width = vp ? vp.clientWidth : 320;
  const n = Math.max(items.length, 1);
  const slot = (width / n) * __expensesChart.zoom;
  const content = slot * n;
  const minPan = Math.min(0, width - content);
  return { width, n, slot, content, minPan };
}

function _expensesChartClamp(){
  __expensesChart.zoom = Math.max(EXPENSES_CHART_ZOOM_MIN, Math.min(EXPENSES_CHART_ZOOM_MAX, __expensesChart.zoom));
  const { minPan } = _expensesChartMetrics();
  __expensesChart.pan = Math.max(minPan, Math.min(0, __expensesChart.pan));
  S[_expensesChartStateKey("Zoom")] = __expensesChart.zoom;
  S[_expensesChartStateKey("Pan")] = __expensesChart.pan;
}

function _expensesChartZoomAt(focalX, nextZoom){
  const prev = __expensesChart.zoom;
  const zoom = Math.max(EXPENSES_CHART_ZOOM_MIN, Math.min(EXPENSES_CHART_ZOOM_MAX, nextZoom));
  if(Math.abs(zoom - prev) < 0.0001) return false;
  const world = (focalX - __expensesChart.pan) / prev;
  __expensesChart.zoom = zoom;
  __expensesChart.pan = focalX - world * zoom;
  _expensesChartClamp();
  return true;
}

function drawExpensesChart(){
  const canvas = document.getElementById(_expensesChartDomId("chart-canvas"));
  const vp = document.getElementById(_expensesChartDomId("chart-viewport"));
  if(!canvas || !vp) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(1, vp.clientWidth);
  const height = 188;
  if(canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)){
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const items = __expensesChart.items || [];
  const max = Math.max(...items.map((item)=>item.value), 1);
  const plotTop = 22;
  const plotBottom = height - 24;
  const plotH = plotBottom - plotTop;
  let intro = 1;
  if(__expensesChart.intro < 1){
    intro = Math.min(1, (performance.now() - __expensesChart.introFrom) / 420);
    __expensesChart.intro = intro;
    intro = 1 - Math.pow(1 - intro, 3);
  }
  _expensesChartClamp();
  const { slot } = _expensesChartMetrics();
  const gap = Math.max(2, Math.min(8, slot * 0.22));
  const barW = Math.max(2, slot - gap);
  ctx.strokeStyle = (window.OfUiDesign?OfUiDesign.ink(0.05):"rgba(255,255,255,0.05)");
  ctx.lineWidth = 1;
  for(let i=0;i<4;i++){
    const y = plotTop + plotH * i / 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  items.forEach((item, index)=>{
    const x = __expensesChart.pan + index * slot + gap / 2;
    if(x + barW < -8 || x > width + 8) return;
    const targetH = item.value ? Math.max(6, (item.value / max) * plotH) : 3;
    const h = targetH * intro;
    const y = plotBottom - h;
    const selected = index === __expensesChart.selected;
    const grad = ctx.createLinearGradient(0, y, 0, plotBottom);
    if(item.value){
      grad.addColorStop(0, selected ? "#fde68a" : "#fbbf24");
      grad.addColorStop(1, selected ? "#fb923c" : "#f97316");
    }else{
      grad.addColorStop(0, (window.OfUiDesign?OfUiDesign.ink(0.16):"rgba(255,255,255,0.16)"));
      grad.addColorStop(1, (window.OfUiDesign?OfUiDesign.ink(0.06):"rgba(255,255,255,0.06)"));
    }
    ctx.fillStyle = grad;
    if(selected && item.value){
      ctx.shadowColor = "rgba(251,191,36,0.55)";
      ctx.shadowBlur = 16;
    }else{
      ctx.shadowBlur = 0;
    }
    const radius = Math.min(6, barW / 2);
    ctx.beginPath();
    ctx.moveTo(x, plotBottom);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.lineTo(x + barW - radius, y);
    ctx.quadraticCurveTo(x + barW, y, x + barW, y + radius);
    ctx.lineTo(x + barW, plotBottom);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    if(item.value && intro > 0.65){
      const amountText = barW >= 36 ? fmtA(item.value) : _expensesChartAmountLabel(item.value);
      const fontSize = barW >= 28 ? 10 : (barW >= 16 ? 9 : 8);
      ctx.font = `800 ${fontSize}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = _chartLight() ? (selected ? "#101828" : "#475467") : (selected ? "#fde68a" : "rgba(253,230,138,0.92)");
      ctx.fillText(amountText, x + barW / 2, Math.max(11, y - 5));
    }
    ctx.fillStyle = _chartLight() ? (selected ? "#101828" : "#667085") : (selected ? "#e2e8f0" : "rgba(148,163,184,0.86)");
    ctx.font = "700 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(item.label, x + barW / 2, height - 8);
  });
  if(__expensesChart.intro < 1) scheduleExpensesChartDraw();
}

function scheduleExpensesChartDraw(){
  if(__expensesChart.raf) return;
  __expensesChart.raf = requestAnimationFrame(()=>{
    __expensesChart.raf = 0;
    drawExpensesChart();
  });
}

function _expensesChartIndexAt(clientX){
  const vp = document.getElementById(_expensesChartDomId("chart-viewport"));
  if(!vp) return -1;
  const x = clientX - vp.getBoundingClientRect().left;
  const { slot, n } = _expensesChartMetrics();
  const index = Math.floor((x - __expensesChart.pan) / slot);
  return index >= 0 && index < n ? index : -1;
}

function showExpensesBucket(index){
  const el = document.getElementById(_expensesChartDomId("bucket-detail"));
  const item = __expensesChart.items[index];
  if(!el || !item) return;
  __expensesChart.selected = index;
  if(__expensesChart.domPrefix === "analytics") S.analyticsFinanceChartSelected = index;
  el.hidden = false;
  const list = item.rows || [];
  el.innerHTML = `<b>${escapeHtml(String(item.label))}</b> · ${list.length ? list.map((row)=>`${escapeHtml(row.type || row.typeId || "Доход")}${row.model ? ` · ${escapeHtml(expenseModelLabel(row))}` : ""} · <strong>${fmtA(Number(row.amount ?? row.amt ?? 0))}</strong>`).join("<br>") : "расходов нет"}`;
  scheduleExpensesChartDraw();
}

function bindExpensesChartGestures(){
  const vp = document.getElementById(_expensesChartDomId("chart-viewport"));
  if(!vp || vp.dataset.gesturesBound === "1") return;
  vp.dataset.gesturesBound = "1";
  const pointers = new Map();
  let moved = 0;
  let lastX = 0;
  let pinchDist = 0;
  let pinchZoom = 1;
  const pointX = (event)=>event.clientX ?? event.touches?.[0]?.clientX ?? 0;
  vp.addEventListener("wheel", (event)=>{
    event.preventDefault();
    const focal = event.clientX - vp.getBoundingClientRect().left;
    const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08;
    if(_expensesChartZoomAt(focal, __expensesChart.zoom * factor)) scheduleExpensesChartDraw();
  }, {passive:false});
  vp.addEventListener("pointerdown", (event)=>{
    if(event.button != null && event.button !== 0) return;
    event.preventDefault();
    vp.setPointerCapture?.(event.pointerId);
    vp.classList.add("is-dragging");
    pointers.set(event.pointerId, {x:event.clientX, y:event.clientY});
    lastX = event.clientX;
    moved = 0;
    if(pointers.size === 2){
      const pts = [...pointers.values()];
      pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      pinchZoom = __expensesChart.zoom;
    }
  }, {passive:false});
  vp.addEventListener("pointermove", (event)=>{
    if(!pointers.has(event.pointerId)) return;
    event.preventDefault();
    pointers.set(event.pointerId, {x:event.clientX, y:event.clientY});
    if(pointers.size === 2){
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const pinchFocal = ((pts[0].x + pts[1].x) / 2) - vp.getBoundingClientRect().left;
      if(_expensesChartZoomAt(pinchFocal, pinchZoom * (dist / pinchDist))) scheduleExpensesChartDraw();
      moved += 8;
      return;
    }
    const dx = event.clientX - lastX;
    lastX = event.clientX;
    if(Math.abs(dx) < 0.5) return;
    moved += Math.abs(dx);
    __expensesChart.pan += dx;
    _expensesChartClamp();
    scheduleExpensesChartDraw();
  }, {passive:false});
  const endPointer = (event)=>{
    if(event.pointerId != null) pointers.delete(event.pointerId);
    if(pointers.size === 1){
      lastX = [...pointers.values()][0].x;
      return;
    }
    if(pointers.size) return;
    vp.classList.remove("is-dragging");
    if(moved < 7){
      const index = _expensesChartIndexAt(pointX(event));
      if(index >= 0) showExpensesBucket(index);
    }
    moved = 0;
    _expensesChartClamp();
    scheduleExpensesChartDraw();
  };
  ["pointerup","pointercancel"].forEach((name)=>vp.addEventListener(name, endPointer));
  if(!window.__expensesChartResizeBound){
    window.__expensesChartResizeBound = true;
    window.addEventListener("resize", ()=>scheduleExpensesChartDraw());
  }
  scheduleExpensesChartDraw();
}

// Spec item 6: categories managed in "Расходы → Категории расходов". The form shows active ones in the
// saved order; archived ones are hidden from the form but stay on old expenses and in reports.
let __expenseCategoriesManaged = null;
let __expenseCategoriesLoading = null;
function loadExpenseCategories(force=false){
  if(!force && __expenseCategoriesManaged) return Promise.resolve(__expenseCategoriesManaged);
  if(!force && __expenseCategoriesLoading) return __expenseCategoriesLoading;
  if(!window.ExpenseApi || typeof ExpenseApi.categories !== "function") return Promise.resolve(null);
  __expenseCategoriesLoading = ExpenseApi.categories()
    .then((r)=>r.json().then((d)=>({ r, d })).catch(()=>({ r, d: {} })))
    .then(({ r, d })=>{
      if(r.ok && d && d.ok && Array.isArray(d.categories)) __expenseCategoriesManaged = d.categories;
      return __expenseCategoriesManaged;
    })
    .catch(()=>__expenseCategoriesManaged)
    .finally(()=>{ __expenseCategoriesLoading = null; });
  return __expenseCategoriesLoading;
}
function activeExpenseCategoryNames(){
  if(!Array.isArray(__expenseCategoriesManaged)) return null;
  return __expenseCategoriesManaged.filter((c)=>!c.archived).map((c)=>String(c.name || "")).filter(Boolean);
}
window.loadExpenseCategories = loadExpenseCategories;
window.activeExpenseCategoryNames = activeExpenseCategoryNames;

function _expensesViewCategories(modelName=""){
  const managed = activeExpenseCategoryNames();
  if(managed && !modelName) return managed;
  const values = __expensesViewCategoriesCache.concat(__expensesViewRows)
    .filter((row)=>!modelName || row.model === modelName)
    .map((row)=>String(row.type || "").trim())
    .filter(Boolean);
  return [...new Set(values)].sort((a,b)=>a.localeCompare(b,"ru"));
}

function chooseExpenseCategory(value){
  const input=document.getElementById("expense-type");
  if(input) input.value=String(value || "");
  document.querySelectorAll(".expenses-category-chip").forEach((chip)=>chip.classList.toggle("active", chip.dataset.value===String(value || "")));
}

function showExpensesAddChooser(){
  showSheet(`<h3>Добавить расход</h3>
    <div class="expenses-add-choice">
      <button type="button" onclick="showExpenseForm('model')"><span>★</span><b>На модель</b><small>Привязать расход к конкретной модели</small></button>
      <button type="button" onclick="showExpenseForm('other')"><span>＋</span><b>Прочие расходы</b><small>Общий расход без привязки к модели</small></button>
    </div>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

// Item 17: the model (person) of an expense = its group (set on the expense, or the group of the page it
// names); pages without a group are their own model. Page name is kept as detail.
function expenseModelLabel(row){
  if(!row || !row.model) return "";
  const group = String(row.modelGroupName || "").trim();
  if(group && group !== row.model) return `${group} · ${row.model}`;
  return group || row.model;
}
function expenseModelKey(row){
  if(!row || !row.model) return "";
  return String(row.modelGroupName || row.model).trim();
}

function _expenseModelOptionsHtml(){
  const groups = typeof modelGroupsList === "function" ? modelGroupsList() : [];
  const inGroup = new Set();
  const groupOpts = groups.map(g=>{
    const pages = (MODELS || []).filter(m=>String(m.groupId || "") === String(g.id));
    pages.forEach(m=>inGroup.add(String(m._uuid)));
    const active = pages.filter(m=>m.active !== false).length;
    return `<option value="g:${escapeHtml(g.id)}">${escapeHtml(g.name)} · ${active} стр.</option>`;
  }).join("");
  const pageOpts = (MODELS || []).filter(m=>m.active !== false && !inGroup.has(String(m._uuid)))
    .map(m=>`<option value="${escapeHtml(m.name)}">${escapeHtml(m.name)}</option>`).join("");
  return groupOpts && pageOpts
    ? `<optgroup label="Модели">${groupOpts}</optgroup><optgroup label="Страницы без модели">${pageOpts}</optgroup>`
    : groupOpts + pageOpts;
}

function showExpenseForm(kind){
  if(!Array.isArray(__expenseCategoriesManaged)){
    loadExpenseCategories().then((list)=>{ if(Array.isArray(list)) showExpenseForm(kind); });
  }
  const isModel = kind === "model";
  const modelOptions = _expenseModelOptionsHtml();
  const categories = _expensesViewCategories();
  showSheet(`<h3>${isModel ? "Расход на модель" : "Прочие расходы"}</h3>
    ${isModel ? `<div class="field"><label>Модель</label><select id="expense-model">${modelOptions}</select></div>` : ""}
    <div class="field"><label>Категория</label>
      <div class="expenses-category-drawer">${categories.length ? categories.map((value)=>`<button type="button" class="expenses-category-chip" data-value="${escapeHtml(value)}" onclick="chooseExpenseCategory(this.dataset.value)">${escapeHtml(value)}</button>`).join("") : `<span class="expenses-no-categories">Категорий пока нет</span>`}</div>
      <input id="expense-type" placeholder="Или создать новую категорию" autocomplete="off">
    </div>
    <div class="field"><label>Название расхода</label><input id="expense-title" placeholder="Краткое описание"></div>
    <div class="field"><label>Сумма, $</label><input type="text" inputmode="decimal" id="expense-amount" data-amount-expr autocomplete="off" placeholder="0"></div>
    <div class="field"><label>Дата</label><input type="date" id="expense-date" value="${toIsoDate(new Date())}"></div>
    <button class="sheetbtn" onclick="saveExpensesViewExpense('${kind}')">Сохранить расход</button>
    <button class="sheetbtn cancel" onclick="showExpensesAddChooser()">Назад</button>`);
}

async function saveExpensesViewExpense(kind){
  const type = (document.getElementById("expense-type")?.value || "").trim() || "Прочее";
  const title = (document.getElementById("expense-title")?.value || "").trim();
  const amountEl = document.getElementById("expense-amount");
  const amount = window.OfAmountExpr ? OfAmountExpr.commit(amountEl) : Number(amountEl?.value || 0);
  if(Number.isNaN(amount)){ toast("Ошибка в сумме: проверьте выражение"); return; }
  const occurredAt = document.getElementById("expense-date")?.value || toIsoDate(new Date());
  const model = kind === "model" ? (document.getElementById("expense-model")?.value || "") : "";
  if(amount <= 0){ toast("Введите сумму расхода"); return; }
  if(kind === "model" && !model){ toast("Выберите модель"); return; }
  try{
    const body = { amount, type, model, comment:title, occurred_at:occurredAt };
    if(model.startsWith("g:")){ body.model_group_id = model.slice(2); body.model = ""; }
    const response = await ExpenseApi.create(body);
    const payload = await response.json().catch(()=>({}));
    if(!response.ok || !payload.ok){ toast("Ошибка: " + (payload.error || "не удалось сохранить")); return; }
    EXPENSES = await fetchExpensesViewAll();
    loadExpenseCategories(true);
    closeSheet();
    toast("Расход добавлен");
    await renderExpensesPage();
  }catch(_e){ toast("Ошибка соединения"); }
}

function _expensesViewList(rows){
  if(!rows.length) return `<div class="expenses-empty">За выбранный период расходов нет</div>`;
  return rows.slice().sort((a,b)=>_expenseBusinessDateKey(b).localeCompare(_expenseBusinessDateKey(a))).map((row)=>{
    const date = _expenseBusinessDateKey(row) || row.date || "-";
    const canDelete=typeof canDeleteIncomeNow === "function" && canDeleteIncomeNow();
    const deleteButton=canDelete && row.id ? `<button type="button" class="expenses-row-delete" onclick="event.stopPropagation();confirmDeleteExpensesViewRow('${escapeHtml(String(row.id))}')">×</button>` : "";
    return `<div class="expenses-row"><div class="expenses-row-icon">${row.model ? "★" : "＋"}</div><div class="expenses-row-main"><b>${escapeHtml(row.type || "Прочее")}</b><span>${row.model ? escapeHtml(expenseModelLabel(row)) : "Общие расходы"}${row.comment ? ` · ${escapeHtml(row.comment)}` : ""}</span><small>${escapeHtml(date)}</small></div><strong>${fmtA(row.amount)}</strong>${deleteButton}</div>`;
  }).join("");
}

async function confirmDeleteExpensesViewRow(expenseId){
  if(typeof canDeleteIncomeNow === "function" && !canDeleteIncomeNow()){
    toast("Удаление доходов и расходов отключено в настройках проекта");
    return;
  }
  if(!expenseId || !window.confirm("Удалить этот расход? Он будет исключен из всех расчетов.")) return;
  try{
    const response=await ExpenseApi.remove(expenseId);
    const payload=await response.json().catch(()=>({}));
    if(!response.ok || !payload.ok) throw new Error(payload.error || "expense_delete_failed");
    toast("Расход удален");
    await renderExpensesPage();
  }catch(_error){
    toast("Не удалось удалить расход");
  }
}

function _expensesViewPie(rows){
  const totals=new Map();
  rows.forEach((row)=>{
    const main=row.model ? "На моделей" : "Прочие расходы";
    const child=main === "На моделей"
      ? (expenseModelKey(row) || "Модель не указана")
      : (String(row.type || "Прочее").trim() || "Прочее");
    if(!totals.has(main)) totals.set(main,{total:0,children:new Map(),modelGroup:main === "На моделей"});
    const group=totals.get(main);
    const amount=Math.max(0,Number(row.amount || 0));
    group.total+=amount;
    if(!group.children.has(child)){
      group.children.set(child,{
        amount:0,
        types:new Map(),
      });
    }
    const childData=group.children.get(child);
    childData.amount+=amount;
    const type=String(row.type || "Прочее").trim() || "Прочее";
    childData.types.set(type,(childData.types.get(type) || 0)+amount);
  });
  const items=[...totals.entries()].sort((a,b)=>b[1].total-a[1].total);
  const total=items.reduce((sum,item)=>sum+item[1].total,0);
  let cursor=0;
  const colors=["#ef4444","#f59e0b","#22c55e","#06b6d4","#3b82f6","#8b5cf6","#ec4899","#f97316","#84cc16","#14b8a6","#6366f1","#e11d48"];
  let colorIndex=0;
  const segments=[];
  const groups=items.map(([main,group],groupIndex)=>{
    const children=[...group.children.entries()].sort((a,b)=>b[1].amount-a[1].amount).map(([name,data])=>{
      const color=colors[colorIndex++%colors.length];
      const start=cursor;
      cursor+=total?data.amount/total*100:0;
      segments.push(`${color} ${start}% ${cursor}%`);
      return {name,amount:data.amount,color,types:[...data.types.entries()].sort((a,b)=>b[1]-a[1])};
    });
    return {main,group,children,groupIndex};
  });
  const openGroups=S.__expensesPieOpenGroups || {};
  const details=groups.map(({main,group,children,groupIndex})=>{
    const isOpen=Boolean(openGroups[groupIndex]);
    const childRows=children.map((child)=>{
      if(!group.modelGroup){
        const filterValue=encodeURIComponent(child.name).replace(/'/g,"%27");
        return `<button type="button" class="expenses-pie-child expenses-pie-filter-child" onclick="openExpensesJournalFromPie('category','${filterValue}')"><i style="background:${child.color}"></i><span>${escapeHtml(child.name)}</span><b>${fmtA(child.amount)}</b></button>`;
      }
      const typeHtml=child.types.map(([type,amount],typeIndex)=>{
        const typeColor=colors[(groupIndex+typeIndex+colorIndex)%colors.length];
        return `<span class="expenses-model-type"><i style="background:${typeColor}"></i>${escapeHtml(type)}</span>`;
      }).join("");
      const filterValue=encodeURIComponent(child.name).replace(/'/g,"%27");
      return `<button type="button" class="expenses-pie-child expenses-pie-model-child expenses-pie-filter-child" onclick="openExpensesJournalFromPie('model','${filterValue}')"><span class="expenses-model-name">${escapeHtml(child.name)}</span><span class="expenses-model-types">${typeHtml}</span><b>${fmtA(child.amount)}</b></button>`;
    }).join("");
    return `<section class="expenses-pie-group${isOpen?" open":""}"><button type="button" class="expenses-pie-main" aria-expanded="${isOpen}" onclick="toggleExpensesPieGroup(${groupIndex},this)"><span>${escapeHtml(main)}</span><b>${fmtA(group.total)}</b><em>⌄</em></button><div class="expenses-pie-details">${childRows}</div></section>`;
  }).join("");
  return `<div class="expenses-pie-card"><div class="expenses-chart-head"><span>По категориям</span></div><div class="expenses-pie-layout"><div class="expenses-pie" style="background:${total?`conic-gradient(${segments.join(",")})`:(window.OfUiDesign?OfUiDesign.ink(.08):"rgba(255,255,255,.08)")}"><span>${fmtA(total)}</span></div><div class="expenses-pie-legend">${details || `<span class="expenses-no-data">Нет категорий</span>`}</div></div></div>`;
}

function openExpensesJournalFromPie(filterKind, encodedValue){
  const value=decodeURIComponent(String(encodedValue || ""));
  if(!value) return;
  const viewMode=String(S.expensesViewMode || "month");
  const viewMonth=_expensesViewMonthKey();
  const viewYear=String(S.expensesViewYear || NOW.getFullYear());

  // A pie click starts a new journal query: never retain the other filter.
  S.expensesJournalCategory=filterKind==="category" ? value : "";
  S.expensesJournalModel=filterKind==="model" ? value : "";
  S.expensesJournalRange="month";
  S.expensesJournalDate=viewMode==="year" ? `${viewYear}-01-01` : `${viewMonth}-01`;
  S.__expensesJournalSessionDateInitialized=true;
  S.__expensesJournalSourcePeriod=null;
  showExpensesJournal();
}

function toggleExpensesPieGroup(index,button){
  const group=button && button.closest(".expenses-pie-group");
  if(!group) return;
  const open=group.classList.toggle("open");
  if(!S.__expensesPieOpenGroups) S.__expensesPieOpenGroups={};
  const groups=group.parentElement ? group.parentElement.querySelectorAll(".expenses-pie-group") : [];
  groups.forEach((item)=>{
    if(item===group) return;
    item.classList.remove("open");
    const itemButton=item.querySelector(".expenses-pie-main");
    if(itemButton) itemButton.setAttribute("aria-expanded","false");
  });
  Object.keys(S.__expensesPieOpenGroups).forEach((key)=>{S.__expensesPieOpenGroups[key]=false;});
  S.__expensesPieOpenGroups[index]=open;
  button.setAttribute("aria-expanded",String(open));
}

function showExpensesJournal(){
  const category=String(S.expensesJournalCategory || "");
  const model=String(S.expensesJournalModel || "");
  const range=String(S.expensesJournalRange || "month");
  const sourcePeriod = S.expensesViewMode === "year"
    ? String(S.expensesViewYear || NOW.getFullYear())
    : _expensesViewMonthKey();
  if(!S.__expensesJournalSessionDateInitialized){
    S.expensesJournalDate=toIsoDate(new Date());
    S.__expensesJournalSessionDateInitialized=true;
  }
  if(S.__expensesJournalSourcePeriod !== sourcePeriod && S.__expensesJournalSourcePeriod){
    const currentKey=String(S.expensesJournalDate).slice(0,7);
    if(S.expensesViewMode !== "year" && currentKey !== String(sourcePeriod).slice(0,7)){
      S.expensesJournalDate=`${sourcePeriod}-01`;
    }
  }
  S.__expensesJournalSourcePeriod=sourcePeriod;
  const date=String(S.expensesJournalDate);
  const canNext=date < toIsoDate(new Date());
  const journalRows = Array.isArray(EXPENSES) && EXPENSES.length ? EXPENSES : __expensesViewRows;
  const categories=[...new Set(journalRows.map((row)=>String(row.type || "").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ru"));
  const models=[...new Set(journalRows.map((row)=>expenseModelKey(row)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ru"));
  const anchor=new Date(`${date}T12:00:00`);
  const start=new Date(anchor);
  if(range==="week"){const day=(start.getDay()+6)%7;start.setDate(start.getDate()-day);}
  if(range==="month") start.setDate(1);
  const end=new Date(start);
  if(range==="day") end.setDate(end.getDate()+1);
  if(range==="week") end.setDate(end.getDate()+7);
  if(range==="month") end.setMonth(end.getMonth()+1);
  const journalDateLabel = range === "month"
    ? start.toLocaleDateString("ru-RU",{month:"long",year:"numeric"})
    : range === "week"
      ? `${start.toLocaleDateString("ru-RU",{day:"numeric",month:"short"})} - ${new Date(end.getTime()-86400000).toLocaleDateString("ru-RU",{day:"numeric",month:"short"})}`
      : new Date(`${date}T12:00:00`).toLocaleDateString("ru-RU",{day:"numeric",month:"long",year:"numeric"});
  const filtered=journalRows.filter((row)=>{
    const rowKey=_expenseBusinessDateKey(row);
    const startKey=toIsoDate(start);
    const endKey=toIsoDate(end);
    return rowKey && rowKey>=startKey && rowKey<endKey && (!category || row.type===category) && (!model || expenseModelKey(row)===model);
  });
  openJournalSubpage("expenses-journal",()=>`<div class="journal-shell expenses-journal-shell"><div class="journal-header"><div class="journal-title">Журнал расходов</div>
    <div style="display:flex;align-items:center;gap:8px;margin:8px 0"><button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none" onclick="_expensesJournalStep(-1)">‹</button><div style="flex:1;text-align:center;font-size:12px;font-weight:800;color:var(--text)">${escapeHtml(journalDateLabel)}</div><button class="sheetbtn" style="max-width:48px;padding:8px 0;margin:0;box-shadow:none;opacity:${canNext?1:.45}" ${canNext?`onclick="_expensesJournalStep(1)"`:"disabled"}>›</button></div>
    <div class="expenses-journal-mode-row">${["day","week","month"].map((item)=>`<button type="button" class="${range===item?"active":""}" onclick="S.expensesJournalRange='${item}';showExpensesJournal()">${item==="day"?"День":item==="week"?"Неделя":"Месяц"}</button>`).join("")}<button type="button" class="expenses-journal-calendar" onclick="showExpensesJournalCalendar()">Календарь</button></div>
    <div class="expenses-journal-filters"><select onchange="S.expensesJournalCategory=this.value;showExpensesJournal()"><option value="">Все категории</option>${categories.map((item)=>`<option value="${escapeHtml(item)}" ${category===item?"selected":""}>${escapeHtml(item)}</option>`).join("")}</select><select onchange="S.expensesJournalModel=this.value;showExpensesJournal()"><option value="">Все модели</option>${models.map((item)=>`<option value="${escapeHtml(item)}" ${model===item?"selected":""}>${escapeHtml(item)}</option>`).join("")}</select></div>
    <div class="expenses-journal-meta">${filtered.length} записей · ${fmtA(filtered.reduce((sum,row)=>sum+Number(row.amount||0),0))}</div><div class="expenses-list">${_expensesViewList(filtered)}</div></div>`,{replace:true});
}

function _expensesJournalStep(delta){
  const date=new Date(`${S.expensesJournalDate || toIsoDate(new Date())}T12:00:00`);
  const range=S.expensesJournalRange || "month";
  if(range==="day") date.setDate(date.getDate()+Number(delta||0));
  else if(range==="week") date.setDate(date.getDate()+7*Number(delta||0));
  else date.setMonth(date.getMonth()+Number(delta||0));
  S.expensesJournalDate=toIsoDate(date);
  showExpensesJournal();
}

function showExpensesJournalCalendar(){
  showSheet(`<h3>Календарь журнала расходов</h3><div class="field"><label>Дата</label><input id="expenses-journal-date" type="date" value="${S.expensesJournalDate || toIsoDate(new Date())}"></div><button class="sheetbtn" onclick="S.expensesJournalDate=document.getElementById('expenses-journal-date').value;S.expensesJournalRange='day';closeSheet();showExpensesJournal()">Применить</button><button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function renderExpensesPage(){
  const el = document.getElementById("salary-content-mount") || document.getElementById("page-salary");
  if(!el) return;
  if(!S.expensesViewMode) S.expensesViewMode = "month";
  if(!S.expensesViewMonth) S.expensesViewMonth = `${NOW.getFullYear()}-${String(NOW.getMonth()+1).padStart(2,"0")}`;
  const requestId = ++__expensesViewRequest;
  if(!el.querySelector(".expenses-view-body")){
    el.innerHTML = `<div class="expenses-view-loading">Загрузка расходов…</div>`;
  }
  const allRows = await fetchExpensesViewAll();
  const targetMonth = _expensesViewMonthKey();
  const targetYear = String(S.expensesViewYear || NOW.getFullYear());
  const rows = (allRows || []).filter((row)=>{
    const key = _expenseBusinessDateKey(row).slice(0,7);
    return S.expensesViewMode === "year" ? key.startsWith(`${targetYear}-`) : key === targetMonth;
  });
  if(requestId !== __expensesViewRequest) return;
  EXPENSES = allRows || [];
  __expensesViewCategoriesCache = (allRows || []).map((row)=>String(row.type || "").trim()).filter(Boolean);
  __expensesViewRows = rows || [];
  __expensesChart.domPrefix = "expenses";
  const total = __expensesViewRows.reduce((sum,row)=>sum + Math.max(0, Number(row.amount || 0)), 0);
  const periodLabel = S.expensesViewMode === "year" ? String(S.expensesViewYear || NOW.getFullYear()) : _expensesViewPeriodLabel();
  el.innerHTML = `<div class="expenses-view-body">
    <div class="expenses-period-nav"><button type="button" onclick="${S.expensesViewMode==="year"?"_expensesViewMoveYear(-1)":"_expensesViewMove(-1)"}">‹</button><span class="expenses-period-modes"><button type="button" class="${S.expensesViewMode==="month"?"active":""}" onclick="_expensesChartResetView();S.expensesViewMode='month';renderExpensesPage()">Месяц</button><button type="button" class="${S.expensesViewMode==="year"?"active":""}" onclick="_expensesChartResetView();S.expensesViewMode='year';S.expensesViewYear=${Number(S.expensesViewYear || NOW.getFullYear())};renderExpensesPage()">Год</button></span><b>${escapeHtml(periodLabel)}</b><button type="button" onclick="${S.expensesViewMode==="year"?"_expensesViewMoveYear(1)":"_expensesViewMove(1)"}">›</button></div>
    ${_expensesViewPie(__expensesViewRows)}
    ${_expensesViewChart(__expensesViewRows,{showMode:false})}
    <button type="button" class="expenses-add-button" onclick="showExpensesAddChooser()">＋ Добавить расход</button>
    <button type="button" class="expenses-journal-button" onclick="showExpensesJournal()">Журнал расходов <span>→</span></button>
    ${S.isAdmin ? `<button type="button" class="expenses-journal-button" onclick="openExpenseCategoriesPage()">Категории расходов <span>→</span></button>` : ""}
  </div>`;
  bindExpensesChartGestures();
}

window.renderExpensesPage = renderExpensesPage;
window.expenseModelKey = expenseModelKey;
window.expenseModelLabel = expenseModelLabel;
window.showExpensesAddChooser = showExpensesAddChooser;
window.showExpenseForm = showExpenseForm;
window.saveExpensesViewExpense = saveExpensesViewExpense;
window.showExpensesBucket = showExpensesBucket;
window._expensesChartResetView = _expensesChartResetView;
window.chooseExpenseCategory = chooseExpenseCategory;
window.showExpensesJournal = showExpensesJournal;
window.openExpensesJournalFromPie = openExpensesJournalFromPie;
window._expensesJournalStep = _expensesJournalStep;
window.showExpensesJournalCalendar = showExpensesJournalCalendar;
window.toggleExpensesPieGroup = toggleExpensesPieGroup;
window.confirmDeleteExpensesViewRow = confirmDeleteExpensesViewRow;

// ---- Spec item 6: "Категории расходов" (opened from the expenses page) ----
const EXPENSE_CATEGORIES_PAGE_KEY = "expense-categories";

function _expenseCategoryById(id){
  return (__expenseCategoriesManaged || []).find((c)=>String(c.id) === String(id)) || null;
}

// Spec item 6 (mockup): one line per category, drag handle to reorder, pencil to edit; archive below.
function _renderExpenseCategoriesPage(){
  const list = Array.isArray(__expenseCategoriesManaged) ? __expenseCategoriesManaged : null;
  const head = `<div class="journal-header ecat-head"><div class="ecat-title">Категории расходов</div><button type="button" class="ecat-new" onclick="showNewExpenseCategorySheet()">＋ Новая</button></div>`;
  if(!list) return `<div class="journal-shell">${head}<div class="journal-list"><div class="ecat-empty">Загрузка...</div></div></div>`;
  const active = list.filter((c)=>!c.archived);
  const archived = list.filter((c)=>c.archived);
  const jsId = (c)=>escapeHtml(jsArg(String(c.id)));
  const activeRows = active.map((c)=>`<div class="ecat-row" data-id="${escapeHtml(String(c.id))}">
      <span class="ecat-handle" onpointerdown="_ecatDragStart(event,this)" title="Перетащить">⋮⋮</span>
      <span class="ecat-name">${escapeHtml(c.name)}</span>
      ${c.expenses_count ? `<span class="ecat-cnt">${c.expenses_count}</span>` : ""}
      <button type="button" class="ecat-edit" onclick="showExpenseCategoryEditSheet(${jsId(c)})">✎</button>
    </div>`).join("");
  const archivedRows = archived.map((c)=>`<div class="ecat-row archived">
      <span class="ecat-name">${escapeHtml(c.name)}</span>
      <button type="button" class="ecat-back" onclick="setExpenseCategoryArchived(${jsId(c)},false)">вернуть</button>
    </div>`).join("");
  return `<div class="journal-shell">${head}
    <div class="journal-list">
      <div class="ecat-list" id="ecat-active">${activeRows || `<div class="ecat-empty">Активных категорий нет</div>`}</div>
      ${archived.length ? `<div class="ecat-section">Архив</div><div class="ecat-list">${archivedRows}</div>` : ""}
      <button class="sheetbtn ecat-add" onclick="showNewExpenseCategorySheet()">＋ Новая категория</button>
    </div>
  </div>`;
}

// Drag to reorder (touch and mouse): the row follows the finger, the others make room; saved on release.
function _ecatDragStart(e, handle){
  const row = handle.closest(".ecat-row");
  const box = row && row.parentElement;
  if(!row || !box) return;
  e.preventDefault();
  const rows = [...box.querySelectorAll(".ecat-row")];
  const from = rows.indexOf(row);
  const h = row.getBoundingClientRect().height || 44;
  const startY = e.clientY;
  let to = from;
  row.classList.add("dragging");
  try{ handle.setPointerCapture(e.pointerId); }catch(_e){}
  const move = (ev)=>{
    const dy = ev.clientY - startY;
    row.style.transform = `translateY(${dy}px)`;
    to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)));
    rows.forEach((r, i)=>{
      if(r === row) return;
      let shift = 0;
      if(to > from && i > from && i <= to) shift = -h;
      if(to < from && i < from && i >= to) shift = h;
      r.style.transform = shift ? `translateY(${shift}px)` : "";
    });
  };
  const up = ()=>{
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", up);
    handle.removeEventListener("pointercancel", up);
    rows.forEach((r)=>{ r.style.transform = ""; });
    row.classList.remove("dragging");
    if(to !== from) _saveExpenseCategoryOrder(from, to);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", up);
  handle.addEventListener("pointercancel", up);
}
async function _saveExpenseCategoryOrder(from, to){
  const active = (__expenseCategoriesManaged || []).filter((c)=>!c.archived);
  if(from < 0 || to < 0 || from >= active.length || to >= active.length) return;
  const moved = active.splice(from, 1)[0];
  active.splice(to, 0, moved);
  __expenseCategoriesManaged = active.concat((__expenseCategoriesManaged || []).filter((c)=>c.archived));
  _refreshExpenseCategoriesPage();
  const res = await _expenseCategoryCall(ExpenseApi.reorderCategories(active.map((c)=>c.id)));
  if(!res.ok) toast("Порядок не сохранён");
}
window._ecatDragStart = _ecatDragStart;

function _refreshExpenseCategoriesPage(){
  if(typeof openJournalSubpage === "function") openJournalSubpage(EXPENSE_CATEGORIES_PAGE_KEY, _renderExpenseCategoriesPage, { replace: true });
}

async function openExpenseCategoriesPage(){
  _refreshExpenseCategoriesPage();
  await loadExpenseCategories(true);
  _refreshExpenseCategoriesPage();
}

async function _expenseCategoryCall(promise, okToast){
  try{
    const r = await promise;
    const d = await r.json().catch(()=>({}));
    if(!r.ok || !d.ok) return { ok: false, status: r.status, data: d };
    if(okToast) toast(okToast);
    await loadExpenseCategories(true);
    _refreshExpenseCategoriesPage();
    return { ok: true, data: d };
  }catch(_e){
    toast("Ошибка сети");
    return { ok: false, status: 0, data: {} };
  }
}

async function moveExpenseCategory(id, dir){
  const active = (__expenseCategoriesManaged || []).filter((c)=>!c.archived);
  const i = active.findIndex((c)=>String(c.id) === String(id));
  const j = i + Number(dir || 0);
  if(i < 0 || j < 0 || j >= active.length) return;
  const ids = active.map((c)=>c.id);
  [ids[i], ids[j]] = [ids[j], ids[i]];
  // Optimistic: reorder locally first so the list doesn't jump.
  const byId = new Map(active.map((c)=>[String(c.id), c]));
  __expenseCategoriesManaged = ids.map((x)=>byId.get(String(x))).concat((__expenseCategoriesManaged || []).filter((c)=>c.archived));
  _refreshExpenseCategoriesPage();
  const res = await _expenseCategoryCall(ExpenseApi.reorderCategories(ids));
  if(!res.ok) toast("Порядок не сохранён");
}

function showNewExpenseCategorySheet(){
  showSheet(`<h3>Новая категория</h3>
    <div class="field"><label>Название</label><input id="expense-category-name" maxlength="60" placeholder="Например, Реддит" autocomplete="off"></div>
    <button class="sheetbtn" onclick="confirmNewExpenseCategory()">Создать</button>
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
  setTimeout(()=>document.getElementById("expense-category-name")?.focus(), 50);
}

async function confirmNewExpenseCategory(){
  const name = (document.getElementById("expense-category-name")?.value || "").trim();
  if(!name){ toast("Введите название"); return; }
  const res = await _expenseCategoryCall(ExpenseApi.createCategory(name), "Категория создана");
  if(res.ok){ closeSheet(); return; }
  if(res.data?.error === "name_taken") toast(res.data.archived ? "Такая категория есть в архиве: верните её" : "Такая категория уже есть");
  else toast("Не удалось создать категорию");
}

function showExpenseCategoryEditSheet(id){
  const c = _expenseCategoryById(id);
  if(!c) return;
  const jsId = escapeHtml(jsArg(String(c.id)));
  const canDelete = !c.expenses_count;
  showSheet(`<h3>Категория</h3>
    <div class="field"><label>Название</label><input id="expense-category-name" maxlength="60" value="${escapeHtml(c.name)}" autocomplete="off"></div>
    <div style="font-size:11px;color:var(--hint);margin:-4px 2px 12px">${c.expenses_count ? `Новое название получат и ${c.expenses_count} старых расходов этой категории.` : "У категории нет расходов."}</div>
    <button class="sheetbtn" onclick="confirmRenameExpenseCategory(${jsId})">Сохранить</button>
    <button class="sheetbtn" onclick="setExpenseCategoryArchived(${jsId},true)" style="background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.3);color:var(--orange)">Убрать в архив</button>
    ${canDelete ? `<button class="sheetbtn" onclick="deleteExpenseCategory(${jsId})" style="background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.3);color:var(--red)">Удалить</button>` : ""}
    <button class="sheetbtn cancel" onclick="closeSheet()">Отмена</button>`);
}

async function confirmRenameExpenseCategory(id, merge=false){
  const c = _expenseCategoryById(id);
  const name = (document.getElementById("expense-category-name")?.value || "").trim() || String(window.__pendingExpenseCategoryMergeName || "");
  if(!c || !name){ toast("Введите название"); return; }
  if(name === c.name){ closeSheet(); return; }
  const res = await _expenseCategoryCall(ExpenseApi.updateCategory(c.id, { name, merge: !!merge }), merge ? "Категории объединены" : "Переименовано");
  if(res.ok){ window.__pendingExpenseCategoryMergeName = ""; closeSheet(); return; }
  if(res.data?.error === "name_taken"){
    window.__pendingExpenseCategoryMergeName = name;
    const jsId = escapeHtml(jsArg(String(c.id)));
    showSheet(`<h3>Объединить категории?</h3>
      <div style="font-size:13px;line-height:1.5;margin-bottom:12px">Категория «${escapeHtml(name)}» уже есть. Расходы из «${escapeHtml(c.name)}» (${Number(res.data.expenses_count||0)}) перейдут в неё, а «${escapeHtml(c.name)}» исчезнет.</div>
      <button class="sheetbtn" onclick="confirmRenameExpenseCategory(${jsId}, true)">Объединить</button>
      <button class="sheetbtn cancel" onclick="window.__pendingExpenseCategoryMergeName='';closeSheet()">Отмена</button>`);
    return;
  }
  toast("Не удалось переименовать");
}

async function setExpenseCategoryArchived(id, archived){
  const res = await _expenseCategoryCall(ExpenseApi.updateCategory(id, { archived: !!archived }), archived ? "Убрано в архив" : "Категория возвращена");
  if(res.ok) closeSheet();
  else toast("Не удалось сохранить");
}

async function deleteExpenseCategory(id){
  const res = await _expenseCategoryCall(ExpenseApi.deleteCategory(id), "Категория удалена");
  if(res.ok){ closeSheet(); return; }
  toast(res.data?.error === "has_expenses" ? "У категории есть расходы: уберите её в архив" : "Не удалось удалить");
}

window.openExpenseCategoriesPage = openExpenseCategoriesPage;
window.moveExpenseCategory = moveExpenseCategory;
window.showNewExpenseCategorySheet = showNewExpenseCategorySheet;
window.confirmNewExpenseCategory = confirmNewExpenseCategory;
window.showExpenseCategoryEditSheet = showExpenseCategoryEditSheet;
window.confirmRenameExpenseCategory = confirmRenameExpenseCategory;
window.setExpenseCategoryArchived = setExpenseCategoryArchived;
window.deleteExpenseCategory = deleteExpenseCategory;
