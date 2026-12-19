// TSETMC Smart Watch - robust legacy watchlist reader
let monitor = null;
let timer = null;
let lastScanState = "در انتظار دریافت خروجی دیده‌بان";
let lastScanAt = 0;
let multiFilters = [];
let multiRunning = false;
let multiCycleTimer = null;
let multiBusy = false;

const normalizeSymbolText = value => String(value || "").normalize("NFKC")
  .replace(/[\u200c\u200d\u200e\u200f\uFEFF]/g, "")
  .replace(/[\u064B-\u065F\u0670ـ]/g, "")
  .replace(/[يى]/g, "ی").replace(/ك/g, "ک")
  .replace(/\s+/g, " ").trim();
const norm = s => (s || "").replace(/\s+/g, " ").trim();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function visible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect(), view = el.ownerDocument && el.ownerDocument.defaultView || window;
  const st = view.getComputedStyle(el);
  return r.width > 0 && r.height > 0 && st.display !== "none" && st.visibility !== "hidden";
}
function click(el) {
  if (!el) throw new Error("عنصر موردنیاز در دیده‌بان پیدا نشد.");
  // Match the proven iPhone bookmarklet: invoke native click activation.
  if (typeof el.click === "function") {
    el.click();
    return;
  }
  const view = el.ownerDocument && el.ownerDocument.defaultView || window;
  el.dispatchEvent(new view.MouseEvent("click", { bubbles: true, cancelable: true, view: view }));
}
function setValue(el, value) {
  if (!el) return false;
  el.focus();
  const view = el.ownerDocument && el.ownerDocument.defaultView || window;
  const proto = el.tagName === "TEXTAREA" ? view.HTMLTextAreaElement.prototype : view.HTMLInputElement.prototype;
  const setter = (Object.getOwnPropertyDescriptor(proto, "value") || {}).set;
  if (setter) setter.call(el, value); else el.value = value;
  el.dispatchEvent(new view.Event("input", { bubbles: true }));
  el.dispatchEvent(new view.Event("change", { bubbles: true }));
  return true;
}
function pageDocuments() {
  const docs = [], seen = new Set(), queue = [document];
  while (queue.length) {
    const doc = queue.shift();
    if (!doc || seen.has(doc)) continue;
    seen.add(doc); docs.push(doc);
    let frames = [];
    try { frames = [...doc.querySelectorAll("iframe,frame")]; } catch (e) {}
    frames.forEach(frame => {
      try {
        const child = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document);
        if (child && child.documentElement && !seen.has(child)) queue.push(child);
      } catch (e) {}
    });
  }
  return docs;
}
function findVisibleInPage(selector, preferredDoc) {
  const docs = pageDocuments();
  if (preferredDoc && docs.indexOf(preferredDoc) >= 0) {
    const first = [...preferredDoc.querySelectorAll(selector)].find(visible);
    if (first) return first;
  }
  for (const doc of docs) {
    if (doc === preferredDoc) continue;
    const found = [...doc.querySelectorAll(selector)].find(visible);
    if (found) return found;
  }
  return null;
}
async function waitFor(fn, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = fn();
    if (value) return value;
    await sleep(150);
  }
  throw new Error("پنجره فیلترنویسی در زمان مناسب باز نشد.");
}
function findQueryButton() {
  const docs = pageDocuments();
  for (const doc of docs) {
    const direct = doc.querySelector("#SettingsDesc a.MwQuery, #SettingsDesc .MwQuery, a.MwQuery, button.MwQuery");
    if (direct && visible(direct)) return direct;
  }
  for (const doc of docs) {
    const found = [...doc.querySelectorAll("a,button,[role='button'],[title],[aria-label]")].find(el =>
      visible(el) && /فیلتر|query/i.test((el.title || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.textContent || ""))
    );
    if (found) return found;
  }
  return null;
}
function findSavedFilter(list, name) {
  if (!list) return null;
  const candidates = [...list.querySelectorAll("div,a,li")].filter(el =>
    visible(el) && norm(el.innerText || el.textContent) === name
  );
  // Prefer the innermost exact-name node so a click does not trigger a parent action.
  return candidates.find(el => ![...el.children].some(child =>
    norm(child.innerText || child.textContent) === name
  )) || candidates[candidates.length - 1] || null;
}
async function executeFilter(name, code) {
  if (!location.hostname.includes("tsetmc.com")) throw new Error("این فرمان فقط در صفحه TSETMC اجرا می‌شود.");
  const filterList = () => findVisibleInPage("#FilterIndex");
  const filterEditor = () => findVisibleInPage("#InputFilterCode");
  const filterNameInput = () => findVisibleInPage("#InputFilterName,#FilterName,#InputFilterTitle,#FilterTitle");
  const saveFilterForm = async (editor) => {
    const nameInput = filterNameInput();
    if (!nameInput) throw new Error("کادر نام فیلتر پیدا نشد.");
    setValue(nameInput, name);
    setValue(editor, code);
    if (String(editor.value || "").trim() !== String(code || "").trim() ||
        String(nameInput.value || "").trim() !== String(name || "").trim()) {
      throw new Error("نام یا کد فیلتر در فرم قرار نگرفت؛ ثبت انجام نشد.");
    }
    const form = findVisibleInPage("#FilterContent") ||
      (editor.closest && editor.closest("#FilterContent")) || editor.parentElement;
    const saveLabels = /^(ثبت|ذخیره|ذخیره تغییرات|تأیید|تایید|save|ok)$/i;
    const saveButton = form && [...form.querySelectorAll("a,button,div,input")].find(el => {
      const label = norm(el.innerText || el.textContent || el.value ||
        el.getAttribute("title") || el.getAttribute("aria-label"));
      return visible(el) && saveLabels.test(label);
    });
    if (!saveButton) throw new Error("دکمه ثبت در فرم فیلترنویسی پیدا نشد.");
    click(saveButton);
    const list = await waitFor(filterList, 10000);
    const saved = await waitFor(() => findSavedFilter(filterList(), name), 10000);
    click(saved);
    await sleep(900);
    return { ok: true, message: "فیلتر ثبت و انتخاب شد." };
  };

  let list = filterList();
  let editor = filterEditor();

  // If a previous attempt left a same-name draft, open it and finish it.
  // Never treat a matching folder as proof that the filter code was saved.
  if (!editor && list) {
    const existing = findSavedFilter(list, name);
    if (existing) {
      click(existing);
      editor = await waitFor(filterEditor, 2500).catch(() => null);
      if (!editor) {
        await sleep(900);
        return { ok: true, message: "فیلتر موجود انتخاب شد." };
      }
    }
  }

  if (!editor) {
    const queryButton = findQueryButton();
    if (!list && queryButton) click(queryButton);
    list = await waitFor(filterList, 10000);
    editor = filterEditor();
  }

  if (!editor) {
    // Record existing children so the new folder can be distinguished.
    const before = new Set([...list.children]);
    const addButton = [...list.children].find(el =>
      el.matches && el.matches(".awesome.black") && visible(el)
    );
    if (!addButton) throw new Error("دکمه افزودن فیلتر در فهرست TSETMC پیدا نشد.");

    // Creation is one action. If TSETMC only creates a folder and does not
    // open its editor, immediately select that newly-created folder.
    click(addButton);
    editor = await waitFor(filterEditor, 1800).catch(() => null);
    if (!editor) {
      const newFolder = await waitFor(() => {
        const current = filterList();
        if (!current) return null;
        const added = [...current.children].filter(el =>
          !before.has(el) && visible(el) &&
          !(el.matches && el.matches(".awesome.black"))
        );
        return added.find(el => {
          const label = norm(el.innerText || el.textContent);
          return label && !/^(\+|افزودن|جدید|add|new)$/i.test(label);
        }) || null;
      }, 5000).catch(() => null);
      if (newFolder) {
        click(newFolder);
        editor = await waitFor(filterEditor, 10000);
      } else {
        editor = await waitFor(filterEditor, 8000);
      }
    }
  }

  return saveFilterForm(editor);
}
// The legacy instrument detail page accepts the unique InsCode as `i=`.
function instrumentCodeFromElement(el) {
  const nodes = [el, ...el.querySelectorAll("*")];
  const patterns = [
    /\/instInfo\/(\d{8,25})(?:[/?#]|$)/i,
    /(?:^|[?&#])i=(\d{8,25})(?:&|$)/i,
    /(?:Instrument|ShowInstrument|ShowIns|SelectInstrument|Ins)(?:\s*\(\s*['"])(\d{8,25})/i,
    /(?:insCode|InsCode|inscode|instrumentCode|InstrumentCode|instrumentId|InstrumentId|InstrumentID|insId|InsID)\s*[:=]\s*['"]?(\d{8,25})/i,
    /(?:data-inscode|data-ins-code|data-instrument-id|data-id)\s*=\s*['"](\d{8,25})['"]/i
  ];
  for (const node of nodes) {
    const attrs = [];
    if (node.href) attrs.push(node.href);
    if (node.id) attrs.push(node.id);
    if (node.getAttribute) {
      ["data-inscode","data-ins-code","data-instrument-id","data-id"].forEach(k => {
        const v = node.getAttribute(k); if (v) attrs.push(v);
      });
    }
    for (const attr of [...(node.attributes || [])]) attrs.push(attr.value || "");
    for (const value of attrs) {
      for (const pattern of patterns) {
        const match = String(value).match(pattern);
        if (match && /^\d{8,25}$/.test(match[1])) return match[1];
      }
    }
  }
  return null;
}
function cleanSymbolCandidate(value) {
  const text = norm(value).replace(/[\u200c\u200f\u200e]/g, "");
  if (!text || text.length > 35 || !/[آ-یA-Za-z]/.test(text)) return null;
  if (/^(نماد|نام|نام شرکت|بازار|گروه صنعت|صنعت|وضعیت|مشاهده|جزئیات|خرید|فروش)$/i.test(text)) return null;
  if (/^(بورس|فرابورس|پایه|بازار اول|بازار دوم)$/.test(text)) return null;
  if (/^[\d٠-٩۰-۹,.٪%:+-]+$/.test(text)) return null;
  return text;
}
function symbolNameFromRow(row) {
  const cells = [...row.querySelectorAll("td,[role='cell'],.t0c")].filter(visible);
  if (cells.length) {
    const table = row.closest("table");
    if (table) {
      const headerRow = [...table.querySelectorAll("tr")].find(tr => tr.querySelector("th"));
      if (headerRow) {
        const headers = [...headerRow.querySelectorAll("th")].map(th => norm(th.innerText || th.textContent));
        const symbolIndex = headers.findIndex(h => /^(نماد|کد نماد|symbol|ticker)$/i.test(h));
        if (symbolIndex >= 0 && cells[symbolIndex]) {
          const candidate = cleanSymbolCandidate(cells[symbolIndex].innerText || cells[symbolIndex].textContent);
          if (candidate) return candidate;
        }
      }
    }
    const dataTitleCell = cells.find(cell => /^(نماد|symbol|ticker)$/i.test(
      cell.getAttribute("data-title") || cell.getAttribute("aria-label") || ""));
    if (dataTitleCell) {
      const candidate = cleanSymbolCandidate(dataTitleCell.innerText || dataTitleCell.textContent);
      if (candidate) return candidate;
    }
    // TSETMC may put the legal company name in the InsCode link while the
    // exchange ticker is a separate short cell. Prefer the compact ticker.
    const candidates = cells.map(cell => cleanSymbolCandidate(
      cell.innerText || cell.textContent || cell.getAttribute("title")
    )).filter(Boolean);
    const compact = candidates.filter(t => !/\s/.test(t) && t.length <= 16);
    if (compact.length) return compact.sort((a, b) => a.length - b.length)[0];
  }
  // InsCode link text is only a fallback: it is often the full legal name.
  const codedNodes = [...row.querySelectorAll("a,[onclick],[data-inscode],[data-ins-code]")];
  for (const node of codedNodes) {
    if (instrumentCodeFromElement(node)) {
      const t = cleanSymbolCandidate(node.innerText || node.textContent || node.getAttribute("title"));
      if (t) return t;
    }
  }
  return null;
}
function preferredTickerName(previous, candidate) {
  const oldName = cleanSymbolCandidate(previous), newName = cleanSymbolCandidate(candidate);
  if (!newName) return oldName;
  if (!oldName) return newName;
  const oldCompact = !/\s/.test(oldName) && oldName.length <= 16;
  const newCompact = !/\s/.test(newName) && newName.length <= 16;
  if (newCompact && !oldCompact) return newName;
  if (oldCompact && !newCompact) return oldName;
  return newName;
}
function hasWatchlistHeader(table) {
  const text = norm(table.innerText || table.textContent);
  return /نماد/.test(text) && (/نام/.test(text) || /آخرین|قیمت|ارزش|حجم/.test(text));
}
function extractSnapshot() {
  const docs = pageDocuments();
  const byCode = new Map(), byName = new Map();
  const visibleTables = [], knownScopes = [], mainSurfaces = [];
  let totalRows = 0, totalMainRows = 0, totalSymbolCells = 0, totalInstLinks = 0;

  docs.forEach(doc => {
    const rows = [...doc.querySelectorAll("tr,[role='row'],#main > div[id]")].filter(visible);
    totalRows += rows.length;
    totalMainRows += doc.querySelectorAll("#main > div[id]").length;
    totalSymbolCells += doc.querySelectorAll("#main .t0c.t0c1").length;
    totalInstLinks += doc.querySelectorAll("#main a.inst,.inst").length;
    visibleTables.push(...[...doc.querySelectorAll("table")].filter(visible));
    knownScopes.push(...[...doc.querySelectorAll("[id*='MarketWatch'],[id*='Filter'],[class*='MarketWatch'],[id*='FilterResult'],[class*='FilterResult']")].filter(visible));
    mainSurfaces.push(...[...doc.querySelectorAll("#main")].filter(visible));

    rows.forEach(row => {
      const code = instrumentCodeFromElement(row);
      const table = row.closest("table");
      if (!code && table && !hasWatchlistHeader(table)) return;
      const name = symbolNameFromRow(row);
      if (!name) return;
      const key = normalizeSymbolText(name);
      if (code) {
        byCode.set(code, { key: code, insCode: code, name: preferredTickerName(byCode.get(code)?.name, name) });
        byName.delete(key);
      } else if (![...byCode.values()].some(item => normalizeSymbolText(item.name) === key)) {
        byName.set(key, { key, insCode: "", name });
      }
    });
  });

  // Always read the legacy ticker column explicitly. On Android WebView,
  // the parent #main row can be present before its nested cells are exposed to
  // the generic row parser; a conditional fallback would then miss real rows.
  docs.forEach(doc => {
    [...doc.querySelectorAll("#main .t0c.t0c1")].filter(visible).forEach(cell => {
      let name = cleanSymbolCandidate(cell.innerText || cell.textContent || cell.getAttribute("title"));
      const link = cell.querySelector("a.inst,a,[onclick]") ||
        (cell.matches && cell.matches("a.inst,a,[onclick]") ? cell : null);
      if (!name && link) name = cleanSymbolCandidate(link.innerText || link.textContent || link.getAttribute("title"));
      if (!name) {
        const parent = cell.closest("#main > div[id]") || cell.parentElement;
        if (parent) name = symbolNameFromRow(parent);
      }
      if (!name) return;
      let code = instrumentCodeFromElement(cell);
      if (!code && link) code = instrumentCodeFromElement(link);
      if (!code) {
        const parent = cell.closest("#main > div[id]");
        if (parent) code = instrumentCodeFromElement(parent);
      }
      const key = normalizeSymbolText(name);
      if (code) {
        byCode.set(code, { key: code, insCode: code, name: preferredTickerName(byCode.get(code)?.name, name) });
        byName.delete(key);
      } else if (![...byCode.values()].some(item => normalizeSymbolText(item.name) === key)) {
        byName.set(key, { key, insCode: "", name });
      }
    });
  });

  const found = [...byCode.values(), ...byName.values()];
  if (found.length) {
    const unique = new Map();
    found.forEach(item => {
      const key = normalizeSymbolText(item.name);
      const previous = unique.get(key);
      if (!previous || (item.insCode && !previous.insCode)) unique.set(key, item);
    });
    const rows = [...unique.values()];
    return {
      valid: true,
      rows,
      reason: `خواندن ${rows.length} نماد؛ ${byCode.size} شناسه مستقیم و ${byName.size} مورد نیازمند جست‌وجوی شناسه`
    };
  }

  const watchlistTable = visibleTables.find(hasWatchlistHeader);
  const mainWatchlists = mainSurfaces.filter(el => {
    const text = norm(el.innerText || el.textContent);
    return /نماد/.test(text) && (/نام/.test(text) || /آخرین|قیمت|ارزش|حجم/.test(text));
  });
  const hasKnownWatchlist = Boolean(watchlistTable || mainWatchlists.length || knownScopes.length);
  if (hasKnownWatchlist) {
    const scopes = [watchlistTable, ...knownScopes, ...mainWatchlists]
      .filter((el, index, all) => el && visible(el) && all.indexOf(el) === index);
    const emptyPattern = /(?:موردی\s+یافت\s+نشد|رکوردی\s+وجود\s+ندارد|نتیجه(?:‌|\s)*ای\s+یافت\s+نشد|هیچ\s+نمادی\s+(?:وجود\s+ندارد|یافت\s+نشد))/i;
    if (scopes.some(scope => emptyPattern.test(norm(scope.innerText || scope.textContent || "")))) {
      return { valid: true, rows: [], emptyConfirmed: true, reason: "پیام بدون نتیجه در محدوده دیده‌بان دیده شد" };
    }
    const emptyTable = watchlistTable &&
      [...watchlistTable.querySelectorAll("tr")].some(tr => tr.querySelector("th")) &&
      [...watchlistTable.querySelectorAll("tbody tr")].filter(visible).length === 0;
    const emptyMain = mainWatchlists.some(main =>
      main.querySelectorAll("#main > div[id]").length === 0 &&
      ![...main.querySelectorAll(".t0c.t0c1")].some(visible)
    );
    if (emptyTable || emptyMain) {
      return { valid: true, rows: [], emptyConfirmed: true, reason: "جدول دیده‌بان آماده است اما این فیلتر خروجی ندارد" };
    }
  }

  const diagnostic = ` [سندها=${docs.length}، ردیف‌ها=${totalRows}، ردیف‌های #main=${totalMainRows}، سلول‌های نماد=${totalSymbolCells}، لینک‌های .inst=${totalInstLinks}، محدوده‌های #main=${mainSurfaces.length}، فریم‌ها=${docs.reduce((n,d)=>n+d.querySelectorAll("iframe,frame").length,0)}]`;
  return { valid: false, rows: [], reason: "ردیف معتبر دیده‌بان پیدا نشد یا جدول هنوز به‌روزرسانی نشده است" + diagnostic };
}
function sendSnapshot(snapshot) {
  if (!monitor || !snapshot.valid) {
    lastScanState = snapshot.reason;
    return;
  }
  lastScanState = snapshot.reason;
  chrome.runtime.sendMessage({
    type: "WATCHLIST_SNAPSHOT",
    filterId: monitor.filterId,
    filterName: monitor.filterName,
    valid: true,
    rows: snapshot.rows,
    emptyConfirmed: snapshot.emptyConfirmed === true,
    observedAt: Date.now()
  }).catch(() => {});
}
function scan() {
  if (!monitor) return;
  const now = Date.now();
  // Avoid double-counting the same DOM state when the 10-second page timer and
  // the background alarm fallback happen close together.
  if (now - lastScanAt < 7000) return;
  lastScanAt = now;
  sendSnapshot(extractSnapshot());
}
function start(msg) {
  monitor = { filterId: msg.filterId, filterName: msg.filterName };
  if (timer) clearInterval(timer);
  lastScanAt = 0;
  scan();
  timer = setInterval(scan, 10000);
  chrome.runtime.sendMessage({ type: "MONITOR_STARTED", filterId: msg.filterId }).catch(() => {});
}


// Multi-filter live sheets: keep one independent, vertically stacked result
// panel per filter. The TSETMC watchlist remains the source of truth; each
// cycle refreshes only the corresponding sheet and leaves other sheets visible.
let multiDashboard = null;
const multiSheetState = new Map();

function ensureMultiDashboard() {
  if (multiDashboard && multiDashboard.isConnected) return multiDashboard;
  const old = document.getElementById("tsw-multi-dashboard");
  if (old) old.remove();
  const root = document.createElement("section");
  root.id = "tsw-multi-dashboard";
  root.dir = "rtl";
  root.innerHTML = `
    <style>
      #tsw-multi-dashboard{position:fixed;z-index:2147483647;left:12px;bottom:12px;width:80vw;height:80vh;min-width:260px;min-height:180px;max-width:calc(100vw - 24px);max-height:90vh;resize:none;overflow:hidden;background:#252525;color:#F0F0F0;border:1px solid #C5A65A;border-radius:13px;box-shadow:0 6px 26px #000b,0 0 0 1px #8e753b;font:13px Tahoma,Arial,sans-serif;display:flex;flex-direction:column}
      #tsw-multi-dashboard *{box-sizing:border-box}
      #tsw-multi-dashboard .tsw-head{position:relative;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px;background:linear-gradient(110deg,#171717,#353535);color:#E4C56D;font-weight:bold;flex:0 0 auto;cursor:grab;user-select:none;touch-action:none;border-bottom:1px solid #C5A65A}
      #tsw-multi-dashboard .tsw-head:active{cursor:grabbing}
      #tsw-multi-dashboard .tsw-brand{display:flex;flex:0 0 auto;flex-direction:column;align-items:center;justify-content:center;line-height:1;gap:2px;color:#E2C46E}
      #tsw-multi-dashboard .tsw-brand strong{font:bold 19px Arial,sans-serif;letter-spacing:2px;color:#E2C46E}
      #tsw-multi-dashboard .tsw-brand small{font-size:7px;letter-spacing:.1px;white-space:nowrap;direction:ltr;color:#E2C46E}
      #tsw-multi-dashboard .tsw-head-title{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:block;padding:5px 12px;background:#353535;color:#fff;border:2px solid #D6B65C;border-radius:7px;box-shadow:0 1px 3px #0008;font-size:12px;line-height:1.2;white-space:nowrap;text-align:center;pointer-events:none}
      #tsw-multi-dashboard .tsw-head-actions{display:flex;align-items:center;gap:4px;flex:0 0 auto}
      #tsw-multi-dashboard .tsw-head button{cursor:pointer;touch-action:auto;color:#F4E7C2;background:#3b3423;border:1px solid #B99B50;border-radius:6px;padding:4px 7px;font:11px Tahoma,Arial,sans-serif;white-space:nowrap}
      #tsw-multi-dashboard .tsw-head button[aria-pressed="true"]{background:#D6B65C;color:#211d12;border-color:#F0D47D}
      #tsw-multi-dashboard .tsw-body{overflow-y:auto;overflow-x:hidden;padding:8px;display:flex;flex-direction:column;gap:10px;min-height:0;background:#252525}
      #tsw-multi-dashboard .tsw-body.tsw-layout-vertical{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));align-content:start;align-items:start;gap:10px}
      #tsw-multi-dashboard .tsw-body.tsw-layout-horizontal{display:flex;flex-direction:column}
      #tsw-multi-dashboard .tsw-sheet{background:#353535;border:1px solid #B99B50;border-radius:10px;overflow:visible;flex:0 0 auto;min-width:0;color:#F0F0F0;box-shadow:0 2px 8px #0006}
      #tsw-multi-dashboard .tsw-body.tsw-layout-horizontal .tsw-sheet{width:100%;display:flex;flex-direction:row;direction:rtl;align-items:stretch}
      #tsw-multi-dashboard .tsw-sheet-head{padding:7px 10px 6px;display:flex;align-items:center;justify-content:center;gap:8px;font-weight:bold;line-height:1.5;background:linear-gradient(100deg,#252525,#3b3423);border-bottom:1px solid #9E8547}
      #tsw-multi-dashboard .tsw-name{display:flex;align-items:center;justify-content:center;overflow:hidden;text-overflow:ellipsis;white-space:normal;color:#E4C56D;text-align:center;font-size:13px;font-weight:bold;line-height:1.5;flex:1;min-width:0}
      #tsw-multi-dashboard .tsw-count{display:block;color:#E8D6A0;font-size:11px;white-space:nowrap}
      #tsw-multi-dashboard .tsw-meta{padding:5px 10px;color:#D8CBA9;font-size:10px;line-height:1.6;border-bottom:1px solid #8f773d;overflow-wrap:anywhere}
      #tsw-multi-dashboard .tsw-body.tsw-layout-horizontal .tsw-sheet-head{flex:0 0 30%;max-width:38%;padding:7px 10px;display:flex;flex-direction:column;align-items:center;justify-content:center;border-bottom:0;border-left:2px solid #D5B45D}
      #tsw-multi-dashboard .tsw-body.tsw-layout-horizontal .tsw-meta{display:none}
      #tsw-multi-dashboard .tsw-symbols{padding:8px 10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));align-items:stretch;gap:7px;min-height:34px;height:auto;flex:1;min-width:0}
      #tsw-multi-dashboard .tsw-body.tsw-layout-horizontal .tsw-symbols{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-start;gap:7px}
      #tsw-multi-dashboard .tsw-symbol{display:flex;width:auto;min-width:0;min-height:38px;padding:7px 6px;align-items:center;justify-content:center;text-align:center;white-space:normal;overflow-wrap:anywhere;background:#242424;border:1px solid #D5B45D;border-radius:11px;font-family:Tahoma,Arial,sans-serif;font-size:13px;line-height:1.5;font-weight:800;color:#E8D6A0;cursor:pointer;box-sizing:border-box}
      #tsw-multi-dashboard .tsw-body.tsw-layout-horizontal .tsw-symbol{flex:0 0 auto;width:max-content;min-width:64px;max-width:180px;white-space:nowrap;overflow-wrap:normal}
      #tsw-multi-dashboard .tsw-symbol:hover{background:#3a3323;border-color:#F2D27A;border-width:2px}
      #tsw-multi-dashboard .tsw-symbol:focus{outline:2px solid #E2C46E;outline-offset:1px}
      #tsw-multi-dashboard .tsw-empty{padding:8px 9px;color:#D8CBA9;font-size:11px}
      #tsw-multi-dashboard.tsw-collapsed .tsw-body{display:none}
      #tsw-multi-dashboard .tsw-resize-handle{position:absolute;z-index:20;touch-action:none;user-select:none;background:transparent}
      #tsw-multi-dashboard .tsw-resize-n,#tsw-multi-dashboard .tsw-resize-s{left:10px;right:10px;height:8px;cursor:ns-resize}
      #tsw-multi-dashboard .tsw-resize-n{top:-3px}#tsw-multi-dashboard .tsw-resize-s{bottom:-3px}
      #tsw-multi-dashboard .tsw-resize-e,#tsw-multi-dashboard .tsw-resize-w{top:10px;bottom:10px;width:8px;cursor:ew-resize}
      #tsw-multi-dashboard .tsw-resize-e{right:-3px}#tsw-multi-dashboard .tsw-resize-w{left:-3px}
      #tsw-multi-dashboard .tsw-resize-ne,#tsw-multi-dashboard .tsw-resize-nw,#tsw-multi-dashboard .tsw-resize-se,#tsw-multi-dashboard .tsw-resize-sw{width:16px;height:16px;z-index:21}
      #tsw-multi-dashboard .tsw-resize-ne{right:-3px;top:-3px;cursor:nesw-resize}
      #tsw-multi-dashboard .tsw-resize-nw{left:-3px;top:-3px;cursor:nwse-resize}
      #tsw-multi-dashboard .tsw-resize-se{right:-3px;bottom:-3px;cursor:nwse-resize}
      #tsw-multi-dashboard .tsw-resize-sw{left:-3px;bottom:-3px;cursor:nesw-resize}
      #tsw-multi-dashboard.tsw-minimized{width:320px!important;height:auto!important;min-height:0!important;left:50%!important;right:auto!important;top:auto!important;bottom:0!important;transform:translateX(-50%);border-radius:10px 10px 0 0}
      #tsw-multi-dashboard.tsw-minimized .tsw-body,#tsw-multi-dashboard.tsw-minimized .tsw-resize-handle{display:none!important}
      #tsw-multi-dashboard.tsw-minimized .tsw-head{min-height:42px;border-radius:10px 10px 0 0}
      @media(max-width:900px){#tsw-multi-dashboard .tsw-body.tsw-layout-vertical{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:520px){#tsw-multi-dashboard .tsw-body.tsw-layout-vertical{grid-template-columns:minmax(0,1fr)}#tsw-multi-dashboard .tsw-head-title{display:none}}
    </style>
    <div class="tsw-head"><div class="tsw-brand"><strong>SODANA</strong><small>STOCK MARKET MONITOR</small></div><span class="tsw-head-title">خروجی زنده پایش فیلترها</span><div class="tsw-head-actions"><button type="button" data-action="mode-vertical" aria-pressed="true">عمودی</button><button type="button" data-action="mode-horizontal" aria-pressed="false">افقی</button><button type="button" data-action="export-excel" title="دریافت خروجی اکسل">اکسل</button><button type="button" data-action="collapse" title="کمینه‌سازی">−</button><button type="button" data-action="close" title="بستن">×</button></div></div>
    <div class="tsw-body"></div>
    <div class="tsw-resize-handle tsw-resize-n" data-resize="n" title="تغییر اندازه از بالا"></div>
    <div class="tsw-resize-handle tsw-resize-s" data-resize="s" title="تغییر اندازه از پایین"></div>
    <div class="tsw-resize-handle tsw-resize-e" data-resize="e" title="تغییر اندازه از راست"></div>
    <div class="tsw-resize-handle tsw-resize-w" data-resize="w" title="تغییر اندازه از چپ"></div>
    <div class="tsw-resize-handle tsw-resize-ne" data-resize="ne" title="تغییر اندازه از گوشه بالا راست"></div>
    <div class="tsw-resize-handle tsw-resize-nw" data-resize="nw" title="تغییر اندازه از گوشه بالا چپ"></div>
    <div class="tsw-resize-handle tsw-resize-se" data-resize="se" title="تغییر اندازه از گوشه پایین راست"></div>
    <div class="tsw-resize-handle tsw-resize-sw" data-resize="sw" title="تغییر اندازه از گوشه پایین چپ"></div>`;
  // Restore dimensions and position; all four edges and four corners are draggable resize zones.
  try {
    const savedSize = JSON.parse(localStorage.getItem("tsw-multi-dashboard-size") || "null");
    if (savedSize && Number.isFinite(savedSize.width) && Number.isFinite(savedSize.height)) {
      root.style.width = `${Math.max(260, Math.round(savedSize.width))}px`;
      root.style.height = `${Math.max(180, Math.round(savedSize.height))}px`;
      if (Number.isFinite(savedSize.left) && Number.isFinite(savedSize.top)) {
        root.style.left = `${Math.max(0, Math.round(savedSize.left))}px`;
        root.style.top = `${Math.max(0, Math.round(savedSize.top))}px`;
        root.style.right = "auto";
        root.style.bottom = "auto";
      }
    }
  } catch (_) {}
  document.documentElement.appendChild(root);
  const saveDashboardSize = () => {
    const rect = root.getBoundingClientRect();
    if (rect.width >= 260 && rect.height >= 180) {
      try { localStorage.setItem("tsw-multi-dashboard-size", JSON.stringify({ width: Math.round(rect.width), height: Math.round(rect.height), left: Math.round(rect.left), top: Math.round(rect.top) })); } catch (_) {}
    }
  };
  // Drag the floating panel by its title bar. The action buttons remain clickable.
  const dragHandle = root.querySelector(".tsw-head");
  dragHandle.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.target.closest("button")) return;
    event.preventDefault();
    event.stopPropagation();
    const start = root.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    root.style.right = "auto";
    root.style.bottom = "auto";
    root.style.left = `${start.left}px`;
    root.style.top = `${start.top}px`;
    const onMove = moveEvent => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const left = Math.max(0, Math.min(start.left + dx, window.innerWidth - root.offsetWidth));
      const top = Math.max(0, Math.min(start.top + dy, window.innerHeight - root.offsetHeight));
      root.style.left = `${left}px`;
      root.style.top = `${top}px`;
    };
    const onUp = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      saveDashboardSize();
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
  });

  root.querySelectorAll(".tsw-resize-handle").forEach(handle => {
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const direction = handle.dataset.resize || "";
      const start = root.getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const minWidth = 260;
      const minHeight = 180;
      const maxWidth = Math.max(minWidth, window.innerWidth - 16);
      const maxHeight = Math.max(minHeight, window.innerHeight - 16);
      root.style.right = "auto";
      root.style.bottom = "auto";
      root.style.left = `${start.left}px`;
      root.style.top = `${start.top}px`;
      const onMove = moveEvent => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        let left = start.left, top = start.top, width = start.width, height = start.height;
        if (direction.includes("e")) width = Math.min(maxWidth, Math.max(minWidth, start.width + dx));
        if (direction.includes("s")) height = Math.min(maxHeight, Math.max(minHeight, start.height + dy));
        if (direction.includes("w")) {
          width = Math.min(maxWidth, Math.max(minWidth, start.width - dx));
          left = start.right - width;
        }
        if (direction.includes("n")) {
          height = Math.min(maxHeight, Math.max(minHeight, start.height - dy));
          top = start.bottom - height;
        }
        left = Math.max(0, Math.min(left, window.innerWidth - width));
        top = Math.max(0, Math.min(top, window.innerHeight - height));
        root.style.left = `${left}px`;
        root.style.top = `${top}px`;
        root.style.width = `${width}px`;
        root.style.height = `${height}px`;
      };
      const onUp = () => {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        document.removeEventListener("pointercancel", onUp);
        saveDashboardSize();
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", onUp);
    });
  });
  root.addEventListener("keyup", saveDashboardSize);
  root.addEventListener("click", event => {
    const action = event.target ? event.target.getAttribute("data-action") : null;
    if (action === "collapse") root.classList.toggle("tsw-collapsed");
    if (action === "close") root.style.display = "none";
    if (action === "export-excel") exportMultiDashboardToExcel();
    if (action === "mode-vertical" || action === "mode-horizontal") {
      const mode = action === "mode-horizontal" ? "horizontal" : "vertical";
      const body = root.querySelector(".tsw-body");
      body.classList.toggle("tsw-layout-horizontal", mode === "horizontal");
      body.classList.toggle("tsw-layout-vertical", mode === "vertical");
      root.querySelectorAll('[data-action="mode-vertical"],[data-action="mode-horizontal"]').forEach(button => {
        button.setAttribute("aria-pressed", String(button.getAttribute("data-action") === action));
      });
      chrome.storage.local.get("settings").then(({settings = {}}) =>
        chrome.storage.local.set({settings:{...settings,dashboardDisplayMode:mode}})
      ).catch(() => {});
    }
    const symbolButton = (event.target && event.target.closest ? event.target.closest(".tsw-symbol") : null);
    if (symbolButton) {
      const symbolName = symbolButton.dataset.symbolName || symbolButton.textContent.trim();
      const insCode = symbolButton.dataset.insCode || "";
      chrome.runtime.sendMessage({ type: "OPEN_SYMBOL", symbol: { name: symbolName, insCode } }).catch(() => {});
    }
  });
  chrome.storage.local.get("settings").then(({settings = {}}) => {
    const mode = settings.dashboardDisplayMode === "horizontal" ? "horizontal" : "vertical";
    const body = root.querySelector(".tsw-body");
    body.classList.toggle("tsw-layout-horizontal", mode === "horizontal");
    body.classList.toggle("tsw-layout-vertical", mode === "vertical");
    root.querySelectorAll('[data-action="mode-vertical"],[data-action="mode-horizontal"]').forEach(button =>
      button.setAttribute("aria-pressed", String(button.getAttribute("data-action") === "mode-" + mode))
    );
  }).catch(() => {});
  multiDashboard = root;
  return root;
}
async function exportMultiDashboardToExcel() {
  const xmlEscape = value => String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  const rows = [];
  for (const [index, filter] of multiFilters.entries()) {
    const state = multiSheetState.get(String(filter.id)) || {};
    const heading = `فیلتر شماره ${new Intl.NumberFormat("fa-IR").format(index + 1)} – ${filter.name || "بدون نام"}`;
    const isOdd = index % 2 === 0;
    const headingStyle = isOdd ? "FilterOddHead" : "FilterEvenHead";
    const symbolStyle = isOdd ? "FilterOddSymbol" : "FilterEvenSymbol";
    rows.push(`<Row ss:AutoFitHeight="1"><Cell ss:StyleID="${headingStyle}"><Data ss:Type="String">${xmlEscape(heading)}</Data></Cell></Row>`);
    const sourceSymbols = Array.isArray(state.rows) ? state.rows : [];
    // Resolve missing InsCodes before export. Only exact unique TSETMC IDs are
    // used for hyperlinks; unresolved/ambiguous symbols remain plain text.
    let symbols = sourceSymbols;
    if (sourceSymbols.length) {
      try {
        const result = await chrome.runtime.sendMessage({ type: "RESOLVE_EXPORT_ROWS", rows: sourceSymbols });
        if (Array.isArray((result && result.rows))) symbols = result.rows;
      } catch (error) {
        console.warn("Could not resolve symbol links for Excel export", error);
      }
    }
    if (symbols.length) {
      symbols.forEach(row => {
        const name = row.name || row.insCode || "نماد";
        const insCode = String(row.insCode || "").trim();
        const linkAttr = /^\d{8,25}$/.test(insCode)
          ? ` ss:HRef="https://www.tsetmc.com/instInfo/${insCode}"`
          : "";
        rows.push(`<Row ss:AutoFitHeight="1"><Cell ss:StyleID="${symbolStyle}"${linkAttr}><Data ss:Type="String">${xmlEscape(name)}</Data></Cell></Row>`);
      });
    } else {
      rows.push(`<Row><Cell ss:StyleID="${symbolStyle}"><Data ss:Type="String">خروجی ندارد</Data></Cell></Row>`);
    }
    rows.push("<Row><Cell><Data ss:Type=\"String\"></Data></Cell></Row>");
  }
  if (!rows.length) rows.push('<Row><Cell ss:StyleID="EmptyCell"><Data ss:Type="String">فیلتری برای خروجی وجود ندارد</Data></Cell></Row>');

  // Use the Persian calendar day number as the worksheet tab name (e.g. "10").
  const dateParts = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
    year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const datePart = type => (dateParts.find(part => part.type === type) || {}).value || "00";
  const dayNumber = String(Number(datePart("day")));

  // Excel 2003 XML (SpreadsheetML): one wide visible column, all remaining
  // worksheet columns hidden, with the same alternating blue/green filter colors
  // used by the floating dashboard.
  const workbook = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>\n` +
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ` +
    `xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" ` +
    `xmlns:x="urn:schemas-microsoft-com:office:excel" ` +
    `xmlns:o="urn:schemas-microsoft-com:office:office">` +
    `<DocumentProperties xmlns="urn:schemas-microsoft-com:office:office"><Author>TSETMC Smart Watch</Author></DocumentProperties>` +
    `<Styles>` +
      `<Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center" ss:Horizontal="Right" ss:WrapText="1"/><Font ss:FontName="Tahoma" ss:Size="11" ss:Color="#FFFFFF"/><Interior ss:Color="#171D28" ss:Pattern="Solid"/></Style>` +
      `<Style ss:ID="FilterOddHead"><Alignment ss:Horizontal="Right" ss:Vertical="Center" ss:WrapText="1"/><Font ss:FontName="Tahoma" ss:Size="12" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#4B1D26" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#71343E"/></Borders></Style>` +
      `<Style ss:ID="FilterOddSymbol"><Alignment ss:Horizontal="Right" ss:Vertical="Center" ss:WrapText="1"/><Font ss:FontName="Tahoma" ss:Size="11" ss:Color="#FFFFFF" ss:Underline="Single"/><Interior ss:Color="#3A171E" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#82414C"/></Borders></Style>` +
      `<Style ss:ID="FilterEvenHead"><Alignment ss:Horizontal="Right" ss:Vertical="Center" ss:WrapText="1"/><Font ss:FontName="Tahoma" ss:Size="12" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#1C4930" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#2D6542"/></Borders></Style>` +
      `<Style ss:ID="FilterEvenSymbol"><Alignment ss:Horizontal="Right" ss:Vertical="Center" ss:WrapText="1"/><Font ss:FontName="Tahoma" ss:Size="11" ss:Color="#FFFFFF" ss:Underline="Single"/><Interior ss:Color="#173B27" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#397B50"/></Borders></Style>` +
      `<Style ss:ID="EmptyCell"><Alignment ss:Horizontal="Right" ss:Vertical="Center" ss:WrapText="1"/><Font ss:FontName="Tahoma" ss:Size="11" ss:Color="#FFFFFF"/><Interior ss:Color="#171D28" ss:Pattern="Solid"/></Style>` +
    `</Styles>` +
    `<ExcelWorkbook xmlns="urn:schemas-microsoft-com:office:excel"><ProtectStructure>False</ProtectStructure><ProtectWindows>False</ProtectWindows></ExcelWorkbook>` +
    `<Worksheet ss:Name="${dayNumber}"><Table>` +
    `<Column ss:Width="420"/><Column ss:Index="2" ss:Span="16382" ss:Width="0" ss:Hidden="1"/>` +
    `${rows.join("")}</Table>` +
    `<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><Selected/></WorksheetOptions></Worksheet></Workbook>`;
  const blob = new Blob(["\uFEFF", workbook], { type: "application/xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const stamp = `${datePart("year")}${datePart("month")}${datePart("day")}`;
  link.href = url;
  link.download = `${stamp}.xml`;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function renderMultiSheet(filter, snapshot, statusText) {
  const root = ensureMultiDashboard();
  root.style.display = "flex";
  const body = root.querySelector(".tsw-body");
  let sheet = [...body.children].find(el => el.dataset.filterId === String(filter.id));
  if (!sheet) {
    sheet = document.createElement("article");
    sheet.className = "tsw-sheet";
    sheet.dataset.filterId = String(filter.id);
    sheet.innerHTML = `<div class="tsw-sheet-head"><span class="tsw-name"></span><span class="tsw-count"></span></div><div class="tsw-meta"></div><div class="tsw-symbols"></div>`;
    body.appendChild(sheet);
  }
  const filterIndex = multiFilters.findIndex(item => String(item.id) === String(filter.id));
  sheet.querySelector(".tsw-name").textContent = `فیلتر شماره ${new Intl.NumberFormat("fa-IR").format(filterIndex >= 0 ? filterIndex + 1 : 1)} – ${filter.name}`;
  const state = multiSheetState.get(String(filter.id)) || {};
  if ((snapshot && snapshot.valid)) {
    state.rows = snapshot.rows || [];
    state.updatedAt = Date.now();
    state.status = snapshot.emptyConfirmed ? "پایش شد؛ نتیجه خالی تأیید شده" : "آخرین خروجی معتبر";
    multiSheetState.set(String(filter.id), state);
  }
  if (statusText) state.status = statusText;
  multiSheetState.set(String(filter.id), state);
  const rows = state.rows || [];
  sheet.querySelector(".tsw-count").textContent = `${new Intl.NumberFormat("fa-IR").format(rows.length)} نماد خروجی`;
  const dateText = state.updatedAt ? new Date(state.updatedAt).toLocaleTimeString("fa-IR") : "هنوز خروجی دریافت نشده";
  sheet.querySelector(".tsw-meta").textContent = `${state.status || "در انتظار اولین پایش"} | آخرین به‌روزرسانی: ${dateText}`;
  const symbols = sheet.querySelector(".tsw-symbols");
  while (symbols.firstChild) symbols.removeChild(symbols.firstChild);
  if (!rows.length) {
    const empty = document.createElement("div");
    empty.className = "tsw-empty";
    empty.textContent = "هنوز خروجی معتبری برای این فیلتر دریافت نشده است.";
    symbols.appendChild(empty);
  } else {
    for (const row of rows) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "tsw-symbol";
      item.textContent = row.name || row.insCode || "نماد";
      item.dataset.symbolName = row.name || "";
      item.dataset.insCode = row.insCode || "";
      item.title = `باز کردن صفحه ${row.name || "نماد"} در TSETMC`;
      symbols.appendChild(item);
    }
  }
  // Keep sheet order aligned with the selected filter order.
  const order = multiFilters.findIndex(item => item.id === filter.id);
  if (order >= 0) {
    const next = [...body.children].find(el => {
      const idx = multiFilters.findIndex(item => String(item.id) === el.dataset.filterId);
      return idx > order;
    });
    if (next) body.insertBefore(sheet, next);
  }
}
function prepareMultiDashboard(filters) {
  const root = ensureMultiDashboard();
  const body = root.querySelector(".tsw-body");
  const keep = new Set(filters.map(f => String(f.id)));
  [...body.children].forEach(el => { if (!keep.has(el.dataset.filterId)) el.remove(); });
  filters.forEach(filter => renderMultiSheet(filter));
}

function sendSnapshotFor(filter, snapshot) {
  if (!snapshot.valid) return;
  renderMultiSheet(filter, snapshot);
  chrome.runtime.sendMessage({
    type: "WATCHLIST_SNAPSHOT",
    filterId: filter.id,
    filterName: filter.name,
    valid: true,
    rows: snapshot.rows,
    emptyConfirmed: snapshot.emptyConfirmed === true,
    observedAt: Date.now()
  }).catch(() => {});
}
async function waitForStableSnapshot(timeout = 18000) {
  // TSETMC refreshes the watchlist asynchronously after a filter is selected.
  // Wait before reading, then require repeated identical valid snapshots.
  await sleep(2200);
  const startedAt = Date.now();
  let lastSignature = null;
  let stableSince = 0;
  let stableCount = 0;
  let lastReason = "خروجی دیده‌بان هنوز آماده نیست.";
  let lastValid = null;
  while (Date.now() - startedAt < timeout) {
    const snapshot = extractSnapshot();
    if (snapshot.valid) {
      const signature = (snapshot.rows || []).map(row =>
        String(row.insCode || normalizeSymbolText(row.name))
      ).sort().join("\u001f");
      if (signature === lastSignature) {
        stableCount++;
      } else {
        lastSignature = signature;
        stableSince = Date.now();
        stableCount = 1;
      }
      lastValid = snapshot;
      if (stableCount >= 2 && Date.now() - stableSince >= 1000) return snapshot;
    } else {
      lastReason = snapshot.reason || lastReason;
      lastSignature = null;
      stableSince = 0;
      stableCount = 0;
    }
    await sleep(650);
  }
  // A valid visible watchlist is useful even if TSETMC keeps changing the DOM
  // and the same signature never survives the stability window. Do not discard
  // the latest real rows and replace them with an editor-timeout error.
  if (lastValid) return {
    ...lastValid,
    valid: true,
    reason: lastValid.reason + "؛ خروجی معتبر در پایان مهلت دریافت شد (پایداری کامل صفحه تأیید نشد)"
  };
  return { valid: false, rows: [], reason: lastReason };
}
async function runMultiCycle() {
  if (!multiRunning || multiBusy || !multiFilters.length) return;
  multiBusy = true;
  try {
    // Apply each enabled filter in sequence, then publish the stable TSETMC
    // snapshot to its sheet. A form timeout after a successful submit must not
    // discard a result that is already visible in the watchlist.
    for (const filter of [...multiFilters]) {
      if (!multiRunning) break;
      if (!multiFilters.some(item => item.id === filter.id)) continue;
      try {
        renderMultiSheet(filter, null, "در حال اجرای فیلتر و دریافت خروجی...");
        let executionError = null;
        try {
          const result = await executeFilter(filter.name, filter.code);
          if (!(result && result.ok)) {
            throw new Error((result && result.error) || "ثبت یا انتخاب فیلتر ناموفق بود");
          }
        } catch (error) {
          executionError = error;
        }

        if (executionError) {
          const message = executionError && executionError.message
            ? executionError.message : String(executionError);
          // A successful TSETMC registration can close the editor before the
          // automation's final wait completes. Trust the visible watchlist and
          // attempt snapshot recovery for every execution error.
          renderMultiSheet(filter, null, "در حال خواندن خروجی واقعی دیده‌بان...");
          const recovered = await waitForStableSnapshot(25000);
          if (recovered.valid) {
            sendSnapshotFor(filter, recovered);
            renderMultiSheet(filter, null, "خروجی دیده‌بان دریافت و در پنل نمایش داده شد.");
            continue;
          }
          throw new Error(message + " | بازیابی خروجی: " + (recovered.reason || "خروجی معتبر پیدا نشد"));
        }

        renderMultiSheet(filter, null, "فیلتر اجرا شد؛ در انتظار به‌روزرسانی خروجی دیده‌بان...");
        const snapshot = await waitForStableSnapshot(18000);
        if (!snapshot.valid) throw new Error(snapshot.reason || "خروجی معتبر دیده‌بان دریافت نشد.");
        sendSnapshotFor(filter, snapshot);
      } catch (error) {
        const errorText = error && error.message ? error.message : "اجرای فیلتر ناموفق بود";
        renderMultiSheet(filter, null, errorText);
        chrome.runtime.sendMessage({
          type: "MONITOR_STATUS",
          filterId: filter.id,
          message: errorText
        }).catch(() => {});
      }
    }
  } finally {
    multiBusy = false;
    if (multiRunning) {
      clearTimeout(multiCycleTimer);
      // Avoid repeatedly reopening the filter editor. Polling still refreshes
      // all filters, but gives the previous TSETMC page time to settle.
      multiCycleTimer = setTimeout(runMultiCycle, 30000);
    }
  }
}
function startMulti(filters) {
  multiFilters = Array.isArray(filters) ? filters.filter(f => f && f.id && f.name && f.code) : [];
  multiRunning = multiFilters.length > 0;
  if (!multiRunning) return false;
  prepareMultiDashboard(multiFilters);
  if (timer) clearInterval(timer);
  timer = null;
  clearTimeout(multiCycleTimer);
  for (const filter of multiFilters) chrome.runtime.sendMessage({
    type: "MONITOR_STARTED", filterId: filter.id
  }).catch(() => {});
  runMultiCycle();
  return true;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if ((msg && msg.type) === "START_MULTI_MONITOR") {
    const ok = startMulti(msg.filters);
    sendResponse({ ok, count: multiFilters.length });
    return true;
  }
  if ((msg && msg.type) === "ADD_MULTI_FILTER") {
    const f = msg.filter;
    if (!(f && f.id) || !(f && f.name) || !(f && f.code)) {
      sendResponse({ ok: false, error: "اطلاعات فیلتر ناقص است." });
      return true;
    }
    multiFilters = multiFilters.filter(item => item.id !== f.id);
    multiFilters.push(f);
    prepareMultiDashboard(multiFilters);
    if (!multiRunning) startMulti(multiFilters);
    sendResponse({ ok: true, count: multiFilters.length });
    return true;
  }
  if ((msg && msg.type) === "REMOVE_MULTI_FILTER") {
    multiFilters = multiFilters.filter(item => item.id !== msg.filterId);
    const removedSheet = multiDashboard ? multiDashboard.querySelector(`[data-filter-id="${CSS.escape(String(msg.filterId))}"]`) : null;
    if (removedSheet) removedSheet.remove();
    chrome.runtime.sendMessage({ type: "MONITOR_STOPPED", filterId: msg.filterId }).catch(() => {});
    if (!multiFilters.length) {
      multiRunning = false;
      clearTimeout(multiCycleTimer);
      multiCycleTimer = null;
    }
    sendResponse({ ok: true, count: multiFilters.length });
    return true;
  }
  if ((msg && msg.type) === "STOP_MULTI_MONITOR") {
    multiRunning = false;
    for (const filter of multiFilters) chrome.runtime.sendMessage({
      type: "MONITOR_STOPPED", filterId: filter.id
    }).catch(() => {});
    multiFilters = [];
    clearTimeout(multiCycleTimer);
    multiCycleTimer = null;
    if (multiDashboard) multiDashboard.remove();
    multiDashboard = null;
    multiSheetState.clear();
    sendResponse({ ok: true });
    return true;
  }
  if ((msg && msg.type) === "EXECUTE_FILTER") {
    executeFilter(msg.filterName, msg.code)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if ((msg && msg.type) === "START_MONITOR") {
    start(msg);
    sendResponse({ ok: true, state: lastScanState });
    return true;
  }
  if ((msg && msg.type) === "STOP_MONITOR") {
    multiRunning = false; multiFilters = []; clearTimeout(multiCycleTimer);
    const stoppedId = (monitor && monitor.filterId);
    monitor = null;
    if (timer) clearInterval(timer);
    timer = null;
    if (stoppedId) chrome.runtime.sendMessage({ type: "MONITOR_STOPPED", filterId: stoppedId }).catch(() => {});
    sendResponse({ ok: true });
    return true;
  }
  if ((msg && msg.type) === "CAPTURE_NOW") {
    const snapshot = extractSnapshot();
    if (msg.filterId) monitor = { filterId: msg.filterId, filterName: msg.filterName };
    sendResponse({ ok: snapshot.valid, rows: snapshot.rows, emptyConfirmed: snapshot.emptyConfirmed === true, reason: snapshot.reason });
    return true;
  }
  if ((msg && msg.type) === "CHECK_NOW") {
    scan();
    sendResponse({ ok: true, state: lastScanState });
    return true;
  }
});
