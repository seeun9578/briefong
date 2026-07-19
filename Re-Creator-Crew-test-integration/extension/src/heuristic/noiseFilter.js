(function () {
  'use strict';

  // scoreCalculator가 못 잡은 추가 패턴
  var EXTRA_ID_RE = [
    /^(wrap_)?tab_/i, /^quick.?menu/i, /^(top|bottom).?promo/i,
    /^(related|similar|also)/i,
  ];

  // 역할 내 중복 텍스트 제거 (같은 역할에 같은 내용 여러 번 들어오는 경우)
  function deduplicateByRole(nodes) {
    var seen = Object.create(null);
    return nodes.filter(function(n) {
      var key = n.role + ':' + (n.features.text || '').slice(0, 40);
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }

  function filterNoise(scoredNodes) {
    var before = scoredNodes.length;

    var cleaned = scoredNodes.filter(function(n) {
      // scoreCalculator 마킹 기준 우선
      if (n.isNoise || n.role === 'noise') return false;

      var feat = n.features || {};
      var id   = feat.id || '';

      // 추가 ID 패턴
      for (var i = 0; i < EXTRA_ID_RE.length; i++) {
        if (EXTRA_ID_RE[i].test(id)) return false;
      }

      // 점수 절대 최소치
      if ((n.score || 0) < 5) return false;

      // 텍스트 없는 비인터랙티브 노드
      var text = (feat.text || '').trim();
      var tag  = (feat.tagName || '').toUpperCase();
      if (!text && tag !== 'SELECT' && tag !== 'BUTTON') return false;

      return true;
    });

    // 역할 내 중복 제거
    cleaned = deduplicateByRole(cleaned);

    console.log('[noiseFilter] ' + before + ' → ' + cleaned.length + ' 노드 (제거 ' + (before - cleaned.length) + '개)');
    return cleaned;
  }

  if (!window.CDAHeuristic) window.CDAHeuristic = {};
  window.CDAHeuristic.filterNoise = filterNoise;

  console.log('[CDA][noiseFilter] v2 — 추가 패턴 + 점수 기반 + 중복 제거');
})();
