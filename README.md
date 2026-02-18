# AI Web IDE — Direct Browser AI Integration

A professional web-based code editor that connects **directly** to ChatGPT and DeepSeek through your browser — no API keys, no tokens, completely free.

## How It Works

The system has two parts:

1. **`index.html`** — The IDE itself (Monaco editor, file explorer, AI chat panel)
2. **`extension/`** — A Chrome/Edge extension that bridges the IDE to your logged-in ChatGPT and DeepSeek sessions

The extension injects content scripts into `chatgpt.com` and `chat.deepseek.com`. When you send a prompt from the IDE, the extension types it into the real ChatGPT/DeepSeek chat interface, waits for the response, and sends it back. All communication uses Chrome's `runtime.sendMessageExternal` API.

```
                  ┌───────────────────────┐
                  │   Extension (BG)      │
                  │   background.js       │
                  └───┬──────────────┬────┘
                      │              │
         chrome.runtime.sendMessage  │  chrome.tabs.sendMessage
                      │              │
            ┌─────────┴──┐    ┌──────┴───────────┐
            │ IDE Page   │    │ ChatGPT/DeepSeek  │
            │ index.html │    │ content scripts   │
            └────────────┘    └──────────────────-┘

Transport A (http/https):  IDE ──chrome.runtime.sendMessageExternal──► BG
Transport B (file:// etc): IDE ──window.postMessage──► content-bridge.js ──chrome.runtime.sendMessage──► BG
```

## Requirements

- **Google Chrome** or **Microsoft Edge** (Chromium-based)
- A ChatGPT account (free or paid) and/or a DeepSeek account
- The IDE page served over `http://`, `https://`, or `file://`

## Setup

### Step 1 — Load the Extension

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge)
2. Enable **Developer mode** (toggle in the top right)
3. Click **"Load unpacked"**
4. Select the `extension/` folder from this project
5. Note the **Extension ID** shown (e.g. `abcdefghijklmnopqrstuvwxyz`)

### Step 2 — Enable file:// access (if opening index.html directly)

1. On the extensions page, find **AI Web IDE Bridge** and click **Details**
2. Toggle on **"Allow access to file URLs"**
3. This lets the extension's bridge content script auto-detect the IDE on `file://` pages

Alternatively, serve the IDE with a local HTTP server:
```bash
python -m http.server 8080
# Then open http://localhost:8080
```

### Step 3 — Open the IDE

Open `index.html` in your browser. The extension auto-detects the page and connects.
If auto-detection fails, click "View Setup Instructions" in the IDE to enter the extension ID manually.

### Step 4 — Log In to AI Providers

1. Open [chatgpt.com](https://chatgpt.com) in another tab and log in
2. Open [chat.deepseek.com](https://chat.deepseek.com) in another tab and log in
3. Return to the IDE and click **"Refresh Status"**
4. The provider cards should show green status dots

### Step 5 — Start Building

1. Select a project template from the left sidebar
2. Click **"New Project"** and choose a folder on your computer
3. Click the green provider card (ChatGPT or DeepSeek) to select it
4. Type what you want to build in the chat input
5. Press **Ctrl+Enter** or click **Send**
6. The AI generates code and files are created automatically

## Project Structure

```
├── index.html                 # Main IDE page
├── README.md                  # This file
└── extension/
    ├── manifest.json          # Chrome Extension Manifest V3
    ├── background.js          # Service worker — message routing
    ├── content-chatgpt.js     # Content script for chatgpt.com
    ├── content-deepseek.js    # Content script for chat.deepseek.com
    ├── content-bridge.js      # Bridge for file:// and localhost pages
    ├── popup.html             # Extension popup UI
    ├── popup.js               # Extension popup logic
    └── icons/
        ├── icon16.png
        ├── icon48.png
        └── icon128.png
```

## Features

- **No API keys required** — uses your existing browser sessions
- **Browser detection** — automatically detects Chrome or Edge
- **Login checking** — verifies you're logged into ChatGPT/DeepSeek
- **Provider selection** — choose between ChatGPT and DeepSeek per message
- **Monaco Editor** — full VS Code editing experience
- **File System Access API** — reads/writes files directly on your computer
- **Auto file creation** — AI responses with code blocks create files automatically
- **Project templates** — pre-configured prompts for common project types
- **Tab management** — open, edit, and save multiple files
- **Streaming indicators** — see partial responses as they generate

## Supported Project Templates

| Template | Description |
|----------|-------------|
| HTML/CSS/JS | Static website with modern JS |
| PHP Application | Pure PHP with MVC structure |
| Laravel App | Laravel framework project |
| CodeIgniter | CodeIgniter 4 application |
| WordPress Plugin | Complete plugin structure |
| Full Stack App | React + Node.js + Database |
| Shopify App | Shopify integration |
| Chrome Extension | Manifest V3 extension |
| REST API | Express.js API server |
| Database Project | Custom database with APIs |

## Troubleshooting

**Extension not connecting**
- Verify the Extension ID is correct (no spaces, exact match)
- Make sure Developer mode is enabled
- Reload the extension after any changes
- Check that the IDE page is served over `http://`, `https://`, or `file://`

**ChatGPT/DeepSeek not detected as logged in**
- Open the provider in a new tab and confirm you can see the chat interface
- Make sure you're not on a login page
- Wait a few seconds after the page loads, then click Refresh Status
- Try reloading the provider page

**Files not being created**
- Make sure you selected a project directory with "New Project" or "Open Folder"
- The File System Access API requires Chrome or Edge
- Grant read/write permissions when the browser prompts

**Slow responses**
- The extension waits up to 120 seconds for a response
- Complex prompts may take longer on free-tier accounts
- Try breaking large requests into smaller ones

## Security & Privacy

- All files are stored locally on your computer
- The extension only runs on `chatgpt.com` and `chat.deepseek.com`
- No data is sent to any third-party server
- The extension ID is stored in `localStorage` only
- Communication between the IDE and extension uses Chrome's secure messaging API
