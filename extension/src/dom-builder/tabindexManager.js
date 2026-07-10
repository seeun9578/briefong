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

(function () {
  'use strict';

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

  function disableOriginalPageFocus() {
    const focusable = document.querySelectorAll(
      'a, button, input, select, textarea, [tabindex]'
    );

    focusable.forEach((el) => {
      if (el.closest('#cda-root')) return;

      el.dataset.cdaOriginalTabindex = el.getAttribute('tabindex') !== null
        ? el.getAttribute('tabindex')
        : '';
      el.setAttribute('tabindex', '-1');
    });
  }

  function restoreOriginalPageFocus() {
    const blocked = document.querySelectorAll('[data-cda-original-tabindex]');

    blocked.forEach((el) => {
      const original = el.dataset.cdaOriginalTabindex;
      if (original === '') {
        el.removeAttribute('tabindex');
      } else {
        el.setAttribute('tabindex', original);
      }
      el.removeAttribute('data-cda-original-tabindex');
    });
  }

  window.CDATabIndex = {
    applyTabIndex,
    disableOriginalPageFocus,
    restoreOriginalPageFocus,
  };

  console.log('[CDA][tabindexManager] 모듈 로드 완료');
})();
