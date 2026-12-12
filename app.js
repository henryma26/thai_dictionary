const DB_NAME = "thai-pocket-dictionary";
const DB_VERSION = 3;
const ENTRY_STORE = "entries";
const META_STORE = "meta";
const AUDIO_STORE = "audioCache";
const SENTENCE_STORE = "savedSentences";
const MAX_RESULTS = 100;

const STORAGE_KEYS = {
  favorites: "thai-dictionary-favorites",
  favoriteMeta: "thai-dictionary-favorite-meta",
  recents: "thai-dictionary-recents",
  searchRemarks: "thai-dictionary-search-remarks",
  theme: "thai-dictionary-theme",
  tts: "thai-dictionary-tts",
  voices: "thai-dictionary-eleven-voices",
  deepseek: "thai-dictionary-deepseek",
  deepseekModels: "thai-dictionary-deepseek-models",
  translateHistory: "thai-dictionary-translate-history",
  deletedSentences: "thai-dictionary-deleted-sentences",
  sync: "thai-dictionary-gist-sync",
};

const SYNC_FILENAME = "thai-dictionary-sync.json";
const TOMBSTONE_TTL_MS = 180 * 24 * 60 * 60 * 1000;

const DEFAULT_TTS = {
  apiKey: "",
  voiceId: "",
  modelId: "eleven_v4",
  fallbackToSystem: true,
};

const DEFAULT_DEEPSEEK = {
  apiKey: "",
  modelId: "deepseek-flash",
  baseUrl: "https://api.deepseek.com",
};

const DEFAULT_SYNC = {
  token: "",
  gistId: "",
  autoSync: true,
  lastSyncedAt: null,
  apiBaseUrl: "",
};

const BUILTIN_DEEPSEEK_MODELS = [
  { id: "deepseek-flash", label: "DeepSeek Flash（推薦，快速省額度）" },
  { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro（更高理解質素）" },
];

const savedTts = loadJson(STORAGE_KEYS.tts, {});
const savedDeepseek = loadJson(STORAGE_KEYS.deepseek, {});
const savedSync = loadJson(STORAGE_KEYS.sync, {});
const savedFavorites = loadJson(STORAGE_KEYS.favorites, []);
const savedFavoriteMeta = loadJson(STORAGE_KEYS.favoriteMeta, {});
const savedRecents = loadJson(STORAGE_KEYS.recents, []);
const savedVoices = loadJson(STORAGE_KEYS.voices, []);
const savedDeepseekModels = loadJson(STORAGE_KEYS.deepseekModels, []);
const savedTranslateHistory = loadJson(STORAGE_KEYS.translateHistory, []);
const savedDeletedSentences = loadJson(STORAGE_KEYS.deletedSentences, {});

function initFavoriteMeta(favIds, meta) {
  const result = {};
  if (meta && typeof meta === "object") {
    Object.entries(meta).forEach(([id, entry]) => {
      if (entry && typeof entry === "object" && typeof entry.saved === "boolean") {
        result[id] = { saved: entry.saved, updatedAt: Number(entry.updatedAt) || 1 };
      }
    });
  }
  if (Array.isArray(favIds)) {
    favIds.forEach((id) => {
      if (typeof id === "string" && !result[id]) {
        result[id] = { saved: true, updatedAt: 1 };
      }
    });
  }
  return result;
}

const initialFavoriteMeta = initFavoriteMeta(savedFavorites, savedFavoriteMeta);

const state = {
  activeView: "searchView",
  entries: [],
  metadata: null,
  favorites: new Set(
    Object.entries(initialFavoriteMeta)
      .filter(([, entry]) => entry.saved)
      .map(([id]) => id),
  ),
  favoriteMeta: initialFavoriteMeta,
  recents: Array.isArray(savedRecents) ? savedRecents : [],
  searchRemarks: loadJson(STORAGE_KEYS.searchRemarks, true),
  theme: loadJson(STORAGE_KEYS.theme, "system"),
  tts: {
    ...DEFAULT_TTS,
    ...(savedTts && typeof savedTts === "object" ? savedTts : {}),
  },
  voices: Array.isArray(savedVoices) ? savedVoices : [],
  deepseek: {
    ...DEFAULT_DEEPSEEK,
    ...(savedDeepseek && typeof savedDeepseek === "object" ? savedDeepseek : {}),
  },
  deepseekModels: Array.isArray(savedDeepseekModels) ? savedDeepseekModels : [],
  sync: {
    ...DEFAULT_SYNC,
    ...(savedSync && typeof savedSync === "object" ? savedSync : {}),
  },
  deletedSentences:
    savedDeletedSentences && typeof savedDeletedSentences === "object" ? { ...savedDeletedSentences } : {},
  translateHistory: Array.isArray(savedTranslateHistory) ? savedTranslateHistory : [],
  savedSentences: [],
  savedSentenceIds: new Set(),
  translateSubpane: "run", // 'run' | 'saved'
  translateRegister: "spoken", // 'spoken' | 'formal'
  currentTranslation: null,
  cachedAudioKeys: new Set(),
  audioCacheCount: 0,
  audioCacheBytes: 0,
  deferredInstallPrompt: null,
  flashcards: {
    deckType: "favorites", // 'favorites' | 'all'
    mode: "read", // 'read' | 'listen'
    queue: [],
    currentIndex: 0,
    initialTotal: 0,
    flipped: false,
    knownIds: new Set(),
    againIds: new Set(),
    reviewingMissedOnly: false,
  },
};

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

  translateSetupBadge: document.querySelector("#translateSetupBadge"),
  translateSubTabRun: document.querySelector("#translateSubTabRun"),
  translateSubTabSaved: document.querySelector("#translateSubTabSaved"),
  savedSentencesCount: document.querySelector("#savedSentencesCount"),
  translateRunPane: document.querySelector("#translateRunPane"),
  translateSavedPane: document.querySelector("#translateSavedPane"),
  savedSyncBar: document.querySelector("#savedSyncBar"),
  savedSyncDot: document.querySelector("#savedSyncDot"),
  savedSyncStatusText: document.querySelector("#savedSyncStatusText"),
  savedSyncActionBtn: document.querySelector("#savedSyncActionBtn"),
  translateInput: document.querySelector("#translateInput"),
  clearTranslateBtn: document.querySelector("#clearTranslateBtn"),
  runTranslateBtn: document.querySelector("#runTranslateBtn"),
  translateLoading: document.querySelector("#translateLoading"),
  translateResultCard: document.querySelector("#translateResultCard"),
  registerSpokenBtn: document.querySelector("#registerSpokenBtn"),
  registerFormalBtn: document.querySelector("#registerFormalBtn"),
  saveSentenceBtn: document.querySelector("#saveSentenceBtn"),
  copyTranslateThaiBtn: document.querySelector("#copyTranslateThaiBtn"),
  translateRegisterDesc: document.querySelector("#translateRegisterDesc"),
  translateThaiOutputBtn: document.querySelector("#translateThaiOutputBtn"),
  translateThaiText: document.querySelector("#translateThaiText"),
  translateRomanization: document.querySelector("#translateRomanization"),
  translateCantoneseHint: document.querySelector("#translateCantoneseHint"),
  translatePlayBtn: document.querySelector("#translatePlayBtn"),
  translateSlowBtn: document.querySelector("#translateSlowBtn"),
  translateCompareBox: document.querySelector("#translateCompareBox"),
  translateCompareLabel: document.querySelector("#translateCompareLabel"),
  translateCompareSwitchBtn: document.querySelector("#translateCompareSwitchBtn"),
  translateComparePlayBtn: document.querySelector("#translateComparePlayBtn"),
  translateCompareTextBtn: document.querySelector("#translateCompareTextBtn"),
  translateNote: document.querySelector("#translateNote"),
  translateBreakdownSection: document.querySelector("#translateBreakdownSection"),
  translateBreakdownList: document.querySelector("#translateBreakdownList"),
  translateHistorySection: document.querySelector("#translateHistorySection"),
  translateHistoryList: document.querySelector("#translateHistoryList"),
  clearTranslateHistoryBtn: document.querySelector("#clearTranslateHistoryBtn"),
  savedSentenceSearchWrap: document.querySelector("#savedSentenceSearchWrap"),
  savedSentenceSearchInput: document.querySelector("#savedSentenceSearchInput"),
  clearSavedSentenceSearch: document.querySelector("#clearSavedSentenceSearch"),
  savedSentenceMeta: document.querySelector("#savedSentenceMeta"),
  savedSentenceList: document.querySelector("#savedSentenceList"),
  emptySavedSentences: document.querySelector("#emptySavedSentences"),
  emptySavedSentenceSearch: document.querySelector("#emptySavedSentenceSearch"),
  goToTranslateRunBtn: document.querySelector("#goToTranslateRunBtn"),

  favoriteCountBadge: document.querySelector("#favoriteCountBadge"),
  startFavoritesFlashcards: document.querySelector("#startFavoritesFlashcards"),
  favoriteSearchWrap: document.querySelector("#favoriteSearchWrap"),
  favoriteSearchInput: document.querySelector("#favoriteSearchInput"),
  clearFavoriteSearch: document.querySelector("#clearFavoriteSearch"),
  favoriteMeta: document.querySelector("#favoriteMeta"),
  favoriteResults: document.querySelector("#favoriteResults"),
  emptyFavorites: document.querySelector("#emptyFavorites"),
  emptyFavoriteSearch: document.querySelector("#emptyFavoriteSearch"),

  deckFavoritesBtn: document.querySelector("#deckFavoritesBtn"),
  deckFavoritesCount: document.querySelector("#deckFavoritesCount"),
  deckAllBtn: document.querySelector("#deckAllBtn"),
  deckAllCount: document.querySelector("#deckAllCount"),
  modeReadBtn: document.querySelector("#modeReadBtn"),
  modeListenBtn: document.querySelector("#modeListenBtn"),
  shuffleDeckBtn: document.querySelector("#shuffleDeckBtn"),
  resetDeckBtn: document.querySelector("#resetDeckBtn"),
  flashcardStage: document.querySelector("#flashcardStage"),
  fcCounter: document.querySelector("#fcCounter"),
  fcStats: document.querySelector("#fcStats"),
  fcProgressBar: document.querySelector("#fcProgressBar"),
  flashcardCard: document.querySelector("#flashcardCard"),
  fcModeBadge: document.querySelector("#fcModeBadge"),
  fcFavoriteBtn: document.querySelector("#fcFavoriteBtn"),
  fcFront: document.querySelector("#fcFront"),
  fcFrontThai: document.querySelector("#fcFrontThai"),
  fcListenPrompt: document.querySelector("#fcListenPrompt"),
  fcPlayBtn: document.querySelector("#fcPlayBtn"),
  fcSlowBtn: document.querySelector("#fcSlowBtn"),
  fcBack: document.querySelector("#fcBack"),
  fcBackThai: document.querySelector("#fcBackThai"),
  fcBackPlayBtn: document.querySelector("#fcBackPlayBtn"),
  fcBackSlowBtn: document.querySelector("#fcBackSlowBtn"),
  fcBackMeanings: document.querySelector("#fcBackMeanings"),
  fcBackRemark: document.querySelector("#fcBackRemark"),
  fcFlipAction: document.querySelector("#fcFlipAction"),
  fcRevealBtn: document.querySelector("#fcRevealBtn"),
  fcGradeActions: document.querySelector("#fcGradeActions"),
  fcAgainBtn: document.querySelector("#fcAgainBtn"),
  fcKnownBtn: document.querySelector("#fcKnownBtn"),
  flashcardSummary: document.querySelector("#flashcardSummary"),
  fcSummaryText: document.querySelector("#fcSummaryText"),
  fcReviewMissedBtn: document.querySelector("#fcReviewMissedBtn"),
  fcRestartBtn: document.querySelector("#fcRestartBtn"),
  emptyFlashcards: document.querySelector("#emptyFlashcards"),
  emptyFlashcardsTitle: document.querySelector("#emptyFlashcardsTitle"),
  emptyFlashcardsDesc: document.querySelector("#emptyFlashcardsDesc"),
  emptyFlashcardsAction: document.querySelector("#emptyFlashcardsAction"),

  csvInput: document.querySelector("#csvInput"),
  backupJsonInput: document.querySelector("#backupJsonInput"),
  wordCount: document.querySelector("#wordCount"),
  sourceName: document.querySelector("#sourceName"),
  lastUpdated: document.querySelector("#lastUpdated"),
  ttsStatusBadge: document.querySelector("#ttsStatusBadge"),
  elevenApiKey: document.querySelector("#elevenApiKey"),
  toggleApiKeyVisibility: document.querySelector("#toggleApiKeyVisibility"),
  elevenModel: document.querySelector("#elevenModel"),
  fetchVoicesBtn: document.querySelector("#fetchVoicesBtn"),
  elevenVoiceSelect: document.querySelector("#elevenVoiceSelect"),
  elevenVoiceId: document.querySelector("#elevenVoiceId"),
  saveTtsBtn: document.querySelector("#saveTtsBtn"),
  testTtsBtn: document.querySelector("#testTtsBtn"),
  audioCacheMeta: document.querySelector("#audioCacheMeta"),
  preloadFavoritesAudioBtn: document.querySelector("#preloadFavoritesAudioBtn"),
  clearAudioCacheBtn: document.querySelector("#clearAudioCacheBtn"),
  preloadProgressWrap: document.querySelector("#preloadProgressWrap"),
  preloadProgressText: document.querySelector("#preloadProgressText"),
  cancelPreloadBtn: document.querySelector("#cancelPreloadBtn"),
  ttsFallbackToggle: document.querySelector("#ttsFallbackToggle"),
  deepseekSettingsCard: document.querySelector("#deepseekSettingsCard"),
  deepseekStatusBadge: document.querySelector("#deepseekStatusBadge"),
  deepseekApiKey: document.querySelector("#deepseekApiKey"),
  toggleDeepseekKeyVisibility: document.querySelector("#toggleDeepseekKeyVisibility"),
  deepseekModel: document.querySelector("#deepseekModel"),
  deepseekBaseUrl: document.querySelector("#deepseekBaseUrl"),
  fetchDeepseekModelsBtn: document.querySelector("#fetchDeepseekModelsBtn"),
  saveDeepseekBtn: document.querySelector("#saveDeepseekBtn"),
  testDeepseekBtn: document.querySelector("#testDeepseekBtn"),
  syncSettingsCard: document.querySelector("#syncSettingsCard"),
  syncStatusBadge: document.querySelector("#syncStatusBadge"),
  syncGithubToken: document.querySelector("#syncGithubToken"),
  toggleSyncTokenVisibility: document.querySelector("#toggleSyncTokenVisibility"),
  syncGistId: document.querySelector("#syncGistId"),
  saveAndSyncBtn: document.querySelector("#saveAndSyncBtn"),
  syncNowBtn: document.querySelector("#syncNowBtn"),
  syncLastInfo: document.querySelector("#syncLastInfo"),
  syncAutoToggle: document.querySelector("#syncAutoToggle"),
  exportBackupBtn: document.querySelector("#exportBackupBtn"),
  importBackupBtn: document.querySelector("#importBackupBtn"),
  searchRemarks: document.querySelector("#searchRemarks"),
  themeButtons: document.querySelectorAll(".theme-btn"),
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
let searchDebounceTimer;
let activeAudio = null;
let activeAudioUrl = null;
let activeAudioAbort = null;
let activeButton = null;
let preloadAbortController = null;
let translateAbortController = null;
let syncDebounceTimer = null;
let isSyncing = false;
let pendingResync = false;

function loadJson(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    showToast("儲存設定失敗，可能裝置空間不足");
  }
}

/* ==================== IndexedDB ==================== */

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
        if (!db.objectStoreNames.contains(AUDIO_STORE)) {
          db.createObjectStore(AUDIO_STORE, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(SENTENCE_STORE)) {
          db.createObjectStore(SENTENCE_STORE, { keyPath: "id" });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onblocked = () => {
        dbPromise = null;
        reject(new Error("本機資料庫正被本網站其他分頁佔用，請關閉其他分頁並重新整理後再試。"));
      };
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
  }
  return dbPromise;
}

async function loadSavedSentences() {
  try {
    const db = await openDatabase();
    const transaction = db.transaction([SENTENCE_STORE], "readonly");
    const rows = await requestResult(transaction.objectStore(SENTENCE_STORE).getAll());
    await transactionComplete(transaction);

    const normalized = (rows || [])
      .map(normalizeTranslationRecord)
      .filter(Boolean)
      .sort((a, b) => (b.savedAt || b.createdAt || 0) - (a.savedAt || a.createdAt || 0));

    state.savedSentences = normalized;
    state.savedSentenceIds = new Set(normalized.map((item) => item.id));
  } catch {
    state.savedSentences = [];
    state.savedSentenceIds = new Set();
  }
}

async function putSavedSentence(record) {
  const normalized = normalizeTranslationRecord(record);
  if (!normalized) return;
  const toSave = { ...normalized, savedAt: Date.now() };

  const db = await openDatabase();
  const transaction = db.transaction([SENTENCE_STORE], "readwrite");
  transaction.objectStore(SENTENCE_STORE).put(toSave);
  await transactionComplete(transaction);

  if (state.deletedSentences[toSave.id]) {
    delete state.deletedSentences[toSave.id];
    saveJson(STORAGE_KEYS.deletedSentences, state.deletedSentences);
  }

  state.savedSentences = [toSave, ...state.savedSentences.filter((item) => item.id !== toSave.id)];
  state.savedSentenceIds.add(toSave.id);
}

async function deleteSavedSentence(id) {
  const db = await openDatabase();
  const transaction = db.transaction([SENTENCE_STORE], "readwrite");
  transaction.objectStore(SENTENCE_STORE).delete(id);
  await transactionComplete(transaction);

  state.deletedSentences[id] = Date.now();
  saveJson(STORAGE_KEYS.deletedSentences, state.deletedSentences);

  state.savedSentences = state.savedSentences.filter((item) => item.id !== id);
  state.savedSentenceIds.delete(id);
}

async function replaceSavedSentencesStore(records) {
  const normalized = (records || [])
    .map(normalizeTranslationRecord)
    .filter(Boolean)
    .sort((a, b) => (b.savedAt || b.createdAt || 0) - (a.savedAt || a.createdAt || 0));

  const db = await openDatabase();
  const transaction = db.transaction([SENTENCE_STORE], "readwrite");
  const store = transaction.objectStore(SENTENCE_STORE);
  store.clear();
  normalized.forEach((item) => store.put(item));
  await transactionComplete(transaction);

  state.savedSentences = normalized;
  state.savedSentenceIds = new Set(normalized.map((item) => item.id));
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

  state.entries = entries.map((entry) => ({
    ...entry,
    searchTitleNoTone: entry.searchTitleNoTone ?? stripThaiTones(entry.searchTitle ?? normalize(entry.title)),
  }));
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

async function refreshAudioCacheIndex() {
  try {
    const db = await openDatabase();
    const transaction = db.transaction([AUDIO_STORE], "readonly");
    const store = transaction.objectStore(AUDIO_STORE);
    const keys = new Set();
    let totalBytes = 0;

    await new Promise((resolve, reject) => {
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          keys.add(cursor.key);
          const record = cursor.value;
          totalBytes += record?.size || record?.blob?.size || 0;
          cursor.continue();
        } else {
          resolve();
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });

    state.cachedAudioKeys = keys;
    state.audioCacheCount = keys.size;
    state.audioCacheBytes = totalBytes;
  } catch {
    state.cachedAudioKeys = new Set();
    state.audioCacheCount = 0;
    state.audioCacheBytes = 0;
  }
  updateAudioCacheUI();
}

async function getCachedAudio(cacheKey) {
  const db = await openDatabase();
  const transaction = db.transaction([AUDIO_STORE], "readonly");
  const record = await requestResult(transaction.objectStore(AUDIO_STORE).get(cacheKey));
  await transactionComplete(transaction);
  return record?.blob ?? null;
}

async function putCachedAudio(cacheKey, text, voiceId, modelId, blob) {
  const db = await openDatabase();
  const transaction = db.transaction([AUDIO_STORE], "readwrite");
  const record = {
    key: cacheKey,
    text,
    voiceId,
    modelId,
    blob,
    size: blob.size,
    createdAt: Date.now(),
  };
  transaction.objectStore(AUDIO_STORE).put(record);
  await transactionComplete(transaction);

  if (!state.cachedAudioKeys.has(cacheKey)) {
    state.cachedAudioKeys.add(cacheKey);
    state.audioCacheCount += 1;
    state.audioCacheBytes += blob.size;
    updateAudioCacheUI();
    markCachedButtonsForText(text);
  }
}

async function clearAudioCacheStore() {
  const db = await openDatabase();
  const transaction = db.transaction([AUDIO_STORE], "readwrite");
  transaction.objectStore(AUDIO_STORE).clear();
  await transactionComplete(transaction);
  state.cachedAudioKeys = new Set();
  state.audioCacheCount = 0;
  state.audioCacheBytes = 0;
  updateAudioCacheUI();
  document.querySelectorAll(".speak-button.cached").forEach((btn) => btn.classList.remove("cached"));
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

/* ==================== Normalization & CSV ==================== */

function normalize(value) {
  return String(value ?? "")
    .normalize("NFC")
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function stripThaiTones(value) {
  return String(value ?? "").replace(/[\u0e47-\u0e4e]/g, "");
}

function normalizeHeader(value) {
  return normalize(value).replace(/[\s\u200B-\u200D\uFEFF]/g, "");
}

async function readCsvFileText(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // Check BOMs first (UTF-8 BOM, UTF-16LE/BE from Excel on Windows/macOS)
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder("utf-16le").decode(bytes.subarray(2));
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder("utf-16be").decode(bytes.subarray(2));
    }
  }

  // Try strict UTF-8 first
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    // Fallback for Hong Kong / Taiwan / Mainland / Thai Excel ANSI exports
    for (const encoding of ["big5", "gb18030", "windows-874"]) {
      try {
        return new TextDecoder(encoding, { fatal: true }).decode(buffer);
      } catch {
        // try next encoding
      }
    }
    return new TextDecoder("utf-8").decode(buffer);
  }
}

function cleanTtsText(value) {
  return String(value ?? "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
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

function detectCsvDelimiter(source) {
  const firstLine = source.split(/\r?\n/, 1)[0] || "";
  const countChar = (ch) => {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < firstLine.length; i += 1) {
      if (firstLine[i] === '"') inQuotes = !inQuotes;
      else if (firstLine[i] === ch && !inQuotes) count += 1;
    }
    return count;
  };
  const commaCount = countChar(",");
  const tabCount = countChar("\t");
  const semiCount = countChar(";");
  if (commaCount > 0) return ",";
  if (tabCount >= semiCount && tabCount > 0) return "\t";
  if (semiCount > 0) return ";";
  return ",";
}

function parseCsv(text) {
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  const delimiter = detectCsvDelimiter(source);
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
      } else if (inQuotes) {
        inQuotes = false;
      } else if (field === "") {
        inQuotes = true;
      } else {
        // Literal quote inside an unquoted field (e.g. 5" screen)
        field += '"';
      }
    } else if (character === delimiter && !inQuotes) {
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

  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  return rows;
}

function entriesFromCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("CSV 沒有可匯入的詞彙。");

  const rawHeaders = rows[0].map((h) => String(h ?? "").trim());
  const headers = rawHeaders.map(normalizeHeader);
  const titleAliases = ["標題", "泰文", "泰語", "詞彙", "單字", "名稱", "thai", "thaitext", "word", "title", "name"];
  const meaningAliases = [
    "中文/英文意思",
    "英文/中文意思",
    "英文/中文",
    "中文/英文",
    "中文意思",
    "英文意思",
    "中文",
    "意思",
    "翻譯",
    "解釋",
    "translation",
    "meaning",
    "english",
    "chinese",
  ];
  const remarkAliases = ["remark", "remarks", "備註", "備注", "註解", "筆記", "note", "notes"];
  const findColumn = (aliases) => headers.findIndex((header) => aliases.includes(header));
  const titleIndex = findColumn(titleAliases);
  const meaningIndex = findColumn(meaningAliases);
  const remarkIndex = findColumn(remarkAliases);

  if (titleIndex < 0 || meaningIndex < 0) {
    const preview = rawHeaders.filter(Boolean).slice(0, 6).join("、") || "（空白）";
    throw new Error(`找不到「標題／泰文」及「中文/英文意思」欄位。目前檔案偵測到的欄位：${preview}`);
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
    const searchTitle = normalize(title);
    if (entries.has(id)) skipped += 1;
    entries.set(id, {
      id,
      title,
      meaning,
      remark,
      searchTitle,
      searchTitleNoTone: stripThaiTones(searchTitle),
      searchMeaning: normalize(meaning),
      searchRemark: normalize(remark),
    });
  });

  if (entries.size === 0) throw new Error("沒有找到同時包含泰文及翻譯的資料列。");
  return { entries: [...entries.values()], skipped };
}

function migrateFavoritesForNewEntries(oldEntries, newEntries) {
  const newIdSet = new Set(newEntries.map((entry) => entry.id));
  const newByTitle = new Map();
  newEntries.forEach((entry) => {
    if (!newByTitle.has(entry.searchTitle)) {
      newByTitle.set(entry.searchTitle, entry.id);
    }
  });

  const oldById = new Map(oldEntries.map((entry) => [entry.id, entry]));
  const updatedFavorites = new Set();

  state.favorites.forEach((favId) => {
    if (newIdSet.has(favId)) {
      updatedFavorites.add(favId);
      return;
    }
    const oldEntry = oldById.get(favId);
    if (oldEntry) {
      const matchedId = newByTitle.get(oldEntry.searchTitle);
      if (matchedId) {
        updatedFavorites.add(matchedId);
        return;
      }
    }
    // Keep unmatched IDs in case user temporarily loads a different CSV
    updatedFavorites.add(favId);
  });

  state.favorites = updatedFavorites;
  saveJson(STORAGE_KEYS.favorites, [...state.favorites]);
}

/* ==================== ElevenLabs AI TTS & Fallback ==================== */

function isTtsConfigured() {
  return Boolean(state.tts.apiKey.trim() && state.tts.voiceId.trim());
}

function getAudioCacheKey(text) {
  const cleaned = cleanTtsText(text);
  const model = state.tts.modelId || DEFAULT_TTS.modelId;
  const voice = state.tts.voiceId.trim();
  return `${model}|${voice}|${cleaned}`;
}

function hasCachedAudioForText(text) {
  if (!state.tts.voiceId.trim()) return false;
  return state.cachedAudioKeys.has(getAudioCacheKey(text));
}

function markCachedButtonsForText(text) {
  const cleaned = cleanTtsText(text);
  document.querySelectorAll(".speak-button").forEach((btn) => {
    if (btn.dataset.ttsText === cleaned) {
      btn.classList.add("cached");
      btn.title = "播放發音（已離線快取）";
    }
  });
}

function stopCurrentPlayback() {
  if (activeAudioAbort) {
    activeAudioAbort.abort();
    activeAudioAbort = null;
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.onended = null;
    activeAudio.onerror = null;
    activeAudio = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  if (activeButton) {
    activeButton.classList.remove("loading", "playing");
    activeButton = null;
  }
}

async function fetchElevenLabsAudio(text, signal) {
  const apiKey = state.tts.apiKey.trim();
  const voiceId = state.tts.voiceId.trim();
  const modelId = state.tts.modelId || DEFAULT_TTS.modelId;

  const payload = {
    text,
    model_id: modelId,
  };
  if (modelId !== "eleven_multilingual_v2") {
    payload.language_code = "th";
  }

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    let detail = "";
    try {
      const errorData = await response.json();
      detail = errorData?.detail?.message || errorData?.detail || "";
    } catch {
      // ignore json parse failure
    }
    if (response.status === 401) {
      throw new Error("ElevenLabs API Key 無效或未授權 Text-to-Speech");
    }
    if (response.status === 402 || response.status === 429) {
      throw new Error("ElevenLabs 額度不足或請求過快");
    }
    if (response.status === 404 || response.status === 422) {
      throw new Error(detail || "Voice ID 或模型設定無效");
    }
    throw new Error(detail || `ElevenLabs 連線錯誤 (${response.status})`);
  }

  return response.blob();
}

function playBlobAudio(blob, rate, triggerBtn) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = "auto";
    audio.src = objectUrl;
    audio.playbackRate = rate;
    if ("preservesPitch" in audio) audio.preservesPitch = true;
    if ("webkitPreservesPitch" in audio) audio.webkitPreservesPitch = true;
    if ("mozPreservesPitch" in audio) audio.mozPreservesPitch = true;

    activeAudio = audio;
    activeAudioUrl = objectUrl;

    const cleanup = () => {
      if (activeAudio === audio) activeAudio = null;
      if (activeAudioUrl === objectUrl) {
        URL.revokeObjectURL(objectUrl);
        activeAudioUrl = null;
      }
      if (triggerBtn) {
        triggerBtn.classList.remove("loading", "playing");
        if (activeButton === triggerBtn) activeButton = null;
      }
    };

    audio.addEventListener("loadedmetadata", () => {
      audio.playbackRate = rate;
    });

    audio.onended = () => {
      cleanup();
      resolve();
    };

    audio.onerror = () => {
      cleanup();
      reject(new Error("音訊播放失敗"));
    };

    if (triggerBtn) {
      triggerBtn.classList.remove("loading");
      triggerBtn.classList.add("playing");
    }

    audio.play().catch((err) => {
      cleanup();
      reject(err);
    });
  });
}

function speakWithSystemTts(text, rate, triggerBtn) {
  if (!("speechSynthesis" in window)) {
    showToast("此瀏覽器不支援系統語音");
    return false;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "th-TH";
  utterance.rate = rate;

  const voices = window.speechSynthesis.getVoices();
  const thaiVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("th"));
  if (thaiVoice) utterance.voice = thaiVoice;

  if (triggerBtn) {
    activeButton = triggerBtn;
    triggerBtn.classList.remove("loading");
    triggerBtn.classList.add("playing");
  }

  utterance.onend = () => {
    if (triggerBtn) {
      triggerBtn.classList.remove("playing");
      if (activeButton === triggerBtn) activeButton = null;
    }
  };
  utterance.onerror = () => {
    if (triggerBtn) {
      triggerBtn.classList.remove("playing");
      if (activeButton === triggerBtn) activeButton = null;
    }
  };

  window.speechSynthesis.speak(utterance);
  return true;
}

async function speakThai(rawText, { rate = 1.0, triggerBtn = null } = {}) {
  const text = cleanTtsText(rawText);
  if (!text) return;

  stopCurrentPlayback();

  if (triggerBtn) {
    activeButton = triggerBtn;
    triggerBtn.classList.add("loading");
  }

  // 1. Check ElevenLabs IndexedDB cache first (works offline too!)
  if (state.tts.voiceId.trim()) {
    const cacheKey = getAudioCacheKey(text);
    try {
      const cachedBlob = await getCachedAudio(cacheKey);
      if (cachedBlob) {
        await playBlobAudio(cachedBlob, rate, triggerBtn);
        return;
      }
    } catch {
      // Proceed to network or fallback
    }
  }

  // 2. If ElevenLabs is configured and online, fetch & cache in IndexedDB
  if (isTtsConfigured() && navigator.onLine) {
    const controller = new AbortController();
    activeAudioAbort = controller;
    const cacheKey = getAudioCacheKey(text);

    try {
      const blob = await fetchElevenLabsAudio(text, controller.signal);
      if (controller.signal.aborted) return;
      activeAudioAbort = null;

      // Store in IndexedDB for instant future & offline replay
      putCachedAudio(cacheKey, text, state.tts.voiceId.trim(), state.tts.modelId, blob).catch(() => {});
      await playBlobAudio(blob, rate, triggerBtn);
      return;
    } catch (error) {
      if (controller.signal.aborted) {
        if (triggerBtn) triggerBtn.classList.remove("loading", "playing");
        return;
      }
      activeAudioAbort = null;
      if (triggerBtn) triggerBtn.classList.remove("loading", "playing");

      const msg = error instanceof Error ? error.message : "無法取得 AI 發音";
      if (state.tts.fallbackToSystem) {
        showToast(`${msg}，改用系統語音`);
        speakWithSystemTts(text, rate, triggerBtn);
      } else {
        showToast(msg);
      }
      return;
    }
  }

  // 3. Not configured or offline without cache -> fallback to system TTS
  if (triggerBtn) triggerBtn.classList.remove("loading");
  if (state.tts.fallbackToSystem) {
    if (!isTtsConfigured()) {
      showToast("未設定 ElevenLabs，使用系統語音（可於詞庫頁設定）");
    } else if (!navigator.onLine) {
      showToast("離線且未快取此字，暫用系統語音");
    }
    speakWithSystemTts(text, rate, triggerBtn);
  } else if (!isTtsConfigured()) {
    showToast("請先在「詞庫」頁設定 ElevenLabs API Key 及 Voice ID");
  } else {
    showToast("離線狀態且尚未快取此詞彙發音");
  }
}

async function fetchElevenLabsVoices() {
  const apiKey = elements.elevenApiKey.value.trim();
  if (!apiKey) {
    showToast("請先輸入 ElevenLabs API Key");
    elements.elevenApiKey.focus();
    return;
  }

  elements.fetchVoicesBtn.disabled = true;
  elements.fetchVoicesBtn.textContent = "載入中...";

  try {
    const response = await fetch("https://api.elevenlabs.io/v1/voices", {
      headers: { "xi-api-key": apiKey },
    });
    if (!response.ok) {
      if (response.status === 401) throw new Error("API Key 無效或未授權讀取聲音清單");
      throw new Error(`無法載入聲音清單 (${response.status})`);
    }
    const data = await response.json();
    const voices = (data.voices || []).map((v) => ({
      id: v.voice_id,
      name: v.name,
      category: v.category || "",
      accent: v.labels?.accent || "",
      gender: v.labels?.gender || "",
    }));

    state.voices = voices;
    saveJson(STORAGE_KEYS.voices, voices);
    renderVoiceOptions();

    if (!elements.elevenVoiceId.value.trim() && voices.length > 0) {
      elements.elevenVoiceId.value = voices[0].id;
      elements.elevenVoiceSelect.value = voices[0].id;
    }
    showToast(`已載入 ${voices.length} 個聲音`);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "載入聲音失敗");
  } finally {
    elements.fetchVoicesBtn.disabled = false;
    elements.fetchVoicesBtn.textContent = "載入我的聲音";
  }
}

function renderVoiceOptions() {
  const select = elements.elevenVoiceSelect;
  const currentVoiceId = elements.elevenVoiceId.value.trim() || state.tts.voiceId.trim();
  select.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent =
    state.voices.length > 0 ? "選擇一個聲音（或於下方輸入 Voice ID）" : "請先按「載入我的聲音」或直接貼上 Voice ID";
  select.append(placeholder);

  state.voices.forEach((voice) => {
    const option = document.createElement("option");
    option.value = voice.id;
    const meta = [voice.accent, voice.gender, voice.category].filter(Boolean).join(" · ");
    option.textContent = meta ? `${voice.name} (${meta})` : voice.name;
    select.append(option);
  });

  if (currentVoiceId && state.voices.some((v) => v.id === currentVoiceId)) {
    select.value = currentVoiceId;
  } else {
    select.value = "";
  }
}

function syncTtsSettingsUI() {
  elements.elevenApiKey.value = state.tts.apiKey;
  elements.elevenModel.value = state.tts.modelId || DEFAULT_TTS.modelId;
  elements.elevenVoiceId.value = state.tts.voiceId;
  elements.ttsFallbackToggle.checked = Boolean(state.tts.fallbackToSystem);
  renderVoiceOptions();

  const configured = isTtsConfigured();
  elements.ttsStatusBadge.textContent = configured ? `已啟用 (${state.tts.modelId})` : "未設定";
  elements.ttsStatusBadge.classList.toggle("active", configured);
  updateAudioCacheUI();
}

function updateAudioCacheUI() {
  const sizeLabel = formatBytes(state.audioCacheBytes);
  elements.audioCacheMeta.textContent = `已快取 ${state.audioCacheCount} 個發音（約 ${sizeLabel}）`;
  elements.clearAudioCacheBtn.disabled = state.audioCacheCount === 0;
}

function formatBytes(bytes) {
  if (!bytes) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function saveTtsSettingsFromInputs({ silent = false } = {}) {
  state.tts = {
    apiKey: elements.elevenApiKey.value.trim(),
    voiceId: elements.elevenVoiceId.value.trim(),
    modelId: elements.elevenModel.value || DEFAULT_TTS.modelId,
    fallbackToSystem: elements.ttsFallbackToggle.checked,
  };
  saveJson(STORAGE_KEYS.tts, state.tts);
  syncTtsSettingsUI();
  renderSearch();
  renderFavorites();
  if (!silent) showToast("已儲存 ElevenLabs 設定");
}

async function preloadFavoritesAudio() {
  saveTtsSettingsFromInputs({ silent: true });

  if (!isTtsConfigured()) {
    showToast("請先輸入 API Key 及 Voice ID");
    return;
  }
  if (!navigator.onLine) {
    showToast("目前為離線狀態，無法下載發音");
    return;
  }

  const favEntries = state.entries.filter((entry) => state.favorites.has(entry.id));
  if (favEntries.length === 0) {
    showToast("目前沒有收藏詞彙可預載");
    return;
  }

  const pending = favEntries.filter((entry) => !hasCachedAudioForText(entry.title));
  if (pending.length === 0) {
    showToast("所有收藏詞彙的發音都已快取！");
    return;
  }

  if (
    !window.confirm(
      `將下載 ${pending.length} 個尚未快取的收藏詞彙發音（共 ${favEntries.length} 個收藏，其餘已快取將略過），是否繼續？`,
    )
  ) {
    return;
  }

  preloadAbortController = new AbortController();
  elements.preloadFavoritesAudioBtn.disabled = true;
  elements.preloadProgressWrap.hidden = false;

  let done = 0;
  let failed = 0;

  for (const entry of pending) {
    if (preloadAbortController.signal.aborted) break;
    const text = cleanTtsText(entry.title);
    elements.preloadProgressText.textContent = `下載中 ${done + 1} / ${pending.length}：${text}`;

    try {
      const blob = await fetchElevenLabsAudio(text, preloadAbortController.signal);
      if (preloadAbortController.signal.aborted) break;
      await putCachedAudio(getAudioCacheKey(text), text, state.tts.voiceId.trim(), state.tts.modelId, blob);
      done += 1;
    } catch (error) {
      if (preloadAbortController.signal.aborted) break;
      failed += 1;
      // Stop immediately on auth or quota errors to avoid spamming failed requests
      if (error instanceof Error && (error.message.includes("無效") || error.message.includes("額度"))) {
        showToast(error.message);
        break;
      }
    }
  }

  const wasAborted = preloadAbortController.signal.aborted;
  preloadAbortController = null;
  elements.preloadProgressWrap.hidden = true;
  elements.preloadFavoritesAudioBtn.disabled = false;

  if (wasAborted) {
    showToast(`已停止預載，完成 ${done} 個`);
  } else if (failed > 0) {
    showToast(`預載完成：成功 ${done} 個，失敗 ${failed} 個`);
  } else {
    showToast(`已完成預載 ${done} 個收藏詞彙發音！`);
  }
}

/* ==================== Search & Highlighting ==================== */

function searchEntriesInList(list, query, limit = MAX_RESULTS) {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return [];

  const terms = normalizedQuery.split(" ");
  const strippedQuery = stripThaiTones(normalizedQuery);
  const strippedTerms = strippedQuery.split(" ");
  const hasThai = /[\u0e00-\u0e7f]/.test(normalizedQuery);

  return list
    .map((entry) => ({
      entry,
      score: scoreEntry(entry, normalizedQuery, terms, strippedQuery, strippedTerms, hasThai),
    }))
    .filter(({ score }) => Number.isFinite(score))
    .sort((a, b) => a.score - b.score || a.entry.title.localeCompare(b.entry.title, "th"))
    .slice(0, limit)
    .map(({ entry }) => entry);
}

function scoreEntry(entry, query, terms, strippedQuery, strippedTerms, hasThai) {
  const fields = [entry.searchTitle, entry.searchMeaning];
  if (state.searchRemarks) fields.push(entry.searchRemark);
  const combined = fields.join(" ");

  if (terms.every((term) => combined.includes(term))) {
    if (entry.searchTitle === query) return 0;
    if (entry.searchMeaning === query) return 5;
    if (entry.searchTitle.startsWith(query)) return 10;
    if (entry.searchMeaning.startsWith(query)) return 20;
    if (entry.searchTitle.includes(query)) return 30 + entry.searchTitle.indexOf(query);
    if (entry.searchMeaning.includes(query)) return 50 + entry.searchMeaning.indexOf(query);
    if (state.searchRemarks && entry.searchRemark.includes(query)) return 80 + entry.searchRemark.indexOf(query);
    return 100 + terms.reduce((total, term) => total + combined.indexOf(term), 0);
  }

  // Secondary match: Thai tone-mark tolerant search
  if (hasThai && strippedQuery) {
    const noToneTitle = entry.searchTitleNoTone ?? stripThaiTones(entry.searchTitle);
    const noToneCombined = `${noToneTitle} ${entry.searchMeaning}${state.searchRemarks ? ` ${entry.searchRemark}` : ""}`;
    if (strippedTerms.every((term) => noToneCombined.includes(term))) {
      if (noToneTitle === strippedQuery) return 120;
      if (noToneTitle.startsWith(strippedQuery)) return 130;
      if (noToneTitle.includes(strippedQuery)) return 140 + noToneTitle.indexOf(strippedQuery);
      return 160;
    }
  }

  return Number.POSITIVE_INFINITY;
}

function appendHighlightedText(container, text, query) {
  const trimmed = normalize(query);
  if (!trimmed) {
    container.textContent = text;
    return;
  }

  const terms = [...new Set(trimmed.split(" ").filter((t) => t.length > 0))];
  if (terms.length === 0) {
    container.textContent = text;
    return;
  }

  const escaped = terms
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = text.split(regex);

  if (parts.length === 1) {
    container.textContent = text;
    return;
  }

  parts.forEach((part, idx) => {
    if (!part) return;
    if (idx % 2 === 1) {
      const mark = document.createElement("mark");
      mark.className = "search-mark";
      mark.textContent = part;
      container.append(mark);
    } else {
      container.append(document.createTextNode(part));
    }
  });
}

/* ==================== Word Card Rendering ==================== */

function createWordCard(entry, query = "") {
  const card = document.createElement("article");
  card.className = "word-card";
  card.dataset.entryId = entry.id;

  const header = document.createElement("div");
  header.className = "word-card-header";

  const titleBtn = document.createElement("button");
  titleBtn.type = "button";
  titleBtn.className = "thai-word-button";
  titleBtn.lang = "th";
  titleBtn.title = "點按聽發音";
  titleBtn.setAttribute("aria-label", `播放 ${entry.title} 的發音`);

  const titleText = document.createElement("span");
  titleText.className = "thai-word";
  appendHighlightedText(titleText, entry.title, query);
  titleBtn.append(titleText);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  // Speak button (1.0x)
  const speakBtn = document.createElement("button");
  const isCached = hasCachedAudioForText(entry.title);
  speakBtn.type = "button";
  speakBtn.className = `card-icon-btn speak-button${isCached ? " cached" : ""}`;
  speakBtn.dataset.ttsText = cleanTtsText(entry.title);
  speakBtn.setAttribute("aria-label", `播放 ${entry.title} 發音`);
  speakBtn.title = isCached ? "播放發音（已離線快取）" : "播放發音";
  speakBtn.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4V5Zm4.5 3.5a5 5 0 0 1 0 7m2.8-9.8a9 9 0 0 1 0 12.6"/></svg><span class="cache-dot" aria-hidden="true"></span>';

  const handlePlay = (rate, btn) => {
    if (query) addRecent(query);
    speakThai(entry.title, { rate, triggerBtn: btn });
  };

  titleBtn.addEventListener("click", () => handlePlay(1.0, speakBtn));
  speakBtn.addEventListener("click", () => handlePlay(1.0, speakBtn));

  // Slow playback button (0.75x)
  const slowBtn = document.createElement("button");
  slowBtn.type = "button";
  slowBtn.className = "card-icon-btn slow-button";
  slowBtn.textContent = "慢";
  slowBtn.title = "0.75x 慢速播放（不額外扣費）";
  slowBtn.setAttribute("aria-label", `慢速播放 ${entry.title}`);
  slowBtn.addEventListener("click", () => handlePlay(0.75, slowBtn));

  // Copy button
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "card-icon-btn copy-button";
  copyBtn.title = "複製泰文";
  copyBtn.setAttribute("aria-label", `複製 ${entry.title}`);
  copyBtn.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Zm-3 6H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  copyBtn.addEventListener("click", () => copyThaiWord(entry.title));

  // Favorite button
  const favorite = document.createElement("button");
  const isSaved = state.favorites.has(entry.id);
  favorite.className = `favorite-button${isSaved ? " saved" : ""}`;
  favorite.dataset.entryId = entry.id;
  favorite.type = "button";
  favorite.textContent = isSaved ? "★" : "☆";
  favorite.setAttribute("aria-label", isSaved ? "取消收藏" : "加入收藏");
  favorite.addEventListener("click", () => toggleFavorite(entry.id));

  actions.append(speakBtn, slowBtn, copyBtn, favorite);
  header.append(titleBtn, actions);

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
    appendHighlightedText(value, part, query);
    row.append(label, value);
    meanings.append(row);
  });

  card.append(header, meanings);

  if (entry.remark) {
    const remark = document.createElement("p");
    remark.className = "remark";
    remark.append(document.createTextNode("備註："));
    appendHighlightedText(remark, entry.remark, state.searchRemarks ? query : "");
    card.append(remark);
  }
  return card;
}

function languageLabel(value) {
  if (/[\u3400-\u9fff]/u.test(value)) return "中";
  if (/[\u0e00-\u0e7f]/u.test(value)) return "ไทย";
  return "EN";
}

async function copyThaiWord(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`已複製：${text}`);
  } catch {
    showToast("無法自動複製，請手動選取");
  }
}

/* ==================== Search View ==================== */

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
  if (!query.trim()) {
    elements.resultMeta.textContent = "";
    return;
  }

  const matches = searchEntriesInList(state.entries, query, MAX_RESULTS);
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
  matches.forEach((entry) => fragment.append(createWordCard(entry, query)));
  elements.results.append(fragment);
}

/* ==================== Favorites View (with In-Page Search) ==================== */

function getFavoriteEntries() {
  return state.entries.filter((entry) => state.favorites.has(entry.id));
}

function toggleFavorite(id) {
  const willSave = !state.favorites.has(id);
  if (willSave) {
    state.favorites.add(id);
    showToast("已加入收藏");
  } else {
    state.favorites.delete(id);
    showToast("已取消收藏");
  }
  state.favoriteMeta[id] = { saved: willSave, updatedAt: Date.now() };
  saveJson(STORAGE_KEYS.favorites, [...state.favorites]);
  saveJson(STORAGE_KEYS.favoriteMeta, state.favoriteMeta);
  scheduleAutoSync();

  // Update star buttons in-place so scroll position never jumps
  document.querySelectorAll(`.favorite-button[data-entry-id="${CSS.escape(id)}"]`).forEach((btn) => {
    btn.classList.toggle("saved", willSave);
    btn.textContent = willSave ? "★" : "☆";
    btn.setAttribute("aria-label", willSave ? "取消收藏" : "加入收藏");
  });

  // Update flashcard star button if currently showing this entry
  const currentFc = getCurrentFlashcard();
  if (currentFc && currentFc.id === id) {
    elements.fcFavoriteBtn.classList.toggle("saved", willSave);
    elements.fcFavoriteBtn.textContent = willSave ? "★" : "☆";
    elements.fcFavoriteBtn.setAttribute("aria-label", willSave ? "取消收藏" : "加入收藏");
  }

  updateDeckCounts();

  if (state.activeView === "favoritesView") {
    renderFavorites();
  } else {
    const count = getFavoriteEntries().length;
    elements.favoriteCountBadge.textContent = String(count);
    elements.startFavoritesFlashcards.hidden = count === 0;
  }
}

function renderFavorites() {
  const allFavorites = getFavoriteEntries();
  const query = elements.favoriteSearchInput.value;
  const hasFavorites = allFavorites.length > 0;

  elements.favoriteCountBadge.textContent = String(allFavorites.length);
  elements.startFavoritesFlashcards.hidden = !hasFavorites;
  elements.favoriteSearchWrap.hidden = !hasFavorites;
  elements.clearFavoriteSearch.hidden = !query;
  elements.favoriteResults.replaceChildren();

  if (!hasFavorites) {
    elements.favoriteMeta.textContent = "";
    elements.emptyFavorites.hidden = false;
    elements.emptyFavoriteSearch.hidden = true;
    return;
  }

  elements.emptyFavorites.hidden = true;

  const trimmed = query.trim();
  const visible = trimmed ? searchEntriesInList(allFavorites, trimmed, allFavorites.length) : allFavorites;

  if (trimmed) {
    elements.favoriteMeta.textContent = `收藏內找到 ${visible.length} / ${allFavorites.length} 個結果`;
  } else {
    elements.favoriteMeta.textContent = `共 ${allFavorites.length} 個收藏詞彙`;
  }

  if (visible.length === 0) {
    elements.emptyFavoriteSearch.hidden = false;
    return;
  }

  elements.emptyFavoriteSearch.hidden = true;
  const fragment = document.createDocumentFragment();
  visible.forEach((entry) => fragment.append(createWordCard(entry, trimmed)));
  elements.favoriteResults.append(fragment);
}

/* ==================== Flashcard Study Mode ==================== */

function shuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function updateDeckCounts() {
  const favCount = getFavoriteEntries().length;
  const allCount = state.entries.length;
  elements.deckFavoritesCount.textContent = String(favCount);
  elements.deckAllCount.textContent = String(allCount);
}

function getSourceEntriesForDeck(deckType) {
  return deckType === "favorites" ? getFavoriteEntries() : [...state.entries];
}

function buildFlashcardSession({ shuffle = true, entriesOverride = null, reviewingMissedOnly = false } = {}) {
  updateDeckCounts();
  const fc = state.flashcards;
  const source = entriesOverride ?? getSourceEntriesForDeck(fc.deckType);

  fc.queue = shuffle ? shuffleArray(source) : [...source];
  fc.currentIndex = 0;
  fc.initialTotal = fc.queue.length;
  fc.flipped = false;
  fc.knownIds = new Set();
  fc.againIds = new Set();
  fc.reviewingMissedOnly = reviewingMissedOnly;

  renderFlashcards({ autoPlayListen: false });
}

function getCurrentFlashcard() {
  const fc = state.flashcards;
  if (fc.currentIndex >= fc.queue.length) return null;
  return fc.queue[fc.currentIndex] ?? null;
}

function renderFlashcards({ autoPlayListen = false } = {}) {
  updateDeckCounts();
  const fc = state.flashcards;

  elements.deckFavoritesBtn.classList.toggle("active", fc.deckType === "favorites");
  elements.deckAllBtn.classList.toggle("active", fc.deckType === "all");
  elements.modeReadBtn.classList.toggle("active", fc.mode === "read");
  elements.modeListenBtn.classList.toggle("active", fc.mode === "listen");

  // Empty deck handling
  if (fc.queue.length === 0) {
    elements.flashcardStage.hidden = true;
    elements.flashcardSummary.hidden = true;
    elements.emptyFlashcards.hidden = false;

    if (state.entries.length === 0) {
      elements.emptyFlashcardsTitle.textContent = "先匯入你的詞庫";
      elements.emptyFlashcardsDesc.textContent = "匯入 Notion CSV 後，就可以用閃卡配合 AI 發音溫習。";
      elements.emptyFlashcardsAction.textContent = "前往詞庫匯入";
      elements.emptyFlashcardsAction.dataset.action = "go-library";
    } else if (fc.deckType === "favorites") {
      elements.emptyFlashcardsTitle.textContent = "還未有收藏詞彙";
      elements.emptyFlashcardsDesc.textContent = "你可以先收藏想溫的字，或者直接切換至「全部詞庫」隨機溫習。";
      elements.emptyFlashcardsAction.textContent = "改用全部詞庫溫習";
      elements.emptyFlashcardsAction.dataset.action = "switch-all";
    }
    return;
  }

  elements.emptyFlashcards.hidden = true;

  // Completed session summary
  if (fc.currentIndex >= fc.queue.length) {
    elements.flashcardStage.hidden = true;
    elements.flashcardSummary.hidden = false;

    const missedCount = fc.againIds.size;
    const knownCount = fc.knownIds.size;
    elements.fcSummaryText.textContent =
      missedCount > 0
        ? `今輪共溫習 ${fc.initialTotal} 個詞彙：已熟記 ${knownCount} 個，曾標記「再溫一次」${missedCount} 個。`
        : `太棒了！今輪 ${fc.initialTotal} 個詞彙全部一次過記得！`;

    elements.fcReviewMissedBtn.hidden = missedCount === 0;
    elements.fcReviewMissedBtn.textContent = `只重溫未熟記的 (${missedCount})`;
    return;
  }

  // Active flashcard stage
  elements.flashcardSummary.hidden = true;
  elements.flashcardStage.hidden = false;

  const entry = getCurrentFlashcard();
  const totalInQueue = fc.queue.length;
  const completedSteps = fc.currentIndex;
  const progressPct = totalInQueue > 0 ? Math.round((completedSteps / totalInQueue) * 100) : 0;

  elements.fcCounter.textContent = `第 ${fc.currentIndex + 1} / ${totalInQueue} 張`;
  elements.fcStats.textContent = `已熟記 ${fc.knownIds.size} · 待加強 ${fc.againIds.size}`;
  elements.fcProgressBar.style.width = `${progressPct}%`;

  const isListen = fc.mode === "listen";
  elements.fcModeBadge.textContent = isListen ? "聽聲估意思" : "睇字估意思";

  const isSaved = state.favorites.has(entry.id);
  elements.fcFavoriteBtn.classList.toggle("saved", isSaved);
  elements.fcFavoriteBtn.textContent = isSaved ? "★" : "☆";
  elements.fcFavoriteBtn.setAttribute("aria-label", isSaved ? "取消收藏" : "加入收藏");

  elements.flashcardCard.classList.toggle("is-flipped", fc.flipped);
  elements.fcFront.hidden = fc.flipped;
  elements.fcBack.hidden = !fc.flipped;
  elements.fcFlipAction.hidden = fc.flipped;
  elements.fcGradeActions.hidden = !fc.flipped;

  // Front content
  elements.fcFrontThai.hidden = isListen;
  elements.fcFrontThai.textContent = entry.title;
  elements.fcListenPrompt.hidden = !isListen;

  // Back content
  elements.fcBackThai.textContent = entry.title;
  elements.fcBackMeanings.replaceChildren();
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
    elements.fcBackMeanings.append(row);
  });

  if (entry.remark) {
    elements.fcBackRemark.hidden = false;
    elements.fcBackRemark.textContent = `備註：${entry.remark}`;
  } else {
    elements.fcBackRemark.hidden = true;
  }

  if (autoPlayListen && isListen && !fc.flipped) {
    speakThai(entry.title, { rate: 1.0, triggerBtn: elements.fcPlayBtn });
  }
}

function flipFlashcard() {
  const fc = state.flashcards;
  if (!getCurrentFlashcard()) return;
  fc.flipped = !fc.flipped;
  renderFlashcards({ autoPlayListen: false });
}

function gradeFlashcard(known) {
  const fc = state.flashcards;
  const entry = getCurrentFlashcard();
  if (!entry) return;

  stopCurrentPlayback();

  if (known) {
    fc.knownIds.add(entry.id);
  } else {
    fc.againIds.add(entry.id);
    // Re-insert this card a few cards later so the user practices it again within the session
    const remaining = fc.queue.length - fc.currentIndex - 1;
    const insertOffset = Math.min(remaining, 3);
    const insertAt = fc.currentIndex + 1 + insertOffset;
    fc.queue.splice(insertAt, 0, entry);
  }

  fc.currentIndex += 1;
  fc.flipped = false;
  renderFlashcards({ autoPlayListen: fc.mode === "listen" });
}

/* ==================== DeepSeek Dual-Register (Spoken + Formal) Translator & Saved Sentences ==================== */

function sentenceId(source) {
  const input = normalize(source);
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `sent-${(hash >>> 0).toString(36)}`;
}

function normalizeRegisterBlock(block) {
  if (!block || !block.thai) return null;
  return {
    thai: cleanTtsText(block.thai),
    romanization: String(block.romanization ?? "").trim(),
    cantoneseHint: String(block.cantoneseHint ?? "").trim(),
    note: String(block.note ?? "").trim(),
    breakdown: Array.isArray(block.breakdown)
      ? block.breakdown
          .filter((item) => item && item.thai)
          .map((item) => ({
            thai: cleanTtsText(item.thai),
            romanization: String(item.romanization ?? "").trim(),
            cantoneseHint: String(item.cantoneseHint ?? "").trim(),
            meaning: String(item.meaning ?? "").trim(),
          }))
      : [],
  };
}

function normalizeTranslationRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const source = String(raw.source ?? "").trim();
  if (!source) return null;

  // Support both new dual-register records and legacy single-register history items
  const spoken =
    normalizeRegisterBlock(raw.spoken) ||
    normalizeRegisterBlock({
      thai: raw.thai,
      romanization: raw.romanization,
      cantoneseHint: raw.cantoneseHint,
      note: raw.note,
      breakdown: raw.breakdown,
    });
  const formal = normalizeRegisterBlock(raw.formal);

  if (!spoken && !formal) return null;

  return {
    id: raw.id || sentenceId(source),
    source,
    spoken: spoken || formal,
    formal,
    createdAt: raw.createdAt || Date.now(),
    savedAt: raw.savedAt || null,
  };
}

function isDeepseekConfigured() {
  return Boolean(state.deepseek.apiKey.trim());
}

function getDeepseekEndpoint(path) {
  const raw = (state.deepseek.baseUrl || DEFAULT_DEEPSEEK.baseUrl).trim().replace(/\/+$/, "");
  const base = raw || DEFAULT_DEEPSEEK.baseUrl;
  if (path === "chat/completions") {
    return base.endsWith("/v1") ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
  }
  if (path === "models") {
    return base.endsWith("/v1") ? `${base}/models` : `${base}/models`;
  }
  return `${base}/${path}`;
}

function renderDeepseekModelOptions() {
  const select = elements.deepseekModel;
  const currentModel = state.deepseek.modelId || DEFAULT_DEEPSEEK.modelId;
  select.replaceChildren();

  const merged = new Map();
  BUILTIN_DEEPSEEK_MODELS.forEach((m) => merged.set(m.id, m.label));
  state.deepseekModels.forEach((m) => {
    if (m?.id && !merged.has(m.id)) {
      merged.set(m.id, m.label || m.id);
    }
  });
  if (currentModel && !merged.has(currentModel)) {
    merged.set(currentModel, currentModel);
  }

  merged.forEach((label, id) => {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = label;
    select.append(option);
  });

  select.value = currentModel;
}

function syncDeepseekSettingsUI() {
  elements.deepseekApiKey.value = state.deepseek.apiKey;
  elements.deepseekBaseUrl.value = state.deepseek.baseUrl || DEFAULT_DEEPSEEK.baseUrl;
  renderDeepseekModelOptions();

  const configured = isDeepseekConfigured();
  const shortModel = state.deepseek.modelId || DEFAULT_DEEPSEEK.modelId;
  elements.deepseekStatusBadge.textContent = configured ? `已啟用 (${shortModel})` : "未設定";
  elements.deepseekStatusBadge.classList.toggle("active", configured);

  elements.translateSetupBadge.textContent = configured ? `DeepSeek · ${shortModel}` : "未設 DeepSeek Key（點此設定）";
  elements.translateSetupBadge.classList.toggle("active", configured);
}

function saveDeepseekSettingsFromInputs({ silent = false } = {}) {
  const baseUrlInput = elements.deepseekBaseUrl.value.trim().replace(/\/+$/, "");
  state.deepseek = {
    apiKey: elements.deepseekApiKey.value.trim(),
    modelId: elements.deepseekModel.value || DEFAULT_DEEPSEEK.modelId,
    baseUrl: baseUrlInput || DEFAULT_DEEPSEEK.baseUrl,
  };
  saveJson(STORAGE_KEYS.deepseek, state.deepseek);
  syncDeepseekSettingsUI();
  if (!silent) showToast("已儲存 DeepSeek 翻譯設定");
}

async function fetchDeepseekModels() {
  saveDeepseekSettingsFromInputs({ silent: true });
  const apiKey = state.deepseek.apiKey.trim();
  if (!apiKey) {
    showToast("請先輸入 DeepSeek API Key");
    elements.deepseekApiKey.focus();
    return;
  }

  elements.fetchDeepseekModelsBtn.disabled = true;
  elements.fetchDeepseekModelsBtn.textContent = "載入中...";

  try {
    const response = await fetch(getDeepseekEndpoint("models"), {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error("DeepSeek API Key 無效或未授權");
      }
      throw new Error(`無法載入模型清單 (${response.status})`);
    }
    const data = await response.json();
    const models = (data.data || [])
      .filter((m) => m && typeof m.id === "string")
      .map((m) => ({
        id: m.id,
        label: m.name ? `${m.name} (${m.id})` : m.id,
      }));

    if (models.length === 0) {
      throw new Error("未能取得可用模型清單");
    }

    state.deepseekModels = models;
    saveJson(STORAGE_KEYS.deepseekModels, models);
    renderDeepseekModelOptions();
    showToast(`已載入 ${models.length} 個可用模型`);
  } catch (error) {
    if (error instanceof TypeError) {
      showToast("連線被瀏覽器阻擋或網絡異常，請檢查 Base URL 或網絡");
    } else {
      showToast(error instanceof Error ? error.message : "載入模型清單失敗");
    }
  } finally {
    elements.fetchDeepseekModelsBtn.disabled = false;
    elements.fetchDeepseekModelsBtn.textContent = "載入可用模型";
  }
}

async function callDeepseekDualThai(cantoneseText, signal) {
  const apiKey = state.deepseek.apiKey.trim();
  const modelId = state.deepseek.modelId || DEFAULT_DEEPSEEK.modelId;
  const endpoint = getDeepseekEndpoint("chat/completions");

  const systemPrompt = [
    "你是一位精通香港廣東話與泰文（涵蓋日常口語 ภาษาพูด 及職場／正式／書面／考試用語 ภาษาทางการ）的雙語老師。",
    "請將使用者輸入的香港廣東話句子，同時翻譯成兩種泰文形式：",
    "1. spoken（地道口語 ภาษาพูด）：曼谷當地人日常溝通、餐廳、朋友間真正會講的自然口語。",
    "2. formal（正式／書面語 ภาษาทางการ / ภาษาเขียน）：職場、會議、對上司或客戶、正式場合、公告或泰文考試時適合使用的禮貌標準語／書面語。",
    "請嚴格只輸出一個有效的 JSON 物件，不要加任何解釋文字或 markdown 標記，JSON 格式必須如下：",
    "{",
    '  "spoken": {',
    '    "thai": "純泰文口語句子（不要夾雜括號、羅馬拼音或中文，方便直接朗讀）",',
    '    "romanization": "清晰易讀的泰文羅馬拼音（音節用空白或連字號分開）",',
    '    "cantoneseHint": "香港廣東話近似諧音提示",',
    '    "note": "一句簡短香港廣東話口語用法貼士（例如男講 ครับ／女講 ค่ะ 或口語省略）",',
    '    "breakdown": [',
    '      { "thai": "單個泰文詞", "romanization": "拼音", "cantoneseHint": "廣東話諧音", "meaning": "簡短廣東話意思" }',
    "    ]",
    "  },",
    '  "formal": {',
    '    "thai": "純泰文正式／書面語句子（不要夾雜括號、羅馬拼音或中文，方便直接朗讀）",',
    '    "romanization": "清晰易讀的泰文羅馬拼音",',
    '    "cantoneseHint": "香港廣東話近似諧音提示",',
    '    "note": "一句簡短香港廣東話貼士，指出正式／職場／考試用語同口語嘅主要分別",',
    '    "breakdown": [',
    '      { "thai": "單個泰文詞", "romanization": "拼音", "cantoneseHint": "廣東話諧音", "meaning": "簡短廣東話意思" }',
    "    ]",
    "  }",
    "}",
  ].join("\n");

  const body = {
    model: modelId,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: `請將以下廣東話同時翻譯成「地道口語」及「正式／書面語」並以 JSON 回覆：\n${cantoneseText}` },
    ],
    response_format: { type: "json_object" },
    max_tokens: 1800,
  };

  // Disable thinking mode on official DeepSeek V4 models so translation responds instantly
  if (endpoint.includes("api.deepseek.com")) {
    body.reasoning_effort = "none";
  }

  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error("無法連線至 DeepSeek API（請檢查網絡，或確認此端點支援瀏覽器直連）");
  }

  if (!response.ok) {
    let detail = "";
    try {
      const errData = await response.json();
      detail = errData?.error?.message || "";
    } catch {
      // ignore
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(detail || "DeepSeek API Key 無效或未授權");
    }
    if (response.status === 402) {
      throw new Error("DeepSeek 帳戶餘額不足，請先充值");
    }
    if (response.status === 404) {
      throw new Error("所選模型不可用，請到詞庫頁按「載入可用模型」切換");
    }
    if (response.status === 429) {
      throw new Error("DeepSeek 請求過快或達上限，請稍後再試");
    }
    throw new Error(detail || `DeepSeek 連線錯誤 (${response.status})`);
  }

  const data = await response.json();
  const rawText = String(data?.choices?.[0]?.message?.content ?? "").trim();
  if (!rawText) {
    throw new Error("DeepSeek 沒有回傳翻譯結果，請再試一次");
  }

  const cleanedJson = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleanedJson);
  } catch {
    throw new Error("翻譯格式解析失敗，請再試一次");
  }

  const normalized = normalizeTranslationRecord({
    ...parsed,
    source: cantoneseText,
    createdAt: Date.now(),
  });
  if (!normalized) {
    throw new Error("翻譯結果缺少泰文內容，請再試一次");
  }
  return normalized;
}

function getActiveRegisterData(record = state.currentTranslation, register = state.translateRegister) {
  if (!record) return null;
  if (register === "formal" && record.formal) return record.formal;
  return record.spoken || record.formal || null;
}

function updateSaveSentenceButtonUI() {
  const current = state.currentTranslation;
  const isSaved = Boolean(current && state.savedSentenceIds.has(current.id));
  elements.saveSentenceBtn.classList.toggle("saved", isSaved);
  elements.saveSentenceBtn.querySelector(".save-star").textContent = isSaved ? "★" : "☆";
  elements.saveSentenceBtn.querySelector(".save-label").textContent = isSaved ? "已儲存" : "儲存";
  elements.saveSentenceBtn.setAttribute("aria-label", isSaved ? "從常用句庫移除" : "儲存至常用句庫");
}

function renderTranslationResult(rawResult, preferredRegister = null) {
  const result = normalizeTranslationRecord(rawResult);
  state.currentTranslation = result;
  if (!result) {
    elements.translateResultCard.hidden = true;
    return;
  }

  if (preferredRegister === "spoken" || preferredRegister === "formal") {
    state.translateRegister = preferredRegister;
  }
  if (state.translateRegister === "formal" && !result.formal) {
    state.translateRegister = "spoken";
  }

  const register = state.translateRegister;
  const active = getActiveRegisterData(result, register);
  const otherRegister = register === "spoken" ? "formal" : "spoken";
  const other = otherRegister === "formal" ? result.formal : result.spoken;

  elements.translateResultCard.hidden = false;
  elements.registerSpokenBtn.classList.toggle("active", register === "spoken");
  elements.registerFormalBtn.classList.toggle("active", register === "formal");
  elements.registerFormalBtn.disabled = !result.formal;

  elements.translateRegisterDesc.textContent =
    register === "formal"
      ? "職場、會議、正式場合、考試及書面適用（ภาษาทางการ）"
      : "日常對話、街市、餐廳、朋友溝通適用（ภาษาพูด）";

  updateSaveSentenceButtonUI();

  elements.translateThaiText.textContent = active.thai;
  elements.translateRomanization.textContent = active.romanization || "";
  elements.translateRomanization.hidden = !active.romanization;

  if (active.cantoneseHint) {
    elements.translateCantoneseHint.hidden = false;
    elements.translateCantoneseHint.textContent = `廣東話近似讀音：${active.cantoneseHint}`;
  } else {
    elements.translateCantoneseHint.hidden = true;
  }

  // Side-by-side comparison peek of the other register
  if (other && other.thai) {
    elements.translateCompareBox.hidden = false;
    elements.translateCompareLabel.textContent =
      otherRegister === "formal" ? "正式／書面語對照" : "地道口語對照";
    elements.translateCompareTextBtn.textContent = other.thai;
    elements.translateComparePlayBtn.dataset.ttsText = cleanTtsText(other.thai);
    elements.translateComparePlayBtn.classList.toggle("cached", hasCachedAudioForText(other.thai));
  } else {
    elements.translateCompareBox.hidden = true;
  }

  if (active.note) {
    elements.translateNote.hidden = false;
    elements.translateNote.textContent =
      register === "formal" ? `正式用法貼士：${active.note}` : `口語小貼士：${active.note}`;
  } else {
    elements.translateNote.hidden = true;
  }

  const items = Array.isArray(active.breakdown) ? active.breakdown : [];
  elements.translateBreakdownList.replaceChildren();
  elements.translateBreakdownSection.hidden = items.length === 0;

  if (items.length > 0) {
    const fragment = document.createDocumentFragment();
    items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "breakdown-item";

      const speakBtn = document.createElement("button");
      const isCached = hasCachedAudioForText(item.thai);
      speakBtn.type = "button";
      speakBtn.className = `card-icon-btn speak-button breakdown-speak-btn${isCached ? " cached" : ""}`;
      speakBtn.dataset.ttsText = cleanTtsText(item.thai);
      speakBtn.title = isCached ? "播放詞語發音（已離線快取）" : "播放詞語發音";
      speakBtn.setAttribute("aria-label", `播放 ${item.thai} 的發音`);
      speakBtn.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4V5Zm4.5 3.5a5 5 0 0 1 0 7"/></svg><span class="cache-dot" aria-hidden="true"></span>';

      const body = document.createElement("button");
      body.type = "button";
      body.className = "breakdown-content-btn";
      body.setAttribute("aria-label", `聽 ${item.thai} 發音`);

      const topLine = document.createElement("div");
      topLine.className = "breakdown-top";

      const thaiSpan = document.createElement("span");
      thaiSpan.className = "breakdown-thai";
      thaiSpan.lang = "th";
      thaiSpan.textContent = item.thai;

      const meaningSpan = document.createElement("span");
      meaningSpan.className = "breakdown-meaning";
      meaningSpan.textContent = item.meaning;

      topLine.append(thaiSpan, meaningSpan);

      const phoneticLine = document.createElement("div");
      phoneticLine.className = "breakdown-phonetic";
      const phoneticParts = [item.romanization, item.cantoneseHint ? `約讀：${item.cantoneseHint}` : ""].filter(
        Boolean,
      );
      phoneticLine.textContent = phoneticParts.join(" · ");

      body.append(topLine);
      if (phoneticParts.length > 0) body.append(phoneticLine);

      const playWord = () => speakThai(item.thai, { rate: 1.0, triggerBtn: speakBtn });
      speakBtn.addEventListener("click", playWord);
      body.addEventListener("click", playWord);

      row.append(speakBtn, body);
      fragment.append(row);
    });
    elements.translateBreakdownList.append(fragment);
  }
}

async function toggleSaveSentence(record) {
  const normalized = normalizeTranslationRecord(record);
  if (!normalized) return;

  try {
    if (state.savedSentenceIds.has(normalized.id)) {
      await deleteSavedSentence(normalized.id);
      showToast("已從常用句庫移除");
    } else {
      await putSavedSentence(normalized);
      showToast("已儲存至常用句庫");
    }
    updateSaveSentenceButtonUI();
    renderTranslateHistory();
    renderSavedSentences();
    scheduleAutoSync();
  } catch {
    showToast("儲存常用句失敗，請稍後再試");
  }
}

function saveTranslationToHistory(result) {
  const normalized = normalizeTranslationRecord(result);
  if (!normalized) return;
  const key = normalize(normalized.source);
  state.translateHistory = [
    normalized,
    ...state.translateHistory
      .map(normalizeTranslationRecord)
      .filter((item) => item && normalize(item.source) !== key),
  ].slice(0, 15);
  saveJson(STORAGE_KEYS.translateHistory, state.translateHistory);
  renderTranslateHistory();
}

function renderTranslateHistory() {
  const list = state.translateHistory.map(normalizeTranslationRecord).filter(Boolean);
  elements.translateHistorySection.hidden = list.length === 0;
  elements.translateHistoryList.replaceChildren();

  const fragment = document.createDocumentFragment();
  list.forEach((item) => {
    const row = document.createElement("div");
    row.className = "history-card-row";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "history-card";

    const src = document.createElement("span");
    src.className = "history-source";
    src.textContent = item.source;

    const spokenLine = document.createElement("span");
    spokenLine.className = "history-thai";
    spokenLine.lang = "th";
    spokenLine.textContent = item.spoken?.thai || "";

    btn.append(src, spokenLine);

    if (item.formal?.thai) {
      const formalLine = document.createElement("span");
      formalLine.className = "history-thai-formal";
      formalLine.lang = "th";
      formalLine.textContent = `正式：${item.formal.thai}`;
      btn.append(formalLine);
    }

    btn.addEventListener("click", () => {
      elements.translateInput.value = item.source;
      renderTranslationResult(item, "spoken");
      elements.translateResultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    const starBtn = document.createElement("button");
    const isSaved = state.savedSentenceIds.has(item.id);
    starBtn.type = "button";
    starBtn.className = `favorite-button history-star-btn${isSaved ? " saved" : ""}`;
    starBtn.textContent = isSaved ? "★" : "☆";
    starBtn.setAttribute("aria-label", isSaved ? "從常用句庫移除" : "儲存至常用句庫");
    starBtn.title = isSaved ? "已儲存於常用句庫" : "儲存至常用句庫";
    starBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleSaveSentence(item);
    });

    row.append(btn, starBtn);
    fragment.append(row);
  });
  elements.translateHistoryList.append(fragment);
}

function switchTranslateSubpane(pane) {
  state.translateSubpane = pane === "saved" ? "saved" : "run";
  const isSavedPane = state.translateSubpane === "saved";

  elements.translateSubTabRun.classList.toggle("active", !isSavedPane);
  elements.translateSubTabRun.setAttribute("aria-selected", String(!isSavedPane));
  elements.translateSubTabSaved.classList.toggle("active", isSavedPane);
  elements.translateSubTabSaved.setAttribute("aria-selected", String(isSavedPane));

  elements.translateRunPane.hidden = isSavedPane;
  elements.translateSavedPane.hidden = !isSavedPane;

  if (isSavedPane) {
    renderSavedSentences();
  }
}

function createSavedRegisterRow(labelText, badgeClass, block, query) {
  const wrap = document.createElement("div");
  wrap.className = "saved-register-row";

  const top = document.createElement("div");
  top.className = "saved-register-top";

  const badge = document.createElement("span");
  badge.className = `register-pill ${badgeClass}`;
  badge.textContent = labelText;

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const speakBtn = document.createElement("button");
  const isCached = hasCachedAudioForText(block.thai);
  speakBtn.type = "button";
  speakBtn.className = `card-icon-btn speak-button${isCached ? " cached" : ""}`;
  speakBtn.dataset.ttsText = cleanTtsText(block.thai);
  speakBtn.title = isCached ? "播放發音（已離線快取）" : "播放發音";
  speakBtn.setAttribute("aria-label", `播放${labelText}發音`);
  speakBtn.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4V5Zm4.5 3.5a5 5 0 0 1 0 7"/></svg><span class="cache-dot" aria-hidden="true"></span>';

  const slowBtn = document.createElement("button");
  slowBtn.type = "button";
  slowBtn.className = "card-icon-btn slow-button";
  slowBtn.textContent = "慢";
  slowBtn.title = "0.75x 慢速播放";
  slowBtn.setAttribute("aria-label", `慢速播放${labelText}`);

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "card-icon-btn copy-button";
  copyBtn.title = "複製泰文";
  copyBtn.setAttribute("aria-label", `複製${labelText}`);
  copyBtn.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Zm-3 6H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

  actions.append(speakBtn, slowBtn, copyBtn);
  top.append(badge, actions);

  const thaiBtn = document.createElement("button");
  thaiBtn.type = "button";
  thaiBtn.className = "saved-thai-btn";
  thaiBtn.lang = "th";
  thaiBtn.title = "點按聽發音";
  appendHighlightedText(thaiBtn, block.thai, query);

  speakBtn.addEventListener("click", () => speakThai(block.thai, { rate: 1.0, triggerBtn: speakBtn }));
  thaiBtn.addEventListener("click", () => speakThai(block.thai, { rate: 1.0, triggerBtn: speakBtn }));
  slowBtn.addEventListener("click", () => speakThai(block.thai, { rate: 0.75, triggerBtn: slowBtn }));
  copyBtn.addEventListener("click", () => copyThaiWord(block.thai));

  wrap.append(top, thaiBtn);

  const phoneticParts = [block.romanization, block.cantoneseHint ? `約讀：${block.cantoneseHint}` : ""].filter(Boolean);
  if (phoneticParts.length > 0) {
    const phonetic = document.createElement("p");
    phonetic.className = "saved-phonetic";
    phonetic.textContent = phoneticParts.join(" · ");
    wrap.append(phonetic);
  }

  return wrap;
}

function filterSavedSentences(list, query) {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return list;
  const terms = normalizedQuery.split(" ");
  const strippedQuery = stripThaiTones(normalizedQuery);
  const strippedTerms = strippedQuery.split(" ");
  const hasThai = /[\u0e00-\u0e7f]/.test(normalizedQuery);

  return list.filter((item) => {
    const hay = normalize(
      [
        item.source,
        item.spoken?.thai,
        item.spoken?.romanization,
        item.spoken?.cantoneseHint,
        item.formal?.thai,
        item.formal?.romanization,
        item.formal?.cantoneseHint,
      ].join(" "),
    );
    if (terms.every((t) => hay.includes(t))) return true;
    if (hasThai && strippedQuery) {
      const noToneHay = stripThaiTones(hay);
      return strippedTerms.every((t) => noToneHay.includes(t));
    }
    return false;
  });
}

function renderSavedSentences() {
  const all = state.savedSentences;
  const query = elements.savedSentenceSearchInput.value;
  const hasSaved = all.length > 0;

  elements.savedSentencesCount.textContent = String(all.length);
  elements.savedSentenceSearchWrap.hidden = !hasSaved;
  elements.clearSavedSentenceSearch.hidden = !query;
  elements.savedSentenceList.replaceChildren();

  if (!hasSaved) {
    elements.savedSentenceMeta.textContent = "";
    elements.emptySavedSentences.hidden = false;
    elements.emptySavedSentenceSearch.hidden = true;
    return;
  }

  elements.emptySavedSentences.hidden = true;
  const trimmed = query.trim();
  const visible = trimmed ? filterSavedSentences(all, trimmed) : all;

  elements.savedSentenceMeta.textContent = trimmed
    ? `常用句庫找到 ${visible.length} / ${all.length} 句`
    : `共儲存 ${all.length} 句常用泰文（口語＋正式）`;

  if (visible.length === 0) {
    elements.emptySavedSentenceSearch.hidden = false;
    return;
  }

  elements.emptySavedSentenceSearch.hidden = true;
  const fragment = document.createDocumentFragment();

  visible.forEach((item) => {
    const card = document.createElement("article");
    card.className = "panel saved-sentence-card";

    const header = document.createElement("div");
    header.className = "saved-sentence-header";

    const sourceEl = document.createElement("h3");
    sourceEl.className = "saved-source-title";
    appendHighlightedText(sourceEl, item.source, trimmed);

    const headerActions = document.createElement("div");
    headerActions.className = "saved-header-actions";

    const inspectBtn = document.createElement("button");
    inspectBtn.type = "button";
    inspectBtn.className = "text-button";
    inspectBtn.textContent = "看拆解";
    inspectBtn.addEventListener("click", () => {
      elements.translateInput.value = item.source;
      renderTranslationResult(item, "spoken");
      switchTranslateSubpane("run");
      elements.translateResultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "favorite-button saved";
    removeBtn.textContent = "★";
    removeBtn.title = "從常用句庫移除";
    removeBtn.setAttribute("aria-label", `移除 ${item.source}`);
    removeBtn.addEventListener("click", () => toggleSaveSentence(item));

    headerActions.append(inspectBtn, removeBtn);
    header.append(sourceEl, headerActions);
    card.append(header);

    const registersWrap = document.createElement("div");
    registersWrap.className = "saved-registers";

    if (item.spoken) {
      registersWrap.append(createSavedRegisterRow("口語", "spoken", item.spoken, trimmed));
    }
    if (item.formal) {
      registersWrap.append(createSavedRegisterRow("正式", "formal", item.formal, trimmed));
    }

    card.append(registersWrap);
    fragment.append(card);
  });

  elements.savedSentenceList.append(fragment);
}

async function runCantoneseTranslation() {
  const source = elements.translateInput.value.trim();
  if (!source) {
    showToast("請先輸入一句廣東話");
    elements.translateInput.focus();
    return;
  }

  // If offline, check saved sentences or local history for an exact match
  if (!navigator.onLine) {
    const cached =
      state.savedSentences.find((item) => normalize(item.source) === normalize(source)) ||
      state.translateHistory.map(normalizeTranslationRecord).find((item) => item && normalize(item.source) === normalize(source));
    if (cached) {
      renderTranslationResult(cached);
      showToast("離線模式：已載入本機翻譯紀錄");
      return;
    }
    showToast("目前為離線狀態，無法呼叫 DeepSeek 翻譯");
    return;
  }

  if (!isDeepseekConfigured()) {
    showToast("請先喺「詞庫」頁輸入 DeepSeek API Key");
    openDeepseekSettings();
    return;
  }

  if (translateAbortController) {
    translateAbortController.abort();
  }
  const controller = new AbortController();
  translateAbortController = controller;

  elements.runTranslateBtn.disabled = true;
  elements.runTranslateBtn.textContent = "翻譯中...";
  elements.translateLoading.hidden = false;

  try {
    const result = await callDeepseekDualThai(source, controller.signal);
    if (controller.signal.aborted) return;
    renderTranslationResult(result, "spoken");
    saveTranslationToHistory(result);
    // If this sentence was already saved in the sentence bank, update it with the latest dual-register version
    if (state.savedSentenceIds.has(result.id)) {
      await putSavedSentence(result);
      renderSavedSentences();
      scheduleAutoSync();
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    showToast(error instanceof Error ? error.message : "翻譯失敗，請稍後再試");
  } finally {
    if (translateAbortController === controller) {
      translateAbortController = null;
    }
    elements.translateLoading.hidden = true;
    elements.runTranslateBtn.disabled = false;
    elements.runTranslateBtn.textContent = "翻譯（口語＋正式）";
  }
}

async function testDeepseekTranslation() {
  saveDeepseekSettingsFromInputs({ silent: true });
  if (!isDeepseekConfigured()) {
    showToast("請先輸入 DeepSeek API Key");
    elements.deepseekApiKey.focus();
    return;
  }

  elements.testDeepseekBtn.disabled = true;
  elements.testDeepseekBtn.textContent = "測試中...";
  try {
    const result = await callDeepseekDualThai("唔該唔好加辣");
    const formalPreview = result.formal?.thai ? `｜正式：${result.formal.thai}` : "";
    showToast(`測試成功！口語：${result.spoken.thai}${formalPreview}`);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "測試翻譯失敗");
  } finally {
    elements.testDeepseekBtn.disabled = false;
    elements.testDeepseekBtn.textContent = "測試翻譯";
  }
}

function openDeepseekSettings() {
  switchView("libraryView");
  window.setTimeout(() => {
    elements.deepseekSettingsCard?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (!state.deepseek.apiKey.trim()) {
      elements.deepseekApiKey?.focus();
    }
  }, 120);
}

/* ==================== Cross-Device Sync (GitHub Gist + JSON Backup) ==================== */

function isSyncConfigured() {
  return Boolean(state.sync.token.trim());
}

function getGithubApiBase() {
  const custom = (state.sync.apiBaseUrl || "").trim().replace(/\/+$/, "");
  return custom || "https://api.github.com";
}

function pruneTombstones(tombstones) {
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  const cleaned = {};
  if (tombstones && typeof tombstones === "object") {
    Object.entries(tombstones).forEach(([id, ts]) => {
      const num = Number(ts) || 0;
      if (num > cutoff) cleaned[id] = num;
    });
  }
  return cleaned;
}

function buildLocalSyncPayload() {
  const cleanedTombstones = pruneTombstones(state.deletedSentences);
  const favoritesMap = {};
  Object.entries(state.favoriteMeta).forEach(([id, entry]) => {
    if (entry && typeof entry.saved === "boolean") {
      favoritesMap[id] = {
        saved: entry.saved,
        updatedAt: Number(entry.updatedAt) || 1,
      };
    }
  });
  state.favorites.forEach((id) => {
    if (!favoritesMap[id]) {
      favoritesMap[id] = { saved: true, updatedAt: 1 };
    }
  });

  return {
    version: 1,
    updatedAt: Date.now(),
    savedSentences: state.savedSentences.map(normalizeTranslationRecord).filter(Boolean),
    deletedSentences: cleanedTombstones,
    favorites: favoritesMap,
  };
}

function normalizeRemoteFavorites(rawFavorites) {
  const map = {};
  if (Array.isArray(rawFavorites)) {
    rawFavorites.forEach((id) => {
      if (typeof id === "string") map[id] = { saved: true, updatedAt: 1 };
    });
  } else if (rawFavorites && typeof rawFavorites === "object") {
    Object.entries(rawFavorites).forEach(([id, entry]) => {
      if (entry && typeof entry === "object" && typeof entry.saved === "boolean") {
        map[id] = { saved: entry.saved, updatedAt: Number(entry.updatedAt) || 1 };
      }
    });
  }
  return map;
}

function mergeSyncPayloads(localPayload, remotePayload) {
  const remoteSentences = Array.isArray(remotePayload?.savedSentences)
    ? remotePayload.savedSentences.map(normalizeTranslationRecord).filter(Boolean)
    : [];
  const localSentences = Array.isArray(localPayload?.savedSentences)
    ? localPayload.savedSentences.map(normalizeTranslationRecord).filter(Boolean)
    : [];

  const localById = new Map(localSentences.map((s) => [s.id, s]));
  const remoteById = new Map(remoteSentences.map((s) => [s.id, s]));
  const localDel = localPayload?.deletedSentences || {};
  const remoteDel = remotePayload?.deletedSentences || {};

  const allSentenceIds = new Set([
    ...localById.keys(),
    ...remoteById.keys(),
    ...Object.keys(localDel),
    ...Object.keys(remoteDel),
  ]);

  const mergedSentences = [];
  const mergedDeleted = {};

  allSentenceIds.forEach((id) => {
    const lItem = localById.get(id) || null;
    const rItem = remoteById.get(id) || null;
    const lSavedAt = lItem ? Number(lItem.savedAt || lItem.createdAt || 1) : 0;
    const rSavedAt = rItem ? Number(rItem.savedAt || rItem.createdAt || 1) : 0;
    const maxSavedAt = Math.max(lSavedAt, rSavedAt);
    const maxDeletedAt = Math.max(Number(localDel[id]) || 0, Number(remoteDel[id]) || 0);

    if (maxDeletedAt > maxSavedAt) {
      mergedDeleted[id] = maxDeletedAt;
      return;
    }

    let winner = null;
    if (lItem && rItem) {
      if (lSavedAt > rSavedAt) {
        winner = lItem;
      } else if (rSavedAt > lSavedAt) {
        winner = rItem;
      } else {
        winner = rItem.formal && !lItem.formal ? rItem : lItem;
      }
    } else {
      winner = lItem || rItem;
    }

    if (winner) {
      mergedSentences.push({ ...winner, savedAt: maxSavedAt || Date.now() });
    }
  });

  mergedSentences.sort((a, b) => (b.savedAt || b.createdAt || 0) - (a.savedAt || a.createdAt || 0));

  const localFavs = normalizeRemoteFavorites(localPayload?.favorites);
  const remoteFavs = normalizeRemoteFavorites(remotePayload?.favorites);
  const allFavIds = new Set([...Object.keys(localFavs), ...Object.keys(remoteFavs)]);
  const mergedFavMeta = {};

  allFavIds.forEach((id) => {
    const l = localFavs[id];
    const r = remoteFavs[id];
    if (l && r) {
      mergedFavMeta[id] = l.updatedAt >= r.updatedAt ? l : r;
    } else {
      mergedFavMeta[id] = l || r;
    }
  });

  return {
    version: 1,
    updatedAt: Date.now(),
    savedSentences: mergedSentences,
    deletedSentences: pruneTombstones(mergedDeleted),
    favorites: mergedFavMeta,
  };
}

function canonicalSyncFingerprint(payload) {
  const sentences = (payload.savedSentences || [])
    .map((s) => `${s.id}:${s.savedAt || 0}:${s.spoken?.thai || ""}:${s.formal?.thai || ""}`)
    .sort();
  const deleted = Object.entries(payload.deletedSentences || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v}`);
  const favs = Object.entries(normalizeRemoteFavorites(payload.favorites))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v.saved ? 1 : 0}:${v.updatedAt}`);
  return JSON.stringify({ sentences, deleted, favs });
}

async function applyMergedPayloadLocally(merged) {
  await replaceSavedSentencesStore(merged.savedSentences);
  state.deletedSentences = merged.deletedSentences || {};
  saveJson(STORAGE_KEYS.deletedSentences, state.deletedSentences);

  state.favoriteMeta = merged.favorites || {};
  state.favorites = new Set(
    Object.entries(state.favoriteMeta)
      .filter(([, entry]) => entry.saved)
      .map(([id]) => id),
  );
  saveJson(STORAGE_KEYS.favoriteMeta, state.favoriteMeta);
  saveJson(STORAGE_KEYS.favorites, [...state.favorites]);

  updateSaveSentenceButtonUI();
  renderSavedSentences();
  renderTranslateHistory();
  renderFavorites();
  renderSearch();
  updateDeckCounts();
}

function formatSyncTime(timestamp) {
  if (!timestamp) return "尚未同步";
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 60) return "剛剛";
  return new Intl.DateTimeFormat("zh-HK", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

function syncCloudUI({ syncing = false } = {}) {
  elements.syncGithubToken.value = state.sync.token;
  elements.syncGistId.value = state.sync.gistId;
  elements.syncAutoToggle.checked = Boolean(state.sync.autoSync);

  const configured = isSyncConfigured();
  const timeText = formatSyncTime(state.sync.lastSyncedAt);

  if (syncing) {
    elements.syncStatusBadge.textContent = "同步中...";
    elements.syncStatusBadge.classList.add("active");
    elements.syncLastInfo.textContent = "正在與 GitHub Gist 雙向同步...";
    elements.savedSyncDot.classList.add("online", "syncing");
    elements.savedSyncStatusText.textContent = "正在同步雲端常用句庫...";
    elements.savedSyncActionBtn.textContent = "同步中...";
    elements.savedSyncActionBtn.disabled = true;
    elements.saveAndSyncBtn.disabled = true;
    elements.syncNowBtn.disabled = true;
    return;
  }

  elements.saveAndSyncBtn.disabled = false;
  elements.syncNowBtn.disabled = false;
  elements.savedSyncActionBtn.disabled = false;
  elements.savedSyncDot.classList.remove("syncing");

  if (configured) {
    elements.syncStatusBadge.textContent = state.sync.gistId ? "已連線" : "已設 Token";
    elements.syncStatusBadge.classList.add("active");
    elements.syncLastInfo.textContent = `同步範圍：常用句庫 (${state.savedSentences.length}) ＋ 收藏 (${state.favorites.size}) · 上次同步：${timeText}`;
    elements.savedSyncDot.classList.add("online");
    elements.savedSyncStatusText.textContent = `GitHub 雲端已啟用 · 上次同步：${timeText}`;
    elements.savedSyncActionBtn.textContent = "立即同步";
  } else {
    elements.syncStatusBadge.textContent = "未設定";
    elements.syncStatusBadge.classList.remove("active");
    elements.syncLastInfo.textContent = "同步範圍：常用句庫＋收藏詞彙 · 尚未同步";
    elements.savedSyncDot.classList.remove("online");
    elements.savedSyncStatusText.textContent = "尚未啟用雲端同步（僅存本機）";
    elements.savedSyncActionBtn.textContent = "設定跨裝置同步";
  }
}

function saveSyncSettingsFromInputs() {
  state.sync = {
    ...state.sync,
    token: elements.syncGithubToken.value.trim(),
    gistId: elements.syncGistId.value.trim(),
    autoSync: elements.syncAutoToggle.checked,
  };
  saveJson(STORAGE_KEYS.sync, state.sync);
  syncCloudUI();
}

function scheduleAutoSync() {
  if (!isSyncConfigured() || !state.sync.autoSync || !navigator.onLine) return;
  window.clearTimeout(syncDebounceTimer);
  syncDebounceTimer = window.setTimeout(() => {
    syncWithGitHubGist({ silent: true });
  }, 1400);
}

async function githubGistRequest(path, { method = "GET", body = null } = {}) {
  const token = state.sync.token.trim();
  const url = `${getGithubApiBase()}${path}`;
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let message = "";
    try {
      const err = await response.json();
      message = err?.message || "";
    } catch {
      // ignore
    }
    const error = new Error(
      response.status === 401
        ? "GitHub Token 無效或已過期"
        : response.status === 403
          ? "GitHub Token 缺少 gist 權限或達速率上限"
          : response.status === 404
            ? "找不到指定的 Gist（請確認權限或清空 Gist ID 重新建立）"
            : message || `GitHub 同步錯誤 (${response.status})`,
    );
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function readRemoteGistPayload(gist) {
  const file = gist?.files?.[SYNC_FILENAME];
  if (!file) return null;

  let text = file.content;
  if (file.truncated && file.raw_url) {
    const rawResp = await fetch(file.raw_url);
    if (rawResp.ok) text = await rawResp.text();
  }
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function syncWithGitHubGist({ silent = false } = {}) {
  if (!isSyncConfigured()) {
    if (!silent) {
      showToast("請先輸入 GitHub Token");
      openSyncSettings();
    }
    return false;
  }
  if (!navigator.onLine) {
    if (!silent) showToast("目前為離線狀態，恢復連線後將自動同步");
    return false;
  }
  if (isSyncing) {
    pendingResync = true;
    return false;
  }

  isSyncing = true;
  pendingResync = false;
  syncCloudUI({ syncing: true });

  try {
    let remoteGist = null;

    // 1. Fetch existing Gist by ID if already bound
    if (state.sync.gistId) {
      try {
        remoteGist = await githubGistRequest(`/gists/${encodeURIComponent(state.sync.gistId)}`);
      } catch (err) {
        if (err?.status === 404) {
          state.sync.gistId = "";
        } else {
          throw err;
        }
      }
    }

    // 2. Auto-discover existing private sync Gist in user's account
    if (!remoteGist) {
      const gists = await githubGistRequest("/gists?per_page=100");
      const found = Array.isArray(gists) ? gists.find((g) => g?.files && g.files[SYNC_FILENAME]) : null;
      if (found) {
        state.sync.gistId = found.id;
        remoteGist = await githubGistRequest(`/gists/${encodeURIComponent(found.id)}`);
      }
    }

    const localPayload = buildLocalSyncPayload();

    if (remoteGist) {
      const remotePayload = await readRemoteGistPayload(remoteGist);
      const merged = remotePayload ? mergeSyncPayloads(localPayload, remotePayload) : localPayload;

      await applyMergedPayloadLocally(merged);

      // Only PATCH GitHub if merged state differs from remote
      const remoteFp = remotePayload ? canonicalSyncFingerprint(remotePayload) : "";
      const mergedFp = canonicalSyncFingerprint(merged);
      if (remoteFp !== mergedFp) {
        await githubGistRequest(`/gists/${encodeURIComponent(remoteGist.id)}`, {
          method: "PATCH",
          body: {
            files: {
              [SYNC_FILENAME]: {
                content: JSON.stringify(merged, null, 2),
              },
            },
          },
        });
      }
      state.sync.gistId = remoteGist.id;
    } else {
      // 3. First-time setup: create a new Secret (private) Gist
      const created = await githubGistRequest("/gists", {
        method: "POST",
        body: {
          description: "泰語快查 - 跨裝置雲端同步（常用句庫與收藏詞彙）",
          public: false,
          files: {
            [SYNC_FILENAME]: {
              content: JSON.stringify(localPayload, null, 2),
            },
          },
        },
      });
      state.sync.gistId = created.id;
    }

    state.sync.lastSyncedAt = Date.now();
    saveJson(STORAGE_KEYS.sync, state.sync);

    if (!silent) {
      showToast(`雲端同步完成！常用句 ${state.savedSentences.length} 句 · 收藏 ${state.favorites.size} 個`);
    }
    return true;
  } catch (error) {
    if (!silent) {
      showToast(error instanceof Error ? error.message : "雲端同步失敗，請稍後再試");
    }
    return false;
  } finally {
    isSyncing = false;
    syncCloudUI({ syncing: false });
    if (pendingResync && navigator.onLine) {
      pendingResync = false;
      scheduleAutoSync();
    }
  }
}

function openSyncSettings() {
  switchView("libraryView");
  window.setTimeout(() => {
    elements.syncSettingsCard?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (!state.sync.token.trim()) {
      elements.syncGithubToken?.focus();
    }
  }, 120);
}

function exportSyncBackupJson() {
  const payload = buildLocalSyncPayload();
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);

  const link = document.createElement("a");
  link.href = url;
  link.download = `thai-dictionary-backup-${dateStr}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  showToast(`已匯出備份（常用句 ${payload.savedSentences.length} 句 · 收藏 ${state.favorites.size} 個）`);
}

async function importSyncBackupJson(file) {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || (!Array.isArray(parsed.savedSentences) && !parsed.favorites)) {
      throw new Error("檔案格式不正確，請選擇由「泰語快查」匯出的 JSON 備份檔。");
    }

    const localPayload = buildLocalSyncPayload();
    const merged = mergeSyncPayloads(localPayload, parsed);
    await applyMergedPayloadLocally(merged);
    syncCloudUI();
    scheduleAutoSync();

    showDialog(
      "備份已合併還原",
      `目前共有 ${state.savedSentences.length} 句常用句及 ${state.favorites.size} 個收藏詞彙（已與現有資料智能合併）。`,
      true,
    );
  } catch (error) {
    showDialog("無法匯入備份", error instanceof Error ? error.message : "請確認 JSON 檔案格式後再試。", false);
  } finally {
    elements.backupJsonInput.value = "";
  }
}

/* ==================== Recents, Library, Theme & Navigation ==================== */

function addRecent(query) {
  const value = query.trim();
  if (!value) return;
  state.recents = [value, ...state.recents.filter((item) => normalize(item) !== normalize(value))].slice(0, 8);
  saveJson(STORAGE_KEYS.recents, state.recents);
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
  syncTtsSettingsUI();
  syncDeepseekSettingsUI();
  syncCloudUI();
}

function applyTheme(theme) {
  state.theme = theme;
  saveJson(STORAGE_KEYS.theme, theme);

  if (theme === "system") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", theme);
  }

  elements.themeButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.theme === theme);
  });
}

async function importCsv(file) {
  try {
    const text = await readCsvFileText(file);
    const parsed = entriesFromCsv(text);
    if (
      state.entries.length > 0 &&
      !window.confirm(`將以 ${parsed.entries.length} 個詞彙取代目前詞庫，是否繼續？`)
    ) {
      return;
    }

    const previousEntries = state.entries;
    await replaceLibrary(parsed.entries, file.name);
    migrateFavoritesForNewEntries(previousEntries, parsed.entries);
    updateLibraryDetails();
    renderSearch();
    renderFavorites();
    buildFlashcardSession({ shuffle: true });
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
    if (elements.importDialog.open) elements.importDialog.close();
    elements.importDialog.showModal();
  } else {
    window.alert(`${title}\n\n${message}`);
  }
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("visible");
  toastTimer = window.setTimeout(() => elements.toast.classList.remove("visible"), 2200);
}

function switchView(viewId) {
  state.activeView = viewId;
  stopCurrentPlayback();

  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === viewId));
  document.querySelectorAll(".nav-item").forEach((button) => {
    const active = button.dataset.view === viewId;
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  });

  if (viewId === "translateView") {
    syncDeepseekSettingsUI();
    syncCloudUI();
    renderTranslateHistory();
    renderSavedSentences();
  }
  if (viewId === "favoritesView") renderFavorites();
  if (viewId === "libraryView") updateLibraryDetails();
  if (viewId === "flashcardsView") {
    if (state.flashcards.queue.length === 0) {
      // Auto-select "all" if favorites is empty but library has entries
      if (state.flashcards.deckType === "favorites" && getFavoriteEntries().length === 0 && state.entries.length > 0) {
        state.flashcards.deckType = "all";
      }
      buildFlashcardSession({ shuffle: true });
    } else {
      renderFlashcards({ autoPlayListen: false });
    }
  }
  if (viewId === "searchView") window.setTimeout(() => elements.searchInput.focus(), 50);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateNetworkStatus() {
  const online = navigator.onLine;
  elements.networkStatus.classList.toggle("offline", !online);
  elements.networkStatus.lastElementChild.textContent = online ? "可離線使用" : "離線模式";
}

/* ==================== Event Binding ==================== */

function bindEvents() {
  // Search view
  elements.searchInput.addEventListener("input", () => {
    elements.clearSearch.hidden = !elements.searchInput.value;
    window.clearTimeout(searchDebounceTimer);
    searchDebounceTimer = window.setTimeout(renderSearch, 90);
  });
  elements.searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      addRecent(elements.searchInput.value);
      elements.searchInput.blur();
    }
  });
  elements.clearSearch.addEventListener("click", () => {
    elements.searchInput.value = "";
    renderSearch();
    elements.searchInput.focus();
  });
  elements.clearRecent.addEventListener("click", () => {
    state.recents = [];
    saveJson(STORAGE_KEYS.recents, state.recents);
    renderRecents();
  });

  // Favorites view (in-page search + quick launch flashcards)
  elements.favoriteSearchInput.addEventListener("input", () => {
    elements.clearFavoriteSearch.hidden = !elements.favoriteSearchInput.value;
    renderFavorites();
  });
  elements.clearFavoriteSearch.addEventListener("click", () => {
    elements.favoriteSearchInput.value = "";
    renderFavorites();
    elements.favoriteSearchInput.focus();
  });
  elements.startFavoritesFlashcards.addEventListener("click", () => {
    state.flashcards.deckType = "favorites";
    buildFlashcardSession({ shuffle: true });
    switchView("flashcardsView");
  });

  // Flashcards view
  elements.deckFavoritesBtn.addEventListener("click", () => {
    state.flashcards.deckType = "favorites";
    buildFlashcardSession({ shuffle: true });
  });
  elements.deckAllBtn.addEventListener("click", () => {
    state.flashcards.deckType = "all";
    buildFlashcardSession({ shuffle: true });
  });
  elements.modeReadBtn.addEventListener("click", () => {
    state.flashcards.mode = "read";
    state.flashcards.flipped = false;
    renderFlashcards({ autoPlayListen: false });
  });
  elements.modeListenBtn.addEventListener("click", () => {
    state.flashcards.mode = "listen";
    state.flashcards.flipped = false;
    renderFlashcards({ autoPlayListen: true });
  });
  elements.shuffleDeckBtn.addEventListener("click", () => {
    buildFlashcardSession({ shuffle: true });
    showToast("已重新洗牌");
  });
  elements.resetDeckBtn.addEventListener("click", () => {
    buildFlashcardSession({ shuffle: false });
    showToast("已重設本輪進度");
  });

  elements.flashcardCard.addEventListener("click", (event) => {
    if (event.target.closest("button")) return;
    flipFlashcard();
  });
  elements.flashcardCard.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      flipFlashcard();
    }
  });
  elements.fcRevealBtn.addEventListener("click", flipFlashcard);
  elements.fcAgainBtn.addEventListener("click", () => gradeFlashcard(false));
  elements.fcKnownBtn.addEventListener("click", () => gradeFlashcard(true));
  elements.fcFavoriteBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    const current = getCurrentFlashcard();
    if (current) toggleFavorite(current.id);
  });

  const bindFlashcardAudio = (btn, rate) => {
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      const current = getCurrentFlashcard();
      if (current) speakThai(current.title, { rate, triggerBtn: btn });
    });
  };
  bindFlashcardAudio(elements.fcPlayBtn, 1.0);
  bindFlashcardAudio(elements.fcSlowBtn, 0.75);
  bindFlashcardAudio(elements.fcBackPlayBtn, 1.0);
  bindFlashcardAudio(elements.fcBackSlowBtn, 0.75);

  elements.fcReviewMissedBtn.addEventListener("click", () => {
    const missedEntries = state.entries.filter((entry) => state.flashcards.againIds.has(entry.id));
    buildFlashcardSession({ shuffle: true, entriesOverride: missedEntries, reviewingMissedOnly: true });
  });
  elements.fcRestartBtn.addEventListener("click", () => {
    buildFlashcardSession({ shuffle: true });
  });
  elements.emptyFlashcardsAction.addEventListener("click", () => {
    if (elements.emptyFlashcardsAction.dataset.action === "go-library") {
      switchView("libraryView");
    } else {
      state.flashcards.deckType = "all";
      buildFlashcardSession({ shuffle: true });
    }
  });

  // Desktop keyboard shortcuts while in flashcards view
  document.addEventListener("keydown", (event) => {
    if (state.activeView !== "flashcardsView") return;
    if (event.target.closest("input, textarea, select")) return;
    if (elements.importDialog.open) return;
    const current = getCurrentFlashcard();
    if (!current) return;

    if (event.key === " " || event.key === "Enter") {
      if (document.activeElement !== elements.flashcardCard) {
        event.preventDefault();
        flipFlashcard();
      }
    } else if (event.key.toLowerCase() === "r") {
      event.preventDefault();
      speakThai(current.title, { rate: 1.0, triggerBtn: state.flashcards.flipped ? elements.fcBackPlayBtn : elements.fcPlayBtn });
    } else if (state.flashcards.flipped && (event.key === "ArrowLeft" || event.key === "1")) {
      event.preventDefault();
      gradeFlashcard(false);
    } else if (state.flashcards.flipped && (event.key === "ArrowRight" || event.key === "2")) {
      event.preventDefault();
      gradeFlashcard(true);
    }
  });

  // ElevenLabs TTS settings
  elements.toggleApiKeyVisibility.addEventListener("click", () => {
    const isPassword = elements.elevenApiKey.type === "password";
    elements.elevenApiKey.type = isPassword ? "text" : "password";
    elements.toggleApiKeyVisibility.textContent = isPassword ? "隱藏" : "顯示";
  });
  elements.fetchVoicesBtn.addEventListener("click", fetchElevenLabsVoices);
  elements.elevenVoiceSelect.addEventListener("change", () => {
    if (elements.elevenVoiceSelect.value) {
      elements.elevenVoiceId.value = elements.elevenVoiceSelect.value;
    }
  });
  elements.elevenVoiceId.addEventListener("input", () => {
    const val = elements.elevenVoiceId.value.trim();
    elements.elevenVoiceSelect.value = state.voices.some((v) => v.id === val) ? val : "";
  });
  elements.saveTtsBtn.addEventListener("click", () => saveTtsSettingsFromInputs());
  elements.testTtsBtn.addEventListener("click", () => {
    saveTtsSettingsFromInputs({ silent: true });
    speakThai("สวัสดีครับ", { rate: 1.0, triggerBtn: elements.testTtsBtn });
  });
  elements.ttsFallbackToggle.addEventListener("change", () => {
    state.tts.fallbackToSystem = elements.ttsFallbackToggle.checked;
    saveJson(STORAGE_KEYS.tts, state.tts);
  });
  elements.preloadFavoritesAudioBtn.addEventListener("click", preloadFavoritesAudio);
  elements.cancelPreloadBtn.addEventListener("click", () => {
    if (preloadAbortController) preloadAbortController.abort();
  });
  elements.clearAudioCacheBtn.addEventListener("click", async () => {
    if (state.audioCacheCount === 0) return;
    if (!window.confirm(`確定要清除本機全部 ${state.audioCacheCount} 個已快取發音？之後再聽需要重新向 ElevenLabs 取得。`)) {
      return;
    }
    await clearAudioCacheStore();
    showToast("已清除本機音訊快取");
  });

  // Translate view (Cantonese -> Spoken & Formal Thai + Saved Sentences)
  elements.translateSetupBadge.addEventListener("click", openDeepseekSettings);
  elements.translateSubTabRun.addEventListener("click", () => switchTranslateSubpane("run"));
  elements.translateSubTabSaved.addEventListener("click", () => switchTranslateSubpane("saved"));
  elements.goToTranslateRunBtn.addEventListener("click", () => {
    switchTranslateSubpane("run");
    elements.translateInput.focus();
  });

  document.querySelectorAll(".example-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      elements.translateInput.value = chip.dataset.sample || "";
      elements.translateInput.focus();
      if (isDeepseekConfigured()) {
        runCantoneseTranslation();
      }
    });
  });
  elements.translateInput.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      runCantoneseTranslation();
    }
  });
  elements.runTranslateBtn.addEventListener("click", runCantoneseTranslation);
  elements.clearTranslateBtn.addEventListener("click", () => {
    elements.translateInput.value = "";
    elements.translateInput.focus();
  });

  elements.registerSpokenBtn.addEventListener("click", () => {
    if (state.currentTranslation) renderTranslationResult(state.currentTranslation, "spoken");
  });
  elements.registerFormalBtn.addEventListener("click", () => {
    if (state.currentTranslation?.formal) {
      renderTranslationResult(state.currentTranslation, "formal");
    } else {
      showToast("呢條舊紀錄只有口語版，重新按「翻譯」就會同時生成正式版");
    }
  });
  elements.saveSentenceBtn.addEventListener("click", () => {
    if (state.currentTranslation) toggleSaveSentence(state.currentTranslation);
  });
  elements.copyTranslateThaiBtn.addEventListener("click", () => {
    const active = getActiveRegisterData();
    if (active?.thai) copyThaiWord(active.thai);
  });
  elements.translateThaiOutputBtn.addEventListener("click", () => {
    const active = getActiveRegisterData();
    if (active?.thai) {
      speakThai(active.thai, { rate: 1.0, triggerBtn: elements.translatePlayBtn });
    }
  });
  elements.translatePlayBtn.addEventListener("click", () => {
    const active = getActiveRegisterData();
    if (active?.thai) {
      speakThai(active.thai, { rate: 1.0, triggerBtn: elements.translatePlayBtn });
    }
  });
  elements.translateSlowBtn.addEventListener("click", () => {
    const active = getActiveRegisterData();
    if (active?.thai) {
      speakThai(active.thai, { rate: 0.75, triggerBtn: elements.translateSlowBtn });
    }
  });

  const switchToOtherRegister = () => {
    if (!state.currentTranslation) return;
    const next = state.translateRegister === "spoken" ? "formal" : "spoken";
    renderTranslationResult(state.currentTranslation, next);
  };
  elements.translateCompareSwitchBtn.addEventListener("click", switchToOtherRegister);
  elements.translateCompareTextBtn.addEventListener("click", switchToOtherRegister);
  elements.translateComparePlayBtn.addEventListener("click", () => {
    const otherRegister = state.translateRegister === "spoken" ? "formal" : "spoken";
    const other = getActiveRegisterData(state.currentTranslation, otherRegister);
    if (other?.thai) {
      speakThai(other.thai, { rate: 1.0, triggerBtn: elements.translateComparePlayBtn });
    }
  });

  elements.clearTranslateHistoryBtn.addEventListener("click", () => {
    if (!window.confirm("確定要清除全部最近翻譯紀錄？（已儲存於「常用句庫」的句子不會受影響）")) return;
    state.translateHistory = [];
    saveJson(STORAGE_KEYS.translateHistory, []);
    renderTranslateHistory();
    showToast("已清除最近翻譯紀錄");
  });

  elements.savedSentenceSearchInput.addEventListener("input", () => {
    elements.clearSavedSentenceSearch.hidden = !elements.savedSentenceSearchInput.value;
    renderSavedSentences();
  });
  elements.clearSavedSentenceSearch.addEventListener("click", () => {
    elements.savedSentenceSearchInput.value = "";
    renderSavedSentences();
    elements.savedSentenceSearchInput.focus();
  });

  // DeepSeek API settings
  elements.toggleDeepseekKeyVisibility.addEventListener("click", () => {
    const isPassword = elements.deepseekApiKey.type === "password";
    elements.deepseekApiKey.type = isPassword ? "text" : "password";
    elements.toggleDeepseekKeyVisibility.textContent = isPassword ? "隱藏" : "顯示";
  });
  elements.fetchDeepseekModelsBtn.addEventListener("click", fetchDeepseekModels);
  elements.saveDeepseekBtn.addEventListener("click", () => saveDeepseekSettingsFromInputs());
  elements.testDeepseekBtn.addEventListener("click", testDeepseekTranslation);

  // Cross-Device Cloud Sync (GitHub Gist + JSON Backup)
  elements.savedSyncActionBtn.addEventListener("click", () => {
    if (isSyncConfigured()) {
      syncWithGitHubGist({ silent: false });
    } else {
      openSyncSettings();
    }
  });
  elements.toggleSyncTokenVisibility.addEventListener("click", () => {
    const isPassword = elements.syncGithubToken.type === "password";
    elements.syncGithubToken.type = isPassword ? "text" : "password";
    elements.toggleSyncTokenVisibility.textContent = isPassword ? "隱藏" : "顯示";
  });
  elements.saveAndSyncBtn.addEventListener("click", async () => {
    saveSyncSettingsFromInputs();
    if (!isSyncConfigured()) {
      showToast("已清除雲端同步 Token（僅保留本機資料）");
      return;
    }
    await syncWithGitHubGist({ silent: false });
  });
  elements.syncNowBtn.addEventListener("click", () => {
    saveSyncSettingsFromInputs();
    syncWithGitHubGist({ silent: false });
  });
  elements.syncAutoToggle.addEventListener("change", () => {
    state.sync.autoSync = elements.syncAutoToggle.checked;
    saveJson(STORAGE_KEYS.sync, state.sync);
  });
  elements.exportBackupBtn.addEventListener("click", exportSyncBackupJson);
  elements.importBackupBtn.addEventListener("click", () => elements.backupJsonInput.click());
  elements.backupJsonInput.addEventListener("change", () => {
    const [file] = elements.backupJsonInput.files;
    if (file) importSyncBackupJson(file);
  });

  // CSV Import & General Settings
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
    saveJson(STORAGE_KEYS.searchRemarks, state.searchRemarks);
    renderSearch();
    renderFavorites();
  });
  elements.themeButtons.forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.theme));
  });
  elements.dialogClose.addEventListener("click", () => elements.importDialog.close());
  window.addEventListener("online", () => {
    updateNetworkStatus();
    if (isSyncConfigured() && state.sync.autoSync) {
      syncWithGitHubGist({ silent: true });
    }
  });
  window.addEventListener("offline", updateNetworkStatus);
  const isStandalone = () =>
    window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  const updateInstallButtonUI = () => {
    if (isStandalone()) {
      elements.installButton.hidden = true;
      return;
    }
    elements.installButton.hidden = false;
    elements.installButton.textContent = state.deferredInstallPrompt
      ? "一鍵安裝到主畫面（桌面 App）"
      : "安裝到主畫面（桌面 App）";
  };

  updateInstallButtonUI();

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    updateInstallButtonUI();
  });

  window.addEventListener("appinstalled", () => {
    state.deferredInstallPrompt = null;
    elements.installButton.hidden = true;
    showToast("已成功安裝「泰語快查」到主畫面！");
  });

  elements.installButton.addEventListener("click", async () => {
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      if (choice?.outcome === "accepted") {
        elements.installButton.hidden = true;
      } else {
        updateInstallButtonUI();
      }
      return;
    }

    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/i.test(ua);
    const isAndroid = /Android/i.test(ua);

    if (isIOS) {
      showDialog(
        "安裝到 iPhone / iPad 主畫面",
        "請用 Safari 開啟本網址，按底部中間的「分享（↑）」圖示，向下滑選擇「加入主畫面」，再按右上角「新增」即可。",
        true,
      );
    } else if (isAndroid) {
      showDialog(
        "安裝到 Android 主畫面",
        "請確認以正式版 Chrome 開啟（勿用 WhatsApp／IG 內置瀏覽器或無痕模式），重新整理一次頁面後，按右上角「⋮」→「加到主畫面」→「安裝」。",
        true,
      );
    } else {
      showDialog(
        "安裝到電腦桌面",
        "請在 Chrome 或 Edge 網址列最右側按「安裝」圖示（或右上角選單 → 儲存並分享 → 安裝網頁應用程式）。",
        true,
      );
    }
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
  applyTheme(state.theme);
  bindEvents();
  updateNetworkStatus();
  await registerServiceWorker();
  try {
    await loadLibrary();
    await loadSavedSentences();
    await refreshAudioCacheIndex();
  } catch {
    showDialog("無法讀取詞庫", "瀏覽器未能開啟本機儲存空間，請確認沒有使用無痕模式。", false);
  }
  updateLibraryDetails();
  renderSearch();
  renderFavorites();
  renderTranslateHistory();
  renderSavedSentences();
  buildFlashcardSession({ shuffle: true });

  // Silently sync with GitHub Gist in background on startup
  if (isSyncConfigured() && state.sync.autoSync && navigator.onLine) {
    syncWithGitHubGist({ silent: true });
  }
}

initialize();
