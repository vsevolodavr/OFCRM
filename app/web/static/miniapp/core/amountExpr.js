/* Spec item 5: calculator in amount fields.
 *
 * Any <input data-amount-expr> accepts an expression like 150+150, 1200-35, 40*3, 300/2 (also "," as decimal
 * point, ×/÷/− and brackets). The result is shown on the right ("= 300"); "=" or Enter puts the result into the
 * field; save code reads the number with OfAmountExpr.read(). An invalid expression or a negative result marks
 * the field red and read() returns NaN, so saving is refused. Results are rounded to cents.
 *
 * Phone keyboards: the field keeps the numeric keypad (inputmode=decimal) and a small row of + − × ÷ = buttons
 * appears under it while it has focus, so the signs are reachable on iPhone and Android.
 */
(function(global){
  "use strict";

  function normalize(raw){
    return String(raw == null ? "" : raw)
      .replace(/\s+/g, "")
      .replace(/[×xхХX]/g, "*")
      .replace(/[÷:]/g, "/")
      .replace(/[−–\u2014]/g, "-")
      .replace(/,/g, ".")
      .replace(/\$/g, "")
      .replace(/=+$/, "");
  }

  // Small recursive-descent parser: expr := term (('+'|'-') term)*, term := factor (('*'|'/') factor)*,
  // factor := ('+'|'-') factor | number | '(' expr ')'. No eval.
  function parse(src){
    let i = 0;
    const peek = () => src[i];
    function number(){
      const start = i;
      while(i < src.length && /[0-9.]/.test(src[i])) i++;
      const s = src.slice(start, i);
      if(!s || s === "." || (s.match(/\./g) || []).length > 1) throw new Error("number");
      return parseFloat(s);
    }
    function factor(){
      const c = peek();
      if(c === "+"){ i++; return factor(); }
      if(c === "-"){ i++; return -factor(); }
      if(c === "("){
        i++;
        const v = expr();
        if(peek() !== ")") throw new Error("bracket");
        i++;
        return v;
      }
      return number();
    }
    function term(){
      let v = factor();
      while(peek() === "*" || peek() === "/"){
        const op = src[i++];
        const r = factor();
        if(op === "*") v *= r;
        else {
          if(r === 0) throw new Error("div0");
          v /= r;
        }
      }
      return v;
    }
    function expr(){
      let v = term();
      while(peek() === "+" || peek() === "-"){
        const op = src[i++];
        const r = term();
        v = op === "+" ? v + r : v - r;
      }
      return v;
    }
    const v = expr();
    if(i !== src.length) throw new Error("tail");
    return v;
  }

  function roundCents(v){
    return Math.round((v + Number.EPSILON) * 100) / 100;
  }

  /** {empty, ok, value, isExpr}. ok=false for a broken expression or a negative result. */
  function evaluate(raw){
    const src = normalize(raw);
    if(!src) return { empty: true, ok: true, value: 0, isExpr: false };
    if(!/^[0-9.+\-*/()]+$/.test(src)) return { empty: false, ok: false, value: NaN, isExpr: true };
    const isExpr = /[+\-*/()]/.test(src.replace(/^[+]/, ""));
    try{
      const v = parse(src);
      if(!isFinite(v)) return { empty: false, ok: false, value: NaN, isExpr };
      const value = roundCents(v);
      if(value < 0) return { empty: false, ok: false, value, isExpr };
      return { empty: false, ok: true, value, isExpr };
    }catch(_e){
      return { empty: false, ok: false, value: NaN, isExpr };
    }
  }

  /** Number for saving: 0 for an empty field, NaN for an invalid one. Accepts an input element or a string. */
  function read(elOrValue){
    const raw = elOrValue && typeof elOrValue === "object" ? elOrValue.value : elOrValue;
    const r = evaluate(raw);
    return r.ok ? r.value : NaN;
  }

  function fmt(v){
    return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, "");
  }

  /** Allowed characters only (used while typing). */
  function sanitize(raw){
    return String(raw == null ? "" : raw).replace(/,/g, ".").replace(/[^0-9.+\-*/()×÷−xх:=\s]/gi, "");
  }

  function hintFor(input){
    const wrap = input.parentElement && input.parentElement.classList.contains("amount-expr-wrap") ? input.parentElement : null;
    return wrap ? wrap.querySelector(".amount-expr-hint") : null;
  }

  // Hint sits inside the input's right edge and the buttons line up with it, whatever margins the field has.
  function place(input){
    const wrap = input.parentElement;
    if(!wrap || !wrap.classList.contains("amount-expr-wrap")) return;
    const hint = wrap.querySelector(".amount-expr-hint");
    const bar = wrap.querySelector(".amount-expr-ops");
    const right = Math.max(0, wrap.clientWidth - (input.offsetLeft + input.offsetWidth)) + 12;
    if(hint){
      hint.style.top = `${input.offsetTop + input.offsetHeight / 2}px`;
      hint.style.right = `${right}px`;
    }
    if(bar){
      let mb = 0;
      try{ mb = parseFloat(getComputedStyle(input).marginBottom) || 0; }catch(_e){}
      bar.style.marginTop = `${6 - mb}px`;
      bar.style.marginBottom = `${Math.max(10, mb)}px`;
      bar.style.marginLeft = `${input.offsetLeft}px`;
      bar.style.marginRight = `${right - 12}px`;
    }
  }

  function refresh(input){
    place(input);
    const r = evaluate(input.value);
    input.classList.toggle("amount-expr-invalid", !r.ok);
    input.setAttribute("aria-invalid", r.ok ? "false" : "true");
    const hint = hintFor(input);
    if(hint){
      if(r.empty || !r.isExpr) hint.textContent = "";
      else hint.textContent = r.ok ? `= ${fmt(r.value)}` : (isNaN(r.value) ? "ошибка" : "< 0");
      hint.classList.toggle("is-error", !r.ok);
    }
    return r;
  }

  /** Puts the result into the field (on "=", Enter, blur and before saving). Returns the number or NaN. */
  function commit(input){
    if(!input) return NaN;
    const r = evaluate(input.value);
    if(r.ok && !r.empty && r.isExpr){
      input.value = fmt(r.value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    refresh(input);
    return r.ok ? r.value : NaN;
  }

  function ensureWrap(input){
    if(input.parentElement && input.parentElement.classList.contains("amount-expr-wrap")) return input.parentElement;
    const wrap = document.createElement("span");
    wrap.className = "amount-expr-wrap";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const hint = document.createElement("span");
    hint.className = "amount-expr-hint";
    wrap.appendChild(hint);
    const bar = document.createElement("span");
    bar.className = "amount-expr-ops";
    [["+","+"],["−","-"],["×","*"],["÷","/"],["=","="]].forEach(([label, op])=>{
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.tabIndex = -1;
      // mousedown/touchstart keep the focus (and the phone keyboard) in the field.
      const press = (ev)=>{
        ev.preventDefault();
        if(op === "=") commit(input);
        else insertAtCursor(input, op);
      };
      b.addEventListener("mousedown", press);
      b.addEventListener("touchstart", press, { passive: false });
      bar.appendChild(b);
    });
    wrap.appendChild(bar);
    return wrap;
  }

  function insertAtCursor(input, text){
    const v = input.value || "";
    let s = v.length, e = v.length;
    try{
      if(typeof input.selectionStart === "number"){ s = input.selectionStart; e = input.selectionEnd; }
    }catch(_e){}
    input.value = v.slice(0, s) + text + v.slice(e);
    try{ input.setSelectionRange(s + text.length, s + text.length); }catch(_e){}
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function isAmountInput(el){
    return !!(el && el.tagName === "INPUT" && el.hasAttribute("data-amount-expr"));
  }

  if(typeof document !== "undefined"){
    document.addEventListener("focusin", (ev)=>{
      const el = ev.target;
      if(!isAmountInput(el)) return;
      ensureWrap(el).classList.add("is-focused");
      refresh(el);
      requestAnimationFrame(()=>place(el));
    });
    document.addEventListener("focusout", (ev)=>{
      const el = ev.target;
      if(!isAmountInput(el)) return;
      const wrap = el.parentElement;
      if(wrap && wrap.classList.contains("amount-expr-wrap")) wrap.classList.remove("is-focused");
      commit(el);
    });
    document.addEventListener("input", (ev)=>{
      const el = ev.target;
      if(!isAmountInput(el)) return;
      const clean = sanitize(el.value);
      if(clean !== el.value) el.value = clean;
      ensureWrap(el);
      if(/=\s*$/.test(el.value)){ commit(el); return; }
      refresh(el);
    }, true);
    document.addEventListener("keydown", (ev)=>{
      const el = ev.target;
      if(!isAmountInput(el)) return;
      if(ev.key === "=" || ev.key === "Enter"){
        if(evaluate(el.value).isExpr){
          ev.preventDefault();
          commit(el);
        }
      }
    });
  }

  global.OfAmountExpr = { evaluate, read, commit, sanitize, normalize };
  if(typeof module !== "undefined" && module.exports) module.exports = global.OfAmountExpr;
})(typeof window !== "undefined" ? window : globalThis);
