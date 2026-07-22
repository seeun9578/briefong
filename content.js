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

// 검색 결과 페이지 파이프라인
function runSearchPipeline() {
  if (!window.CDADomBuilder) return;
  if (!window.CDASearchAssist) return;

  var results = window.CDASearchAssist.getResults();

  var doMount = function(r) {
    var built = window.CDADomBuilder.buildSearchResultsDOM(r);
    window.CDADomBuilder.mountAccessibilityView(built.root, {
      mode: 'search', targetMap: {}, summaryCounts: built.summaryCounts,
    });
    isActive = true;
    chrome.storage.local.set({ isActive: true });
    if (r.length > 0) {
      setTimeout(function() {
        speechSynthesis.cancel();
        var utt = new SpeechSynthesisUtterance(
          '검색 결과 ' + r.length + '개를 보여줍니다. ' +
          r.map(function(p,i){ return (i+1)+'번: '+p.title+(p.price?', '+p.price:''); }).join('. ') +
          '. 스페이스를 누르고 첫번째, 두번째 하고 말하면 해당 상품으로 이동합니다. ' +
          '가격순 이라고 하면 가격 낮은 순으로 정렬하고, 비교해줘 라고 하면 AI가 분석합니다.'
        );
        utt.lang = 'ko-KR'; utt.rate = 1.0;
        speechSynthesis.speak(utt);
      }, 3500);
    }
  };

  if (results.length > 0) {
    doMount(results);
  } else {
    // 결과 아직 없으면 최대 5회 재시도
    var attempts = 0;
    var wait = function() {
      results = window.CDASearchAssist.getResults();
      if (results.length > 0 || attempts >= 5) {
        doMount(results);
      } else {
        attempts++;
        setTimeout(wait, 900);
      }
    };
    wait();
  }
}

function runPipeline(mode) {
  // 검색 결과 페이지면 별도 파이프라인 사용
  if (window.CDASearchAssist && window.CDASearchAssist.isSearchPage()) {
    runSearchPipeline();
    return;
  }

  try {
    let beforeMetrics = null;
    if (window.CDAPerformanceTracker) {
      beforeMetrics = window.CDAPerformanceTracker.captureBeforeMetrics({
        mode,
        url: location.href,
      });
    }

    // ── DOM 파싱 ──────────────────────────────────────────────────────────
    let nodeFeatures = [];
    if (window.CDAParser) {
      nodeFeatures = window.CDAParser.parseDOM(document.body, { mode });
    }
    if (nodeFeatures.length === 0) {
      console.warn('CDA: parseDOM 빈 결과 — _mockParse 폴백');
      nodeFeatures = _mockParse();
    }

    // ── GCE 메인 콘텐츠 추출 ──────────────────────────────────────────────
    let gceResult = null;
    if (window.CDASegmentExtractor) {
      try {
        gceResult = window.CDASegmentExtractor.runGCE(document.body);
        if (gceResult) {
          console.log('[CDA] GCE 메인 콘텐츠 확정:', gceResult.mainContent.tagName, '(score:', gceResult.gceScore.toFixed(0) + ')');
        }
      } catch(e) {
        console.warn('[CDA] GCE 실패 (무시):', e.message);
      }
    }

    // ── 중요도 점수 산출 (GCE 결과 전달) ─────────────────────────────────
    let scoredNodes = [];
    if (window.CDAHeuristic) {
      scoredNodes = window.CDAHeuristic.calculateScores(nodeFeatures, {
        mode,
        mainContentNode: gceResult && gceResult.mainContent,
      });
    } else {
      console.warn('CDA: CDAHeuristic 없음 — mock 데이터로 실행');
      scoredNodes = _mockScore(nodeFeatures);
    }
    if (scoredNodes.length > 0 && !('features' in scoredNodes[0])) {
      scoredNodes = _mockScore(nodeFeatures);
    }
    // 노이즈 필터 파이프라인
    if (window.CDAHeuristic && window.CDAHeuristic.filterNoise) {
      scoredNodes = window.CDAHeuristic.filterNoise(scoredNodes);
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

// 음성 명령 "켜줘" → 파이프라인 실행
document.addEventListener('CDA_RUN_PIPELINE', (e) => {
  if (!isActive) {
    const mode = (e.detail && e.detail.mode) || 'product';
    runPipeline(mode);
  }
});

// 닫기 버튼으로 뷰를 닫은 경우 storage/isActive 동기화
document.addEventListener('CDA_VIEW_UNMOUNTED', () => {
  if (isActive) {
    isActive = false;
    chrome.storage.local.set({ isActive: false });
  }
});

// ── 장바구니 페이지 도착 시 자동 읽기 ───────────────────────────────────
if (/coupang\.com\/(vp\/)?cart/.test(window.location.href)) {
  chrome.storage.local.get(['cdaAutoReadCart'], function(r) {
    if (!r.cdaAutoReadCart) return;
    chrome.storage.local.remove('cdaAutoReadCart');
    var doRead = function() {
      if (window.CDACoupangAssist) window.CDACoupangAssist.readCartContents();
    };
    if (document.readyState === 'complete') setTimeout(doRead, 2000);
    else window.addEventListener('load', function() { setTimeout(doRead, 1500); });
  });
}

// ── 상품 페이지 도착 시 자동 리뷰 분석 ──────────────────────────────────
if (window.location.hostname.includes('coupang.com')) {
  chrome.storage.local.get(['cdaAutoReview'], function (r) {
    if (!r.cdaAutoReview) return;
    chrome.storage.local.remove('cdaAutoReview');
    // 페이지 로드 완료 후 리뷰 분석
    var doReview = function () {
      if (window.CDAReviewAnalyzer) {
        window.CDAReviewAnalyzer.analyzeAndSpeak();
      }
    };
    if (document.readyState === 'complete') setTimeout(doReview, 3000);
    else window.addEventListener('load', function () { setTimeout(doReview, 2000); });
  });
}

// ── Omnibox(cp) 진입 시 쿠팡에서 자동 접근성 뷰 실행 ────────────────────
if (window.location.hostname.includes('coupang.com')) {
  chrome.storage.local.get(['cdaAutoOverlay'], function (result) {
    if (!result.cdaAutoOverlay) return;
    chrome.storage.local.remove('cdaAutoOverlay');
    // 페이지 렌더링 완료 대기 후 파이프라인 실행
    var tryRun = function (attempts) {
      if (isActive) return;
      if (document.readyState === 'complete' || attempts > 10) {
        runPipeline('product');
      } else {
        setTimeout(function () { tryRun(attempts + 1); }, 400);
      }
    };
    setTimeout(function () { tryRun(0); }, 1200);
  });
}

// ─── 스마트 파싱 (쿠팡 + 일반 쇼핑몰 클래스 기반) ───────────────────────
const _ROLE_SELECTORS = [
  {
    role: 'productTitle', score: 15,
    selectors: [
      'h1',
      '.prod-buy-header__title',
      '[class*="product-title"]', '[class*="productTitle"]',
      '[class*="prod-name"]', '[class*="item-name"]',
      '[class*="goods-name"]', '[class*="goodsName"]',
      '[itemprop="name"]',
    ],
  },
  {
    role: 'price', score: 14,
    selectors: [
      '.prod-price-amount', '.total-price',
      '[class*="sale-price"]', '[class*="salePrice"]',
      '[class*="price-value"]', '[class*="priceValue"]',
      '[class*="final-price"]', '[class*="finalPrice"]',
      '[data-price]', '[class*="selling-price"]',
    ],
  },
  {
    role: 'buyButton', score: 13,
    selectors: [
      'button[class*="buy"]', 'button[class*="cart"]',
      'button[class*="order"]', 'button[class*="purchase"]',
      '.prod-btn-wrap button', '[class*="buyButton"]',
      '[class*="addCart"]', '[class*="add-cart"]',
      'a[class*="buy"]',
    ],
  },
  {
    role: 'delivery', score: 8,
    selectors: [
      '[class*="delivery"]', '[class*="shipping"]',
      '[class*="dispatch"]', '[class*="rocket"]',
    ],
  },
  {
    role: 'optionSelector', score: 7,
    selectors: [
      'select', '[class*="option-select"]',
      '[class*="optionSelect"]', '[class*="variant"]',
    ],
  },
  {
    role: 'review', score: 6,
    selectors: [
      '[class*="review-summary"]', '[class*="reviewSummary"]',
      '[class*="rating-summary"]', '[class*="starRate"]',
      '.sdp-review__average',
    ],
  },
  {
    role: 'detail', score: 5,
    selectors: [
      '[class*="product-detail"]', '[class*="productDetail"]',
      '[class*="item-description"]', '.detail-area',
      'article', '[class*="description"]',
    ],
  },
];

function _mockParse() {
  const seen = new Set();
  const result = [];
  let idx = 0;

  function addNode(node, role, score) {
    if (seen.has(node)) return;
    // 화면에 보이지 않는 요소 제외 (offsetParent null = 숨김)
    if (!node.offsetWidth && !node.offsetHeight) return;
    const text = (node.innerText || node.textContent || '').trim();
    if (text.length < 1 && node.tagName !== 'SELECT') return;
    seen.add(node);
    result.push({
      cdaNodeId: 'cda-node-' + String(idx).padStart(6, '0'),
      sourceIndex: idx++,
      tagName: node.tagName.toLowerCase(),
      id: node.id || '',
      className: typeof node.className === 'string' ? node.className : '',
      text: text.slice(0, 200),
      textLength: text.length,
      textDensity: 0.5,
      linkCount: node.querySelectorAll('a').length,
      buttonCount: node.querySelectorAll('button').length,
      rect: node.getBoundingClientRect(),
      isHidden: false,
      isDynamic: false,
      _node: node,
      _role: role,
      _score: score,
    });
  }

  // 역할별 선택자로 우선 수집
  _ROLE_SELECTORS.forEach(({ role, score, selectors }) => {
    selectors.forEach(sel => {
      try {
        document.querySelectorAll(sel).forEach(node => addNode(node, role, score));
      } catch (e) {}
    });
  });

  // 못 잡은 일반 요소 보충 (텍스트 있는 것만)
  document.querySelectorAll('h1, h2, h3, button').forEach(node => {
    const text = (node.innerText || '').trim();
    if (text.length > 1) addNode(node, null, 3);
  });

  return result;
}

function _mockScore(nodeFeatures) {
  const tagRoles = {
    h1: 'productTitle', h2: 'detail', h3: 'detail',
    button: 'buyButton', select: 'optionSelector',
    article: 'detail', main: 'detail',
  };

  return nodeFeatures.map((features, i) => {
    const role = features._role || tagRoles[features.tagName] || 'unknown';
    const score = (features._score || 3) + Math.min((features.textLength || 0) / 80, 4);
    return {
      cdaNodeId: features.cdaNodeId,
      features,
      score,
      role,
      isNoise: features.textLength < 1,
      reasons: [role],
      priorityRank: i,
    };
  });
}
