/**
 * extension/content.js 내부 통합 예시
 *
 * 실제 함수명은 팀 구현에 따라 달라질 수 있지만,
 * 중요한 순서는 아래와 같다.
 *
 * 1. 파싱
 * 2. 점수 계산
 * 3. 성능 before 측정
 * 4. Virtual DOM 생성/마운트
 * 5. CDA_VIEW_MOUNTED 이벤트 발생
 * 6. 임정윤 pageBriefing/shortcut/performanceTracker 자동 실행
 *
 * 핵심:
 * - beforeMetrics는 접근성 뷰 생성 전에 측정해야 한다.
 * - CDA_VIEW_MOUNTED 이벤트 detail에 beforeMetrics를 같이 넣어야 한다.
 */

function runPipeline(mode) {
  mode = mode || "product";

  // 1. 하서현 파서 실행
  const nodeFeatures = CDAParser.parseDOM(document.body, {
    mode: mode
  });

  // 2. 홍세은 점수 계산 실행
  const scoredNodes = CDAHeuristic.calculateScores(nodeFeatures, {
    mode: mode
  });

  // 3. 접근성 뷰 생성 전 before 측정
  // 이 시점이 가장 중요함.
  // 접근성 뷰가 붙기 전에 측정해야 기존 원본 페이지 기준 값이 된다.
  const beforeMetrics =
    window.CDAPerformanceTracker &&
    typeof window.CDAPerformanceTracker.captureBeforeMetrics === "function"
      ? window.CDAPerformanceTracker.captureBeforeMetrics({
          mode: mode,
          nodeFeatures: nodeFeatures,
          scoredNodes: scoredNodes
        })
      : null;

  // 4. 정연진 Virtual DOM 생성
  const viewContext = CDADomBuilder.buildVirtualDOM(scoredNodes, {
    mode: mode,
    threshold: 5
  });

  // 5. 접근성 뷰 mount
  CDADomBuilder.mountAccessibilityView(viewContext.root, viewContext);

  // 6. tabindex 적용
  CDADomBuilder.applyTabIndex(viewContext.root, viewContext.targetMap);

  // 7. 전역 상태 저장
  window.CDA_STATE = {
    isEnabled: true,
    mode: mode,
    accessibilityRoot: viewContext.root,
    targetMap: viewContext.targetMap,
    lastBriefingText: "",
    metrics: {}
  };

  // 8. 접근성 뷰 mount 완료 이벤트 발생
  // 임정윤 pageBriefing, shortcutHandler, performanceTracker가 이 이벤트를 받아 실행된다.
  document.dispatchEvent(
    new CustomEvent("CDA_VIEW_MOUNTED", {
      detail: {
        rootId: "cda-root",
        mode: mode,
        targetMap: viewContext.targetMap,
        summaryCounts: viewContext.summaryCounts || {},
        scoredNodes: scoredNodes,
        beforeMetrics: beforeMetrics
      }
    })
  );
}