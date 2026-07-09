/**
 * virtualDom.js
 * 비선형 Virtual DOM 재구성 모듈
 * 담당: 정연진
 *
 * [역할]
 * 홍세은(scoreCalculator)이 계산한 scoredNodes를 받아
 * 핵심 정보 중심의 접근성 뷰(오버레이)를 생성하고 마운트한다.
 *
 * [통합 가이드 기준 필수 사항]
 * - 접근성 뷰 root ID: cda-root
 * - 브리핑 영역 ID: cda-briefing (임정윤이 텍스트 삽입)
 * - 상품명 ID: cda-product-title (Alt+P 이동 목적지)
 * - 가격 ID: cda-price (Alt+C 이동 목적지)
 * - 구매버튼 그룹 ID: cda-buy-button-group (Alt+B 이동 목적지)
 * - 상세정보 ID: cda-detail (Alt+D 이동 목적지)
 * - window.CDA_STATE.targetMap 생성 (임정윤 단축키/브리핑이 이걸 기준으로 동작)
 * - 마운트 후 CDA_VIEW_MOUNTED 이벤트 발생 (임정윤 브리핑/단축키 등록 시작 신호)
 * - 제거 시 CDA_VIEW_UNMOUNTED 이벤트 발생
 */

// 임계값: 이 점수 이하 노드는 접근성 뷰에서 제외
// TODO: 홍세은이랑 합의해서 조정 (현재 임시값 5)
const SCORE_THRESHOLD = 5;

/**
 * role별 접근성 뷰 ID 매핑 (통합 가이드 3-5 기준)
 * 임정윤 단축키/브리핑이 이 ID를 그대로 사용하므로 절대 변경 금지
 */
const ROLE_ID_MAP = {
  productTitle: 'cda-product-title',
  price: 'cda-price',
  buyButton: 'cda-buy-button-group',
  detail: 'cda-detail',
  delivery: 'cda-delivery',
  optionSelector: 'cda-option-selector',
  review: 'cda-review',
};

/**
 * role 우선순위 (통합 가이드 기준 배치 순서)
 * productTitle -> price -> buyButton -> detail -> 나머지
 */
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

/**
 * scoredNodes를 받아 접근성 뷰 컨테이너와 targetMap을 생성한다.
 *
 * @param {Array<{cdaNodeId, features, score, role, isNoise, reasons, priorityRank}>} scoredNodes
 * @param {Object} options
 * @param {string} options.mode - 'product' | 'article' | 'link'
 * @param {number} options.threshold - 점수 임계값 (기본값: SCORE_THRESHOLD)
 * @returns {{ root: HTMLElement, targetMap: Object, summaryCounts: Object }}
 */
function buildVirtualDOM(scoredNodes, options = {}) {
  const mode = options.mode || 'product';
  const threshold = options.threshold !== undefined ? options.threshold : SCORE_THRESHOLD;

  // 1. 노이즈 제거 + 임계값 필터링 + role 우선순위/점수 순 정렬
  const filtered = scoredNodes
    .filter(({ score, isNoise, role }) => {
      // noise는 제외
      if (isNoise || role === 'noise') return false;
      // 핵심 role은 threshold 무관하게 항상 포함
      const coreRoles = ['productTitle', 'price', 'buyButton', 'detail'];
      if (coreRoles.includes(role)) return true;
      // 나머지는 threshold 이상만
      return score >= threshold;
    })
    .sort((a, b) => {
      // role 우선순위 -> score -> DOM 순서(priorityRank)
      const priorityA = ROLE_PRIORITY[a.role] || 8;
      const priorityB = ROLE_PRIORITY[b.role] || 8;
      if (priorityA !== priorityB) return priorityA - priorityB;
      if (b.score !== a.score) return b.score - a.score;
      return (a.priorityRank || 0) - (b.priorityRank || 0);
    });

  // 제거된 노이즈 수 계산 (임정윤 브리핑/보고서용)
  const noiseRemoved = scoredNodes.filter(({ isNoise, role }) => isNoise || role === 'noise').length;

  // 2. 접근성 뷰 루트 컨테이너 생성
  // ID: cda-root (임정윤 단축키 등록 범위 기준)
  const root = document.createElement('div');
  root.id = 'cda-root';
  root.setAttribute('role', 'main');
  root.setAttribute('aria-label', '접근성 뷰 — 핵심 정보 중심으로 재구성된 페이지');
  root.style.cssText = `
    position: fixed; top: 0; left: 0;
    width: 100%; height: 100%;
    background: #ffffff; z-index: 999999;
    overflow-y: auto; padding: 24px 24px 80px;
    box-sizing: border-box;
    font-family: 'Malgun Gothic', sans-serif;
    font-size: 16px; line-height: 1.7;
  `;

  // 3. 닫기 버튼
  const closeBtn = document.createElement('button');
  closeBtn.textContent = '✕ 원본 페이지로 돌아가기';
  closeBtn.setAttribute('aria-label', '접근성 뷰 닫기, 원본 페이지로 돌아갑니다');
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

  // 4. 브리핑 영역 생성
  // ID: cda-briefing (임정윤 pageBriefing.js가 여기에 텍스트 삽입)
  // 내용 삽입은 임정윤 담당 — 여기서는 구조만 만들기
  const briefingEl = document.createElement('div');
  briefingEl.id = 'cda-briefing';
  briefingEl.setAttribute('role', 'status');
  briefingEl.setAttribute('aria-live', 'polite');
  briefingEl.style.cssText = `
    background: #eff6ff; border-left: 4px solid #2563eb;
    padding: 12px 16px; margin: 52px 0 20px;
    font-size: 14px; color: #1e3a5f; border-radius: 4px;
  `;
  briefingEl.textContent = '페이지를 분석 중입니다...';
  root.appendChild(briefingEl);

  // 5. 상태 메시지 영역 (target 미탐지, 오류 안내용)
  const statusMsg = document.createElement('div');
  statusMsg.id = 'cda-status-message';
  statusMsg.setAttribute('role', 'status');
  statusMsg.setAttribute('aria-live', 'assertive');
  statusMsg.style.cssText = `
    font-size: 12px; color: #6b7280;
    margin-bottom: 12px; min-height: 20px;
  `;
  root.appendChild(statusMsg);

  // 6. targetMap 생성 (임정윤 단축키/브리핑이 이걸 기준으로 동작)
  const targetMap = {};

  // 7. 핵심 노드 복사 및 삽입
  filtered.forEach(({ cdaNodeId, features, score, role }, index) => {
    const node = features._node;
    if (!node) return;

    const clone = node.cloneNode(true);

    // clone에 추적용 ID 부여 (원본-가상 DOM 매칭용)
    clone.setAttribute('data-cda-source-id', cdaNodeId);
    clone.setAttribute('data-cda-score', score);
    clone.setAttribute('data-cda-role', role);

    // tabindex: role 우선순위 순으로 탐색 순서 설정
    clone.setAttribute('tabindex', index + 1);
    clone.style.marginBottom = '16px';
    clone.style.display = 'block';

    // role에 해당하는 ID 부여 (임정윤 단축키 이동 목적지)
    const roleId = ROLE_ID_MAP[role];
    if (roleId && !document.getElementById(roleId) && !root.querySelector(`#${roleId}`)) {
      clone.id = roleId;

      // targetMap에 등록
      targetMap[role] = {
        id: roleId,
        cdaNodeId: cdaNodeId,
        label: getRoleLabel(role),
      };
    }

    root.appendChild(clone);
  });

  // 8. summaryCounts 생성 (임정윤 브리핑 문장 생성용)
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

/**
 * role에 해당하는 한국어 레이블 반환 (브리핑 문장 생성용)
 */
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

/**
 * 접근성 뷰를 페이지에 마운트하고 CDA_VIEW_MOUNTED 이벤트를 발생시킨다.
 * 임정윤 pageBriefing.js와 shortcutHandler.js는 이 이벤트를 받아 실행된다.
 *
 * @param {HTMLElement} root - buildVirtualDOM이 반환한 root
 * @param {Object} context - { targetMap, summaryCounts, mode, scoredNodes, beforeMetrics }
 */
function mountAccessibilityView(root, context = {}) {
  // 기존 접근성 뷰 제거
  const existing = document.getElementById('cda-root');
  if (existing) existing.remove();

  document.body.appendChild(root);

  // window.CDA_STATE 생성 (임정윤 단축키가 이걸 기준으로 동작)
  window.CDA_STATE = {
    isEnabled: true,
    mode: context.mode || 'product',
    accessibilityRoot: root,
    targetMap: context.targetMap || {},
    lastBriefingText: '',
    metrics: {},
    beforeMetrics: context.beforeMetrics || null,
  };

  // CDA_VIEW_MOUNTED 이벤트 발생
  // 임정윤 pageBriefing.js와 shortcutHandler.js가 이 이벤트를 수신함
  document.dispatchEvent(new CustomEvent('CDA_VIEW_MOUNTED', {
    detail: {
      rootId: 'cda-root',
      mode: context.mode || 'product',
      targetMap: context.targetMap || {},
      summaryCounts: context.summaryCounts || {},
      scoredNodes: context.scoredNodes || [],
      beforeMetrics: context.beforeMetrics || null,
    }
  }));
}

/**
 * 접근성 뷰를 제거하고 CDA_VIEW_UNMOUNTED 이벤트를 발생시킨다.
 */
function unmountAccessibilityView() {
  const view = document.getElementById('cda-root');
  if (view) view.remove();

  if (window.CDA_STATE) {
    window.CDA_STATE.isEnabled = false;
  }

  // CDA_VIEW_UNMOUNTED 이벤트 발생 (임정윤 단축키 해제 신호)
  document.dispatchEvent(new CustomEvent('CDA_VIEW_UNMOUNTED'));
}

// content.js에서 네임스페이스로 접근할 수 있도록 전역 등록
window.CDADomBuilder = {
  buildVirtualDOM,
  mountAccessibilityView,
  unmountAccessibilityView,
};
