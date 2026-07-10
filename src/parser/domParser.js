// domParser.js - 서현님의 1차 파이프라인 (원자재 수집)

// 1. 최종 결과물을 담을 빈 바구니 준비
let nodeFeatures = []; 
let nodeIdCounter = 0; // 각 노드에 붙일 겹치지 않는 고유 번호표

function parseDOM(node) {
  // 2. 화면에 글자로 보이지 않는 스크립트나 스타일 태그는 가볍게 무시
  if (node.tagName === 'SCRIPT' || node.tagName === 'STYLE' || node.tagName === 'NOSCRIPT') return;

  // 3. 알맹이 정보 추출기 (태그, 텍스트, 속성)
  const tagName = node.tagName;
  const className = (node.className && typeof node.className === 'string') ? node.className : "";
  const id = node.id || "";
  const ariaLabel = node.getAttribute("aria-label") || "";
  
  // 텍스트 앞뒤 공백 깔끔하게 제거
  const text = node.textContent ? node.textContent.trim() : "";

  // 4. 위치 및 크기 정보 (rect) 가져오기[cite: 2]
  // 화면에서 어디에 위치하고 얼마나 큰지 수치로 뽑아냄
  const rect = node.getBoundingClientRect();

  // 5. 숨김 상태 판독기 (isHidden)[cite: 2]
  // 스크린리더에서 숨겼거나(aria-hidden), 화면에서 투명인간 처리된 요소들 파악
  const style = window.getComputedStyle(node);
  const isHidden = 
    node.getAttribute("aria-hidden") === "true" || 
    style.display === "none" ||
    style.visibility === "hidden" ||
    style.opacity === "0";

  // 6. 1차 바구니 포장 (nodeFeatures 배열에 규격대로 담기)[cite: 2]
  // 의미 없는 빈칸 말고, 텍스트가 있거나 클래스명이 있는 유의미한 애들만 수집!
  if (text.length > 0 || className !== "") {
    nodeFeatures.push({
      cdaNodeId: `cda-node-${nodeIdCounter++}`,
      _node: node, // 나중에 연진님이 포커스 이동시킬 때 쓸 실제 노드 주소
      tagName: tagName,
      class: className,
      id: id,
      ariaLabel: ariaLabel,
      text: text,
      rect: {
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height
      },
      isHidden: isHidden,
      isDynamic: false // 처음 페이지 진입 시점이므로 일단은 다 false로 셋팅[cite: 2]
    });
  }

  // 7. 구석구석 탐색하는 뼈대 (DFS 순회 로직)[cite: 2]
  // 내 안에 자식 태그가 있으면 바닥 끝까지 계속 파고들어 감
  for (let i = 0; i < node.children.length; i++) {
    parseDOM(node.children[i]);
  }
}

// 크롬 확장 프로그램이 켜질 때 제일 먼저 실행될 메인 함수!
function startParsing() {
  console.log("🚀 서현's 채굴기 가동 시작!");
  
  // 바구니 초기화
  nodeFeatures = [];
  nodeIdCounter = 0;

  // 쿠팡 웹페이지의 가장 큰 몸통(body)부터 DFS 탐색 시작![cite: 2]
  parseDOM(document.body);

  console.log(`✅ 파싱 완료! 총 ${nodeFeatures.length}개의 데이터를 바구니에 담았습니다.`);
  
  // 2번 주자인 세은님(점수 계산기)에게 꽉 찬 바구니를 넘겨줌!
  return nodeFeatures;
}