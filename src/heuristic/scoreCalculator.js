(function () {
  'use strict';

  // ── 역할별 CSS 클래스 패턴 ────────────────────────────────────────────────
  var ROLE_CLASS = {
    productTitle:   [/prod.?title/i,  /product.?name/i, /item.?name/i,   /goods.?name/i, /pdp.?title/i, /prod.?name/i],
    price:          [/sale.?price/i,  /final.?price/i,  /price.?value/i, /selling.?price/i, /prod.?price/i, /totalPrice/i],
    buyButton:      [/buy.?btn/i,     /add.?cart/i,     /purchase/i,     /order.?btn/i,  /cart.?btn/i,  /buyButton/i],
    delivery:       [/delivery/i,     /shipping/i,      /dispatch/i,     /rocket/i,      /arrival/i],
    review:         [/review.?summary/i, /rating.?summary/i, /star.?rate/i, /sdp.?review/i, /review.?avg/i],
    optionSelector: [/option.?select/i,  /variant/i,    /color.?select/i, /size.?select/i],
    detail:         [/product.?detail/i, /item.?desc/i, /goods.?detail/i, /description/i],
  };

  // ── 태그별 기본 점수 ──────────────────────────────────────────────────────
  var TAG_SCORE = {
    H1: 20, H2: 14, H3: 10, STRONG: 7,
    BUTTON: 9, SELECT: 8, ARTICLE: 6, MAIN: 5,
    P: 3, DIV: 2, SPAN: 1, LI: 1, UL: 1,
  };

  // ── 텍스트 키워드 — 점수 + 역할 신호 ──────────────────────────────────────
  var TEXT_SIGNALS = [
    { re: /[\d,]+원/,                    score: 22, role: 'price'          },
    { re: /할인|특가|세일|쿠폰/,           score: 12, role: 'price'          },
    { re: /로켓배송|당일배송|내일도착/,     score: 18, role: 'delivery'       },
    { re: /무료배송|배송비\s*무료/,         score: 12, role: 'delivery'       },
    { re: /별점|평점|[1-5]\.\d\s*점/,     score: 10, role: 'review'         },
    { re: /리뷰\s*\d+|후기\s*\d+/,        score: 10, role: 'review'         },
    { re: /장바구니|바로구매|구매하기/,     score: 16, role: 'buyButton'      },
    { re: /주문하기|지금\s*구매|결제/,      score: 14, role: 'buyButton'      },
    { re: /색상|사이즈\s*선택/,            score:  9, role: 'optionSelector' },
    { re: /옵션\s*선택|수량\s*선택/,       score:  9, role: 'optionSelector' },
    { re: /상품\s*상세|제품\s*설명/,       score:  7, role: 'detail'         },
  ];

  // ── 노이즈 패턴 ───────────────────────────────────────────────────────────
  var NOISE_CLS = [
    /\bad\b/i, /banner/i, /popup/i, /modal/i, /toast/i, /tooltip/i,
    /cookie/i, /dim(?!ension)/i, /gnb\b/i, /\blnb\b/i, /breadcrumb/i,
    /carousel/i, /slick/i, /swiper/i, /floating/i, /sticky.*nav/i,
    /^footer/i, /recommend(?!.*section)/i,
  ];
  var NOISE_ID = [
    /^(gnb|lnb|footer|header|nav|sidebar|floating|cookie|dim)/i,
    /^(wrap_)?slider/i, /^quick.?menu/i, /^(top|bottom).?banner/i,
  ];
  var NOISE_ARIA = new Set(['banner', 'navigation', 'complementary', 'contentinfo']);
  var NOISE_TEXT = [
    /^(홈|뒤로|닫기|확인|취소|더보기|전체보기|메뉴|로그인|회원가입)$/,
    /^[\d\s]+$/,
    /^[^가-힣a-zA-Z\d]+$/,
  ];

  // ── 역할 감지 ─────────────────────────────────────────────────────────────
  function detectRole(domNode, tagUpper, text, cls) {
    if (tagUpper === 'H1')     return 'productTitle';
    if (tagUpper === 'SELECT') return 'optionSelector';

    for (var role in ROLE_CLASS) {
      for (var i = 0; i < ROLE_CLASS[role].length; i++) {
        if (ROLE_CLASS[role][i].test(cls)) return role;
      }
    }
    for (var j = 0; j < TEXT_SIGNALS.length; j++) {
      if (TEXT_SIGNALS[j].re.test(text)) return TEXT_SIGNALS[j].role;
    }
    if (domNode && domNode.getAttribute) {
      var ip = domNode.getAttribute('itemprop');
      if (ip === 'name')        return 'productTitle';
      if (ip === 'price')       return 'price';
      if (ip === 'description') return 'detail';
      if (ip === 'ratingValue') return 'review';
      if (domNode.getAttribute('role') === 'button') return 'buyButton';
    }
    if (tagUpper === 'BUTTON')  return 'buyButton';
    if (tagUpper === 'ARTICLE') return 'detail';
    return null;
  }

  // ── 위치/크기 점수 ────────────────────────────────────────────────────────
  function posScore(rect) {
    if (!rect || !rect.width || !rect.height) return 0;
    var vH = window.innerHeight || 768;
    var vW = window.innerWidth  || 1280;
    var inView = Math.min(rect.bottom, vH) - Math.max(rect.top, 0);
    if (inView <= 0) return 0;
    var topBonus = rect.top < vH * 0.4 ? 9 : rect.top < vH ? 4 : 1;
    var area = Math.min((rect.width * rect.height) / (vW * vH), 1);
    return topBonus + Math.round(area * 12);
  }

  // ── 링크 밀도 패널티 (nav/푸터 패턴 감지) ────────────────────────────────
  function linkDensityPenalty(domNode, textLen) {
    if (!domNode || !domNode.querySelectorAll || textLen < 10) return 0;
    var linkLen = 0;
    domNode.querySelectorAll('a').forEach(function(a) {
      linkLen += (a.innerText || a.textContent || '').length;
    });
    var ratio = textLen > 0 ? linkLen / textLen : 0;
    if (ratio > 0.85) return -12;
    if (ratio > 0.6)  return  -6;
    return 0;
  }

  // ── 노이즈 여부 ───────────────────────────────────────────────────────────
  function isNoise(domNode, cls, id, text, score) {
    for (var i = 0; i < NOISE_CLS.length; i++) { if (NOISE_CLS[i].test(cls)) return true; }
    for (var j = 0; j < NOISE_ID.length;  j++) { if (NOISE_ID[j].test(id))   return true; }
    if (domNode && domNode.getAttribute) {
      if (domNode.getAttribute('aria-hidden') === 'true') return true;
      var ar = domNode.getAttribute('role');
      if (ar && NOISE_ARIA.has(ar)) return true;
    }
    for (var k = 0; k < NOISE_TEXT.length; k++) { if (NOISE_TEXT[k].test(text.trim())) return true; }
    if (score < 5) return true;
    return false;
  }

  // ── 쇼핑 구조화 데이터 추출 (virtualDom에서 활용) ──────────────────────────
  function extractShoppingData(feat, text, domNode) {
    // 가격
    var priceM = text.match(/([\d,]+)\s*원/);
    if (priceM) {
      feat._priceAmount = parseInt(priceM[1].replace(/,/g, ''));
      feat._priceText   = priceM[0];
    }
    // 원가 (취소선 가격)
    if (domNode) {
      var originalEl = domNode.querySelector && (
        domNode.querySelector('[class*="origin"]') ||
        domNode.querySelector('[class*="before"]') ||
        domNode.querySelector('del, s')
      );
      if (originalEl) {
        var origM = (originalEl.innerText || '').match(/([\d,]+)\s*원/);
        if (origM) feat._originalPrice = origM[0];
      }
    }
    // 할인율
    var discM = text.match(/(\d{1,2})\s*%\s*할인/);
    if (discM) feat._discountRate = discM[1];

    // 별점 — "점" 또는 "/5" suffix 우선, 날짜(2026.06.18) 오염 방지
    var ratingM =
      text.match(/([1-5])[.,](\d)\s*점/) ||
      text.match(/([1-5])[.,](\d)\s*\/\s*5/) ||
      text.match(/(?:^|[\s\n★])([1-5])[.,](\d)(?!\d)/m);
    if (ratingM) feat._rating = ratingM[1] + '.' + ratingM[2];

    // 리뷰 개수 — "개입/개당/개월" 등 단위명사 제외, 리뷰 키워드 인접 우선
    var reviewKeyM =
      text.match(/(?:리뷰|후기|평가)\s*([\d,]+)\s*개(?!입|당|월|년)/) ||
      text.match(/([\d,]+)\s*개(?!입|당|월|년)\s*(?:리뷰|후기|평가)/);
    if (reviewKeyM) {
      feat._reviewCount = parseInt(reviewKeyM[1].replace(/,/g, ''));
    } else {
      var reviewM = text.match(/([\d,]+)\s*개(?!입|당|월|년|일)/);
      if (reviewM && /리뷰|후기|평가|구매/.test(text)) {
        feat._reviewCount = parseInt(reviewM[1].replace(/,/g, ''));
      }
    }

    // 배송 정보
    feat._rocketDelivery = /로켓배송/.test(text);
    feat._freeDelivery   = /무료\s*배송|배송비\s*무료/.test(text);
    var delivM = text.match(/내일|모레|오늘|(\d{1,2}월\s*\d{1,2}일)/);
    if (delivM && /도착|배송|까지/.test(text)) feat._deliveryDate = delivM[0];

    // 품절 여부
    feat._outOfStock = /품절|재고\s*없|구매\s*불가/.test(text);
    feat._inStock    = /재고\s*있|구매\s*가능/.test(text);
  }

  // ── 메인 함수 — nodeFeatures → 래퍼 객체 배열 반환 ──────────────────────
  function calculateScores(nodeFeatures, options) {
    options = options || {};
    // GCE가 식별한 메인 콘텐츠 노드 (options.mainContentNode)
    var mainContentNode = options.mainContentNode || null;

    return (nodeFeatures || []).map(function(feat, idx) {
      var domNode  = feat._node;
      var tagUpper = (feat.tagName || '').toUpperCase();
      var text     = (feat.text || '').trim();
      var cls      = feat.className || '';
      var id       = feat.id       || '';
      var rect     = feat.rect     || {};
      var score    = 0;
      var reasons  = [];

      // 1. 태그 기본 점수
      var tagBase = TAG_SCORE[tagUpper] || 2;
      score += tagBase;
      if (tagBase >= 8) reasons.push('tag:' + tagUpper);

      // 2. 텍스트 키워드
      for (var j = 0; j < TEXT_SIGNALS.length; j++) {
        if (TEXT_SIGNALS[j].re.test(text)) {
          score += TEXT_SIGNALS[j].score;
          reasons.push('text:' + TEXT_SIGNALS[j].role);
        }
      }

      // 3. 클래스명 패턴
      for (var role in ROLE_CLASS) {
        for (var i = 0; i < ROLE_CLASS[role].length; i++) {
          if (ROLE_CLASS[role][i].test(cls)) {
            score += 16;
            reasons.push('cls:' + role);
            break;
          }
        }
      }

      // 4. 시맨틱 data / ARIA 속성
      if (domNode && domNode.getAttribute) {
        var ip = domNode.getAttribute('itemprop');
        if (ip === 'name')        { score += 22; reasons.push('itemprop:name');   }
        if (ip === 'price')       { score += 20; reasons.push('itemprop:price');  }
        if (ip === 'description') { score += 10; reasons.push('itemprop:desc');   }
        if (ip === 'ratingValue') { score += 12; reasons.push('itemprop:rating'); }
        if (domNode.hasAttribute && domNode.hasAttribute('data-price')) {
          score += 18; reasons.push('data-price');
        }
        // ARIA role 점수
        var ar = domNode.getAttribute('role');
        if (ar === 'main' || ar === 'article') { score += 10; reasons.push('aria:' + ar); }
        // <main> 안에 있으면 콘텐츠 핵심 영역 보너스
        if (domNode.closest && domNode.closest('main, [role="main"], #productDetailContent, .prod-detail-content')) {
          score += 12; reasons.push('inside:main');
        }
      }

      // 5. 위치/크기 점수
      var ps = posScore(rect);
      score += ps;
      if (ps > 5) reasons.push('pos:' + ps);

      // 6. 링크 밀도 패널티
      var dp = linkDensityPenalty(domNode, text.length);
      score += dp;
      if (dp < 0) reasons.push('linkDensity:' + dp);

      // 6-b. linkDensity feature 직접 활용 (domParser v2에서 계산된 값)
      if (typeof feat.linkDensity === 'number' && feat.linkDensity > 0.7) {
        score -= 8; reasons.push('feat:highLinkDensity');
      }
      if (typeof feat.textDensity === 'number' && feat.textDensity > 0.03) {
        score += 6; reasons.push('feat:highTextDensity');
      }

      // 6-c. GCE 메인 콘텐츠 보너스
      if (mainContentNode && domNode && mainContentNode.contains && mainContentNode.contains(domNode)) {
        score += 15; reasons.push('gce:inside-main');
      }

      // 7. 역할 감지
      var detectedRole = detectRole(domNode, tagUpper, text, cls) || feat._role || 'unknown';

      var finalScore = Math.max(0, score);
      var noisy = isNoise(domNode, cls, id, text, finalScore);

      // 8. 쇼핑 구조화 데이터 추출
      extractShoppingData(feat, text, domNode);

      feat.cdaScore = finalScore; // 하위호환

      return {
        cdaNodeId:    feat.cdaNodeId,
        features:     feat,
        score:        finalScore,
        role:         noisy ? 'noise' : (detectedRole || 'unknown'),
        isNoise:      noisy,
        reasons:      reasons,
        priorityRank: idx,
      };
    });
  }

  window.CDAHeuristic = {
    calculateScores: calculateScores,
  };

  console.log('[CDA][scoreCalculator] v2 — 다중 팩터 점수 + 역할 감지 + 노이즈 판별');
})();
