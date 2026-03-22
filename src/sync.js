// Sync layer — communicates with the Tab Manager server
// All fetch calls are proxied through the background service worker
// to avoid MV3 extension page CSP/network restrictions.

const SYNC_KEY = 'tabmanager_sync';

export async function loadSyncConfig() {
  const result = await chrome.storage.local.get(SYNC_KEY);
  return result[SYNC_KEY] || null;
}

async function saveSyncConfig(config) {
  await chrome.storage.local.set({ [SYNC_KEY]: config });
}

export async function clearSyncConfig() {
  await chrome.storage.local.remove(SYNC_KEY);
}

// Send fetch request through background service worker via long-lived port.
// Using connect() instead of sendMessage() keeps the service worker alive
// during the async fetch, preventing "message port closed" errors in MV3.
function bgFetch(url, { method = 'GET', headers = {}, body = undefined } = {}) {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: 'sync' });
    const id = Math.random().toString(36).slice(2);

    port.onMessage.addListener(msg => {
      if (msg.id !== id) return;
      port.disconnect();
      if (msg.error) reject(new Error(msg.error));
      else resolve(msg);
    });

    port.onDisconnect.addListener(() => {
      reject(new Error(chrome.runtime.lastError?.message || 'Port disconnected'));
    });

    port.postMessage({ type: 'SYNC_FETCH', id, url, method, headers, body });
  });
}

export async function syncLogin(serverUrl, email, password) {
  const base = serverUrl.replace(/\/$/, '');
  const res = await bgFetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: email, password }).toString(),
  });
  if (!res.ok) {
    const detail = res.data?.detail || `Login failed (${res.status})`;
    throw new Error(detail);
  }
  const config = { serverUrl: base, email, token: res.data.access_token };
  await saveSyncConfig(config);
  return config;
}

export async function syncLogout() {
  await clearSyncConfig();
}

export async function syncPush(data, config) {
  const res = await bgFetch(`${config.serverUrl}/api/sync/push`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.token}`,
    },
    body: JSON.stringify(data),
  });
  if (res.status === 401) throw new Error('unauthorized');
  if (!res.ok) throw new Error(`Push failed (${res.status})`);
  return res.data;
}

export async function syncPull(config) {
  const res = await bgFetch(`${config.serverUrl}/api/sync/pull`, {
    headers: { 'Authorization': `Bearer ${config.token}` },
  });
  if (res.status === 401) throw new Error('unauthorized');
  if (!res.ok) throw new Error(`Pull failed (${res.status})`);
  return res.data;
}
