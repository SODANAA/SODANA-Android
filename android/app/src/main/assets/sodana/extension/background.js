let creatingOffscreen;
async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (contexts.length) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["AUDIO_PLAYBACK"],
      justification: "پخش هشدار ورود و خروج نمادها"
    }).finally(() => creatingOffscreen = null);
  }
  await creatingOffscreen;
}
async function playSound() {
  await ensureOffscreen();
  const result = await chrome.runtime.sendMessage({ type: "PLAY_ALERT" });
  if ((result && result.ok) === false) throw new Error(result.error || "پخش صدا ناموفق بود");
  return result;
}
async function openInstrument(target) {
  // TSETMC instInfo requires the instrument's unique numeric InsCode.
  const insCode = String((target && target.insCode) || "").trim();
  const url = /^\d{8,25}$/.test(insCode)
    ? `https://www.tsetmc.com/instInfo/${insCode}`
    : `https://www.tsetmc.com/`;
  const tabs = await chrome.tabs.query({
    url: ["*://old.tsetmc.com/*", "*://www.tsetmc.com/*", "*://tsetmc.com/*"]
  });
  const { filterTabs = {} } = await chrome.storage.local.get("filterTabs");
  const monitoredIds = new Set(Object.values(filterTabs));
  // Never navigate a tab that is currently running a filter monitor.
  const existing = tabs.find(tab => tab.id !== undefined && !monitoredIds.has(tab.id));
  if (existing) {
    await chrome.tabs.update(existing.id, { url, active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url, active: true });
  }
}
chrome.notifications.onClicked.addListener(async notificationId => {
  const { notificationTargets = {} } = await chrome.storage.local.get("notificationTargets");
  const target = notificationTargets[notificationId];
  if (!target) return;
  try {
    // Monitoring snapshots intentionally avoid network lookups for every row.
    // Resolve a missing InsCode only when the user actually opens the alert.
    if (!/^\d{8,25}$/.test(String(target.insCode || '').trim()) && target.symbol) {
      target.insCode = await lookupInstrumentCode(target.symbol) || '';
    }
    await openInstrument(target);
  } finally {
    delete notificationTargets[notificationId];
    await chrome.storage.local.set({ notificationTargets });
    chrome.notifications.clear(notificationId);
  }
});
chrome.notifications.onClosed.addListener(async notificationId => {
  const { notificationTargets = {} } = await chrome.storage.local.get("notificationTargets");
  if (notificationTargets[notificationId]) {
    delete notificationTargets[notificationId];
    await chrome.storage.local.set({ notificationTargets });
  }
});
async function createSymbolNotification(filter, event, symbol, at, settings) {
  const insCode = String((symbol && symbol.insCode) || "").trim();
  const symbolName = String((symbol && symbol.name) || "").trim();
  if (!symbolName) return;
  const isEntry = event === "ENTER";
  const action = isEntry ? "🟢 ورود به فیلتر" : "🔴 خروج از فیلتر";
  const notificationId = `tsw-${filter.id}-${event}-${normalizeSymbol(symbolName)}`.slice(0, 240);
  const { notificationTargets = {} } = await chrome.storage.local.get("notificationTargets");
  notificationTargets[notificationId] = {
    insCode,
    symbol: symbolName,
    filterName: filter.name,
    event
  };
  await chrome.storage.local.set({ notificationTargets });
  await new Promise(resolve => {
    chrome.notifications.create(notificationId, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icon.png"),
      title: `${action} — ${filter.name}`,
      message: `نماد: ${symbolName} ↗`,
      contextMessage: "برای باز کردن صفحه نماد کلیک کنید",
      priority: 2,
      requireInteraction: false,
      // Visual notification is paired with the extension's own sound below.
      silent: true
    }, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        delete notificationTargets[notificationId];
        chrome.storage.local.set({ notificationTargets });
        reject(new Error(`ساخت اعلان نماد ${symbolName} ناموفق بود: ${error.message}`));
      } else {
        resolve();
      }
    });
  });
}
async function alertEvent(filter, event, symbols, at) {
  const validSymbols = symbols.filter(symbol => (symbol && symbol.name));
  if (!validSymbols.length) return;
  const { settings = {} } = await chrome.storage.local.get("settings");
  const failures = [];
  if (settings.desktop !== false) {
    for (const symbol of validSymbols) {
      try { await createSymbolNotification(filter, event, symbol, at, settings); }
      catch (error) { failures.push(error); }
    }
  }
  if (settings.sound !== false) {
    try { await playSound(); }
    catch (error) { failures.push(error); }
  }
  // If either enabled channel failed, leave the snapshot uncommitted so the next
  // valid polling cycle retries the event instead of silently losing the alert.
  if (failures.length) throw new Error(failures.map(error => error.message || String(error)).join(" | "));
}

// Resolve symbols that TSETMC renders without a clickable InsCode in the row DOM.
// The two user-verified links are kept as deterministic aliases; all other symbols
// are looked up against TSETMC's instrument-search endpoint.
let symbolBankPromise;
const loadSymbolBank = async () => {
  if (!symbolBankPromise) symbolBankPromise = (async () => {
    const stored = await chrome.storage.local.get("symbolBank");
    if (stored.symbolBank && Object.keys(stored.symbolBank).length) return stored.symbolBank;
    try {
      const response = await fetch(chrome.runtime.getURL("symbols.json"));
      const bank = await response.json();
      await chrome.storage.local.set({ symbolBank: bank });
      return bank;
    } catch (_) { return {}; }
  })();
  return symbolBankPromise;
};
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if ((msg && msg.type) === "TEST_SOUND") {
    playSound().then(() => sendResponse && sendResponse({ ok: true })).catch(error => sendResponse && sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if ((msg && msg.type) === "TEST_NOTIFICATION") {
    chrome.notifications.create(`tsw-test-${Date.now()}`, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icon.png"),
      title: "آزمایش هشدار تصویری",
      message: "اگر این پیام را می‌بینی، اعلان تصویری افزونه کار می‌کند.",
      priority: 2,
      requireInteraction: true
    }, notificationId => {
      const error = chrome.runtime.lastError;
      sendResponse && sendResponse(error ? { ok: false, error: error.message } : { ok: true, id: notificationId });
    });
    return true;
  }
  if ((msg && msg.type) === "OPEN_SYMBOL") {
    (async () => {
      const symbolName = normalizeSymbol((msg.symbol && msg.symbol.name));
      let insCode = String((msg.symbol && msg.symbol.insCode) || "").trim();
      if (!/^\d{8,25}$/.test(insCode) && symbolName) {
        try { insCode = await lookupInstrumentCode(symbolName) || ""; } catch (_) {}
      }
      const url = /^\d{8,25}$/.test(insCode)
        ? `https://www.tsetmc.com/instInfo/${insCode}`
        : `https://www.tsetmc.com/`;
      await chrome.tabs.create({ url, active: true });
    })().catch(error => console.warn("Could not open TSETMC symbol", error));
    return;
  }
  if ((msg && msg.type) === "SYMBOL_BANK_UPDATED") symbolBankPromise = null;
  if ((msg && msg.type) === "MONITOR_STARTED" && msg.filterId) {
    chrome.alarms.create(monitorAlarmName(msg.filterId), { periodInMinutes: 0.5 });
    sendResponse && sendResponse({ ok: true });
  }
  if ((msg && msg.type) === "MONITOR_STOPPED" && msg.filterId) {
    chrome.alarms.clear(monitorAlarmName(msg.filterId));
    sendResponse && sendResponse({ ok: true });
  }
});
const normalizeSymbol = value => String(value || "").normalize("NFKC")
  .replace(/[\u200c\u200d\u200e\u200f\uFEFF]/g, "")
  .replace(/[\u064B-\u065F\u0670ـ]/g, "")
  .replace(/[يى]/g, "ی").replace(/ك/g, "ک")
  .replace(/\s+/g, " ").trim();
const instrumentSearchCache = new Map();
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const API_ERROR_CACHE_TTL_MS = 60 * 1000;

async function searchInstrumentApi(name) {
  const encoded = encodeURIComponent(name);
  const endpoints = [
    `https://cdn.tsetmc.com/api/Instrument/GetInstrumentSearch/${encoded}`,
    `https://cdn10.tsetmc.com/api/Instrument/GetInstrumentSearch/${encoded}`
  ];
  let lastError;
  for (const url of endpoints) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      let response;
      try {
        response = await fetch(url, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
          headers: { "Accept": "application/json, text/plain, */*" }
        });
      } finally {
        clearTimeout(timeout);
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (!Array.isArray((payload && payload.instrumentSearch))) throw new Error("Invalid TSETMC search response");
      return payload.instrumentSearch;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("TSETMC instrument search unavailable");
}

async function lookupInstrumentCode(symbolName) {
  const name = normalizeSymbol(symbolName);
  if (!name) return null;
  const bank = await loadSymbolBank();
  const bankCode = bank[name];
  if (bankCode && /^\d{8,25}$/.test(String(bankCode))) return String(bankCode);

  const memoryEntry = instrumentSearchCache.get(name);
  if (memoryEntry) {
    const ttl = memoryEntry.error ? API_ERROR_CACHE_TTL_MS : (memoryEntry.code ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS);
    if (Date.now() - memoryEntry.at < ttl) return memoryEntry.code;
  }

  const stored = await chrome.storage.local.get("instrumentCodeCache");
  const persistentCache = stored.instrumentCodeCache || {};
  const cached = persistentCache[name];
  if (cached && typeof cached === "object") {
    const ttl = cached.error ? API_ERROR_CACHE_TTL_MS : (cached.code ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS);
    if (Date.now() - Number(cached.at || 0) < ttl) {
      instrumentSearchCache.set(name, cached);
      return cached.code || null;
    }
  }
  // Refresh legacy string entries and expired/negative entries.

  let results;
  try {
    results = await searchInstrumentApi(name);
  } catch (error) {
    // Do not hammer both TSETMC endpoints every 10 seconds during an outage.
    // Symbol-name based monitoring continues; only the detail link waits for retry.
    const failed = { code: null, error: true, at: Date.now() };
    instrumentSearchCache.set(name, failed);
    persistentCache[name] = failed;
    await chrome.storage.local.set({ instrumentCodeCache: persistentCache });
    return null;
  }
  const exact = results.filter(item => normalizeSymbol((item && item.lVal18AFC)) === name);
  // Some TSETMC responses may expose the short ticker only in lVal30; accept
  // that fallback only when there is no exact lVal18AFC match.
  const fullNameExact = exact.length ? [] : results.filter(item => normalizeSymbol((item && item.lVal30)) === name);
  const candidates = exact.length ? exact : fullNameExact;
  const codes = [...new Set(candidates.map(item => String((item && item.insCode) || "").trim())
    .filter(code => /^\d{8,25}$/.test(code)))];
  // Never choose a fuzzy result or one of several distinct InsCodes.
  const code = codes.length === 1 ? codes[0] : null;
  const entry = { code, at: Date.now() };
  instrumentSearchCache.set(name, entry);
  persistentCache[name] = entry;
  await chrome.storage.local.set({ instrumentCodeCache: persistentCache });
  return code;
}

function resolveMonitoringRows(rows) {
  // Event detection depends on stable ticker names, not InsCode. Do not block
  // the serial snapshot queue on up to two remote API requests per symbol.
  // Missing InsCodes are resolved lazily if the user clicks a notification.
  const unique = new Map();
  for (const row of rows || []) {
    const originalName = String((row && row.name) || '').trim();
    const key = normalizeSymbol(originalName);
    if (!key) continue;
    const insCode = String((row && row.insCode) || '').trim();
    const item = {
      key,
      name: originalName,
      insCode: /^\d{8,25}$/.test(insCode) ? insCode : ''
    };
    const previous = unique.get(key);
    if (!previous || (!previous.insCode && item.insCode)) unique.set(key, item);
  }
  return [...unique.values()];
}

async function resolveSnapshotRows(rows) {
  const bank = await loadSymbolBank();
  const output = new Array(rows.length);
  let cursor = 0;
  const worker = async () => {
    while (true) {
      const index = cursor++;
      if (index >= rows.length) return;
      const row = rows[index];
      const name = normalizeSymbol((row && row.name));
      if (!name) continue;
      let insCode = String((row && row.insCode) || "").trim();
      if (!/^\d{8,25}$/.test(insCode)) insCode = String(bank[name] || "");
      if (!/^\d{8,25}$/.test(insCode)) {
        try { insCode = await lookupInstrumentCode(name) || ""; }
        catch (_) { insCode = ""; }
      }
      output[index] = { key: name, insCode: /^\d{8,25}$/.test(insCode) ? insCode : "", name };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, worker));
  // A ticker can appear in multiple DOM rows (or with Arabic/Persian spelling
  // variants). Keep one stable row per normalized symbol to prevent duplicate alerts.
  const unique = new Map();
  for (const row of output.filter(Boolean)) {
    const previous = unique.get(row.key);
    if (!previous || (!previous.insCode && row.insCode)) unique.set(row.key, row);
  }
  return [...unique.values()];
}

// Snapshot state machine:
// - Entries are emitted on the first valid snapshot that contains the symbol.
// - Exits are tracked independently per symbol and confirmed only after repeated
//   valid snapshots. A reappearing symbol cancels its pending exit.
// - Large sudden drops require four identical snapshots over at least 30 seconds.
// - Unresolved exits remain in the baseline, so new entries can still be reported
//   immediately while an unrelated exit is being verified.
let snapshotQueue = Promise.resolve();
const EXIT_CONFIRM_COUNT = 3;
const EXIT_CONFIRM_MS = 18000;
const EXIT_GAP_RESET_MS = 35000;
// Multi-filter cycles can take longer than 35s, and live results naturally change.
// Warm up from two valid scans within this window; identical symbol sets are not required.
const BASELINE_WARMUP_MAX_GAP_MS = 120000;
const LARGE_DROP_MIN_MISSING = 3;
const LARGE_DROP_RATIO = 0.5;
const LARGE_DROP_CONFIRM_COUNT = 4;
const LARGE_DROP_CONFIRM_MS = 30000;

function rowMap(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const name = String((row && row.name) || '').trim();
    const key = normalizeSymbol(name);
    if (!key) continue;
    const previous = map.get(key);
    const insCode = String((row && row.insCode) || '').trim();
    if (!previous || (!previous.insCode && insCode)) {
      map.set(key, { key, name, insCode: /^\d{8,25}$/.test(insCode) ? insCode : '' });
    }
  }
  return map;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if ((msg && msg.type) === "RESOLVE_EXPORT_ROWS") {
    // Reuse the same exact-match InsCode resolver used by live monitoring.
    // Rows without a unique verified code are returned without a hyperlink.
    resolveSnapshotRows(Array.isArray(msg.rows) ? msg.rows : [])
      .then(rows => sendResponse({ ok: true, rows }))
      .catch(error => sendResponse({ ok: false, error: (error && error.message) || String(error), rows: [] }));
    return true;
  }
  if ((msg && msg.type) !== "WATCHLIST_SNAPSHOT") return;
  // Keep the MV3 service worker alive until the complete snapshot pipeline
  // (storage, symbol resolution, event detection and alerts) has finished.
  // Returning no async response here allowed Chrome to suspend the worker
  // while a snapshot was still being processed, so changes were recorded late
  // or their sound/desktop alerts were never delivered.
  snapshotQueue = snapshotQueue.then(async () => {
    if (msg.valid !== true || !Array.isArray(msg.rows)) return;
    const { filters = [], history = [] } = await chrome.storage.local.get(["filters", "history"]);
    const filter = filters.find(item => item.id === msg.filterId);
    if (!filter) return;

    const now = Number(msg.observedAt) || Date.now();
    const storageKey = `seenRows_${filter.id}`;
    const pendingKey = `pendingExits_${filter.id}`;
    const lastScanKey = `lastScan_${filter.id}`;
    const signatureKey = `lastSnapshotSignature_${filter.id}`;
    const baselineCandidateKey = `baselineCandidate_${filter.id}`;
    const rebaselineKey = `rebaselinePending_${filter.id}`;
    const previous = await chrome.storage.local.get([storageKey, pendingKey, lastScanKey, signatureKey, baselineCandidateKey, rebaselineKey]);
    const hadBaseline = Array.isArray(previous[storageKey]);
    const oldMap = rowMap(previous[storageKey] || []);
    const rawRows = msg.rows.filter(row => (row && row.name));

    // Empty is a real snapshot only when the page explicitly confirms no results.
    if (!rawRows.length && msg.emptyConfirmed !== true) return;
    // Keep monitoring lightweight: resolving InsCode via TSETMC search for
    // dozens of text-only rows can stall the serial queue for several minutes.
    const resolvedRows = resolveMonitoringRows(rawRows);
    if (rawRows.length && !resolvedRows.length) return;
    const currentMap = rowMap(resolvedRows);
    const signature = [...currentMap.keys()].sort().join("\u001f");
    const lastValidScanAt = Number(previous[lastScanKey] || 0);
    const staleBaseline = hadBaseline && lastValidScanAt > 0 && now - lastValidScanAt > 180000;

    // On the very first valid scan, alert every symbol already present and
    // immediately establish the baseline. Later scans compare against this set,
    // so only genuine entries/exits produce alerts. Recovery after a stale scan
    // still uses the two-scan warm-up to avoid false exit/entry bursts.
    if (!hadBaseline) {
      const initialSymbols = [...currentMap.values()];
      if (initialSymbols.length && filter.alertEnabled !== false) {
        await alertEvent(filter, "ENTER", initialSymbols, now);
      }
      const initialHistory = initialSymbols.map(row => ({
        ...row,
        filterId: filter.id,
        filterName: filter.name,
        event: "ENTER",
        eventAt: now
      }));
      await chrome.storage.local.set({
        [storageKey]: initialSymbols,
        [`seen_${filter.id}`]: [...currentMap.keys()],
        [lastScanKey]: now,
        [signatureKey]: signature,
        [pendingKey]: {},
        ...(initialHistory.length ? { history: [...history, ...initialHistory].slice(-1000) } : {})
      });
      await chrome.storage.local.remove([baselineCandidateKey, rebaselineKey]);
      return;
    }

    // Recovery after a stale baseline / explicit rebaseline still waits for two
    // valid scans. This is intentionally separate from the first-ever scan above.
    if (staleBaseline || previous[rebaselineKey] === true) {
      const candidate = previous[baselineCandidateKey];
      const continuous = candidate &&
        now - Number(candidate.lastAt || 0) <= BASELINE_WARMUP_MAX_GAP_MS;
      const count = continuous ? Number(candidate.count || 0) + 1 : 1;
      if (count < 2) {
        await chrome.storage.local.set({
          [baselineCandidateKey]: { signature, count, lastAt: now },
          [rebaselineKey]: true,
          [lastScanKey]: now,
          [signatureKey]: signature
        });
        return;
      }
      await chrome.storage.local.set({
        [storageKey]: [...currentMap.values()],
        [`seen_${filter.id}`]: [...currentMap.keys()],
        [lastScanKey]: now,
        [signatureKey]: signature
      });
      await chrome.storage.local.remove([pendingKey, baselineCandidateKey, rebaselineKey]);
      return;
    }

    const oldKeys = new Set(oldMap.keys());
    const currentKeys = new Set(currentMap.keys());
    const entered = [...currentMap.values()].filter(row => !oldKeys.has(row.key));
    const missing = [...oldMap.values()].filter(row => !currentKeys.has(row.key));
    const priorPending = previous[pendingKey] && typeof previous[pendingKey] === 'object'
      ? previous[pendingKey] : {};
    const nextPending = {};
    const confirmedExits = [];

    const isLargeDrop = missing.length >= LARGE_DROP_MIN_MISSING &&
      oldMap.size > 0 && missing.length / oldMap.size >= LARGE_DROP_RATIO;
    const previousSignature = String(previous[signatureKey] || '');
    const sameLargeDropSnapshot = isLargeDrop && signature === previousSignature;

    for (const row of missing) {
      const oldPending = priorPending[row.key];
      const gapOk = oldPending && now - Number(oldPending.lastAt || 0) <= EXIT_GAP_RESET_MS;
      const sameSignature = oldPending && oldPending.signature === signature;
      const count = gapOk ? Number(oldPending.count || 0) + 1 : 1;
      const firstAt = gapOk ? Number(oldPending.firstAt || now) : now;
      const largeCount = gapOk && sameSignature ? Number(oldPending.largeCount || 0) + 1 : 1;
      const largeFirstAt = gapOk && sameSignature ? Number(oldPending.largeFirstAt || now) : now;
      const pending = {
        ...row,
        count,
        firstAt,
        lastAt: now,
        signature,
        largeCount,
        largeFirstAt
      };

      const normalConfirmed = count >= EXIT_CONFIRM_COUNT && now - firstAt >= EXIT_CONFIRM_MS;
      const largeDropConfirmed = !isLargeDrop || (
        sameLargeDropSnapshot && largeCount >= LARGE_DROP_CONFIRM_COUNT &&
        now - largeFirstAt >= LARGE_DROP_CONFIRM_MS
      );
      if (normalConfirmed && largeDropConfirmed) confirmedExits.push(row);
      else nextPending[row.key] = pending;
    }
    // A symbol present again is intentionally omitted from nextPending, cancelling
    // its candidate exit without generating either an EXIT or a duplicate ENTER.

    // Keep unconfirmed missing symbols in the baseline; this lets independent
    // entries be committed immediately without losing the pending exit candidate.
    const retained = new Map(currentMap);
    for (const row of missing) {
      if (nextPending[row.key]) retained.set(row.key, oldMap.get(row.key));
    }

    const entries = [
      ...entered.map(row => ({ ...row, filterId: filter.id, filterName: filter.name, event: "ENTER", eventAt: now })),
      ...confirmedExits.map(row => ({ ...row, filterId: filter.id, filterName: filter.name, event: "EXIT", eventAt: now }))
    ];
    const stateToSave = {
      [storageKey]: [...retained.values()],
      [`seen_${filter.id}`]: [...currentKeys],
      [lastScanKey]: now,
      [signatureKey]: signature,
      [pendingKey]: nextPending
    };
    if (entries.length && filter.alertEnabled !== false) {
      // Deliver alerts before committing the new baseline. If delivery fails,
      // the unchanged baseline lets the next valid scan retry the same event.
      if (entered.length) await alertEvent(filter, "ENTER", entered, now);
      if (confirmedExits.length) await alertEvent(filter, "EXIT", confirmedExits, now);
    }
    if (entries.length) stateToSave.history = [...history, ...entries].slice(-1000);
    await chrome.storage.local.set(stateToSave);
  }).then(() => {
    try { sendResponse && sendResponse({ ok: true }); } catch (_) {}
  }).catch(error => {
    // Keep the queue alive after an individual malformed snapshot/storage error.
    console.warn("TSETMC snapshot processing failed", error);
    try { sendResponse && sendResponse({ ok: false, error: (error && error.message) || String(error) }); } catch (_) {}
  });
  return true;
});
// A 30-second alarm asks the content script to scan even when Chrome throttles
// timers in an inactive tab. The normal in-page poll remains every 10 seconds.
const monitorAlarmName = filterId => `tsetmc-monitor-${filterId}`;
chrome.alarms.onAlarm.addListener(async alarm => {
  if (!(alarm && alarm.name && alarm.name.startsWith("tsetmc-monitor-"))) return;
  const filterId = alarm.name.slice("tsetmc-monitor-".length);
  const { filterTabs = {} } = await chrome.storage.local.get("filterTabs");
  const tabId = filterTabs[filterId];
  if (tabId === undefined) {
    await chrome.alarms.clear(alarm.name);
    return;
  }
  try { await chrome.tabs.sendMessage(tabId, { type: "CHECK_NOW" }); }
  catch (_) { /* tab is reloaded/closed; normal popup recovery handles it */ }
});

chrome.tabs.onRemoved.addListener(async tabId => {
  const { filterTabs = {} } = await chrome.storage.local.get("filterTabs");
  let changed = false;
  for (const [filterId, savedTabId] of Object.entries(filterTabs)) {
    if (savedTabId === tabId) {
      delete filterTabs[filterId];
      await chrome.alarms.clear(monitorAlarmName(filterId));
      changed = true;
    }
  }
  if (changed) await chrome.storage.local.set({ filterTabs });
});
