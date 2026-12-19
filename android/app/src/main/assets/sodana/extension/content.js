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
    await sleep(350);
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
      editor = await waitFor(filterEditor, 700).catch(() => null);
      if (!editor) {
        await sleep(250);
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
const SODANA_DASHBOARD_LOGO = "data:image/webp;base64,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";
let multiDashboard = null;
const multiSheetState = new Map();

function ensureMultiDashboard() {
  if (multiDashboard && multiDashboard.isConnected) return multiDashboard;
  const old = document.getElementById("tsw-multi-dashboard");
  if (old) old.remove();
  const root = document.createElement("section");
  root.id = "tsw-multi-dashboard";
  root.dir = "rtl";
  // Match the iPhone monitor: activate vertical layout synchronously before rendering.
  // Do not wait for chrome.storage, because a fresh install may not have a settings key.
  root.classList.add("tsw-layout-vertical");
  root.innerHTML = `
    <style>
      #tsw-multi-dashboard{position:fixed;z-index:2147483647;left:12px;bottom:12px;width:80vw;height:80vh;min-width:260px;min-height:180px;max-width:calc(100vw - 24px);max-height:90vh;resize:none;overflow:hidden;background:#252525;color:#F0F0F0;border:1px solid #C5A65A;border-radius:13px;box-shadow:0 6px 26px #000b,0 0 0 1px #8e753b;font:13px Tahoma,Arial,sans-serif;display:flex;flex-direction:column}
      #tsw-multi-dashboard *{box-sizing:border-box}
      #tsw-multi-dashboard .tsw-head{position:relative;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px;background:linear-gradient(110deg,#171717,#353535);color:#E4C56D;font-weight:bold;flex:0 0 auto;cursor:grab;user-select:none;touch-action:none;border-bottom:1px solid #C5A65A}
      #tsw-multi-dashboard .tsw-head:active{cursor:grabbing}
      #tsw-multi-dashboard .tsw-brand{display:flex;flex:0 0 auto;flex-direction:column;align-items:center;justify-content:center;line-height:1;gap:2px;color:#E2C46E}
      #tsw-multi-dashboard .tsw-brand img{display:block;width:124px;max-width:100%;height:40px;object-fit:contain}
      #tsw-multi-dashboard .tsw-brand small{font-size:7px;letter-spacing:.1px;white-space:nowrap;direction:ltr;color:#E2C46E}
      #tsw-multi-dashboard .tsw-head-title{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:block;padding:5px 12px;background:#353535;color:#fff;border:2px solid #D6B65C;border-radius:7px;box-shadow:0 1px 3px #0008;font-size:12px;line-height:1.2;white-space:nowrap;text-align:center;pointer-events:none}
      #tsw-multi-dashboard .tsw-head-actions{display:flex;align-items:center;gap:4px;flex:0 0 auto}
      #tsw-multi-dashboard .tsw-head button{cursor:pointer;touch-action:auto;color:#F4E7C2;background:#3b3423;border:1px solid #B99B50;border-radius:6px;padding:4px 7px;font:11px Tahoma,Arial,sans-serif;white-space:nowrap}
      #tsw-multi-dashboard .tsw-head button[aria-pressed="true"]{background:#D6B65C;color:#211d12;border-color:#F0D47D}
      #tsw-multi-dashboard .tsw-tools{position:absolute;z-index:50;left:12px;top:58px;min-width:190px;padding:9px;display:none;grid-template-columns:1fr 1fr;gap:7px;background:#171717;border:2px solid #D6B65C;border-radius:10px;box-shadow:0 5px 20px #000c}
      #tsw-multi-dashboard .tsw-tools.tsw-tools-open{display:grid}
      #tsw-multi-dashboard .tsw-tools button{min-height:36px;padding:7px 8px;background:#353535;border:1px solid #B99B50;border-radius:7px;color:#F4E7C2;font:12px Tahoma,Arial,sans-serif}
      #tsw-multi-dashboard .tsw-tools button:active{background:#D6B65C;color:#211d12}
      #tsw-multi-dashboard .tsw-tools-hint{grid-column:1/-1;color:#D8CBA9;font-size:10px;text-align:center;padding-top:2px}
      #tsw-multi-dashboard .tsw-body{overflow-y:auto;overflow-x:hidden;padding:8px;display:flex;flex-direction:column;gap:10px;min-height:0;background:#252525}
      #tsw-multi-dashboard.tsw-layout-vertical .tsw-results{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))!important;width:100%;grid-auto-flow:row;align-content:start;align-items:stretch;column-gap:10px;row-gap:0;margin:0;min-width:0}
      #tsw-multi-dashboard.tsw-layout-horizontal .tsw-results{display:flex;flex-direction:column;gap:7px;min-width:0}
      #tsw-multi-dashboard.tsw-layout-vertical .tsw-sheet.tsw-no-output{display:none!important}
      #tsw-multi-dashboard .tsw-sheet{background:#353535;border:1px solid #B99B50;border-radius:10px;overflow:visible;flex:0 0 auto;min-width:0;color:#F0F0F0;box-shadow:0 2px 8px #0006}
      #tsw-multi-dashboard.tsw-layout-horizontal .tsw-sheet{width:100%;display:flex;flex-direction:row;direction:rtl;align-items:stretch}
      #tsw-multi-dashboard .tsw-sheet-head{padding:7px 10px 6px;display:flex;align-items:center;justify-content:center;gap:8px;font-weight:bold;line-height:1.5;background:linear-gradient(100deg,#252525,#3b3423);border-bottom:1px solid #9E8547}
      #tsw-multi-dashboard .tsw-name{display:flex;align-items:center;justify-content:center;overflow:hidden;text-overflow:ellipsis;white-space:normal;color:#E4C56D;text-align:center;font-size:13px;font-weight:bold;line-height:1.5;flex:1;min-width:0}
      #tsw-multi-dashboard .tsw-count{display:block;color:#E8D6A0;font-size:11px;white-space:nowrap}
      #tsw-multi-dashboard .tsw-meta{padding:5px 10px;color:#D8CBA9;font-size:10px;line-height:1.6;border-bottom:1px solid #8f773d;overflow-wrap:anywhere}
      #tsw-multi-dashboard.tsw-layout-horizontal .tsw-sheet-head{flex:0 0 30%;max-width:38%;padding:7px 10px;display:flex;flex-direction:column;align-items:center;justify-content:center;border-bottom:0;border-left:2px solid #D5B45D}
      #tsw-multi-dashboard.tsw-layout-horizontal .tsw-meta{display:none}
      #tsw-multi-dashboard .tsw-symbols{padding:8px 10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));align-items:stretch;gap:7px;min-height:34px;height:auto;flex:1;min-width:0}
      #tsw-multi-dashboard.tsw-layout-horizontal .tsw-symbols{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-start;gap:7px}
      #tsw-multi-dashboard .tsw-symbol{display:flex;width:auto;min-width:0;min-height:38px;padding:7px 6px;align-items:center;justify-content:center;text-align:center;white-space:normal;overflow-wrap:anywhere;background:#242424;border:1px solid #D5B45D;border-radius:11px;font-family:Tahoma,Arial,sans-serif;font-size:13px;line-height:1.5;font-weight:800;color:#E8D6A0;cursor:pointer;box-sizing:border-box}
      #tsw-multi-dashboard.tsw-layout-horizontal .tsw-symbol{flex:0 0 auto;width:max-content;min-width:64px;max-width:180px;white-space:nowrap;overflow-wrap:normal}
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
      #tsw-multi-dashboard.tsw-fullscreen{position:fixed!important;inset:0!important;left:0!important;top:0!important;right:0!important;bottom:0!important;width:100vw!important;height:100vh!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;border-radius:0!important;transform:none!important;resize:none!important}
      #tsw-multi-dashboard.tsw-fullscreen .tsw-body{flex:1 1 auto;min-height:0}
      #tsw-multi-dashboard.tsw-fullscreen .tsw-resize-handle{display:none!important}
      #tsw-multi-dashboard.tsw-minimized .tsw-body,#tsw-multi-dashboard.tsw-minimized .tsw-resize-handle{display:none!important}
      #tsw-multi-dashboard.tsw-minimized .tsw-head{min-height:42px;border-radius:10px 10px 0 0}
      @media(max-width:520px){#tsw-multi-dashboard .tsw-head-title{display:none}}
    </style>
    <div class="tsw-head"><div class="tsw-brand"><img alt="SODANA" src="${SODANA_DASHBOARD_LOGO}"><small>STOCK MARKET MONITOR</small></div><span class="tsw-head-title">خروجی زنده پایش فیلترها</span><div class="tsw-head-actions"><button type="button" data-action="mode-vertical" aria-pressed="true">عمودی</button><button type="button" data-action="mode-horizontal" aria-pressed="false">افقی</button><button type="button" data-action="export-excel" title="دریافت خروجی اکسل">اکسل</button><button type="button" data-action="collapse" title="کمینه‌سازی">−</button><button type="button" data-action="close" title="بستن">×</button></div></div>
    <div class="tsw-tools" role="group" aria-label="ابزارهای پنل شناور">
      <button type="button" data-action="mode-vertical">نمایش عمودی</button>
      <button type="button" data-action="mode-horizontal">نمایش افقی</button>
      <button type="button" data-action="export-excel">خروجی اکسل</button>
      <button type="button" data-action="fullscreen">تمام صفحه</button>
      <button type="button" data-action="collapse">کمینه‌سازی پنل</button>
      <button type="button" data-action="close">پنهان‌کردن پنل</button>
      <button type="button" data-action="stop-monitor">توقف پایش</button>
      <div class="tsw-tools-hint">برای بستن این کادر، بیرون آن را لمس کن.</div>
    </div>
    <div class="tsw-body"><div class="tsw-results"></div></div>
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
  const tools = root.querySelector(".tsw-tools");
  const openTools = () => tools.classList.add("tsw-tools-open");
  const closeTools = () => tools.classList.remove("tsw-tools-open");

  // A press-and-hold anywhere on the panel reveals its toolbar, including
  // the draggable title bar. Movement cancels the gesture so dragging remains
  // independent; actual controls keep their normal click behavior.
  let longPressTimer = null;
  let longPressOrigin = null;
  const cancelLongPress = () => {
    if (longPressTimer !== null) clearTimeout(longPressTimer);
    longPressTimer = null;
    longPressOrigin = null;
  };
  root.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary) return;
    if (event.target.closest(".tsw-tools,.tsw-head-actions button,.tsw-symbol,.tsw-resize-handle,button,a,input,textarea")) return;
    cancelLongPress();
    longPressOrigin = { x: event.clientX, y: event.clientY };
    longPressTimer = setTimeout(() => {
      openTools();
      longPressTimer = null;
    }, 550);
  }, true);
  root.addEventListener("pointermove", event => {
    if (!longPressOrigin) return;
    if (Math.hypot(event.clientX - longPressOrigin.x, event.clientY - longPressOrigin.y) > 10) {
      cancelLongPress();
    }
  }, true);
  ["pointerup", "pointercancel", "lostpointercapture"].forEach(type =>
    root.addEventListener(type, cancelLongPress, true)
  );
  root.querySelector(".tsw-body").addEventListener("pointerup", event => {
    if (event.target.closest(".tsw-symbol,.tsw-sheet-head,button,a,input")) return;
    openTools();
  });
  document.addEventListener("pointerup", event => {
    if (!root.isConnected || !tools.classList.contains("tsw-tools-open")) return;
    if (root.contains(event.target)) return;
    closeTools();
  }, true);
  root.addEventListener("click", event => {
    const action = event.target ? event.target.getAttribute("data-action") : null;
    if (action) closeTools();
    if (action === "fullscreen") {
      const enabled = root.classList.toggle("tsw-fullscreen");
      const fullscreenButtons = root.querySelectorAll('[data-action="fullscreen"]');
      fullscreenButtons.forEach(button => { button.textContent = enabled ? "بازگشت" : "تمام صفحه"; });
      if (enabled) {
        root.classList.remove("tsw-minimized", "tsw-collapsed");
        root.style.left = "0"; root.style.top = "0"; root.style.right = "0"; root.style.bottom = "0";
        root.style.width = "100vw"; root.style.height = "100vh";
      } else {
        root.style.left = "12px"; root.style.top = "auto"; root.style.right = "auto"; root.style.bottom = "12px";
        root.style.width = "80vw"; root.style.height = "80vh";
        try {
          const savedSize = JSON.parse(localStorage.getItem("tsw-multi-dashboard-size") || "null");
          if (savedSize && Number.isFinite(savedSize.width) && Number.isFinite(savedSize.height)) {
            root.style.width = Math.max(260, Math.round(savedSize.width)) + "px";
            root.style.height = Math.max(180, Math.round(savedSize.height)) + "px";
            if (Number.isFinite(savedSize.left) && Number.isFinite(savedSize.top)) {
              root.style.left = Math.max(0, Math.round(savedSize.left)) + "px";
              root.style.top = Math.max(0, Math.round(savedSize.top)) + "px";
              root.style.bottom = "auto";
            }
          }
        } catch (_) {}
      }
    }
    if (action === "collapse") root.classList.toggle("tsw-collapsed");
    if (action === "close") root.style.display = "none";
    if (action === "export-excel") exportMultiDashboardToExcel();
    if (action === "stop-monitor" && window.SodanaAndroid && SodanaAndroid.stopMonitoring) SodanaAndroid.stopMonitoring();
    if (action === "mode-vertical" || action === "mode-horizontal") {
      const mode = action === "mode-horizontal" ? "horizontal" : "vertical";
      root.classList.toggle("tsw-layout-horizontal", mode === "horizontal");
      root.classList.toggle("tsw-layout-vertical", mode === "vertical");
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
  chrome.storage.local.get("settings").then(({settings} = {}) => {
    settings = settings || {};
    const mode = settings.dashboardDisplayMode === "horizontal" ? "horizontal" : "vertical";
    root.classList.toggle("tsw-layout-horizontal", mode === "horizontal");
    root.classList.toggle("tsw-layout-vertical", mode === "vertical");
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
  const body = root.querySelector(".tsw-results");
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
    state.emptyConfirmed = snapshot.emptyConfirmed === true;
    state.updatedAt = Date.now();
    state.status = state.emptyConfirmed ? "پایش شد؛ نتیجه خالی تأیید شده" : "آخرین خروجی معتبر";
    multiSheetState.set(String(filter.id), state);
  }
  if (statusText) state.status = statusText;
  multiSheetState.set(String(filter.id), state);
  const rows = state.rows || [];
  // Keep the card visible while awaiting its first result; hide only after an empty result is explicitly confirmed.
  sheet.classList.toggle("tsw-no-output", state.emptyConfirmed === true);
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
  const body = root.querySelector(".tsw-results");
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
async function waitForStableSnapshot(timeout = 2500) {
  // TSETMC refreshes the watchlist asynchronously after a filter is selected.
  // Wait before reading, then require repeated identical valid snapshots.
  await sleep(180);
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
      if (stableCount >= 2 && Date.now() - stableSince >= 200) return snapshot;
    } else {
      lastReason = snapshot.reason || lastReason;
      lastSignature = null;
      stableSince = 0;
      stableCount = 0;
    }
    await sleep(100);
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
  const cycleStartedAt = Date.now();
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
          const recovered = await waitForStableSnapshot(3000);
          if (recovered.valid) {
            sendSnapshotFor(filter, recovered);
            renderMultiSheet(filter, null, "خروجی دیده‌بان دریافت و در پنل نمایش داده شد.");
            continue;
          }
          throw new Error(message + " | بازیابی خروجی: " + (recovered.reason || "خروجی معتبر پیدا نشد"));
        }

        renderMultiSheet(filter, null, "فیلتر اجرا شد؛ در انتظار به‌روزرسانی خروجی دیده‌بان...");
        const snapshot = await waitForStableSnapshot(2500);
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
      // Schedule the next cycle against a 10-second start-to-start target,
      // rather than waiting an additional 30 seconds after all filters finish.
      const elapsed = Date.now() - cycleStartedAt;
      multiCycleTimer = setTimeout(runMultiCycle, Math.max(0, 7000 - elapsed));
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
// Android keep pending filter cards visible; hide only confirmed-empty results; fixed two-column layout 1.5.1; build marker; final version metadata trigger
