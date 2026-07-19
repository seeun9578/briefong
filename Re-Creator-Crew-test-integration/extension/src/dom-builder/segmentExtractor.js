/**
 * src/dom-builder/segmentExtractor.js
 * GCE (Grid-Centering-Expanding) Algorithm
 *
 * 참고: "Don't read, just look: Main content extraction from web pages using visual features"
 * (Jung et al.)
 *
 * 단계:
 *   1. Grid   — 뷰포트를 격자로 나눠 각 셀에서 링크밀도 낮은 리프 노드 후보 선정
 *   2. Center — 3개 중심점(C1 뷰포트, C2 문서, C3 상단 폴드)에서 가장 가까운 후보 선정
 *   3. Expand — 각 후보 노드에서 DOM 트리를 조상 방향으로 순회해 콘텐츠 컨테이너 확장
 *
 * 반환값: { mainContent: Element, allCandidates: Element[], gceScore: number }
 *         mainContent가 null이면 추출 실패 (폴백으로 일반 휴리스틱 사용)
 */
(function () {
  'use strict';

  var LINK_DENSITY_THRESHOLD = 0.5; // β — GCE 논문 기준값
  var MIN_TEXT_LENGTH = 80;          // 최소 텍스트 길이 (노이즈 제거)
  var WIDTH_EXPAND_RATIO = 1.35;     // 조상 너비가 이 비율 이상이면 확장 중단

  // ── 1단계: 그리드 셀별 후보 리프 노드 수집 ──────────────────────────────────
  function collectCandidates(root) {
    var vW = window.innerWidth  || 1280;
    var vH = window.innerHeight || 768;

    // 후보로 쓸 블록 태그
    var nodes = Array.from((root || document.body).querySelectorAll(
      'div, article, section, main, p, ul, ol, dl, aside'
    ));

    var candidates = [];

    nodes.forEach(function(node) {
      var rect = node.getBoundingClientRect();

      // 너무 작거나 뷰포트 훨씬 아래 = 제외
      if (rect.width  < 120 || rect.height < 40)  return;
      if (rect.top    > vH  * 4)                   return;
      if (rect.bottom < -vH * 2)                   return;

      var text = (node.innerText || '').trim();
      if (text.length < MIN_TEXT_LENGTH) return;

      // 한국어 포함 여부 (사이트별 일반화 가능하나 현재 쿠팡 대상)
      if (!/[가-힣]{8,}/.test(text)) return;

      // 링크 밀도 계산 (GCE D_l)
      var linkLen = 0;
      node.querySelectorAll('a').forEach(function(a) {
        linkLen += (a.innerText || a.textContent || '').length;
      });
      var linkDensity = text.length > 0 ? linkLen / text.length : 1;
      if (linkDensity > LINK_DENSITY_THRESHOLD) return;

      candidates.push({
        node:        node,
        rect:        rect,
        cx:          rect.left + rect.width  / 2,
        cy:          rect.top  + rect.height / 2,
        linkDensity: linkDensity,
        textLen:     text.length,
      });
    });

    console.log('[CDA][GCE] Grid 후보:', candidates.length, '개');
    return candidates;
  }

  // ── 2단계: 3중심점 계산 후 가장 가까운 후보 선택 ────────────────────────────
  function centeringPhase(candidates) {
    if (candidates.length === 0) return [];

    var vW  = window.innerWidth  || 1280;
    var vH  = window.innerHeight || 768;
    var docH = Math.max(
      document.body.scrollHeight,
      document.documentElement.scrollHeight,
      vH
    );

    // C1: 뷰포트 중심 (첫 화면에서 가장 눈에 띄는 영역)
    var C1 = { x: vW / 2, y: vH / 2 };
    // C2: 문서 전체 중심 (롱폼 콘텐츠 대응)
    var C2 = { x: vW / 2, y: docH / 2 };
    // C3: 첫 폴드 상단 (Above-the-fold 중심)
    var C3 = { x: vW / 2, y: vH * 0.3 };

    function dist2(c, center) {
      var dx = c.cx - center.x, dy = c.cy - center.y;
      return dx * dx + dy * dy;
    }

    function closestTo(center) {
      var best = null, bestD = Infinity;
      candidates.forEach(function(c) {
        var d = dist2(c, center);
        if (d < bestD) { best = c; bestD = d; }
      });
      return best;
    }

    var seeds = [C1, C2, C3].map(closestTo).filter(Boolean);

    // 중복 노드 제거
    var unique = [];
    seeds.forEach(function(s) {
      if (!unique.find(function(u) { return u.node === s.node; })) unique.push(s);
    });

    console.log('[CDA][GCE] Centering: ' + unique.length + '개 후보 씨드 선택');
    return unique;
  }

  // ── 3단계: 씨드 노드에서 DOM 트리 조상 방향으로 확장 ────────────────────────
  function expandPhase(seed, root) {
    var node   = seed.node;
    var seedW  = seed.rect.width;
    var current = node;

    while (current.parentElement && current.parentElement !== root) {
      var parent = current.parentElement;
      var tag    = parent.tagName;
      var cls    = (parent.className || '').toLowerCase();
      var pid    = (parent.id        || '').toLowerCase();

      // article 태그 또는 content/article/main 클래스 → 최적 컨테이너로 확정
      if (tag === 'ARTICLE') return parent;
      if (/\b(content|article|main|body)\b/.test(cls)) return parent;
      if (/\b(content|main)\b/.test(pid)) return parent;

      // 부모가 현재 노드보다 WIDTH_EXPAND_RATIO 배 이상 넓으면 중단
      // (레이아웃 컨테이너: 콘텐츠가 아님)
      var pr = parent.getBoundingClientRect();
      if (pr.width > seedW * WIDTH_EXPAND_RATIO) return current;

      current = parent;
    }

    return current;
  }

  // ── 후보 노드 점수 계산 (최적 후보 선택용) ──────────────────────────────────
  function scoreCandidate(node) {
    var rect = node.getBoundingClientRect();
    var text = (node.innerText || '').trim();
    var vW   = window.innerWidth || 1280;

    if (!rect.width || !rect.height || !text.length) return 0;

    var linkLen = 0;
    node.querySelectorAll('a').forEach(function(a) {
      linkLen += (a.innerText || '').length;
    });
    var linkDensity  = text.length > 0 ? linkLen / text.length : 1;
    var area         = rect.width * rect.height;
    var centerOffset = 1 - Math.abs(rect.left + rect.width / 2 - vW / 2) / vW;
    var textBonus    = Math.min(text.length / 500, 1);

    return area * (1 - linkDensity) * centerOffset * (1 + textBonus);
  }

  // ── 메인: GCE 전체 실행 ──────────────────────────────────────────────────────
  function runGCE(root) {
    root = root || document.body;

    var candidates = collectCandidates(root);
    if (candidates.length === 0) {
      console.log('[CDA][GCE] 후보 없음 — 폴백 사용');
      return null;
    }

    var seeds    = centeringPhase(candidates);
    var expanded = seeds.map(function(s) { return expandPhase(s, root); });

    // 중복 제거
    var unique = [];
    expanded.forEach(function(n) {
      if (!unique.find(function(u) { return u === n; })) unique.push(n);
    });

    if (unique.length === 0) return null;

    // 가장 높은 점수의 확장 후보 선택
    var best = unique.reduce(function(a, b) {
      return scoreCandidate(a) >= scoreCandidate(b) ? a : b;
    });

    var gs = scoreCandidate(best);
    console.log('[CDA][GCE] 메인 콘텐츠 확정:', best.tagName, best.className.slice(0, 40), '점수:', gs.toFixed(0));

    return {
      mainContent:   best,
      allCandidates: unique,
      gceScore:      gs,
    };
  }

  window.CDASegmentExtractor = {
    runGCE: runGCE,
  };

  console.log('[CDA][segmentExtractor] v1 — GCE Grid-Centering-Expanding 로드 완료');
})();
