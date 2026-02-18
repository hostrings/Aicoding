const CHATGPT_ORIGINS = ['https://chatgpt.com', 'https://chat.openai.com'];
const DEEPSEEK_ORIGIN = 'https://chat.deepseek.com';

const state = {
  chatgptTabId: null,
  deepseekTabId: null,
  chatgptLoggedIn: false,
  deepseekLoggedIn: false,
  pendingRequests: new Map()
};

function findProviderTab(provider) {
  const origins = provider === 'chatgpt' ? CHATGPT_ORIGINS : [DEEPSEEK_ORIGIN];
  return new Promise((resolve) => {
    chrome.tabs.query({}, (tabs) => {
      for (const tab of tabs) {
        if (tab.url && origins.some(o => tab.url.startsWith(o))) {
          resolve(tab.id);
          return;
        }
      }
      resolve(null);
    });
  });
}

async function openProviderTab(provider) {
  const url = provider === 'chatgpt' ? 'https://chatgpt.com' : 'https://chat.deepseek.com';
  return new Promise((resolve) => {
    chrome.tabs.create({ url, active: false }, (tab) => {
      const listener = (tabId, changeInfo) => {
        if (tabId === tab.id && changeInfo.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          setTimeout(() => resolve(tab.id), 2000);
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
    });
  });
}

async function ensureProviderTab(provider) {
  let tabId = await findProviderTab(provider);
  if (!tabId) {
    tabId = await openProviderTab(provider);
  }
  if (provider === 'chatgpt') {
    state.chatgptTabId = tabId;
  } else {
    state.deepseekTabId = tabId;
  }
  return tabId;
}

function sendToContentScript(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'CONTENT_SCRIPT_READY') {
    const url = sender.tab?.url || '';
    if (CHATGPT_ORIGINS.some(o => url.startsWith(o))) {
      state.chatgptTabId = sender.tab.id;
      state.chatgptLoggedIn = message.loggedIn;
    } else if (url.startsWith(DEEPSEEK_ORIGIN)) {
      state.deepseekTabId = sender.tab.id;
      state.deepseekLoggedIn = message.loggedIn;
    }
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'LOGIN_STATUS_UPDATE') {
    if (message.provider === 'chatgpt') {
      state.chatgptLoggedIn = message.loggedIn;
    } else if (message.provider === 'deepseek') {
      state.deepseekLoggedIn = message.loggedIn;
    }
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'AI_RESPONSE') {
    const pending = state.pendingRequests.get(message.requestId);
    if (pending) {
      pending.resolve(message);
      state.pendingRequests.delete(message.requestId);
    }
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'AI_RESPONSE_CHUNK') {
    const pending = state.pendingRequests.get(message.requestId);
    if (pending && pending.port) {
      pending.port.postMessage(message);
    }
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'AI_RESPONSE_ERROR') {
    const pending = state.pendingRequests.get(message.requestId);
    if (pending) {
      pending.reject(new Error(message.error));
      state.pendingRequests.delete(message.requestId);
    }
    sendResponse({ ok: true });
    return;
  }

  // Forward any other messages (PING, GET_STATUS, SEND_PROMPT, etc.)
  // coming from the content-bridge.js relay through the same handler
  // used for external messages.
  handleExternalMessage(message, sender).then(sendResponse);
  return true;
});

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  handleExternalMessage(message, sender).then(sendResponse);
  return true;
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'ai-ide-stream') {
    port.onMessage.addListener(async (message) => {
      if (message.type === 'SEND_PROMPT_STREAM') {
        try {
          const tabId = await ensureProviderTab(message.provider);
          const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2)}`;

          state.pendingRequests.set(requestId, {
            port,
            resolve: (resp) => port.postMessage(resp),
            reject: (err) => port.postMessage({ type: 'AI_RESPONSE_ERROR', error: err.message })
          });

          await sendToContentScript(tabId, {
            type: 'SEND_PROMPT',
            prompt: message.prompt,
            requestId
          });
        } catch (err) {
          port.postMessage({ type: 'AI_RESPONSE_ERROR', error: err.message });
        }
      }
    });
  }
});

async function handleExternalMessage(message, sender) {
  switch (message.type) {
    case 'PING':
      return { ok: true, version: '1.0.0' };

    case 'GET_STATUS':
      await refreshProviderStatus();
      return {
        ok: true,
        chatgpt: {
          tabOpen: state.chatgptTabId !== null,
          loggedIn: state.chatgptLoggedIn
        },
        deepseek: {
          tabOpen: state.deepseekTabId !== null,
          loggedIn: state.deepseekLoggedIn
        }
      };

    case 'CHECK_LOGIN': {
      const provider = message.provider;
      try {
        const tabId = await ensureProviderTab(provider);
        const resp = await sendToContentScript(tabId, { type: 'CHECK_LOGIN' });
        if (provider === 'chatgpt') state.chatgptLoggedIn = resp.loggedIn;
        else state.deepseekLoggedIn = resp.loggedIn;
        return { ok: true, loggedIn: resp.loggedIn };
      } catch (err) {
        return { ok: false, error: err.message, loggedIn: false };
      }
    }

    case 'OPEN_PROVIDER_TAB': {
      try {
        const tabId = await openProviderTab(message.provider);
        return { ok: true, tabId };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }

    case 'SEND_PROMPT': {
      try {
        const tabId = await ensureProviderTab(message.provider);
        const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2)}`;

        const responsePromise = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            state.pendingRequests.delete(requestId);
            reject(new Error('Response timeout (120s)'));
          }, 120000);

          state.pendingRequests.set(requestId, {
            resolve: (resp) => {
              clearTimeout(timeout);
              resolve(resp);
            },
            reject: (err) => {
              clearTimeout(timeout);
              reject(err);
            }
          });
        });

        await sendToContentScript(tabId, {
          type: 'SEND_PROMPT',
          prompt: message.prompt,
          requestId
        });

        const response = await responsePromise;
        return { ok: true, response: response.text, requestId };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }

    case 'NEW_CHAT': {
      try {
        const tabId = await ensureProviderTab(message.provider);
        await sendToContentScript(tabId, { type: 'NEW_CHAT' });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }

    default:
      return { ok: false, error: 'Unknown message type' };
  }
}

async function refreshProviderStatus() {
  const chatgptTab = await findProviderTab('chatgpt');
  const deepseekTab = await findProviderTab('deepseek');

  state.chatgptTabId = chatgptTab;
  state.deepseekTabId = deepseekTab;

  if (chatgptTab) {
    try {
      const resp = await sendToContentScript(chatgptTab, { type: 'CHECK_LOGIN' });
      state.chatgptLoggedIn = resp?.loggedIn || false;
    } catch {
      state.chatgptLoggedIn = false;
    }
  } else {
    state.chatgptLoggedIn = false;
  }

  if (deepseekTab) {
    try {
      const resp = await sendToContentScript(deepseekTab, { type: 'CHECK_LOGIN' });
      state.deepseekLoggedIn = resp?.loggedIn || false;
    } catch {
      state.deepseekLoggedIn = false;
    }
  } else {
    state.deepseekLoggedIn = false;
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === state.chatgptTabId) {
    state.chatgptTabId = null;
    state.chatgptLoggedIn = false;
  }
  if (tabId === state.deepseekTabId) {
    state.deepseekTabId = null;
    state.deepseekLoggedIn = false;
  }
});
