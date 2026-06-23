/**
 * src/audio-interface/performanceTracker.js
 *
 * 담당자: 임정윤
 *
 * 기능 요약:
 * 1. 기존 원본 페이지와 접근성 뷰 적용 후의 탐색 부담을 비교한다.
 * 2. totalNodes, focusableNodes, renderedNodes, target 존재 여부, 감소율을 계산한다.
 * 3. 상품명/가격/구매버튼/상세정보 target별 before/after 지표를 만든다.
 * 4. 결과를 console.table로 출력하고 window.CDA_STATE.metrics에 저장한다.
 *
 * 주의:
 * - 실제 스크린리더 사용자의 체감 시간과 자동 카운팅 결과는 완전히 동일하지 않다.
 * - 따라서 보고서에는 "자동 카운팅 + 수동 Tab 확인"을 같이 사용한다고 설명해야 한다.
 */

(function () {
  "use strict";

  const CORE_ROLES = ["productTitle", "price", "buyButton", "detail"];

  const ROLE_LABELS = {
    productTitle: "상품명",
    price: "가격",
    buyButton: "구매 버튼",
    detail: "상품 상세 정보"
  };

  /**
   * 키보드 Tab으로 접근 가능한 요소 후보 selector
   */
  const FOCUSABLE_SELECTOR = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
    "[role='button']",
    "[role='link']"
  ].join(", ");

  let latestMetrics = null;
  const metricLogs = [];

  function getCDAState() {
    if (!window.CDA_STATE) {
      window.CDA_STATE = {
        isEnabled: false,
        mode: "product",
        accessibilityRoot: null,
        targetMap: {},
        lastBriefingText: "",
        metrics: {}
      };
    }

    if (!window.CDA_STATE.metrics) {
      window.CDA_STATE.metrics = {};
    }

    return window.CDA_STATE;
  }

  /**
   * cda-root 내부 요소인지 확인한다.
   *
   * before 측정에서 접근성 뷰 자체가 섞이면 안 되므로 제외할 때 사용한다.
   */
  function isInsideCDARoot(element) {
    if (!element || !element.closest) {
      return false;
    }

    return Boolean(element.closest("#cda-root"));
  }

  /**
   * 실제 화면에서 보이는 요소인지 대략 확인한다.
   */
  function isVisible(element) {
    if (!element || !(element instanceof HTMLElement)) {
      return false;
    }

    const style = window.getComputedStyle(element);

    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }

    if (element.getAttribute("aria-hidden") === "true") {
      return false;
    }

    const rect = element.getBoundingClientRect();

    return rect.width > 0 && rect.height > 0;
  }

  /**
   * root 내부의 모든 element 수를 센다.
   */
  function countElements(root, options) {
    const safeOptions = options || {};
    const base = root || document.body;

    let elements = Array.from(base.querySelectorAll("*"));

    if (safeOptions.excludeCDA !== false) {
      elements = elements.filter(function (element) {
        return !isInsideCDARoot(element);
      });
    }

    if (safeOptions.visibleOnly) {
      elements = elements.filter(isVisible);
    }

    return elements.length;
  }

  /**
   * focusable node 목록을 구한다.
   */
  function getFocusableNodes(root, options) {
    const safeOptions = options || {};
    const base = root || document.body;

    let nodes = Array.from(base.querySelectorAll(FOCUSABLE_SELECTOR));

    if (safeOptions.excludeCDA !== false) {
      nodes = nodes.filter(function (node) {
        return !isInsideCDARoot(node);
      });
    }

    nodes = nodes.filter(isVisible);

    return nodes;
  }

  /**
   * 숫자 감소율 계산
   *
   * 예:
   * before 100, after 20이면 0.8 = 80% 감소
   */
  function calculateReductionRate(beforeValue, afterValue) {
    if (typeof beforeValue !== "number" || typeof afterValue !== "number") {
      return null;
    }

    if (beforeValue <= 0) {
      return null;
    }

    return (beforeValue - afterValue) / beforeValue;
  }

  /**
   * 감소율을 퍼센트 문자열로 변환한다.
   */
  function formatPercent(value) {
    if (typeof value !== "number" || Number.isNaN(value)) {
      return "N/A";
    }

    return (value * 100).toFixed(1) + "%";
  }

  /**
   * scoredNodes에서 role별 대표 노드를 찾는다.
   *
   * 홍세은 모듈 출력 기준:
   * {
   *   cdaNodeId,
   *   features,
   *   score,
   *   role,
   *   isNoise,
   *   reasons,
   *   priorityRank
   * }
   */
  function findRepresentativeScoredNode(scoredNodes, role) {
    if (!Array.isArray(scoredNodes)) {
      return null;
    }

    const candidates = scoredNodes
      .filter(function (node) {
        return node && node.role === role && node.isNoise !== true;
      })
      .sort(function (a, b) {
        const scoreA = typeof a.score === "number" ? a.score : 0;
        const scoreB = typeof b.score === "number" ? b.score : 0;

        return scoreB - scoreA;
      });

    return candidates[0] || null;
  }

  /**
   * 원본 DOM에서 특정 cdaNodeId를 가진 노드를 찾는다.
   *
   * 하서현 parser가 원본 DOM에 data-cda-node-id를 붙였거나,
   * scoredNodes.features._node를 유지하고 있으면 찾을 수 있다.
   */
  function findOriginalNodeByScoredNode(scoredNode) {
    if (!scoredNode) {
      return null;
    }

    if (scoredNode.features && scoredNode.features._node instanceof HTMLElement) {
      return scoredNode.features._node;
    }

    const cdaNodeId = scoredNode.cdaNodeId || (scoredNode.features && scoredNode.features.cdaNodeId);

    if (!cdaNodeId) {
      return null;
    }

    return document.querySelector('[data-cda-node-id="' + cdaNodeId + '"]');
  }

  /**
   * DOM 순서 기준으로 target까지 몇 번째 element인지 계산한다.
   *
   * Tab만 보는 것이 아니라 "선형 탐색에서 target까지 얼마나 많은 DOM 요소를 지나야 하는가"를
   * 대략적으로 보여주는 지표다.
   */
  function getDomOrderIndexToTarget(targetElement) {
    if (!targetElement) {
      return null;
    }

    const elements = Array.from(document.body.querySelectorAll("*")).filter(function (element) {
      return !isInsideCDARoot(element);
    });

    const index = elements.indexOf(targetElement);

    if (index === -1) {
      return null;
    }

    return index + 1;
  }

  /**
   * focusable 목록에서 target까지 Tab 횟수를 대략 계산한다.
   *
   * h1/div/section처럼 원래 focusable이 아닌 요소는 null이 나올 수 있다.
   */
  function getTabIndexToTarget(root, targetElement, options) {
    if (!targetElement) {
      return null;
    }

    const focusableNodes = getFocusableNodes(root, options);
    const index = focusableNodes.indexOf(targetElement);

    if (index === -1) {
      return null;
    }

    return index + 1;
  }

  /**
   * 접근성 뷰 생성 전 before metric을 캡처한다.
   *
   * 가능하면 content.js에서 virtualDom 생성 전에 호출하는 것이 가장 좋다.
   */
  function captureBeforeMetrics(context) {
    const safeContext = context || {};
    const scoredNodes = safeContext.scoredNodes || [];

    const before = {
      measuredAt: new Date().toISOString(),
      totalNodes: countElements(document.body, {
        excludeCDA: true,
        visibleOnly: false
      }),
      visibleNodes: countElements(document.body, {
        excludeCDA: true,
        visibleOnly: true
      }),
      focusableNodes: getFocusableNodes(document.body, {
        excludeCDA: true
      }).length,
      targets: {}
    };

    CORE_ROLES.forEach(function (role) {
      const scoredNode = findRepresentativeScoredNode(scoredNodes, role);
      const originalNode = findOriginalNodeByScoredNode(scoredNode);

      before.targets[role] = {
        role: role,
        label: ROLE_LABELS[role],
        found: Boolean(originalNode),
        cdaNodeId: scoredNode ? scoredNode.cdaNodeId : null,
        score: scoredNode && typeof scoredNode.score === "number" ? scoredNode.score : null,
        domOrderIndexToTarget: getDomOrderIndexToTarget(originalNode),
        tabCountToTarget: getTabIndexToTarget(document.body, originalNode, {
          excludeCDA: true
        })
      };
    });

    console.log("[CDA][performanceTracker] before metrics captured:", before);

    return before;
  }

  /**
   * 접근성 뷰 생성 후 after metric을 계산한다.
   */
  function captureAfterMetrics(context) {
    const safeContext = context || {};
    const state = getCDAState();

    const root =
      safeContext.accessibilityRoot ||
      state.accessibilityRoot ||
      document.getElementById(safeContext.rootId || "cda-root");

    const targetMap = safeContext.targetMap || state.targetMap || {};

    const after = {
      measuredAt: new Date().toISOString(),
      renderedNodes: root
        ? countElements(root, {
            excludeCDA: false,
            visibleOnly: false
          })
        : 0,
      visibleRenderedNodes: root
        ? countElements(root, {
            excludeCDA: false,
            visibleOnly: true
          })
        : 0,
      focusableNodes: root
        ? getFocusableNodes(root, {
            excludeCDA: false
          }).length
        : 0,
      targets: {}
    };

    CORE_ROLES.forEach(function (role) {
      const targetInfo = targetMap[role];
      const targetElement = targetInfo && targetInfo.id ? document.getElementById(targetInfo.id) : null;

      after.targets[role] = {
        role: role,
        label: ROLE_LABELS[role],
        found: Boolean(targetElement),
        cdaNodeId: targetInfo ? targetInfo.cdaNodeId : null,
        targetId: targetInfo ? targetInfo.id : null,
        tabCountToTarget: root
          ? getTabIndexToTarget(root, targetElement, {
              excludeCDA: false
            })
          : null
      };
    });

    console.log("[CDA][performanceTracker] after metrics captured:", after);

    return after;
  }

  /**
   * before/after 지표를 합쳐 최종 result를 만든다.
   */
  function buildResult(before, after, context) {
    const safeContext = context || {};

    const result = {
      testPageId: safeContext.testPageId || "manual-test",
      url: location.href,
      mode: safeContext.mode || getCDAState().mode || "product",
      measuredAt: new Date().toISOString(),
      before: before,
      after: after,
      summary: {
        nodeReductionRate: calculateReductionRate(before.totalNodes, after.renderedNodes),
        visibleNodeReductionRate: calculateReductionRate(before.visibleNodes, after.visibleRenderedNodes),
        focusableNodeReductionRate: calculateReductionRate(before.focusableNodes, after.focusableNodes)
      },
      targets: {}
    };

    CORE_ROLES.forEach(function (role) {
      const beforeTarget = before.targets[role] || {};
      const afterTarget = after.targets[role] || {};

      result.targets[role] = {
        role: role,
        label: ROLE_LABELS[role],
        targetSuccess: Boolean(afterTarget.found),
        beforeDomOrderIndexToTarget: beforeTarget.domOrderIndexToTarget,
        beforeTabCountToTarget: beforeTarget.tabCountToTarget,
        afterTabCountToTarget: afterTarget.tabCountToTarget,
        tabReductionRate: calculateReductionRate(
          beforeTarget.tabCountToTarget,
          afterTarget.tabCountToTarget
        ),
        cdaNodeId: afterTarget.cdaNodeId || beforeTarget.cdaNodeId || null
      };
    });

    return result;
  }

  /**
   * 측정 시작 함수
   *
   * 사용 방법:
   * 1. content.js에서 접근성 뷰 생성 전 captureBeforeMetrics() 호출
   * 2. 접근성 뷰 생성 후 startMeasure({ beforeMetrics, targetMap, ... }) 호출
   *
   * beforeMetrics가 없으면 startMeasure 안에서 자동으로 before를 캡처한다.
   */
  function startMeasure(context) {
    const safeContext = context || {};
    const state = getCDAState();

    const before = safeContext.beforeMetrics || captureBeforeMetrics(safeContext);
    const after = captureAfterMetrics(safeContext);

    latestMetrics = buildResult(before, after, safeContext);
    metricLogs.push(latestMetrics);

    state.metrics.latest = latestMetrics;
    state.metrics.logs = metricLogs;

    console.log("[CDA][performanceTracker] 최종 측정 결과:", latestMetrics);

    console.table({
      totalNodesBefore: before.totalNodes,
      renderedNodesAfter: after.renderedNodes,
      nodeReductionRate: formatPercent(latestMetrics.summary.nodeReductionRate),
      focusableBefore: before.focusableNodes,
      focusableAfter: after.focusableNodes,
      focusableReductionRate: formatPercent(latestMetrics.summary.focusableNodeReductionRate)
    });

    Object.keys(latestMetrics.targets).forEach(function (role) {
      const target = latestMetrics.targets[role];

      console.log(
        "[CDA][performanceTracker][" +
          target.label +
          "] success=" +
          target.targetSuccess +
          ", beforeDomOrder=" +
          target.beforeDomOrderIndexToTarget +
          ", beforeTab=" +
          target.beforeTabCountToTarget +
          ", afterTab=" +
          target.afterTabCountToTarget +
          ", tabReduction=" +
          formatPercent(target.tabReductionRate)
      );
    });

    return latestMetrics;
  }

  /**
   * 단축키로 target 도달 시점 기록
   *
   * shortcutHandler.js의 focusTargetByType()에서 호출된다.
   */
  function recordTargetReached(role) {
    const state = getCDAState();

    if (!state.metrics.targetReachedLogs) {
      state.metrics.targetReachedLogs = [];
    }

    const log = {
      role: role,
      label: ROLE_LABELS[role] || role,
      reachedAt: new Date().toISOString(),
      url: location.href
    };

    state.metrics.targetReachedLogs.push(log);

    console.log("[CDA][performanceTracker] target reached:", log);

    return log;
  }

  /**
   * 측정 결과를 JSON으로 반환한다.
   *
   * 보고서 작성 시 콘솔에서 아래처럼 실행하면 된다.
   * CDAPerformanceTracker.exportMetrics()
   */
  function exportMetrics() {
    return {
      latest: latestMetrics,
      logs: metricLogs
    };
  }

  /**
   * 콘솔에서 JSON 파일로 다운로드할 수 있게 하는 함수
   */
  function downloadMetrics(filename) {
    const data = exportMetrics();
    const json = JSON.stringify(data, null, 2);

    const blob = new Blob([json], {
      type: "application/json"
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");

    a.href = url;
    a.download = filename || "cda-performance-metrics.json";
    a.click();

    URL.revokeObjectURL(url);
  }

  /**
   * CDA_VIEW_MOUNTED 이후 자동 측정
   *
   * 단, 정확한 before 측정은 접근성 뷰 생성 전에 해야 하므로
   * 가능하면 content.js에서 beforeMetrics를 미리 만들어 detail에 넣는 것이 좋다.
   */
  function handleViewMounted(event) {
    const detail = event && event.detail ? event.detail : {};

    setTimeout(function () {
      startMeasure(detail);
    }, 300);
  }

  document.addEventListener("CDA_VIEW_MOUNTED", handleViewMounted);

  window.CDAPerformanceTracker = {
    captureBeforeMetrics: captureBeforeMetrics,
    captureAfterMetrics: captureAfterMetrics,
    startMeasure: startMeasure,
    recordTargetReached: recordTargetReached,
    exportMetrics: exportMetrics,
    downloadMetrics: downloadMetrics,
    formatPercent: formatPercent
  };

  console.log("[CDA][performanceTracker] 모듈 로드 완료");
})();