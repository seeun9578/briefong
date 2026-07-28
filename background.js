/**
 * background.js (Service Worker)
 * - Alt+Z 키보드 단축키 → 접근성 뷰 토글
 * - Gemini AI API 프록시 (CORS 우회용)
 */

// ⬇️ 여기에 Gemini API 키 입력 (Google AI Studio에서 발급)
const CDA_API_KEY = 'YOUR_API_KEY_HERE';

// 확장 로드될 때 키 자동 저장
if (CDA_API_KEY && CDA_API_KEY !== 'YOUR_API_KEY_HERE') {
  chrome.storage.local.set({ cdaApiKey: CDA_API_KEY });
}

// 같은 Alt+Z를 쓰는 이전 확장과 충돌해 단축키가 비어 있으면
// content script가 Alt+Z를 직접 처리하도록 상태를 공유한다.
function syncToggleShortcutState() {
  chrome.commands.getAll(function (commands) {
    var cmds = commands || [];
    var toggleCommand = cmds.find(function (item) { return item.name === 'toggle-cda'; });
    chrome.storage.local.set({
      cdaUseAltZContentFallback: !toggleCommand || !toggleCommand.shortcut,
    });
  });
}

syncToggleShortcutState();
chrome.runtime.onInstalled.addListener(syncToggleShortcutState);
chrome.runtime.onStartup.addListener(syncToggleShortcutState);

// ── Omnibox (주소창 "cp" 키워드) ─────────────────────────────────────────
chrome.omnibox.setDefaultSuggestion({
  description: '쿠팡 열기 — 또는 검색어를 입력하세요 (예: cp 무선 이어폰)',
});

chrome.omnibox.onInputChanged.addListener(function (text, suggest) {
  var q = text.trim();
  if (q.length > 0) {
    suggest([{
      content: q,
      description: '쿠팡에서 "' + q + '" 검색',
    }]);
  }
});

chrome.omnibox.onInputEntered.addListener(function (text, disposition) {
  var q = text.trim();
  var url = q.length > 0
    ? 'https://www.coupang.com/np/search?q=' + encodeURIComponent(q)
    : 'https://www.coupang.com';

  // 오버레이 자동 실행 없음 — 사용자가 직접 Space → "켜줘" 또는 Alt+Z로 켜도록
  // (정렬 후 재진입 시 cdaAutoOverlay는 searchAssist.js에서만 세팅)

  if (disposition === 'newForegroundTab') {
    chrome.tabs.create({ url: url });
  } else {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (tabs && tabs[0] && tabs[0].id) {
        chrome.tabs.update(tabs[0].id, { url: url });
      } else {
        chrome.tabs.create({ url: url });
      }
    });
  }
});

// 키보드 단축키 처리
chrome.commands.onCommand.addListener(function (command, tab) {
  if (command === 'toggle-cda') {
    var noop = function () { void chrome.runtime.lastError; };
    if (tab && tab.id) {
      chrome.tabs.sendMessage(tab.id, { action: 'TOGGLE_VIEW', mode: 'product' }, noop);
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (tabs && tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, { action: 'TOGGLE_VIEW', mode: 'product' }, noop);
      }
    });
  }
});

// ── Gemini API 공통 호출 함수 ─────────────────────────────────────────
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=';

function callGemini(apiKey, prompt, maxTokens, callback) {
  fetch(GEMINI_BASE + apiKey, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: maxTokens || 300 },
    }),
  })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function (data) {
      callback(null, data.candidates[0].content.parts[0].text);
    })
    .catch(function (err) { callback(err, null); });
}

// callClaude는 하위 호환용 alias
var callClaude = callGemini;

// ── 이미지 base64 변환 후 Gemini Vision 호출 ─────────────────────────
async function describeImage(apiKey, imageUrl) {
  const imgRes = await fetch(imageUrl);
  const blob = await imgRes.blob();
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  const base64 = btoa(binary);
  const mediaType = blob.type || 'image/jpeg';

  const res = await fetch(GEMINI_BASE + apiKey, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { inlineData: { mimeType: mediaType, data: base64 } },
          { text: '이 상품 이미지를 시각장애인에게 설명해주세요. 색상, 형태, 소재, 특징을 2~3문장으로 간결하게 말해주세요. 설명 외 다른 말은 하지 마세요.' },
        ],
      }],
      generationConfig: { maxOutputTokens: 250 },
    }),
  });

  const data = await res.json();
  return data.candidates[0].content.parts[0].text;
}

// Claude API 프록시 (content script는 CORS 제한 있어서 background에서 호출)
chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  // ── 이미지 설명 ────────────────────────────────────────────────────
  if (message.type === 'CDA_IMAGE_DESCRIBE') {
    chrome.storage.local.get(['cdaApiKey'], async function (result) {
      const key = result.cdaApiKey || (CDA_API_KEY !== 'YOUR_API_KEY_HERE' ? CDA_API_KEY : null);
      if (!key) { sendResponse({ success: false, error: 'API 키 없음' }); return; }
      try {
        const description = await describeImage(key, message.imageUrl);
        sendResponse({ success: true, description });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    });
    return true;
  }

  // ── AI 음성 명령 처리 ──────────────────────────────────────────────
  if (message.type === 'CDA_VOICE_AI') {
    const { command, pageContext, apiKey } = message;

    chrome.storage.local.get(['cdaApiKey'], function (result) {
      const key = apiKey || result.cdaApiKey;
      if (!key) {
        sendResponse({ success: false, error: 'API 키 없음' });
        return;
      }

      const ctx = pageContext || {};
      const prompt =
        '당신은 시각장애인을 위한 쿠팡 쇼핑 보조 AI입니다.\n' +
        '사용자가 말한 내용의 의도를 파악하여 아래 액션 중 하나를 선택하세요.\n\n' +
        '=== 현재 상태 ===\n' +
        '페이지: ' + (ctx.pageType === 'search' ? '검색 결과 페이지' : ctx.pageType === 'product' ? '상품 상세 페이지' : '쿠팡 홈') + '\n' +
        '접근성 뷰: ' + (ctx.overlayOpen ? '열려 있음 / 현재 섹션: ' + (ctx.currentSection || '?') : '닫혀 있음') + '\n' +
        '상품명: ' + (ctx.productTitle || '-') + '\n' +
        '가격: ' + (ctx.price || '-') + '\n\n' +
        '=== 사용자 말 ===\n"' + command + '"\n\n' +
        '=== 액션 목록 ===\n' +
        'JUMP_TITLE — 상품 이름/제목 알고 싶을 때\n' +
        'JUMP_PRICE — 가격, 얼마인지 알고 싶을 때\n' +
        'JUMP_BUY — 구매하고 싶다, 사고 싶다, 주문\n' +
        'JUMP_DELIVERY — 배송 언제 오냐, 배송비, 로켓배송\n' +
        'JUMP_REVIEW — 리뷰, 후기, 평점 섹션 이동\n' +
        'JUMP_DETAIL — 상세 정보, 설명\n' +
        'JUMP_OPTION — 색상, 사이즈, 옵션 선택\n' +
        'REVIEW — 리뷰 AI 분석 실행 (후기 요약해줘, 어때, 좋아?)\n' +
        'ADD_TO_CART — 담아줘, 카트에 넣어줘\n' +
        'BUY_NOW — 바로 구매, 구매하기, 결제하기\n' +
        'DESCRIBE_IMAGE — 사진 어떻게 생겼어, 이미지 설명\n' +
        'SORT_PRICE — 싼 거, 가격순, 저렴한 순\n' +
        'SORT_RATING — 인기있는 거, 별점 높은 거\n' +
        'BATCH_REVIEW — 비교해줘, 뭐가 좋아, 추천해줘\n' +
        'READ_RESULTS — 뭐 나왔어, 결과 읽어줘, 목록\n' +
        'GO_1~GO_5 — 첫 번째/1번/일 번 등 특정 상품으로 이동\n' +
        'SECTION_NEXT — 다음, 아래로, 다음 내용\n' +
        'SECTION_PREV — 이전, 위로, 앞 내용\n' +
        'READ_CURRENT — 지금 뭐야, 여기 읽어줘, 다시\n' +
        'FONT_UP — 글씨 크게, 잘 안 보여\n' +
        'FONT_DOWN — 글씨 작게\n' +
        'HIGH_CONTRAST — 고대비, 눈이 아파, 대비 높여줘\n' +
        'TOGGLE_ON — 켜줘, 열어줘, 뷰 시작\n' +
        'TOGGLE_OFF — 꺼줘, 닫아줘, 종료\n' +
        'SEARCH_QUERY — 검색 (searchQuery 필드에 검색어)\n' +
        'HELP — 명령어 뭐 있어, 도움말\n' +
        'null — 위 어디에도 해당 없음\n\n' +
        '반드시 아래 JSON 형식으로만 응답 (설명 없이 JSON만, 마크다운 금지):\n' +
        '{"action":"액션명","searchQuery":"검색어(SEARCH_QUERY일 때만, 나머지는 빈 문자열)","speak":"한국어 1~2문장으로 사용자에게 할 말"}';

      callClaude(key, prompt, 250, function (err, text) {
        if (err) { sendResponse({ success: false, error: err.message }); return; }
        try {
          const cleaned = text.trim().replace(/^```(?:json)?\n?|\n?```$/g, '');
          const result = JSON.parse(cleaned);
          sendResponse({ success: true, result: result });
        } catch (e) {
          sendResponse({ success: true, result: { action: null, speak: text.slice(0, 200) } });
        }
      });
    });
    return true;
  }

  // ── 상위 5개 상품 동시 리뷰 비교 분석 ───────────────────────────────────
  if (message.type === 'CDA_BATCH_REVIEW') {
    // ── directPrompt 모드: 이미 가진 데이터로 Claude 직접 호출 ──────────────
    if (message.directPrompt) {
      chrome.storage.local.get(['cdaApiKey'], function (result) {
        const key = result.cdaApiKey || (CDA_API_KEY !== 'YOUR_API_KEY_HERE' ? CDA_API_KEY : null);
        if (!key) { sendResponse({ success: false, error: 'API 키 없음' }); return; }
        callClaude(key, message.directPrompt, 500, function (err, text) {
          if (err) sendResponse({ success: false, error: err.message });
          else sendResponse({ success: true, summary: text });
        });
      });
      return true;
    }

    const { productUrls, productTitles } = message;

    chrome.storage.local.get(['cdaApiKey'], async function (result) {
      const key = result.cdaApiKey || (CDA_API_KEY !== 'YOUR_API_KEY_HERE' ? CDA_API_KEY : null);
      if (!key) { sendResponse({ success: false, error: 'API 키 없음' }); return; }

      try {
        // 최대 5개 상품 페이지 동시 fetch
        const urls = (productUrls || []).slice(0, 5);
        const pagePromises = urls.map(url =>
          fetch(url, { headers: { 'Accept': 'text/html', 'Accept-Language': 'ko-KR' } })
            .then(r => r.text())
            .catch(() => '')
        );
        const pages = await Promise.all(pagePromises);

        // HTML에서 한국어 리뷰 추출 (DOMParser 없는 service worker 환경 → regex)
        const reviewsPerProduct = pages.map(function (html, i) {
          // 스크립트/스타일 제거 후 텍스트 추출
          const text = html
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<[^>]+>/g, '\n');

          // 한국어가 포함되고 15~200자인 줄만 리뷰로 간주
          const lines = text.split('\n')
            .map(l => l.trim())
            .filter(l => l.length > 15 && l.length < 200 && /[가-힣]{5,}/.test(l));

          // 중복 제거
          const unique = [...new Set(lines)].slice(0, 12);
          return {
            title: (productTitles && productTitles[i]) || ('상품 ' + (i + 1)),
            reviews: unique,
          };
        });

        // 비교 분석 프롬프트
        let prompt =
          '당신은 시각장애인을 위한 쇼핑 보조 AI입니다.\n' +
          '다음 ' + reviewsPerProduct.length + '개 상품의 리뷰를 비교 분석해주세요.\n' +
          '각 상품의 핵심 장점 1가지와 단점 1가지를 1문장씩, 그리고 마지막에 총 추천 상품 1개를 선정해주세요.\n' +
          '전체 답변은 5문장 이내로 간결하게, 음성으로 읽기 좋게 작성해주세요.\n\n';

        reviewsPerProduct.forEach(function (p, i) {
          prompt += '【' + (i + 1) + '번: ' + p.title + '】\n';
          prompt += p.reviews.length > 0 ? p.reviews.join(' / ') : '리뷰 정보 없음';
          prompt += '\n\n';
        });

        callClaude(key, prompt, 500, function (err, text) {
          if (err) { sendResponse({ success: false, error: err.message }); return; }
          sendResponse({ success: true, summary: text });
        });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    });
    return true;
  }

  // ── 상품 상세설명 AI 요약 ─────────────────────────────────────────────────
  if (message.type === 'CDA_CLAUDE_DETAIL') {
    const { detailText } = message;
    chrome.storage.local.get(['cdaApiKey'], function(stored) {
      const key = stored.cdaApiKey || (CDA_API_KEY !== 'YOUR_API_KEY_HERE' ? CDA_API_KEY : null);
      if (!key) { sendResponse({ success: false, error: 'API 키 없음' }); return; }

      const prompt =
        '당신은 시각장애인을 위한 쇼핑 보조 AI입니다.\n' +
        '아래 쿠팡 상품 상세설명을 시각장애인이 듣기 좋도록 핵심만 3~4문장으로 요약하세요.\n' +
        '주요 스펙, 소재, 용도, 특징 위주로 자연스러운 한국어로만 답하세요. 다른 말은 추가하지 마세요.\n\n' +
        '[상품 상세설명]\n' + detailText.slice(0, 2000);

      callClaude(key, prompt, 300, function(err, text) {
        if (err) { sendResponse({ success: false, error: err.message }); return; }
        sendResponse({ success: true, text: text });
      });
    });
    return true;
  }

  if (message.type !== 'CDA_CLAUDE_REVIEW') return false;

  const { reviews, apiKey: msgApiKey, prompt: customPrompt } = message;

  chrome.storage.local.get(['cdaApiKey'], function(stored) {
    // '__use_storage__' 또는 키 없을 때 스토리지 키 사용
    const key = (msgApiKey && msgApiKey !== '__use_storage__')
      ? msgApiKey
      : (stored.cdaApiKey || (CDA_API_KEY !== 'YOUR_API_KEY_HERE' ? CDA_API_KEY : null));

    if (!key) {
      sendResponse({ success: false, error: 'API 키 없음' });
      return;
    }

    const sampleText = (reviews || []).slice(0, 5).join('\n\n');
    const prompt = customPrompt || (
      '다음은 쿠팡 상품 리뷰입니다. 시각장애인 사용자를 위해 핵심 내용을 2~3문장으로 요약해주세요.' +
      ' 긍정 포인트와 부정 포인트를 포함해주세요.\n\n' + sampleText
    );

    callGemini(key, prompt, 400, function(err, text) {
      if (err) { sendResponse({ success: false, error: err.message }); return; }
      sendResponse({ success: true, text: text });
    });
  });

  return true; // 비동기 sendResponse 유지
});
