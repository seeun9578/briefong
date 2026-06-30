 /**
 * src/audio-interface/performanceTracker.js
 *
 * 담당자: 임정윤
 *
 * [역할]
 * 접근성 뷰 적용 전/후의 페이지 상태와 사용자 이동 로그를 기록하는 성능 측정 모듈.
 *
 * [측정 목적]
 * 1. 접근성 뷰를 적용하기 전 원본 페이지의 복잡도 측정
 *    - 전체 DOM 요소 수
 *    - 원본 페이지의 focus 가능 요소 수
 *    - 링크/버튼/제목 수
 *
 * 2. 접근성 뷰 적용 후 결과 측정
 *    - 접근성 뷰에 렌더링된 핵심 요소 수
 *    - 제거 또는 후순위 처리된 노이즈 수
 *    - 접근성 뷰 생성까지 걸린 시간
 *
 * 3. 단축키 사용 로그 측정
 *    - Alt+P/C/B/D/R 사용 횟수
 *    - 특정 target에 도달한 시간
 *
 * [content.js와의 연결]
 * content.js에서 접근성 뷰 생성 전에 아래 함수를 호출한다.
 *
 * window.CDAPerformanceTracker.captureBeforeMetrics({
 *   mode,
 *   url: location.href
 * });
 *
 * 이후 virtualDom.js가 CDA_VIEW_MOUNTED 이벤트를 발생시키면
 * 이 파일이 자동으로 after metrics를 기록한다.
 */

(function () {
  "use strict";

  /**
   * 내부 metrics 객체.
   * 모든 측정값은 여기에 누적된다.
   */
  let metrics = createEmptyMetrics();

  /**
   * 빈 metrics 구조를 만든다.
   *
   * 이 구조를 고정해 두면 교수님께 설명할 때도
   * "before, after, interaction으로 나누어 측정한다"고 말하기 쉽다.
   */
  function createEmptyMetrics() {
    return {
      sessionId: createSessionId(),
      mode: "product",
      url: location.href,

      before: null,
      after: null,

      interaction: {
        shortcutLog: [],
        targetReachLog: [],
        shortcutCount: 0,
        targetReachedCount: 0,
        firstTargetTimeMs: null
      },

      briefing: {
        startedAt: null,
        endedAt: null,
        durationMs: null,
        textLength: 0
      },

      lifecycle: {
        startedAt: null,
        mountedAt: null,
        unmountedAt: null,
        totalEnabledTimeMs: null
      }
    };
  }

  /**
   * 세션 ID 생성.
   * 서버로 보내는 값은 아니고, console에서 한 번의 실행을 구분하기 위한 내부 ID이다.
   */
  function createSessionId() {
    return "cda-session-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  }

  /**
   * CDA 전역 상태를 안전하게 가져온다.
   */
  function getCDAState() {
    if (!window.CDA_STATE) {
      window.CDA_STATE = {};
    }

    window.CDA_STATE.metrics = window.CDA_STATE.metrics || {};
    return window.CDA_STATE;
  }

  /**
   * performance.now()를 안전하게 호출한다.
   */
  function now() {
    if (window.performance && typeof window.performance.now === "function") {
      return window.performance.now();
    }

    return Date.now();
  }

  /**
   * DOM 요소 수를 센다.
   *
   * document.querySelectorAll("*").length를 써도 되지만,
   * TreeWalker를 사용하면 나중에 텍스트 노드/이미지 노드 등으로 확장하기 좋다.
   */
  function countElementNodes(root) {
    const safeRoot = root || document.body;

    if (!safeRoot) {
      return 0;
    }

    const walker = document.createTreeWalker(
      safeRoot,
      NodeFilter.SHOW_ELEMENT,
      null
    );

    let count = 0;

    while (walker.nextNode()) {
      count += 1;
    }

    return count;
  }

  /**
   * focus 가능한 요소 수를 센다.
   *
   * 원본 페이지에서 Tab으로 접근 가능한 후보가 많을수록
   * 시각장애 사용자가 핵심 정보에 도달하기까지 부담이 커질 수 있다.
   */
  function countFocusableElements(root) {
    const safeRoot = root || document.body;

    if (!safeRoot || !safeRoot.querySelectorAll) {
      return 0;
    }

    const selector = [
      "a[href]",
      "button",
      "input",
      "select",
      "textarea",
      "[tabindex]"
    ].join(",");

    const candidates = Array.from(safeRoot.querySelectorAll(selector));

    return candidates.filter(function (element) {
      if (!(element instanceof HTMLElement)) {
        return false;
      }

      if (element.closest("#cda-root")) {
        return false;
      }

      if (element.hasAttribute("disabled")) {
        return false;
      }

      const tabindex = element.getAttribute("tabindex");

      if (tabindex !== null && Number(tabindex) < 0) {
        return false;
      }

      const style = window.getComputedStyle(element);

      if (style.display === "none" || style.visibility === "hidden") {
        return false;
      }

      return true;
    }).length;
  }

  /**
   * 문서 내 기본 구조 요소 수를 센다.
   */
  function countBasicPageElements(root) {
    const safeRoot = root || document.body;

    if (!safeRoot || !safeRoot.querySelectorAll) {
      return {
        headings: 0,
        links: 0,
        buttons: 0,
        images: 0,
        forms: 0
      };
    }

    return {
      headings: safeRoot.querySelectorAll("h1,h2,h3,h4,h5,h6").length,
      links: safeRoot.querySelectorAll("a[href]").length,
      buttons: safeRoot.querySelectorAll("button,input[type='button'],input[type='submit']").length,
      images: safeRoot.querySelectorAll("img").length,
      forms: safeRoot.querySelectorAll("form").length
    };
  }

  /**
   * 페이지의 텍스트 길이를 대략적으로 측정한다.
   */
  function getPageTextLength(root) {
    const safeRoot = root || document.body;

    if (!safeRoot) {
      return 0;
    }

    const text = safeRoot.innerText || safeRoot.textContent || "";
    return String(text).replace(/\s+/g, " ").trim().length;
  }

  /**
   * 브라우저 메모리 정보를 가져온다.
   * 일부 Chrome 환경에서만 performance.memory가 제공되므로 없으면 null 처리한다.
   */
  function getMemorySnapshot() {
    if (!window.performance || !window.performance.memory) {
      return null;
    }

    return {
      usedJSHeapSize: window.performance.memory.usedJSHeapSize,
      totalJSHeapSize: window.performance.memory.totalJSHeapSize,
      jsHeapSizeLimit: window.performance.memory.jsHeapSizeLimit
    };
  }

  /**
   * 접근성 뷰 적용 전 원본 페이지 기준 metrics를 캡처한다.
   *
   * 반드시 virtualDom.js가 접근성 뷰를 mount하기 전에 호출해야 한다.
   */
  function captureBeforeMetrics(options) {
    const safeOptions = options || {};
    const startedAt = now();

    metrics = createEmptyMetrics();

    metrics.mode = safeOptions.mode || "product";
    metrics.url = safeOptions.url || location.href;
    metrics.lifecycle.startedAt = startedAt;

    metrics.before = {
      capturedAt: startedAt,
      timestamp: new Date().toISOString(),
      url: metrics.url,
      mode: metrics.mode,

      domNodeCount: countElementNodes(document.body),
      focusableCount: countFocusableElements(document.body),
      textLength: getPageTextLength(document.body),

      viewport: {
        width: window.innerWidth,
        height: window.innerHeight
      },

      documentSize: {
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight
      },

      elements: countBasicPageElements(document.body),
      memory: getMemorySnapshot()
    };

    const state = getCDAState();
    state.metrics = metrics;
    state.beforeMetrics = metrics.before;

    console.log("[CDA][performanceTracker] before metrics 캡처:", metrics.before);

    return metrics.before;
  }

  /**
   * 접근성 뷰 적용 후 metrics를 캡처한다.
   *
   * virtualDom.js가 CDA_VIEW_MOUNTED 이벤트를 발생시키면 자동 호출된다.
   */
  function captureAfterMetrics(context) {
    const safeContext = context || {};
    const root = document.getElementById(safeContext.rootId || "cda-root");
    const capturedAt = now();

    const summaryCounts = safeContext.summaryCounts || {};
    const beforeCapturedAt = metrics.before ? metrics.before.capturedAt : metrics.lifecycle.startedAt;

    metrics.lifecycle.mountedAt = capturedAt;

    metrics.after = {
      capturedAt: capturedAt,
      timestamp: new Date().toISOString(),

      renderTimeMs: beforeCapturedAt ? Math.round((capturedAt - beforeCapturedAt) * 100) / 100 : null,

      accessibilityRootExists: Boolean(root),
      renderedNodeCount: root ? root.querySelectorAll("[data-cda-source-id]").length : 0,
      focusableCountInAccessibilityView: root ? countFocusableElements(root) : 0,

      summaryCounts: {
        productTitle: Number(summaryCounts.productTitle || 0),
        price: Number(summaryCounts.price || 0),
        buyButton: Number(summaryCounts.buyButton || 0),
        detail: Number(summaryCounts.detail || 0),
        delivery: Number(summaryCounts.delivery || 0),
        noiseRemoved: Number(summaryCounts.noiseRemoved || 0),
        totalRendered: Number(summaryCounts.totalRendered || 0)
      },

      memory: getMemorySnapshot()
    };

    const state = getCDAState();
    state.metrics = metrics;
    state.afterMetrics = metrics.after;

    console.log("[CDA][performanceTracker] after metrics 캡처:", metrics.after);

    return metrics.after;
  }

  /**
   * 사용자가 CDA 단축키를 누른 시점을 기록한다.
   */
  function recordShortcutUsed(type, eventInfo) {
    const current = now();
    const label = type || "unknown";

    const log = {
      type: label,
      key: eventInfo && eventInfo.key ? eventInfo.key : "",
      code: eventInfo && eventInfo.code ? eventInfo.code : "",
      timestamp: new Date().toISOString(),
      elapsedFromStartMs: metrics.lifecycle.startedAt
        ? Math.round((current - metrics.lifecycle.startedAt) * 100) / 100
        : null
    };

    metrics.interaction.shortcutLog.push(log);
    metrics.interaction.shortcutCount = metrics.interaction.shortcutLog.length;

    const state = getCDAState();
    state.metrics = metrics;

    console.log("[CDA][performanceTracker] 단축키 사용 기록:", log);

    return log;
  }

  /**
   * 단축키를 통해 특정 핵심 target에 도달한 시점을 기록한다.
   */
  function recordTargetReached(type) {
    const current = now();
    const label = type || "unknown";

    const log = {
      type: label,
      timestamp: new Date().toISOString(),
      elapsedFromStartMs: metrics.lifecycle.startedAt
        ? Math.round((current - metrics.lifecycle.startedAt) * 100) / 100
        : null,
      elapsedFromMountMs: metrics.lifecycle.mountedAt
        ? Math.round((current - metrics.lifecycle.mountedAt) * 100) / 100
        : null
    };

    metrics.interaction.targetReachLog.push(log);
    metrics.interaction.targetReachedCount = metrics.interaction.targetReachLog.length;

    if (metrics.interaction.firstTargetTimeMs === null) {
      metrics.interaction.firstTargetTimeMs = log.elapsedFromMountMs;
    }

    const state = getCDAState();
    state.metrics = metrics;

    console.log("[CDA][performanceTracker] target 도달 기록:", log);

    return log;
  }

  /**
   * 브리핑 음성 출력 시작 시점 기록.
   */
  function recordBriefingStarted(text) {
    metrics.briefing.startedAt = now();
    metrics.briefing.endedAt = null;
    metrics.briefing.durationMs = null;
    metrics.briefing.textLength = text ? String(text).length : 0;

    const state = getCDAState();
    state.metrics = metrics;

    return metrics.briefing;
  }

  /**
   * 브리핑 음성 출력 종료 시점 기록.
   */
  function recordBriefingEnded() {
    metrics.briefing.endedAt = now();

    if (metrics.briefing.startedAt) {
      metrics.briefing.durationMs =
        Math.round((metrics.briefing.endedAt - metrics.briefing.startedAt) * 100) / 100;
    }

    const state = getCDAState();
    state.metrics = metrics;

    return metrics.briefing;
  }

  /**
   * 접근성 뷰가 꺼진 시점 기록.
   */
  function recordViewUnmounted() {
    const current = now();

    metrics.lifecycle.unmountedAt = current;

    if (metrics.lifecycle.mountedAt) {
      metrics.lifecycle.totalEnabledTimeMs =
        Math.round((current - metrics.lifecycle.mountedAt) * 100) / 100;
    }

    const state = getCDAState();
    state.metrics = metrics;

    console.log("[CDA][performanceTracker] 접근성 뷰 종료 metrics:", metrics.lifecycle);

    return metrics.lifecycle;
  }

  /**
   * 현재 metrics 전체 반환.
   */
  function getMetrics() {
    return metrics;
  }

  /**
   * metrics 초기화.
   */
  function resetMetrics() {
    metrics = createEmptyMetrics();

    const state = getCDAState();
    state.metrics = metrics;

    return metrics;
  }

  /**
   * 교수님 시연 또는 디버깅용 요약 출력.
   *
   * Chrome DevTools Console에서 아래처럼 실행 가능:
   * window.CDAPerformanceTracker.printSummary()
   */
  function printSummary() {
    const before = metrics.before || {};
    const after = metrics.after || {};
    const interaction = metrics.interaction || {};

    const summary = {
      mode: metrics.mode,
      url: metrics.url,

      originalDomNodeCount: before.domNodeCount || 0,
      originalFocusableCount: before.focusableCount || 0,

      renderedNodeCount: after.renderedNodeCount || 0,
      renderedCoreCount: after.summaryCounts ? after.summaryCounts.totalRendered : 0,
      noiseRemoved: after.summaryCounts ? after.summaryCounts.noiseRemoved : 0,

      renderTimeMs: after.renderTimeMs || null,
      shortcutCount: interaction.shortcutCount || 0,
      targetReachedCount: interaction.targetReachedCount || 0,
      firstTargetTimeMs: interaction.firstTargetTimeMs
    };

    console.table(summary);
    return summary;
  }

  /**
   * CDA_VIEW_MOUNTED 이벤트를 받으면 after metrics를 자동으로 기록한다.
   */
  document.addEventListener("CDA_VIEW_MOUNTED", function (event) {
    const detail = event && event.detail ? event.detail : {};
    captureAfterMetrics(detail);
  });

  /**
   * CDA_VIEW_UNMOUNTED 이벤트를 받으면 종료 시점을 기록한다.
   */
  document.addEventListener("CDA_VIEW_UNMOUNTED", function () {
    recordViewUnmounted();
  });

  window.CDAPerformanceTracker = {
    captureBeforeMetrics: captureBeforeMetrics,
    captureAfterMetrics: captureAfterMetrics,
    recordShortcutUsed: recordShortcutUsed,
    recordTargetReached: recordTargetReached,
    recordBriefingStarted: recordBriefingStarted,
    recordBriefingEnded: recordBriefingEnded,
    recordViewUnmounted: recordViewUnmounted,
    getMetrics: getMetrics,
    resetMetrics: resetMetrics,
    printSummary: printSummary
  };

  console.log("[CDA][performanceTracker] 모듈 로드 완료");
})();