 /**
 * src/audio-interface/shortcutHandler.js
 *
 * 담당자: 임정윤
 *
 * 기능:
 * - 접근성 뷰가 켜진 상태에서 Alt+P/C/B/D/R 단축키를 감지한다.
 * - window.CDA_STATE.targetMap을 기준으로 상품명, 가격, 구매 버튼 그룹, 상세 정보 영역으로 focus를 이동한다.
 * - input, textarea, select, contenteditable 안에서는 단축키를 무시한다.
 * - target을 찾지 못하면 텍스트/음성 피드백을 제공한다.
 * - 접근성 뷰를 여러 번 켰다 꺼도 keydown 이벤트가 중복 등록되지 않도록 관리한다.
 *
 * 단축키:
 * - Alt+P: 상품명 productTitle
 * - Alt+C: 가격 price
 * - Alt+B: 구매 버튼 그룹 buyButton
 * - Alt+D: 상품 상세 detail
 * - Alt+R: 브리핑 다시 듣기 briefingReplay
 *
 * 주의:
 * - Alt+C는 일부 브라우저/사이트 단축키와 충돌할 수 있다.
 * - 그래도 팀 통합 문서 기준 단축키가 Alt+C이므로 1차 구현에서는 유지한다.
 * - 테스트 중 충돌이 확인되면 회의에서 Alt+Shift+C 등으로 변경을 제안한다.
 */

(function () {
  "use strict";

  const KEY_TO_TARGET_TYPE = {
    p: "productTitle",
    c: "price",
    b: "buyButton",
    d: "detail",
    r: "briefingReplay"
  };

  const TARGET_LABELS = {
    productTitle: "상품명",
    price: "가격",
    buyButton: "구매 버튼",
    detail: "상품 상세 정보",
    briefingReplay: "브리핑 다시 듣기"
  };

  /**
   * 정연진 targetMap이 아직 준비되지 않은 skeleton 테스트 상황에서도
   * 최소 동작하도록 fallback ID를 둔다.
   */
  const FALLBACK_TARGET_IDS = {
    productTitle: "cda-product-title",
    price: "cda-price",
    buyButton: "cda-buy-button-group",
    detail: "cda-detail"
  };

  /**
   * 예전 문서에서 사용하던 data-cda-type 값까지 임시 호환한다.
   * 최종 통합 기준은 productTitle, price, buyButton, detail이다.
   */
  const LEGACY_DATA_TYPES = {
    productTitle: "product-title",
    price: "price",
    buyButton: "buy-button",
    detail: "detail"
  };

  let isShortcutRegistered = false;
  let keydownHandler = null;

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

    return window.CDA_STATE;
  }

  function getAccessibilityRoot(accessibilityRoot) {
    const state = getCDAState();

    if (accessibilityRoot instanceof HTMLElement) {
      return accessibilityRoot;
    }

    if (state.accessibilityRoot instanceof HTMLElement) {
      return state.accessibilityRoot;
    }

    return document.getElementById("cda-root");
  }

  /**
   * input/textarea/select/contenteditable에 포커스가 있으면
   * 사용자가 입력 중인 상황이므로 CDA 단축키를 처리하지 않는다.
   */
  function isTypingContext() {
    const active = document.activeElement;

    if (!active) {
      return false;
    }

    const tagName = active.tagName ? active.tagName.toLowerCase() : "";

    if (tagName === "input" || tagName === "textarea" || tagName === "select") {
      return true;
    }

    if (active.isContentEditable) {
      return true;
    }

    if (active.closest && active.closest("[contenteditable='true']")) {
      return true;
    }

    return false;
  }

  function isNaturallyFocusable(element) {
    if (!element || !(element instanceof HTMLElement)) {
      return false;
    }

    const tagName = element.tagName.toLowerCase();

    if (["a", "button", "input", "select", "textarea"].includes(tagName)) {
      return !element.hasAttribute("disabled");
    }

    const tabindex = element.getAttribute("tabindex");

    if (tabindex !== null && Number(tabindex) >= 0) {
      return true;
    }

    return false;
  }

  /**
   * h1, div, section 같은 요소는 기본 focus 대상이 아니다.
   * 단축키로 이동시키기 위해 tabindex="-1"을 부여한다.
   *
   * tabindex="-1":
   * - 일반 Tab 순서에는 들어가지 않는다.
   * - JavaScript의 element.focus()는 가능하다.
   */
  function ensureProgrammaticFocus(element) {
    if (!element || !(element instanceof HTMLElement)) {
      return;
    }

    if (!isNaturallyFocusable(element)) {
      element.setAttribute("tabindex", "-1");
    }
  }

  /**
   * 특정 type에 해당하는 target 요소를 찾는다.
   *
   * 우선순위:
   * 1. window.CDA_STATE.targetMap[type].id
   * 2. fallback ID
   * 3. data-cda-role / data-cda-type
   */
  function findTargetElement(type, accessibilityRoot) {
    const state = getCDAState();
    const root = getAccessibilityRoot(accessibilityRoot);

    if (!root) {
      return null;
    }

    const targetMap = state.targetMap || {};
    const targetInfo = targetMap[type];

    if (targetInfo && targetInfo.id) {
      const targetByMap = document.getElementById(targetInfo.id);

      if (targetByMap) {
        return targetByMap;
      }
    }

    const fallbackId = FALLBACK_TARGET_IDS[type];

    if (fallbackId) {
      const targetByFallbackId = document.getElementById(fallbackId);

      if (targetByFallbackId) {
        return targetByFallbackId;
      }
    }

    const legacyType = LEGACY_DATA_TYPES[type];

    const selectors = [
      '[data-cda-role="' + type + '"]',
      '[data-cda-type="' + type + '"]'
    ];

    if (legacyType) {
      selectors.push('[data-cda-role="' + legacyType + '"]');
      selectors.push('[data-cda-type="' + legacyType + '"]');
    }

    return root.querySelector(selectors.join(", "));
  }

  /**
   * 사용자에게 상태 메시지를 안내한다.
   * pageBriefing.js가 로드되어 있으면 음성 안내까지 연결한다.
   */
  function announce(message, options) {
    if (!message) {
      return;
    }

    if (
      window.CDAPageBriefing &&
      typeof window.CDAPageBriefing.announceMessage === "function"
    ) {
      window.CDAPageBriefing.announceMessage(message, options);
      return;
    }

    let statusElement = document.getElementById("cda-status-message");

    if (!statusElement) {
      statusElement = document.getElementById("cda-briefing");
    }

    if (statusElement) {
      statusElement.textContent = message;
    }

    console.log("[CDA][shortcutHandler]", message);
  }

  /**
   * 특정 정보 유형으로 focus 이동한다.
   *
   * type:
   * - productTitle
   * - price
   * - buyButton
   * - detail
   * - briefingReplay
   */
  function focusTargetByType(type, accessibilityRoot, options) {
    const safeOptions = options || {};

    if (type === "briefingReplay") {
      if (
        window.CDAPageBriefing &&
        typeof window.CDAPageBriefing.replayBriefing === "function"
      ) {
        window.CDAPageBriefing.replayBriefing();
        return true;
      }

      announce("브리핑 다시 듣기 기능이 아직 준비되지 않았습니다.");
      return false;
    }

    const root = getAccessibilityRoot(accessibilityRoot);

    if (!root) {
      announce("접근성 뷰가 아직 생성되지 않았습니다.");
      return false;
    }

    const target = findTargetElement(type, root);
    const label = TARGET_LABELS[type] || type;

    if (!target) {
      announce("현재 페이지에서 " + label + " 영역을 찾지 못했습니다.");
      return false;
    }

    ensureProgrammaticFocus(target);

    target.scrollIntoView({
      behavior: safeOptions.smooth === false ? "auto" : "smooth",
      block: "center",
      inline: "nearest"
    });

    try {
      target.focus({
        preventScroll: true
      });
    } catch (error) {
      target.focus();
    }

    announce(label + " 영역으로 이동했습니다.", {
      speak: true
    });

    /**
     * 성능 측정 모듈이 있으면 target 도달 로그를 남긴다.
     */
    if (
      window.CDAPerformanceTracker &&
      typeof window.CDAPerformanceTracker.recordTargetReached === "function"
    ) {
      window.CDAPerformanceTracker.recordTargetReached(type);
    }

    console.log("[CDA][shortcutHandler] focus 이동 성공:", type, target);

    return true;
  }

  function createKeydownHandler(accessibilityRoot, options) {
    return function handleKeydown(event) {
      const state = getCDAState();

      /**
       * 접근성 뷰가 꺼진 상태에서는 단축키가 동작하면 안 된다.
       */
      if (state.isEnabled === false) {
        return;
      }

      /**
       * 입력 중인 상황에서는 원본 사이트의 입력 기능을 방해하지 않는다.
       */
      if (isTypingContext()) {
        return;
      }

      /**
       * Alt 조합키가 아니면 무시한다.
       */
      if (!event.altKey) {
        return;
      }

      const key = String(event.key || "").toLowerCase();
      const targetType = KEY_TO_TARGET_TYPE[key];

      /**
       * CDA 단축키가 아니면 원본 페이지로 넘긴다.
       */
      if (!targetType) {
        return;
      }

      /**
       * 여기서부터는 CDA 단축키이므로 기본 동작을 막는다.
       */
      event.preventDefault();
      event.stopPropagation();

      focusTargetByType(targetType, accessibilityRoot, options);
    };
  }

  /**
   * 단축키 등록.
   * 접근성 뷰가 켜진 직후 한 번만 호출되어야 한다.
   */
  function registerShortcuts(accessibilityRoot, options) {
    if (isShortcutRegistered) {
      console.log("[CDA][shortcutHandler] 단축키가 이미 등록되어 있습니다.");
      return false;
    }

    keydownHandler = createKeydownHandler(accessibilityRoot, options);

    /**
     * capture=true:
     * 사이트 자체 스크립트가 keydown을 먼저 가로채는 경우를 줄이기 위한 설정.
     */
    document.addEventListener("keydown", keydownHandler, true);

    isShortcutRegistered = true;

    console.log("[CDA][shortcutHandler] 단축키 등록 완료: Alt+P/C/B/D/R");

    return true;
  }

  /**
   * 단축키 해제.
   * 접근성 뷰 OFF 또는 cleanup 시 반드시 호출해야 한다.
   */
  function unregisterShortcuts() {
    if (!isShortcutRegistered || !keydownHandler) {
      return false;
    }

    document.removeEventListener("keydown", keydownHandler, true);

    keydownHandler = null;
    isShortcutRegistered = false;

    console.log("[CDA][shortcutHandler] 단축키 해제 완료");

    return true;
  }

  /**
   * 접근성 뷰가 mount되면 자동으로 단축키 등록.
   * 정연진 virtualDom.js 또는 content.js에서 CDA_VIEW_MOUNTED 이벤트를 발생시켜야 한다.
   */
  function handleViewMounted(event) {
    const detail = event && event.detail ? event.detail : {};
    const state = getCDAState();

    state.isEnabled = true;
    state.mode = detail.mode || state.mode || "product";
    state.targetMap = detail.targetMap || state.targetMap || {};
    state.accessibilityRoot = document.getElementById(detail.rootId || "cda-root");

    registerShortcuts(state.accessibilityRoot, {
      smooth: true
    });
  }

  document.addEventListener("CDA_VIEW_MOUNTED", handleViewMounted);

  /**
   * 접근성 뷰가 unmount되면 단축키와 음성을 함께 정리한다.
   * 정연진에게 CDA_VIEW_UNMOUNTED 이벤트 발생을 요청하면 된다.
   */
  document.addEventListener("CDA_VIEW_UNMOUNTED", function () {
    unregisterShortcuts();

    if (
      window.CDAPageBriefing &&
      typeof window.CDAPageBriefing.stopBriefing === "function"
    ) {
      window.CDAPageBriefing.stopBriefing();
    }
  });

  window.CDAShortcutHandler = {
    registerShortcuts: registerShortcuts,
    unregisterShortcuts: unregisterShortcuts,
    focusTargetByType: focusTargetByType,
    findTargetElement: findTargetElement
  };

  console.log("[CDA][shortcutHandler] 모듈 로드 완료");
})();