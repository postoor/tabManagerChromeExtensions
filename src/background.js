// Background service worker — minimal, handles favicon fetching if needed

// Long-lived port for sync fetch — keeps the service worker alive during async fetch
chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'sync') return;
  port.onMessage.addListener(async message => {
    if (message.type !== 'SYNC_FETCH') return;
    try {
      const res = await fetch(message.url, {
        method: message.method || 'GET',
        headers: message.headers || {},
        body: message.body || undefined,
      });
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch { data = text; }
      port.postMessage({ id: message.id, ok: res.ok, status: res.status, data });
    } catch (err) {
      port.postMessage({ id: message.id, ok: false, status: 0, error: err.message });
    }
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

  if (message.type === 'GET_TABS') {
    chrome.tabs.query({}, (tabs) => {
      sendResponse(tabs.map(t => ({
        id: t.id,
        title: t.title,
        url: t.url,
        favIconUrl: t.favIconUrl,
        active: t.active,
        windowId: t.windowId,
      })));
    });
    return true; // keep channel open for async response
  }

  if (message.type === 'CLOSE_TABS') {
    chrome.tabs.remove(message.tabIds, () => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === 'OPEN_URL') {
    chrome.tabs.create({ url: message.url });
    sendResponse({ ok: true });
  }

  if (message.type === 'OPEN_URLS') {
    message.urls.forEach(url => chrome.tabs.create({ url }));
    sendResponse({ ok: true });
  }
});
