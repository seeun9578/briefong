 /**
 * src/audio-interface/shortcutHandler.js
 *
 * 담당자: 임정윤
 *
 * [역할]
 * 접근성 뷰가 켜진 상태에서 키보드 단축키로 핵심 정보 영역에 바로 이동하게 한다.
 *
 * [단축키]
 * - Alt+P: 상품명
 * - Alt+C: 가격
 * - Alt+B: 구매 버튼
 * - Alt+D: 상품 상세
 * - Alt+R: 브리핑 다시 듣기
 *
 * [중요]
 * - 이동 대상은 window.CDA_STATE.targetMap을 기준으로 찾는다.
 * - 입력창에 포커스가 있을 때는 원본 사이트 입력을 방해하지 않도록 단축키를 무시한다.
 * - 접근성 뷰를 여러 번 켜고 꺼도 keydown 이벤트가 중복 등록되지 않게 관리한다.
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

  /**
   * event.key가 한글 입력 상태에서 달라지는 경우를 대비해
   * 실제 물리 키 기준인 event.code도 함께 처리한다.
   */
  const CODE_TO_TARGET_TYPE = {
    KeyP: "productTitle",
    KeyC: "price",
    KeyB: "buyButton",
    KeyD: "detail",
    KeyR: "briefingReplay"
  };

  const TARGET_LABELS = {
    productTitle: "상품명",
    price: "가격",
    buyButton: "구매 버튼",
    detail: "상품 상세 정보",
    briefingReplay: "브리핑 다시 듣기"
  };

  /**
   * virtualDom.js에서 사용하는 고정 ID.
   * targetMap이 없더라도 최소 동작하도록 fallback으로 둔다.
   */
  const FALLBACK_TARGET_IDS = {
    productTitle: "cda-product-title",
    price: "cda-price",
    buyButton: "cda-buy-button-group",
    detail: "cda-detail"
  };

  const LEGACY_DATA_TYPES = {
    productTitle: "product-title",
    price: "price",
    buyButton: "buy-button",
    detail: "detail"
  };

  let isShortcutRegistered = false;
  let keydownHandler = null;

  function getCDAState() {
    if (!window.CDA_STATE) window.CDA_STATE = {};

    window.CDA_STATE.isEnabled = window.CDA_STATE.isEnabled || false;
    window.CDA_STATE.mode = window.CDA_STATE.mode || "product";
    window.CDA_STATE.accessibilityRoot = window.CDA_STATE.accessibilityRoot || null;
    window.CDA_STATE.targetMap = window.CDA_STATE.targetMap || {};
    window.CDA_STATE.lastBriefingText = window.CDA_STATE.lastBriefingText || "";
    window.CDA_STATE.metrics = window.CDA_STATE.metrics || {};

    return window.CDA_STATE;
  }

  function getAccessibilityRoot(accessibilityRoot) {
    const state = getCDAState();

    if (accessibilityRoot instanceof HTMLElement) return accessibilityRoot;
    if (state.accessibilityRoot instanceof HTMLElement) return state.accessibilityRoot;

    return document.getElementById("cda-root");
  }

  /**
   * 입력창에서 단축키가 작동하면 사용자의 입력을 방해하므로 무시한다.
   */
  function isTypingContext() {
    const active = document.activeElement;

    if (!active) return false;

    const tagName = active.tagName ? active.tagName.toLowerCase() : "";

    if (tagName === "input" || tagName === "textarea" || tagName === "select") {
      return true;
    }

    if (active.isContentEditable) return true;

    if (active.closest && active.closest("[contenteditable='true']")) {
      return true;
    }

    return false;
  }

  function isNaturallyFocusable(element) {
    if (!element || !(element instanceof HTMLElement)) return false;

    const tagName = element.tagName.toLowerCase();

    if (["a", "button", "input", "select", "textarea"].includes(tagName)) {
      return !element.hasAttribute("disabled");
    }

    const tabindex = element.getAttribute("tabindex");

    if (tabindex !== null && Number(tabindex) >= 0) return true;

    return false;
  }

  /**
   * h1, div, section 같은 요소도 JS로 focus할 수 있게 만든다.
   * tabindex="-1"은 일반 Tab 순서에는 들어가지 않지만 element.focus()는 가능하다.
   */
  function ensureProgrammaticFocus(element) {
    if (!element || !(element instanceof HTMLElement)) return;

    if (!isNaturallyFocusable(element)) {
      element.setAttribute("tabindex", "-1");
    }
  }

  function getTargetTypeFromKeyboardEvent(event) {
    const key = String(event.key || "").toLowerCase();

    if (KEY_TO_TARGET_TYPE[key]) return KEY_TO_TARGET_TYPE[key];

    if (event.code && CODE_TO_TARGET_TYPE[event.code]) {
      return CODE_TO_TARGET_TYPE[event.code];
    }

    return null;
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

    if (!root) return null;

    const targetMap = state.targetMap || {};
    const targetInfo = targetMap[type];

    if (targetInfo && targetInfo.id) {
      const targetByMap = document.getElementById(targetInfo.id);

      if (targetByMap && root.contains(targetByMap)) return targetByMap;
    }

    const fallbackId = FALLBACK_TARGET_IDS[type];

    if (fallbackId) {
      const targetByFallbackId = document.getElementById(fallbackId);

      if (targetByFallbackId && root.contains(targetByFallbackId)) {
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
   * 이동 성공/실패 메시지를 화면과 음성으로 안내한다.
   */
  function announce(message, options) {
    if (!message) return;

    const briefingModule = window.CDAPageBriefing || window.CDABriefing;

    if (briefingModule && typeof briefingModule.announceMessage === "function") {
      briefingModule.announceMessage(message, options);
      return;
    }

    const statusElement =
      document.getElementById("cda-status-message") ||
      document.getElementById("cda-briefing");

    if (statusElement) statusElement.textContent = message;

    console.log("[CDA][shortcutHandler]", message);
  }

  /**
   * 특정 정보 유형으로 focus 이동한다.
   */
  function focusTargetByType(type, accessibilityRoot, options) {
    const safeOptions = options || {};

    if (type === "briefingReplay") {
      const briefingModule = window.CDAPageBriefing || window.CDABriefing;

      if (briefingModule && typeof briefingModule.replayBriefing === "function") {
        briefingModule.replayBriefing();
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
      target.focus({ preventScroll: true });
    } catch (error) {
      target.focus();
    }

    announce(label + " 영역으로 이동했습니다.", { speak: true });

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

      if (state.isEnabled !== true) return;
      if (isTypingContext()) return;
      if (!event.altKey) return;

      const targetType = getTargetTypeFromKeyboardEvent(event);

      if (!targetType) return;

      event.preventDefault();
      event.stopPropagation();

      if (
        window.CDAPerformanceTracker &&
        typeof window.CDAPerformanceTracker.recordShortcutUsed === "function"
      ) {
        window.CDAPerformanceTracker.recordShortcutUsed(targetType, {
          key: event.key,
          code: event.code,
          altKey: event.altKey,
          timestamp: Date.now()
        });
      }

      focusTargetByType(targetType, accessibilityRoot, options);
    };
  }

  function registerShortcuts(accessibilityRoot, options) {
    if (isShortcutRegistered) {
      console.log("[CDA][shortcutHandler] 단축키가 이미 등록되어 있습니다.");
      return false;
    }

    keydownHandler = createKeydownHandler(accessibilityRoot, options);

    /**
     * capture=true:
     * 사이트 자체 스크립트가 keydown을 먼저 가로채는 경우를 줄인다.
     */
    document.addEventListener("keydown", keydownHandler, true);

    isShortcutRegistered = true;

    console.log("[CDA][shortcutHandler] 단축키 등록 완료: Alt+P/C/B/D/R");

    return true;
  }

  function unregisterShortcuts() {
    if (!isShortcutRegistered || !keydownHandler) return false;

    document.removeEventListener("keydown", keydownHandler, true);

    keydownHandler = null;
    isShortcutRegistered = false;

    console.log("[CDA][shortcutHandler] 단축키 해제 완료");

    return true;
  }

  function handleViewMounted(event) {
    const detail = event && event.detail ? event.detail : {};
    const state = getCDAState();

    state.isEnabled = true;
    state.mode = detail.mode || state.mode || "product";
    state.targetMap = detail.targetMap || state.targetMap || {};
    state.accessibilityRoot = document.getElementById(detail.rootId || "cda-root");

    registerShortcuts(state.accessibilityRoot, { smooth: true });
  }

  function handleViewUnmounted() {
    unregisterShortcuts();
  }

  document.addEventListener("CDA_VIEW_MOUNTED", handleViewMounted);
  document.addEventListener("CDA_VIEW_UNMOUNTED", handleViewUnmounted);

  window.CDAShortcutHandler = {
    registerShortcuts: registerShortcuts,
    unregisterShortcuts: unregisterShortcuts,
    focusTargetByType: focusTargetByType,
    findTargetElement: findTargetElement
  };

  console.log("[CDA][shortcutHandler] 모듈 로드 완료");
})();
