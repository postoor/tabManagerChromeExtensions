// ── Translations ────────────────────────────────────────────────────────────
export const TRANSLATIONS = {
  en: {
    allCollections: 'All Collections',
    myCollections: 'My Collections',
    searchPlaceholder: 'Search...',
    import: 'Import',
    export: 'Export',
    openTabs: 'Open Tabs',
    addCollection: 'Add Collection',
    collapseAll: 'Collapse All',
    expandAll: 'Expand All',
    noCollections: 'No collections yet.',
    noCollectionsHint: 'Import a Toby backup or click <strong>Add Collection</strong> to start.',
    panelTitle: 'Open Tabs',
    saveSelected: 'Save Selected',
    selectAll: 'Select All',
    saveTabsTitle: 'Save Tabs to Collection',
    collectionNameLabel: 'Collection name',
    addToExisting: 'Or add to existing',
    closeAfterSaving: 'Close tabs after saving',
    cancel: 'Cancel',
    save: 'Save',
    openAll: 'Open all',
    deleteCollection: 'Delete',
    addTab: 'Add tab',
    newCollectionOption: '— New collection —',
    tabs: n => `${n} tab${n !== 1 ? 's' : ''}`,
    confirmDelete: (title, n) => `Delete "${title}" and all ${n} tabs?`,
    collectionNamePrompt: 'Collection name:',
    enterUrl: 'Enter URL:',
    titleOptional: 'Title (optional):',
    noTabsSelected: 'No tabs selected.',
    imported: n => `Imported ${n} collections.`,
    importFailed: msg => `Import failed: ${msg}`,
  },
  'zh-TW': {
    allCollections: '全部收藏夾',
    myCollections: '我的收藏夾',
    searchPlaceholder: '搜尋...',
    import: '匯入',
    export: '匯出',
    openTabs: '開啟分頁',
    addCollection: '新增收藏夾',
    collapseAll: '全部收起',
    expandAll: '全部展開',
    noCollections: '尚無收藏夾。',
    noCollectionsHint: '匯入 Toby 備份或點擊「<strong>新增收藏夾</strong>」開始使用。',
    panelTitle: '開啟分頁',
    saveSelected: '儲存所選',
    selectAll: '全選',
    saveTabsTitle: '儲存分頁至收藏夾',
    collectionNameLabel: '收藏夾名稱',
    addToExisting: '或加入現有收藏夾',
    closeAfterSaving: '儲存後關閉分頁',
    cancel: '取消',
    save: '儲存',
    openAll: '全部開啟',
    deleteCollection: '刪除',
    addTab: '新增分頁',
    newCollectionOption: '— 建立新收藏夾 —',
    tabs: n => `${n} 個分頁`,
    confirmDelete: (title, n) => `確定刪除「${title}」及其中的 ${n} 個分頁？`,
    collectionNamePrompt: '請輸入收藏夾名稱：',
    enterUrl: '請輸入網址：',
    titleOptional: '標題（可留空）：',
    noTabsSelected: '未選取任何分頁。',
    imported: n => `已成功匯入 ${n} 個收藏夾。`,
    importFailed: msg => `匯入失敗：${msg}`,
  },
};

let currentLang = 'en';

export function setLang(lang) {
  if (TRANSLATIONS[lang]) currentLang = lang;
}

export function getLang() {
  return currentLang;
}

export function t(key, ...args) {
  const entry = TRANSLATIONS[currentLang]?.[key] ?? TRANSLATIONS.en?.[key];
  if (typeof entry === 'function') return entry(...args);
  return entry ?? key;
}
