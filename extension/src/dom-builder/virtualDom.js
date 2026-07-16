/**
 * virtualDom.js
 * 비선형 Virtual DOM 재구성 모듈
 * 담당: 정연진
 *
 * [통합 가이드 기준 필수 사항]
 * - 접근성 뷰 root ID: cda-root
 * - 브리핑 영역 ID: cda-briefing (임정윤이 텍스트 삽입)
 * - 상품명 ID: cda-product-title (Alt+P 이동 목적지)
 * - 가격 ID: cda-price (Alt+C 이동 목적지)
 * - 구매버튼 그룹 ID: cda-buy-button-group (Alt+B 이동 목적지)
 * - 상세정보 ID: cda-detail (Alt+D 이동 목적지)
 * - window.CDA_STATE.targetMap 생성 (임정윤 단축키/브리핑이 이걸 기준으로 동작)
 * - 마운트 후 CDA_VIEW_MOUNTED 이벤트 발생
 * - 제거 시 CDA_VIEW_UNMOUNTED 이벤트 발생
 */

(function () {
  'use strict';

  const SCORE_THRESHOLD = 5;

  const ROLE_ID_MAP = {
    productTitle: 'cda-product-title',
    price: 'cda-price',
    buyButton: 'cda-buy-button-group',
    detail: 'cda-detail',
    delivery: 'cda-delivery',
    optionSelector: 'cda-option-selector',
    review: 'cda-review',
  };

  const ROLE_PRIORITY = {
    productTitle: 1,
    price: 2,
    buyButton: 3,
    detail: 4,
    delivery: 5,
    optionSelector: 6,
    review: 7,
    unknown: 8,
    noise: 99,
  };

  // ESC·포커스 트랩 리스너 참조 보관 (unmount 시 제거용)
  let _escHandler = null;
  let _focusTrapHandler = null;

  /**
   * cloneNode는 이벤트 리스너를 복사하지 않으므로
   * 클론의 버튼/링크 클릭을 원본 요소로 relay한다.
   */
  function attachClickRelay(clone, originalNode) {
    const cloneInteractives = clone.querySelectorAll('a, button');
    const origInteractives = originalNode.querySelectorAll('a, button');

    cloneInteractives.forEach((el, i) => {
      if (origInteractives[i]) {
        el.addEventListener('click', (e) => {
          e.preventDefault();
          origInteractives[i].click();
        });
      }
    });

    if (clone.matches && clone.matches('a, button')) {
      clone.addEventListener('click', (e) => {
        e.preventDefault();
        originalNode.click();
      });
    }
  }

  /**
   * 오버레이 안에서만 Tab이 순환하도록 포커스를 가둔다.
   * 마지막 요소에서 Tab → 첫 요소로, 첫 요소에서 Shift+Tab → 마지막 요소로.
   */
  function createFocusTrapHandler(root) {
    return function (e) {
      if (e.key !== 'Tab') return;

      const focusable = Array.from(
        root.querySelectorAll('button, [tabindex]:not([tabindex="-1"])')
      ).filter((el) => !el.disabled && el.offsetParent !== null);

      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
  }

  /**
   * ESC 키로 접근성 뷰를 닫는 핸들러.
   * dialog 표준 패턴 — 모달은 반드시 ESC로 닫힐 수 있어야 한다.
   */
  function createEscHandler() {
    return function (e) {
      if (e.key === 'Escape') {
        unmountAccessibilityView();
        if (window.CDATabIndex) window.CDATabIndex.restoreOriginalPageFocus();
      }
    };
  }

  function buildVirtualDOM(scoredNodes, options) {
    const safeNodes = Array.isArray(scoredNodes) ? scoredNodes : [];
    const mode = (options && options.mode) || 'product';
    const threshold = (options && options.threshold !== undefined) ? options.threshold : SCORE_THRESHOLD;

    const filtered = safeNodes
      .filter(({ score, isNoise, role }) => {
        if (isNoise || role === 'noise') return false;
        const coreRoles = ['productTitle', 'price', 'buyButton', 'detail'];
        if (coreRoles.includes(role)) return true;
        return score >= threshold;
      })
      .sort((a, b) => {
        const priorityA = ROLE_PRIORITY[a.role] || 8;
        const priorityB = ROLE_PRIORITY[b.role] || 8;
        if (priorityA !== priorityB) return priorityA - priorityB;
        if (b.score !== a.score) return b.score - a.score;
        return (a.priorityRank || 0) - (b.priorityRank || 0);
      });

    const noiseRemoved = safeNodes.filter(({ isNoise, role }) => isNoise || role === 'noise').length;

    // role="dialog" + aria-modal="true":
    // 스크린리더가 오버레이 바깥 콘텐츠를 읽지 않도록 막는 ARIA 표준 패턴
    const root = document.createElement('div');
    root.id = 'cda-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'cda-overlay-title');
    root.style.cssText = `
      position: fixed; top: 0; left: 0;
      width: 100%; height: 100%;
      background: #ffffff; z-index: 999999;
      overflow-y: auto; padding: 24px 24px 80px;
      box-sizing: border-box;
      font-family: 'Malgun Gothic', sans-serif;
      font-size: 16px; line-height: 1.7;
    `;

    // 오버레이 제목 — aria-labelledby 참조 대상
    const overlayTitle = document.createElement('h1');
    overlayTitle.id = 'cda-overlay-title';
    overlayTitle.textContent = '접근성 뷰 — 핵심 정보 중심으로 재구성된 페이지';
    overlayTitle.style.cssText = `
      font-size: 15px; font-weight: 700; color: #1e3a5f;
      margin: 52px 0 4px; padding: 0;
    `;
    root.appendChild(overlayTitle);

    const closeBtn = document.createElement('button');
    closeBtn.textContent = '✕ 원본 페이지로 돌아가기';
    closeBtn.setAttribute('aria-label', '접근성 뷰 닫기, 원본 페이지로 돌아갑니다. ESC 키로도 닫을 수 있습니다');
    closeBtn.style.cssText = `
      position: fixed; top: 16px; right: 16px;
      padding: 8px 16px; background: #dc2626;
      color: white; border: none; border-radius: 6px;
      font-size: 13px; cursor: pointer; z-index: 1000000;
    `;
    closeBtn.addEventListener('click', () => {
      unmountAccessibilityView();
      if (window.CDATabIndex) window.CDATabIndex.restoreOriginalPageFocus();
    });
    root.appendChild(closeBtn);

    const briefingEl = document.createElement('div');
    briefingEl.id = 'cda-briefing';
    briefingEl.setAttribute('role', 'status');
    briefingEl.setAttribute('aria-live', 'polite');
    briefingEl.style.cssText = `
      background: #eff6ff; border-left: 4px solid #2563eb;
      padding: 12px 16px; margin: 16px 0 20px;
      font-size: 14px; color: #1e3a5f; border-radius: 4px;
    `;
    briefingEl.textContent = '페이지를 분석 중입니다...';
    root.appendChild(briefingEl);

    const statusMsg = document.createElement('div');
    statusMsg.id = 'cda-status-message';
    statusMsg.setAttribute('role', 'status');
    statusMsg.setAttribute('aria-live', 'assertive');
    statusMsg.style.cssText = `
      font-size: 12px; color: #6b7280;
      margin-bottom: 12px; min-height: 20px;
    `;
    root.appendChild(statusMsg);

    const targetMap = {};

    filtered.forEach(({ cdaNodeId, features, score, role }) => {
      const node = features._node;
      if (!node) return;

      const roleId = ROLE_ID_MAP[role];
      const isFirstOfRole = roleId && !root.querySelector('#' + roleId);

      // 인식된 role이고 해당 섹션의 첫 번째 노드면 섹션 헤딩 추가
      // 스크린리더 사용자가 H키로 섹션 간 빠르게 이동할 수 있게 함
      if (isFirstOfRole) {
        const sectionHeading = document.createElement('h2');
        sectionHeading.textContent = getRoleLabel(role);
        sectionHeading.style.cssText = `
          font-size: 12px; font-weight: 700; color: #9ca3af;
          margin: 24px 0 6px; padding-bottom: 4px;
          border-bottom: 1px solid #e5e7eb;
          letter-spacing: 0.05em; text-transform: uppercase;
        `;
        root.appendChild(sectionHeading);
      }

      const clone = node.cloneNode(true);
      clone.setAttribute('data-cda-source-id', cdaNodeId);
      clone.setAttribute('data-cda-score', score);
      clone.setAttribute('data-cda-role', role);
      clone.style.marginBottom = '16px';
      clone.style.display = 'block';

      attachClickRelay(clone, node);

      if (isFirstOfRole) {
        clone.id = roleId;
        targetMap[role] = {
          id: roleId,
          cdaNodeId: cdaNodeId,
          label: getRoleLabel(role),
        };
      }

      root.appendChild(clone);
    });

    const summaryCounts = {
      productTitle: filtered.filter(n => n.role === 'productTitle').length,
      price: filtered.filter(n => n.role === 'price').length,
      buyButton: filtered.filter(n => n.role === 'buyButton').length,
      detail: filtered.filter(n => n.role === 'detail').length,
      delivery: filtered.filter(n => n.role === 'delivery').length,
      noiseRemoved,
      totalRendered: filtered.length,
    };

    return { root, targetMap, summaryCounts };
  }

  function getRoleLabel(role) {
    const labels = {
      productTitle: '상품명',
      price: '가격',
      buyButton: '구매 버튼 그룹',
      detail: '상품 상세',
      delivery: '배송 정보',
      optionSelector: '옵션 선택',
      review: '리뷰',
    };
    return labels[role] || role;
  }

  function mountAccessibilityView(root, context) {
    const safeContext = context || {};

    const existing = document.getElementById('cda-root');
    if (existing) existing.remove();

    // 이전 리스너 잔존 방지
    if (_escHandler) document.removeEventListener('keydown', _escHandler);
    if (_focusTrapHandler) document.removeEventListener('keydown', _focusTrapHandler);

    document.body.appendChild(root);

    window.CDA_STATE = {
      isEnabled: true,
      mode: safeContext.mode || 'product',
      accessibilityRoot: root,
      targetMap: safeContext.targetMap || {},
      lastBriefingText: '',
      metrics: {},
      beforeMetrics: safeContext.beforeMetrics || null,
    };

    // ESC 키 닫기 등록
    _escHandler = createEscHandler();
    document.addEventListener('keydown', _escHandler);

    // 포커스 트랩 등록
    _focusTrapHandler = createFocusTrapHandler(root);
    document.addEventListener('keydown', _focusTrapHandler);

    document.dispatchEvent(new CustomEvent('CDA_VIEW_MOUNTED', {
      detail: {
        rootId: 'cda-root',
        mode: safeContext.mode || 'product',
        targetMap: safeContext.targetMap || {},
        summaryCounts: safeContext.summaryCounts || {},
        scoredNodes: safeContext.scoredNodes || [],
        beforeMetrics: safeContext.beforeMetrics || null,
      }
    }));

    // 마운트 직후 닫기 버튼으로 포커스 이동 (스크린리더 진입점)
    const firstFocusable = root.querySelector('button, [tabindex]');
    if (firstFocusable) firstFocusable.focus();
  }

  function unmountAccessibilityView() {
    // ESC·포커스 트랩 리스너 제거
    if (_escHandler) {
      document.removeEventListener('keydown', _escHandler);
      _escHandler = null;
    }
    if (_focusTrapHandler) {
      document.removeEventListener('keydown', _focusTrapHandler);
      _focusTrapHandler = null;
    }

    const view = document.getElementById('cda-root');
    if (view) view.remove();

    if (window.CDA_STATE) {
      window.CDA_STATE.isEnabled = false;
    }

    document.dispatchEvent(new CustomEvent('CDA_VIEW_UNMOUNTED'));
  }

  window.CDADomBuilder = {
    buildVirtualDOM,
    mountAccessibilityView,
    unmountAccessibilityView,
  };

  console.log('[CDA][virtualDom] 모듈 로드 완료');
})();
