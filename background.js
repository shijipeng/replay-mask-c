/** @type {Set<number>} */
const activeTabs = new Set();

function clearTabBadge(tabId) {
  chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
}

function markTabActive(tabId) {
  activeTabs.add(tabId);
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#5078ff' }).catch(() => {});
  chrome.action.setBadgeText({ tabId, text: '开' }).catch(() => {});
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  const url = tab.url || '';
  if (!url.startsWith('http://') && !url.startsWith('https://')) return;

  try {
    if (activeTabs.has(tab.id)) {
      await chrome.tabs.sendMessage(tab.id, { type: 'REPLAY_MASK_CLOSE' });
      return;
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content/overlay.js'],
    });
    markTabActive(tab.id);
  } catch (err) {
    console.error('[replay-mask]', err);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'REPLAY_MASK_DISABLED') return;
  const tabId = sender.tab?.id;
  if (tabId != null) {
    activeTabs.delete(tabId);
    clearTabBadge(tabId);
  }
  sendResponse({ ok: true });
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  activeTabs.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!activeTabs.has(tabId)) return;
  if (changeInfo.url || changeInfo.status === 'loading') {
    activeTabs.delete(tabId);
    clearTabBadge(tabId);
  }
});
