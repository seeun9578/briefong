/**
 * src/parser/mutationWatcher.js
 * 작성자: 하서현
 * 역할: 스크롤이나 로딩 시 나타나는 동적 노드 감지
 */

let observer = null;

// 1. 동적 변경 감지 시작
export function startMutationWatcher(callback, options = {}) {
  console.log("[mutationWatcher] 감지 시작");

  // 1차 구현에서는 감지 로그만 남기고, 브리핑 재실행 등은 안 함
  observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      // TODO: childList를 감지해서 새로 추가된 노드 필터링 로직 구현
      // 여기서 감지된 노드들을 callback으로 domParser 쪽에 넘겨줄 예정
    });
  });

  // 주로 자식 노드 추가(childList)와 하위 트리(subtree)를 감지
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: false // 속성 변화는 1차에서 제외
  });
}

// 2. 동적 변경 감지 중지
export function stopMutationWatcher() {
  if (observer) {
    observer.disconnect();
    console.log("[mutationWatcher] 감지 중지됨");
  }
}