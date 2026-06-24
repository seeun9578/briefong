/**
 * src/parser/domParser.js
 * 작성자: 하서현
 * 역할: 전체 DOM 순회 및 노드별 특징값(features) 추출
 */

// 1. 전체 DOM을 순회하는 메인 함수
export function parseDOM(root = document.body, options = {}) {
  console.log("[domParser] parseDOM 실행됨");
  const nodeFeatures = [];
  
  // TODO: 실제 구현 시 DFS 또는 반복문 스택 방식으로 DOM 트리를 순회하는 로직 추가 필요
  // 순회하면서 아래 extractNodeFeatures()를 호출해 nodeFeatures 배열에 담을 것

  return nodeFeatures; // 추출된 노드 데이터 배열 반환
}

// 2. 개별 노드에서 특징값 추출하는 함수
export function extractNodeFeatures(node, ctx = {}) {
  // TODO: tagName, text, rect 등 실제 추출 로직 작성 필요

  return {
    cdaNodeId: `cda-node-${Math.random().toString(36).substr(2, 9)}`, // 파서가 붙이는 내부 고유 ID
    sourceIndex: ctx.index || 0, // 기존 선형 탐색의 노드 수 계산용 인덱스
    _node: node, // 실제 DOM 노드 참조 (가상 DOM 복제 시 필수)
    tagName: node.tagName ? node.tagName.toLowerCase() : '', // 소문자로 통일
    id: node.id || '', // 요소 ID
    className: node.className || '', // 요소 클래스명
    text: node.innerText || node.textContent || '', // 텍스트 내용
    rect: { top: 0, left: 0, width: 0, height: 0 }, // TODO: 실제 getBoundingClientRect() 결과값 연결
    isHidden: false, // TODO: display:none 등 숨김 처리 판별 로직 추가
    isDynamic: ctx.isDynamic || false, // 동적 노드 여부
    mutationBatchId: null // 동적 노드 추가 시 배치 ID
  };
}