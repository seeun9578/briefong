(function () {
  "use strict";

  /**
   * 특정 조건이나 점수를 기준으로 광고 및 불필요한 노이즈를 필터링하는 함수
   * @param {Array} scoredNodes - 점수 계산이 완료된 노드 배열
   */
  function filterNoise(scoredNodes) {
    console.log("[noiseFilter] 노이즈 필터링 시작");

    // 클래스명에 'banner'나 'ad'가 들어가면 제외하는 필터링 로직 [cite: 50]
    const cleanNodes = scoredNodes.filter(function (node) {
      // 주석이나 공백만 있는 쓸데없는 노드나 광고성 클래스는 제외
      const isAdClass = node.className && (node.className.includes("ad") || node.className.includes("banner"));
      
      // true를 반환하는 노드들만 살아남아서 다음 단계로 전달됩니다.
      return !isAdClass; 
    });

    return cleanNodes;
  }

  // 기존에 생성된 window.CDAHeuristic 객체에 필터 함수도 함께 등록 [cite: 11]
  if (!window.CDAHeuristic) {
    window.CDAHeuristic = {};
  }
  window.CDAHeuristic.filterNoise = filterNoise;

  console.log("[CDA][noiseFilter] 모듈 로드 완료");
})();