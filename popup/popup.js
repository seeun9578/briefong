/**
 * popup.js
 * Chrome Extension Popup UI 로직
 * 담당: 정연진
 */

const toggleBtn = document.getElementById('toggleBtn');
const replayBtn = document.getElementById('replayBtn');
const includeVisualCheckbox = document.getElementById('includeVisual');
const apiKeyInput = document.getElementById('apiKeyInput');
const saveApiKeyBtn = document.getElementById('saveApiKey');
const apiStatus = document.getElementById('apiStatus');
let isActive = false;

chrome.storage.local.get(['isActive', 'mode', 'includeVisual', 'cdaApiKey'], (result) => {
  isActive = result.isActive || false;
  updateButtonState();
  if (result.mode) {
    const radio = document.querySelector('input[name="mode"][value="' + result.mode + '"]');
    if (radio) radio.checked = true;
  }
  if (result.includeVisual) {
    includeVisualCheckbox.checked = result.includeVisual;
  }
  if (result.cdaApiKey) {
    apiKeyInput.value = result.cdaApiKey;
    apiStatus.textContent = '✓ 저장됨 (AI 분석 활성)';
    apiStatus.style.color = '#16a34a';
  }
});

saveApiKeyBtn.addEventListener('click', () => {
  const key = apiKeyInput.value.trim();
  if (!key) {
    chrome.storage.local.remove('cdaApiKey');
    apiStatus.textContent = '삭제됨';
    apiStatus.style.color = '#6b7280';
    return;
  }
  chrome.storage.local.set({ cdaApiKey: key }, () => {
    apiStatus.textContent = '✓ 저장됨 (AI 분석 활성)';
    apiStatus.style.color = '#16a34a';
  });
});

document.querySelectorAll('input[name="mode"]').forEach(radio => {
  radio.addEventListener('change', () => {
    if (!isActive) return;
    const mode = radio.value;
    chrome.storage.local.set({ mode });
    sendAction('CHANGE_MODE', { mode });
  });
});

toggleBtn.addEventListener('click', () => {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  const includeVisual = includeVisualCheckbox.checked;
  isActive = !isActive;

  chrome.storage.local.set({ isActive, mode, includeVisual });
  sendAction('TOGGLE_VIEW', { mode, includeVisual });
  updateButtonState();
});

replayBtn.addEventListener('click', () => {
  if (!isActive) return;
  sendAction('REPLAY_BRIEFING');
});

function sendAction(action, payload) {
  const data = Object.assign({ action }, payload || {});
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, data);
    }
  });
}

function updateButtonState() {
  if (isActive) {
    toggleBtn.textContent = '✕ 접근성 뷰 끄기';
    toggleBtn.classList.add('active');
    replayBtn.disabled = false;
    replayBtn.style.opacity = '1';
  } else {
    toggleBtn.textContent = '접근성 뷰 켜기';
    toggleBtn.classList.remove('active');
    replayBtn.disabled = true;
    replayBtn.style.opacity = '0.4';
  }
}
