/**
 * src/audio-interface/pageBriefing.js
 *
 * 담당자: 임정윤
 *
 * 기능 요약:
 * 1. 정연진의 virtualDom.js가 접근성 뷰를 생성한 뒤 발생시키는
 *    CDA_VIEW_MOUNTED 이벤트를 감지한다.
 *
 * 2. event.detail 안에 들어있는 mode, targetMap, summaryCounts 정보를 이용해
 *    사용자가 페이지 구조를 빠르게 이해할 수 있는 한국어 브리핑 문장을 만든다.
 *
 * 3. 생성된 브리핑 문장을 #cda-briefing 영역에 텍스트로 표시한다.
 *
 * 4. Web Speech API를 이용해 브리핑 문장을 음성으로 읽는다.
 *
 * 5. Alt+R 또는 popup 버튼에서 다시 듣기를 요청할 수 있도록
 *    마지막 브리핑 문장을 window.CDA_STATE.lastBriefingText에 저장한다.
 *
 * 설계 기준:
 * - 임정윤 모듈은 상품명/가격/구매버튼을 직접 DOM에서 추측하지 않는다.
 * - 정연진이 만들어주는 window.CDA_STATE.targetMap을 기준으로만 브리핑한다.
 * - 접근성 뷰의 구조와 오디오 기능을 분리하기 위해 CustomEvent 기반으로 연결한다.
 */

(function () {
  "use strict";

  /**
   * 역할명과 사용자가 이해할 수 있는 한국어 라벨 매핑
   *
   * 통합 가이드라인 기준 role:
   * productTitle, price, buyButton, detail, delivery, optionSelector, review, noise, unknown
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
   * 단축키 안내 문구
   *
   * Alt+P: Product Title
   * Alt+C: Cost/Price
   * Alt+B: Buy Button
   * Alt+D: Detail
   * Alt+R: Replay
   */
  const SHORTCUT_GUIDE =
    "단축키는 Alt+P 상품명, Alt+C 가격, Alt+B 구매 버튼, Alt+D 상품 상세, Alt+R 브리핑 다시 듣기입니다.";

  /**
   * 최근 생성한 브리핑 문장 저장 변수
   * Alt+R 다시 듣기에서 사용한다.
   */
  let lastBriefingText = "";

  /**
   * 최근 브리핑 생성에 사용한 context 저장
   * 추후 mode 변경이나 재브리핑 확장 시 사용할 수 있다.
   */
  let lastContext = null;

  /**
   * CDA 전역 상태를 안전하게 가져오는 함수
   *
   * window.CDA_STATE가 아직 없을 수 있으므로 기본값을 반환한다.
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
   * 문자열을 짧게 정리하는 함수
   *
   * 브리핑에는 너무 긴 상품명/상세 설명을 전부 읽으면 오히려 불편하므로
   * 일정 길이 이상이면 잘라서 안내한다.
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
   * targetMap의 특정 role이 실제로 존재하는지 확인한다.
   *
   * 예:
   * targetMap.productTitle.id === "cda-product-title"
   *
   * targetMap에 id가 있고 실제 DOM에도 해당 id 요소가 있으면 true.
   */
  function hasTarget(targetMap, role) {
    if (!targetMap || !targetMap[role]) {
      return false;
    }

    const targetId = targetMap[role].id;

    if (!targetId) {
      return false;
    }

    return Boolean(document.getElementById(targetId));
  }

  /**
   * targetMap의 특정 role에 해당하는 요소의 텍스트를 가져온다.
   *
   * 예:
   * productTitle -> #cda-product-title의 textContent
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
   *
   * 값이 없으면 0으로 처리한다.
   */
  function getCount(summaryCounts, key) {
    if (!summaryCounts || typeof summaryCounts[key] !== "number") {
      return 0;
    }

    return summaryCounts[key];
  }

  /**
   * 브리핑 문장을 생성한다.
   *
   * context는 CDA_VIEW_MOUNTED 이벤트의 detail을 그대로 받는 것을 기준으로 한다.
   *
   * context 예시:
   * {
   *   rootId: "cda-root",
   *   mode: "product",
   *   targetMap: { productTitle, price, buyButton, detail },
   *   summaryCounts: { productTitle: 1, price: 1, buyButton: 2, detail: 1, noiseRemoved: 35 }
   * }
   */
  function buildBriefingText(context) {
    const state = getCDAState();

    const safeContext = context || {};
    const mode = safeContext.mode || state.mode || "product";
    const targetMap = safeContext.targetMap || state.targetMap || {};
    const summaryCounts = safeContext.summaryCounts || {};

    const sentences = [];

    /**
     * 1. 모드별 첫 문장
     *
     * 현재 프로젝트의 1차 구현 타깃은 이커머스 상품 상세 페이지이므로
     * product 모드를 기본값으로 처리한다.
     */
    if (mode === "product") {
      sentences.push("현재 페이지는 상품 상세 페이지 기준으로 재구성되었습니다.");
    } else if (mode === "article") {
      sentences.push("현재 페이지는 본문 중심 보기로 재구성되었습니다.");
    } else if (mode === "links") {
      sentences.push("현재 페이지는 링크 요약 보기로 재구성되었습니다.");
    } else {
      sentences.push("현재 페이지는 접근성 뷰로 재구성되었습니다.");
    }

    /**
     * 2. 실제로 찾은 핵심 영역 목록 생성
     */
    const foundRoles = [];

    if (hasTarget(targetMap, "productTitle")) {
      foundRoles.push("상품명");
    }

    if (hasTarget(targetMap, "price")) {
      foundRoles.push("가격");
    }

    if (hasTarget(targetMap, "buyButton")) {
      foundRoles.push("구매 버튼");
    }

    if (hasTarget(targetMap, "detail")) {
      foundRoles.push("상품 상세 정보");
    }

    if (foundRoles.length > 0) {
      sentences.push("접근성 뷰에는 " + foundRoles.join(", ") + " 영역이 우선 배치되어 있습니다.");
    } else {
      sentences.push("현재 페이지에서 핵심 상품 정보 영역을 충분히 찾지 못했습니다.");
    }

    /**
     * 3. 상품명과 가격은 사용자가 페이지를 빠르게 이해하는 데 중요하므로
     *    너무 길지 않게 일부만 브리핑에 포함한다.
     */
    const productTitleText = getTargetText(targetMap, "productTitle", 80);
    const priceText = getTargetText(targetMap, "price", 50);

    if (productTitleText) {
      sentences.push("감지된 상품명은 " + productTitleText + "입니다.");
    }

    if (priceText) {
      sentences.push("감지된 가격 정보는 " + priceText + "입니다.");
    }

    /**
     * 4. 노이즈 제거 수 또는 핵심 요소 수 안내
     *
     * summaryCounts는 정연진/홍세은 쪽에서 만들어 전달하는 값이다.
     * 값이 없더라도 코드가 죽지 않게 처리한다.
     */
    const noiseRemoved = getCount(summaryCounts, "noiseRemoved");
    const buyButtonCount = getCount(summaryCounts, "buyButton");

    if (noiseRemoved > 0) {
      sentences.push("광고, 추천, 배너 등 후순위 요소 " + noiseRemoved + "개가 제거 또는 후순위 처리되었습니다.");
    }

    if (buyButtonCount > 1) {
      sentences.push("구매 관련 버튼이 여러 개 감지되어 구매 버튼 그룹으로 묶었습니다.");
    }

    /**
     * 5. 핵심 단축키 안내
     */
    sentences.push(SHORTCUT_GUIDE);

    /**
     * 6. target이 일부 없는 경우 안내
     */
    const missingRoles = [];

    if (!hasTarget(targetMap, "productTitle")) {
      missingRoles.push("상품명");
    }

    if (!hasTarget(targetMap, "price")) {
      missingRoles.push("가격");
    }

    if (!hasTarget(targetMap, "buyButton")) {
      missingRoles.push("구매 버튼");
    }

    if (missingRoles.length > 0) {
      sentences.push("참고로 현재 페이지에서는 " + missingRoles.join(", ") + " 영역을 명확히 찾지 못했습니다.");
    }

    return sentences.join(" ");
  }

  /**
   * #cda-briefing 영역을 찾거나 없으면 생성한다.
   *
   * 원칙:
   * - 정연진 virtualDom.js가 #cda-briefing을 생성하는 것이 가장 좋다.
   * - 하지만 수요일 skeleton 테스트 단계에서는 없을 수도 있으므로
   *   임정윤 코드에서도 fallback으로 생성한다.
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

    /**
     * role="status", aria-live="polite"
     *
     * 브리핑 텍스트가 바뀌었을 때 보조기술이 자연스럽게 읽을 수 있도록 하는 접근성 속성.
     * assertive는 너무 강하게 끼어들 수 있으므로 polite를 기본으로 둔다.
     */
    briefingElement.setAttribute("role", "status");
    briefingElement.setAttribute("aria-live", "polite");
    briefingElement.setAttribute("aria-label", "페이지 브리핑");

    /**
     * JS로 focus를 줄 수 있게 tabindex="-1" 설정.
     * 일반 Tab 순서에는 들어가지 않지만 element.focus()는 가능하다.
     */
    briefingElement.setAttribute("tabindex", "-1");

    root.prepend(briefingElement);

    return briefingElement;
  }

  /**
   * 브리핑 텍스트를 접근성 뷰 안에 표시한다.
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
   * Web Speech API로 브리핑을 음성 출력한다.
   *
   * 중요한 점:
   * - speak 전에 cancel을 호출해서 이전 음성이 겹치지 않게 한다.
   * - lang은 한국어 ko-KR로 지정한다.
   */
  function speakBriefing(text, options) {
    const safeOptions = options || {};

    if (!text) {
      console.warn("[CDA][pageBriefing] 읽을 브리핑 텍스트가 없습니다.");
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

    utterance.onend = function () {
      console.log("[CDA][pageBriefing] 브리핑 음성 출력 완료");
    };

    utterance.onerror = function (event) {
      if (event.error === 'interrupted') return; // cancel()로 인한 정상 중단
      console.warn("[CDA][pageBriefing] 브리핑 음성 출력 오류:", event.error);
    };

    window.speechSynthesis.speak(utterance);

    return true;
  }

  /**
   * 브리핑 생성 + 화면 표시 + 음성 출력까지 한 번에 수행한다.
   */
  function runBriefing(context, options) {
    const state = getCDAState();

    lastContext = context || {};
    lastBriefingText = buildBriefingText(lastContext);

    state.lastBriefingText = lastBriefingText;

    renderBriefingText(lastBriefingText);

    const shouldSpeak = !options || options.speak !== false;

    if (shouldSpeak) {
      speakBriefing(lastBriefingText, options);
    }

    console.log("[CDA][pageBriefing] 브리핑 실행:", lastBriefingText);

    return lastBriefingText;
  }

  /**
   * Alt+R 또는 popup의 다시 듣기 버튼에서 호출할 함수.
   */
  function replayBriefing(options) {
    const state = getCDAState();

    const text = state.lastBriefingText || lastBriefingText;

    if (!text) {
      const fallbackText = "아직 재생할 브리핑이 없습니다. 접근성 뷰를 먼저 실행해 주세요.";
      renderBriefingText(fallbackText);
      speakBriefing(fallbackText, options);
      return fallbackText;
    }

    renderBriefingText(text);
    speakBriefing(text, options);

    console.log("[CDA][pageBriefing] 브리핑 다시 듣기 실행");

    return text;
  }

  /**
   * 접근성 뷰 종료 시 음성을 중단하는 함수.
   */
  function stopBriefing() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    console.log("[CDA][pageBriefing] 브리핑 음성 중단");
  }

  /**
   * 단축키 이동 실패, target 이동 성공 같은 짧은 상태 메시지를 출력하는 함수.
   *
   * shortcutHandler.js에서 사용할 수 있도록 전역 API로 노출한다.
   */
  function announceMessage(message, options) {
    if (!message) return false;

    const safeOptions = options || {};

    renderBriefingText(message);

    if (safeOptions.speak !== false) {
      speakBriefing(message, {
        rate: 1.0,
        lang: "ko-KR"
      });
    }

    return true;
  }

  /**
   * CDA_VIEW_MOUNTED 이벤트가 발생하면 자동으로 브리핑 실행.
   *
   * 정연진 virtualDom.js 또는 content.js에서 접근성 뷰를 만든 뒤
   * document.dispatchEvent(new CustomEvent("CDA_VIEW_MOUNTED", ...))를 호출해야 한다.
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

  document.addEventListener("CDA_VIEW_MOUNTED", handleViewMounted);

  /**
   * 전역 namespace 등록
   *
   * 번들러를 사용하지 않는 구조이므로 import/export 대신
   * window.CDAPageBriefing 형태로 함수들을 노출한다.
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

  console.log("[CDA][pageBriefing] 모듈 로드 완료");
})();