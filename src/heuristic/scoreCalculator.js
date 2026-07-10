(function () {
  "use strict";

  /**
   * 가중치나 알고리즘을 이용해 각 노드의 중요도 점수를 계산하는 함수
   * @param {Array} nodes - 서현이가 추출한 노드 특징 데이터 배열
   * @param {Object} options - 통일된 mode 값 등이 담긴 객체
   */
  function calculateScores(nodes, options = {}) {
    console.log("[scoreCalculator] 점수 계산 시작");
    
    // 팀 공통 규칙: 모드 값은 'product', 'article', 'link' 세 가지만 사용함 [cite: 51, 82]
    const mode = options.mode || "product"; 

    nodes.forEach(function (node) {
      let score = 0;

      // 1. 쇼핑몰(쿠팡 등) 모드일 때 점수 매기기 알고리즘
      if (mode === "product") {
        // 텍스트에 '원', '가격', '할인' 등이 들어가면 중요하므로 점수 플러스!
        if (node.text && (node.text.includes("원") || node.text.includes("가격") || node.text.includes("할인"))) {
          score += 100;
        }
        // 서현이가 넣어둔 클래스명(price, title, name 등)이 포함되어 있다면 점수 플러스!
        if (node.className && (node.className.includes("price") || node.className.includes("title") || node.className.includes("name"))) {
          score += 150;
        }
      } 
      // 2. 일반 기사/본문 모드일 때 알고리즘
      else if (mode === "article") {
        if (node.text && node.text.length > 20) {
          score += 50; 
        }
      }

      // ⭐️ 중요: 계산한 최종 점수를 node.cdaScore에 저장
      node.cdaScore = score;
    });

    return nodes;
  }

  // ⭐️ 팀 통합 핵심: window.CDAHeuristic 전역 객체에 등록 [cite: 11]
  window.CDAHeuristic = {
    calculateScores: calculateScores
  };

  console.log("[CDA][scoreCalculator] 모듈 로드 완료");
})();