 /**
 * src/audio-interface/pageBriefing.js
 *
 * 담당자: 임정윤
 *
 * [역할]
 * 접근성 뷰가 생성된 뒤, 페이지 구조를 한국어 문장과 음성으로 안내한다.
 *
 * [연결 방식]
 * - virtualDom.js가 접근성 뷰를 mount한 뒤 CDA_VIEW_MOUNTED 이벤트를 발생시킨다.
 * - 이 파일은 event.detail의 mode, targetMap, summaryCounts를 이용해 브리핑을 만든다.
 * - Alt+R 또는 popup의 REPLAY_BRIEFING 요청이 들어오면 마지막 브리핑을 다시 읽는다.
 *
 * [중요]
 * - 임정윤 모듈은 상품명/가격/구매버튼을 직접 추측하지 않는다.
 * - 정연진 virtualDom.js가 만든 window.CDA_STATE.targetMap을 기준으로만 동작한다.
 */

(function () {
  "use strict";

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

  const SHORTCUT_GUIDE =
    "단축키는 Alt+P 상품명, Alt+C 가격, Alt+B 구매 버튼, Alt+D 상품 상세, Alt+R 브리핑 다시 듣기입니다.";

  let lastBriefingText = "";
  let lastContext = null;

  /**
   * CDA 전역 상태를 안전하게 가져온다.
   * window.CDA_STATE가 아직 없을 수 있으므로 기본 구조를 보장한다.
   */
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

  /**
   * 음성으로 읽기 좋게 공백을 정리하고, 너무 긴 텍스트는 줄인다.
   */
  function truncateText(text, maxLength) {
    if (!text) return "";

    const normalized = String(text).replace(/\s+/g, " ").trim();

    if (normalized.length <= maxLength) return normalized;

    return normalized.slice(0, maxLength) + "…";
  }

  /**
   * popup.html의 mode 값과 맞춘다.
   * 주의: 링크 모드는 "links"가 아니라 "link"이다.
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
   * targetMap에 특정 role이 있고, 실제 DOM에도 해당 ID 요소가 있는지 확인한다.
   */
  function hasTarget(targetMap, role) {
    if (!targetMap || !targetMap[role] || !targetMap[role].id) return false;

    return Boolean(document.getElementById(targetMap[role].id));
  }

  /**
   * targetMap의 특정 role에 해당하는 요소 텍스트를 가져온다.
   */
  function getTargetText(targetMap, role, maxLength) {
    if (!targetMap || !targetMap[role] || !targetMap[role].id) return "";

    const element = document.getElementById(targetMap[role].id);

    if (!element) return "";

    return truncateText(element.textContent, maxLength || 80);
  }

  /**
   * summaryCounts 값이 없을 때도 코드가 죽지 않도록 숫자만 안전하게 반환한다.
   */
  function getCount(summaryCounts, key) {
    if (!summaryCounts || typeof summaryCounts[key] !== "number") return 0;

    return summaryCounts[key];
  }

  function buildFoundRoleList(targetMap) {
    const result = [];

    ["productTitle", "price", "buyButton", "detail"].forEach(function (role) {
      if (hasTarget(targetMap, role)) result.push(ROLE_LABELS[role]);
    });

    return result;
  }

  function buildMissingRoleList(targetMap) {
    const result = [];

    ["productTitle", "price", "buyButton"].forEach(function (role) {
      if (!hasTarget(targetMap, role)) result.push(ROLE_LABELS[role]);
    });

    return result;
  }

  /**
   * 최종 브리핑 문장을 생성한다.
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
   * 브리핑 영역을 가져온다.
   * 원칙적으로 virtualDom.js가 #cda-briefing을 만든다.
   * 혹시 없을 경우를 대비해 fallback으로 생성한다.
   */
  function getOrCreateBriefingElement() {
    let briefingElement = document.getElementById("cda-briefing");

    if (briefingElement) return briefingElement;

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

  function getStatusElement() {
    return document.getElementById("cda-status-message") || getOrCreateBriefingElement();
  }

  function renderBriefingText(text) {
    const briefingElement = getOrCreateBriefingElement();

    if (!briefingElement) return false;

    briefingElement.textContent = text;
    return true;
  }

  function renderStatusMessage(message) {
    const statusElement = getStatusElement();

    if (!statusElement) return false;

    statusElement.textContent = message;
    return true;
  }

  /**
   * Web Speech API로 텍스트를 음성 출력한다.
   * speak 전에 cancel()을 호출해 이전 음성과 겹치지 않도록 한다.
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
   * 기존 함수명과 호환하기 위한 wrapper.
   */
  function speakBriefing(text, options) {
    return speakText(text, options);
  }

  /**
   * 브리핑 생성, 화면 표시, 음성 출력을 한 번에 수행한다.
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

  function handleViewMounted(event) {
    const detail = event && event.detail ? event.detail : {};
    const state = getCDAState();

    state.isEnabled = true;
    state.mode = detail.mode || state.mode || "product";
    state.targetMap = detail.targetMap || state.targetMap || {};
    state.accessibilityRoot = document.getElementById(detail.rootId || "cda-root");

    runBriefing(detail, { speak: true });
  }

  function handleViewUnmounted() {
    stopBriefing();
  }

  document.addEventListener("CDA_VIEW_MOUNTED", handleViewMounted);
  document.addEventListener("CDA_VIEW_UNMOUNTED", handleViewUnmounted);

  /**
   * 전역 namespace 등록.
   * content.js가 window.CDABriefing을 찾는 경우도 있어서 alias를 함께 제공한다.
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
