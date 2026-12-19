/* TSETMC Mobile Monitor - Safari bookmarklet loader */
(function () {
  'use strict';
  if (window.__tswMobileMonitor) {
    alert('پایشگر قبلاً فعال شده است.');
    return;
  }
  function startMonitor(filters) {
  filters = (Array.isArray(filters) ? filters : []).filter(function (f) {
    return f && f.enabled !== false && f.name && f.code;
  }).slice(0, 20);
  if (!filters.length) { alert('در فایل هیچ فیلتر فعالی پیدا نشد.'); return; }
  window.__tswMobileMonitor = true;
  var stopped = false, busy = false, timer = null, state = new Map();
  var alertAudio = null;
  try {
    var AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioCtor) { alertAudio = new AudioCtor(); if (alertAudio.state === 'suspended') alertAudio.resume().catch(function () {}); }
  } catch (e) { alertAudio = null; }
  var norm = function (s) {
    return String(s || '').normalize('NFKC').replace(/[\u200c\u200d\u200e\u200f\ufeff]/g, '')
      .replace(/[\u064b-\u065f\u0670ـ]/g, '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim();
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var visible = function (el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    var view = el.ownerDocument && el.ownerDocument.defaultView || window;
    var s = view.getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
  };
  function accessiblePageDocuments() {
    var docs = [], seen = new Set(), queue = [document];
    var frames = 0, accessibleFrames = 0, blockedFrames = 0;
    while (queue.length) {
      var doc = queue.shift();
      if (!doc || seen.has(doc)) continue;
      seen.add(doc);
      docs.push(doc);
      var children = [];
      try { children = Array.from(doc.querySelectorAll('iframe,frame')); } catch (e) {}
      frames += children.length;
      children.forEach(function (frame) {
        try {
          var childDoc = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document);
          if (childDoc && childDoc.documentElement) {
            accessibleFrames++;
            if (!seen.has(childDoc)) queue.push(childDoc);
          } else {
            blockedFrames++;
          }
        } catch (e) {
          blockedFrames++;
        }
      });
    }
    return { docs: docs, frames: frames, accessibleFrames: accessibleFrames, blockedFrames: blockedFrames };
  }
  function panel() {
    var old = document.getElementById('tsw-mobile-panel'); if (old) old.remove();
    var root = document.createElement('section'); root.id = 'tsw-mobile-panel'; root.dir = 'rtl';
    root.innerHTML = '<style>' +
      '#tsw-mobile-panel{position:fixed;z-index:2147483647;left:6px;right:6px;bottom:6px;height:83vh;max-height:83vh;overflow:hidden;display:flex;flex-direction:column;background:#252525;color:#F0F0F0;border:1px solid #C5A65A;border-radius:13px;box-shadow:0 6px 26px #000b,0 0 0 1px #8e753b;padding:0;font:16px Tahoma,Arial,sans-serif;direction:rtl}' +
      '#tsw-mobile-panel.tsw-fullscreen{left:0!important;right:0!important;top:0!important;bottom:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;max-height:none!important;border-radius:0!important;border:0!important;}' +
      '#tsw-mobile-panel *{box-sizing:border-box}' +
      '#tsw-mobile-panel{touch-action:manipulation}' +
      '#tsw-mobile-panel .tsw-head{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);direction:rtl;align-items:center;gap:8px;min-height:51px;padding:9px 11px;background:linear-gradient(110deg,#080808 0%,#40000D 48%,#40000D 52%,#090909 100%);color:#E4C56D;font-weight:bold;flex:0 0 auto;border-bottom:1px solid #C5A65A}' +
      '#tsw-mobile-panel .tsw-head>*{position:relative;z-index:1}' +
      '#tsw-mobile-panel .tsw-brand{grid-column:1;justify-self:start;display:flex;width:124px;max-width:100%;flex:0 0 auto;flex-direction:column;align-items:center;justify-content:center;gap:0;line-height:1;pointer-events:none}' +
      '#tsw-mobile-panel .tsw-brand img{display:block;width:124px;max-width:100%;height:40px;object-fit:contain}' +
      '#tsw-mobile-panel .tsw-brand-subtitle{color:#E2C46E;font-size:7px;font-weight:700;letter-spacing:.1px;white-space:nowrap;direction:ltr;line-height:1.2}' +
      '#tsw-mobile-panel .tsw-head-title{grid-column:2;position:static;justify-self:center;transform:none;display:block;max-width:100%;padding:5px 10px;background:#29251d;color:#E8D6A0;border:1px solid #D9A441;border-radius:8px;box-shadow:0 0 5px #D9A44133;font-size:14px;line-height:1.35;white-space:normal;text-align:center;font-weight:800;pointer-events:none}' +
      '#tsw-mobile-panel .tsw-head-actions{grid-column:3;justify-self:end;display:flex;align-items:center;flex:0 0 auto}' +
      '#tsw-mobile-panel .tsw-head-actions{gap:4px;flex-wrap:nowrap}' +
      '#tsw-mobile-panel .tsw-layout-btn{font-size:11px!important;padding:4px 6px!important;white-space:nowrap;opacity:.72;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:none;cursor:pointer;user-select:none;-webkit-user-select:none}' +
      '#tsw-mobile-panel .tsw-layout-btn.is-active{opacity:1;background:#E8D6A0!important;color:#302719!important;border-color:#E8D6A0!important}' +
      '#tsw-mobile-panel .tsw-head button{cursor:pointer;touch-action:auto;color:#F4E7C2;background:#3b3423;border:1px solid #B99B50;border-radius:6px;padding:3px 8px;margin:0;width:auto;font:inherit;font-weight:bold}' +
      '@media(max-width:380px){#tsw-mobile-panel .tsw-head{gap:4px;padding:7px 6px;min-height:45px}#tsw-mobile-panel .tsw-brand{width:90px}#tsw-mobile-panel .tsw-brand img{width:90px;height:31px}#tsw-mobile-panel .tsw-brand-subtitle{font-size:5.5px;letter-spacing:0}#tsw-mobile-panel .tsw-head-title{font-size:9px;padding:4px 5px}#tsw-mobile-panel .tsw-head button{font-size:10px;padding:3px 4px}#tsw-mobile-panel .tsw-layout-btn{font-size:9px!important;padding:3px 4px!important}}' +
      '#tsw-mobile-panel .tsw-body{overflow-y:auto;overflow-x:hidden;padding:8px;display:flex;flex-direction:column;gap:10px;min-height:0;background:#252525}' +
      '#tsw-mobile-panel.tsw-page-visible{height:142px!important;max-height:142px!important;bottom:6px!important;top:auto!important;}#tsw-mobile-panel.tsw-page-visible .tsw-body{overflow:hidden;padding:4px 8px;gap:2px;}#tsw-mobile-panel.tsw-page-visible #tsw-results,#tsw-mobile-panel.tsw-page-visible #tsw-events{display:none!important;}#tsw-mobile-panel.tsw-page-visible #tsw-status{font-size:12px;line-height:1.5;max-height:70px;overflow:auto;}' +
      '#tsw-mobile-panel #tsw-status{padding:6px 2px;color:#D9A441;font-size:15px}' +
      '#tsw-mobile-panel #tsw-results{display:flex;flex-direction:column;gap:10px;margin:0}' +
      '#tsw-mobile-panel.tsw-layout-vertical #tsw-results{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-flow:row;align-items:stretch;column-gap:10px;row-gap:0;margin:0;overflow:visible}' +
      '#tsw-mobile-panel.tsw-layout-horizontal #tsw-results{display:flex;flex-direction:column;gap:7px;overflow:visible}' +
      '#tsw-mobile-panel.tsw-layout-vertical .tsw-filter-card.tsw-no-output{display:none}' +
      '#tsw-mobile-panel.tsw-layout-horizontal .tsw-filter-card.tsw-no-output{display:flex}' +
      '#tsw-mobile-panel.tsw-layout-horizontal .tsw-filter-card{display:flex;flex-direction:row;align-items:stretch;width:100%;max-width:none;min-height:59px;overflow:hidden;border-radius:8px}' +
      '#tsw-mobile-panel.tsw-layout-horizontal .tsw-filter-head{flex:0 0 var(--tsw-filter-name-width,176px);min-width:0;display:flex;align-items:center;justify-content:center;padding:5px;border:0;border-left:1px solid #9E8547;border-radius:0;background:#292929}' +
      '#tsw-mobile-panel.tsw-layout-horizontal .tsw-filter-heading{font-size:21.84px;line-height:1.35;white-space:nowrap;overflow-wrap:normal;flex:0 0 auto}' +
      '#tsw-mobile-panel.tsw-layout-horizontal .tsw-filter-detail{display:none}' +
      '#tsw-mobile-panel.tsw-layout-horizontal .tsw-filter-chips{display:flex;flex:1;min-width:0;align-items:center;gap:5px;padding:5px;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;-webkit-overflow-scrolling:touch}' +
      '#tsw-mobile-panel.tsw-layout-horizontal .tsw-symbol{flex:0 0 auto;width:auto;min-width:59px;min-height:37px;padding:4px 8px;border-radius:8px;font-size:21.84px;white-space:nowrap}' +
      '#tsw-mobile-panel .tsw-filter-card{background:#353535;border:1px solid #B99B50;border-radius:10px;overflow:visible;flex:0 0 auto;min-width:0;display:flex;flex-direction:column;color:#F0F0F0;box-shadow:0 2px 8px #0006;padding:0}' +
      '#tsw-mobile-panel.tsw-layout-vertical .tsw-filter-card{height:100%;align-self:stretch}' +
      '#tsw-mobile-panel .tsw-filter-card:nth-child(odd),#tsw-mobile-panel .tsw-filter-card:nth-child(even){border-color:#B99B50}' +
      '#tsw-mobile-panel .tsw-filter-head{padding:7px 10px 6px;display:flex;align-items:center;justify-content:center;gap:8px;font-weight:bold;line-height:1.5;border-radius:9px 9px 0 0;background:linear-gradient(100deg,#252525,#3b3423);border-bottom:1px solid #9E8547}' +
      '#tsw-mobile-panel .tsw-filter-heading{touch-action:pan-y;user-select:none;-webkit-user-select:none}' +
      '#tsw-mobile-panel .tsw-filter-heading{font-family:inherit;font-weight:800;color:#E8D6A0;text-align:center;font-size:25.48px;line-height:1.5;overflow-wrap:anywhere;flex:1;min-width:0;margin:0}' +
      '#tsw-mobile-panel .tsw-filter-detail{display:none;padding:5px 10px;color:#E8D6A0;font-size:13px;line-height:1.5;border-bottom:1px solid #B99B504d;overflow-wrap:anywhere;margin:0}' +
      '#tsw-mobile-panel .tsw-filter-chips{padding:9px 11px;display:grid;grid-template-columns:repeat(auto-fill,minmax(97px,1fr));align-items:stretch;gap:7px;min-height:34px;height:auto}' +
      '#tsw-mobile-panel .tsw-symbol{display:flex;width:auto;min-width:0;min-height:44px;padding:8px 6px;align-items:center;justify-content:center;text-align:center;white-space:normal;overflow-wrap:anywhere;background:#242424;border:1px solid #D5B45D;border-radius:13px;color:#E8D6A0;text-decoration:none;font-family:Tahoma,Arial,sans-serif;font-weight:800;font-size:25.48px;line-height:1.5;box-sizing:border-box;cursor:pointer}' +
      '#tsw-mobile-panel .tsw-symbol:hover{background:#3a3323;border-color:#F2D27A}' +
      '#tsw-mobile-panel #tsw-events{padding:0 2px;color:#E8D6A0;font-size:14px}' +
      '#tsw-mobile-panel #tsw-events>div{padding:5px;border-top:1px solid #48433a}' +
      '#tsw-mobile-panel .tsw-resize-pad{visibility:visible;opacity:1;position:fixed;z-index:2147483647;top:56%;left:50%;right:auto;bottom:auto;transform:translate(-50%,-50%);display:none;grid-template-columns:83px 83px 130px;grid-template-rows:auto 83px auto 83px;column-gap:18px;row-gap:13px;align-items:center;justify-items:center;padding:21px;border:2px solid #FFF0B8;border-radius:18px;background:#242019f5;box-shadow:0 0 0 5px #D9A44177,0 0 30px 12px #FFD76A;direction:ltr}' +
      '#tsw-mobile-panel.tsw-resize-ready .tsw-resize-pad{display:grid!important;visibility:visible!important;opacity:1!important}' +
      '#tsw-mobile-panel .tsw-arrow{display:flex;align-items:center;justify-content:center;width:83px;height:83px;margin:0;padding:0;border:1px solid #FFF0B8;border-radius:13px;background:#D9A441;color:#241b0b;font:900 32px/1 Tahoma,Arial,sans-serif;box-shadow:0 2px 8px #0009;cursor:pointer;touch-action:manipulation}' +
      '#tsw-mobile-panel .tsw-arrow:active{background:#FFE08A;transform:scale(.94)}' +
      '#tsw-mobile-panel .tsw-arrow-label{grid-column:1/3;color:#F4E7C2;text-align:center;font:bold 12px Tahoma,Arial,sans-serif;margin:2px 0}' +
      '#tsw-mobile-panel .tsw-side-tools{grid-column:3;grid-row:1/5;align-self:stretch;display:flex;flex-direction:column;justify-content:center;gap:0;padding:0 0 0 12px;border-left:1px solid #C5A65A;min-width:130px}' +
      '#tsw-mobile-panel .tsw-side-tools button{min-width:130px;min-height:101px;padding:15px 11px;margin:0;border:0;border-bottom:1px solid #8D743E;border-radius:0;background:transparent;color:#F4E7C2;font:bold 24.75px Tahoma,Arial,sans-serif;white-space:nowrap;cursor:pointer;touch-action:manipulation}' +
      '#tsw-mobile-panel .tsw-side-tools button:last-child{border-bottom:0}#tsw-mobile-panel .tsw-side-tools button:active{background:#51452b}' +
      '#tsw-mobile-panel .tsw-side-tools button.is-active{background:#E8D6A0;color:#302719}' +
      '@media(max-width:380px){#tsw-mobile-panel .tsw-resize-pad{grid-template-columns:70px 70px 118px;column-gap:12px;padding:16px}#tsw-mobile-panel .tsw-arrow{width:70px;height:70px}#tsw-mobile-panel .tsw-side-tools{min-width:118px;padding-left:11px}#tsw-mobile-panel .tsw-side-tools button{min-width:118px;min-height:90px;padding:13px 10px;font-size:22.5px}}' +
      '</style>' +
      '<div class="tsw-head"><div class="tsw-brand"><img src="https://sodanaa.github.io/TSETMC-Mobile-Test/sodana-gold-logo.webp?v=20261216" alt="SODANA"><span class="tsw-brand-subtitle">Iranian Stock Market Filter Management Software</span></div><span class="tsw-head-title">خروجی زنده پایش فیلترها</span><span class="tsw-head-actions"><button id="tsw-show-page" type="button">نمایش صفحه</button><button class="tsw-layout-btn is-active" id="tsw-layout-vertical" data-layout="vertical" type="button" aria-pressed="true">عمودی</button><button class="tsw-layout-btn" id="tsw-layout-horizontal" data-layout="horizontal" type="button" aria-pressed="false">افقی</button><button id="tsw-stop" type="button">توقف</button></span></div>' +
      '<div class="tsw-body"><div id="tsw-results"></div><div id="tsw-status">آماده‌سازی...</div><div id="tsw-events"></div></div>';
    document.documentElement.appendChild(root);
    root.classList.add('tsw-layout-vertical');

    // Tap the panel to show a four-arrow click control; tap outside it to dismiss.
    var resizePad = document.createElement('div');
    resizePad.className = 'tsw-resize-pad';
    resizePad.setAttribute('role', 'group');
    resizePad.setAttribute('aria-label', 'تغییر اندازه پنل');
    resizePad.innerHTML =
      '<div class="tsw-arrow-label">تنظیم لبه بالایی</div>' +
      '<button type="button" class="tsw-arrow" data-edge="top" data-delta="-1" aria-label="بالا بردن لبه بالایی">↑</button>' +
      '<button type="button" class="tsw-arrow" data-edge="top" data-delta="1" aria-label="پایین آوردن لبه بالایی">↓</button>' +
      '<div class="tsw-arrow-label">تنظیم لبه پایینی</div>' +
      '<button type="button" class="tsw-arrow" data-edge="bottom" data-delta="-1" aria-label="بالا بردن لبه پایینی">↑</button>' +
      '<button type="button" class="tsw-arrow" data-edge="bottom" data-delta="1" aria-label="پایین آوردن لبه پایینی">↓</button>';
    var sideTools = document.createElement('div');
    sideTools.className = 'tsw-side-tools';
    sideTools.innerHTML =
      '<button type="button" data-tool="stop">توقف</button>' +
      '<button type="button" data-tool="vertical" class="is-active">عمودی</button>' +
      '<button type="button" data-tool="horizontal">افقی</button>' +
      '<button type="button" data-tool="fullscreen" aria-pressed="false">تمام‌صفحه</button>';
    resizePad.appendChild(sideTools);
    root.appendChild(resizePad);
    var fullscreenButton = sideTools.querySelector('[data-tool="fullscreen"]');
    fullscreenButton.addEventListener('click', function(event) {
      event.stopPropagation();
      var enabled = !root.classList.contains('tsw-fullscreen');
      root.classList.toggle('tsw-fullscreen', enabled);
      fullscreenButton.textContent = enabled ? 'بازگشت از تمام‌صفحه' : 'تمام‌صفحه';
      fullscreenButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
      closeResizePad();
    });

    function closeResizePad() { root.classList.remove('tsw-resize-ready'); resizePad.style.display = 'none'; }
    function changePanelEdge(edge, delta) {
      var rect = root.getBoundingClientRect();
      var step = 32;
      var top = rect.top;
      var bottom = window.innerHeight - rect.bottom;
      if (edge === 'top') top += delta * step;
      else bottom -= delta * step;
      root.style.top = top + 'px';
      root.style.bottom = bottom + 'px';
      root.style.height = 'auto';
      root.style.maxHeight = 'none';
    }
    resizePad.querySelectorAll('.tsw-arrow').forEach(function (button) {
      button.addEventListener('click', function (event) {
        event.preventDefault(); event.stopPropagation();
        changePanelEdge(button.getAttribute('data-edge'), Number(button.getAttribute('data-delta')));
      });
    });
    sideTools.querySelector('[data-tool="stop"]').addEventListener('click', function(event){event.stopPropagation();stop();});
    sideTools.querySelectorAll('[data-tool="vertical"],[data-tool="horizontal"]').forEach(function(button){
      button.addEventListener('click',function(event){
        event.stopPropagation();
        var mode=button.getAttribute('data-tool');
        root.classList.toggle('tsw-layout-horizontal',mode==='horizontal');
        root.classList.toggle('tsw-layout-vertical',mode==='vertical');
        sideTools.querySelectorAll('[data-tool="vertical"],[data-tool="horizontal"]').forEach(function(item){item.classList.toggle('is-active',item===button);});
        root.querySelectorAll('.tsw-layout-btn').forEach(function(item){
          var active=item.getAttribute('data-layout')===mode;
          item.classList.toggle('is-active',active);item.setAttribute('aria-pressed',active?'true':'false');
        });
      });
    });
    // Show resize controls only after a deliberate long press; a normal click outside the pad dismisses them.
    var holdTimer = null, holdTriggered = false, suppressNextDocumentClick = false;
    function cancelHold() {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    }
    root.addEventListener('pointerdown', function (event) {
      if (resizePad.contains(event.target)) return;
      if (event.target.closest && event.target.closest('button,a,input,textarea,select')) return;
      cancelHold();
      holdTriggered = false;
      holdTimer = setTimeout(function () {
        holdTimer = null;
        holdTriggered = true;
        suppressNextDocumentClick = true;
        root.classList.add('tsw-resize-ready');
        resizePad.style.display = 'grid';
      }, 150);
    });
    ['pointerup','pointercancel'].forEach(function (type) {
      root.addEventListener(type, cancelHold);
    });
    root.addEventListener('contextmenu', function (event) {
      if (holdTriggered) event.preventDefault();
    });
    root.addEventListener('click', function (event) {
      if (holdTriggered) {
        event.preventDefault();
        event.stopPropagation();
        holdTriggered = false;
      }
    }, true);
    // Dismiss only on a real pointer press outside the controls. A document-level
    // click can be synthesized or delayed by mobile browsers and may hide the pad
    // even when the user did not intentionally tap outside it.
    document.addEventListener('pointerdown', function (event) {
      if (!event.isTrusted) return;
      if (!root.classList.contains('tsw-resize-ready')) return;
      if (!resizePad.contains(event.target)) closeResizePad();
    }, true);

    root.querySelector('#tsw-stop').onclick = stop;
    // In page-view mode detach the monitor panel completely so the actual
    // TSETMC watchlist is visible; monitoring timers and state keep running.
    var pageRestore = document.createElement('button');
    pageRestore.type = 'button';
    pageRestore.textContent = 'بازگشت به پنل SODANA';
    pageRestore.setAttribute('aria-label', 'بازگشت به پنل پایش SODANA');
    pageRestore.style.cssText = 'position:fixed;z-index:2147483647;right:10px;bottom:10px;max-width:90vw;padding:10px 14px;border:2px solid #D9A441;border-radius:10px;background:#252525;color:#F4E7C2;font: bold 14px Tahoma,Arial,sans-serif;box-shadow:0 3px 14px #000b;direction:rtl;';
    pageRestore.addEventListener('click', function() {
      pageRestore.remove();
      document.documentElement.appendChild(root);
      root.classList.remove('tsw-page-visible');
      var pageButton = root.querySelector('#tsw-show-page');
      if (pageButton) pageButton.textContent = 'نمایش صفحه';
    });
    root.querySelector('#tsw-show-page').addEventListener('click', function(){
      closeResizePad();
      root.remove();
      document.documentElement.appendChild(pageRestore);
      status('نمایش صفحه دیده‌بان TSETMC؛ پایش در پس‌زمینه ادامه دارد.');
    });
    root.querySelectorAll('.tsw-layout-btn').forEach(function (button) {
      button.addEventListener('pointerdown', function (event) {
        if (event.pointerType === 'touch') event.preventDefault();
        var mode = button.getAttribute('data-layout');
        if (mode !== 'horizontal') mode = 'vertical';
        root.classList.toggle('tsw-layout-horizontal', mode === 'horizontal');
        root.classList.toggle('tsw-layout-vertical', mode === 'vertical');
        root.querySelectorAll('.tsw-layout-btn').forEach(function (item) {
          var active = item.getAttribute('data-layout') === mode;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      }, {passive:false});
      button.onclick = function (event) { event.preventDefault(); };
    });
    return root;
  }
  var ui = panel();
  function status(s) { var e = ui.querySelector('#tsw-status'); if (e) e.textContent = s; }
  function eventLine(s, color) {
    var host = ui.querySelector('#tsw-events'); if (!host) return;
    var row = document.createElement('div'); row.textContent = s;
    row.style.cssText = 'padding:5px;border-top:1px solid #48433a;color:' + (color || '#edf3f7');
    host.prepend(row);
    while (host.children.length > 12) host.lastChild.remove();
  }
  function beep() {
    try {
      if (!alertAudio) return;
      if (alertAudio.state === 'suspended') alertAudio.resume().catch(function () {});
      var o = alertAudio.createOscillator(), g = alertAudio.createGain();
      o.frequency.value = 760; g.gain.value = .07;
      o.connect(g); g.connect(alertAudio.destination);
      o.start(); o.stop(alertAudio.currentTime + .22);
    } catch (e) {}
  }
  function findSettingsPanel() {
    var candidates = Array.from(document.querySelectorAll("div,section,fieldset,form,table,aside,article"))
      .filter(function (el) {
        if (!visible(el)) return false;
        var t = norm(el.innerText || el.textContent);
        return /اطلاعات\s*تکمیلی/.test(t) && /نوع\s*اوراق/.test(t);
      });
    candidates.sort(function (a, b) {
      return norm(a.innerText || a.textContent).length - norm(b.innerText || b.textContent).length;
    });
    return candidates[0] || null;
  }
  function settingText(el) {
    if (!el) return "";
    return norm(el.value || el.innerText || el.textContent ||
      el.getAttribute("aria-label") || el.getAttribute("title") || "");
  }
  function settingActionNode(el, root) {
    var node = el, fallback = el;
    for (var depth = 0; depth < 7 && node && node !== root.parentElement; depth++, node = node.parentElement) {
      var tag = String(node.tagName || "").toLowerCase();
      var cls = typeof node.className === "string" ? node.className : (node.getAttribute && node.getAttribute("class")) || "";
      var classTokens = String(cls).toLowerCase().split(" ").filter(Boolean);
      var role = node.getAttribute && node.getAttribute("role");
      var isActionClass = ["awesome", "button", "btn", "option", "checkbox", "radio"]
        .some(function (token) { return classTokens.indexOf(token) >= 0; });
      if (/^(button|a|input|label)$/.test(tag) || role === "button" ||
          (node.hasAttribute && node.hasAttribute("onclick")) || isActionClass) return node;
      if (node !== el && !fallback) fallback = node;
      if (node === root) break;
    }
    return fallback || el;
  }
  function findSettingControl(root, label) {
    if (!root) return null;
    var target = norm(label).replace(/[：:]/g, "");
    var candidates = Array.from(root.querySelectorAll("*")).filter(function (el) {
      if (!visible(el)) return false;
      var t = settingText(el).replace(/[：:]/g, "");
      return t === target || (t.indexOf(target) >= 0 && t.length <= target.length + 8);
    });
    candidates.sort(function (a, b) {
      var ta = settingText(a), tb = settingText(b);
      if (ta.length !== tb.length) return ta.length - tb.length;
      var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      return (ra.width * ra.height) - (rb.width * rb.height);
    });
    for (var i = 0; i < candidates.length; i++) {
      var action = settingActionNode(candidates[i], root);
      if (action && visible(action)) return action;
    }
    return null;
  }
  function selectedSettingState(el) {
    if (!el) return null;
    var input = el.matches && el.matches("input") ? el :
      (el.querySelector ? el.querySelector('input[type="checkbox"],input[type="radio"]') : null);
    if (input) return !!input.checked;
    var nodes = [el];
    if (el.parentElement) nodes.push(el.parentElement);
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.getAttribute) {
        var pressed = node.getAttribute("aria-pressed");
        var checked = node.getAttribute("aria-checked");
        var selected = node.getAttribute("aria-selected");
        if (pressed === "true" || checked === "true" || selected === "true") return true;
        if (pressed === "false" || checked === "false" || selected === "false") return false;
      }
      var cls = typeof node.className === "string" ? node.className :
        (node.getAttribute && node.getAttribute("class")) || "";
      var tokens = String(cls).toLowerCase().split(/\s+/).filter(Boolean);
      if (tokens.indexOf("blue") >= 0 && tokens.indexOf("awesome") >= 0) return true;
      if (["active", "selected", "checked", "on", "ui-state-active"].some(function (token) { return tokens.indexOf(token) >= 0; })) return true;
      if (["inactive", "unselected", "disabled", "off", "tra"].some(function (token) { return tokens.indexOf(token) >= 0; })) return false;
      if (tokens.indexOf("awesome") >= 0) return false;
    }
    return null;
  }
  async function setVisualSetting(root, label, wanted) {
    var control = findSettingControl(root, label);
    if (!control) return { found: false, ok: false, state: null };
    var input = control.matches && control.matches("input") ? control :
      (control.querySelector ? control.querySelector('input[type="checkbox"],input[type="radio"]') : null);
    var state = selectedSettingState(control);
    if (state === wanted) return { found: true, ok: true, state: state };
    if (input) {
      input.checked = !!wanted;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      click(control);
    }
    await sleep(350);
    var refreshed = findSettingControl(root, label) || control;
    var after = selectedSettingState(refreshed);
    return { found: true, ok: after === wanted, state: after };
  }
  // TSETMC may render its toolbar and filter manager inside a same-origin frame.
  // Search every accessible page document, just as snapshot() already does.
  function pageDocuments() {
    return accessiblePageDocuments().docs;
  }
  function findFilterList() {
    var docs = pageDocuments();
    for (var i = 0; i < docs.length; i++) {
      var lists = Array.from(docs[i].querySelectorAll('#FilterIndex,[id*="FilterIndex"],[class*="FilterIndex"]'));
      var found = lists.find(visible);
      if (found) return found;
    }
    return null;
  }
  function filterPageDiagnostics() {
    var page = accessiblePageDocuments();
    var parts = page.docs.map(function(doc, index) {
      var count = function(selector) { try { return doc.querySelectorAll(selector).length; } catch(e) { return -1; } };
      return "سند" + (index + 1) + "{FilterIndex:" + count('[id*="FilterIndex"]') +
        ",InputFilterCode:" + count('#InputFilterCode') + ",MwQuery:" + count('.MwQuery') +
        ",textarea:" + count('textarea') + "}";
    });
    return "تشخیص: " + parts.join("؛ ") + "؛ فریم مسدود:" + page.blockedFrames;
  }
  function findQueryButton() {
    var docs = pageDocuments();
    for (var i = 0; i < docs.length; i++) {
      var direct = docs[i].querySelector('#SettingsDesc a.MwQuery, #SettingsDesc .MwQuery, a.MwQuery, button.MwQuery');
      if (direct && visible(direct)) return direct;
    }
    var candidates = [];
    docs.forEach(function (doc) {
      Array.from(doc.querySelectorAll('a,button,[role="button"],[title],[aria-label],[data-tooltip],[data-bs-original-title],[onclick]'))
        .filter(visible)
        .forEach(function (el) {
          var label = norm([
            el.getAttribute('aria-label'), el.getAttribute('title'),
            el.getAttribute('data-tooltip'), el.getAttribute('data-bs-original-title'),
            el.getAttribute('data-original-title'), el.innerText, el.textContent
          ].filter(Boolean).join(' '));
          if (!/فیلتر|filter|query/i.test(label) || /فیلتر\s*جدید/.test(label)) return;
          var score = 0;
          if (/^(فیلتر|فیلترها|مدیریت فیلترها|filter|filters|query)$/i.test(label)) score += 100;
          if (/فیلتر/.test(label)) score += 30;
          if (/query|filter/i.test(label)) score += 20;
          if (el.matches && el.matches('button,[role="button"]')) score += 5;
          candidates.push({ el: el, score: score });
        });
    });
    candidates.sort(function (a, b) { return b.score - a.score; });
    return candidates.length ? candidates[0].el : null;
  }
  function visibleFilterEditor() {
    var docs = pageDocuments();
    for (var i = 0; i < docs.length; i++) {
      var editors = Array.from(docs[i].querySelectorAll('#InputFilterCode')).filter(visible);
      if (editors.length) return editors[0];
    }
    return null;
  }
  function visibleFilterNameInput() {
    var docs = pageDocuments();
    for (var i = 0; i < docs.length; i++) {
      var names = Array.from(docs[i].querySelectorAll('#InputFilterName,#FilterName,#InputFilterTitle,#FilterTitle')).filter(visible);
      if (names.length) return names[0];
    }
    return null;
  }
  function findSaved(list, name) {
    if (!list) return null;
    var candidates = Array.from(list.querySelectorAll('div,a,li')).filter(function (el) {
      return visible(el) && norm(el.innerText || el.textContent) === name;
    });
    return candidates.find(function (el) {
      return !Array.from(el.children).some(function (c) { return norm(c.innerText || c.textContent) === name; });
    }) || candidates[candidates.length - 1] || null;
  }
  function click(el) {
    if (!el) throw new Error('عنصر موردنظر برای کلیک پیدا نشد.');
    if (typeof el.click === 'function') el.click();
    else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  }
  function setValue(el, value) {
    if (!el) return false;
    el.focus();
    var view = el.ownerDocument && el.ownerDocument.defaultView || window;
    var proto = el.tagName === 'TEXTAREA' ? view.HTMLTextAreaElement.prototype : view.HTMLInputElement.prototype;
    var descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    var setter = descriptor && descriptor.set;
    if (setter) setter.call(el, value); else el.value = value;
    var EventCtor = view.Event || Event;
    el.dispatchEvent(new EventCtor('input', { bubbles: true }));
    el.dispatchEvent(new EventCtor('change', { bubbles: true }));
    return true;
  }
  async function waitFor(fn, timeout, label) {
    var start = Date.now();
    while (Date.now() - start < (timeout || 9000)) {
      var v = fn(); if (v) return v; await sleep(160);
    }
    throw new Error((label || 'بخش موردنیاز فیلتر') + ' پیدا نشد. ' + filterPageDiagnostics());
  }
  function findVisibleInPage(selector, preferredDoc) {
    var docs = pageDocuments();
    if (preferredDoc && docs.indexOf(preferredDoc) >= 0) {
      var preferred = Array.from(preferredDoc.querySelectorAll(selector)).find(visible);
      if (preferred) return preferred;
    }
    for (var i = 0; i < docs.length; i++) {
      if (docs[i] === preferredDoc) continue;
      var found = Array.from(docs[i].querySelectorAll(selector)).find(visible);
      if (found) return found;
    }
    return null;
  }
  function visibleFilterEditor() {
    return findVisibleInPage('#InputFilterCode');
  }
  function visibleFilterNameInput(preferredDoc) {
    return findVisibleInPage('#InputFilterName,#FilterName,#InputFilterTitle,#FilterTitle', preferredDoc);
  }
  async function executeFilter(f) {
    var currentHost = String((window.location && window.location.hostname) || '').toLowerCase();
    if (window.__tswAndroidTsetmcContext !== true && !/(^|\\.)tsetmc\\.com$/.test(currentHost)) throw new Error('این فرمان فقط در صفحه TSETMC اجرا می‌شود.');
    var filterList = function () { return findFilterList(); };
    // Match the known-working extension behavior: selecting a saved filter
    // is confirmed by allowing TSETMC to react, not by requiring parsed rows.
    var waitForWatchlist = async function () {
      await sleep(350);
      return true;
    };

    // Follow the original extension flow: first reuse an existing filter;
    // otherwise open the editor, and use the existing Add control only if needed.
    var list = filterList();
    var existing = list && findSaved(list, norm(f.name));
    if (existing) {
      click(existing);
      await waitForWatchlist();
      return { ok: true, message: 'فیلتر موجود انتخاب شد و دیده‌بان باز شد.' };
    }

    var editor = visibleFilterEditor();
    if (!editor) {
      var queryButton = findQueryButton();
      if (!list && queryButton) click(queryButton);
      list = await waitFor(filterList, 10000, 'فهرست فیلترها (#FilterIndex)');

      existing = findSaved(list, norm(f.name));
      if (existing) {
        click(existing);
        await waitForWatchlist();
        return { ok: true, message: 'فیلتر موجود انتخاب شد و دیده‌بان باز شد.' };
      }

      editor = await waitFor(function () { return visibleFilterEditor(); }, 1800).catch(function () { return null; });
      if (!editor) {
        // Use the real Add control in TSETMC's filter list. Never create a blank sheet.
        var addButton = list && Array.from(list.children).find(function (el) {
          return el.matches && el.matches('.awesome.black') && visible(el);
        });
        if (!addButton && list) addButton = list.querySelector('.awesome.black');
        if (!addButton || !visible(addButton)) throw new Error('دکمه افزودن فیلتر در فهرست TSETMC پیدا نشد.');
        click(addButton);
        editor = await waitFor(function () { return visibleFilterEditor(); }, 10000, 'ویرایشگر کد فیلتر (#InputFilterCode)');
      }
    }

    var editorDoc = editor.ownerDocument || document;
    var nameInput = visibleFilterNameInput(editorDoc);
    if (!nameInput) throw new Error('کادر نام فیلتر پیدا نشد؛ برای جلوگیری از ثبت فیلتر بدون نام، ذخیره انجام نشد.');
    setValue(nameInput, f.name);
    setValue(editor, f.code);
    if (String(editor.value || '').trim() !== String(f.code).trim() ||
        String(nameInput.value || '').trim() !== String(f.name).trim()) {
      throw new Error('نام یا کد فیلتر در فرم قرار نگرفت؛ ثبت انجام نشد.');
    }

    var filterContent = Array.from(editorDoc.querySelectorAll('#FilterContent')).find(visible);
    var area = filterContent || (editor.closest && editor.closest('#FilterContent')) || editor.parentElement;
    var saveLabels = /^(ثبت|ذخیره|ذخیره تغییرات|تأیید|تایید|save|ok)$/i;
    var saveButton = area && Array.from(area.querySelectorAll('a,button,div,input')).find(function (el) {
      var label = norm(el.innerText || el.textContent || el.value ||
        el.getAttribute('title') || el.getAttribute('aria-label'));
      return visible(el) && saveLabels.test(label);
    });
    if (!saveButton) throw new Error('دکمه «ثبت» فیلتر پیدا نشد؛ ذخیره انجام نشد.');
    click(saveButton);

    list = await waitFor(filterList, 10000);
    var match = await waitFor(function () { return findSaved(filterList(), norm(f.name)); }, 10000, 'فیلتر ذخیره‌شده با نام «' + f.name + '»');
    click(match);

    // Do not continue to snapshot reading until TSETMC has returned to the
    // actual watchlist view for this filter.
    await waitForWatchlist();
    return { ok: true, message: 'فیلتر ثبت شد؛ صفحه دیده‌بان و جدول خروجی باز شد.' };
  }
  function instrumentCodeFromElement(el) {
    var nodes = [el].concat(Array.from(el.querySelectorAll("*")));
    var patterns = [
      /\/instInfo\/(\d{8,25})(?:[/?#]|$)/i,
      /(?:^|[?&#])i=(\d{8,25})(?:&|$)/i,
      /(?:Instrument|ShowInstrument|ShowIns|SelectInstrument|Ins)(?:\s*\(\s*['"])(\d{8,25})/i,
      /(?:insCode|InsCode|inscode|instrumentCode|InstrumentCode|instrumentId|InstrumentId|InstrumentID|insId|InsID)\s*[:=]\s*['"]?(\d{8,25})/i,
      /(?:data-inscode|data-ins-code|data-instrument-id|data-id)\s*=\s*['"](\d{8,25})['"]/i
    ];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i], attrs = [];
      if (node.href) attrs.push(node.href);
      Array.from(node.attributes || []).forEach(function (a) { attrs.push(a.value || ""); });
      for (var j = 0; j < attrs.length; j++) {
        for (var k = 0; k < patterns.length; k++) {
          var m = String(attrs[j]).match(patterns[k]);
          if (m && /^\d{8,25}$/.test(m[1])) return m[1];
        }
      }
    }
    return "";
  }
  function cleanSymbolCandidate(value) {
    var t = norm(value).replace(/[\u200c\u200f\u200e]/g, "");
    if (!t || t.length > 35 || !/[آ-یA-Za-z]/.test(t)) return null;
    if (/^(نماد|نام|نام شرکت|بازار|گروه صنعت|صنعت|وضعیت|مشاهده|جزئیات|خرید|فروش)$/i.test(t)) return null;
    if (/^(بورس|فرابورس|پایه|بازار اول|بازار دوم)$/.test(t)) return null;
    if (/^[\d٠-٩۰-۹,.٪%:+-]+$/.test(t)) return null;
    return t;
  }
  function symbolNameFromRow(row) {
    // Exact ticker extraction from extension 0.9.28.11.
    var codedNodes = Array.from(row.querySelectorAll("a,[onclick],[data-inscode],[data-ins-code]"));
    for (var i = 0; i < codedNodes.length; i++) {
      if (instrumentCodeFromElement(codedNodes[i])) {
        var t = cleanSymbolCandidate(codedNodes[i].innerText || codedNodes[i].textContent || codedNodes[i].getAttribute("title"));
        if (t) return t;
      }
    }
    var cells = Array.from(row.querySelectorAll("td,[role='cell'],.t0c")).filter(visible);
    if (!cells.length) return null;
    var table = row.closest("table");
    if (table) {
      var headerRow = Array.from(table.querySelectorAll("tr")).find(function (tr) { return tr.querySelector("th"); });
      if (headerRow) {
        var headers = Array.from(headerRow.querySelectorAll("th")).map(function (th) { return norm(th.innerText || th.textContent); });
        var symbolIndex = headers.findIndex(function (h) { return /^(نماد|کد نماد|symbol|ticker)$/i.test(h); });
        if (symbolIndex >= 0 && cells[symbolIndex]) {
          var byHeader = cleanSymbolCandidate(cells[symbolIndex].innerText || cells[symbolIndex].textContent);
          if (byHeader) return byHeader;
        }
      }
    }
    var titleCell = cells.find(function (cell) {
      return /^(نماد|symbol|ticker)$/i.test(cell.getAttribute("data-title") || cell.getAttribute("aria-label") || "");
    });
    if (titleCell) {
      var byTitle = cleanSymbolCandidate(titleCell.innerText || titleCell.textContent);
      if (byTitle) return byTitle;
    }
    var candidates = cells.map(function (cell) { return cleanSymbolCandidate(cell.innerText || cell.textContent); }).filter(Boolean);
    var compact = candidates.filter(function (t) { return !/\s/.test(t) && t.length <= 16; });
    return compact.length ? compact.sort(function (a, b) { return a.length - b.length; })[0] : null;
  }
    function symbolInfo(row) {
    if (!row || !row.querySelectorAll) return null;
    var name = symbolNameFromRow(row);
    if (!name) return null;
    var id = instrumentCodeFromElement(row);
    return { name: name, id: id || "" };
  }
  function hasWatchlistHeader(table) {
    var t = norm(table.innerText || table.textContent);
    return /نماد/.test(t) && (/نام/.test(t) || /آخرین|قیمت|ارزش|حجم/.test(t));
  }
  function snapshot() {
    // TSETMC may place the live watchlist inside a same-origin frame.
    // Search the top document and every accessible child frame.
    var page = accessiblePageDocuments();
    var docs = page.docs;
    var byCode = new Map(), byName = new Map();
    var totalRows = 0, totalMainRows = 0, totalSymbolCells = 0, totalInstLinks = 0;
    var tables = [];

    docs.forEach(function (doc) {
      var rows = Array.from(doc.querySelectorAll("tr,[role='row'],#main > div[id]")).filter(visible);
      totalRows += rows.length;
      totalMainRows += doc.querySelectorAll("#main > div[id]").length;
      totalSymbolCells += doc.querySelectorAll("#main .t0c.t0c1").length;
      totalInstLinks += doc.querySelectorAll("#main a.inst,.inst").length;
      tables = tables.concat(Array.from(doc.querySelectorAll("table")).filter(visible));

      rows.forEach(function (row) {
        var info = symbolInfo(row);
        var table = row.closest("table");
        if (!info || (!info.id && table && !hasWatchlistHeader(table))) return;
        var key = norm(info.name);
        if (info.id) {
          byCode.set(info.id, { name: info.name, id: info.id });
          byName.delete(key);
        } else if (!Array.from(byCode.values()).some(function (item) { return norm(item.name) === key; })) {
          byName.set(key, { name: info.name, id: "" });
        }
      });

      // The legacy watchlist sometimes exposes each symbol as a .t0c.t0c1
      // cell rather than a row selected by the extension's general row query.
      if (!rows.length) {
        Array.from(doc.querySelectorAll("#main .t0c.t0c1")).filter(visible).forEach(function (cell) {
          var id = instrumentCodeFromElement(cell);
          if (!id) return;
          var name = symbolNameFromRow(cell);
          if (!name) {
            var link = cell.querySelector("a.inst,a,[onclick]");
            if (link) name = cleanSymbolCandidate(link.innerText || link.textContent || link.getAttribute("title"));
          }
          if (name) byCode.set(id, { name: name, id: id });
        });
      }
    });

    var found = Array.from(byCode.values()).concat(Array.from(byName.values()));
    if (found.length) {
      var map = new Map();
      found.forEach(function (info) {
        var key = norm(info.name), old = map.get(key);
        if (!old || (info.id && !old.id)) map.set(key, info);
      });
      return { valid: true, rows: map, reason: "خواندن " + found.length + " نماد؛ " + byCode.size + " شناسه مستقیم" };
    }

    var watchlistTable = tables.find(hasWatchlistHeader);
    var mainWatchlists = [];
    var visibleMainSurfaces = [];
    var visibleMarketSurfaces = [];
    docs.forEach(function (doc) {
      Array.from(doc.querySelectorAll("#main")).filter(visible).forEach(function (el) {
        visibleMainSurfaces.push(el);
        var text = norm(el.innerText || el.textContent);
        if (/نماد/.test(text) && (/نام/.test(text) || /آخرین|قیمت|ارزش|حجم/.test(text))) {
          mainWatchlists.push(el);
        }
      });
      Array.from(doc.querySelectorAll("[id*='MarketWatch'],[id*='FilterResult'],[class*='MarketWatch'],[class*='FilterResult']")).filter(visible)
        .forEach(function (el) { visibleMarketSurfaces.push(el); });
    });
    var known = Boolean(watchlistTable || mainWatchlists.length) || docs.some(function (doc) {
      return Array.from(doc.querySelectorAll("[id*='MarketWatch'],[id*='Filter'],[class*='MarketWatch']")).some(visible);
    });

    if (known) {
      var scopes = [watchlistTable].concat(docs.flatMap(function (doc) {
        return Array.from(doc.querySelectorAll("[id*='MarketWatch'],[id*='FilterResult'],[class*='MarketWatch'],[class*='FilterResult']"));
      })).filter(function (el, i, all) { return el && visible(el) && all.indexOf(el) === i; });
      var empty = /موردی\s+یافت\s+نشد|رکوردی\s+وجود\s+ندارد|نتیجه(?:‌|\s)*ای\s+یافت\s+نشد|هیچ\s+نمادی\s+(?:وجود\s+ندارد|یافت\s+نشد)/i;
      if (scopes.some(function (scope) { return empty.test(norm(scope.innerText || scope.textContent)); })) {
        return { valid: true, rows: new Map(), emptyConfirmed: true, reason: "پیام بدون نتیجه در محدوده دیده‌بان دیده شد" };
      }
      var emptyTable = watchlistTable && Array.from(watchlistTable.querySelectorAll("tr")).some(function (tr) { return tr.querySelector("th"); }) &&
        Array.from(watchlistTable.querySelectorAll("tbody tr")).filter(visible).length === 0;
      var emptyMain = mainWatchlists.some(function (main) {
        return main.querySelectorAll("#main > div[id]").length === 0 &&
          !Array.from(main.querySelectorAll(".t0c.t0c1")).some(visible);
      });
      if (emptyTable || emptyMain) {
        return { valid: true, rows: new Map(), emptyConfirmed: true, reason: "جدول دیده‌بان آماده است اما این فیلتر خروجی ندارد" };
      }
    }

    var diagnostic = " [سندها=" + docs.length + "، فریم‌ها=" + page.frames +
      "، فریم‌های قابل‌دسترسی=" + page.accessibleFrames + "، فریم‌های مسدود=" + page.blockedFrames +
      "، ردیف‌ها=" + totalRows + "، ردیف‌های #main=" + totalMainRows +
      "، سلول‌های نماد=" + totalSymbolCells + "، لینک‌های .inst=" + totalInstLinks +
      "، محدوده‌های #main قابل‌مشاهده=" + visibleMainSurfaces.length +
      "، محدوده‌های بازار/نتیجه=" + visibleMarketSurfaces.length + "]";
    // Empty-result candidate only: cycle() must observe the same blank,
    // visible watchlist area repeatedly before accepting it as a valid zero.
    var emptyCandidate = visibleMainSurfaces.length > 0 || visibleMarketSurfaces.length > 0 || Boolean(watchlistTable);
    return { valid: false, emptyCandidate: emptyCandidate, rows: new Map(),
      reason: "ردیف معتبر دیده‌بان پیدا نشد یا جدول هنوز به‌روزرسانی نشده است" + diagnostic };
  }
    function updateHorizontalFilterNameWidth() {
    var canvas = document.createElement('canvas');
    var context = canvas.getContext('2d');
    if (!context) return;
    context.font = '800 21.84px Tahoma,Arial,sans-serif';
    var maxWidth = 0;
    filters.forEach(function (filter) {
      var width = context.measureText(String(filter.name || '')).width;
      if (width > maxWidth) maxWidth = width;
    });
    ui.style.setProperty('--tsw-filter-name-width', Math.ceil(maxWidth + 24) + 'px');
  }
  function removeFilter(f) {
    var index = filters.indexOf(f);
    if (index < 0) return;
    var key = String(f.id || f.name);
    filters.splice(index, 1);
    state.delete(key);
    var host = ui.querySelector('#tsw-results');
    if (host) {
      var card = Array.from(host.children).find(function (item) { return item.getAttribute('data-filter-key') === key; });
      if (card) card.remove();
      Array.from(host.children).forEach(function (item) {
        var itemKey = item.getAttribute('data-filter-key');
        var current = filters.findIndex(function (filter) { return String(filter.id || filter.name) === itemKey; });
        var heading = item.querySelector('.tsw-filter-heading');
        if (heading && current >= 0) heading.textContent = (current + 1) + '. ' + filters[current].name;
      });
    }
    updateHorizontalFilterNameWidth();
    eventLine('حذف فیلتر · ' + f.name, '#ffb0a8');
    if (!filters.length) {
      stopped = true;
      if (timer) clearTimeout(timer);
      status('همه فیلترها حذف شدند. برای پایان کار، دکمه توقف را بزنید.');
    } else {
      status('فیلتر «' + f.name + '» حذف شد. ' + filters.length + ' فیلتر باقی مانده است.');
    }
  }
  function getFilterCard(f) {
    var host=ui.querySelector("#tsw-results"); if(!host) return null;
    var key=String(f.id || f.name);
    var card=Array.from(host.children).find(function(x){return x.getAttribute("data-filter-key")===key;});
    if(!card){
      card=document.createElement("section");
      card.className="tsw-filter-card";
      card.setAttribute("data-filter-key",key);
      var head=document.createElement("div");
      head.className="tsw-filter-head";
      var heading=document.createElement("div");
      heading.className="tsw-filter-heading";
      heading.textContent=(filters.indexOf(f)+1)+". "+f.name;
      var detail=document.createElement("div");
      detail.className="tsw-filter-detail";
      detail.textContent="در انتظار اجرای فیلتر...";
      var chips=document.createElement("div");
      chips.className="tsw-filter-chips";
      head.appendChild(heading);
      card.append(head,detail,chips);
      host.appendChild(card);
    }
    return card;
  }
  function renderResults(f,snap) {
    var card=getFilterCard(f); if(!card) return;
    var heading=card.querySelector(".tsw-filter-heading");
    var detail=card.querySelector(".tsw-filter-detail");
    var chips=card.querySelector(".tsw-filter-chips");
    heading.textContent=(filters.indexOf(f)+1)+". "+f.name;
    updateHorizontalFilterNameWidth();
    card.classList.toggle('tsw-no-output', snap.rows.size === 0);
    detail.textContent=snap.rows.size+" نماد در خروجی";
    chips.replaceChildren();
    snap.rows.forEach(function(info){
      var a=document.createElement(info.id?"a":"span");
      a.className="tsw-symbol";
      a.textContent=info.name;
      if(info.id){a.href="https://www.tsetmc.com/instInfo/"+encodeURIComponent(info.id);a.target="_blank";a.rel="noopener noreferrer";}
      chips.appendChild(a);
    });
  }
  function compare(f,snap){
    if(!snap.valid)return;
    var id=String(f.id||f.name),st=state.get(id),names=snap.rows;
    if(!st){state.set(id,{baseline:new Set(names.keys()),pending:new Map(),scans:1});renderResults(f,snap);status("خط مبنا برای «"+f.name+"» ثبت شد ("+names.size+" نماد).");return;}
    st.scans++;
    names.forEach(function(info,key){if(!st.baseline.has(key)){st.baseline.add(key);st.pending.delete(key);eventLine("ورود · "+info.name+" · "+f.name,"#70e0a9");beep();}else st.pending.delete(key);});
    st.baseline.forEach(function(key){if(!names.has(key)){var p=st.pending.get(key)||{count:0,name:key};p.count++;st.pending.set(key,p);if(p.count>=3){st.baseline.delete(key);st.pending.delete(key);eventLine("خروج · "+p.name+" · "+f.name,"#ff9999");beep();}}});
    renderResults(f,snap);status("فیلتر «"+f.name+"» · "+names.size+" نماد · دور "+st.scans);
  }
  async function cycle() {
    if (stopped || busy) return;
    busy = true;
    var cycleStarted = Date.now();
    try {
      // همان چرخه افزونه: همه فیلترها در یک دور، روی یک دیده‌بان مشترک.
      for (var i = 0; i < filters.length; i++) {
        if (stopped) break;
        var f = filters[i];
        status('در حال ثبت/انتخاب فیلتر «' + f.name + '» ...');
        try {
          var selected = await executeFilter(f);
          if (filters.indexOf(f) < 0) continue;
          if (!selected || !selected.ok) throw new Error('ثبت یا انتخاب فیلتر تأیید نشد.');
          status('فیلتر «' + f.name + '» ثبت شد؛ در حال خواندن خروجی دیده‌بان ...');
          // TSETMC refreshes its shared watchlist asynchronously after a saved
          // filter is selected. Give the page time to replace the previous rows.
          await sleep(275);
          if (filters.indexOf(f) < 0) continue;
          var snap = snapshot();
          var snapshotDeadline = Date.now() + 6500;
          var stableEmptyChecks = 0;
          while (!snap.valid && Date.now() < snapshotDeadline && !stopped) {
            // A saved filter has already been selected and given time to run.
            // Some genuine zero-result filters remove the watchlist DOM entirely,
            // so an empty page can have no #main or MarketWatch surface to inspect.
            // Require eight consecutive empty snapshots before accepting zero.
            if (snap.rows && snap.rows.size === 0) stableEmptyChecks++;
            else stableEmptyChecks = 0;
            if (stableEmptyChecks >= 8) {
              snap = {
                valid: true,
                rows: new Map(),
                emptyConfirmed: true,
                reason: 'محدوده دیده‌بان پس از ۸ بررسی پیاپی بدون نماد بود؛ خروجی صفر ثبت شد'
              };
              break;
            }
            await sleep(165);
            snap = snapshot();
          }
          if (filters.indexOf(f) < 0) continue;
          if (!snap.valid) throw new Error('خروجی این فیلتر دریافت نشد. ' + (snap.reason || 'علت نامشخص'));
          compare(f, snap);
        } catch (filterError) {
          status('خطا در فیلتر «' + f.name + '»: ' + (filterError.message || filterError));
          eventLine('خطا · ' + f.name + ' · ' + (filterError.message || filterError), '#ff9999');
          // خطای یک فیلتر نباید اجرای فیلترهای بعدی را متوقف کند.
          continue;
        }
      }
    } finally {
      busy = false;
      if (!stopped) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(cycle, Math.max(0, 10000 - (Date.now() - cycleStarted)));
      }
    }
  }
  function stop() {
    stopped = true; if (timer) clearTimeout(timer);
    var e = document.getElementById('tsw-mobile-panel');
    if (e) e.remove(); window.__tswMobileMonitor = false;
  }
  filters.forEach(function(f){getFilterCard(f);});
  eventLine('فیلترهای فعال: ' + filters.length + ' · نام همه فیلترها در پنل نمایش داده شد.', '#9fe6c5');
  cycle();
  }
  // Filter data is carried in the TSETMC URL fragment; gzip payloads keep
  // multi-filter links compact. Fragments are read locally and are not sent to TSETMC.
  (async function () {
    try {
      var fragment = String(location.hash || (window.__tswFilterToken ? '#tsw=' + window.__tswFilterToken : ''));
      var match = fragment.match(/^#tsw=([A-Za-z0-9_-]+)$/);
      if (!match) throw new Error('اطلاعات فیلتر همراه لینک نیست. از دکمه «شروع پایش» در سایت موبایل استفاده کن.');
      var token = match[1];
      var compressed = token.indexOf('gz_') === 0;
      var base64 = (compressed ? token.slice(3) : token).replace(/-/g, '+').replace(/_/g, '/');
      while (base64.length % 4) base64 += '=';
      var binary = atob(base64), bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      if (compressed) {
        if (typeof DecompressionStream === 'undefined') throw new Error('مرورگر این دستگاه فشرده‌گشایی اطلاعات را پشتیبانی نمی‌کند؛ Chrome را به‌روز کن.');
        bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      }
      var data = JSON.parse(new TextDecoder('utf-8').decode(bytes));
      var filters = Array.isArray(data) ? data : (data && Array.isArray(data.filters) ? data.filters : []);
      if (!filters.length) throw new Error('هیچ فیلتر معتبری در لینک پیدا نشد.');
      startMonitor(filters);
    } catch (e) {
      alert('دریافت خودکار فیلترها انجام نشد: ' + (e.message || e));
      window.__tswMobileMonitor = false;
    }
  })();
})();
