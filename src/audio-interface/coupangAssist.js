/**
 * src/audio-interface/coupangAssist.js
 * 담당: 정연진
 *
 * 쿠팡 전용 보조 기능
 * - AI 상품 이미지 설명
 * - 장바구니 자동 담기
 * - 배송 정보 음성 안내
 */

(function () {
  'use strict';

  // ── 쿠팡 DOM 선택자 ──────────────────────────────────────────────────

  var IMAGE_SELECTORS = [
    '.prod-image__detail img',
    '.thumb-area .prod-img img',
    '.prod-img img',
    '[class*="product-image"] img',
    '.main-image img',
    'img[class*="prod-img"]',
  ];

  var CART_SELECTORS = [
    'button[class*="add-cart"]',
    'button[class*="addCart"]',
    'button[class*="cart-btn"]',
    'button[class*="cartBtn"]',
    'button[data-action*="cart"]',
    '[aria-label*="장바구니"]',
    '.prod-btn-wrap button',
  ];

  var BUY_SELECTORS = [
    'button[class*="buy-now"]',
    'button[class*="buyNow"]',
    'button[class*="buy-btn"]',
    'button[class*="purchase"]',
    'button[class*="order"]',
    'button[data-action*="buy"]',
    '[aria-label*="바로구매"]',
    '[aria-label*="구매하기"]',
    '.prod-btn-wrap button',
  ];

  var DELIVERY_SELECTORS = [
    '.prod-delivery-info',
    '[class*="delivery-info"]',
    '[class*="delivery-date"]',
    '.shipping-fee',
    '[class*="shipping"]',
    '.prod-shipping',
  ];

  var ROCKET_SELECTORS = [
    '[class*="rocket"]',
    '.badge-rocket',
    '[alt*="로켓"]',
    '[title*="로켓"]',
  ];

  // ── 공통 유틸 ────────────────────────────────────────────────────────

  function speak(text) {
    var utt = new SpeechSynthesisUtterance(text);
    utt.lang = 'ko-KR';
    utt.rate = 1.0;
    speechSynthesis.cancel();
    speechSynthesis.speak(utt);
    var el = document.getElementById('cda-briefing');
    if (el) el.textContent = text;
    var st = document.getElementById('cda-status-message');
    if (st) st.textContent = text;
  }

  function findFirst(selectors) {
    for (var i = 0; i < selectors.length; i++) {
      try {
        var el = document.querySelector(selectors[i]);
        if (el) return el;
      } catch (e) {}
    }
    return null;
  }

  function findAll(selectors) {
    for (var i = 0; i < selectors.length; i++) {
      try {
        var els = document.querySelectorAll(selectors[i]);
        if (els.length > 0) return Array.from(els);
      } catch (e) {}
    }
    return [];
  }

  function getActionLabel(el) {
    return [
      el.innerText,
      el.textContent,
      el.value,
      el.getAttribute && el.getAttribute('aria-label'),
      el.getAttribute && el.getAttribute('title'),
    ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }

  function isVisible(el) {
    if (!el || el.closest('#cda-root')) return false;
    var style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
  }

  function isDisabled(el) {
    return !!(el.disabled || el.getAttribute('aria-disabled') === 'true' || el.classList.contains('disabled'));
  }

  function findActionButton(type) {
    var selectors = type === 'cart' ? CART_SELECTORS : BUY_SELECTORS;
    var candidates = [];

    selectors.forEach(function (selector) {
      try { candidates = candidates.concat(Array.from(document.querySelectorAll(selector))); } catch (e) {}
    });
    try {
      candidates = candidates.concat(Array.from(document.querySelectorAll(
        'button, a[role="button"], a[class*="btn"], input[type="button"], input[type="submit"], [role="button"]'
      )));
    } catch (e) {}

    var unique = Array.from(new Set(candidates)).filter(isVisible);
    var best = null;
    var bestScore = 0;

    unique.forEach(function (el) {
      var label = getActionLabel(el).replace(/\s+/g, '');
      var score = 0;
      if (type === 'cart') {
        if (/장바구니/.test(label)) score += 100;
        if (/카트/.test(label)) score += 80;
        if (/담기/.test(label)) score += 20;
        if (/바로구매|구매하기|결제/.test(label)) score -= 100;
      } else {
        if (/바로구매/.test(label)) score += 100;
        if (/구매하기|주문하기|지금구매/.test(label)) score += 80;
        if (/결제하기|결제/.test(label)) score += 70;
        if (/장바구니|카트/.test(label)) score -= 100;
      }
      if (score > bestScore) { best = el; bestScore = score; }
    });

    return best;
  }

  function activatePurchaseButton(button, progressMessage) {
    if (!button) return false;
    if (isDisabled(button)) {
      speak('구매 옵션을 먼저 선택해주세요. 현재 버튼이 비활성화되어 있습니다.');
      return false;
    }
    button.scrollIntoView({ behavior: 'smooth', block: 'center' });
    try { button.focus({ preventScroll: true }); } catch (e) { button.focus(); }
    speak(progressMessage);
    setTimeout(function () { button.click(); }, 250);
    return true;
  }

  // ── 1. AI 이미지 설명 ────────────────────────────────────────────────

  function describeProductImage() {
    var imgEl = null;
    for (var i = 0; i < IMAGE_SELECTORS.length; i++) {
      try {
        var found = document.querySelector(IMAGE_SELECTORS[i]);
        if (found && found.src && !found.src.includes('data:')) {
          imgEl = found;
          break;
        }
      } catch (e) {}
    }

    if (!imgEl) {
      speak('상품 이미지를 찾지 못했습니다.');
      return;
    }

    speak('상품 이미지를 분석 중입니다. 잠시만 기다려주세요.');

    chrome.runtime.sendMessage(
      { type: 'CDA_IMAGE_DESCRIBE', imageUrl: imgEl.src },
      function (response) {
        if (response && response.success) {
          speak(response.description);
        } else {
          speak('이미지 분석에 실패했습니다.');
          console.warn('[coupangAssist] 이미지 분석 오류:', response && response.error);
        }
      }
    );
  }

  // ── 2. 배송 정보 안내 ────────────────────────────────────────────────

  function readDeliveryInfo() {
    var parts = [];

    // 로켓배송 여부
    var rocketEl = findFirst(ROCKET_SELECTORS);
    if (rocketEl) {
      parts.push('로켓배송 상품입니다');
    }

    // 배송 정보 영역 전체 텍스트 추출
    var deliveryEl = findFirst(DELIVERY_SELECTORS);
    var rawText = deliveryEl ? (deliveryEl.innerText || deliveryEl.textContent || '').trim() : '';
    rawText = rawText.replace(/\s+/g, ' ');

    // 먼저 배송비 정보를 찾는다
    var feeMatch = rawText.match(/(배송비\s*[:：]?\s*[\d,]+원|배송비\s*free|무료배송|무료 배송)/i);
    if (feeMatch) {
      var feeText = feeMatch[0].replace(/:\s*/g, ' ').replace(/\s+/g, ' ').trim();
      if (/무료배송|무료 배송/i.test(feeText)) {
        parts.push('무료배송 상품입니다');
      } else {
        parts.push(feeText);
      }
    }

    // 도착 예정일 / 배송 예상 시간
    var arrivalMatch = rawText.match(/(?:오늘|내일|익일|모레|[0-9]{1,2}월\s*[0-9]{1,2}일|[0-9]{1,2}일(?:\s*도착)?|[0-9]{1,2}\.\s*[0-9]{1,2}일)(?:\s*도착)?/i);
    if (arrivalMatch) {
      var arrivalText = arrivalMatch[0].replace(/\s+/g, ' ').trim();
      if (!/배송비|무료배송|로켓배송/i.test(arrivalText)) {
        parts.push(arrivalText + ' 도착 예정입니다');
      }
    }

    // 로켓배송만 있으면 최소한 안내
    if (parts.length === 0 && rocketEl) {
      parts.push('로켓배송 상품입니다. 빠른 도착이 예상됩니다.');
    }

    // 마지막으로 배송 정보 범용 텍스트에서 의미있는 문장 추출
    if (parts.length === 0 && rawText) {
      var candidates = rawText.split(/[\.\n]/).map(function (line) { return line.trim(); })
        .filter(function (line) {
          return line && !/교환|반품|환불|A\/S|AS|교환 반품|반품 교환|배송 안내/i.test(line);
        });
      if (candidates.length) {
        parts.push(candidates[0]);
      }
    }

    if (parts.length === 0) {
      speak('배송 정보를 찾지 못했습니다. 상품 페이지를 확인해주세요.');
    } else {
      speak(parts.slice(0, 3).join('. '));
    }
  }

  // ── 3. 장바구니 자동 담기 ────────────────────────────────────────────

  function addToCart() {
    var cartBtn = findActionButton('cart');

    if (!cartBtn) {
      speak('장바구니 버튼을 찾지 못했습니다. 직접 확인해주세요.');
      return;
    }

    if (!activatePurchaseButton(cartBtn, '장바구니에 담는 중입니다.')) return;

    setTimeout(function () {
      // 담기 완료 팝업/알림 확인
      var confirmMsg = document.querySelector('[class*="cart-result"], [class*="cartResult"], [class*="confirm"]');
      if (confirmMsg) {
        var msg = (confirmMsg.innerText || '').trim().slice(0, 60);
        speak(msg || '장바구니에 담았습니다.');
      } else {
        speak('장바구니에 담았습니다. 계속 쇼핑하시겠습니까?');
      }
    }, 1200);
  }

  function buyNow() {
    var buyBtn = findActionButton('buy');
    if (!buyBtn) {
      speak('바로 구매 또는 결제 버튼을 찾지 못했습니다. 직접 확인해주세요.');
      return;
    }
    activatePurchaseButton(buyBtn, '바로 구매를 진행합니다. 결제 화면을 확인해주세요.');
  }

  // ── 공개 API ─────────────────────────────────────────────────────────

  window.CDACoupangAssist = {
    describeImage: describeProductImage,
    readDelivery: readDeliveryInfo,
    addToCart: addToCart,
    buyNow: buyNow,
    // 로그인 자동화: 아이디/비밀번호를 받아 가능한 경우 폼에 입력하고 제출합니다.
    performLogin: function(id, pw) {
      try {
        var idSelectors = [
          'input[type="email"]', 'input[type="text"]',
          'input[id*="id"]', 'input[name*="id"]', 'input[id*="email"]', 'input[name*="email"]',
          'input[id*="login"]', 'input[name*="login"]'
        ];
        var pwSelectors = ['input[type="password"]', 'input[id*="pw"]', 'input[name*="pw"]', 'input[id*="password"]', 'input[name*="password"]'];

        var idEl = null, pwEl = null;
        idSelectors.some(function(s){ try { var e = document.querySelector(s); if (e) { idEl = e; return true; } } catch(e){} });
        pwSelectors.some(function(s){ try { var e = document.querySelector(s); if (e) { pwEl = e; return true; } } catch(e){} });

        if (!idEl || !pwEl) {
          // 로그인 폼을 찾지 못하면 로그인 페이지로 이동
          try {
            var loginUrl = 'https://login.coupang.com/login.pang?redirectURL=' + encodeURIComponent(window.location.href);
            window.location.href = loginUrl;
            speak('로그인 페이지로 이동합니다. 도착하면 로그인 정보를 입력해주세요.');
          } catch(e) { speak('로그인 폼을 찾지 못했습니다. 로그인 페이지로 이동해 주세요.'); }
          return; 
        }

        idEl.focus(); idEl.value = id || ''; idEl.dispatchEvent(new Event('input', { bubbles: true }));
        pwEl.focus(); pwEl.value = pw || ''; pwEl.dispatchEvent(new Event('input', { bubbles: true }));

        // 제출 버튼 찾기
        var submit = null;
        try {
          var candidates = Array.from(document.querySelectorAll('button, input[type="submit"]'));
          for (var i=0;i<candidates.length;i++){
            var b = candidates[i];
            var txt = (b.innerText || b.value || '').replace(/\s+/g,'').toLowerCase();
            if (/로그인|login|sign.?in/.test(txt)) { submit = b; break; }
          }
        } catch(e){}

        if (submit) {
          submit.click();
          speak('로그인 정보를 입력하고 로그인 버튼을 클릭했습니다. 로그인 완료를 확인해주세요.');
        } else {
          // 폼 제출 시도
          try {
            var form = idEl.closest('form') || pwEl.closest('form');
            if (form) { form.submit(); speak('로그인 폼을 제출했습니다. 로그인 완료를 확인해주세요.'); return; }
          } catch(e){}
          speak('로그인 버튼을 찾지 못했습니다. 페이지에서 수동으로 로그인해주세요.');
        }
      } catch (err) {
        console.warn('[CDA][coupangAssist] performLogin error', err);
        speak('로그인 처리 중 오류가 발생했습니다. 수동으로 시도해주세요.');
      }
    }
  };

  // 로그인 상태 확인 및 장바구니 읽기 기능 추가
  window.CDACoupangAssist.checkLoginStatus = function() {
    try {
      // 로그인 여부 추정: 마이페이지/로그아웃 링크, 헤더에 사용자명 등으로 확인
      var positive = [
        'a[href*="/logout"]', 'a.logout', 'a[href*="/mypage"]', '[class*="mypage"]', '[class*="myaccount"]',
        '[class*="header-user"]', '[aria-label*="마이"], [aria-label*="내정보"]', '.header-user', '.mycoupang'
      ];
      for (var i=0;i<positive.length;i++) {
        try { if (document.querySelector(positive[i])) { speak('로그인되어 있습니다.'); return true; } } catch(e){}
      }

      // 사용자명 노출로 판단 (헤더, 상단 영역)
      try {
        var possibleNameEls = Array.from(document.querySelectorAll('.header-user, [class*="user"], [id*="user"], .gnb_user, .my-info'));
        for (var k=0;k<possibleNameEls.length;k++) {
          try {
            var txt = (possibleNameEls[k].innerText || possibleNameEls[k].textContent || '').trim();
            if (txt && /[가-힣]{2,}/.test(txt)) { speak('로그인되어 있습니다.'); return true; }
          } catch(e){}
        }
      } catch(e){}

      // 기본적으로 로그인 관련 버튼이나 링크가 보이면 미로그인으로 간주
      try {
        var loginBtn = Array.from(document.querySelectorAll('a,button')).some(function(el){
          try { var t = (el.innerText||el.value||'').replace(/\s+/g,''); return /로그인|login|sign\s?in/.test(t); } catch(e){ return false; }
        });
        if (loginBtn) { speak('로그인되어 있지 않습니다.'); return false; }
      } catch(e){}

      speak('로그인 상태를 확인할 수 없습니다.');
      return null;
    } catch (err) {
      console.warn('[CDA][coupangAssist] checkLoginStatus error', err);
      speak('로그인 상태 확인 중 오류가 발생했습니다.');
      return null;
    }
  };

  window.CDACoupangAssist.readCartContents = function() {
    try {
      // 장바구니 리스트 파싱 (우선 헬퍼 findAll 사용)
      var cartSelectors = ['.cart-list', '.cart-items', '#cartList', '.sc-cart-list', '.cart_product_list'];
      var list = findFirst(cartSelectors) || null;

      var items = [];
      if (list) {
        items = Array.from(list.querySelectorAll('li, .cart-item, .item, .sc-cart-item, .cart_row')).map(function(it){
          try {
            var titleEl = it.querySelector('.product-name, .name, .cart-item-name, .item-name, a') || it;
            var title = (titleEl.innerText || titleEl.textContent || '').trim();
            return title.replace(/\s+/g,' ');
          } catch(e){ return ''; }
        }).filter(Boolean);
      }

      // 장바구니 페이지가 아닌 경우: 장바구니 페이지로 이동하도록 안내 (직접 이동은 위험하므로 사용자가 확인하도록 안내)
      var onCartPage = /\/cart|\/vm\/cart|cart/.test(window.location.pathname);
      if (!items.length && !onCartPage) {
        speak('장바구니에 담긴 상품을 확인하려면 장바구니 페이지로 이동합니다. 이동하시겠습니까? 스페이스바를 눌러 장바구니 확인을 다시 시도하세요.');
        try { window.location.href = 'https://www.coupang.com/vm/cart'; } catch(e) {}
        return;
      }

      // 범용 파싱: 장바구니 페이지에 직접 있을 경우
      if (!items.length) {
        var rows = Array.from(findAll('[class*="cart"], [id*="cart"], .cart-row, .cart_item') || []);
        rows.forEach(function(r){
          try {
            var tEl = r.querySelector('.product-name, .name, a') || r;
            var t = (tEl.innerText || tEl.textContent || '').trim();
            if (t) items.push(t.replace(/\s+/g,' '));
          } catch(e){}
        });
      }

      if (!items.length) {
        speak('장바구니에 담긴 상품을 찾지 못했습니다. 장바구니 페이지에서 다시 시도해주세요.');
        return;
      }

      // 읽어주기
      var out = items.map(function(t,i){ return (i+1) + '번 ' + t; }).join('. ');
      speak('장바구니에 담긴 상품입니다. ' + out);
      return items;
    } catch (err) {
      console.warn('[CDA][coupangAssist] readCartContents error', err);
      speak('장바구니 정보를 읽는 중 오류가 발생했습니다.');
      return null;
    }
  };

  console.log('[CDA][coupangAssist] 모듈 로드 완료');
})();
