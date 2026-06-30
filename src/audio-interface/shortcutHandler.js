 /**
 * src/audio-interface/pageBriefing.js
 *
 * 담당자: 임정윤
 *
 * [역할]
 * 접근성 뷰가 생성된 뒤 사용자에게 페이지 구조를 한국어로 요약해 주는 모듈.
 *
 * [동작 흐름]
 * 1. 정연진 virtualDom.js가 접근성 뷰를 만들고 CDA_VIEW_MOUNTED 이벤트를 발생시킨다.
 * 2. 이 파일은 해당 이벤트의 detail 안에 있는 mode, targetMap, summaryCounts를 읽는다.
 * 3. 상품명, 가격, 구매 버튼, 상세 정보가 있는지 확인한다.
 * 4. #cda-briefing 영역에 브리핑 문장을 표시한다.
 * 5. Web Speech API로 브리핑 문장을 음성 출력한다.
 * 6. Alt+R 또는 popup의 REPLAY_BRIEFING 요청이 들어오면 마지막 브리핑을 다시 읽는다.
 *
 * [중요 설계 원칙]
 * - 임정윤 모듈은 상품명/가격/구매버튼을 직접 추측하지 않는다.
 * - 정연진 virtualDom.js가 만들어주는 window.CDA_STATE.targetMap을 기준으로만 동작한다.
 * - DOM 재구성 담당, 점수 계산 담당, 오디오/단축키 담당을 분리하기 위해 CustomEvent 기반으로 연결한다.
 */

(function () {
  "use strict";

  /**
   * role 값과 사용자에게 읽어줄 한국어 라벨 매핑.
   *
   * 팀 전체에서 role 이름은 통일되어야 한다.
   * scoreCalculator.js와 virtualDom.js가 아래 role 값을 그대로 사용해야
   * 브리핑과 단축키가 정상 동작한다.
   */
  const ROLE_LABELS = {
    productTitle: "상품명",
    price: "가격",
    buyButton: "구매 버튼",
    detail: "상품 상세 정보",
    delivery: "배송 정보",
    optionSelector: "옵션 선택",
    review: "리뷰",
    noise: "노이즈",
    unknown: "기타 정보"
  };

  /**
   * popup.html에 표시된 단축키 안내와 동일하게 유지한다.
   * 교수님께 설명할 때는 "시각장애 사용자가 Tab을 반복하지 않고 핵심 위치로 바로 이동하도록 한 장치"라고 설명하면 된다.
   */
  const SHORTCUT_GUIDE =
    "단축키는 Alt+P 상품명, Alt+C 가격, Alt+B 구매 버튼, Alt+D 상품 상세, Alt+R 브리핑 다시 듣기입니다.";

  /**
   * 마지막으로 생성한 브리핑 문장.
   * Alt+R 다시 듣기에서 사용한다.
   */
  let lastBriefingText = "";

  /**
   * 마지막 브리핑 생성에 사용한 context.
   * 나중에 동적 DOM 변경 감지 후 재브리핑할 때 사용할 수 있다.
   */
  let lastContext = null;

  /**
   * CDA 전역 상태를 안전하게 가져온다.
   *
   * window.CDA_STATE는 virtualDom.js의 mountAccessibilityView()에서 생성된다.
   * 하지만 모듈 로드 순서나 테스트 상황에 따라 아직 없을 수 있으므로
   * 기본 구조를 만들어 둔다.
   */
  function getCDAState() {
    if (!window.CDA_STATE) {
      window.CDA_STATE = {};
    }

    window.CDA_STATE.isEnabled = window.CDA_STATE.isEnabled || false;
    window.CDA_STATE.mode = window.CDA_STATE.mode || "product";
    window.CDA_STATE.accessibilityRoot = window.CDA_STATE.accessibilityRoot || null;
    window.CDA_STATE.targetMap = window.CDA_STATE.targetMap || {};
    window.CDA_STATE.lastBriefingText = window.CDA_STATE.lastBriefingText || "";
    window.CDA_STATE.metrics = window.CDA_STATE.metrics || {};

    return window.CDA_STATE;
  }

  /**
   * 긴 텍스트를 브리핑용으로 짧게 정리한다.
   *
   * 상품명이나 상세 설명이 너무 길면 음성 안내가 길어져 사용성이 떨어진다.
   * 따라서 공백을 정리하고 maxLength까지만 읽도록 한다.
   */
  function truncateText(text, maxLength) {
    if (!text) return "";

    const normalized = String(text)
      .replace(/\s+/g, " ")
      .trim();

    if (normalized.length <= maxLength) {
      return normalized;
    }

    return normalized.slice(0, maxLength) + "…";
  }

  /**
   * 현재 mode 값을 사용자가 이해하기 쉬운 문장으로 바꾼다.
   *
   * 주의:
   * popup.html에서는 링크 모드 value가 "link"이다.
   * 기존 코드의 "links"는 popup 값과 맞지 않으므로 "link"로 수정해야 한다.
   */
  function getModeSentence(mode) {
    if (mode === "product") {
      return "현재 페이지는 상품 상세 페이지 기준으로 재구성되었습니다.";
    }

    if (mode === "article") {
      return "현재 페이지는 본문 중심 보기로 재구성되었습니다.";
    }

    if (mode === "link") {
      return "현재 페이지는 링크 요약 보기로 재구성되었습니다.";
    }

    return "현재 페이지는 접근성 뷰로 재구성되었습니다.";
  }

  /**
   * targetMap에 등록된 role이 실제 접근성 뷰 DOM에도 존재하는지 확인한다.
   *
   * 예:
   * targetMap.productTitle.id === "cda-product-title"
   * document.getElementById("cda-product-title")가 실제로 존재해야 true.
   */
  function hasTarget(targetMap, role) {
    if (!targetMap || !targetMap[role] || !targetMap[role].id) {
      return false;
    }

    return Boolean(document.getElementById(targetMap[role].id));
  }

  /**
   * targetMap의 특정 role에 해당하는 요소의 텍스트를 가져온다.
   */
  function getTargetText(targetMap, role, maxLength) {
    if (!targetMap || !targetMap[role] || !targetMap[role].id) {
      return "";
    }

    const element = document.getElementById(targetMap[role].id);

    if (!element) {
      return "";
    }

    return truncateText(element.textContent, maxLength || 80);
  }

  /**
   * summaryCounts에서 숫자를 안전하게 가져온다.
   * 값이 없거나 숫자가 아니면 0으로 처리한다.
   */
  function getCount(summaryCounts, key) {
    if (!summaryCounts || typeof summaryCounts[key] !== "number") {
      return 0;
    }

    return summaryCounts[key];
  }

  /**
   * 접근성 뷰에 포함된 핵심 영역 목록을 만든다.
   */
  function buildFoundRoleList(targetMap) {
    const foundRoles = [];

    ["productTitle", "price", "buyButton", "detail"].forEach(function (role) {
      if (hasTarget(targetMap, role)) {
        foundRoles.push(ROLE_LABELS[role]);
      }
    });

    return foundRoles;
  }

  /**
   * 접근성 뷰에서 찾지 못한 핵심 영역 목록을 만든다.
   */
  function buildMissingRoleList(targetMap) {
    const missingRoles = [];

    ["productTitle", "price", "buyButton"].forEach(function (role) {
      if (!hasTarget(targetMap, role)) {
        missingRoles.push(ROLE_LABELS[role]);
      }
    });

    return missingRoles;
  }

  /**
   * 최종 브리핑 문장을 생성한다.
   *
   * context는 CDA_VIEW_MOUNTED 이벤트의 detail을 받는 것을 기준으로 한다.
   *
   * context 예시:
   * {
   *   rootId: "cda-root",
   *   mode: "product",
   *   targetMap: {
   *     productTitle: { id: "cda-product-title", label: "상품명" },
   *     price: { id: "cda-price", label: "가격" }
   *   },
   *   summaryCounts: {
   *     productTitle: 1,
   *     price: 1,
   *     buyButton: 1,
   *     detail: 3,
   *     noiseRemoved: 20,
   *     totalRendered: 8
   *   }
   * }
   */
  function buildBriefingText(context) {
    const state = getCDAState();

    const safeContext = context || {};
    const mode = safeContext.mode || state.mode || "product";
    const targetMap = safeContext.targetMap || state.targetMap || {};
    const summaryCounts = safeContext.summaryCounts || {};

    const sentences = [];

    sentences.push(getModeSentence(mode));

    const foundRoles = buildFoundRoleList(targetMap);

    if (foundRoles.length > 0) {
      sentences.push("접근성 뷰에는 " + foundRoles.join(", ") + " 영역이 우선 배치되어 있습니다.");
    } else {
      sentences.push("현재 페이지에서 핵심 상품 정보 영역을 충분히 찾지 못했습니다.");
    }

    const productTitleText = getTargetText(targetMap, "productTitle", 80);
    const priceText = getTargetText(targetMap, "price", 50);

    if (productTitleText) {
      sentences.push("감지된 상품명은 " + productTitleText + "입니다.");
    }

    if (priceText) {
      sentences.push("감지된 가격 정보는 " + priceText + "입니다.");
    }

    const totalRendered = getCount(summaryCounts, "totalRendered");
    const noiseRemoved = getCount(summaryCounts, "noiseRemoved");
    const buyButtonCount = getCount(summaryCounts, "buyButton");

    if (totalRendered > 0) {
      sentences.push("총 " + totalRendered + "개의 핵심 요소가 접근성 뷰에 표시되었습니다.");
    }

    if (noiseRemoved > 0) {
      sentences.push("광고, 추천, 배너 등 후순위 요소 " + noiseRemoved + "개가 제거 또는 후순위 처리되었습니다.");
    }

    if (buyButtonCount > 1) {
      sentences.push("구매 관련 버튼이 여러 개 감지되어 구매 버튼 그룹으로 묶었습니다.");
    }

    sentences.push(SHORTCUT_GUIDE);

    const missingRoles = buildMissingRoleList(targetMap);

    if (missingRoles.length > 0) {
      sentences.push("참고로 현재 페이지에서는 " + missingRoles.join(", ") + " 영역을 명확히 찾지 못했습니다.");
    }

    return sentences.join(" ");
  }

  /**
   * #cda-briefing 영역을 찾는다.
   * 없으면 #cda-root 안에 fallback으로 생성한다.
   */
  function getOrCreateBriefingElement() {
    let briefingElement = document.getElementById("cda-briefing");

    if (briefingElement) {
      return briefingElement;
    }

    const root = document.getElementById("cda-root");

    if (!root) {
      console.warn("[CDA][pageBriefing] #cda-root가 없어 #cda-briefing을 생성할 수 없습니다.");
      return null;
    }

    briefingElement = document.createElement("div");
    briefingElement.id = "cda-briefing";
    briefingElement.setAttribute("role", "status");
    briefingElement.setAttribute("aria-live", "polite");
    briefingElement.setAttribute("aria-label", "페이지 브리핑");
    briefingElement.setAttribute("tabindex", "-1");

    briefingElement.style.cssText = [
      "background:#eff6ff",
      "border-left:4px solid #2563eb",
      "padding:12px 16px",
      "margin:52px 0 20px",
      "font-size:14px",
      "color:#1e3a5f",
      "border-radius:4px"
    ].join(";");

    root.prepend(briefingElement);

    return briefingElement;
  }

  /**
   * 단축키 이동 결과 등 짧은 상태 메시지를 표시할 영역을 찾는다.
   * 있으면 #cda-status-message를 우선 사용하고, 없으면 #cda-briefing을 사용한다.
   */
  function getStatusElement() {
    return document.getElementById("cda-status-message") || getOrCreateBriefingElement();
  }

  /**
   * 브리핑 텍스트를 접근성 뷰에 표시한다.
   */
  function renderBriefingText(text) {
    const briefingElement = getOrCreateBriefingElement();

    if (!briefingElement) {
      return false;
    }

    briefingElement.textContent = text;
    return true;
  }

  /**
   * 짧은 상태 메시지를 표시한다.
   * 브리핑 본문을 덮어쓰기보다는 status 영역을 우선 사용한다.
   */
  function renderStatusMessage(message) {
    const statusElement = getStatusElement();

    if (!statusElement) {
      return false;
    }

    statusElement.textContent = message;
    return true;
  }

  /**
   * Web Speech API로 텍스트를 음성 출력한다.
   *
   * 주의:
   * - speechSynthesis.cancel()을 먼저 호출해 이전 음성과 겹치지 않게 한다.
   * - lang은 한국어 브리핑이므로 ko-KR로 지정한다.
   */
  function speakText(text, options) {
    const safeOptions = options || {};

    if (!text) {
      console.warn("[CDA][pageBriefing] 읽을 텍스트가 없습니다.");
      return false;
    }

    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      console.warn("[CDA][pageBriefing] 이 브라우저는 Web Speech API를 지원하지 않습니다.");
      return false;
    }

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);

    utterance.lang = safeOptions.lang || "ko-KR";
    utterance.rate = typeof safeOptions.rate === "number" ? safeOptions.rate : 0.95;
    utterance.pitch = typeof safeOptions.pitch === "number" ? safeOptions.pitch : 1;
    utterance.volume = typeof safeOptions.volume === "number" ? safeOptions.volume : 1;

    if (
      window.CDAPerformanceTracker &&
      typeof window.CDAPerformanceTracker.recordBriefingStarted === "function"
    ) {
      window.CDAPerformanceTracker.recordBriefingStarted(text);
    }

    utterance.onend = function () {
      if (
        window.CDAPerformanceTracker &&
        typeof window.CDAPerformanceTracker.recordBriefingEnded === "function"
      ) {
        window.CDAPerformanceTracker.recordBriefingEnded();
      }

      console.log("[CDA][pageBriefing] 음성 출력 완료");
    };

    utterance.onerror = function (event) {
      console.warn("[CDA][pageBriefing] 음성 출력 오류:", event.error);
    };

    window.speechSynthesis.speak(utterance);
    return true;
  }

  /**
   * 기존 코드와의 호환을 위한 함수명.
   */
  function speakBriefing(text, options) {
    return speakText(text, options);
  }

  /**
   * 브리핑 생성 + 화면 표시 + 음성 출력까지 한 번에 수행한다.
   */
  function runBriefing(context, options) {
    const state = getCDAState();
    const safeOptions = options || {};

    lastContext = context || {};
    lastBriefingText = buildBriefingText(lastContext);

    state.lastBriefingText = lastBriefingText;

    renderBriefingText(lastBriefingText);

    if (safeOptions.speak !== false) {
      speakBriefing(lastBriefingText, safeOptions);
    }

    console.log("[CDA][pageBriefing] 브리핑 실행:", lastBriefingText);

    return lastBriefingText;
  }

  /**
   * Alt+R 또는 popup의 다시 듣기 요청에서 호출한다.
   */
  function replayBriefing(options) {
    const state = getCDAState();

    const text = state.lastBriefingText || lastBriefingText;

    if (!text) {
      const fallbackText = "아직 재생할 브리핑이 없습니다. 접근성 뷰를 먼저 실행해 주세요.";
      renderStatusMessage(fallbackText);
      speakBriefing(fallbackText, options);
      return fallbackText;
    }

    renderBriefingText(text);
    speakBriefing(text, options);

    console.log("[CDA][pageBriefing] 브리핑 다시 듣기 실행");

    return text;
  }

  /**
   * 접근성 뷰 종료 시 음성을 중단한다.
   */
  function stopBriefing() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    console.log("[CDA][pageBriefing] 브리핑 음성 중단");
  }

  /**
   * 단축키 이동 성공/실패 같은 짧은 메시지를 화면과 음성으로 안내한다.
   * shortcutHandler.js에서 사용한다.
   */
  function announceMessage(message, options) {
    if (!message) return false;

    const safeOptions = options || {};

    renderStatusMessage(message);

    if (safeOptions.speak !== false) {
      speakText(message, {
        lang: "ko-KR",
        rate: typeof safeOptions.rate === "number" ? safeOptions.rate : 1.0,
        pitch: 1,
        volume: 1
      });
    }

    return true;
  }

  /**
   * 접근성 뷰가 마운트되면 자동으로 브리핑을 실행한다.
   */
  function handleViewMounted(event) {
    const detail = event && event.detail ? event.detail : {};
    const state = getCDAState();

    state.isEnabled = true;
    state.mode = detail.mode || state.mode || "product";
    state.targetMap = detail.targetMap || state.targetMap || {};
    state.accessibilityRoot = document.getElementById(detail.rootId || "cda-root");

    runBriefing(detail, {
      speak: true
    });
  }

  /**
   * 접근성 뷰가 종료되면 재생 중인 음성을 정리한다.
   */
  function handleViewUnmounted() {
    stopBriefing();
  }

  document.addEventListener("CDA_VIEW_MOUNTED", handleViewMounted);
  document.addEventListener("CDA_VIEW_UNMOUNTED", handleViewUnmounted);

  /**
   * 전역 namespace 등록.
   *
   * content.js에서 window.CDABriefing을 찾는 코드가 있을 수 있으므로
   * window.CDAPageBriefing과 window.CDABriefing을 둘 다 제공한다.
   */
  window.CDAPageBriefing = {
    buildBriefingText: buildBriefingText,
    renderBriefingText: renderBriefingText,
    speakBriefing: speakBriefing,
    runBriefing: runBriefing,
    replayBriefing: replayBriefing,
    stopBriefing: stopBriefing,
    announceMessage: announceMessage
  };

  window.CDABriefing = window.CDAPageBriefing;

  console.log("[CDA][pageBriefing] 모듈 로드 완료");
})();