// Background service worker — minimal, handles favicon fetching if needed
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
