/**
 * src/audio-interface/reviewAnalyzer.js
 * 담당: 정연진
 *
 * 쿠팡 별점 + 리뷰 추출 + AI 분석
 * 전략 우선순위:
 *   별점/개수 - JSON-LD → 선택자 → DOM 텍스트 워크 → 페이지 전체 regex
 *   리뷰 텍스트 - 상품평 탭 클릭 → 스크롤 → 리스트 아이템 탐색 → 광범위 폴백
 */
(function () {
  'use strict';

  // ── TTS ──────────────────────────────────────────────────────────────────────
  function speak(text) {
    if (!text || !text.trim()) return;
    speechSynthesis.cancel();
    var utt = new SpeechSynthesisUtterance(text.trim());
    utt.lang = 'ko-KR'; utt.rate = 1.0;
    speechSynthesis.speak(utt);
    var el = document.getElementById('cda-briefing') || document.getElementById('cda-status-message');
    if (el) el.textContent = text.trim();
  }

  // ── 1순위: JSON-LD 구조화 데이터에서 별점/리뷰 수 추출 ─────────────────────
  function extractFromStructuredData() {
    var scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (var i = 0; i < scripts.length; i++) {
      try {
        var raw = scripts[i].textContent || scripts[i].innerHTML || '';
        var data = JSON.parse(raw);
        var items = Array.isArray(data) ? data : [data];
        for (var j = 0; j < items.length; j++) {
          var item = items[j];
          // 중첩 그래프 지원 (@graph)
          if (item['@graph']) items = items.concat(item['@graph']);
          if (item.aggregateRating) {
            var ar = item.aggregateRating;
            var rating = String(ar.ratingValue || ar['ratingValue'] || '').trim();
            var count  = String(ar.reviewCount  || ar.ratingCount   || '').trim();
            if (rating) {
              console.log('[CDA][reviewAnalyzer] JSON-LD 별점:', rating, '개수:', count);
              return { rating: rating, count: count };
            }
          }
        }
      } catch(e) {}
    }
    return null;
  }

  // ── 2순위: CSS 선택자 ────────────────────────────────────────────────────────
  var RATING_SELECTORS = [
    '.prod-rating__rate',
    '.ratingValue',
    '[itemprop="ratingValue"]',
    '.sdp-review__average__info__score__current',
    '[class*="ratingValue"]',
    '[class*="rating-value"]',
    '[class*="star-score"]',
    '.rating-star-num',
    '[class*="averageScore"]',
    '[class*="average-score"]',
    'em[class*="rating"]',
    'strong[class*="rating"]',
  ];

  var COUNT_SELECTORS = [
    '[itemprop="reviewCount"]',
    '[itemprop="ratingCount"]',
    '.sdp-review__average__info__count',
    '[class*="review-count"]',
    '[class*="reviewCount"]',
    '[class*="total-count"]',
    '.prod-rating__count',
  ];

  function extractStarRatingFromSelectors() {
    for (var i = 0; i < RATING_SELECTORS.length; i++) {
      try {
        var el = document.querySelector(RATING_SELECTORS[i]);
        if (!el) continue;
        var t = (el.innerText || el.textContent || el.getAttribute('content') || '').trim();
        var m = t.match(/([1-5][.,]\d)/);
        if (m) return m[1].replace(',', '.');
        m = t.match(/^([1-5])$/);
        if (m) return m[1] + '.0';
      } catch(e) {}
    }
    return null;
  }

  function extractCountFromSelectors() {
    for (var i = 0; i < COUNT_SELECTORS.length; i++) {
      try {
        var el = document.querySelector(COUNT_SELECTORS[i]);
        if (!el) continue;
        var t = (el.innerText || el.textContent || el.getAttribute('content') || '').trim();
        var m = t.match(/([\d,]+)/);
        if (m && parseInt(m[1].replace(/,/g, '')) > 0) return m[1];
      } catch(e) {}
    }
    return null;
  }

  // ── 3순위: DOM 텍스트 워크 ────────────────────────────────────────────────────
  function extractStarRatingFromDomWalk() {
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    var node;
    while ((node = walker.nextNode())) {
      var text = (node.textContent || '').trim();
      // "4.7" 같은 단독 소수
      if (/^[3-5]\.[0-9]$/.test(text)) {
        var el = node.parentElement;
        for (var d = 0; d < 6 && el && el !== document.body; d++) {
          var info = ((el.className || '') + ' ' + (el.id || '') + ' ' + (el.getAttribute('aria-label') || '')).toLowerCase();
          if (/rating|star|review|score|평점|별점|점수|리뷰/.test(info)) {
            console.log('[CDA][reviewAnalyzer] DOM 워크 별점:', text);
            return text;
          }
          el = el.parentElement;
        }
      }
    }
    return null;
  }

  // ── 4순위: 페이지 텍스트 regex ─────────────────────────────────────────────
  function extractStarRatingFromPageText() {
    var text = (document.body && document.body.innerText) || '';
    // "평점 4.7" 또는 "4.7점" 패턴
    var m = text.match(/평점\s*([3-5][.,]\d)/);
    if (m) return m[1].replace(',', '.');
    m = text.match(/([3-5][.,]\d)\s*점/);
    if (m) return m[1].replace(',', '.');
    return null;
  }

  function extractCountFromPageText() {
    var text = (document.body && document.body.innerText) || '';
    var m = text.match(/([\d,]+)\s*개의?\s*(?:리뷰|상품평|구매후기)/);
    if (m) return m[1];
    m = text.match(/(?:리뷰|상품평|구매후기)\s*([\d,]+)\s*개/);
    return m ? m[1] : null;
  }

  // ── 통합 별점/리뷰 수 추출 ───────────────────────────────────────────────────
  function extractRatingInfo() {
    // 1순위: JSON-LD
    var ld = extractFromStructuredData();
    if (ld && ld.rating) return ld;

    // 2순위: 선택자
    var rating = extractStarRatingFromSelectors();
    var count  = extractCountFromSelectors();

    // 3순위: DOM 워크
    if (!rating) rating = extractStarRatingFromDomWalk();

    // 4순위: 페이지 텍스트
    if (!rating) rating = extractStarRatingFromPageText();
    if (!count)  count  = extractCountFromPageText();

    console.log('[CDA][reviewAnalyzer] 별점:', rating, '리뷰 수:', count);
    return { rating: rating || null, count: count || null };
  }

  // ── 리뷰 탭 클릭 ─────────────────────────────────────────────────────────────
  var REVIEW_TAB_TEXTS = ['상품평', '리뷰', '구매후기', '평가', '리뷰/상품평'];

  function clickReviewTab() {
    // 텍스트로 찾기 (숫자 제거 후 매칭)
    var candidates = Array.from(document.querySelectorAll('a, button, li[role="tab"], div[role="tab"], span[role="tab"], [class*="tab"]'));
    var found = candidates.find(function(el) {
      var t = (el.innerText || el.textContent || '').trim().replace(/[\s\(\d,\)]+$/, '').trim();
      return REVIEW_TAB_TEXTS.indexOf(t) >= 0;
    });
    if (found) { found.click(); return true; }

    // href로 찾기
    var byHref = document.querySelector('[href="#sdpReview"], [href*="#review"], [href*="review"]');
    if (byHref) { byHref.click(); return true; }

    return false;
  }

  // ── 리뷰 섹션 루트 찾기 ──────────────────────────────────────────────────────
  function findReviewSection() {
    return document.querySelector('#sdpReview') ||
           document.querySelector('[id*="sdpReview"]') ||
           document.querySelector('[id*="review"]') ||
           document.querySelector('[class*="sdp-review"]') ||
           document.querySelector('[class*="review-section"]') ||
           document.querySelector('[class*="reviewSection"]');
  }

  // ── 리뷰 텍스트 추출 ─────────────────────────────────────────────────────────
  // 전략: 리뷰 섹션 내의 실제 리뷰 내용 블록만 추출
  var REVIEW_ITEM_SELECTORS = [
    // 쿠팡 정밀 선택자 (최우선) — 본문 텍스트만
    '.sdp-review__article__list__review__content',
    '.sdp-review__article__list__review__content__wrap',
    '[class*="sdp-review__article__list__review__con"]',
    // 일반 리뷰 본문
    '[class*="reviewContent"]',
    '[class*="review-content"]',
    '[class*="review_content"]',
    '[class*="reviewText"]',
    '[class*="review-text"]',
    '[class*="review_text"]',
    '[class*="reviewBody"]',
    '[class*="review-body"]',
    '[class*="opinion-content"]',
  ];

  function extractReviewTexts() {
    // 1차: 정밀 선택자
    for (var s = 0; s < REVIEW_ITEM_SELECTORS.length; s++) {
      try {
        var els = document.querySelectorAll(REVIEW_ITEM_SELECTORS[s]);
        if (els.length < 1) continue;
        var texts = [];
        for (var i = 0; i < els.length; i++) {
          var t = (els[i].innerText || els[i].textContent || '').replace(/\s+/g, ' ').trim();
          if (isGoodReviewText(t)) texts.push(t);
        }
        var unique = dedupe(texts);
        if (unique.length >= 2) {
          console.log('[CDA][reviewAnalyzer] 선택자로 리뷰 추출:', unique.length, '개 (selector:', REVIEW_ITEM_SELECTORS[s] + ')');
          return unique.slice(0, 5);
        }
      } catch(e) {}
    }

    // 2차: 리뷰 섹션 내 li/p/article 탐색
    var section = findReviewSection();
    if (section) {
      var blockEls = section.querySelectorAll('li, p, article, [class*="item"], [class*="card"]');
      var texts2 = [];
      for (var j = 0; j < blockEls.length; j++) {
        // 직접 텍스트 노드 합산 (자식 중복 방지)
        var direct = '';
        blockEls[j].childNodes.forEach(function(node) {
          if (node.nodeType === 3) direct += node.textContent;
        });
        direct = direct.replace(/\s+/g, ' ').trim();
        // innerText도 시도
        var full = (blockEls[j].innerText || '').replace(/\s+/g, ' ').trim();
        var candidate = direct.length > 20 ? direct : full;
        if (isGoodReviewText(candidate)) texts2.push(candidate);
      }
      var unique2 = dedupe(texts2);
      if (unique2.length >= 2) {
        console.log('[CDA][reviewAnalyzer] 섹션 내 블록 탐색 리뷰:', unique2.length, '개');
        return unique2.slice(0, 5);
      }
    }

    // 3차: 페이지 하단 전체에서 한국어 텍스트 블록 탐색
    var allBlocks = document.querySelectorAll('p, li');
    var texts3 = [];
    for (var k = 0; k < allBlocks.length; k++) {
      var t = (allBlocks[k].innerText || '').replace(/\s+/g, ' ').trim();
      if (isGoodReviewText(t)) texts3.push(t);
    }
    var unique3 = dedupe(texts3);
    console.log('[CDA][reviewAnalyzer] 전체 페이지 탐색 리뷰:', unique3.length, '개');
    return unique3.slice(0, 5);
  }

  var REVIEW_NOISE = [
    /동일한 상품에 대해/,
    /상품리뷰 운영원칙/,
    /판매자는 다를 수 있/,
    /신고하기/,
    /도움이 됐어요/,
    /도움이 되었어요/,
    /명에게 도움/,
    /구매|리뷰 작성일|판매자:/,
    /^\d{4}\.\d{2}\.\d{2}/,
    /^(원|배송|로켓|쿠팡|홈|마이|카트|찜|공유|신고|답변|TOP\d)/,
    /^\d+[,\d]*원$/,
  ];

  function isGoodReviewText(t) {
    if (!t || t.length < 40 || t.length > 1000) return false;
    if (!/[가-힣]{6,}/.test(t)) return false;
    for (var i = 0; i < REVIEW_NOISE.length; i++) {
      if (REVIEW_NOISE[i].test(t)) return false;
    }
    return true;
  }

  function dedupe(arr) {
    return arr.filter(function(v, i, a) { return a.indexOf(v) === i; });
  }

  // ── 리뷰 섹션 원시 텍스트 추출 (선택자 실패 시 폴백) ────────────────────────
  function extractRawReviewText() {
    var section = findReviewSection() ||
      document.querySelector('#sdpReview') ||
      document.querySelector('[id*="review"]');
    if (!section) return '';
    var text = (section.innerText || section.textContent || '').replace(/\s+/g, ' ').trim();
    // 짧은 UI 텍스트 걸러내고 한국어 문장만
    var lines = text.split(/(?<=[.!?])\s+|[\n]+/).filter(function(line) {
      line = line.trim();
      return line.length > 15 && /[가-힣]{4,}/.test(line) &&
        !/^(원|배송|로켓|쿠팡|홈|마이|카트|찜|공유|신고|답변|도움이)/.test(line);
    });
    return lines.slice(0, 30).join(' ').slice(0, 2500);
  }

  // ── 탭 클릭 → 스크롤 → 재시도 추출 ─────────────────────────────────────────
  function scrollAndExtract(callback) {
    clickReviewTab();

    setTimeout(function() {
      var sec = findReviewSection();
      if (sec) {
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: document.body.scrollHeight * 0.65, behavior: 'smooth' });
      }

      var tries = 0;
      function tryExtract() {
        var reviews = extractReviewTexts();
        if (reviews.length >= 2) { callback(reviews, ''); return; }
        if (tries >= 7) {
          // 개별 추출 실패 → 섹션 원시 텍스트 폴백
          var rawText = extractRawReviewText();
          callback([], rawText);
          return;
        }
        tries++;
        window.scrollBy({ top: 500, behavior: 'smooth' });
        setTimeout(tryExtract, 1500);
      }
      setTimeout(tryExtract, 1500);
    }, 1500);
  }

  // ── 키워드 분석 폴백 (API 없을 때) ──────────────────────────────────────────
  var POS_KW = ['좋아', '좋은', '만족', '추천', '최고', '빠른', '빠름', '튼튼', '괜찮', '훌륭', '편리', '완벽', '가성비', '예쁜', '딱', '대박'];
  var NEG_KW = ['별로', '실망', '불만', '불편', '느린', '느림', '깨진', '파손', '환불', '반품', '후회', '최악', '불량', '아쉬', '비싼', '작은'];

  function topKeywords(reviews, kwList) {
    var freq = {};
    reviews.forEach(function(r) {
      kwList.forEach(function(k) { if (r.includes(k)) freq[k] = (freq[k] || 0) + 1; });
    });
    return Object.entries(freq)
      .sort(function(a, b) { return b[1] - a[1]; })
      .slice(0, 3)
      .map(function(e) { return e[0]; });
  }

  function fallbackAnalysis(reviews, rating, count) {
    var msg = '';
    if (rating) msg += '5점 만점에 ' + rating + '점';
    if (count)  msg += (msg ? ', ' : '') + '리뷰 ' + count + '개';
    if (msg) msg += '입니다. ';

    if (reviews.length > 0) {
      var pos = topKeywords(reviews, POS_KW);
      var neg = topKeywords(reviews, NEG_KW);
      msg += '상위 ' + reviews.length + '개 리뷰 분석: ';
      if (pos.length) msg += '장점은 ' + pos.join(', ') + '. ';
      if (neg.length) msg += '단점은 ' + neg.join(', ') + '. ';
      if (!pos.length && !neg.length) msg += '두드러진 키워드를 찾지 못했습니다.';
    }

    speak(msg || '리뷰 정보를 불러오지 못했습니다.');
  }

  // ── Claude AI 분석 ────────────────────────────────────────────────────────────
  function analyzeWithAI(reviews, rating, count, rawText) {
    var ratingLine = '';
    if (rating) ratingLine += '전체 평점: 5점 만점에 ' + rating + '점';
    if (count)  ratingLine += (ratingLine ? ', ' : '') + '총 리뷰 ' + count + '개';

    var ANALYSIS_INSTRUCTION =
      '여러 리뷰에서 공통으로 언급되는 내용을 기준으로 분석하세요.\n' +
      '키워드 한 단어만 나열하지 말고, 왜 좋은지·왜 불편한지 구체적인 이유를 포함하세요.\n' +
      '음성으로 읽기 좋게 자연스러운 한국어로만 답하세요. 다른 말은 절대 추가하지 마세요.\n\n' +
      '장점: (여러 리뷰에서 공통적으로 칭찬한 점과 이유를 2~3가지)\n' +
      '단점: (여러 리뷰에서 공통적으로 불만인 점과 이유를 1~2가지)\n' +
      '총평: (이 상품이 어떤 사람에게 적합한지 한 문장으로)';

    var prompt;
    if (reviews.length > 0) {
      prompt =
        '당신은 시각장애인을 위한 쇼핑 보조 AI입니다.\n' +
        (ratingLine ? '[상품 평점 정보]\n' + ratingLine + '\n\n' : '') +
        '[구매자 리뷰 ' + reviews.length + '개]\n' +
        reviews.map(function(r, i) { return (i+1) + '. ' + r; }).join('\n') + '\n\n' +
        ANALYSIS_INSTRUCTION;
    } else {
      prompt =
        '당신은 시각장애인을 위한 쇼핑 보조 AI입니다.\n' +
        (ratingLine ? '[상품 평점 정보]\n' + ratingLine + '\n\n' : '') +
        '아래는 쿠팡 상품평 섹션의 텍스트입니다. 실제 구매자 리뷰를 파악하여 분석해주세요.\n\n' +
        '[상품평 섹션]\n' + (rawText || '(내용 없음)') + '\n\n' +
        ANALYSIS_INSTRUCTION;
    }

    console.log('[CDA][review] AI 요청 전송. 리뷰수:', reviews.length, '/ 프롬프트 앞부분:', prompt.slice(0, 100));
    chrome.runtime.sendMessage(
      { type: 'CDA_CLAUDE_REVIEW', reviews: reviews, apiKey: '__use_storage__', prompt: prompt },
      function(response) {
        if (chrome.runtime.lastError) {
          console.error('[CDA][review] 메시지 전송 오류:', chrome.runtime.lastError.message);
          fallbackAnalysis(reviews, rating, count);
          return;
        }
        console.log('[CDA][review] AI 응답:', response);
        if (response && response.success) {
          var prefix = '';
          if (rating) prefix += '5점 만점에 ' + rating + '점';
          if (count)  prefix += (prefix ? ', ' : '') + '리뷰 ' + count + '개입니다. ';
          speak('AI가 요약한 리뷰 정보입니다. ' + prefix + response.text);
        } else {
          console.error('[CDA][review] AI 응답 실패:', response && response.error);
          fallbackAnalysis(reviews, rating, count);
        }
      }
    );
  }

  // ── 카테고리별 만족도 추출 ────────────────────────────────────────────────────
  function extractCategoryStats() {
    var cats = [];
    var selectors = [
      '.sdp-review__tag-feedback__item',
      '[class*="tag-feedback"] li',
      '[class*="tag-feedback"] > *',
      '[class*="review-keyword"] li',
    ];
    for (var s = 0; s < selectors.length; s++) {
      try {
        var items = document.querySelectorAll(selectors[s]);
        if (!items.length) continue;
        for (var i = 0; i < items.length; i++) {
          var txt = (items[i].innerText || items[i].textContent || '').trim();
          var m = txt.match(/^(.+?)[\s\n]+(\d+)%/);
          if (m && m[1] && m[2]) {
            var label = String(m[1]).trim().replace(/이\s*좋아요$|이\s*아쉬워요$/,'').replace(/이$/,'').trim();
            var pct = parseInt(m[2]);
            if (label && pct > 0 && pct <= 100) cats.push(label + ' ' + pct + '퍼센트');
          }
        }
        if (cats.length) break;
      } catch(e) {}
    }
    return cats;
  }

  // ── 메인 함수 ─────────────────────────────────────────────────────────────────
  function analyzeAndSpeak() {
    console.log('[CDA][review] analyzeAndSpeak 시작');
    // 별점/리뷰 수 즉시 추출 후 먼저 읽기
    var info = extractRatingInfo();
    var rating = info.rating;
    var count  = info.count;
    console.log('[CDA][review] 별점:', rating, '/ 리뷰 수:', count);

    var instant = '';
    if (rating) instant += '5점 만점에 ' + rating + '점';
    if (count)  instant += (instant ? '. ' : '') + '총 리뷰 ' + count + '개';

    // 카테고리별 만족도 (디자인, 착용감, 음질 등 %)
    var catStats = extractCategoryStats();
    var catMsg = catStats.length > 0 ? '항목별 만족도입니다. ' + catStats.join('. ') + '.' : '';

    var firstMsg = instant + (catMsg ? (instant ? ' ' : '') + catMsg : '');
    if (firstMsg) {
      speak(firstMsg + ' 리뷰 내용을 불러오는 중입니다. 잠시만 기다려주세요.');
    } else {
      speak('별점 정보를 찾지 못했습니다. 리뷰를 불러오는 중입니다. 잠시만 기다려주세요.');
    }

    // 리뷰 텍스트 추출 → AI 분석
    scrollAndExtract(function(reviews, rawText) {
      console.log('[CDA][review] 추출된 리뷰 수:', reviews.length, '/ rawText 길이:', rawText ? rawText.length : 0);
      console.log('[CDA][review] 리뷰 목록:', reviews);
      if (reviews.length === 0 && !rawText) {
        if (instant) {
          speak(instant + (catMsg ? ' ' + catMsg : '') + ' 리뷰 텍스트는 불러오지 못했습니다. 상품평 탭을 직접 클릭한 후 다시 시도해주세요.');
        } else {
          speak('리뷰를 찾지 못했습니다. 상품 상세 페이지의 상품평 탭에서 실행해주세요.');
        }
        return;
      }

      var cnt = reviews.length > 0 ? '상위 ' + reviews.length + '개 리뷰를' : '리뷰 섹션을';
      speak(cnt + ' AI로 분석합니다. 잠시만 기다려주세요.');
      analyzeWithAI(reviews, rating, count, rawText);
    });
  }

  window.CDAReviewAnalyzer = {
    extractRatingInfo:    extractRatingInfo,
    extractReviewTexts:   extractReviewTexts,
    extractCategoryStats: extractCategoryStats,
    analyzeAndSpeak:      analyzeAndSpeak,
    debug: function() {
      console.log('=== [CDA] 리뷰 디버그 시작 ===');
      console.log('[1] 별점 정보:', extractRatingInfo());
      var reviews = extractReviewTexts();
      console.log('[2] 추출된 리뷰 (' + reviews.length + '개):', reviews);
      var raw = extractRawReviewText();
      console.log('[3] rawText 길이:', raw.length, '/ 앞부분:', raw.slice(0, 200));
      chrome.runtime.sendMessage(
        { type: 'CDA_CLAUDE_REVIEW', reviews: ['테스트 리뷰입니다. 상품이 좋아요.'], apiKey: '__use_storage__', prompt: '테스트입니다. "OK"라고만 한국어로 답하세요.' },
        function(res) {
          if (chrome.runtime.lastError) {
            console.error('[4] 메시지 오류:', chrome.runtime.lastError.message);
          } else {
            console.log('[4] AI 통신 테스트 결과:', res);
          }
        }
      );
    },
  };

  console.log('[CDA][reviewAnalyzer] v4 — JSON-LD 우선 + DOM 워크 + 상위 5개 AI 분석');
})();
