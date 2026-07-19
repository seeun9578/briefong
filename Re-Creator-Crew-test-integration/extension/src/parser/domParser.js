/**
 * src/parser/domParser.js
 * 역할: 전체 DOM 순회 → nodeFeatures 배열 반환
 *
 * 추출 feature:
 *   - tagName, id, className, text, textLength
 *   - textDensity  (노드 텍스트 / 문서 전체 텍스트)
 *   - linkDensity  (앵커 텍스트 / 노드 텍스트) — GCE β=0.5 기준
 *   - depth        (DOM 트리 깊이)
 *   - siblingCount (같은 부모 자식 수)
 *   - rect         (getBoundingClientRect 실제 값)
 */
(function () {
  'use strict';

  // ── 역할별 선택자 (우선순위 순) ──────────────────────────────────────────────
  var ROLE_SELECTORS = [
    {
      role: 'productTitle', score: 15,
      selectors: [
        'h1',
        '.prod-buy-header__title',
        '[class*="product-title"]', '[class*="productTitle"]',
        '[class*="prod-name"]',     '[class*="item-name"]',
        '[class*="goods-name"]',    '[class*="goodsName"]',
        '[itemprop="name"]',
      ],
    },
    {
      role: 'price', score: 14,
      selectors: [
        '.prod-price-amount', '.total-price',
        '[class*="sale-price"]',   '[class*="salePrice"]',
        '[class*="price-value"]',  '[class*="priceValue"]',
        '[class*="final-price"]',  '[class*="finalPrice"]',
        '[data-price]',            '[class*="selling-price"]',
      ],
    },
    {
      role: 'buyButton', score: 13,
      selectors: [
        'button[class*="buy"]', 'button[class*="cart"]',
        'button[class*="order"]', 'button[class*="purchase"]',
        '.prod-btn-wrap button', '[class*="buyButton"]',
        '[class*="addCart"]', '[class*="add-cart"]',
        'a[class*="buy"]',
      ],
    },
    {
      role: 'delivery', score: 8,
      selectors: [
        '[class*="delivery"]', '[class*="shipping"]',
        '[class*="dispatch"]', '[class*="rocket"]',
      ],
    },
    {
      role: 'optionSelector', score: 7,
      selectors: [
        'select',
        '[class*="option-select"]', '[class*="optionSelect"]',
        '[class*="variant"]',
      ],
    },
    {
      role: 'review', score: 6,
      selectors: [
        '[class*="review-summary"]', '[class*="reviewSummary"]',
        '[class*="rating-summary"]', '[class*="starRate"]',
        '.sdp-review__average',
        '[class*="sdp-review"]',
      ],
    },
    {
      role: 'detail', score: 5,
      selectors: [
        '[class*="product-detail"]', '[class*="productDetail"]',
        '[class*="item-description"]', '.detail-area',
        'article', '[class*="description"]',
      ],
    },
  ];

  // ── 메인 파서 ─────────────────────────────────────────────────────────────────
  function parseDOM(root, options) {
    root    = root    || document.body;
    options = options || {};

    var nodeFeatures = [];
    var seen         = new Set();
    var idx          = 0;

    // 문서 전체 텍스트 길이 (밀도 기준)
    var totalTextLen = ((document.body && document.body.innerText) || '').length || 1;

    function addNode(node, role, baseScore) {
      if (seen.has(node)) return;

      // 숨겨진 요소 제외
      if (!node.offsetWidth && !node.offsetHeight) return;
      var cs = window.getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;

      var text = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text && node.tagName !== 'SELECT') return;

      seen.add(node);

      // ── 텍스트 밀도 ──────────────────────────────────────────────────────────
      var textDensity = Math.min(text.length / totalTextLen, 1);

      // ── 링크 밀도 (GCE: D_l = A_link / A_node) ─────────────────────────────
      var linkLen = 0;
      node.querySelectorAll('a').forEach(function(a) {
        linkLen += (a.innerText || a.textContent || '').length;
      });
      var linkDensity = text.length > 0 ? linkLen / text.length : 0;

      // ── DOM 깊이 ─────────────────────────────────────────────────────────────
      var depth = 0;
      var el    = node;
      while (el.parentElement) { depth++; el = el.parentElement; }

      // ── 형제 수 ──────────────────────────────────────────────────────────────
      var siblingCount = node.parentElement ? node.parentElement.children.length : 0;

      // ── 실제 Bounding Rect ───────────────────────────────────────────────────
      var rect = node.getBoundingClientRect();

      nodeFeatures.push({
        cdaNodeId:    'cda-' + String(idx).padStart(6, '0'),
        sourceIndex:  idx++,
        tagName:      node.tagName.toLowerCase(),
        id:           node.id || '',
        className:    typeof node.className === 'string' ? node.className : '',
        text:         text.slice(0, 300),
        textLength:   text.length,
        textDensity:  textDensity,
        linkDensity:  linkDensity,
        linkCount:    node.querySelectorAll('a').length,
        buttonCount:  node.querySelectorAll('button').length,
        depth:        depth,
        siblingCount: siblingCount,
        rect:         rect,
        isHidden:     false,
        isDynamic:    false,
        _node:        node,
        _role:        role || null,
        _score:       baseScore || 3,
      });
    }

    // 1차: 역할별 선택자
    ROLE_SELECTORS.forEach(function(entry) {
      entry.selectors.forEach(function(sel) {
        try {
          document.querySelectorAll(sel).forEach(function(node) {
            addNode(node, entry.role, entry.score);
          });
        } catch(e) {}
      });
    });

    // 2차: 보충 — 일반 시맨틱 요소
    root.querySelectorAll('h1, h2, h3, button, select').forEach(function(node) {
      var text = (node.innerText || '').trim();
      if (text.length > 1) addNode(node, null, 3);
    });

    console.log('[CDA][domParser] parseDOM: ' + nodeFeatures.length + ' 노드 추출 (linkDensity·textDensity·depth 포함)');
    return nodeFeatures;
  }

  function extractNodeFeatures(node, ctx) {
    ctx = ctx || {};
    var text = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
    var totalTextLen = ((document.body && document.body.innerText) || '').length || 1;
    var linkLen = 0;
    node.querySelectorAll('a').forEach(function(a) { linkLen += (a.innerText || '').length; });
    return {
      cdaNodeId:    'cda-node-' + Math.random().toString(36).substr(2, 9),
      sourceIndex:  ctx.index || 0,
      _node:        node,
      tagName:      node.tagName ? node.tagName.toLowerCase() : '',
      id:           node.id || '',
      className:    node.className || '',
      text:         text,
      textLength:   text.length,
      textDensity:  Math.min(text.length / totalTextLen, 1),
      linkDensity:  text.length > 0 ? linkLen / text.length : 0,
      linkCount:    node.querySelectorAll('a').length,
      buttonCount:  node.querySelectorAll('button').length,
      rect:         node.getBoundingClientRect(),
      isHidden:     false,
      isDynamic:    ctx.isDynamic || false,
      mutationBatchId: null,
    };
  }

  window.CDAParser = {
    parseDOM:            parseDOM,
    extractNodeFeatures: extractNodeFeatures,
    ROLE_SELECTORS:      ROLE_SELECTORS,
  };

  console.log('[CDA][domParser] v2 — 실제 DOM 순회 + textDensity/linkDensity/depth/rect 추출');
})();
