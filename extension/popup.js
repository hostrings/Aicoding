function updateUI(status) {
  const providers = ['chatgpt', 'deepseek'];
  for (const p of providers) {
    const badge = document.getElementById(`${p}-status`);
    const detail = document.getElementById(`${p}-detail`);
    const data = status[p];

    if (!data) {
      badge.textContent = 'Unknown';
      badge.className = 'status-badge disconnected';
      detail.textContent = 'Could not retrieve status';
      continue;
    }

    if (data.loggedIn) {
      badge.textContent = 'Connected';
      badge.className = 'status-badge connected';
      detail.textContent = 'Logged in and ready to use';
    } else if (data.tabOpen) {
      badge.textContent = 'Not Logged In';
      badge.className = 'status-badge disconnected';
      detail.textContent = 'Tab is open but not logged in. Please log in.';
    } else {
      badge.textContent = 'No Tab';
      badge.className = 'status-badge disconnected';
      detail.textContent = 'No tab open. Click the button below to open.';
    }
  }
}

async function refreshStatus() {
  const badges = document.querySelectorAll('.status-badge');
  badges.forEach(b => { b.textContent = 'Checking...'; b.className = 'status-badge checking'; });

  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
    if (response && response.ok) {
      updateUI(response);
    }
  } catch (err) {
    console.error('Error checking status:', err);
  }
}

document.getElementById('open-chatgpt').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'OPEN_PROVIDER_TAB', provider: 'chatgpt' });
  setTimeout(refreshStatus, 3000);
});

document.getElementById('open-deepseek').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'OPEN_PROVIDER_TAB', provider: 'deepseek' });
  setTimeout(refreshStatus, 3000);
});

document.getElementById('refresh-btn').addEventListener('click', refreshStatus);

refreshStatus();
