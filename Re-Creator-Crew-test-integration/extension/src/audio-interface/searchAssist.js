/**
 * src/audio-interface/searchAssist.js
 * 담당: 정연진
 */
(function () {
  'use strict';

  var _results        = [];
  var _currentIndex   = -1; // 현재 이동한 상품 인덱스 (0-based)

  // ── Storage 저장 키 ──────────────────────────────────────────────────────
  var STORAGE_KEY = 'cdaSearchResults';
  var INDEX_KEY   = 'cdaCurrentProductIndex';

  function speak(text) {
    if (!text) return;
    speechSynthesis.cancel();
    var utt = new SpeechSynthesisUtterance(text.trim());
    utt.lang = 'ko-KR'; utt.rate = 1.05;
    speechSynthesis.speak(utt);
  }

  function isSearchPage() {
    return /coupang\.com\/(np\/search|np\/categories|np\/campaigns)/.test(window.location.href);
  }

  // ── 정렬 버튼 클릭 (실제 Coupang DOM 버튼) ───────────────────────────────
  function clickSortButton(label) {
    var all = Array.from(document.querySelectorAll('a, button, li, span'));
    var btn = all.find(function (el) {
      return (el.innerText || el.textContent || '').trim() === label;
    });
    if (btn) { btn.click(); return true; }
    return false;
  }

  // ── 상품 목록 추출 ────────────────────────────────────────────────────────
  function extractResults() {
    var results = [];
    var seen    = new Set();

    var itemCandidates = [];
    var itemSelectors = [
      'li[class*="search-product-item"]',
      'li[class*="SearchProduct"]',
      'li[class*="searchProduct"]',
      'li[class*="ProductCard"]',
      'li[class*="product-item"]',
      'ul[class*="search"] li',
      'ul[class*="product"] li',
    ];
    for (var s = 0; s < itemSelectors.length; s++) {
      try {
        var found = Array.from(document.querySelectorAll(itemSelectors[s]));
        if (found.length >= 2) { itemCandidates = found; break; }
      } catch(e) {}
    }

    // 링크 역추적 폴백
    if (itemCandidates.length < 2) {
      var links = Array.from(document.querySelectorAll('a[href*="/vp/products/"], a[href*="/products/"], a[href*="/dp/"]'));
      if (links.length >= 2) {
        var liSet = new Set();
        links.forEach(function (a) {
          var node = a;
          for (var up = 0; up < 6; up++) {
            node = node.parentElement;
            if (!node) break;
            if (node.tagName === 'LI') { liSet.add(node); break; }
          }
        });
        itemCandidates = liSet.size >= 2 ? Array.from(liSet) : links;
      }
    }

    for (var i = 0; i < Math.min(itemCandidates.length, 5); i++) {
      var item = itemCandidates[i];
      if (!item || !item.offsetWidth) continue;

      var linkEl = null;
      var ls = ['a[href*="/vp/products/"]','a[href*="/products/"]','a[href*="/dp/"]'];
      for (var l = 0; l < ls.length; l++) {
        linkEl = item.tagName === 'A' ? item : item.querySelector(ls[l]);
        if (linkEl && linkEl.href) break;
      }
      if (!linkEl || !linkEl.href) continue;

      var href = linkEl.href;
      if (seen.has(href)) continue;
      seen.add(href);

      var priceStr    = extractPrice(item);
      var priceNum    = priceStr ? parseInt((priceStr.replace(/,/g,'')).match(/\d+/) || 0) : null;
      var ratingStr   = extractRating(item);
      var ratingNum   = ratingStr ? parseFloat(ratingStr) : null;
      var reviewCnt   = extractReviewCount(item);
      var rocket      = /로켓배송/.test(item.innerText || '');
      var freeDeliv   = /무료배송|배송비\s*무료/.test(item.innerText || '');

      results.push({
        index:           results.length + 1,
        title:           extractTitle(item),
        price:           priceStr,
        rating:          ratingStr,
        reviewCount:     reviewCnt,
        delivery:        rocket ? '로켓배송' : (freeDeliv ? '무료배송' : ''),
        url:             href,
        _priceAmount:    priceNum,
        _rating:         ratingNum,
        _rocketDelivery: rocket,
        _freeDelivery:   freeDeliv,
      });
    }
    return results;
  }

  function extractTitle(item) {
    var sels = ['[class*="name"]','[class*="title"]','strong','h3','h2'];
    for (var i = 0; i < sels.length; i++) {
      try {
        var el = item.tagName === 'A' ? item : item.querySelector(sels[i]);
        if (el) {
          var t = (el.innerText || el.textContent || '').trim();
          if (t.length > 4 && /[가-힣a-zA-Z0-9]/.test(t)) return t.slice(0, 60);
        }
      } catch(e) {}
    }
    var lines = (item.innerText || '').split('\n').map(function(l){return l.trim();});
    return (lines.find(function(l){ return l.length > 4 && /[가-힣]/.test(l); }) || '').slice(0, 60);
  }

  function extractPrice(item) {
    var sels = ['[class*="price-value"]','[class*="finalPrice"]','[class*="sale-price"]','[class*="Price"]'];
    for (var i = 0; i < sels.length; i++) {
      try {
        var el = item.querySelector(sels[i]);
        if (el) {
          var t = (el.innerText || el.textContent || '').replace(/\s+/g,' ').trim();
          if (t && /\d/.test(t)) return t;
        }
      } catch(e) {}
    }
    var m = (item.innerText || '').match(/[\d,]+원/);
    return m ? m[0] : '';
  }

  function extractRating(item) {
    var sels = ['em[class*="rating"]','[class*="ratingValue"]','[class*="rating"]'];
    for (var i = 0; i < sels.length; i++) {
      try {
        var el = item.querySelector(sels[i]);
        if (el) {
          var t = (el.innerText || el.textContent || '').trim();
          if (t && /[\d.]/.test(t)) return t;
        }
      } catch(e) {}
    }
    return '';
  }

  function extractReviewCount(item) {
    var sels = ['[class*="review-count"]','[class*="reviewCount"]','[class*="rating-count"]'];
    for (var i = 0; i < sels.length; i++) {
      try {
        var el = item.querySelector(sels[i]);
        if (el) {
          var t = (el.innerText || '').trim();
          var m = t.match(/([\d,]+)/);
          if (m) return m[1];
        }
      } catch(e) {}
    }
    // 텍스트에서 "(1,234)" 패턴 탐색
    var m2 = (item.innerText || '').match(/\(([\d,]+)\)/);
    return m2 ? m2[1] : '';
  }

  // ── 결과 낭독 ─────────────────────────────────────────────────────────────
  function announceResults(results, sortLabel) {
    if (!results || !results.length) {
      speak('검색 결과를 찾지 못했습니다. 스페이스바를 누르고 목록 읽어줘 라고 해보세요.');
      return;
    }
    var text = (sortLabel ? sortLabel + '으로 정렬했습니다. ' : '') +
               '상위 ' + results.length + '가지 상품입니다. ';
    results.forEach(function (r) {
      text += r.index + '번: ' + r.title +
              (r.price  ? ', ' + r.price   : '') +
              (r.rating ? ', 5점 만점에 ' + r.rating + '점' : '') +
              (r._rocketDelivery ? ', 로켓배송' : '') + '. ';
    });
    text += '번호를 말하면 이동합니다.';
    speak(text);
  }

  // ── 정렬 (URL 파라미터 직접 변경 — 버튼 클릭보다 신뢰성 높음) ─────────────
  function applySortUrl(sorter, label) {
    speak(label + '으로 정렬합니다. 잠시만 기다려주세요.');
    setTimeout(function() {
      try {
        var url = new URL(window.location.href);
        url.searchParams.set('sorter', sorter);
        // 정렬 후 새 페이지에서 오버레이 자동 실행
        chrome.storage.local.set({ cdaAutoOverlay: true });
        window.location.href = url.toString();
      } catch(e) {
        // URL 조작 실패 시 버튼 클릭 폴백
        var found = clickSortButton(label);
        if (!found) speak('정렬 버튼을 찾지 못했습니다.');
      }
    }, 800);
  }

  function sortByPrice()  { applySortUrl('salePriceAsc', '가격 낮은 순'); }
  function sortByRating() { applySortUrl('ratingDesc',   '별점 높은 순'); }

  // ── 상품 이동 ─────────────────────────────────────────────────────────────
  function getOrdinalLabel(index) {
    var labels = ['첫 번째', '두 번째', '세 번째', '네 번째', '다섯 번째'];
    return labels[index - 1] || index + '번째';
  }

  function navigateTo(index) {
    if (!_results.length) _results = extractResults();
    var r = _results[index - 1];
    var ordinal = getOrdinalLabel(index);
    if (!r) { speak(ordinal + ' 상품이 없습니다. 목록 읽어줘 라고 해보세요.'); return; }
    _currentIndex = index - 1;
    // 검색 결과 저장 후 이동
    try {
      chrome.storage.local.set({ [STORAGE_KEY]: _results, [INDEX_KEY]: _currentIndex });
    } catch(e) {}
    speak(ordinal + ' 상품, ' + r.title + '으로 이동합니다.');
    setTimeout(function () { window.location.href = r.url; }, 900);
  }

  // N번 상품 이동 + 도착 후 자동 리뷰 분석
  function navigateToAndReview(index) {
    if (!_results.length) _results = extractResults();
    var r = _results[index - 1];
    var ordinal = getOrdinalLabel(index);
    if (!r) { speak(ordinal + ' 상품이 없습니다.'); return; }
    _currentIndex = index - 1;
    speak(ordinal + ' 상품, ' + r.title + ' 리뷰를 분석합니다. 상품 페이지로 이동합니다.');
    try {
      chrome.storage.local.set({
        [STORAGE_KEY]:  _results,
        [INDEX_KEY]:    _currentIndex,
        cdaAutoReview:  true,
      });
    } catch(e) {}
    setTimeout(function () { window.location.href = r.url; }, 1000);
  }

  // ── 상위 5개 AI 비교 (추출된 데이터 기반 — HTML fetch 없음) ─────────────
  function analyzeTop5() {
    if (!_results.length) { speak('먼저 검색 결과를 불러오세요.'); return; }

    chrome.storage.local.get(['cdaApiKey'], function (result) {
      var key = result.cdaApiKey;
      var items = _results.slice(0, 5);

      if (!key) {
        // API 없으면 단순 낭독
        var text = '상품 비교 결과입니다. ';
        items.forEach(function(r) {
          text += r.index + '번 ' + r.title +
            (r.price ? ' 가격 ' + r.price : '') +
            (r.rating ? ' 별점 ' + r.rating : '') + '. ';
        });
        speak(text);
        return;
      }

      speak(items.length + '개 상품을 AI로 비교 분석합니다. 잠시만 기다려주세요.');

      var prompt =
        '시각장애인을 위한 쇼핑 보조 AI입니다.\n' +
        '다음 검색 결과 상품들을 비교해주세요:\n\n';
      items.forEach(function (r) {
        prompt += r.index + '번: ' + r.title +
          (r.price  ? ' | 가격: '  + r.price  : '') +
          (r.rating ? ' | 별점: '  + r.rating : '') + '\n';
      });
      prompt +=
        '\n각 상품의 핵심 특징을 1문장씩 말해주세요.' +
        ' 마지막에 "총 추천: N번" 형식으로 최추천 상품을 선정해주세요.' +
        ' 전체 답변은 음성으로 읽기 좋게 6문장 이내로 작성해주세요.';

      chrome.runtime.sendMessage(
        { type: 'CDA_BATCH_REVIEW', directPrompt: prompt },
        function (response) {
          if (response && response.success) speak(response.summary);
          else speak('AI 비교 분석 중 오류가 발생했습니다. API 키를 확인해주세요.');
        }
      );
    });
  }

  // ── 검색 실행 ─────────────────────────────────────────────────────────────
  function voiceSearch(query) {
    if (!query || query.trim().length < 2) { speak('검색어를 말씀해주세요.'); return; }
    speak('"' + query.trim() + '" 검색합니다.');
    setTimeout(function () {
      window.location.href = 'https://www.coupang.com/np/search?q=' + encodeURIComponent(query.trim());
    }, 700);
  }

  // ── 검색 페이지 자동 추출 (낭독 없음) ────────────────────────────────────
  if (isSearchPage()) {
    var attempts = 0;
    var tryExtract = function () {
      _results = extractResults();
      if (_results.length === 0 && attempts < 8) {
        attempts++;
        setTimeout(tryExtract, 1000);
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { setTimeout(tryExtract, 1500); });
    } else {
      setTimeout(tryExtract, 1500);
    }
  }

  window.CDASearchAssist = {
    isSearchPage:         isSearchPage,
    readResults:          function () { _results = extractResults(); announceResults(_results); },
    navigateTo:           navigateTo,
    navigateToAndReview:  navigateToAndReview,
    sortByPrice:          sortByPrice,
    sortByRating:         sortByRating,
    analyzeTop5:          analyzeTop5,
    voiceSearch:          voiceSearch,
    getResults:           function () { return _results; },
    getCurrentIndex:      function () { return _currentIndex; },
  };

  console.log('[CDA][searchAssist] 로드 — 검색 페이지:', isSearchPage());
})();
