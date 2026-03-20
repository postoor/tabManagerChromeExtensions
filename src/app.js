import { loadData, saveData, normalizeImport, toExportFormat, uid } from './store.js';

// ── State ──────────────────────────────────────────────────────────────────
let state = { version: 3, lists: [] };
let selectedListId = null; // null = show all
let pendingTabsToSave = [];

// ── Init ───────────────────────────────────────────────────────────────────
async function init() {
  state = await loadData();
  render();
  bindEvents();
}

// ── Render ─────────────────────────────────────────────────────────────────
function render() {
  renderSidebar();
  renderMain();
}

function renderSidebar() {
  const nav = document.getElementById('collectionNav');
  nav.innerHTML = '';
  nav.appendChild(makeNavItem(null, 'All Collections', state.lists.length));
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
    ? (state.lists.find(l => l.id === selectedListId)?.title ?? 'Collection')
    : 'My Collections';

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

  group.innerHTML = `
    <div class="collection-header">
      <div class="collection-title-wrap">
        <span class="collection-title" contenteditable="true" spellcheck="false">${escHtml(list.title)}</span>
        <span class="collection-meta">${list.cards.length} tab${list.cards.length !== 1 ? 's' : ''}</span>
      </div>
      <div class="collection-actions">
        <button class="action-btn btn-open-all">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          Open all
        </button>
        <button class="action-btn danger btn-delete-list">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          Delete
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
    Add tab
  `;
  addBtn.addEventListener('click', () => promptAddCard(list.id));
  grid.appendChild(addBtn);

  // Open all
  group.querySelector('.btn-open-all').addEventListener('click', () => {
    list.cards.forEach(card => chrome.runtime.sendMessage({ type: 'OPEN_URL', url: card.url }));
  });

  // Delete list
  group.querySelector('.btn-delete-list').addEventListener('click', () => {
    if (!confirm(`Delete "${list.title}" and all ${list.cards.length} tabs?`)) return;
    state.lists = state.lists.filter(l => l.id !== list.id);
    if (selectedListId === list.id) selectedListId = null;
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

  return group;
}

function makeCard(card, listId) {
  const el = document.createElement('div');
  el.className = 'card';
  el.dataset.cardId = card.id;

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

  return el;
}

function promptAddCard(listId) {
  const url = prompt('Enter URL:');
  if (!url?.trim()) return;
  const title = prompt('Title (optional):') || '';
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
  select.innerHTML = '<option value="">— New collection —</option>';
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
    const tabIds = pendingTabsToSave.map(t => t.id).filter(Boolean);
    if (tabIds.length) chrome.runtime.sendMessage({ type: 'CLOSE_TABS', tabIds });
  }

  await persist();
  closeSaveModal();
  closeTabsPanel();
  render();
}

// ── Import / Export ────────────────────────────────────────────────────────
function importJSON(json) {
  try {
    const raw = JSON.parse(json);
    if (!raw.lists) throw new Error('Missing "lists" field');
    const imported = normalizeImport(raw);
    state.lists = [...imported.lists, ...state.lists];
    persist();
    render();
    alert(`Imported ${imported.lists.length} collections.`);
  } catch (e) {
    alert('Import failed: ' + e.message);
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
    const title = prompt('Collection name:');
    if (!title?.trim()) return;
    state.lists.unshift({ id: uid(), title: title.trim(), labels: [], cards: [] });
    persist();
    render();
  });

  document.getElementById('btnOpenTabs').addEventListener('click', openTabsPanel);
  document.getElementById('btnClosePanel').addEventListener('click', closeTabsPanel);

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
    if (!tabs.length) { alert('No tabs selected.'); return; }
    openSaveModal(tabs);
  });

  document.getElementById('btnCloseModal').addEventListener('click', closeSaveModal);
  document.getElementById('btnCancelModal').addEventListener('click', closeSaveModal);
  document.getElementById('btnConfirmModal').addEventListener('click', confirmSaveModal);
  document.getElementById('modalOverlay').addEventListener('click', e => {
    if (e.target.id === 'modalOverlay') closeSaveModal();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSaveModal(); });

  document.getElementById('btnImport').addEventListener('click', () => {
    document.getElementById('fileInput').click();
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
}

// ── Bootstrap ──────────────────────────────────────────────────────────────
init();
