/**
 * tabindexManager.js
 * tabindex 동적 조정 모듈
 * 담당: 정연진
 *
 * [역할]
 * 접근성 뷰가 켜졌을 때 키보드 Tab 탐색 순서를 핵심 정보 우선으로 조정하고,
 * 원본 페이지 요소는 tabindex=-1로 막아 접근성 뷰로만 포커스가 가도록 한다.
 * 접근성 뷰가 꺼지면 원본 tabindex를 복구한다.
 */

/**
 * 접근성 뷰 내 노드들의 tabindex를 중요도 순으로 재설정한다.
 * @param {HTMLElement} root - cda-root 컨테이너
 * @param {Object} targetMap - 정연진이 생성한 targetMap
 */
function applyTabIndex(root) {
  if (!root) return;

  const nodes = Array.from(root.querySelectorAll('[data-cda-score]'));

  nodes
    .sort((a, b) => {
      const scoreA = parseFloat(a.getAttribute('data-cda-score')) || 0;
      const scoreB = parseFloat(b.getAttribute('data-cda-score')) || 0;
      return scoreB - scoreA;
    })
    .forEach((node, index) => {
      node.setAttribute('tabindex', index + 1);
    });
}

/**
 * 접근성 뷰가 켜졌을 때 원본 페이지 포커스 가능 요소를 tabindex=-1로 막는다.
 * 원본 tabindex는 dataset.cdaOriginalTabindex에 백업해두었다가 복구 시 사용.
 */
function disableOriginalPageFocus() {
  const focusable = document.querySelectorAll(
    'a, button, input, select, textarea, [tabindex]'
  );

  focusable.forEach((el) => {
    // 접근성 뷰(cda-root) 내부 요소는 건드리지 않음
    if (el.closest('#cda-root')) return;

    // 원본 tabindex 백업
    // ⚠️ 반드시 백업해야 unmount 시 복구 가능
    el.dataset.cdaOriginalTabindex = el.getAttribute('tabindex') ?? '';
    el.setAttribute('tabindex', '-1');
  });
}

/**
 * 접근성 뷰가 꺼졌을 때 원본 tabindex를 복구한다.
 */
function restoreOriginalPageFocus() {
  const blocked = document.querySelectorAll('[data-cda-original-tabindex]');

  blocked.forEach((el) => {
    const original = el.dataset.cdaOriginalTabindex;
    if (original === '') {
      el.removeAttribute('tabindex');
    } else {
      el.setAttribute('tabindex', original);
    }
    delete el.dataset.cdaOriginalTabindex;
  });
}

// content.js에서 네임스페이스로 접근
window.CDATabIndex = {
  applyTabIndex,
  disableOriginalPageFocus,
  restoreOriginalPageFocus,
};
