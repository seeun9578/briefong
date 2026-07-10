/**
 * content.js
 * Chrome Extension Content Script 진입점
 * 담당: 정연진 (파이프라인 orchestration)
 *
 * [실행 순서]
 * 1. CDAPerformanceTracker.captureBeforeMetrics() — 원본 페이지 기준 측정 (임정윤)
 * 2. CDAParser.parseDOM() — DOM 파싱 (하서현)
 * 3. CDAHeuristic.calculateScores() — 중요도 점수 산출 (홍세은)
 * 4. CDADomBuilder.buildVirtualDOM() — 접근성 뷰 생성 (정연진)
 * 5. CDATabIndex.disableOriginalPageFocus() — 원본 포커스 차단 (정연진)
 * 6. CDADomBuilder.mountAccessibilityView() — 마운트 + CDA_VIEW_MOUNTED 이벤트 (정연진)
 * 7. CDATabIndex.applyTabIndex() — tabindex 재조정 (정연진)
 */

let isActive = false;

function runPipeline(mode) {
  try {
    let beforeMetrics = null;
    if (window.CDAPerformanceTracker) {
      beforeMetrics = window.CDAPerformanceTracker.captureBeforeMetrics({
        mode,
        url: location.href,
      });
    }

    let nodeFeatures = [];
    if (window.CDAParser) {
      nodeFeatures = window.CDAParser.parseDOM(document.body, { mode });
    } else {
      console.warn('CDA: CDAParser 없음 — mock 데이터로 실행');
      nodeFeatures = _mockParse();
    }

    let scoredNodes = [];
    if (window.CDAHeuristic) {
      scoredNodes = window.CDAHeuristic.calculateScores(nodeFeatures, { mode });
    } else {
      console.warn('CDA: CDAHeuristic 없음 — mock 데이터로 실행');
      scoredNodes = _mockScore(nodeFeatures);
    }

    if (!window.CDADomBuilder) {
      console.error('CDA: CDADomBuilder 모듈 없음 — virtualDom.js 로드 확인 필요');
      return;
    }

    const { root, targetMap, summaryCounts } = window.CDADomBuilder.buildVirtualDOM(
      scoredNodes,
      { mode, threshold: 5 }
    );

    if (!window.CDATabIndex) {
      console.error('CDA: CDATabIndex 모듈 없음 — tabindexManager.js 로드 확인 필요');
      return;
    }

    window.CDATabIndex.disableOriginalPageFocus();

    window.CDADomBuilder.mountAccessibilityView(root, {
      mode,
      targetMap,
      summaryCounts,
      scoredNodes,
      beforeMetrics,
    });

    window.CDATabIndex.applyTabIndex(root);

    isActive = true;
    chrome.storage.local.set({ isActive: true });

  } catch (err) {
    console.error('CDA: 파이프라인 실행 중 오류 발생 —', err);
  }
}

function cleanupCDA() {
  if (window.CDADomBuilder) window.CDADomBuilder.unmountAccessibilityView();
  if (window.CDATabIndex) window.CDATabIndex.restoreOriginalPageFocus();
  isActive = false;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'TOGGLE_VIEW') {
    if (isActive) {
      cleanupCDA();
      sendResponse({ status: 'off' });
    } else {
      runPipeline(message.mode || 'product');
      sendResponse({ status: 'on' });
    }
    return true;
  }

  if (message.action === 'CHANGE_MODE') {
    if (isActive) {
      cleanupCDA();
      runPipeline(message.mode || 'product');
      sendResponse({ status: 'mode_changed', mode: message.mode });
    }
    return true;
  }

  if (message.action === 'REPLAY_BRIEFING') {
    const briefingModule = window.CDAPageBriefing || window.CDABriefing;
    if (briefingModule && typeof briefingModule.replayBriefing === 'function') {
      briefingModule.replayBriefing();
    }
    sendResponse({ status: 'replayed' });
    return true;
  }
});

// 닫기 버튼으로 뷰를 닫은 경우 storage/isActive 동기화
document.addEventListener('CDA_VIEW_UNMOUNTED', () => {
  if (isActive) {
    isActive = false;
    chrome.storage.local.set({ isActive: false });
  }
});

// ─── mock 함수 (팀원 코드 없을 때 임시 동작용) ───────────────────────────
function _mockParse() {
  return Array.from(
    document.querySelectorAll('h1, h2, h3, p, main, article, section, button')
  ).map((node, i) => ({
    cdaNodeId: 'cda-node-' + String(i).padStart(6, '0'),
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
    reasons: ['tag:' + features.tagName],
    priorityRank: i,
  }));
}
