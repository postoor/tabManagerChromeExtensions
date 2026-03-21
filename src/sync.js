// Sync layer — communicates with the Tab Manager server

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

export async function syncLogin(serverUrl, email, password) {
  const base = serverUrl.replace(/\/$/, '');
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: email, password }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Login failed (${res.status})`);
  }
  const { access_token } = await res.json();
  const config = { serverUrl: base, email, token: access_token };
  await saveSyncConfig(config);
  return config;
}

export async function syncLogout() {
  await clearSyncConfig();
}

// Push local data to server (server merges/replaces)
export async function syncPush(data, config) {
  const res = await fetch(`${config.serverUrl}/api/sync/push`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.token}`,
    },
    body: JSON.stringify(data),
  });
  if (res.status === 401) throw new Error('unauthorized');
  if (!res.ok) throw new Error(`Push failed (${res.status})`);
  return res.json();
}

// Pull data from server (returns Toby v3 format)
export async function syncPull(config) {
  const res = await fetch(`${config.serverUrl}/api/sync/pull`, {
    headers: { 'Authorization': `Bearer ${config.token}` },
  });
  if (res.status === 401) throw new Error('unauthorized');
  if (!res.ok) throw new Error(`Pull failed (${res.status})`);
  return res.json();
}
