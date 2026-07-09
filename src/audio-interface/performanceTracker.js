 /**
 * src/audio-interface/performanceTracker.js
 *
 * 담당자: 임정윤
 *
 * [역할]
 * 접근성 뷰 적용 전/후의 페이지 상태와 사용자 이동 로그를 기록한다.
 *
 * [측정 항목]
 * 1. before: 원본 페이지 DOM 요소 수, focus 가능 요소 수, 텍스트 길이, 링크/버튼/제목 수
 * 2. after: 접근성 뷰 렌더링 요소 수, 노이즈 제거 수, 렌더링 시간
 * 3. interaction: 단축키 사용 기록, target 도달 기록
 * 4. briefing: 음성 브리핑 시작/종료 시간
 *
 * [content.js 연결]
 * 접근성 뷰 생성 전에 아래 함수가 호출되어야 한다.
 * window.CDAPerformanceTracker.captureBeforeMetrics({ mode, url: location.href });
 */

(function () {
  "use strict";

  let metrics = createEmptyMetrics();

  function createSessionId() {
    return "cda-session-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  }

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

  function getCDAState() {
    if (!window.CDA_STATE) window.CDA_STATE = {};
    window.CDA_STATE.metrics = window.CDA_STATE.metrics || {};
    return window.CDA_STATE;
  }

  function now() {
    if (window.performance && typeof window.performance.now === "function") {
      return window.performance.now();
    }

    return Date.now();
  }

  /**
   * DOM 요소 수를 센다.
   */
  function countElementNodes(root) {
    const safeRoot = root || document.body;

    if (!safeRoot) return 0;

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
   * Tab 또는 JS focus 대상이 될 수 있는 요소 수를 센다.
   */
  function countFocusableElements(root) {
    const safeRoot = root || document.body;

    if (!safeRoot || !safeRoot.querySelectorAll) return 0;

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
      if (!(element instanceof HTMLElement)) return false;
      if (element.closest("#cda-root")) return false;
      if (element.hasAttribute("disabled")) return false;

      const tabindex = element.getAttribute("tabindex");

      if (tabindex !== null && Number(tabindex) < 0) return false;

      const style = window.getComputedStyle(element);

      if (style.display === "none" || style.visibility === "hidden") return false;

      return true;
    }).length;
  }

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

  function getPageTextLength(root) {
    const safeRoot = root || document.body;

    if (!safeRoot) return 0;

    const text = safeRoot.innerText || safeRoot.textContent || "";

    return String(text).replace(/\s+/g, " ").trim().length;
  }

  /**
   * Chrome 일부 환경에서만 제공되는 메모리 정보.
   * 없으면 null로 처리한다.
   */
  function getMemorySnapshot() {
    if (!window.performance || !window.performance.memory) return null;

    return {
      usedJSHeapSize: window.performance.memory.usedJSHeapSize,
      totalJSHeapSize: window.performance.memory.totalJSHeapSize,
      jsHeapSizeLimit: window.performance.memory.jsHeapSizeLimit
    };
  }

  /**
   * 접근성 뷰 생성 전, 원본 페이지 기준 측정.
   * content.js에서 buildVirtualDOM/mount 전에 호출해야 한다.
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
   * 접근성 뷰 생성 후 측정.
   * CDA_VIEW_MOUNTED 이벤트가 발생하면 자동으로 실행된다.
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

      renderTimeMs: beforeCapturedAt
        ? Math.round((capturedAt - beforeCapturedAt) * 100) / 100
        : null,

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

  function recordShortcutUsed(type, eventInfo) {
    const current = now();

    const log = {
      type: type || "unknown",
      key: eventInfo && eventInfo.key ? eventInfo.key : "",
      code: eventInfo && eventInfo.code ? eventInfo.code : "",
      timestamp: new Date().toISOString(),
      elapsedFromStartMs: metrics.lifecycle.startedAt
        ? Math.round((current - metrics.lifecycle.startedAt) * 100) / 100
        : null
    };

    metrics.interaction.shortcutLog.push(log);
    metrics.interaction.shortcutCount = metrics.interaction.shortcutLog.length;

    getCDAState().metrics = metrics;

    console.log("[CDA][performanceTracker] 단축키 사용 기록:", log);

    return log;
  }

  function recordTargetReached(type) {
    const current = now();

    const log = {
      type: type || "unknown",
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

    getCDAState().metrics = metrics;

    console.log("[CDA][performanceTracker] target 도달 기록:", log);

    return log;
  }

  function recordBriefingStarted(text) {
    metrics.briefing.startedAt = now();
    metrics.briefing.endedAt = null;
    metrics.briefing.durationMs = null;
    metrics.briefing.textLength = text ? String(text).length : 0;

    getCDAState().metrics = metrics;

    return metrics.briefing;
  }

  function recordBriefingEnded() {
    metrics.briefing.endedAt = now();

    if (metrics.briefing.startedAt) {
      metrics.briefing.durationMs =
        Math.round((metrics.briefing.endedAt - metrics.briefing.startedAt) * 100) / 100;
    }

    getCDAState().metrics = metrics;

    return metrics.briefing;
  }

  function recordViewUnmounted() {
    const current = now();

    metrics.lifecycle.unmountedAt = current;

    if (metrics.lifecycle.mountedAt) {
      metrics.lifecycle.totalEnabledTimeMs =
        Math.round((current - metrics.lifecycle.mountedAt) * 100) / 100;
    }

    getCDAState().metrics = metrics;

    console.log("[CDA][performanceTracker] 접근성 뷰 종료 metrics:", metrics.lifecycle);

    return metrics.lifecycle;
  }

  function getMetrics() {
    return metrics;
  }

  function resetMetrics() {
    metrics = createEmptyMetrics();
    getCDAState().metrics = metrics;
    return metrics;
  }

  /**
   * 시연/디버깅용 요약 출력.
   * Console에서 window.CDAPerformanceTracker.printSummary()로 확인한다.
   */
  function printSummary() {
    const before = metrics.before || {};
    const after = metrics.after || {};
    const interaction = metrics.interaction || {};
    const afterCounts = after.summaryCounts || {};

    const summary = {
      mode: metrics.mode,
      url: metrics.url,
      originalDomNodeCount: before.domNodeCount || 0,
      originalFocusableCount: before.focusableCount || 0,
      renderedNodeCount: after.renderedNodeCount || 0,
      renderedCoreCount: afterCounts.totalRendered || 0,
      noiseRemoved: afterCounts.noiseRemoved || 0,
      renderTimeMs: after.renderTimeMs || null,
      shortcutCount: interaction.shortcutCount || 0,
      targetReachedCount: interaction.targetReachedCount || 0,
      firstTargetTimeMs: interaction.firstTargetTimeMs
    };

    console.table(summary);

    return summary;
  }

  document.addEventListener("CDA_VIEW_MOUNTED", function (event) {
    const detail = event && event.detail ? event.detail : {};
    captureAfterMetrics(detail);
  });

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
