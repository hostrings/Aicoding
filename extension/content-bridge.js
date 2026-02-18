(() => {
  'use strict';

  // This content script is injected into the IDE page (especially file:// pages)
  // to bridge window.postMessage ↔ chrome.runtime messaging.
  // For http/https pages the IDE can also use chrome.runtime.sendMessageExternal
  // directly, but this bridge works everywhere including file:// URLs.

  const CHANNEL = 'AI_WEB_IDE_BRIDGE';

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;
    if (!event.data || event.data.channel !== CHANNEL) return;
    if (event.data.direction !== 'to-extension') return;

    const { id, payload } = event.data;

    try {
      const response = await chrome.runtime.sendMessage(payload);
      window.postMessage({
        channel: CHANNEL,
        direction: 'from-extension',
        id,
        response
      }, '*');
    } catch (err) {
      window.postMessage({
        channel: CHANNEL,
        direction: 'from-extension',
        id,
        error: err.message
      }, '*');
    }
  });

  // Announce that the bridge is available
  window.postMessage({
    channel: CHANNEL,
    direction: 'from-extension',
    id: '__bridge_ready__',
    response: { ok: true, bridge: true }
  }, '*');
})();
