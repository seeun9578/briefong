/**
 * popup.js
 * Chrome Extension Popup UI 로직
 * 담당: 정연진
 *
 * [역할]
 * 사용자가 설정한 모드/옵션을 content.js에 전달한다.
 * TOGGLE_VIEW / CHANGE_MODE / REPLAY_BRIEFING 액션을 지원한다.
 */

const toggleBtn = document.getElementById('toggleBtn');
const includeVisualCheckbox = document.getElementById('includeVisual');
let isActive = false;

// 저장된 상태 불러오기
chrome.storage.local.get(['isActive', 'mode', 'includeVisual'], (result) => {
  isActive = result.isActive || false;
  updateButtonState();
  if (result.mode) {
    const radio = document.querySelector(`input[name="mode"][value="${result.mode}"]`);
    if (radio) radio.checked = true;
  }
  if (result.includeVisual) {
    includeVisualCheckbox.checked = result.includeVisual;
  }
});

// 모드 변경 시 CHANGE_MODE 전송
document.querySelectorAll('input[name="mode"]').forEach(radio => {
  radio.addEventListener('change', () => {
    if (!isActive) return;
    const mode = radio.value;
    chrome.storage.local.set({ mode });
    sendAction('CHANGE_MODE', { mode });
  });
});

// 토글 버튼 클릭
toggleBtn.addEventListener('click', () => {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  const includeVisual = includeVisualCheckbox.checked;
  isActive = !isActive;

  chrome.storage.local.set({ isActive, mode, includeVisual });
  sendAction('TOGGLE_VIEW', { mode, includeVisual });
  updateButtonState();
});

function sendAction(action, payload = {}) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, { action, ...payload });
    }
  });
}

function updateButtonState() {
  if (isActive) {
    toggleBtn.textContent = '✕ 접근성 뷰 끄기';
    toggleBtn.classList.add('active');
  } else {
    toggleBtn.textContent = '접근성 뷰 켜기';
    toggleBtn.classList.remove('active');
  }
}
