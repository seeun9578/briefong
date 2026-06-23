/**
 * src/audio-interface/shortcutHandler.js
 *
 * 담당자: 임정윤
 *
 * 기능 요약:
 * 1. 접근성 뷰가 켜진 상태에서 Alt+P/C/B/D/R 단축키를 감지한다.
 * 2. window.CDA_STATE.targetMap을 기준으로 상품명, 가격, 구매 버튼 그룹, 상세 정보 영역으로 focus를 이동한다.
 * 3. input/textarea/select/contenteditable 안에서는 단축키를 무시해서 원본 입력 기능을 방해하지 않는다.
 * 4. target을 못 찾으면 조용히 실패하지 않고 텍스트/음성 피드백을 제공한다.
 * 5. 중복 이벤트 등록을 막기 위해 isShortcutRegistered 상태를 사용한다.
 *
 * 설계 기준:
 * - 상품명/가격/구매버튼을 DOM에서 직접 추측하지 않는다.
 * - 정연진이 만든 targetMap의 id를 우선 사용한다.
 * - 접근성 뷰가 꺼지면 unregisterShortcuts()로 이벤트를 제거해야 한다.
 */

(function () {
  "use strict";

  /**
   * Alt 조합키와 target role 매핑
   */
  const KEY_TO_TARGET_TYPE = {
    p: "productTitle",
    c: "price",
    b: "buyButton",
    d: "detail",
    r: "briefingReplay"
  };

  /**
   * target role별 한국어 라벨
   */
  const TARGET_LABELS = {
    productTitle: "상품명",
    price: "가격",
    buyButton: "구매 버튼",
    detail: "상품 상세 정보",
    briefingReplay: "브리핑 다시 듣기"
  };

  /**
   * 최종 통합안 ID
   *
   * 정연진 targetMap이 아직 준비되지 않은 테스트 상황에서도
   * 최소 동작하도록 fallback ID를 제공한다.
   */
  const FALLBACK_TARGET_IDS = {
    productTitle: "cda-product-title",
    price: "cda-price",
    buyButton: "cda-buy-button-group",
    detail: "cda-detail"
  };

  /**
   * 예전 문서에서 사용하던 data-cda-type 이름까지 임시 호환한다.
   *
   * 최종 통합안에서는 productTitle처럼 camelCase role을 권장한다.
   * 하지만 팀원이 data-cda-type="product-title"처럼 붙였을 가능성이 있으므로
   * fallback selector에서 같이 확인한다.
   */
  const LEGACY_DATA_TYPES = {
    productTitle: "product-title",
    price: "price",
    buyButton: "buy-button",
    detail: "detail"
  };

  let isShortcutRegistered = false;
  let keydownHandler = null;

  /**
   * CDA 전역 상태 가져오기
   */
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

  /**
   * 접근성 뷰 root를 안전하게 가져오는 함수
   *
   * 우선순위:
   * 1. 함수 인자로 받은 accessibilityRoot
   * 2. window.CDA_STATE.accessibilityRoot
   * 3. document.getElementById("cda-root")
   */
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
   * 현재 focus가 input, textarea, select, contenteditable 안에 있는지 확인한다.
   *
   * 이런 경우 Alt+C 같은 단축키를 뺏어오면 사용자의 입력을 방해할 수 있으므로
   * CDA 단축키 처리를 하지 않는다.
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

    const contentEditableParent = active.closest && active.closest("[contenteditable='true']");

    return Boolean(contentEditableParent);
  }

  /**
   * 해당 요소가 focus 가능한지 확인한다.
   */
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
   * target 요소를 focus 가능하게 만든다.
   *
   * h1, div, section 같은 요소는 기본적으로 focus가 안 된다.
   * 단축키로 이동시키려면 tabindex="-1"을 부여하고 element.focus()를 호출해야 한다.
   *
   * tabindex="-1":
   * - 일반 Tab 순서에는 들어가지 않는다.
   * - JS의 element.focus()는 가능하다.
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
   * target role에 해당하는 요소를 찾는다.
   *
   * 우선순위:
   * 1. window.CDA_STATE.targetMap[type].id
   * 2. FALLBACK_TARGET_IDS[type]
   * 3. 접근성 뷰 내부의 data-cda-role 또는 data-cda-type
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

    const selectorCandidates = [
      '[data-cda-role="' + type + '"]',
      '[data-cda-type="' + type + '"]'
    ];

    if (legacyType) {
      selectorCandidates.push('[data-cda-type="' + legacyType + '"]');
      selectorCandidates.push('[data-cda-role="' + legacyType + '"]');
    }

    return root.querySelector(selectorCandidates.join(", "));
  }

  /**
   * 사용자에게 짧은 피드백을 제공한다.
   *
   * pageBriefing.js가 먼저 로드되어 있으면 CDAPageBriefing.announceMessage를 사용한다.
   * 없으면 #cda-status-message 또는 #cda-briefing에 텍스트만 넣는다.
   */
  function announce(message, options) {
    if (!message) return;

    if (window.CDAPageBriefing && typeof window.CDAPageBriefing.announceMessage === "function") {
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
   * 특정 target type으로 focus 이동한다.
   *
   * type 예:
   * - productTitle
   * - price
   * - buyButton
   * - detail
   */
  function focusTargetByType(type, accessibilityRoot, options) {
    const safeOptions = options || {};
    const state = getCDAState();

    if (type === "briefingReplay") {
      if (window.CDAPageBriefing && typeof window.CDAPageBriefing.replayBriefing === "function") {
        window.CDAPageBriefing.replayBriefing();
      } else {
        announce("브리핑 다시 듣기 기능이 아직 준비되지 않았습니다.");
      }

      return true;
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

    /**
     * scrollIntoView로 화면 중앙에 target을 배치한 뒤 focus를 준다.
     * preventScroll 옵션은 일부 브라우저 호환 문제가 있을 수 있으므로 try/catch 처리한다.
     */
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
     * performanceTracker.js가 로드되어 있으면 target 도달 기록을 남긴다.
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

  /**
   * keydown 이벤트 처리 함수 생성
   *
   * registerShortcuts에서 accessibilityRoot/options를 받아 closure로 보관한다.
   */
  function createKeydownHandler(accessibilityRoot, options) {
    return function handleKeydown(event) {
      const state = getCDAState();

      /**
       * 접근성 뷰가 켜져 있을 때만 동작.
       * 단, state.isEnabled가 명확히 false인 경우에만 차단한다.
       */
      if (state.isEnabled === false) {
        return;
      }

      /**
       * 입력 중인 상황에서는 단축키 무시.
       */
      if (isTypingContext()) {
        return;
      }

      /**
       * Alt 조합키가 아니면 무시.
       */
      if (!event.altKey) {
        return;
      }

      const key = String(event.key || "").toLowerCase();
      const targetType = KEY_TO_TARGET_TYPE[key];

      /**
       * 우리 프로젝트 단축키가 아니면 원본 페이지에 넘긴다.
       */
      if (!targetType) {
        return;
      }

      /**
       * 여기서부터는 CDA 단축키이므로 브라우저 기본 동작을 막는다.
       */
      event.preventDefault();
      event.stopPropagation();

      focusTargetByType(targetType, accessibilityRoot, options);
    };
  }

  /**
   * 단축키 등록 함수
   *
   * 접근성 뷰가 켜진 직후 1번만 호출되어야 한다.
   */
  function registerShortcuts(accessibilityRoot, options) {
    if (isShortcutRegistered) {
      console.log("[CDA][shortcutHandler] 단축키가 이미 등록되어 있습니다.");
      return false;
    }

    keydownHandler = createKeydownHandler(accessibilityRoot, options);

    /**
     * capture=true
     *
     * 페이지 자체 스크립트가 keydown을 먼저 가로채는 경우를 줄이기 위해 capture 단계에서 감지한다.
     */
    document.addEventListener("keydown", keydownHandler, true);

    isShortcutRegistered = true;

    console.log("[CDA][shortcutHandler] 단축키 등록 완료: Alt+P/C/B/D/R");

    return true;
  }

  /**
   * 단축키 해제 함수
   *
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
   * CDA_VIEW_MOUNTED 이벤트 발생 시 자동 단축키 등록.
   *
   * pageBriefing.js와 마찬가지로 정연진 virtualDom.js/content.js에서
   * 접근성 뷰 mount 후 이벤트를 발생시켜야 한다.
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
   * 접근성 뷰 종료 이벤트가 팀에서 추가되면 이 이벤트로 cleanup 가능.
   *
   * 정연진에게 요청할 수 있는 이벤트:
   * document.dispatchEvent(new CustomEvent("CDA_VIEW_UNMOUNTED"));
   */
  document.addEventListener("CDA_VIEW_UNMOUNTED", function () {
    unregisterShortcuts();

    if (window.CDAPageBriefing && typeof window.CDAPageBriefing.stopBriefing === "function") {
      window.CDAPageBriefing.stopBriefing();
    }
  });

  /**
   * 전역 namespace 등록
   */
  window.CDAShortcutHandler = {
    registerShortcuts: registerShortcuts,
    unregisterShortcuts: unregisterShortcuts,
    focusTargetByType: focusTargetByType,
    findTargetElement: findTargetElement
  };

  console.log("[CDA][shortcutHandler] 모듈 로드 완료");
})();