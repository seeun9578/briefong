/**
 * src/parser/mutationWatcher.js
 * 작성자: 하서현
 * 역할: 스크롤이나 로딩 시 나타나는 동적 노드 감지
 */

(function () {
  'use strict';

  let observer = null;

  function startMutationWatcher(callback, options) {
    console.log('[mutationWatcher] 감지 시작');

    observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        // TODO: childList를 감지해서 새로 추가된 노드 필터링 로직 구현
      });
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: false,
    });
  }

  function stopMutationWatcher() {
    if (observer) {
      observer.disconnect();
      console.log('[mutationWatcher] 감지 중지됨');
    }
  }

  if (!window.CDAParser) {
    window.CDAParser = {};
  }
  window.CDAParser.startMutationWatcher = startMutationWatcher;
  window.CDAParser.stopMutationWatcher = stopMutationWatcher;

  console.log('[CDA][mutationWatcher] 모듈 로드 완료');
})();
