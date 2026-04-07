// Persistent storage layer — wraps chrome.storage.local
// Data format is Toby-compatible (version 3)

const STORAGE_KEY = 'tabmanager_data';

export async function loadData() {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      const data = result[STORAGE_KEY];
      if (data) {
        resolve(data);
      } else {
        resolve({ version: 3, lists: [] });
      }
    });
  });
}

export async function saveData(data) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEY]: data }, resolve);
  });
}

// Generate a stable unique ID
export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function extractImportLists(raw) {
  if (Array.isArray(raw?.lists)) return raw.lists;
  if (Array.isArray(raw?.groups)) {
    return raw.groups.flatMap(group => Array.isArray(group?.lists) ? group.lists : []);
  }
  return [];
}

// Convert raw Toby JSON into internal format (add ids if missing)
export function normalizeImport(raw) {
  const sourceLists = extractImportLists(raw);
  if (!sourceLists.length) {
    throw new Error('Missing "lists" or "groups[].lists" field');
  }

  const lists = sourceLists.map(list => ({
    id: list.id || uid(),
    title: list.title || 'Untitled',
    labels: list.labels || [],
    cards: (list.cards || []).map(card => ({
      id: card.id || uid(),
      title: card.title || '',
      url: card.url || '',
      customTitle: card.customTitle || '',
      customDescription: card.customDescription || '',
    })),
  }));
  return { version: 3, lists };
}

// Convert internal format back to Toby-compatible export JSON
export function toExportFormat(data) {
  return {
    version: 3,
    lists: data.lists.map(list => ({
      title: list.title,
      labels: list.labels || [],
      cards: list.cards.map(card => ({
        title: card.title,
        url: card.url,
        customTitle: card.customTitle || '',
        customDescription: card.customDescription || '',
      })),
    })),
  };
}
