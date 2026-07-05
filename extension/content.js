/**
 * content.js
 * Chrome Extension Content Script 진입점
 * 담당: 정연진 (파이프라인 orchestration)
 *
 * [실행 순서 - 통합 가이드 6-1 기준]
 * 1. CDAPerformanceTracker.captureBeforeMetrics() — 원본 페이지 기준 측정 (임정윤)
 * 2. CDAParser.parseDOM() — DOM 파싱 (하서현)
 * 3. CDAHeuristic.calculateScores() — 중요도 점수 산출 (홍세은)
 * 4. CDADomBuilder.buildVirtualDOM() — 접근성 뷰 생성 (정연진)
 * 5. CDATabIndex.disableOriginalPageFocus() — 원본 포커스 차단 (정연진)
 * 6. CDADomBuilder.mountAccessibilityView() — 마운트 + CDA_VIEW_MOUNTED 이벤트 (정연진)
 *    → 이벤트 받아서 임정윤 pageBriefing.js, shortcutHandler.js 자동 실행
 *
 * ⚠️ 주의: 번들러 미사용 구조이므로 import/export 대신
 * manifest.json content_scripts 파일 순서로 각 모듈을 로드하고
 * window.CDAParser / window.CDAHeuristic 등 네임스페이스로 접근한다.
 *
 * [manifest.json content_scripts 파일 순서]
 * 1. src/parser/domParser.js (하서현)
 * 2. src/parser/mutationWatcher.js (하서현)
 * 3. src/heuristic/scoreCalculator.js (홍세은)
 * 4. src/heuristic/noiseFilter.js (홍세은)
 * 5. src/dom-builder/virtualDom.js (정연진)
 * 6. src/dom-builder/tabindexManager.js (정연진)
 * 7. src/audio-interface/pageBriefing.js (임정윤)
 * 8. src/audio-interface/shortcutHandler.js (임정윤)
 * 9. src/audio-interface/performanceTracker.js (임정윤)
 * 10. extension/content.js (정연진 - 진입점)
 */

let isActive = false;

/**
 * 전체 파이프라인 실행
 * @param {string} mode - 'product' | 'article' | 'link'
 */
function runPipeline(mode) {
  // Step 1. beforeMetrics 먼저 측정
  // ⚠️ 반드시 buildVirtualDOM/mount 전에 실행해야 원본 페이지 기준값을 잡을 수 있음
  // (임정윤 performanceTracker.js 담당)
  let beforeMetrics = null;
  if (window.CDAPerformanceTracker) {
    beforeMetrics = window.CDAPerformanceTracker.captureBeforeMetrics({
      mode,
      url: location.href,
    });
  }

  // Step 2. DOM 파싱 (하서현 domParser.js)
  // TODO: 하서현 코드 연결 후 아래 mock 제거
  let nodeFeatures = [];
  if (window.CDAParser) {
    nodeFeatures = window.CDAParser.parseDOM(document.body, { mode });
  } else {
    // mock: 하서현 코드 없을 때 임시 동작
    console.warn('CDA: CDAParser 없음 — mock 데이터로 실행');
    nodeFeatures = _mockParse();
  }

  // Step 3. 중요도 점수 산출 (홍세은 scoreCalculator.js)
  // TODO: 홍세은 코드 연결 후 아래 mock 제거
  let scoredNodes = [];
  if (window.CDAHeuristic) {
    scoredNodes = window.CDAHeuristic.calculateScores(nodeFeatures, { mode });
  } else {
    console.warn('CDA: CDAHeuristic 없음 — mock 데이터로 실행');
    scoredNodes = _mockScore(nodeFeatures);
  }

  // Step 4. 접근성 뷰 생성 (정연진 virtualDom.js)
  const { root, targetMap, summaryCounts } = window.CDADomBuilder.buildVirtualDOM(
    scoredNodes,
    { mode, threshold: 5 }
  );

  // Step 5. 원본 페이지 포커스 차단 (정연진 tabindexManager.js)
  window.CDATabIndex.disableOriginalPageFocus();

  // Step 6. 접근성 뷰 마운트 + CDA_VIEW_MOUNTED 이벤트 발생
  // → 임정윤 pageBriefing.js, shortcutHandler.js가 이 이벤트를 수신해 자동 실행됨
  window.CDADomBuilder.mountAccessibilityView(root, {
    mode,
    targetMap,
    summaryCounts,
    scoredNodes,
    beforeMetrics,
  });

  // Step 7. tabindex 조정 (정연진 tabindexManager.js)
  window.CDATabIndex.applyTabIndex(root);

  isActive = true;
  chrome.storage.local.set({ isActive: true });
}

/**
 * 접근성 뷰 종료 및 원상복구
 */
function cleanupCDA() {
  window.CDADomBuilder.unmountAccessibilityView();
  window.CDATabIndex.restoreOriginalPageFocus();
  isActive = false;
}

// popup.js로부터 메시지 수신
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'TOGGLE_VIEW') {
    if (isActive) {
      cleanupCDA();
      sendResponse({ status: 'off' });
    } else {
      runPipeline(message.mode || 'product');
      sendResponse({ status: 'on' });
    }
  }

  if (message.action === 'CHANGE_MODE') {
    if (isActive) {
      cleanupCDA();
      runPipeline(message.mode || 'product');
      sendResponse({ status: 'mode_changed', mode: message.mode });
    }
  }

  if (message.action === 'REPLAY_BRIEFING') {
    const briefingModule = window.CDAPageBriefing || window.CDABriefing;
    if (briefingModule && typeof briefingModule.replayBriefing === 'function') {
      briefingModule.replayBriefing();
    }
    sendResponse({ status: 'replayed' });
  }
});

// 닫기 버튼으로 뷰를 닫은 경우 storage/isActive 동기화
document.addEventListener('CDA_VIEW_UNMOUNTED', () => {
  if (isActive) {
    isActive = false;
    chrome.storage.local.set({ isActive: false });
  }
});

// ─── mock 함수 (팀원 코드 없을 때 임시 동작용) ──────────────────────────
function _mockParse() {
  return Array.from(
    document.querySelectorAll('h1, h2, h3, p, main, article, section, button')
  ).map((node, i) => ({
    cdaNodeId: `cda-node-${String(i).padStart(6, '0')}`,
    sourceIndex: i,
    tagName: node.tagName.toLowerCase(),
    id: node.id || '',
    className: node.className || '',
    text: (node.innerText || '').trim().slice(0, 100),
    textLength: (node.innerText || '').trim().length,
    textDensity: 0.5,
    linkCount: node.querySelectorAll('a').length,
    buttonCount: node.querySelectorAll('button').length,
    rect: node.getBoundingClientRect(),
    isHidden: false,
    isDynamic: false,
    _node: node,
  }));
}

function _mockScore(nodeFeatures) {
  const weights = { h1: 12, h2: 10, h3: 8, main: 15, article: 12, section: 6, p: 5, button: 8 };
  const roleMap = { h1: 'productTitle', h2: 'detail', button: 'buyButton', p: 'detail' };
  return nodeFeatures.map((features, i) => ({
    cdaNodeId: features.cdaNodeId,
    features,
    score: (weights[features.tagName] || 0) + Math.min(features.textLength / 50, 5),
    role: roleMap[features.tagName] || 'unknown',
    isNoise: false,
    reasons: [`tag:${features.tagName}`],
    priorityRank: i,
  }));
}
