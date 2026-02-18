(() => {
  'use strict';

  const PROVIDER = 'chatgpt';
  let isProcessing = false;

  function checkLoggedIn() {
    // ChatGPT shows a login/signup page when not authenticated.
    // When logged in there is a chat input area (textarea or contenteditable).
    const textarea = document.querySelector('textarea[data-id], #prompt-textarea, textarea[placeholder]');
    const mainContent = document.querySelector('main');
    const loginBtn = document.querySelector('button[data-testid="login-button"], a[href="/auth/login"]');
    if (loginBtn) return false;
    if (textarea || (mainContent && !loginBtn)) return true;
    return false;
  }

  function getInputElement() {
    return (
      document.querySelector('#prompt-textarea') ||
      document.querySelector('textarea[data-id="root"]') ||
      document.querySelector('div[contenteditable="true"][id="prompt-textarea"]') ||
      document.querySelector('textarea[placeholder*="Message"]') ||
      document.querySelector('textarea[placeholder*="Send a message"]') ||
      document.querySelector('div[contenteditable="true"]#prompt-textarea') ||
      document.querySelector('div.ProseMirror[contenteditable="true"]')
    );
  }

  function getSendButton() {
    return (
      document.querySelector('button[data-testid="send-button"]') ||
      document.querySelector('button[aria-label="Send prompt"]') ||
      document.querySelector('form button[type="submit"]') ||
      document.querySelector('button[aria-label="Send message"]')
    );
  }

  function setInputValue(el, text) {
    if (el.tagName === 'TEXTAREA') {
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      ).set;
      nativeInputValueSetter.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      // contenteditable (ProseMirror)
      el.focus();
      el.innerHTML = `<p>${text}</p>`;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    }
  }

  function isResponseComplete() {
    // ChatGPT shows a "stop generating" button while streaming
    const stopBtn = document.querySelector('button[aria-label="Stop generating"]');
    if (stopBtn) return false;

    // Also check for the streaming indicator
    const streamingDots = document.querySelector('.result-streaming');
    if (streamingDots) return false;

    return true;
  }

  function getLatestResponse() {
    // Get all assistant message containers
    const messages = document.querySelectorAll(
      '[data-message-author-role="assistant"], ' +
      'div.agent-turn .markdown, ' +
      'div[class*="markdown"]'
    );

    if (messages.length === 0) return null;

    const lastMsg = messages[messages.length - 1];
    // Try to get the markdown content container within the message
    const markdown = lastMsg.querySelector('.markdown, .prose') || lastMsg;
    return markdown.innerText || markdown.textContent || null;
  }

  async function waitForResponse(requestId, timeoutMs = 120000) {
    const startTime = Date.now();
    const initialMsgCount = document.querySelectorAll(
      '[data-message-author-role="assistant"]'
    ).length;

    // Wait for a new response to start appearing
    while (Date.now() - startTime < 10000) {
      const currentCount = document.querySelectorAll(
        '[data-message-author-role="assistant"]'
      ).length;
      if (currentCount > initialMsgCount) break;
      await sleep(300);
    }

    // Now wait for the response to complete
    let lastText = '';
    let stableCount = 0;
    const stableThreshold = 5;

    while (Date.now() - startTime < timeoutMs) {
      if (isResponseComplete()) {
        const text = getLatestResponse();
        if (text && text === lastText) {
          stableCount++;
          if (stableCount >= stableThreshold) {
            return text;
          }
        } else {
          lastText = text || '';
          stableCount = 0;
        }
      } else {
        stableCount = 0;
        const currentText = getLatestResponse();
        if (currentText) {
          chrome.runtime.sendMessage({
            type: 'AI_RESPONSE_CHUNK',
            requestId,
            text: currentText,
            done: false
          });
          lastText = currentText;
        }
      }
      await sleep(500);
    }

    // Timeout – return whatever we have
    return lastText || getLatestResponse() || 'Response timeout.';
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function sendPrompt(prompt, requestId) {
    if (isProcessing) {
      throw new Error('Already processing a request');
    }
    isProcessing = true;

    try {
      const input = getInputElement();
      if (!input) {
        throw new Error('ChatGPT input field not found. Make sure you are logged in and on the chat page.');
      }

      setInputValue(input, prompt);
      await sleep(500);

      const sendBtn = getSendButton();
      if (sendBtn && !sendBtn.disabled) {
        sendBtn.click();
      } else {
        // Try pressing Enter
        input.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true
        }));
      }

      await sleep(1000);
      const response = await waitForResponse(requestId);
      return response;
    } finally {
      isProcessing = false;
    }
  }

  function startNewChat() {
    const newChatBtn =
      document.querySelector('a[href="/"]') ||
      document.querySelector('nav a:first-child') ||
      document.querySelector('button[aria-label="New chat"]');
    if (newChatBtn) {
      newChatBtn.click();
      return true;
    }
    // Fallback: navigate directly
    window.location.href = 'https://chatgpt.com/';
    return true;
  }

  // Listen for messages from background script
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.type) {
      case 'CHECK_LOGIN':
        sendResponse({ loggedIn: checkLoggedIn() });
        break;

      case 'SEND_PROMPT':
        sendPrompt(message.prompt, message.requestId)
          .then((text) => {
            chrome.runtime.sendMessage({
              type: 'AI_RESPONSE',
              requestId: message.requestId,
              text,
              provider: PROVIDER
            });
          })
          .catch((err) => {
            chrome.runtime.sendMessage({
              type: 'AI_RESPONSE_ERROR',
              requestId: message.requestId,
              error: err.message,
              provider: PROVIDER
            });
          });
        sendResponse({ ok: true, status: 'processing' });
        break;

      case 'NEW_CHAT':
        sendResponse({ ok: startNewChat() });
        break;

      default:
        sendResponse({ ok: false, error: 'Unknown message type' });
    }
    return true;
  });

  // Notify background that content script is ready
  setTimeout(() => {
    chrome.runtime.sendMessage({
      type: 'CONTENT_SCRIPT_READY',
      provider: PROVIDER,
      loggedIn: checkLoggedIn()
    });
  }, 2000);
})();
