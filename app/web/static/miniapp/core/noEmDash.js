/* The owner does not want the long dash (U+2014) anywhere on screen. Our own texts are written without it;
   this catches what comes from elsewhere (server texts, old saved records, names): ranges and numbers get
   " - ", a lone placeholder gets "-", a phrase gets ": ". Inputs keep what the person typed. */
(function(){
  const D = "\u2014";
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1 };
  const ATTRS = ["placeholder", "title", "aria-label"];

  function fix(t){
    if(!t || t.indexOf(D) < 0) return t;
    return t
      .replace(/^(\s*)\u2014(\s*)$/, "$1-$2")
      .replace(/(\d)\s*\u2014\s*(?=\d)/g, "$1 - ")
      .replace(/\s+\u2014\s+(?=\d)/g, " - ")
      .replace(/([^\p{L}\p{N})»"'\s]\s*)\u2014/gu, "$1-")
      .replace(/\s+\u2014\s+/g, ": ")
      .replace(/^(\s*)\u2014\s+/, "$1")
      .replace(/\u2014/g, "-");
  }

  function fixText(n){
    const p = n.parentNode;
    if(!p || SKIP[p.nodeName] || p.isContentEditable) return;
    const v = n.nodeValue;
    if(v && v.indexOf(D) >= 0) n.nodeValue = fix(v);
  }

  function fixAttrs(el){
    for(const a of ATTRS){
      const v = el.getAttribute && el.getAttribute(a);
      if(v && v.indexOf(D) >= 0) el.setAttribute(a, fix(v));
    }
  }

  function fixTree(root){
    if(!root) return;
    if(root.nodeType === 3){ fixText(root); return; }
    if(root.nodeType !== 1 || SKIP[root.nodeName]) return;
    fixAttrs(root);
    if((root.textContent || "").indexOf(D) >= 0){
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while((n = w.nextNode())) fixText(n);
    }
    if(root.querySelectorAll){
      root.querySelectorAll("[placeholder*='\u2014'],[title*='\u2014'],[aria-label*='\u2014']").forEach(fixAttrs);
    }
  }

  function start(){
    fixTree(document.body);
    if(document.title.indexOf(D) >= 0) document.title = fix(document.title);
    new MutationObserver((list)=>{
      for(const m of list){
        if(m.type === "characterData") fixText(m.target);
        else if(m.type === "attributes") fixAttrs(m.target);
        else for(const n of m.addedNodes) fixTree(n);
      }
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  window.OfNoEmDash = { fix };
  if(document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
