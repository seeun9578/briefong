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
    if (deliveryEl) {
      var text = (deliveryEl.innerText || '').trim();

      // 줄바꿈 기준으로 의미 있는 줄만 추출
      var lines = text.split('\n')
        .map(function (l) { return l.trim(); })
        .filter(function (l) { return l.length > 1 && l.length < 60; });

      lines.forEach(function (line) {
        if (!parts.some(function (p) { return p.includes(line); })) {
          parts.push(line);
        }
      });
    }

    // 배송비 별도 확인
    var freeShipping = document.querySelector('[class*="free-shipping"], [class*="freeShipping"]');
    if (freeShipping) {
      parts.unshift('무료배송 상품입니다');
    }

    if (parts.length === 0) {
      speak('배송 정보를 찾지 못했습니다. 상품 페이지를 확인해주세요.');
    } else {
      speak(parts.slice(0, 4).join('. '));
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

  window.CDACoupangAssist.checkLoginStatus = function() {
    try {
      // 로그인 여부 추정: 마이페이지/로그아웃 링크, 헤더에 사용자명 등으로 확인
      var positive = [
        'a[href*="/logout"]', 'a.logout',
        'a[href*="/mypage"]', '[class*="mypage"]', '[class*="myaccount"]',
        '[class*="header-user"]', '[aria-label*="마이"]', '[aria-label*="내정보"]',
        '.header-user', '.mycoupang',
        'a[href*="member/logout"]', 'a[aria-label*="마이쿠팡"]', 'a[title*="마이쿠팡"]',
        '[data-log*="mypage"]',
      ];
      for (var i = 0; i < positive.length; i++) {
        try {
          var el = document.querySelector(positive[i]);
          if (el && el.offsetWidth) { speak('로그인되어 있습니다.'); return true; }
        } catch(e) {}
      }
      // 헤더/상단 영역에서 한글 사용자명 노출 여부로 판단
      try {
        var nameEls = Array.from(document.querySelectorAll(
          '.header-user, [class*="user"], [id*="user"], .gnb_user, .my-info, [class*="memberName"]'
        ));
        for (var k = 0; k < nameEls.length; k++) {
          var txt = (nameEls[k].innerText || nameEls[k].textContent || '').trim();
          if (txt && /[가-힣]{2,}/.test(txt) && nameEls[k].offsetWidth) {
            speak('로그인되어 있습니다.');
            return true;
          }
        }
      } catch(e) {}
      // 로그인 버튼/링크가 보이면 미로그인으로 판단
      try {
        var loginVisible = Array.from(document.querySelectorAll('a, button')).some(function(el) {
          try {
            var t = (el.innerText || el.value || '').replace(/\s+/g, '');
            return el.offsetWidth && /^(로그인|login|signin)$/.test(t.toLowerCase());
          } catch(e) { return false; }
        });
        if (loginVisible) { speak('로그인되어 있지 않습니다.'); return false; }
      } catch(e) {}
      speak('로그인 상태를 확인할 수 없습니다.');
      return null;
    } catch (err) {
      console.warn('[CDA][coupangAssist] checkLoginStatus error', err);
      speak('로그인 상태 확인 중 오류가 발생했습니다.');
      return null;
    }
  };

  window.CDACoupangAssist.readCartContents = function() {
    var isCartPage = /coupang\.com\/(vp\/)?cart/.test(window.location.href);

    // 장바구니 페이지가 아니면 이동 후 자동 읽기
    if (!isCartPage) {
      speak('장바구니 페이지로 이동합니다.');
      try { chrome.storage.local.set({ cdaAutoReadCart: true }); } catch(e) {}
      setTimeout(function() {
        window.location.href = 'https://www.coupang.com/vp/cart';
      }, 800);
      return;
    }

    // 장바구니 페이지에서 상품 목록 추출
    try {
      var items = [];
      var itemSelectors = [
        '.cart-item-list li',
        '.sc-cart-item-list li',
        '[class*="cart-item"]',
        '[class*="cartItem"]',
        '.cart_product_list li',
      ];
      for (var s = 0; s < itemSelectors.length; s++) {
        try {
          var found = Array.from(document.querySelectorAll(itemSelectors[s]));
          if (found.length > 0) {
            items = found.map(function(it) {
              var nameEl = it.querySelector(
                '[class*="product-name"], [class*="productName"], [class*="item-name"], a'
              );
              return ((nameEl && nameEl.innerText) || it.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 60);
            }).filter(function(t) { return t.length > 2; });
            if (items.length) break;
          }
        } catch(e) {}
      }

      if (!items.length) {
        speak('장바구니가 비어 있습니다.');
        return;
      }

      var out = items.slice(0, 5).map(function(t, i) { return (i + 1) + '번 ' + t; }).join('. ');
      speak('장바구니에 ' + items.length + '개 상품이 있습니다. ' + out + (items.length > 5 ? '. 이 외에도 더 있습니다.' : ''));
      return items;
    } catch (err) {
      console.warn('[CDA][coupangAssist] readCartContents error', err);
      speak('장바구니 정보를 읽는 중 오류가 발생했습니다.');
      return null;
    }
  };

  console.log('[CDA][coupangAssist] 모듈 로드 완료');
})();
