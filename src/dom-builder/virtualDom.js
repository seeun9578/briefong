/**
 * virtualDom.js — 전체화면 접근성 뷰 v6
 * 담당: 정연진
 *
 * 섹션마다 배경색 완전히 다름 + 읽어주기 버튼 전체 너비 대형
 */
(function () {
  'use strict';

  const ROLE_ID_MAP = {
    productTitle:   'cda-product-title',
    price:          'cda-price',
    buyButton:      'cda-buy-button-group',
    delivery:       'cda-delivery',
    optionSelector: 'cda-option-selector',
    review:         'cda-review',
    detail:         'cda-detail',
  };

  const ROLE_PRIORITY = {
    productTitle: 1, price: 2, buyButton: 3,
    delivery: 4, optionSelector: 5, review: 6, detail: 7,
  };

  // 섹션별 배경색 + 액센트 색 (스크롤마다 완전히 다른 느낌)
  const ROLE_META = {
    summary:        { label: '요약',     icon: '🛍️',  accent: '#94a3b8', bg: '#070b14', speakPrefix: '요약' },
    productTitle:   { label: '상품명',   icon: '🏷️',  accent: '#60a5fa', bg: '#071828', speakPrefix: '상품명' },
    price:          { label: '가격',     icon: '💰',  accent: '#fbbf24', bg: '#1a1000', speakPrefix: '가격' },
    buyButton:      { label: '구매 버튼', icon: '🛒',  accent: '#c084fc', bg: '#120820', speakPrefix: '구매 버튼' },
    delivery:       { label: '배송 정보', icon: '📦',  accent: '#22d3ee', bg: '#031518', speakPrefix: '배송 정보' },
    optionSelector: { label: '옵션 선택', icon: '🔧',  accent: '#818cf8', bg: '#090c28', speakPrefix: '옵션' },
    review:         { label: '리뷰',     icon: '⭐',  accent: '#34d399', bg: '#031410', speakPrefix: '리뷰' },
    detail:         { label: '상품 상세', icon: '📋',  accent: '#94a3b8', bg: '#0d1117', speakPrefix: '상품 상세' },
  };

  const INTERACTIVE_ROLES = new Set(['buyButton', 'optionSelector']);

  // 검색 결과 섹션용 색상 (상품 순서별)
  const SEARCH_COLORS = [
    { accent: '#60a5fa', bg: '#071828' },
    { accent: '#fbbf24', bg: '#1a1000' },
    { accent: '#c084fc', bg: '#120820' },
    { accent: '#22d3ee', bg: '#031518' },
    { accent: '#34d399', bg: '#031410' },
  ];

  const FONT_SIZES = [18, 20, 22, 24];
  let _fontSizeLevel    = 0;
  let _escHandler       = null;
  let _focusTrapHandler = null;
  let _observer         = null;
  let _lastSpokenRole   = null;
  let _canSpeak         = false;

  // ─── TTS ──────────────────────────────────────────────────────────────────
  function speak(text) {
    if (!text || !text.trim()) return;
    speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text.trim());
    utt.lang = 'ko-KR'; utt.rate = 1.0;
    speechSynthesis.speak(utt);
    const st = document.getElementById('cda-status-message');
    if (st) st.textContent = text.trim();
  }

  function cleanText(el, max) {
    if (!el) return '';
    const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    return max ? t.slice(0, max) : t;
  }

  // ─── 섹션별 구조화 TTS 안내 ────────────────────────────────────────────────
  // 단순 텍스트 덤프가 아닌, 사용자가 지금 무엇을 들었고 무엇을 할 수 있는지 알려줌
  function buildSectionAnnouncement(role, rawText, feat) {
    feat = feat || {};
    switch (role) {
      case 'productTitle':
        return '상품명 섹션입니다. ' + rawText.slice(0, 80) + '. ' +
               '스크롤하면 가격 정보가 나옵니다. 스페이스를 누르고 명령할 수 있습니다.';

      case 'price': {
        var s = '가격 섹션입니다. ';
        if (feat._outOfStock) {
          s += '현재 품절입니다. 구매가 불가합니다.';
          return s;
        }
        if (feat._discountRate) s += feat._discountRate + '퍼센트 할인 중. ';
        if (feat._originalPrice) s += '정가 ' + feat._originalPrice + ', ';
        s += feat._priceText || rawText.slice(0, 40);
        s += '. 담아줘 라고 말하면 장바구니에 담습니다.';
        return s;
      }

      case 'delivery': {
        var s = '배송 섹션입니다. ';
        if (feat._rocketDelivery) s += '로켓배송 가능. ';
        if (feat._deliveryDate)   s += feat._deliveryDate + ' 도착 예정. ';
        if (feat._freeDelivery)   s += '무료 배송. ';
        if (!feat._rocketDelivery && !feat._deliveryDate && !feat._freeDelivery) {
          s += rawText.slice(0, 60) + '. ';
        }
        return s;
      }

      case 'review': {
        var s = '리뷰 섹션입니다. ';
        if (feat._rating)       s += '5점 만점에 ' + feat._rating + '점. ';
        if (feat._reviewCount)  s += '리뷰 ' + feat._reviewCount.toLocaleString() + '개. ';
        if (!feat._rating && !feat._reviewCount) s += rawText.slice(0, 60) + '. ';
        s += '리뷰 분석해줘 라고 말하면 AI가 후기를 요약합니다.';
        return s;
      }

      case 'buyButton':
        return '구매 버튼 섹션입니다. ' +
               '담아줘 라고 말하면 장바구니에 담습니다. ' +
               '지금 사 라고 말하면 바로 구매합니다.';

      case 'optionSelector':
        return '옵션 선택 섹션입니다. 색상, 사이즈, 수량 등을 선택할 수 있습니다. ' +
               '직접 선택하거나 옵션 선택 이라고 말씀해주세요.';

      case 'detail':
        return '상품 상세 섹션입니다. ' + rawText.slice(0, 100) +
               (rawText.length > 100 ? '... 이하 생략.' : '.');

      case 'summary':
        return rawText; // 요약은 미리 완성된 문장 사용

      default:
        return (ROLE_META[role] ? ROLE_META[role].speakPrefix : role) + ': ' + rawText.slice(0, 150);
    }
  }

  // ─── 전체 요약 섹션 빌드 (오버레이 첫 번째 섹션) ──────────────────────────
  // 상품명 + 가격 + 배송 + 리뷰를 한 번에 음성으로 안내
  function buildSummarySection(filtered, totalSections) {
    var titleNode    = filtered.find(function(n) { return n.role === 'productTitle'; });
    var priceNode    = filtered.find(function(n) { return n.role === 'price'; });
    var deliveryNode = filtered.find(function(n) { return n.role === 'delivery'; });
    var reviewNode   = filtered.find(function(n) { return n.role === 'review'; });

    var titleText = titleNode ? cleanText(titleNode.features._node, 80) : '상품명 없음';
    var pf        = priceNode    ? priceNode.features    : {};
    var df        = deliveryNode ? deliveryNode.features : {};
    var rf        = reviewNode   ? reviewNode.features   : {};

    // 요약 TTS 구성
    var tts = titleText + '. ';
    if (pf._outOfStock)   tts += '현재 품절입니다. ';
    else if (pf._priceText) {
      if (pf._discountRate) tts += pf._discountRate + '% 할인 중. ';
      tts += '가격 ' + pf._priceText + '. ';
    }
    if (df._rocketDelivery) tts += '로켓배송. ';
    if (df._deliveryDate)   tts += df._deliveryDate + ' 도착 예정. ';
    if (rf._rating)         tts += '5점 만점에 ' + rf._rating + '점';
    if (rf._reviewCount)    tts += ', 리뷰 ' + rf._reviewCount.toLocaleString() + '개';
    if (rf._rating || rf._reviewCount) tts += '. ';
    tts += '스페이스를 누르고 말씀하거나 스크롤해서 각 섹션을 탐색하세요.';

    // 섹션 DOM
    const sec = document.createElement('section');
    sec.id = 'cda-section-summary';
    sec.className = 'cda-section';
    sec.setAttribute('data-role', 'summary');
    sec.style.background = '#070b14';
    sec.setAttribute('aria-label', '상품 전체 요약');
    sec._cdaSummaryTTS = tts;

    const inner = document.createElement('div');
    inner.className = 'cda-section-inner';
    inner.style.gap = '14px';

    // 아이콘
    const icon = document.createElement('div');
    icon.className = 'cda-role-icon';
    icon.style.color = '#94a3b8';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '🛍️';
    inner.appendChild(icon);

    // 레이블
    const lbl = document.createElement('div');
    lbl.className = 'cda-role-label';
    lbl.style.cssText = 'color:#94a3b8;border-color:#94a3b8;';
    lbl.textContent = '상품 요약';
    inner.appendChild(lbl);

    // 상품명
    const nameEl = document.createElement('div');
    nameEl.className = 'cda-content-text';
    nameEl.style.fontSize = 'clamp(20px,3.5vw,30px)';
    nameEl.textContent = titleText;
    inner.appendChild(nameEl);

    // 핵심 정보 칩
    const chips = document.createElement('div');
    chips.setAttribute('aria-hidden', 'true');
    chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-bottom:16px;';

    function chip(label, color) {
      const el = document.createElement('span');
      el.style.cssText =
        'padding:8px 18px;border-radius:24px;font-size:15px;font-weight:600;' +
        'border:1.5px solid ' + color + ';color:' + color + ';background:' + color + '18;';
      el.textContent = label;
      return el;
    }

    if (pf._outOfStock) {
      chips.appendChild(chip('품절', '#ef4444'));
    } else if (pf._priceText) {
      const priceLabel = (pf._discountRate ? pf._discountRate + '% ↓ ' : '') + pf._priceText;
      chips.appendChild(chip('💰 ' + priceLabel, '#fbbf24'));
    }
    if (df._rocketDelivery || df._deliveryDate) {
      const dLabel = (df._rocketDelivery ? '🚀 로켓' : '📦') + (df._deliveryDate ? ' ' + df._deliveryDate : '');
      chips.appendChild(chip(dLabel, '#22d3ee'));
    }
    if (rf._rating) {
      const rLabel = '⭐ ' + rf._rating + '점' + (rf._reviewCount ? ' (' + rf._reviewCount.toLocaleString() + '개)' : '');
      chips.appendChild(chip(rLabel, '#34d399'));
    }
    if (chips.children.length) inner.appendChild(chips);

    // 읽어주기 버튼
    const speakBtn = document.createElement('button');
    speakBtn.className = 'cda-speak-btn';
    speakBtn.style.cssText = 'color:#94a3b8;border-color:rgba(148,163,184,0.5);';
    speakBtn.innerHTML = '🔊&nbsp; 전체 요약 듣기';
    speakBtn.setAttribute('aria-label', '상품 전체 요약 읽어주기');
    speakBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      speak(tts);
    });
    inner.appendChild(speakBtn);

    sec.appendChild(inner);

    const hint = document.createElement('div');
    hint.className = 'cda-scroll-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = '↓  스크롤하면 상세 정보';
    sec.appendChild(hint);

    const counter = document.createElement('div');
    counter.className = 'cda-counter';
    counter.setAttribute('aria-hidden', 'true');
    counter.textContent = '요약 / ' + (totalSections + 1);
    sec.appendChild(counter);

    return { section: sec, tts: tts };
  }

  // ─── 역할별 최적 표시 텍스트 추출 ─────────────────────────────────────────
  function extractSectionDisplayText(role, originalNode, features) {
    var feat = features || {};

    if (role === 'price') {
      // 구조화 데이터 우선 사용
      if (feat._priceText) {
        var lines = [];
        if (feat._discountRate) lines.push(feat._discountRate + '% 할인');
        if (feat._originalPrice) lines.push('정가 ' + feat._originalPrice);
        lines.push(feat._priceText);
        return lines.join('\n');
      }
      // 가격 관련 요소 직접 탐색
      var priceEl = originalNode.querySelector &&
        (originalNode.querySelector('[class*="sale-price"]') ||
         originalNode.querySelector('[class*="price-value"]') ||
         originalNode.querySelector('[class*="finalPrice"]') ||
         originalNode.querySelector('strong'));
      return cleanText(priceEl || originalNode, 60);
    }

    if (role === 'productTitle') {
      var titleEl = (originalNode.tagName === 'H1') ? originalNode :
        (originalNode.querySelector &&
          (originalNode.querySelector('h1') ||
           originalNode.querySelector('[class*="title"]') ||
           originalNode.querySelector('[class*="name"]')));
      return cleanText(titleEl || originalNode, 120);
    }

    if (role === 'delivery') {
      var nText = cleanText(originalNode, 300);
      var parts = [];
      if (feat._rocketDelivery) parts.push('🚀 로켓배송');
      if (feat._freeDelivery)   parts.push('무료 배송');
      // 도착 예정일 — features에 있으면 사용, 없으면 노드 텍스트에서 추출
      if (feat._deliveryDate) {
        parts.push('📅 ' + feat._deliveryDate + ' 도착 예정');
      } else {
        var dateM = nText.match(/((?:오늘|내일|모레)[^\n]*도착[^\n]*)/);
        if (dateM) parts.push('📅 ' + dateM[1].trim());
      }
      // 주문 마감 시간
      var cutoffM = nText.match(/([0-9]+\s*시간\s*[0-9]*\s*분?\s*내\s*주문\s*시)/);
      if (cutoffM) parts.push('⏰ ' + cutoffM[1].trim());
      if (parts.length) return parts.join('\n');
      return nText.slice(0, 150);
    }

    if (role === 'review') {
      var rParts = [];
      if (feat._rating)      rParts.push('⭐ ' + feat._rating + '점');
      if (feat._reviewCount) rParts.push(feat._reviewCount.toLocaleString() + '개 리뷰');
      if (rParts.length) return rParts.join('  ');
      return cleanText(originalNode, 60);
    }

    if (role === 'detail') return cleanText(originalNode, 500);
    return cleanText(originalNode, 300);
  }

  // ─── 상품 상세 AI 요약 요청 ────────────────────────────────────────────────
  function requestDetailAISummary(section, rawText) {
    if (section._cdaAISummary) {
      speak(section._cdaAISummary);
      return;
    }
    speak('상품 상세 정보를 AI가 요약합니다. 잠시만 기다려주세요.');

    chrome.storage.local.get(['cdaApiKey'], function(result) {
      var finalText;
      if (!result.cdaApiKey) {
        finalText = '상품 상세 섹션입니다. ' + rawText.slice(0, 100) + (rawText.length > 100 ? '. 이하 생략.' : '.');
        section._cdaAISummary = finalText;
        speak(finalText);
        return;
      }

      var prompt =
        '다음 상품 상세 설명을 시각장애인에게 음성으로 읽기 좋게 3문장으로 요약해주세요. ' +
        '핵심 특징, 소재, 성능 위주로 간단명료하게. 다른 말은 절대 하지 마세요.\n\n' +
        rawText.slice(0, 800);

      chrome.runtime.sendMessage(
        { type: 'CDA_BATCH_REVIEW', directPrompt: prompt },
        function(response) {
          if (response && response.success) {
            finalText = 'AI가 요약한 상품 정보입니다. ' + response.summary;
            // 섹션 텍스트 업데이트
            var textEl = section.querySelector('.cda-content-text');
            if (textEl) {
              textEl.textContent = (response.summary || '').slice(0, 400);
              textEl.style.color = '#f1f5f9';
              textEl.style.fontSize = '';
            }
          } else {
            finalText = '상품 상세 섹션입니다. ' + rawText.slice(0, 80) + (rawText.length > 80 ? '...' : '');
          }
          section._cdaAISummary = finalText;
          speak(finalText);
        }
      );
    });
  }

  // ─── CSS ──────────────────────────────────────────────────────────────────
  function injectStyles() {
    if (document.getElementById('cda-styles')) return;
    const s = document.createElement('style');
    s.id = 'cda-styles';
    s.textContent = `
      #cda-root {
        position: fixed !important;
        inset: 0;
        z-index: 999999;
        overflow-y: scroll;
        overflow-x: hidden;
        scroll-snap-type: y mandatory;
        scroll-behavior: smooth;
        font-family: 'Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',sans-serif;
        background: #070b14;
        box-sizing: border-box;
      }
      #cda-root.cda-fs-1 { font-size: 20px; }
      #cda-root.cda-fs-2 { font-size: 22px; }
      #cda-root.cda-fs-3 { font-size: 24px; }

      /* ── 툴바 ──────────────────────────────────────── */
      #cda-root .cda-toolbar {
        position: sticky; top: 0;
        height: 52px;
        background: rgba(7,11,20,0.97);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border-bottom: 1px solid rgba(255,255,255,0.08);
        z-index: 100;
        display: flex; align-items: center;
        justify-content: space-between;
        padding: 0 20px; gap: 8px;
        flex-shrink: 0;
      }
      #cda-root .cda-brand {
        display: flex; align-items: center; gap: 10px; flex-shrink: 0;
      }
      #cda-root .cda-brand-icon {
        width: 30px; height: 30px;
        background: linear-gradient(135deg,#3b82f6,#6366f1);
        border-radius: 8px;
        display: flex; align-items: center; justify-content: center;
        font-size: 15px;
      }
      #cda-root .cda-brand-name { font-size: 12px; font-weight: 800; color: #f1f5f9; letter-spacing: 0.04em; }
      #cda-root .cda-brand-sub  { font-size: 10px; color: rgba(241,245,249,0.4); }
      #cda-root .cda-toolbar-right { display: flex; align-items: center; gap: 5px; }
      #cda-root .cda-btn {
        min-height: 34px; min-width: 34px;
        padding: 4px 11px;
        border: 1px solid rgba(255,255,255,0.15);
        border-radius: 8px;
        font-size: 12px; font-weight: 600;
        cursor: pointer; font-family: inherit;
        white-space: nowrap;
        display: inline-flex; align-items: center; gap: 4px;
        background: rgba(255,255,255,0.06);
        color: rgba(241,245,249,0.85);
        transition: background 0.12s;
      }
      #cda-root .cda-btn:hover { background: rgba(255,255,255,0.14); }
      #cda-root .cda-btn:focus-visible { outline: 2px solid #60a5fa; outline-offset: 2px; }
      #cda-root .cda-btn-close { background: rgba(241,245,249,0.92); color: #0f172a; border-color: transparent; font-weight: 700; }
      #cda-root .cda-btn-close:hover { background: #fff; }
      #cda-root .cda-btn-voice   { background: rgba(37,99,235,0.75); border-color: rgba(96,165,250,0.5); color: #fff; }
      #cda-root .cda-btn-search { background: rgba(16,185,129,0.2); border-color: rgba(52,211,153,0.5); color: #34d399; }
      #cda-root .cda-font-label { color: rgba(241,245,249,0.4); font-size: 11px; min-width: 30px; text-align: center; }

      /* ── 섹션 — 배경색이 역할마다 다름 ─────────────── */
      #cda-root .cda-section {
        min-height: calc(100vh - 52px);
        scroll-snap-align: start;
        display: flex; flex-direction: column;
        align-items: center; justify-content: center;
        padding: 40px 32px 80px;
        box-sizing: border-box;
        position: relative;
        overflow: hidden;
        /* 기본 배경 — 역할별로 data-role로 덮어씀 */
        background: #070b14;
        transition: background 0.3s;
      }
      /* 역할별 배경색 */
      #cda-root .cda-section[data-role="productTitle"]   { background: #071828; }
      #cda-root .cda-section[data-role="price"]          { background: #1a1000; }
      #cda-root .cda-section[data-role="buyButton"]      { background: #120820; }
      #cda-root .cda-section[data-role="delivery"]       { background: #031518; }
      #cda-root .cda-section[data-role="optionSelector"] { background: #090c28; }
      #cda-root .cda-section[data-role="review"]         { background: #031410; }
      #cda-root .cda-section[data-role="detail"]         { background: #0d1117; }

      /* 역할 색 좌측 바 */
      #cda-root .cda-section::after {
        content: '';
        position: absolute; left: 0; top: 0; bottom: 0;
        width: 5px;
      }
      #cda-root .cda-section[data-role="productTitle"]::after   { background: #60a5fa; }
      #cda-root .cda-section[data-role="price"]::after          { background: #fbbf24; }
      #cda-root .cda-section[data-role="buyButton"]::after      { background: #c084fc; }
      #cda-root .cda-section[data-role="delivery"]::after       { background: #22d3ee; }
      #cda-root .cda-section[data-role="optionSelector"]::after { background: #818cf8; }
      #cda-root .cda-section[data-role="review"]::after         { background: #34d399; }
      #cda-root .cda-section[data-role="detail"]::after         { background: #94a3b8; }

      /* 섹션 내부 컨텐츠 */
      #cda-root .cda-section-inner {
        max-width: 700px; width: 100%;
        display: flex; flex-direction: column;
        align-items: center; text-align: center;
        gap: 0;
        position: relative; z-index: 1;
      }

      /* 아이콘 */
      #cda-root .cda-role-icon {
        font-size: 72px; line-height: 1;
        margin-bottom: 14px;
        filter: drop-shadow(0 0 20px currentColor);
      }

      /* 역할 레이블 칩 */
      #cda-root .cda-role-label {
        display: inline-block;
        font-size: 11px; font-weight: 800;
        letter-spacing: 0.16em; text-transform: uppercase;
        padding: 5px 16px; border-radius: 20px;
        border: 1.5px solid currentColor;
        margin-bottom: 24px;
        opacity: 0.9;
      }

      /* 메인 콘텐츠 텍스트 */
      #cda-root .cda-content-text {
        font-size: clamp(22px, 4vw, 38px);
        font-weight: 700;
        line-height: 1.5;
        color: #f1f5f9;
        word-break: keep-all;
        margin-bottom: 36px;
        max-height: 45vh;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: rgba(255,255,255,0.2) transparent;
      }

      /* 가격 섹션 — 숫자 특대형 */
      #cda-root .cda-section[data-role="price"] .cda-content-text {
        font-size: clamp(48px, 10vw, 88px);
        font-weight: 900;
        color: #fbbf24;
        text-shadow: 0 0 60px rgba(251,191,36,0.3);
        letter-spacing: -0.02em;
        margin-bottom: 36px;
      }

      /* ── 읽어주기 버튼 — 전체 너비 대형 ───────────── */
      #cda-root .cda-speak-btn {
        width: 100%;
        max-width: 560px;
        min-height: 68px;
        border-radius: 16px;
        border: 2px solid currentColor;
        background: rgba(255,255,255,0.07);
        font-size: 20px; font-weight: 700;
        cursor: pointer; font-family: inherit;
        display: flex; align-items: center;
        justify-content: center; gap: 10px;
        transition: background 0.15s, transform 0.1s;
        letter-spacing: 0.02em;
        margin-bottom: 16px;
      }
      #cda-root .cda-speak-btn:hover {
        background: rgba(255,255,255,0.15);
        transform: translateY(-1px);
      }
      #cda-root .cda-speak-btn:active { transform: translateY(0); }
      #cda-root .cda-speak-btn:focus-visible { outline: 3px solid #60a5fa; outline-offset: 3px; }

      /* 구매 버튼 섹션의 인터랙티브 clone */
      #cda-root .cda-clone-wrap {
        width: 100%; max-width: 560px; margin-bottom: 24px;
      }
      #cda-root .cda-section[data-role="buyButton"] .cda-clone-wrap button,
      #cda-root .cda-section[data-role="buyButton"] .cda-clone-wrap a {
        width: 100% !important; min-height: 68px !important;
        font-size: 20px !important; font-weight: 800 !important;
        border-radius: 16px !important; padding: 0 32px !important;
        display: flex !important; align-items: center !important; justify-content: center !important;
        box-sizing: border-box !important;
        background: rgba(192,132,252,0.2) !important;
        color: #e9d5ff !important;
        border: 2px solid rgba(192,132,252,0.55) !important;
        cursor: pointer !important;
        font-family: inherit !important;
        transition: background 0.15s !important;
        margin-bottom: 12px !important;
      }
      #cda-root .cda-section[data-role="buyButton"] .cda-clone-wrap button:hover,
      #cda-root .cda-section[data-role="buyButton"] .cda-clone-wrap a:hover {
        background: rgba(192,132,252,0.35) !important;
      }

      /* 옵션 select */
      #cda-root .cda-section[data-role="optionSelector"] .cda-clone-wrap select {
        width: 100% !important; min-height: 56px !important;
        font-size: 16px !important;
        background: rgba(15,20,40,0.9) !important;
        color: #e0e7ff !important;
        border: 2px solid rgba(129,140,248,0.6) !important;
        border-radius: 14px !important; padding: 12px 16px !important;
        font-family: inherit !important; margin-bottom: 24px !important;
      }

      /* 섹션 번호 */
      #cda-root .cda-counter {
        position: absolute; bottom: 20px; right: 24px;
        font-size: 11px; font-weight: 600;
        color: rgba(255,255,255,0.18); letter-spacing: 0.08em;
      }

      /* 스크롤 힌트 */
      #cda-root .cda-scroll-hint {
        position: absolute; bottom: 20px; left: 50%;
        transform: translateX(-50%);
        font-size: 12px; color: rgba(255,255,255,0.28);
        letter-spacing: 0.06em; white-space: nowrap;
        animation: cda-float 2.2s ease-in-out infinite;
      }
      @keyframes cda-float {
        0%,100% { transform: translateX(-50%) translateY(0); }
        50%      { transform: translateX(-50%) translateY(7px); }
      }

      /* 숨겨진 aria 영역 */
      #cda-root .cda-aria-hidden {
        position: absolute; width: 1px; height: 1px;
        overflow: hidden; clip: rect(0,0,0,0);
        white-space: nowrap; pointer-events: none;
      }
      /* 스크린리더 전용 — 시각적으로는 숨김, 스크린리더에는 노출 */
      #cda-root .cda-sr-only {
        position: absolute; width: 1px; height: 1px;
        overflow: hidden; clip: rect(0,0,0,0);
        white-space: nowrap;
        border: 0; padding: 0; margin: -1px;
      }

      /* 포커스 */
      #cda-root *:focus-visible {
        outline: 2px solid #60a5fa !important;
        outline-offset: 3px !important; border-radius: 4px;
      }

      /* ── 우측 도트 네비게이션 ───────────────────────── */
      #cda-dots {
        position: fixed; right: 14px; top: 50%;
        transform: translateY(-50%);
        z-index: 1000002;
        display: flex; flex-direction: column; gap: 8px; align-items: center;
      }
      .cda-dot {
        width: 8px; height: 8px; border-radius: 50%;
        border: 1.5px solid rgba(255,255,255,0.35);
        background: transparent;
        cursor: pointer; padding: 0;
        transition: all 0.2s;
      }
      .cda-dot:hover { border-color: rgba(255,255,255,0.8); transform: scale(1.3); }
      .cda-dot-active { background: #fff; border-color: #fff; transform: scale(1.8); }
      .cda-dot:focus-visible { outline: 2px solid #60a5fa; outline-offset: 3px; }

      /* 고대비 모드 */
      #cda-root.cda-high-contrast .cda-section { background: #000 !important; }
      #cda-root.cda-high-contrast .cda-content-text { color: #fff !important; text-shadow: none !important; }
      #cda-root.cda-high-contrast .cda-section[data-role="price"] .cda-content-text { color: #ffd700 !important; }
      #cda-root.cda-high-contrast *:focus-visible { outline: 3px solid #ffff00 !important; }

      @media (forced-colors: active) {
        #cda-root .cda-section { background: Canvas !important; color: CanvasText !important; forced-color-adjust: none; }
        #cda-root .cda-toolbar { background: ButtonFace !important; border-color: ButtonText !important; forced-color-adjust: none; }
      }
    `;
    document.head.appendChild(s);
  }

  // ─── 클릭 릴레이 ──────────────────────────────────────────────────────────
  function attachClickRelay(clone, originalNode) {
    if (!originalNode) return;
    clone.querySelectorAll('a,button').forEach((el, i) => {
      const orig = originalNode.querySelectorAll('a,button')[i];
      if (orig) el.addEventListener('click', e => { e.preventDefault(); orig.click(); });
    });
    if (clone.matches && clone.matches('a,button')) {
      clone.addEventListener('click', e => { e.preventDefault(); originalNode.click(); });
    }
  }

  // ─── 포커스 트랩 & ESC ────────────────────────────────────────────────────
  function createFocusTrapHandler(root) {
    return function (e) {
      if (e.key !== 'Tab') return;
      const f = Array.from(root.querySelectorAll(
        'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])'
      )).filter(el => el.offsetParent !== null);
      if (!f.length) return;
      if (e.shiftKey) { if (document.activeElement === f[0]) { e.preventDefault(); f[f.length-1].focus(); } }
      else            { if (document.activeElement === f[f.length-1]) { e.preventDefault(); f[0].focus(); } }
    };
  }

  function createEscHandler() {
    return e => {
      if (e.key === 'Escape') {
        unmountAccessibilityView();
        if (window.CDATabIndex) window.CDATabIndex.restoreOriginalPageFocus();
      }
    };
  }

  // ─── 글자 크기 ────────────────────────────────────────────────────────────
  function applyFontSize(root, level, announce) {
    root.classList.remove('cda-fs-1','cda-fs-2','cda-fs-3');
    if (level > 0) root.classList.add('cda-fs-' + level);
    const lbl = document.getElementById('cda-font-label');
    if (lbl) lbl.textContent = FONT_SIZES[level] + 'px';
    if (announce) speak('글자 크기 ' + FONT_SIZES[level] + '픽셀');
    try { chrome.storage.local.set({ cdaFontSizeLevel: level }); } catch(e) {}
  }

  // ─── 툴바 ─────────────────────────────────────────────────────────────────
  function buildToolbar(root) {
    const bar = document.createElement('div');
    bar.className = 'cda-toolbar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '접근성 뷰 도구 모음');
    bar.innerHTML =
      '<div class="cda-brand">' +
        '<div class="cda-brand-icon" aria-hidden="true">♿</div>' +
        '<div>' +
          '<div class="cda-brand-name">Cognitive DOM Assist</div>' +
          '<div class="cda-brand-sub">시각장애인 쇼핑 보조</div>' +
        '</div>' +
      '</div>';

    const right = document.createElement('div');
    right.className = 'cda-toolbar-right';

    const mk = (label, text, cls, onClick) => {
      const b = document.createElement('button');
      b.className = 'cda-btn' + (cls ? ' ' + cls : '');
      b.textContent = text;
      b.setAttribute('aria-label', label);
      b.addEventListener('click', onClick);
      return b;
    };

    const fdec = mk('글자 크기 줄이기', 'A−', '', () => {
      _fontSizeLevel = Math.max(0, _fontSizeLevel - 1);
      applyFontSize(root, _fontSizeLevel, true);
    });
    const flbl = document.createElement('span');
    flbl.id = 'cda-font-label';
    flbl.className = 'cda-font-label';
    flbl.setAttribute('aria-live', 'polite');
    flbl.textContent = FONT_SIZES[_fontSizeLevel] + 'px';

    const finc = mk('글자 크기 키우기', 'A+', '', () => {
      _fontSizeLevel = Math.min(3, _fontSizeLevel + 1);
      applyFontSize(root, _fontSizeLevel, true);
    });

    const cont = mk('고대비 모드 켜기/끄기', '◑', '', () => {
      const on = root.classList.toggle('cda-high-contrast');
      cont.setAttribute('aria-pressed', String(on));
      speak(on ? '고대비 모드 켜짐' : '고대비 모드 꺼짐');
      try { chrome.storage.local.set({ cdaHighContrast: on }); } catch(e) {}
    });
    cont.setAttribute('aria-pressed', 'false');

    const voice = document.createElement('button');
    voice.id = 'cda-voice-btn';
    voice.className = 'cda-btn cda-btn-voice';
    voice.textContent = '🎤 음성';
    voice.setAttribute('aria-label', '음성 명령 시작 (스페이스바)');
    voice.addEventListener('click', () => {
      if (window.CDAVoiceCommands) window.CDAVoiceCommands.start();
    });

    const search = mk('상품 검색', '🔍 검색', 'cda-btn-search', () => {
      speak('검색할 상품을 말씀해주세요.');
      setTimeout(() => { if (window.CDAVoiceCommands) window.CDAVoiceCommands.start(); }, 800);
    });

    const close = mk('접근성 뷰 닫기 (ESC)', '✕ 닫기', 'cda-btn-close', () => {
      unmountAccessibilityView();
      if (window.CDATabIndex) window.CDATabIndex.restoreOriginalPageFocus();
    });
    close.id = 'cda-close-btn';

    right.append(fdec, flbl, finc, cont, voice, search, close);
    bar.appendChild(right);
    return bar;
  }

  // ─── 리뷰 카테고리 만족도 추출 (쿠팡 DOM) ───────────────────────────────────
  function extractReviewCategories() {
    var cats = [];
    var selectors = [
      '.sdp-review__tag-feedback__item',
      '[class*="tag-feedback"] li',
      '[class*="tag-feedback"] > *',
      '[class*="review-keyword"] li',
      '[class*="review-keyword"] > *',
    ];
    for (var s = 0; s < selectors.length; s++) {
      try {
        var items = document.querySelectorAll(selectors[s]);
        if (!items.length) continue;
        for (var i = 0; i < items.length; i++) {
          var txt = (items[i].innerText || items[i].textContent || '').trim();
          var m = txt.match(/^(.+?)[\s\n]+(\d+)%/);
          if (!m) {
            var pEl = items[i].querySelector('[class*="percent"], [class*="rate"], em, strong');
            var lEl = items[i].querySelector('[class*="content"], [class*="label"], span') || items[i];
            if (pEl && lEl) {
              var p2 = parseInt((pEl.textContent || '').replace('%', '').trim());
              var l2 = (lEl.textContent || '').replace(pEl.textContent || '', '').trim();
              if (p2 && l2) m = [null, l2, p2];
            }
          }
          if (m && m[1] && m[2]) {
            var label = String(m[1]).trim().replace(/이\s*좋아요$|이\s*아쉬워요$/,'').replace(/이$/, '').trim();
            var pct = parseInt(m[2]);
            if (label && pct > 0 && pct <= 100) cats.push({ label: label, pct: pct });
          }
        }
        if (cats.length) break;
      } catch(e) {}
    }
    return cats.slice(0, 6);
  }

  // ─── 만족도 통계 추출 (좋아요 수 / 만족 수 — 별도로 추출해 합산 방지) ──────
  function extractSatisfactionStats() {
    var result = { likes: 0, satisfied: 0, satisfiedLabel: '' };
    var root = document.querySelector(
      '.sdp-review__average, [class*="review-summary"], [class*="review-average"]'
    );
    if (!root) return result;
    var txt = (root.innerText || root.textContent || '').replace(/\s+/g, ' ');
    // "267명이 좋아요를 남겼어요" — 좋아요 수
    var likeM = txt.match(/(\d[\d,]*)\s*명[이]?\s*좋아요/);
    if (likeM) result.likes = parseInt(likeM[1].replace(/,/g, ''));
    // "200명 이상이 만족" — 만족 수 (좋아요와 완전히 별도 추출)
    var satM = txt.match(/(\d[\d,]*)\s*(명\s*이상)[이]?\s*만족/);
    if (satM) {
      result.satisfied = parseInt(satM[1].replace(/,/g, ''));
      result.satisfiedLabel = satM[1].replace(/,/g, '') + '명 이상';
    } else {
      var satM2 = txt.match(/(\d[\d,]*)\s*명[이]?\s*만족/);
      if (satM2) result.satisfied = parseInt(satM2[1].replace(/,/g, ''));
    }
    return result;
  }

  // ─── 리뷰 섹션 시각 카드 빌드 ───────────────────────────────────────────────
  function buildRichReviewContent(inner, features, accent) {
    var feat = features || {};
    var rating = parseFloat(feat._rating) || 0;

    // 1. 별 시각화
    if (rating > 0) {
      var starEl = document.createElement('div');
      starEl.setAttribute('aria-hidden', 'true');
      starEl.style.cssText = 'font-size:48px;letter-spacing:4px;margin-bottom:4px;color:#fbbf24;';
      var full = Math.floor(rating);
      var half = (rating - full) >= 0.3;
      starEl.textContent = '★'.repeat(full) + (half ? '⯨' : '') + '☆'.repeat(5 - full - (half ? 1 : 0));
      inner.appendChild(starEl);
    }

    // 2. "5점 만점에 X점" — 대형 표시
    if (feat._rating) {
      var scoreLabel = document.createElement('div');
      scoreLabel.setAttribute('aria-hidden', 'true');
      scoreLabel.style.cssText = 'font-size:clamp(28px,5vw,52px);font-weight:900;color:#fbbf24;margin-bottom:6px;';
      scoreLabel.textContent = '5점 만점에 ' + feat._rating + '점';
      inner.appendChild(scoreLabel);
    }

    // 3. 리뷰 수 (별도 줄 — 숫자 합산 방지)
    if (feat._reviewCount) {
      var rc = feat._reviewCount;
      var rcNum = typeof rc === 'number' ? rc : parseInt(String(rc).replace(/[^0-9]/g, ''));
      if (!isNaN(rcNum) && rcNum > 0) {
        var countEl = document.createElement('div');
        countEl.setAttribute('aria-hidden', 'true');
        countEl.style.cssText = 'font-size:18px;color:#94a3b8;margin-bottom:20px;';
        countEl.textContent = rcNum.toLocaleString() + '명이 리뷰를 남겼습니다';
        inner.appendChild(countEl);
      }
    }

    // 4. 좋아요 / 만족 수 — 각각 별도 카드로 분리 (숫자 절대 합산 금지)
    var sat = extractSatisfactionStats();
    if (sat.likes || sat.satisfied) {
      var statRow = document.createElement('div');
      statRow.setAttribute('aria-hidden', 'true');
      statRow.style.cssText = 'display:flex;gap:12px;margin-bottom:20px;flex-wrap:wrap;justify-content:center;';

      if (sat.likes) {
        var likeCard = document.createElement('div');
        likeCard.style.cssText =
          'background:rgba(52,211,153,0.12);border:1.5px solid rgba(52,211,153,0.5);' +
          'border-radius:14px;padding:14px 20px;text-align:center;min-width:110px;';
        var likeNum = document.createElement('div');
        likeNum.style.cssText = 'font-size:30px;font-weight:900;color:#34d399;';
        likeNum.textContent = sat.likes.toLocaleString();
        var likeLabel = document.createElement('div');
        likeLabel.style.cssText = 'font-size:13px;color:#94a3b8;margin-top:3px;';
        likeLabel.textContent = '명 좋아요';
        likeCard.appendChild(likeNum); likeCard.appendChild(likeLabel);
        statRow.appendChild(likeCard);
      }

      if (sat.satisfied) {
        var satCard = document.createElement('div');
        satCard.style.cssText =
          'background:rgba(251,191,36,0.12);border:1.5px solid rgba(251,191,36,0.5);' +
          'border-radius:14px;padding:14px 20px;text-align:center;min-width:110px;';
        var satNum = document.createElement('div');
        satNum.style.cssText = 'font-size:30px;font-weight:900;color:#fbbf24;';
        satNum.textContent = sat.satisfiedLabel || sat.satisfied.toLocaleString() + '명';
        var satLabel = document.createElement('div');
        satLabel.style.cssText = 'font-size:13px;color:#94a3b8;margin-top:3px;';
        satLabel.textContent = sat.satisfiedLabel ? '이상 만족' : '명 만족';
        satCard.appendChild(satNum); satCard.appendChild(satLabel);
        statRow.appendChild(satCard);
      }

      inner.appendChild(statRow);
    }

    // 5. 카테고리 만족도 바
    var cats = extractReviewCategories();
    if (cats.length > 0) {
      var catWrap = document.createElement('div');
      catWrap.setAttribute('aria-hidden', 'true');
      catWrap.style.cssText = 'width:100%;max-width:480px;display:flex;flex-direction:column;gap:12px;margin-bottom:24px;';
      cats.forEach(function (cat) {
        var row = document.createElement('div');
        row.style.cssText = 'display:flex;flex-direction:column;gap:5px;';

        var hdr = document.createElement('div');
        hdr.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-size:17px;font-weight:600;';
        var lbl = document.createElement('span');
        lbl.style.color = 'rgba(241,245,249,0.85)';
        lbl.textContent = cat.label;
        var pctSpan = document.createElement('span');
        pctSpan.style.cssText = 'color:' + accent + ';font-weight:800;font-size:20px;';
        pctSpan.textContent = cat.pct + '%';
        hdr.appendChild(lbl); hdr.appendChild(pctSpan);

        var barBg = document.createElement('div');
        barBg.style.cssText = 'height:10px;background:rgba(255,255,255,0.1);border-radius:5px;overflow:hidden;';
        var barFill = document.createElement('div');
        barFill.style.cssText = 'height:100%;width:' + cat.pct + '%;background:' + accent + ';border-radius:5px;';
        barBg.appendChild(barFill);

        row.appendChild(hdr); row.appendChild(barBg);
        catWrap.appendChild(row);
      });
      inner.appendChild(catWrap);
    }
  }

  // ─── 상품 이미지 찾기 (고화질 우선, lazy-load 대응) ──────────────────────
  function findProductImage() {
    var selectors = [
      '.prod-image__detail img',
      '#product-images img',
      '[class*="prod-image__detail"] img',
      '[class*="prod-image-viewer"] img',
      '.prod-img > img',
      '.main-image img',
      '[class*="main-img"] img',
      '.detail-main-image img',
    ];
    for (var i = 0; i < selectors.length; i++) {
      try {
        var el = document.querySelector(selectors[i]);
        if (!el) continue;
        // lazy-load 대응 — data-src 우선
        var src = el.getAttribute('data-src') || el.getAttribute('data-lazy-src') || el.src || '';
        if (!src || src.startsWith('data:') || /icon|logo/.test(src)) continue;
        if (src !== el.src) el.src = src; // 실제 URL로 강제 세팅
        return el;
      } catch(e) {}
    }
    return null;
  }

  // ─── 섹션 빌드 ────────────────────────────────────────────────────────────
  function buildSection(role, meta, roleId, cdaNodeId, score, originalNode, idx, total, features) {
    const section = document.createElement('section');
    section.id = 'cda-section-' + role;
    section.className = 'cda-section';
    section.setAttribute('data-role', role);
    section.setAttribute('role', 'region');
    section.setAttribute('aria-label', meta.label + ' (' + idx + ' / ' + total + ')');
    section.setAttribute('aria-roledescription', '상품 정보 섹션');
    section._cdaFeatures = features || {}; // 구조화 TTS에서 활용

    const inner = document.createElement('div');
    inner.className = 'cda-section-inner';

    // ── 스크린리더용 숨김 heading (landmark 탐색 지원) ──────────────────
    const hiddenH2 = document.createElement('h2');
    hiddenH2.className = 'cda-sr-only';
    hiddenH2.textContent = meta.label + ' 정보';
    inner.appendChild(hiddenH2);

    // 아이콘
    const iconEl = document.createElement('div');
    iconEl.className = 'cda-role-icon';
    iconEl.setAttribute('aria-hidden', 'true');
    iconEl.style.color = meta.accent;
    iconEl.textContent = meta.icon;
    inner.appendChild(iconEl);

    // 역할 레이블 칩
    const roleLabel = document.createElement('div');
    roleLabel.className = 'cda-role-label';
    roleLabel.style.color = meta.accent;
    roleLabel.style.borderColor = meta.accent;
    roleLabel.setAttribute('aria-hidden', 'true');
    roleLabel.textContent = meta.label;
    inner.appendChild(roleLabel);

    // 숨겨진 클론 (targetMap 연결)
    const clone = originalNode.cloneNode(true);
    clone.id = roleId;
    clone.setAttribute('tabindex', '-1');
    clone.setAttribute('data-cda-source-id', cdaNodeId);
    clone.setAttribute('data-cda-score', score);
    clone.setAttribute('data-cda-role', role);
    clone.className = 'cda-aria-hidden';
    inner.appendChild(clone);

    if (INTERACTIVE_ROLES.has(role)) {
      // 인터랙티브 역할: 버튼/select 직접 노출
      const wrap = document.createElement('div');
      wrap.className = 'cda-clone-wrap';
      const cloneVisible = originalNode.cloneNode(true);
      attachClickRelay(cloneVisible, originalNode);
      cloneVisible.addEventListener('focusin', () => {
        if (_canSpeak) speak(meta.speakPrefix + ': ' + cleanText(cloneVisible, 100));
      });
      wrap.appendChild(cloneVisible);
      inner.appendChild(wrap);
    } else if (role === 'review') {
      // 리뷰 섹션: 별점 시각화 + 카테고리 만족도 바
      buildRichReviewContent(inner, features, meta.accent);
    } else {
      // 텍스트 역할: 역할별 정제된 텍스트 표시
      const rawText = extractSectionDisplayText(role, originalNode, features) || '내용을 불러오는 중...';
      const textEl = document.createElement('div');
      textEl.className = 'cda-content-text';
      textEl.setAttribute('aria-hidden', 'true');
      if (role === 'detail') {
        // AI 요약 대기 플레이스홀더
        textEl.textContent = 'AI가 요약 중입니다...';
        textEl.style.color = '#475569';
        textEl.style.fontSize = '20px';
        section._cdaDetailRawText = rawText; // observer에서 AI 요약 시 활용
      } else {
        textEl.textContent = rawText;
        if (role === 'delivery') textEl.style.whiteSpace = 'pre-line';
      }
      inner.appendChild(textEl);
    }

    // ── 읽어주기 버튼 (전체 너비 대형) ──────────────────
    const speakBtn = document.createElement('button');
    speakBtn.className = 'cda-speak-btn';
    speakBtn.style.color = meta.accent;
    speakBtn.style.borderColor = meta.accent;
    speakBtn.innerHTML = '🔊&nbsp; 읽어주기';
    speakBtn.setAttribute('aria-label', meta.label + ' 내용 읽어주기');
    speakBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (role === 'detail') {
        if (section._cdaAISummary) {
          speak(section._cdaAISummary);
        } else {
          requestDetailAISummary(section, section._cdaDetailRawText || '');
        }
        return;
      }
      const textEl = section.querySelector('.cda-content-text');
      const rawText = textEl ? textEl.textContent.trim() : cleanText(clone, 200);
      speak(buildSectionAnnouncement(role, rawText || '내용이 없습니다.', section._cdaFeatures));
    });
    inner.appendChild(speakBtn);

    // ── 리뷰 섹션 전용: AI 분석 버튼 ────────────────────
    if (role === 'review') {
      const reviewAiBtn = document.createElement('button');
      reviewAiBtn.className = 'cda-speak-btn';
      reviewAiBtn.style.cssText =
        'color:#34d399;border-color:rgba(52,211,153,0.6);' +
        'background:rgba(52,211,153,0.08);font-size:18px;margin-top:0;';
      reviewAiBtn.innerHTML = '🤖&nbsp; AI 리뷰 분석';
      reviewAiBtn.setAttribute('aria-label', 'AI로 리뷰 분석 및 장단점 요약');
      reviewAiBtn.addEventListener('click', e => {
        e.stopPropagation();
        if (window.CDAReviewAnalyzer) {
          window.CDAReviewAnalyzer.analyzeAndSpeak();
        } else {
          speak('리뷰 분석 모듈을 불러오지 못했습니다.');
        }
      });
      inner.appendChild(reviewAiBtn);
    }

    // ── 상품 이미지 (productTitle 섹션) ─────────────────
    if (role === 'productTitle') {
      const prodImg = findProductImage();
      if (prodImg) {
        const imgWrap = document.createElement('div');
        imgWrap.style.cssText =
          'position:relative;overflow:hidden;border-radius:16px;' +
          'max-width:min(600px,85vw);width:100%;margin-bottom:20px;cursor:zoom-in;';
        const imgEl = document.createElement('img');
        imgEl.src = prodImg.src;
        imgEl.alt = prodImg.alt || '상품 이미지';
        imgEl.style.cssText = 'width:100%;height:auto;display:block;transition:transform 0.35s ease;';
        imgWrap.addEventListener('mousemove', function (ev) {
          const r = imgWrap.getBoundingClientRect();
          const x = ((ev.clientX - r.left) / r.width * 100).toFixed(1);
          const y = ((ev.clientY - r.top) / r.height * 100).toFixed(1);
          imgEl.style.transformOrigin = x + '% ' + y + '%';
          imgEl.style.transform = 'scale(2.5)';
        });
        imgWrap.addEventListener('mouseleave', function () {
          imgEl.style.transform = 'scale(1)';
          imgEl.style.transformOrigin = 'center center';
        });
        imgWrap.appendChild(imgEl);
        inner.insertBefore(imgWrap, speakBtn);
      }
    }

    // ── 배송 섹션 전용: 로켓배송 강조 뱃지 ──────────────
    if (role === 'delivery') {
      const rawText = cleanText(originalNode, 200);
      if (/로켓배송/.test(rawText)) {
        const badge = document.createElement('div');
        badge.setAttribute('aria-hidden', 'true');
        badge.style.cssText =
          'display:inline-flex;align-items:center;gap:8px;padding:10px 24px;' +
          'background:rgba(34,211,238,0.12);border:1.5px solid rgba(34,211,238,0.5);' +
          'border-radius:50px;font-size:18px;font-weight:700;color:#22d3ee;' +
          'margin-bottom:20px;letter-spacing:0.04em;';
        badge.textContent = '🚀 로켓배송';
        inner.insertBefore(badge, speakBtn);
      }
    }

    section.appendChild(inner);

    // 섹션 번호
    const counter = document.createElement('div');
    counter.className = 'cda-counter';
    counter.setAttribute('aria-hidden', 'true');
    counter.textContent = idx + ' / ' + total;
    section.appendChild(counter);

    if (idx === 1) {
      const hint = document.createElement('div');
      hint.className = 'cda-scroll-hint';
      hint.setAttribute('aria-hidden', 'true');
      hint.textContent = '↓  스크롤하면 다음 정보';
      section.appendChild(hint);
    }

    return section;
  }

  // ─── 도트 네비게이션 ──────────────────────────────────────────────────────
  function buildDots(roles, root) {
    const existing = document.getElementById('cda-dots');
    if (existing) existing.remove();
    const wrap = document.createElement('div');
    wrap.id = 'cda-dots';
    wrap.setAttribute('role', 'navigation');
    wrap.setAttribute('aria-label', '섹션 이동');
    roles.forEach(role => {
      const m = ROLE_META[role];
      if (!m) return;
      const dot = document.createElement('button');
      dot.id = 'cda-dot-' + role;
      dot.className = 'cda-dot';
      dot.title = m.label;
      dot.setAttribute('aria-label', m.label + '로 이동');
      dot.style.borderColor = m.accent;
      dot.addEventListener('click', () => {
        const sec = document.getElementById('cda-section-' + role);
        if (sec) sec.scrollIntoView({ behavior: 'smooth' });
      });
      wrap.appendChild(dot);
    });
    document.body.appendChild(wrap);
    return wrap;
  }

  function setActiveDot(role) {
    document.querySelectorAll('.cda-dot').forEach(d => {
      const active = d.id === 'cda-dot-' + role;
      d.classList.toggle('cda-dot-active', active);
      if (active) {
        const m = ROLE_META[role];
        if (m) { d.style.background = m.accent; d.style.borderColor = m.accent; }
      } else {
        const r = d.id.replace('cda-dot-', '');
        const m2 = ROLE_META[r];
        d.style.background = '';
        if (m2) d.style.borderColor = m2.accent;
      }
    });
  }

  // ─── IntersectionObserver ─────────────────────────────────────────────────
  function setupObserver(sections) {
    if (_observer) { _observer.disconnect(); _observer = null; }
    _observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.5) return;
        const role = entry.target.getAttribute('data-role');
        if (!role) return;
        setActiveDot(role);
        if (!_canSpeak || role === _lastSpokenRole) return;
        _lastSpokenRole = role;

        // 요약 섹션은 미리 만들어진 TTS 사용
        if (role === 'summary') {
          const tts = entry.target._cdaSummaryTTS;
          if (tts) speak(tts);
          return;
        }

        const textEl  = entry.target.querySelector('.cda-content-text');
        const rawText = textEl ? textEl.textContent.trim().slice(0, 200) : '';
        const feat    = entry.target._cdaFeatures || {};

        // detail 섹션: AI 요약 자동 요청
        if (role === 'detail') {
          requestDetailAISummary(entry.target, entry.target._cdaDetailRawText || rawText);
          return;
        }

        speak(buildSectionAnnouncement(role, rawText, feat));
      });
    }, { threshold: [0.5] });
    sections.forEach(s => _observer.observe(s));
  }

  // ─── 빌드 ─────────────────────────────────────────────────────────────────
  function buildVirtualDOM(scoredNodes, options) {
    const safeNodes = Array.isArray(scoredNodes) ? scoredNodes : [];
    const threshold = (options && options.threshold !== undefined) ? options.threshold : 5;

    const filtered = safeNodes
      .filter(({ score, isNoise, role }) => {
        if (isNoise || role === 'noise' || role === 'unknown') return false;
        if (['productTitle','price','buyButton','delivery','review','detail'].includes(role)) return true;
        return score >= threshold;
      })
      .sort((a, b) => {
        const pa = ROLE_PRIORITY[a.role] || 8;
        const pb = ROLE_PRIORITY[b.role] || 8;
        if (pa !== pb) return pa - pb;
        return (b.score || 0) - (a.score || 0);
      });

    const noiseRemoved = safeNodes.filter(n => n.isNoise || n.role === 'noise').length;

    injectStyles();

    const root = document.createElement('div');
    root.id = 'cda-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'cda-overlay-title');
    if (_fontSizeLevel > 0) root.classList.add('cda-fs-' + _fontSizeLevel);

    // ARIA 숨김 영역
    const aria = document.createElement('div');
    aria.className = 'cda-aria-hidden';
    aria.innerHTML =
      '<h1 id="cda-overlay-title">핵심 상품 정보 — 접근성 최적화 뷰</h1>' +
      '<div id="cda-briefing" role="status" aria-live="polite"></div>' +
      '<div id="cda-status-message" role="status" aria-live="assertive"></div>';
    root.appendChild(aria);
    root.appendChild(buildToolbar(root));

    const seenRoles = new Set();
    const orderedRoles = [];
    const sections = [];
    const targetMap = {};

    filtered.forEach(({ cdaNodeId, features, score, role }) => {
      if (!features._node || !ROLE_ID_MAP[role] || seenRoles.has(role)) return;
      seenRoles.add(role);
      orderedRoles.push(role);
      targetMap[role] = {
        id: ROLE_ID_MAP[role], cdaNodeId,
        label: (ROLE_META[role] || {}).label || role,
      };
    });

    const total = orderedRoles.length;

    if (total === 0) {
      // 콘텐츠 없을 때 안내 섹션
      const empty = document.createElement('section');
      empty.className = 'cda-section';
      empty.setAttribute('data-role', 'productTitle');
      empty.style.background = '#071828';
      empty.innerHTML =
        '<div class="cda-section-inner" style="gap:16px">' +
          '<div class="cda-role-icon" style="color:#60a5fa">🔍</div>' +
          '<div class="cda-role-label" style="color:#60a5fa;border-color:#60a5fa">상품 페이지 안내</div>' +
          '<div class="cda-content-text" style="font-size:20px;color:#94a3b8">상품 상세 페이지에서 Alt+Z를 눌러주세요.<br>검색 결과 → 상품 클릭 → Alt+Z</div>' +
        '</div>';
      root.appendChild(empty);
      sections.push(empty);
    } else {
      // ── 요약 섹션 (최상단, 가장 중요) ─────────────────────────────────
      const summaryResult = buildSummarySection(filtered, total);
      root.appendChild(summaryResult.section);
      sections.push(summaryResult.section);
      root._cdaSummaryTTS = summaryResult.tts;

      // ── 역할별 상세 섹션 ───────────────────────────────────────────────
      orderedRoles.forEach((role, i) => {
        const item = filtered.find(f => f.role === role);
        if (!item || !item.features._node) return;
        const meta = ROLE_META[role] || { label: role, icon: '📄', accent: '#94a3b8', bg: '#0d1117', speakPrefix: role };
        const sec = buildSection(
          role, meta, ROLE_ID_MAP[role], item.cdaNodeId,
          item.score, item.features._node, i + 1, total,
          item.features  // 구조화 데이터 전달
        );
        sections.push(sec);
        root.appendChild(sec);
      });
    }

    buildDots(orderedRoles.length > 0 ? orderedRoles : ['productTitle'], root);
    root._sections = sections;

    return {
      root, targetMap,
      summaryCounts: {
        productTitle: filtered.filter(n => n.role === 'productTitle').length,
        price: filtered.filter(n => n.role === 'price').length,
        buyButton: filtered.filter(n => n.role === 'buyButton').length,
        detail: filtered.filter(n => n.role === 'detail').length,
        delivery: filtered.filter(n => n.role === 'delivery').length,
        noiseRemoved, totalRendered: filtered.length,
      },
    };
  }

  // ─── 마운트 ───────────────────────────────────────────────────────────────
  function mountAccessibilityView(root, context) {
    const ctx = context || {};
    const existing = document.getElementById('cda-root');
    if (existing) existing.remove();
    const existingDots = document.getElementById('cda-dots');
    if (existingDots) existingDots.remove();
    if (_escHandler)       document.removeEventListener('keydown', _escHandler);
    if (_focusTrapHandler) document.removeEventListener('keydown', _focusTrapHandler);
    if (_observer)         { _observer.disconnect(); _observer = null; }

    _lastSpokenRole = null; _canSpeak = false;
    document.body.appendChild(root);
    document.body.style.overflow = 'hidden';

    try {
      chrome.storage.local.get(['cdaFontSizeLevel', 'cdaHighContrast'], stored => {
        if (stored.cdaFontSizeLevel) {
          _fontSizeLevel = stored.cdaFontSizeLevel;
          applyFontSize(root, _fontSizeLevel, false);
        }
        if (stored.cdaHighContrast) {
          root.classList.add('cda-high-contrast');
          const b = root.querySelector('[aria-label="고대비 모드 켜기/끄기"]');
          if (b) b.setAttribute('aria-pressed', 'true');
        }
      });
    } catch(e) {}

    window.CDA_STATE = {
      isEnabled: true, mode: ctx.mode || 'product',
      accessibilityRoot: root, targetMap: ctx.targetMap || {},
      lastBriefingText: '', metrics: {}, beforeMetrics: ctx.beforeMetrics || null,
    };

    _escHandler       = createEscHandler();
    _focusTrapHandler = createFocusTrapHandler(root);
    document.addEventListener('keydown', _escHandler);
    document.addEventListener('keydown', _focusTrapHandler);

    document.dispatchEvent(new CustomEvent('CDA_VIEW_MOUNTED', { detail: {
      rootId: 'cda-root', mode: ctx.mode || 'product',
      targetMap: ctx.targetMap || {}, summaryCounts: ctx.summaryCounts || {},
      scoredNodes: ctx.scoredNodes || [], beforeMetrics: ctx.beforeMetrics || null,
    }}));

    const firstBtn = root.querySelector('#cda-close-btn') || root.querySelector('button');
    if (firstBtn) firstBtn.focus();

    // 오버레이 열리면 3초 후 요약 읽기 → Observer 활성
    setTimeout(() => {
      _canSpeak = true;
      if (root._sections && root._sections.length) {
        setupObserver(root._sections);

        const first = root._sections[0];
        if (!first) return;
        const role = first.getAttribute('data-role');
        _lastSpokenRole = role;
        setActiveDot(role === 'summary' ? (root._sections[1] && root._sections[1].getAttribute('data-role')) || role : role);

        // 첫 섹션에 TTS가 있으면 우선 사용 (상품 요약 또는 검색 결과 안내)
        if (first._cdaSummaryTTS) {
          speak(first._cdaSummaryTTS);
        } else {
          const meta    = ROLE_META[role];
          const textEl  = first.querySelector('.cda-content-text');
          const rawText = textEl ? textEl.textContent.trim().slice(0, 200) : '';
          const feat    = first._cdaFeatures || {};
          if (meta) speak(buildSectionAnnouncement(role, rawText, feat));
        }
      }
    }, 3000);
  }

  // ─── 언마운트 ─────────────────────────────────────────────────────────────
  function unmountAccessibilityView() {
    if (_escHandler)       { document.removeEventListener('keydown', _escHandler);       _escHandler = null; }
    if (_focusTrapHandler) { document.removeEventListener('keydown', _focusTrapHandler); _focusTrapHandler = null; }
    if (_observer)         { _observer.disconnect(); _observer = null; }
    _canSpeak = false;
    _lastSpokenRole = null;
    const r = document.getElementById('cda-root');
    if (r) r.remove();
    const d = document.getElementById('cda-dots');
    if (d) d.remove();
    const st = document.getElementById('cda-styles');
    if (st) st.remove();
    document.body.style.overflow = '';
    if (window.CDA_STATE) window.CDA_STATE.isEnabled = false;
    document.dispatchEvent(new CustomEvent('CDA_VIEW_UNMOUNTED'));
  }

  // ─── 검색 결과 DOM 빌드 ───────────────────────────────────────────────────
  function buildSearchResultsDOM(results) {
    injectStyles();

    const root = document.createElement('div');
    root.id = 'cda-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'cda-overlay-title');
    if (_fontSizeLevel > 0) root.classList.add('cda-fs-' + _fontSizeLevel);

    const aria = document.createElement('div');
    aria.className = 'cda-aria-hidden';
    aria.innerHTML =
      '<h1 id="cda-overlay-title">검색 결과 — 접근성 최적화 뷰</h1>' +
      '<div id="cda-status-message" role="status" aria-live="assertive"></div>';
    root.appendChild(aria);
    root.appendChild(buildToolbar(root));

    const sections = [];
    const total = results.length;

    if (total === 0) {
      const empty = document.createElement('section');
      empty.className = 'cda-section';
      empty.setAttribute('data-role', 'productTitle');
      empty.style.background = '#071828';
      empty.innerHTML =
        '<div class="cda-section-inner" style="gap:16px">' +
          '<div class="cda-role-icon" style="color:#60a5fa">🔍</div>' +
          '<div class="cda-role-label" style="color:#60a5fa;border-color:#60a5fa">검색 결과 없음</div>' +
          '<div class="cda-content-text" style="font-size:20px;color:#94a3b8">검색 결과를 불러오지 못했습니다.<br>스페이스바를 누르고 상품명을 말씀해주세요.</div>' +
        '</div>';
      root.appendChild(empty);
      sections.push(empty);
    } else {
      results.forEach((r, i) => {
        const c = SEARCH_COLORS[i % SEARCH_COLORS.length];
        const sec = document.createElement('section');
        sec.id = 'cda-section-result-' + (i + 1);
        sec.className = 'cda-section';
        sec.setAttribute('data-role', 'productTitle');
        sec.style.background = c.bg;
        sec.setAttribute('aria-label', (i + 1) + '번 상품: ' + r.title);

        // 좌측 액센트 바 색상
        sec.style.setProperty('--accent', c.accent);

        const inner = document.createElement('div');
        inner.className = 'cda-section-inner';

        // 순번 배지
        const badge = document.createElement('div');
        badge.setAttribute('aria-hidden', 'true');
        badge.style.cssText =
          'font-size:48px;font-weight:900;line-height:1;margin-bottom:8px;' +
          'color:' + c.accent + ';text-shadow:0 0 30px ' + c.accent + '44;';
        badge.textContent = (i + 1) + '번';
        inner.appendChild(badge);

        // 상품명
        const nameEl = document.createElement('div');
        nameEl.className = 'cda-content-text';
        nameEl.style.cssText = 'font-size:clamp(20px,3.5vw,32px);color:#f1f5f9;margin-bottom:16px;';
        nameEl.textContent = r.title || '상품명 없음';
        inner.appendChild(nameEl);

        // 가격 + 별점 행
        const meta = document.createElement('div');
        meta.setAttribute('aria-hidden', 'true');
        meta.style.cssText = 'display:flex;gap:16px;align-items:center;justify-content:center;margin-bottom:28px;flex-wrap:wrap;';
        if (r.price) {
          const priceEl = document.createElement('span');
          priceEl.style.cssText = 'font-size:28px;font-weight:800;color:' + c.accent + ';';
          priceEl.textContent = r.price;
          meta.appendChild(priceEl);
        }
        if (r.rating) {
          const ratingEl = document.createElement('span');
          ratingEl.style.cssText = 'font-size:16px;color:#94a3b8;';
          ratingEl.textContent = '⭐ ' + r.rating;
          meta.appendChild(ratingEl);
        }
        if (r.price || r.rating) inner.appendChild(meta);

        // 이동 버튼 (대형)
        const goBtn = document.createElement('button');
        goBtn.className = 'cda-speak-btn';
        goBtn.style.cssText +=
          'background:' + c.accent + '22;border-color:' + c.accent + ';color:' + c.accent + ';' +
          'font-size:22px;margin-bottom:12px;';
        goBtn.textContent = '→ 이 상품 보기';
        goBtn.setAttribute('aria-label', (i + 1) + '번 상품으로 이동: ' + r.title);
        goBtn.addEventListener('click', () => {
          speak((i + 1) + '번 ' + r.title + '으로 이동합니다.');
          setTimeout(() => { window.location.href = r.url; }, 800);
        });
        inner.appendChild(goBtn);

        // 읽어주기 버튼
        const speakBtn = document.createElement('button');
        speakBtn.className = 'cda-speak-btn';
        speakBtn.style.color = '#94a3b8';
        speakBtn.style.borderColor = 'rgba(148,163,184,0.4)';
        speakBtn.style.fontSize = '16px';
        speakBtn.style.minHeight = '48px';
        speakBtn.innerHTML = '🔊&nbsp; 읽어주기';
        speakBtn.setAttribute('aria-label', (i + 1) + '번 상품 정보 읽어주기');
        speakBtn.addEventListener('click', e => {
          e.stopPropagation();
          const txt = (i + 1) + '번 ' + r.title +
            (r.price  ? ', 가격 ' + r.price   : '') +
            (r.rating ? ', 5점 만점에 ' + r.rating + '점'  : '');
          speak(txt);
        });
        inner.appendChild(speakBtn);

        // 첫 번째 섹션에만 AI 비교 분석 버튼 추가
        if (i === 0 && total >= 2) {
          const cmpBtn = document.createElement('button');
          cmpBtn.className = 'cda-speak-btn';
          cmpBtn.style.cssText =
            'color:#c084fc;border-color:rgba(192,132,252,0.5);' +
            'background:rgba(192,132,252,0.08);font-size:16px;min-height:52px;margin-top:4px;';
          cmpBtn.innerHTML = '🤖&nbsp; AI 비교 분석';
          cmpBtn.setAttribute('aria-label', '상위 ' + total + '개 상품 AI 비교 분석');
          cmpBtn.addEventListener('click', e => {
            e.stopPropagation();
            if (window.CDASearchAssist) {
              window.CDASearchAssist.analyzeTop5();
            } else {
              speak('비교 분석 모듈을 불러오지 못했습니다.');
            }
          });
          inner.appendChild(cmpBtn);
        }

        sec.appendChild(inner);

        // 섹션 번호 표시
        const counter = document.createElement('div');
        counter.className = 'cda-counter';
        counter.setAttribute('aria-hidden', 'true');
        counter.textContent = (i + 1) + ' / ' + total;
        sec.appendChild(counter);

        if (i === 0) {
          const hint = document.createElement('div');
          hint.className = 'cda-scroll-hint';
          hint.setAttribute('aria-hidden', 'true');
          hint.textContent = '↓  스크롤하면 다음 상품';
          sec.appendChild(hint);
        }

        sections.push(sec);
        root.appendChild(sec);
      });
    }

    // 도트 네비게이션 (결과 수만큼)
    const dotsWrap = document.createElement('div');
    dotsWrap.id = 'cda-dots';
    dotsWrap.setAttribute('role', 'navigation');
    dotsWrap.setAttribute('aria-label', '상품 이동');
    results.forEach((r, i) => {
      const c = SEARCH_COLORS[i % SEARCH_COLORS.length];
      const dot = document.createElement('button');
      dot.id = 'cda-dot-result-' + (i + 1);
      dot.className = 'cda-dot';
      dot.style.borderColor = c.accent;
      dot.title = (i + 1) + '번: ' + r.title;
      dot.setAttribute('aria-label', (i + 1) + '번 상품으로 이동');
      dot.addEventListener('click', () => {
        const s = document.getElementById('cda-section-result-' + (i + 1));
        if (s) s.scrollIntoView({ behavior: 'smooth' });
      });
      dotsWrap.appendChild(dot);
    });
    document.body.appendChild(dotsWrap);

    // 검색 결과 안내 TTS — mountAccessibilityView 3000ms 타이머가 사용
    if (sections.length > 0 && total > 0) {
      var ttsItems = results.slice(0, 3).map(function (r2, j) {
        return (j + 1) + '번 ' + r2.title + (r2.price ? ', ' + r2.price : '');
      }).join('. ');
      sections[0]._cdaSummaryTTS =
        '검색 결과 ' + total + '개를 접근성 뷰로 보여드립니다. ' +
        ttsItems + '. ' +
        '스크롤하여 각 상품을 탐색하거나, 스페이스를 누르고 첫번째, 두번째 라고 말씀해주세요.';
    }

    root._sections = sections;

    // IntersectionObserver — 뷰포트 진입 섹션 음성 읽기
    _observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.5) return;
        const idx = sections.indexOf(entry.target);
        if (idx < 0 || !_canSpeak) return;
        const r = results[idx];
        if (!r) return;
        const key = 'result-' + idx;
        if (_lastSpokenRole === key) return;
        _lastSpokenRole = key;
        // 도트 활성화
        document.querySelectorAll('.cda-dot').forEach((d, di) => {
          const active = di === idx;
          d.classList.toggle('cda-dot-active', active);
          const col = SEARCH_COLORS[di % SEARCH_COLORS.length];
          d.style.background = active ? col.accent : '';
          d.style.borderColor = col.accent;
        });
        speak((idx + 1) + '번: ' + r.title + (r.price ? ', ' + r.price : ''));
      });
    }, { threshold: [0.5] });
    sections.forEach(s => _observer.observe(s));

    return { root, targetMap: {}, summaryCounts: { totalRendered: total } };
  }

  window.CDADomBuilder = { buildVirtualDOM, mountAccessibilityView, unmountAccessibilityView, buildSearchResultsDOM };
  console.log('[CDA][virtualDom] v8 — 요약 섹션 + 구조화 TTS + 쇼핑 데이터 기반 안내');
})();
