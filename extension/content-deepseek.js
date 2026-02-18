(() => {
  'use strict';

  const PROVIDER = 'deepseek';
  let isProcessing = false;

  function checkLoggedIn() {
    // DeepSeek shows a login/signup form when not authenticated.
    // When logged in there is a chat textarea visible.
    const textarea = document.querySelector('textarea#chat-input, textarea[placeholder], textarea');
    const loginForm = document.querySelector('form[action*="login"], .login-container, button[data-testid="login"]');
    const loginPage = document.querySelector('.auth-page, .login-page');

    if (loginForm || loginPage) return false;
    if (textarea) return true;
    return !document.querySelector('a[href*="login"]');
  }

  function getInputElement() {
    return (
      document.querySelector('textarea#chat-input') ||
      document.querySelector('textarea[placeholder*="Send"]') ||
      document.querySelector('textarea[placeholder*="message"]') ||
      document.querySelector('textarea[placeholder*="Message"]') ||
      document.querySelector('textarea[class*="chat"]') ||
      document.querySelector('div[contenteditable="true"]') ||
      document.querySelector('textarea')
    );
  }

  function getSendButton() {
    return (
      document.querySelector('button[aria-label="Send"]') ||
      document.querySelector('div[role="button"][aria-label="Send"]') ||
      document.querySelector('button[class*="send"]') ||
      document.querySelector('button[data-testid="send-button"]') ||
      // DeepSeek often uses an SVG icon button near the textarea
      (() => {
        const textareas = document.querySelectorAll('textarea');
        if (textareas.length > 0) {
          const container = textareas[textareas.length - 1].closest('form, .chat-input-container, div[class*="input"]');
          if (container) {
            return container.querySelector('button:not([disabled])') ||
                   container.querySelector('div[role="button"]');
          }
        }
        return null;
      })()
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
      el.focus();
      el.textContent = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    }
  }

  function isResponseComplete() {
    // DeepSeek shows a stop button or loading indicator during generation
    const stopBtn = document.querySelector('button[aria-label="Stop generating"], button[class*="stop"]');
    if (stopBtn && stopBtn.offsetParent !== null) return false;

    // Check for any streaming/loading indicators
    const loading = document.querySelector('.loading-indicator, .streaming, [class*="loading"]');
    if (loading && loading.offsetParent !== null) return false;

    // Check for cursor/blinking animation in response
    const cursor = document.querySelector('.blinking-cursor, .typing-indicator');
    if (cursor && cursor.offsetParent !== null) return false;

    return true;
  }

  function getLatestResponse() {
    // DeepSeek assistant messages
    const messages = document.querySelectorAll(
      '.ds-markdown--block, ' +
      '[class*="assistant"] .markdown-body, ' +
      '[class*="message"][class*="assistant"], ' +
      'div[class*="bot-message"], ' +
      '.message-content'
    );

    if (messages.length === 0) {
      // Broader fallback
      const allMsgs = document.querySelectorAll('[class*="message"]');
      const assistantMsgs = Array.from(allMsgs).filter(el => {
        const cls = el.className || '';
        return cls.includes('assistant') || cls.includes('bot') || cls.includes('ai');
      });
      if (assistantMsgs.length > 0) {
        return assistantMsgs[assistantMsgs.length - 1].innerText || null;
      }
      return null;
    }

    const lastMsg = messages[messages.length - 1];
    return lastMsg.innerText || lastMsg.textContent || null;
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function waitForResponse(requestId, timeoutMs = 120000) {
    const startTime = Date.now();

    // Count current assistant messages to detect new one
    const initialContent = getLatestResponse() || '';

    // Wait for response to start
    while (Date.now() - startTime < 15000) {
      const current = getLatestResponse() || '';
      if (current !== initialContent && current.length > initialContent.length) break;
      await sleep(300);
    }

    // Wait for response to complete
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
        if (currentText && currentText !== lastText) {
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

    return lastText || getLatestResponse() || 'Response timeout.';
  }

  async function sendPrompt(prompt, requestId) {
    if (isProcessing) {
      throw new Error('Already processing a request');
    }
    isProcessing = true;

    try {
      const input = getInputElement();
      if (!input) {
        throw new Error('DeepSeek input field not found. Make sure you are logged in and on the chat page.');
      }

      setInputValue(input, prompt);
      await sleep(500);

      const sendBtn = getSendButton();
      if (sendBtn && !sendBtn.disabled) {
        sendBtn.click();
      } else {
        input.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true
        }));
        await sleep(100);
        input.dispatchEvent(new KeyboardEvent('keypress', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true
        }));
        await sleep(100);
        input.dispatchEvent(new KeyboardEvent('keyup', {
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
      document.querySelector('a[class*="new-chat"], button[class*="new-chat"]') ||
      document.querySelector('div[class*="sidebar"] a:first-child') ||
      document.querySelector('a[href="/"]');
    if (newChatBtn) {
      newChatBtn.click();
      return true;
    }
    window.location.href = 'https://chat.deepseek.com/';
    return true;
  }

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

  setTimeout(() => {
    chrome.runtime.sendMessage({
      type: 'CONTENT_SCRIPT_READY',
      provider: PROVIDER,
      loggedIn: checkLoggedIn()
    });
  }, 2000);
})();
