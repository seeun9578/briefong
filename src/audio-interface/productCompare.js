/**
 * src/audio-interface/productCompare.js
 * 다중 상품 비교 + 추천 + 자연어 필터
 *
 * 참고: InstaFetch (Prakash et al., PACM HCI 2024) — 목록 단계에서
 *       각 상품의 핵심 속성을 미리 추출해 "왔다갔다" 없이 비교 가능하게 함
 *
 * 공개 API:
 *   CDAProductCompare.buildComparisonText(products)   → TTS 낭독용 비교 텍스트
 *   CDAProductCompare.filterByCondition(products, nl) → 자연어 조건 필터
 *   CDAProductCompare.recommend(products)             → 단순 추천 (가격·평점·배송)
 *   CDAProductCompare.compareWithAI(products)         → Claude AI 비교 분석
 */
(function () {
  'use strict';

  function speak(text) {
    if (!text) return;
    speechSynthesis.cancel();
    var utt = new SpeechSynthesisUtterance(text.trim());
    utt.lang = 'ko-KR'; utt.rate = 1.0;
    speechSynthesis.speak(utt);
    var el = document.getElementById('cda-briefing') || document.getElementById('cda-status-message');
    if (el) el.textContent = text.trim();
  }

  // ── 가격 숫자 파싱 ───────────────────────────────────────────────────────────
  function parsePrice(priceStr) {
    if (!priceStr) return null;
    var m = (priceStr || '').replace(/,/g, '').match(/(\d+)/);
    return m ? parseInt(m[1]) : null;
  }

  // ── 평점 숫자 파싱 ───────────────────────────────────────────────────────────
  function parseRating(ratingStr) {
    if (!ratingStr) return null;
    var m = (ratingStr || '').match(/([1-5][.,]\d)/);
    if (m) return parseFloat(m[1].replace(',', '.'));
    m = (ratingStr || '').match(/^([1-5])$/);
    return m ? parseFloat(m[1]) : null;
  }

  // ── 상품 속성 정규화 ─────────────────────────────────────────────────────────
  function normalizeProduct(p, index) {
    return {
      index:         index + 1,
      title:         (p.title || '상품 ' + (index + 1)).slice(0, 50),
      price:         p.price  || '',
      rating:        p.rating || '',
      reviewCount:   p.reviewCount || '',
      delivery:      p.delivery || '',
      url:           p.url    || '',
      _priceAmount:  parsePrice(p.price),
      _rating:       parseRating(p.rating),
      _rocketDelivery: /로켓배송/.test(p.delivery || p.title || ''),
      _freeDelivery:   /무료배송|배송비\s*무료/.test(p.delivery || ''),
    };
  }

  // ── 비교 테이블 텍스트 생성 (TTS 낭독용) ────────────────────────────────────
  function buildComparisonText(rawProducts) {
    if (!rawProducts || rawProducts.length === 0) {
      return '비교할 상품이 없습니다.';
    }

    var products = rawProducts.map(normalizeProduct);
    var lines    = ['상품 ' + products.length + '개 비교 결과입니다.'];

    products.forEach(function(p) {
      var line = p.index + '번: ' + p.title;
      if (p.price)    line += ', 가격 ' + p.price;
      if (p._rating)  line += ', 5점 만점에 ' + p._rating + '점';
      if (p.reviewCount) line += ', 리뷰 ' + p.reviewCount + '개';
      if (p._rocketDelivery) line += ', 로켓배송';
      else if (p._freeDelivery) line += ', 무료배송';
      lines.push(line);
    });

    // ── 자동 추천 ────────────────────────────────────────────────────────────
    var rec = recommend(products);
    if (rec.cheapest)  lines.push('가장 저렴한 상품은 ' + rec.cheapest.index + '번 ' + rec.cheapest.title + '입니다.');
    if (rec.topRated)  lines.push('평점이 가장 높은 상품은 ' + rec.topRated.index + '번 ' + rec.topRated.title + '입니다.');
    if (rec.bestValue) lines.push('가성비 추천 상품은 ' + rec.bestValue.index + '번 ' + rec.bestValue.title + '입니다.');

    return lines.join(' ');
  }

  // ── 자연어 조건 필터 ─────────────────────────────────────────────────────────
  // 예: "3만원 이하 로켓배송", "평점 4점 이상", "무료배송만"
  function filterByCondition(rawProducts, nlCondition) {
    if (!rawProducts || !nlCondition) return rawProducts || [];
    var products = rawProducts.map(normalizeProduct);
    var cond     = nlCondition;

    // 가격 조건
    var maxPriceM = cond.match(/(\d+)\s*만원\s*이하/);
    var minPriceM = cond.match(/(\d+)\s*만원\s*이상/);
    var maxPrice  = maxPriceM ? parseInt(maxPriceM[1]) * 10000 : null;
    var minPrice  = minPriceM ? parseInt(minPriceM[1]) * 10000 : null;

    // 평점 조건
    var minRatingM = cond.match(/([3-5][.,]?\d*)\s*점?\s*이상/);
    var minRating  = minRatingM ? parseFloat(minRatingM[1].replace(',', '.')) : null;

    // 배송 조건
    var onlyRocket = /로켓배송/.test(cond);
    var onlyFree   = /무료배송/.test(cond);

    var filtered = products.filter(function(p) {
      if (maxPrice  !== null && p._priceAmount && p._priceAmount > maxPrice)   return false;
      if (minPrice  !== null && p._priceAmount && p._priceAmount < minPrice)   return false;
      if (minRating !== null && p._rating      && p._rating      < minRating)  return false;
      if (onlyRocket && !p._rocketDelivery)  return false;
      if (onlyFree   && !p._freeDelivery)    return false;
      return true;
    });

    console.log('[CDA][productCompare] 필터 "' + nlCondition + '": ' + rawProducts.length + ' → ' + filtered.length);
    return filtered;
  }

  // ── 단순 추천 로직 ──────────────────────────────────────────────────────────
  function recommend(products) {
    var normalized = products[0] && products[0].index
      ? products                              // 이미 정규화됨
      : products.map(normalizeProduct);

    var withPrice  = normalized.filter(function(p) { return p._priceAmount; });
    var withRating = normalized.filter(function(p) { return p._rating; });

    var cheapest  = withPrice.length  > 1 ? withPrice.reduce(function(a, b)  { return a._priceAmount  < b._priceAmount  ? a : b; }) : null;
    var topRated  = withRating.length > 1 ? withRating.reduce(function(a, b) { return a._rating > b._rating ? a : b; }) : null;

    // 가성비: 평점/가격 비율 (낮을수록 비쌈)
    var withBoth  = normalized.filter(function(p) { return p._priceAmount && p._rating; });
    var bestValue = withBoth.length > 1
      ? withBoth.reduce(function(a, b) {
          return (a._rating / a._priceAmount) > (b._rating / b._priceAmount) ? a : b;
        })
      : null;

    return { cheapest: cheapest, topRated: topRated, bestValue: bestValue };
  }

  // ── Claude AI 비교 분석 ─────────────────────────────────────────────────────
  function compareWithAI(rawProducts, callback) {
    var products = rawProducts.map(normalizeProduct);

    var productList = products.map(function(p) {
      var line = p.index + '번: ' + p.title;
      if (p.price)    line += ' / 가격 ' + p.price;
      if (p._rating)  line += ' / 평점 ' + p._rating + '점';
      if (p._rocketDelivery) line += ' / 로켓배송';
      return line;
    }).join('\n');

    var prompt =
      '당신은 시각장애인을 위한 쇼핑 보조 AI입니다.\n' +
      '다음 ' + products.length + '개 상품을 비교해서 음성으로 읽기 좋은 한국어로 답해주세요.\n' +
      '각 상품의 핵심 장점 1가지, 단점 1가지를 1문장씩 말하고, 마지막에 추천 상품 1개를 선정하고 이유를 말하세요.\n' +
      '전체 5문장 이내로 간결하게. 다른 말은 하지 마세요.\n\n' +
      productList;

    speak('상품 ' + products.length + '개를 AI로 비교 분석합니다. 잠시만 기다려주세요.');

    chrome.runtime.sendMessage(
      { type: 'CDA_BATCH_REVIEW', directPrompt: prompt },
      function(response) {
        if (chrome.runtime.lastError) {
          var fallback = buildComparisonText(rawProducts);
          speak(fallback);
          if (callback) callback(null, fallback);
          return;
        }
        if (response && response.success) {
          var result = 'AI 비교 분석 결과입니다. ' + response.summary;
          speak(result);
          if (callback) callback(null, result);
        } else {
          var fallback2 = buildComparisonText(rawProducts);
          speak(fallback2);
          if (callback) callback(null, fallback2);
        }
      }
    );
  }

  // ── 검색 결과에서 상품 비교 실행 (voiceCommands에서 호출) ───────────────────
  function compareCurrentResults(useAI) {
    if (!window.CDASearchAssist) {
      speak('검색 결과 페이지에서만 비교가 가능합니다.');
      return;
    }
    var results = window.CDASearchAssist.getResults();
    if (!results || results.length < 2) {
      speak('비교할 상품이 2개 이상 필요합니다. 먼저 검색해주세요.');
      return;
    }

    if (useAI !== false) {
      compareWithAI(results, null);
    } else {
      speak(buildComparisonText(results));
    }
  }

  window.CDAProductCompare = {
    buildComparisonText:    buildComparisonText,
    filterByCondition:      filterByCondition,
    recommend:              recommend,
    compareWithAI:          compareWithAI,
    compareCurrentResults:  compareCurrentResults,
  };

  console.log('[CDA][productCompare] v1 — 비교 테이블 + 자연어 필터 + AI 분석 로드 완료');
})();
