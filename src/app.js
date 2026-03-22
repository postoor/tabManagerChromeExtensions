import { loadData, saveData, normalizeImport, toExportFormat, uid } from './store.js';
import { t, setLang, getLang } from './i18n.js';
import { loadSyncConfig, clearSyncConfig, syncLogin, syncLogout, syncPush, syncPull } from './sync.js';

// ── State ──────────────────────────────────────────────────────────────────
let state = { version: 3, lists: [] };
let selectedListId = null; // null = show all
let pendingTabsToSave = [];
const collapsedLists = new Set();
let syncConfig = null; // null = not connected
let pushDebounceTimer = null;

// ── Init ───────────────────────────────────────────────────────────────────
async function init() {
  const [data, storedLang, cfg] = await Promise.all([loadData(), loadLang(), loadSyncConfig()]);
  state = data;
  syncConfig = cfg;
  setLang(storedLang);
  applyTranslations();
  updateSyncStatus();
  render();
  bindEvents();

  // Pull from server on startup if connected
  if (syncConfig) {
    doPull({ silent: true });
  }
}

// ── Language ───────────────────────────────────────────────────────────────
async function loadLang() {
  try {
    const result = await chrome.storage.local.get('lang');
    return result.lang || 'en';
  } catch { return 'en'; }
}

async function persistLang(lang) {
  try { await chrome.storage.local.set({ lang }); } catch { /* ignore */ }
}

function applyTranslations() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach(el => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  const langSelect = document.getElementById('langSelect');
  if (langSelect) langSelect.value = getLang();
  updateSyncStatus();
}

// ── Render ─────────────────────────────────────────────────────────────────
function render() {
  renderSidebar();
  renderMain();
}

function renderSidebar() {
  const nav = document.getElementById('collectionNav');
  nav.innerHTML = '';
  nav.appendChild(makeNavItem(null, t('allCollections'), state.lists.length));
  state.lists.forEach(list => {
    nav.appendChild(makeNavItem(list.id, list.title, list.cards.length));
  });
}

function makeNavItem(id, title, count) {
  const el = document.createElement('div');
  el.className = 'nav-item' + (selectedListId === id ? ' active' : '');
  el.innerHTML = `
    <span class="nav-title">${escHtml(title)}</span>
    <span class="nav-count">${count}</span>
  `;
  el.addEventListener('click', () => {
    selectedListId = id;
    renderSidebar();
    renderMain();
  });
  return el;
}

function renderMain() {
  const container = document.getElementById('collectionsContainer');
  const emptyState = document.getElementById('emptyState');
  const headerTitle = document.getElementById('headerTitle');

  const visibleLists = selectedListId
    ? state.lists.filter(l => l.id === selectedListId)
    : state.lists;

  headerTitle.textContent = selectedListId
    ? (state.lists.find(l => l.id === selectedListId)?.title ?? t('allCollections'))
    : t('myCollections');

  container.innerHTML = '';

  if (visibleLists.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }
  emptyState.classList.add('hidden');
  visibleLists.forEach(list => container.appendChild(makeCollectionGroup(list)));
}

function makeCollectionGroup(list) {
  const group = document.createElement('div');
  group.className = 'collection-group';
  group.dataset.listId = list.id;
  if (collapsedLists.has(list.id)) group.classList.add('collapsed');

  const chevronSvg = `<svg class="chevron-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>`;
  const gripSvg = `<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor"><circle cx="3" cy="2" r="1.2"/><circle cx="7" cy="2" r="1.2"/><circle cx="3" cy="7" r="1.2"/><circle cx="7" cy="7" r="1.2"/><circle cx="3" cy="12" r="1.2"/><circle cx="7" cy="12" r="1.2"/></svg>`;

  group.innerHTML = `
    <div class="collection-header">
      <button class="drag-handle" title="Drag to reorder">${gripSvg}</button>
      <button class="collapse-btn">${chevronSvg}</button>
      <div class="collection-title-wrap">
        <span class="collection-title" contenteditable="true" spellcheck="false">${escHtml(list.title)}</span>
        <span class="collection-meta">${t('tabs', list.cards.length)}</span>
      </div>
      <div class="collection-actions">
        <button class="action-btn btn-open-all">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          ${escHtml(t('openAll'))}
        </button>
        <button class="action-btn danger btn-delete-list">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          ${escHtml(t('deleteCollection'))}
        </button>
      </div>
    </div>
    <div class="cards-grid"></div>
  `;

  const grid = group.querySelector('.cards-grid');
  list.cards.forEach(card => grid.appendChild(makeCard(card, list.id)));

  // Add card button
  const addBtn = document.createElement('button');
  addBtn.className = 'add-card-btn';
  addBtn.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
    ${escHtml(t('addTab'))}
  `;
  addBtn.addEventListener('click', () => promptAddCard(list.id));
  grid.appendChild(addBtn);

  // Open all
  group.querySelector('.btn-open-all').addEventListener('click', () => {
    list.cards.forEach(card => chrome.runtime.sendMessage({ type: 'OPEN_URL', url: card.url }));
  });

  // Delete list
  group.querySelector('.btn-delete-list').addEventListener('click', () => {
    if (!confirm(t('confirmDelete', list.title, list.cards.length))) return;
    state.lists = state.lists.filter(l => l.id !== list.id);
    if (selectedListId === list.id) selectedListId = null;
    collapsedLists.delete(list.id);
    persist();
    render();
  });

  // Rename on blur
  const titleEl = group.querySelector('.collection-title');
  titleEl.addEventListener('blur', () => {
    const newTitle = titleEl.textContent.trim();
    if (newTitle && newTitle !== list.title) {
      list.title = newTitle;
      persist();
      renderSidebar();
    } else {
      titleEl.textContent = list.title;
    }
  });
  titleEl.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); titleEl.blur(); }
  });

  // Collapse toggle
  group.querySelector('.collapse-btn').addEventListener('click', () => {
    if (collapsedLists.has(list.id)) {
      collapsedLists.delete(list.id);
      group.classList.remove('collapsed');
    } else {
      collapsedLists.add(list.id);
      group.classList.add('collapsed');
    }
  });

  // ── Collection drag-to-reorder ──────────────────────────────────────────
  const dragHandle = group.querySelector('.drag-handle');
  dragHandle.addEventListener('pointerdown', () => {
    group.draggable = true;
    const reset = () => { group.draggable = false; };
    document.addEventListener('pointerup', reset, { once: true });
  });

  group.addEventListener('dragstart', e => {
    if (!group.draggable) { e.preventDefault(); return; }
    e.dataTransfer.setData('text/x-collection', list.id);
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => group.classList.add('dragging'), 0);
  });

  group.addEventListener('dragend', () => {
    group.draggable = false;
    group.classList.remove('dragging', 'drop-before', 'drop-after');
  });

  // ── Drop zone (collection reorder + card/tab drops) ─────────────────────
  group.addEventListener('dragover', e => {
    const types = [...e.dataTransfer.types];
    if (types.includes('text/x-collection')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = group.getBoundingClientRect();
      const isTop = e.clientY < rect.top + rect.height / 2;
      group.classList.toggle('drop-before', isTop);
      group.classList.toggle('drop-after', !isTop);
    } else if (types.includes('text/x-card') || types.includes('text/x-tab')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      group.classList.add('drag-over-collection');
    }
  });

  group.addEventListener('dragleave', e => {
    if (!group.contains(e.relatedTarget)) {
      group.classList.remove('drop-before', 'drop-after', 'drag-over-collection');
    }
  });

  group.addEventListener('drop', e => {
    const types = [...e.dataTransfer.types];
    group.classList.remove('drop-before', 'drop-after', 'drag-over-collection');
    e.stopPropagation();

    if (types.includes('text/x-collection')) {
      e.preventDefault();
      const draggedListId = e.dataTransfer.getData('text/x-collection');
      if (draggedListId === list.id) return;

      const rect = group.getBoundingClientRect();
      const isTop = e.clientY < rect.top + rect.height / 2;

      const draggedIdx = state.lists.findIndex(l => l.id === draggedListId);
      if (draggedIdx === -1) return;
      const [dragged] = state.lists.splice(draggedIdx, 1);
      const newTargetIdx = state.lists.findIndex(l => l.id === list.id);
      if (newTargetIdx === -1) {
        state.lists.push(dragged);
      } else {
        state.lists.splice(isTop ? newTargetIdx : newTargetIdx + 1, 0, dragged);
      }
      persist();
      render();

    } else if (types.includes('text/x-card')) {
      e.preventDefault();
      const data = JSON.parse(e.dataTransfer.getData('text/x-card'));
      if (data.listId === list.id) return;

      const sourceList = state.lists.find(l => l.id === data.listId);
      const targetList = state.lists.find(l => l.id === list.id);
      if (!sourceList || !targetList) return;

      const cardIdx = sourceList.cards.findIndex(c => c.id === data.cardId);
      if (cardIdx === -1) return;
      const [card] = sourceList.cards.splice(cardIdx, 1);
      targetList.cards.push(card);
      persist();
      render();

    } else if (types.includes('text/x-tab')) {
      e.preventDefault();
      const data = JSON.parse(e.dataTransfer.getData('text/x-tab'));
      const targetList = state.lists.find(l => l.id === list.id);
      if (!targetList) return;

      targetList.cards.push({
        id: uid(),
        title: data.title || '',
        url: data.url || '',
        customTitle: '',
        customDescription: '',
      });
      persist();
      render();
    }
  });

  return group;
}

function makeCard(card, listId) {
  const el = document.createElement('div');
  el.className = 'card';
  el.dataset.cardId = card.id;
  el.draggable = true;

  const displayTitle = card.customTitle || card.title || card.url;
  const domain = getDomain(card.url);
  const faviconUrl = `https://www.google.com/s2/favicons?sz=32&domain_url=${encodeURIComponent(card.url)}`;

  el.innerHTML = `
    <button class="card-remove" title="Remove">✕</button>
    <div class="card-top">
      <img class="card-favicon" src="${faviconUrl}" alt="" loading="lazy" onerror="this.style.display='none'" />
      <div class="card-title">${escHtml(displayTitle)}</div>
    </div>
    <div class="card-url">${escHtml(domain)}</div>
  `;

  el.addEventListener('click', e => {
    if (e.target.closest('.card-remove')) return;
    chrome.runtime.sendMessage({ type: 'OPEN_URL', url: card.url });
  });

  el.querySelector('.card-remove').addEventListener('click', e => {
    e.stopPropagation();
    const list = state.lists.find(l => l.id === listId);
    if (!list) return;
    list.cards = list.cards.filter(c => c.id !== card.id);
    persist();
    render();
  });

  el.addEventListener('dragstart', e => {
    e.stopPropagation();
    e.dataTransfer.setData('text/x-card', JSON.stringify({ cardId: card.id, listId }));
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => el.classList.add('dragging'), 0);
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));

  return el;
}

function promptAddCard(listId) {
  const url = prompt(t('enterUrl'));
  if (!url?.trim()) return;
  const title = prompt(t('titleOptional')) || '';
  const list = state.lists.find(l => l.id === listId);
  if (!list) return;
  list.cards.push({ id: uid(), title, url: url.trim(), customTitle: '', customDescription: '' });
  persist();
  render();
}

// ── Search ─────────────────────────────────────────────────────────────────
function handleSearch(query) {
  const q = query.trim().toLowerCase();
  document.querySelectorAll('.collection-group').forEach(group => {
    if (!q) {
      group.classList.remove('filtered-hidden');
      group.querySelectorAll('.card').forEach(c => c.classList.remove('filtered-hidden'));
      return;
    }
    const titleText = group.querySelector('.collection-title')?.textContent.toLowerCase() || '';
    const collectionMatch = titleText.includes(q);
    let anyCardVisible = false;
    group.querySelectorAll('.card').forEach(card => {
      const matches = collectionMatch || card.textContent.toLowerCase().includes(q);
      card.classList.toggle('filtered-hidden', !matches);
      if (matches) anyCardVisible = true;
    });
    group.classList.toggle('filtered-hidden', !collectionMatch && !anyCardVisible);
  });
}

// ── Open Tabs Panel ────────────────────────────────────────────────────────
function openTabsPanel() {
  document.getElementById('tabsPanel').classList.remove('hidden');
  refreshTabsList();
}

function closeTabsPanel() {
  document.getElementById('tabsPanel').classList.add('hidden');
}

function refreshTabsList() {
  chrome.runtime.sendMessage({ type: 'GET_TABS' }, tabs => {
    renderTabsList(tabs || []);
  });
}

function renderTabsList(tabs) {
  const list = document.getElementById('tabsList');
  list.innerHTML = '';

  const byWindow = {};
  tabs.forEach(tab => {
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) return;
    if (!byWindow[tab.windowId]) byWindow[tab.windowId] = [];
    byWindow[tab.windowId].push(tab);
  });

  const windowIds = Object.keys(byWindow);
  windowIds.forEach((winId, wi) => {
    if (windowIds.length > 1) {
      const sep = document.createElement('div');
      sep.className = 'window-separator';
      sep.textContent = `Window ${wi + 1}`;
      list.appendChild(sep);
    }
    byWindow[winId].forEach(tab => list.appendChild(makeTabItem(tab)));
  });
}

function makeTabItem(tab) {
  const el = document.createElement('div');
  el.className = 'tab-item';
  el.dataset.tabId = tab.id;
  el.dataset.tabUrl = tab.url;
  el.dataset.tabTitle = tab.title || '';
  el.draggable = true;

  const favicon = tab.favIconUrl || `https://www.google.com/s2/favicons?sz=32&domain_url=${encodeURIComponent(tab.url)}`;

  el.innerHTML = `
    <input type="checkbox" />
    <img class="tab-favicon" src="${escAttr(favicon)}" alt="" loading="lazy" onerror="this.style.display='none'" />
    <div class="tab-info">
      <div class="tab-title">${escHtml(tab.title || tab.url)}</div>
      <div class="tab-url">${escHtml(getDomain(tab.url))}</div>
    </div>
  `;

  const checkbox = el.querySelector('input[type="checkbox"]');
  checkbox.addEventListener('change', () => el.classList.toggle('checked', checkbox.checked));
  el.addEventListener('click', e => {
    if (e.target === checkbox) return;
    checkbox.checked = !checkbox.checked;
    checkbox.dispatchEvent(new Event('change'));
  });

  el.addEventListener('dragstart', e => {
    e.dataTransfer.setData('text/x-tab', JSON.stringify({
      url: tab.url,
      title: tab.title || '',
      favIconUrl: tab.favIconUrl || '',
    }));
    e.dataTransfer.effectAllowed = 'copy';
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));

  return el;
}

function getSelectedTabs() {
  return [...document.querySelectorAll('.tab-item.checked')].map(el => ({
    id: Number(el.dataset.tabId),
    title: el.dataset.tabTitle,
    url: el.dataset.tabUrl,
  }));
}

// ── Save Tabs Modal ────────────────────────────────────────────────────────
function openSaveModal(tabs) {
  pendingTabsToSave = tabs;

  const select = document.getElementById('modalCollectionSelect');
  select.innerHTML = `<option value="">${escHtml(t('newCollectionOption'))}</option>`;
  state.lists.forEach(list => {
    const opt = document.createElement('option');
    opt.value = list.id;
    opt.textContent = list.title;
    select.appendChild(opt);
  });

  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  document.getElementById('modalCollectionName').value =
    now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) +
    ` at ${pad(now.getHours())}:${pad(now.getMinutes())}`;

  document.getElementById('modalOverlay').classList.remove('hidden');
  document.getElementById('modalCollectionName').focus();
}

function closeSaveModal() {
  document.getElementById('modalOverlay').classList.add('hidden');
  pendingTabsToSave = [];
}

async function confirmSaveModal() {
  if (!pendingTabsToSave.length) { closeSaveModal(); return; }

  const existingId = document.getElementById('modalCollectionSelect').value;
  const newName = document.getElementById('modalCollectionName').value.trim();
  const closeAfter = document.getElementById('modalCloseAfter').checked;

  let targetList = existingId ? state.lists.find(l => l.id === existingId) : null;
  if (!targetList) {
    targetList = { id: uid(), title: newName || 'Untitled', labels: [], cards: [] };
    state.lists.unshift(targetList);
  }

  pendingTabsToSave.forEach(tab => {
    targetList.cards.push({ id: uid(), title: tab.title || '', url: tab.url || '', customTitle: '', customDescription: '' });
  });

  if (closeAfter) {
    const tabIds = pendingTabsToSave.map(tab => tab.id).filter(Boolean);
    if (tabIds.length) chrome.runtime.sendMessage({ type: 'CLOSE_TABS', tabIds });
  }

  await persist();
  closeSaveModal();
  closeTabsPanel();
  render();
}

// ── Import / Export ────────────────────────────────────────────────────────
async function importJSON(json) {
  try {
    const raw = JSON.parse(json);
    if (!raw.lists) throw new Error('Missing "lists" field');
    const imported = normalizeImport(raw);
    state.lists = [...imported.lists, ...state.lists];
    await saveData(state);
    render();
    // Push immediately — don't wait for debounce so server has the data
    // before any subsequent pull can overwrite it.
    if (syncConfig) {
      clearTimeout(pushDebounceTimer);
      pushDebounceTimer = null;
      doPush();
    }
    setTimeout(() => alert(t('imported', imported.lists.length)), 0);
  } catch (e) {
    setTimeout(() => alert(t('importFailed', e.message)), 0);
  }
}

function exportJSON() {
  const data = toExportFormat(state);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  a.download = `tabmanager-export-${now.getFullYear()}-${now.getMonth()+1}-${now.getDate()}-${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}.json`;
  a.href = url;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Persistence ────────────────────────────────────────────────────────────
async function persist() {
  await saveData(state);
  schedulePush();
}

// ── Sync helpers ────────────────────────────────────────────────────────────
function setSyncSpinner(visible) {
  document.getElementById('syncSpinner')?.classList.toggle('hidden', !visible);
}

function updateSyncStatus(text) {
  const el = document.getElementById('syncStatusText');
  if (!el) return;
  if (text) {
    el.textContent = text;
    return;
  }
  el.textContent = syncConfig
    ? t('syncConnected', syncConfig.email)
    : t('syncNotConnected');
}

function schedulePush() {
  if (!syncConfig) return;
  clearTimeout(pushDebounceTimer);
  pushDebounceTimer = setTimeout(() => doPush(), 1500);
}

async function doPush() {
  if (!syncConfig) return;
  setSyncSpinner(true);
  updateSyncStatus(t('syncPushing'));
  try {
    await syncPush(toExportFormat(state), syncConfig);
    updateSyncStatus(t('syncOk'));
    setTimeout(() => updateSyncStatus(), 2000);
  } catch (err) {
    if (err.message === 'unauthorized') {
      handleSyncUnauthorized();
    } else {
      updateSyncStatus(t('syncError', err.message));
      setTimeout(() => updateSyncStatus(), 3000);
    }
  } finally {
    setSyncSpinner(false);
  }
}

// Merge local + remote: remote wins for shared items, local-only items are kept.
// This prevents a pull from wiping data that hasn't been pushed yet.
function mergeWithRemote(local, remote) {
  const localMap = new Map(local.lists.map(l => [l.id, l]));
  const remoteMap = new Map(remote.lists.map(l => [l.id, l]));

  // Start from remote order; merge cards for collections present in both
  const merged = remote.lists.map(remoteList => {
    const localList = localMap.get(remoteList.id);
    if (!localList) return remoteList;
    // Merge cards: remote wins for shared IDs, local-only cards are appended
    const remoteCardMap = new Map(remoteList.cards.map(c => [c.id, c]));
    const extraLocalCards = localList.cards.filter(c => !remoteCardMap.has(c.id));
    return { ...remoteList, cards: [...remoteList.cards, ...extraLocalCards] };
  });

  // Append local-only collections (exist locally but not yet pushed to server)
  for (const [id, localList] of localMap) {
    if (!remoteMap.has(id)) merged.push(localList);
  }

  return { version: 3, lists: merged };
}

async function doPull({ silent = false } = {}) {
  if (!syncConfig) return;
  setSyncSpinner(true);
  if (!silent) updateSyncStatus(t('syncPulling'));
  try {
    const remote = await syncPull(syncConfig);
    if (remote?.lists) {
      const normalized = normalizeImport(remote);
      state = mergeWithRemote(state, normalized);
      await saveData(state);
      render();
      // Push merged state back so server stays consistent
      schedulePush();
    }
    updateSyncStatus(t('syncOk'));
    setTimeout(() => updateSyncStatus(), 2000);
  } catch (err) {
    if (err.message === 'unauthorized') {
      handleSyncUnauthorized();
    } else if (!silent) {
      updateSyncStatus(t('syncError', err.message));
      setTimeout(() => updateSyncStatus(), 3000);
    } else {
      updateSyncStatus();
    }
  } finally {
    setSyncSpinner(false);
  }
}

function handleSyncUnauthorized() {
  syncConfig = null;
  clearSyncConfig();
  updateSyncStatus();
}

// ── Sync Modal ──────────────────────────────────────────────────────────────
function openSyncModal() {
  renderSyncModalBody();
  document.getElementById('syncModalOverlay').classList.remove('hidden');
}

function closeSyncModal() {
  document.getElementById('syncModalOverlay').classList.add('hidden');
}

function renderSyncModalBody() {
  const body = document.getElementById('syncModalBody');
  if (syncConfig) {
    body.innerHTML = `
      <p style="margin-bottom:8px;font-size:13px;color:var(--text-secondary,#6b7280);">${escHtml(t('syncConnected', syncConfig.email))}</p>
      <p style="margin-bottom:16px;font-size:12px;word-break:break-all;color:var(--text-secondary,#6b7280);">${escHtml(syncConfig.serverUrl)}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="btnSyncNow" class="btn-primary btn-sm" style="flex:1;">${escHtml(t('syncNow'))}</button>
        <button id="btnSyncDisconnect" class="btn-ghost btn-sm danger" style="flex:1;">${escHtml(t('syncLogoutBtn'))}</button>
      </div>
    `;
    body.querySelector('#btnSyncNow').addEventListener('click', async () => {
      closeSyncModal();
      await doPull();
    });
    body.querySelector('#btnSyncDisconnect').addEventListener('click', async () => {
      if (!confirm(t('syncLogoutConfirm'))) return;
      await syncLogout();
      syncConfig = null;
      updateSyncStatus();
      closeSyncModal();
    });
  } else {
    body.innerHTML = `
      <label>${escHtml(t('syncServerUrl'))}</label>
      <input id="syncInputUrl" type="url" placeholder="http://localhost:89" style="margin-bottom:10px;" />
      <label>${escHtml(t('syncEmail'))}</label>
      <input id="syncInputEmail" type="email" placeholder="you@example.com" style="margin-bottom:10px;" />
      <label>${escHtml(t('syncPassword'))}</label>
      <input id="syncInputPassword" type="password" placeholder="••••••••" style="margin-bottom:16px;" />
      <p id="syncLoginError" style="color:#ef4444;font-size:12px;min-height:18px;margin-bottom:8px;"></p>
      <button id="btnSyncLogin" class="btn-primary" style="width:100%;">${escHtml(t('syncLoginBtn'))}</button>
    `;
    const errorEl = body.querySelector('#syncLoginError');
    body.querySelector('#btnSyncLogin').addEventListener('click', async () => {
      const url = body.querySelector('#syncInputUrl').value.trim();
      const email = body.querySelector('#syncInputEmail').value.trim();
      const password = body.querySelector('#syncInputPassword').value;
      errorEl.textContent = '';
      if (!url || !email || !password) { errorEl.textContent = t('syncLoginError', 'All fields required'); return; }
      const btn = body.querySelector('#btnSyncLogin');
      btn.disabled = true;
      btn.textContent = '…';
      try {
        syncConfig = await syncLogin(url, email, password);
        updateSyncStatus();
        closeSyncModal();
        doPull({ silent: false });
      } catch (err) {
        errorEl.textContent = t('syncLoginError', err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = t('syncLoginBtn');
      }
    });
    // Allow Enter key to submit
    body.querySelector('#syncInputPassword').addEventListener('keydown', e => {
      if (e.key === 'Enter') body.querySelector('#btnSyncLogin').click();
    });
  }
}

// ── Utilities ──────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escAttr(str) { return String(str).replace(/"/g, '&quot;'); }
function getDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

// ── Event Binding ──────────────────────────────────────────────────────────
function bindEvents() {
  document.getElementById('searchInput').addEventListener('input', e => handleSearch(e.target.value));

  document.getElementById('btnAddCollection').addEventListener('click', () => {
    const title = prompt(t('collectionNamePrompt'));
    if (!title?.trim()) return;
    state.lists.unshift({ id: uid(), title: title.trim(), labels: [], cards: [] });
    persist();
    render();
  });

  document.getElementById('btnOpenTabs').addEventListener('click', openTabsPanel);
  document.getElementById('btnClosePanel').addEventListener('click', closeTabsPanel);

  document.getElementById('btnCollapseAll').addEventListener('click', () => {
    state.lists.forEach(l => collapsedLists.add(l.id));
    document.querySelectorAll('.collection-group').forEach(g => g.classList.add('collapsed'));
  });

  document.getElementById('btnExpandAll').addEventListener('click', () => {
    collapsedLists.clear();
    document.querySelectorAll('.collection-group').forEach(g => g.classList.remove('collapsed'));
  });

  document.getElementById('btnSelectAllTabs').addEventListener('click', () => {
    const checkboxes = document.querySelectorAll('.tab-item input[type="checkbox"]');
    const allChecked = [...checkboxes].every(c => c.checked);
    checkboxes.forEach(c => {
      c.checked = !allChecked;
      c.closest('.tab-item').classList.toggle('checked', c.checked);
    });
  });

  document.getElementById('btnSaveSelectedTabs').addEventListener('click', () => {
    const tabs = getSelectedTabs();
    if (!tabs.length) { alert(t('noTabsSelected')); return; }
    openSaveModal(tabs);
  });

  document.getElementById('btnCloseModal').addEventListener('click', closeSaveModal);
  document.getElementById('btnCancelModal').addEventListener('click', closeSaveModal);
  document.getElementById('btnConfirmModal').addEventListener('click', confirmSaveModal);
  document.getElementById('modalOverlay').addEventListener('click', e => {
    if (e.target.id === 'modalOverlay') closeSaveModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeSaveModal(); closeSyncModal(); }
  });

  document.getElementById('btnImport').addEventListener('click', () => {
    // Defer to next tick — calling fileInput.click() synchronously in an
    // extension newtab page can cause Chrome to hang.
    setTimeout(() => document.getElementById('fileInput').click(), 0);
  });
  document.getElementById('fileInput').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => importJSON(ev.target.result);
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('btnExport').addEventListener('click', exportJSON);

  // Sync
  document.getElementById('btnSync').addEventListener('click', openSyncModal);
  document.getElementById('btnCloseSyncModal').addEventListener('click', closeSyncModal);
  document.getElementById('syncModalOverlay').addEventListener('click', e => {
    if (e.target.id === 'syncModalOverlay') closeSyncModal();
  });

  // Language switcher
  document.getElementById('langSelect').addEventListener('change', e => {
    const lang = e.target.value;
    setLang(lang);
    persistLang(lang);
    applyTranslations();
    render();
  });
}

// ── Bootstrap ──────────────────────────────────────────────────────────────
init();
