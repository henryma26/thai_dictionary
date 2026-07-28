const DB_NAME = "thai-pocket-dictionary";
const DB_VERSION = 1;
const ENTRY_STORE = "entries";
const META_STORE = "meta";
const MAX_RESULTS = 100;

const state = {
  entries: [],
  metadata: null,
  favorites: loadJson("thai-dictionary-favorites", []),
  recents: loadJson("thai-dictionary-recents", []),
  searchRemarks: loadJson("thai-dictionary-search-remarks", true),
  deferredInstallPrompt: null,
};

state.favorites = new Set(Array.isArray(state.favorites) ? state.favorites : []);
state.recents = Array.isArray(state.recents) ? state.recents : [];

const elements = {
  searchInput: document.querySelector("#searchInput"),
  clearSearch: document.querySelector("#clearSearch"),
  results: document.querySelector("#results"),
  resultMeta: document.querySelector("#resultMeta"),
  emptyLibrary: document.querySelector("#emptyLibrary"),
  searchHint: document.querySelector("#searchHint"),
  recentSection: document.querySelector("#recentSection"),
  recentChips: document.querySelector("#recentChips"),
  clearRecent: document.querySelector("#clearRecent"),
  favoriteResults: document.querySelector("#favoriteResults"),
  emptyFavorites: document.querySelector("#emptyFavorites"),
  csvInput: document.querySelector("#csvInput"),
  wordCount: document.querySelector("#wordCount"),
  sourceName: document.querySelector("#sourceName"),
  lastUpdated: document.querySelector("#lastUpdated"),
  searchRemarks: document.querySelector("#searchRemarks"),
  networkStatus: document.querySelector("#networkStatus"),
  installButton: document.querySelector("#installButton"),
  toast: document.querySelector("#toast"),
  importDialog: document.querySelector("#importDialog"),
  dialogIcon: document.querySelector("#dialogIcon"),
  dialogTitle: document.querySelector("#dialogTitle"),
  dialogMessage: document.querySelector("#dialogMessage"),
  dialogClose: document.querySelector("#dialogClose"),
};

let dbPromise;
let toastTimer;

function loadJson(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function openDatabase() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(ENTRY_STORE)) {
          db.createObjectStore(ENTRY_STORE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: "key" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return dbPromise;
}

async function loadLibrary() {
  const db = await openDatabase();
  const transaction = db.transaction([ENTRY_STORE, META_STORE], "readonly");
  const entriesRequest = transaction.objectStore(ENTRY_STORE).getAll();
  const metadataRequest = transaction.objectStore(META_STORE).get("library");

  const [entries, metadata] = await Promise.all([
    requestResult(entriesRequest),
    requestResult(metadataRequest),
    transactionComplete(transaction),
  ]);

  state.entries = entries;
  state.metadata = metadata ?? null;
}

async function replaceLibrary(entries, filename) {
  const db = await openDatabase();
  const transaction = db.transaction([ENTRY_STORE, META_STORE], "readwrite");
  const entryStore = transaction.objectStore(ENTRY_STORE);
  const metaStore = transaction.objectStore(META_STORE);
  const metadata = {
    key: "library",
    filename,
    updatedAt: new Date().toISOString(),
    count: entries.length,
  };

  entryStore.clear();
  entries.forEach((entry) => entryStore.put(entry));
  metaStore.put(metadata);
  await transactionComplete(transaction);

  state.entries = entries;
  state.metadata = metadata;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionComplete(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function normalize(value) {
  return String(value ?? "")
    .normalize("NFC")
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeHeader(value) {
  return normalize(value).replace(/\s/g, "");
}

function stableId(title, meaning) {
  const input = `${normalize(title)}\u241f${normalize(meaning)}`;
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `word-${(hash >>> 0).toString(36)}`;
}

function parseCsv(text) {
  const source = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (character === '"') {
      if (inQuotes && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (character === "," && !inQuotes) {
      row.push(field);
      field = "";
    } else if ((character === "\n" || character === "\r") && !inQuotes) {
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && source[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (inQuotes) throw new Error("CSV 內有未關閉的雙引號。");
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  return rows;
}

function entriesFromCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("CSV 沒有可匯入的詞彙。");

  const headers = rows[0].map(normalizeHeader);
  const titleAliases = ["標題", "泰文", "thai", "thaitext"];
  const meaningAliases = ["中文/英文意思", "英文/中文意思", "英文/中文", "中文/英文", "translation", "meaning"];
  const remarkAliases = ["remark", "remarks", "備註", "註解"];
  const findColumn = (aliases) => headers.findIndex((header) => aliases.includes(header));
  const titleIndex = findColumn(titleAliases);
  const meaningIndex = findColumn(meaningAliases);
  const remarkIndex = findColumn(remarkAliases);

  if (titleIndex < 0 || meaningIndex < 0) {
    throw new Error("找不到「標題」及「中文/英文意思」欄位。");
  }

  let skipped = 0;
  const entries = new Map();

  rows.slice(1).forEach((row) => {
    const title = (row[titleIndex] ?? "").trim().normalize("NFC");
    const meaning = (row[meaningIndex] ?? "").trim().normalize("NFC");
    const remark = remarkIndex >= 0 ? (row[remarkIndex] ?? "").trim().normalize("NFC") : "";

    if (!title || !meaning) {
      skipped += 1;
      return;
    }

    const id = stableId(title, meaning);
    if (entries.has(id)) skipped += 1;
    entries.set(id, {
      id,
      title,
      meaning,
      remark,
      searchTitle: normalize(title),
      searchMeaning: normalize(meaning),
      searchRemark: normalize(remark),
    });
  });

  if (entries.size === 0) throw new Error("沒有找到同時包含泰文及翻譯的資料列。");
  return { entries: [...entries.values()], skipped };
}

function searchEntries(query) {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return [];

  const terms = normalizedQuery.split(" ");
  return state.entries
    .map((entry) => ({ entry, score: scoreEntry(entry, normalizedQuery, terms) }))
    .filter(({ score }) => Number.isFinite(score))
    .sort((a, b) => a.score - b.score || a.entry.title.localeCompare(b.entry.title, "th"))
    .slice(0, MAX_RESULTS)
    .map(({ entry }) => entry);
}

function scoreEntry(entry, query, terms) {
  const fields = [entry.searchTitle, entry.searchMeaning];
  if (state.searchRemarks) fields.push(entry.searchRemark);
  const combined = fields.join(" ");

  if (!terms.every((term) => combined.includes(term))) return Number.POSITIVE_INFINITY;
  if (entry.searchTitle === query) return 0;
  if (entry.searchMeaning === query) return 5;
  if (entry.searchTitle.startsWith(query)) return 10;
  if (entry.searchMeaning.startsWith(query)) return 20;
  if (entry.searchTitle.includes(query)) return 30 + entry.searchTitle.indexOf(query);
  if (entry.searchMeaning.includes(query)) return 50 + entry.searchMeaning.indexOf(query);
  if (state.searchRemarks && entry.searchRemark.includes(query)) return 80 + entry.searchRemark.indexOf(query);

  return 100 + terms.reduce((total, term) => total + combined.indexOf(term), 0);
}

function renderSearch() {
  const query = elements.searchInput.value;
  const hasLibrary = state.entries.length > 0;
  elements.clearSearch.hidden = !query;
  elements.emptyLibrary.hidden = hasLibrary;
  elements.searchHint.hidden = !hasLibrary || Boolean(query);
  elements.results.replaceChildren();

  if (!hasLibrary) {
    elements.resultMeta.textContent = "";
    elements.recentSection.hidden = true;
    return;
  }

  renderRecents();
  if (!query) {
    elements.resultMeta.textContent = "";
    return;
  }

  const matches = searchEntries(query);
  elements.resultMeta.textContent =
    matches.length === MAX_RESULTS ? `顯示首 ${MAX_RESULTS} 個結果` : `找到 ${matches.length} 個結果`;

  if (matches.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state compact";
    const title = document.createElement("h2");
    title.textContent = "找不到相關詞彙";
    const message = document.createElement("p");
    message.textContent = "可以縮短關鍵字，或確認詞庫是否已更新。";
    empty.append(title, message);
    elements.results.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  matches.forEach((entry) => fragment.append(createWordCard(entry)));
  elements.results.append(fragment);
}

function createWordCard(entry) {
  const card = document.createElement("article");
  card.className = "word-card";

  const title = document.createElement("h3");
  title.className = "thai-word";
  title.lang = "th";
  title.textContent = entry.title;

  const meanings = document.createElement("div");
  meanings.className = "meaning-list";
  const parts = entry.meaning.split(/\s+\/\s+/).filter(Boolean);
  (parts.length > 1 ? parts : [entry.meaning]).forEach((part) => {
    const row = document.createElement("div");
    row.className = "meaning-row";
    const label = document.createElement("span");
    label.className = "meaning-label";
    label.textContent = languageLabel(part);
    const value = document.createElement("span");
    value.textContent = part;
    row.append(label, value);
    meanings.append(row);
  });

  const favorite = document.createElement("button");
  const isSaved = state.favorites.has(entry.id);
  favorite.className = `favorite-button${isSaved ? " saved" : ""}`;
  favorite.type = "button";
  favorite.textContent = isSaved ? "★" : "☆";
  favorite.setAttribute("aria-label", isSaved ? "取消收藏" : "加入收藏");
  favorite.addEventListener("click", () => toggleFavorite(entry.id));

  card.append(title, meanings, favorite);
  if (entry.remark) {
    const remark = document.createElement("p");
    remark.className = "remark";
    remark.textContent = `備註：${entry.remark}`;
    card.append(remark);
  }
  return card;
}

function languageLabel(value) {
  if (/[\u3400-\u9fff]/u.test(value)) return "中";
  if (/[\u0e00-\u0e7f]/u.test(value)) return "ไทย";
  return "EN";
}

function toggleFavorite(id) {
  if (state.favorites.has(id)) {
    state.favorites.delete(id);
    showToast("已取消收藏");
  } else {
    state.favorites.add(id);
    showToast("已加入收藏");
  }
  saveJson("thai-dictionary-favorites", [...state.favorites]);
  renderSearch();
  renderFavorites();
}

function renderFavorites() {
  const favorites = state.entries.filter((entry) => state.favorites.has(entry.id));
  elements.favoriteResults.replaceChildren();
  elements.emptyFavorites.hidden = favorites.length > 0;
  const fragment = document.createDocumentFragment();
  favorites.forEach((entry) => fragment.append(createWordCard(entry)));
  elements.favoriteResults.append(fragment);
}

function addRecent(query) {
  const value = query.trim();
  if (!value) return;
  state.recents = [value, ...state.recents.filter((item) => normalize(item) !== normalize(value))].slice(0, 8);
  saveJson("thai-dictionary-recents", state.recents);
  renderRecents();
}

function renderRecents() {
  elements.recentSection.hidden = Boolean(elements.searchInput.value) || state.recents.length === 0;
  elements.recentChips.replaceChildren();
  state.recents.forEach((recent) => {
    const chip = document.createElement("button");
    chip.className = "chip";
    chip.type = "button";
    chip.textContent = recent;
    chip.addEventListener("click", () => {
      elements.searchInput.value = recent;
      renderSearch();
    });
    elements.recentChips.append(chip);
  });
}

function updateLibraryDetails() {
  elements.wordCount.textContent = String(state.entries.length);
  elements.sourceName.textContent = state.metadata?.filename ?? "尚未匯入";
  elements.lastUpdated.textContent = state.metadata?.updatedAt
    ? new Intl.DateTimeFormat("zh-HK", { dateStyle: "medium", timeStyle: "short" }).format(
        new Date(state.metadata.updatedAt),
      )
    : "—";
}

async function importCsv(file) {
  try {
    const text = await file.text();
    const parsed = entriesFromCsv(text);
    if (
      state.entries.length > 0 &&
      !window.confirm(`將以 ${parsed.entries.length} 個詞彙取代目前詞庫，是否繼續？`)
    ) {
      return;
    }

    await replaceLibrary(parsed.entries, file.name);
    updateLibraryDetails();
    renderSearch();
    renderFavorites();
    showDialog(
      "匯入完成",
      `已儲存 ${parsed.entries.length} 個詞彙。${
        parsed.skipped ? `另有 ${parsed.skipped} 行空白、資料不完整或重複，已略過。` : ""
      }`,
      true,
    );
  } catch (error) {
    showDialog("無法匯入", error instanceof Error ? error.message : "請確認 CSV 格式後再試。", false);
  } finally {
    elements.csvInput.value = "";
  }
}

function showDialog(title, message, success) {
  elements.dialogIcon.textContent = success ? "✓" : "!";
  elements.dialogTitle.textContent = title;
  elements.dialogMessage.textContent = message;
  if (typeof elements.importDialog.showModal === "function") {
    elements.importDialog.showModal();
  } else {
    window.alert(`${title}\n\n${message}`);
  }
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("visible");
  toastTimer = window.setTimeout(() => elements.toast.classList.remove("visible"), 1800);
}

function switchView(viewId) {
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === viewId));
  document.querySelectorAll(".nav-item").forEach((button) => {
    const active = button.dataset.view === viewId;
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  });
  if (viewId === "favoritesView") renderFavorites();
  if (viewId === "libraryView") updateLibraryDetails();
  if (viewId === "searchView") window.setTimeout(() => elements.searchInput.focus(), 50);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateNetworkStatus() {
  const online = navigator.onLine;
  elements.networkStatus.classList.toggle("offline", !online);
  elements.networkStatus.lastElementChild.textContent = online ? "可離線使用" : "離線模式";
}

function bindEvents() {
  elements.searchInput.addEventListener("input", renderSearch);
  elements.searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      addRecent(elements.searchInput.value);
      elements.searchInput.blur();
    }
  });
  elements.searchInput.addEventListener("change", () => addRecent(elements.searchInput.value));
  elements.clearSearch.addEventListener("click", () => {
    elements.searchInput.value = "";
    renderSearch();
    elements.searchInput.focus();
  });
  elements.clearRecent.addEventListener("click", () => {
    state.recents = [];
    saveJson("thai-dictionary-recents", state.recents);
    renderRecents();
  });
  document.querySelectorAll(".import-trigger").forEach((button) => {
    button.addEventListener("click", () => elements.csvInput.click());
  });
  elements.csvInput.addEventListener("change", () => {
    const [file] = elements.csvInput.files;
    if (file) importCsv(file);
  });
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });
  elements.searchRemarks.checked = Boolean(state.searchRemarks);
  elements.searchRemarks.addEventListener("change", () => {
    state.searchRemarks = elements.searchRemarks.checked;
    saveJson("thai-dictionary-search-remarks", state.searchRemarks);
    renderSearch();
  });
  elements.dialogClose.addEventListener("click", () => elements.importDialog.close());
  window.addEventListener("online", updateNetworkStatus);
  window.addEventListener("offline", updateNetworkStatus);
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    elements.installButton.hidden = false;
  });
  elements.installButton.addEventListener("click", async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    elements.installButton.hidden = true;
  });
}

async function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register("./sw.js");
    } catch {
      showToast("離線功能暫時未能啟用");
    }
  }
}

async function initialize() {
  bindEvents();
  updateNetworkStatus();
  await registerServiceWorker();
  try {
    await loadLibrary();
  } catch {
    showDialog("無法讀取詞庫", "瀏覽器未能開啟本機儲存空間，請確認沒有使用無痕模式。", false);
  }
  updateLibraryDetails();
  renderSearch();
  renderFavorites();
}

initialize();
