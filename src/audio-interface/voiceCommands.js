/**
 * src/audio-interface/voiceCommands.js
 * 담당: 정연진
 *
 * 스페이스바 push-to-talk 음성 명령 시스템 v2
 * - 쿠팡 모든 페이지에서 스페이스바 활성
 * - 검색: "OO 검색해줘" / "OO 찾아줘"
 * - 검색 결과 탐색: "첫 번째" / "가격순" / "비교해줘" 등
 * - 상품 페이지: 상품명/가격/구매/리뷰/배송/이미지
 */
(function () {
  'use strict';

  var SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    console.warn('[CDA][voiceCommands] Web Speech API 미지원');
    window.CDAVoiceCommands = { start: function () {}, stop: function () {} };
    return;
  }

  var recognition     = null;
  var isListening     = false;
  var badge           = null;
  var _searchMode     = false; // Shift+Space면 true → 말한 내용 바로 검색
  var _lastSpokenText = '';    // Alt+R 다시 듣기용
  var _useAltZFallback = false; // 확장 단축키 충돌 시에만 페이지에서 Alt+Z 처리

  chrome.storage.local.get(['cdaUseAltZContentFallback'], function (result) {
    _useAltZFallback = !!result.cdaUseAltZContentFallback;
  });
  chrome.storage.onChanged.addListener(function (changes, areaName) {
    if (areaName === 'local' && changes.cdaUseAltZContentFallback) {
      _useAltZFallback = !!changes.cdaUseAltZContentFallback.newValue;
    }
  });

  // ── 명령어 테이블 (긴 키 우선 — 자연어 다양하게 포함) ─────────────────────
  var COMMANDS = [
    // ── 검색 ──────────────────────────────────────────────────────────────
    { keys: ['검색해줘', '검색해', '찾아줘', '찾아봐', '검색하고싶어', '찾고싶어'], action: 'SEARCH_QUERY' },

    // ── 검색 결과 탐색 ──────────────────────────────────────────────────
    { keys: ['결과 알려줘', '뭐 나왔어', '검색 결과', '목록 읽어줘', '다 읽어줘'], action: 'READ_RESULTS' },
    { keys: ['가격순', '가격 낮은', '싼 거', '저렴한 거', '저렴한 순', '낮은 가격'], action: 'SORT_PRICE'   },
    { keys: ['별점순', '별점 높은', '평점 높은', '인기순', '좋은 거', '잘 팔리는'], action: 'SORT_RATING'  },
    { keys: ['비교해줘', '다 비교', '전체 비교', '어떤 게 좋아', '뭐가 나아', '추천해줘', '뭐 살까'], action: 'BATCH_REVIEW' },
    { keys: ['첫 번째', '1번', '일 번', '첫번째', '일번', '1번째', '일번째'], action: 'GO_1' },
    { keys: ['두 번째', '2번', '이 번', '두번째', '2번째', '두번째'],         action: 'GO_2' },
    { keys: ['세 번째', '3번', '삼 번', '세번째', '삼번', '3번째'],           action: 'GO_3' },
    { keys: ['네 번째', '4번', '사 번', '네번째', '사번', '4번째'],           action: 'GO_4' },
    { keys: ['다섯 번째', '5번', '오 번', '다섯번째', '오번', '5번째'],       action: 'GO_5' },

    // ── 오버레이 섹션 이동 ───────────────────────────────────────────────
    { keys: ['다음 섹션', '다음 항목', '아래로', '다음 정보', '다음 내용'],   action: 'SECTION_NEXT' },
    { keys: ['이전 섹션', '이전 항목', '위로', '이전 정보', '이전 내용'],     action: 'SECTION_PREV' },
    { keys: ['여기 읽어줘', '지금 읽어줘', '지금 뭐야', '반복', '다시 읽어'], action: 'READ_CURRENT' },
    { keys: ['상품명으로', '이름으로', '제목으로'],                           action: 'JUMP_TITLE'   },
    { keys: ['가격으로', '금액으로', '얼마로'],                               action: 'JUMP_PRICE'   },
    { keys: ['구매로', '구매 버튼으로', '담기로'],                            action: 'JUMP_BUY'     },
    { keys: ['배송으로', '배송 정보로', '배송 섹션'],                         action: 'JUMP_DELIVERY'},
    { keys: ['리뷰로', '후기로', '리뷰 섹션'],                               action: 'JUMP_REVIEW'  },
    { keys: ['상세로', '상세 정보로', '설명으로'],                            action: 'JUMP_DETAIL'  },
    { keys: ['옵션으로', '옵션 선택으로', '색상으로'],                        action: 'JUMP_OPTION'  },

    // ── 접근성 설정 ─────────────────────────────────────────────────────
    { keys: ['글자 크게', '글씨 크게', '크게 해줘', '크게'],     action: 'FONT_UP'      },
    { keys: ['글자 작게', '글씨 작게', '작게 해줘', '작게'],     action: 'FONT_DOWN'    },
    { keys: ['고대비', '고대비 켜줘', '흑백 모드', '고대비 모드'], action: 'HIGH_CONTRAST'},

    // ── 구매 / 장바구니 (긴 키워드 먼저 — 짧은 것보다 앞에 있어야 매칭 우선) ──
    { keys: ['장바구니 확인', '장바구니 보여줘', '카트 확인', '카트 보여줘',
             '담은 거 보여줘', '뭐 담았어'], action: 'READ_CART' },
    { keys: ['바로 구매', '구매하기', '결제해줘', '결제하기', '결제',
             '지금 사', '살게', '사줘', '구매할게', '사고 싶어', '이거 살게'], action: 'BUY_NOW'       },
    { keys: ['장바구니 담아', '장바구니에 담아', '담아줘', '카트에 담아',
             '카트에 넣어', '장바구니에 넣어', '담아'],                     action: 'ADD_TO_CART'   },

    // ── 배송 정보 ──────────────────────────────────────────────────────
    { keys: ['배송 정보', '배송비', '언제 와', '배송 언제', '무료배송',
             '언제 도착', '배달 언제', '로켓배송 돼', '오늘 와', '내일 와',
             '빠른 배송', '배송 됩니까', '배송 가능'],                      action: 'DELIVERY_INFO' },

    // ── 리뷰 / 후기 / 평점 (가장 자주 쓰는 명령) ───────────────────────
    { keys: ['리뷰 분석', '후기 분석', '리뷰 요약', '후기 요약',
             '리뷰 읽어줘', '후기 읽어줘', '평가 읽어줘', '장단점',
             '어때', '어떤가요', '어때요', '사람들 반응', '사용 후기',
             '구매 후기', '별점 어때', '평점 어때', '몇 점이야',
             '별로야', '괜찮아', '좋아', '좋은지', '나쁜지',
             '리뷰', '후기', '평가', '평점', '별점'],                       action: 'REVIEW'        },

    // ── 상품명 ───────────────────────────────────────────────────────
    { keys: ['상품명', '제품명', '제목', '이름', '뭔데', '이게 뭐야',
             '무슨 상품', '어떤 상품', '이거 이름', '상품 이름'],           action: 'FOCUS_TITLE'   },

    // ── 가격 ─────────────────────────────────────────────────────────
    { keys: ['가격', '얼마', '금액', '얼마야', '얼마예요', '얼마에요',
             '가격 알려줘', '얼마짜리', '가격이 얼마', '값이'],             action: 'FOCUS_PRICE'   },

    // ── 상세 정보 ────────────────────────────────────────────────────
    { keys: ['상세 정보', '상품 상세', '상세 설명', '설명 읽어줘',
             '기능', '특징', '스펙', '어떤 제품', '사용법', '재질'],        action: 'FOCUS_DETAIL'  },

    // ── 이미지 설명 ──────────────────────────────────────────────────
    { keys: ['사진 설명', '이미지 설명', '어떻게 생겼어', '사진 보여줘',
             '생김새', '외관', '색깔', '색상 알려줘'],                      action: 'DESCRIBE_IMAGE'},

    // ── CDA 뷰 토글 ───────────────────────────────────────────────────
    { keys: ['켜줘', '켜줘요', '열어줘', '시작해줘', '접근성 켜줘'], action: 'TOGGLE_ON'  },
    { keys: ['꺼줘', '꺼줘요', '닫아줘', '종료해줘', '뷰 꺼줘'],    action: 'TOGGLE_OFF' },

    // ── 구매 버튼 이동 ────────────────────────────────────────────────
    { keys: ['구매 버튼', '주문 버튼'],  action: 'FOCUS_BUY' },

    // ── 도움말 ─────────────────────────────────────────────────────────
    { keys: ['도움말', '도움', '명령어', '뭐뭐 돼', '어떻게 써', '사용법'], action: 'HELP' },
    { keys: ['로그인', '로그인해줘', '로그인해 주세요'], action: 'BEGIN_LOGIN' },
    { keys: ['로그인 상태', '로그인 여부', '로그인 돼있어', '로그인 돼?'], action: 'CHECK_LOGIN' },
  ];

  // ── 뱃지 ─────────────────────────────────────────────────────────────────
  function ensureBadge() {
    if (badge) return;
    badge = document.createElement('div');
    badge.id = 'cda-voice-badge';
    badge.setAttribute('aria-live', 'assertive');
    badge.setAttribute('role', 'status');
    badge.style.cssText = [
      'position:fixed', 'bottom:36px', 'left:50%', 'transform:translateX(-50%)',
      'background:rgba(7,11,20,0.92)', 'color:#fff',
      'padding:12px 32px', 'border-radius:28px',
      'font-size:15px', "font-family:'Malgun Gothic',sans-serif",
      'z-index:2000000', 'display:none',
      'box-shadow:0 4px 24px rgba(0,0,0,0.5)',
      'border:1px solid rgba(255,255,255,0.12)',
      'backdrop-filter:blur(12px)', '-webkit-backdrop-filter:blur(12px)',
      'pointer-events:none',
    ].join(';');
    document.body.appendChild(badge);
  }

  function showBadge(text) { ensureBadge(); badge.textContent = text; badge.style.display = 'block'; }
  function hideBadge(d)    { setTimeout(function () { if (badge) badge.style.display = 'none'; }, d || 0); }

  function speak(text) {
    if (!text || !text.trim()) return;
    _lastSpokenText = text.trim();
    speechSynthesis.cancel();
    var toRead = _lastSpokenText;
    var utt = new SpeechSynthesisUtterance(toRead);
    utt.lang = 'ko-KR'; utt.rate = 1.05;
    speechSynthesis.speak(utt);
  }

  // ── 검색어 추출 ───────────────────────────────────────────────────────────
  function extractSearchQuery(text) {
    return text
      .replace(/검색해줘?|찾아줘?|찾아봐|검색하고\s*싶어|찾고\s*싶어/g, '')
      .replace(/[을를이가은는]/g, '')
      .trim();
  }

  // ── 로그인 온보딩 흐름 ─────────────────────────────────────────────────
  window._loginFlow = window._loginFlow || { active: false, step: 0, id: '', pw: '' };

  function normalizeLoginText(t) {
    return (t || '').replace(/\s+/g, '').trim();
  }

  function beginLoginFlow() {
    // 이미 로그인 페이지면 → 로그인 버튼 클릭 (Method 2: 브라우저 저장 비번 활용)
    if (/login\.coupang\.com/.test(window.location.hostname)) {
      var btns = Array.from(document.querySelectorAll('button, input[type="submit"]'));
      var loginBtn = btns.find(function (b) {
        return /로그인|login/i.test((b.innerText || b.value || '').trim());
      });
      if (loginBtn) {
        speak('로그인 버튼을 클릭합니다.');
        setTimeout(function () { loginBtn.click(); }, 500);
      } else {
        speak('아이디와 비밀번호를 입력한 후 엔터를 눌러주세요.');
      }
      return;
    }
    // 로그인 페이지로 이동 (Method 1: 크롬 자동완성 활용)
    speak('로그인 페이지로 이동합니다. 크롬에 저장된 비밀번호가 있다면 자동으로 채워집니다. 입력 후 스페이스를 누르고 로그인이라고 말씀해주세요.');
    try { chrome.storage.local.set({ cdaFocusLoginField: true }); } catch(e) {}
    setTimeout(function () {
      var ret = encodeURIComponent(window.location.href);
      window.location.href = 'https://login.coupang.com/login.pang?redirectURL=' + ret;
    }, 1800);
  }

  function handleLoginFlow(text) {
    var t = (text || '').trim();
    if (!window._loginFlow || !window._loginFlow.active) return;
    if (window._loginFlow.step === 'askId') {
      window._loginFlow.id = normalizeLoginText(t);
      window._loginFlow.step = 'askPw';
      speak('아이디 확인되었습니다. 비밀번호를 말씀해주세요.');
      return;
    }
    if (window._loginFlow.step === 'askPw') {
      window._loginFlow.pw = t; // 비밀번호는 공백 유지
      window._loginFlow.step = 'confirm';
      speak('로그인 시도합니다. 잠시만요.');
      try {
        if (window.CDACoupangAssist && typeof window.CDACoupangAssist.performLogin === 'function') {
          window.CDACoupangAssist.performLogin(window._loginFlow.id, window._loginFlow.pw);
          speak('로그인 요청을 보냈습니다. 성공 여부를 확인해주세요.');
        } else if (window.CDALoginHandler && typeof window.CDALoginHandler.performLogin === 'function') {
          window.CDALoginHandler.performLogin(window._loginFlow.id, window._loginFlow.pw);
          speak('로그인 요청을 보냈습니다. 성공 여부를 확인해주세요.');
        } else {
          autoFillLogin(window._loginFlow.id, window._loginFlow.pw);
          speak('아이디와 비밀번호를 입력했습니다. 로그인 버튼을 눌러주세요.');
        }
      } catch (e) { speak('로그인 처리 중 오류가 발생했습니다. 수동으로 시도해주세요.'); }
      window._loginFlow.active = false;
      return;
    }
  }

  function autoFillLogin(id, pw) {
    try {
      var idEl = document.querySelector('input[type="text"], input[type="email"], input[id*="id"], input[name*="id"]');
      var pwEl = document.querySelector('input[type="password"], input[id*="pw"], input[name*="pw"]');
      if (idEl) { idEl.focus(); idEl.value = id; idEl.dispatchEvent(new Event('input', { bubbles: true })); }
      if (pwEl) { pwEl.focus(); pwEl.value = pw; pwEl.dispatchEvent(new Event('input', { bubbles: true })); }
    } catch (e) {}
  }

  // ── 명령 처리 ─────────────────────────────────────────────────────────────
  function processCommand(rawText) {
    var text = rawText.trim();
    // 로그인 온보딩 흐름 우선 처리
    if (window._loginFlow && window._loginFlow.active) {
      handleLoginFlow(text);
      return;
    }
    // 음성 인식 결과가 "켜 줘"처럼 띄어쓰기를 포함해도 토글 명령으로 처리한다.
    var compactText = text.replace(/\s+/g, '').replace(/[.!?。]/g, '');
    showBadge((_searchMode ? '🔍 ' : '🎙️ ') + '"' + text + '"');
    hideBadge(2000);

    // ── 검색 모드 (Shift+Space) ──────────────────────────────────────────────
    if (_searchMode) {
      _searchMode = false;
      if (text.length < 2) { speak('검색어를 말씀해주세요.'); return; }
      if (window.CDASearchAssist) { window.CDASearchAssist.voiceSearch(text); }
      else {
        speak('"' + text + '" 검색합니다.');
        setTimeout(function() {
          window.location.href = 'https://www.coupang.com/np/search?q=' + encodeURIComponent(text);
        }, 800);
      }
      return;
    }

    var action = null;
    if (['켜줘', '켜줘요', '열어줘', '시작해줘', '접근성켜줘', '뷰켜줘'].includes(compactText)) {
      action = 'TOGGLE_ON';
    } else if (['꺼줘', '꺼줘요', '닫아줘', '종료해줘', '접근성꺼줘', '뷰꺼줘'].includes(compactText)) {
      action = 'TOGGLE_OFF';
    }

    for (var i = 0; i < COMMANDS.length; i++) {
      if (action) break;
      for (var j = 0; j < COMMANDS[i].keys.length; j++) {
        if (text.includes(COMMANDS[i].keys[j])) { action = COMMANDS[i].action; break; }
      }
      if (action) break;
    }

    // 미인식 → AI 위임 (검색 아님)
    if (!action) { sendToAI(text); return; }

    // ── 검색 ──
    if (action === 'SEARCH_QUERY') {
      var q = extractSearchQuery(text);
      if (q.length < 2) { speak('검색어를 말씀해주세요. 예: 삼성 이어폰 검색해줘'); return; }
      if (window.CDASearchAssist) { window.CDASearchAssist.voiceSearch(q); }
      else { speak('"' + q + '" 검색합니다.'); window.location.href = 'https://www.coupang.com/np/search?q=' + encodeURIComponent(q); }
      return;
    }

    // ── 검색 결과 탐색 ──
    if (action === 'READ_RESULTS') { if (window.CDASearchAssist) window.CDASearchAssist.readResults();   return; }
    if (action === 'SORT_PRICE')   { if (window.CDASearchAssist) window.CDASearchAssist.sortByPrice();   return; }
    if (action === 'SORT_RATING')  { if (window.CDASearchAssist) window.CDASearchAssist.sortByRating();  return; }
    if (action === 'BATCH_REVIEW') {
      if (window.CDAProductCompare) {
        window.CDAProductCompare.compareCurrentResults(true); // AI 비교
      } else if (window.CDASearchAssist) {
        window.CDASearchAssist.analyzeTop5();
      }
      return;
    }
    if (action === 'GO_1') { if (window.CDASearchAssist) window.CDASearchAssist.navigateTo(1); return; }
    if (action === 'GO_2') { if (window.CDASearchAssist) window.CDASearchAssist.navigateTo(2); return; }
    if (action === 'GO_3') { if (window.CDASearchAssist) window.CDASearchAssist.navigateTo(3); return; }
    if (action === 'GO_4') { if (window.CDASearchAssist) window.CDASearchAssist.navigateTo(4); return; }
    if (action === 'GO_5') { if (window.CDASearchAssist) window.CDASearchAssist.navigateTo(5); return; }

    // ── "N번 리뷰 알려줘" — 해당 상품으로 이동 후 자동 리뷰 분석 ────────────
    var reviewMatch = text.match(/([1-5]번|첫\s*번째|두\s*번째|세\s*번째|네\s*번째|다섯\s*번째)\s*(리뷰|후기|장단점|평가)/);
    if (reviewMatch) {
      var numText = reviewMatch[1].replace(/\s/g, '');
      var numMap = { '1번':1,'첫번째':1,'2번':2,'두번째':2,'3번':3,'세번째':3,'4번':4,'네번째':4,'5번':5,'다섯번째':5 };
      var idx = numMap[numText] || parseInt(numText);
      if (idx && window.CDASearchAssist) { window.CDASearchAssist.navigateToAndReview(idx); return; }
    }

    // ── "이전 상품" / "다음 상품" (저장된 검색 결과로 이동) ─────────────────
    if (text.includes('이전 상품') || text.includes('이전으로') || text.includes('뒤로')) {
      navigateRelative(-1); return;
    }
    if (text.includes('다음 상품') || text.includes('다음으로') || text.includes('앞으로')) {
      navigateRelative(1); return;
    }
    if (text.includes('목록으로') || text.includes('검색 결과로') || text.includes('목록 돌아가')) {
      chrome.storage.local.get(['cdaSearchResults'], function(r) {
        if (r.cdaSearchResults && window.history.length > 1) { window.history.back(); }
        else speak('검색 결과 페이지로 이동하려면 브라우저 뒤로가기를 사용하세요.');
      });
      return;
    }

    // ── CDA 토글 ──
    if (action === 'TOGGLE_ON') {
      if (!document.getElementById('cda-root')) {
        document.dispatchEvent(new CustomEvent('CDA_RUN_PIPELINE', { detail: { mode: 'product' } }));
        speak('접근성 뷰를 켭니다.');
      } else { speak('이미 접근성 뷰가 켜져 있습니다.'); }
      return;
    }
    if (action === 'TOGGLE_OFF') {
      if (document.getElementById('cda-root')) { executeAction('TOGGLE_OFF'); speak('접근성 뷰를 닫습니다.'); }
      else { speak('접근성 뷰가 닫혀 있습니다.'); }
      return;
    }
    if (action === 'HELP') {
      speak(
        '스페이스를 누르고 자유롭게 말씀해 주세요. ' +
        'AI가 의도를 파악해서 실행합니다. ' +
        '예를 들어 "이 상품 얼마야", "배송 언제쯤 돼", "리뷰 어때", "좀 더 싼 거 보여줘", "담아줘" 처럼 말하면 됩니다. ' +
        '검색은 Shift와 스페이스를 같이 누르고 상품명을 말하세요. ' +
        ''
      );
      return;
    }

    executeAction(action);
  }

  // ── 오버레이 섹션 이동 헬퍼 ─────────────────────────────────────────────
  var ROLE_LABEL = {
    productTitle: '상품명', price: '가격', buyButton: '구매 버튼',
    delivery: '배송 정보', optionSelector: '옵션 선택',
    review: '리뷰', detail: '상품 상세',
  };

  function getOverlaySections() {
    var root = document.getElementById('cda-root');
    if (!root) return [];
    return Array.from(root.querySelectorAll('.cda-section'));
  }

  function getCurrentSectionIndex(sections) {
    var rootEl = document.getElementById('cda-root');
    var scrollTop = rootEl ? rootEl.scrollTop : 0;
    var viewH = rootEl ? rootEl.clientHeight : window.innerHeight;
    var best = 0;
    sections.forEach(function(s, i) {
      var top = s.offsetTop - scrollTop;
      if (top <= viewH * 0.5) best = i;
    });
    return best;
  }

  function scrollOverlayToSection(sections, idx) {
    var root = document.getElementById('cda-root');
    if (!root || !sections[idx]) return;
    // scroll-snap 컨테이너는 root.scrollTo로 이동
    root.scrollTo({ top: sections[idx].offsetTop, behavior: 'smooth' });
    var role = sections[idx].getAttribute('data-role');
    var textEl = sections[idx].querySelector('.cda-content-text');
    var text = textEl ? textEl.textContent.trim().slice(0, 120) : '';
    var label = ROLE_LABEL[role] || role || '';
    speak(label + (text ? ': ' + text : ' 섹션입니다.'));
  }

  function jumpToRole(role) {
    var root = document.getElementById('cda-root');
    var sec = root ? root.querySelector('.cda-section[data-role="' + role + '"]') : null;
    if (sec) {
      root.scrollTo({ top: sec.offsetTop, behavior: 'smooth' });
      var textEl = sec.querySelector('.cda-content-text');
      var text = textEl ? textEl.textContent.trim().slice(0, 120) : '';
      speak((ROLE_LABEL[role] || '') + (text ? ': ' + text : ' 섹션입니다.'));
      return;
    }

    // 오버레이 없거나 섹션 없음 -> 페이지 폴백
    var pageText = findRoleInPage(role);
    if (pageText) {
      speak((ROLE_LABEL[role] || '') + ': ' + pageText);
      return;
    }

    if (!root) { speak('접근성 뷰가 닫혀 있습니다. 켜줘 라고 말씀해주세요.'); }
    else { speak((ROLE_LABEL[role] || role) + ' 섹션을 찾지 못했습니다.'); }
  }

  // 폴백: 오버레이가 없거나 섹션이 발견되지 않을 때 페이지에서 직접 역할을 찾아 읽음
  function findRoleInPage(role) {
    try {
      if (role === 'productTitle') {
        var t = document.querySelector('[class*="prod-buy-info__title"], [class*="prod-name"], h1, h2');
        if (t) return (t.innerText || t.textContent || '').trim();
      }
      if (role === 'price') {
        var p = document.querySelector('[class*="total-price"], [class*="prod-price"], [class*="product-price"], [class*="price"]');
        if (p) return (p.innerText || p.textContent || '').trim();
      }
      if (role === 'delivery') {
        var d = document.querySelector('[class*="delivery"] , [class*="shipping"], .prod-delivery-info');
        if (d) return (d.innerText || d.textContent || '').trim();
      }
      if (role === 'review') {
        var r = document.querySelector('[class*="review"], [class*="rating"], .review');
        if (r) return (r.innerText || r.textContent || '').trim();
      }
      if (role === 'detail') {
        var det = document.querySelector('[class*="product-info"], [class*="product-detail"], #productDetail, .prod-description');
        if (det) return (det.innerText || det.textContent || '').trim().slice(0, 200);
      }
    } catch (e) { return null; }
    return null;
  }

  function getFontLevel(root) {
    return parseInt(root.getAttribute('data-cda-font') || '0');
  }
  function setFontLevel(root, level) {
    root.classList.remove('cda-fs-1', 'cda-fs-2', 'cda-fs-3');
    if (level > 0) root.classList.add('cda-fs-' + level);
    root.setAttribute('data-cda-font', String(level));
    var sizes = [18, 20, 22, 24];
    speak('글자 크기 ' + (sizes[level] || 18) + '픽셀로 변경했습니다.');
    try { chrome.storage.local.set({ cdaFontSizeLevel: level }); } catch(e) {}
  }

  // ── 액션 실행 ─────────────────────────────────────────────────────────────
  function executeAction(action) {
    var handler = window.CDAShortcutHandler;
    var assist  = window.CDACoupangAssist;
    var root, sections, idx;

    switch (action) {

      // ── 오버레이 섹션 이동 ──
      case 'SECTION_NEXT':
        sections = getOverlaySections();
        if (!sections.length) { speak('접근성 뷰가 닫혀 있습니다. 켜줘 라고 말씀해주세요.'); break; }
        idx = getCurrentSectionIndex(sections);
        if (idx >= sections.length - 1) { speak('마지막 섹션입니다.'); break; }
        scrollOverlayToSection(sections, idx + 1);
        break;

      case 'SECTION_PREV':
        sections = getOverlaySections();
        if (!sections.length) { speak('접근성 뷰가 닫혀 있습니다. 켜줘 라고 말씀해주세요.'); break; }
        idx = getCurrentSectionIndex(sections);
        if (idx <= 0) { speak('첫 번째 섹션입니다.'); break; }
        scrollOverlayToSection(sections, idx - 1);
        break;

      case 'READ_CURRENT':
        sections = getOverlaySections();
        if (!sections.length) { speak('접근성 뷰가 닫혀 있습니다.'); break; }
        idx = getCurrentSectionIndex(sections);
        scrollOverlayToSection(sections, idx);
        break;

      case 'JUMP_TITLE':    jumpToRole('productTitle');   break;
      case 'JUMP_PRICE':    jumpToRole('price');          break;
      case 'JUMP_BUY':      jumpToRole('buyButton');      break;
      case 'JUMP_DELIVERY': jumpToRole('delivery');       break;
      case 'JUMP_REVIEW':   jumpToRole('review');         break;
      case 'JUMP_DETAIL':   jumpToRole('detail');         break;
      case 'JUMP_OPTION':   jumpToRole('optionSelector'); break;

      // ── 접근성 설정 ──
      case 'FONT_UP':
        root = document.getElementById('cda-root');
        if (!root) { speak('접근성 뷰가 닫혀 있습니다.'); break; }
        setFontLevel(root, Math.min(getFontLevel(root) + 1, 3));
        break;

      case 'FONT_DOWN':
        root = document.getElementById('cda-root');
        if (!root) { speak('접근성 뷰가 닫혀 있습니다.'); break; }
        setFontLevel(root, Math.max(getFontLevel(root) - 1, 0));
        break;

      case 'HIGH_CONTRAST':
        root = document.getElementById('cda-root');
        if (!root) { speak('접근성 뷰가 닫혀 있습니다.'); break; }
        var on = root.classList.toggle('cda-high-contrast');
        speak(on ? '고대비 모드를 켰습니다.' : '고대비 모드를 껐습니다.');
        try { chrome.storage.local.set({ cdaHighContrast: on }); } catch(e) {}
        break;

      case 'BEGIN_LOGIN':
        beginLoginFlow();
        break;

      // ── 상품 페이지 포커스 (오버레이 우선 → 직접 DOM 추출 폴백) ──
      case 'FOCUS_TITLE':
        if (document.getElementById('cda-root')) { jumpToRole('productTitle'); }
        else if (handler) { handler.focusTargetByType('productTitle'); }
        else {
          var h1 = document.querySelector('h1, .prod-buy-header__title, [class*="product-title"]');
          speak(h1 ? '상품명: ' + (h1.innerText || '').trim().slice(0, 80) : '상품명을 찾지 못했습니다.');
        }
        break;

      case 'FOCUS_PRICE':
        if (document.getElementById('cda-root')) { jumpToRole('price'); }
        else if (handler) { handler.focusTargetByType('price'); }
        else {
          var priceEl = document.querySelector('.prod-price-amount, .total-price, [class*="sale-price"], [class*="price-value"]');
          if (priceEl) {
            var pTxt = (priceEl.innerText || '').replace(/\s+/g, ' ').trim();
            speak('가격: ' + pTxt.slice(0, 40));
          } else {
            var m = (document.body.innerText || '').match(/([\d,]+원)/);
            speak(m ? '가격: ' + m[1] : '가격 정보를 찾지 못했습니다.');
          }
        }
        break;

      case 'FOCUS_BUY':
        if (document.getElementById('cda-root')) { jumpToRole('buyButton'); }
        else if (handler) { handler.focusTargetByType('buyButton'); }
        else {
          var buyBtn = document.querySelector('button[class*="buy"], button[class*="cart"], .prod-btn-wrap button');
          if (buyBtn) { buyBtn.focus(); speak('구매 버튼으로 이동했습니다. Enter 키를 눌러 선택하세요.'); }
          else speak('구매 버튼을 찾지 못했습니다.');
        }
        break;

      case 'FOCUS_DETAIL':
        if (document.getElementById('cda-root')) { jumpToRole('detail'); }
        else if (handler) { handler.focusTargetByType('detail'); }
        else {
          var detailEl = document.querySelector('[class*="product-detail"], .detail-area, article');
          speak(detailEl ? '상품 상세: ' + (detailEl.innerText || '').trim().slice(0, 100) + '...' : '상세 정보를 찾지 못했습니다.');
        }
        break;

      case 'REVIEW':
        if (document.getElementById('cda-root')) { jumpToRole('review'); }
        if (window.CDAReviewAnalyzer) {
          window.CDAReviewAnalyzer.analyzeAndSpeak();
        } else {
          speak('리뷰 분석을 시작합니다.');
        }
        break;

      case 'DELIVERY_INFO':
        if (document.getElementById('cda-root')) { jumpToRole('delivery'); }
        else if (assist) { assist.readDelivery(); }
        else {
          var delivEl = document.querySelector('[class*="delivery"], [class*="shipping"], [class*="rocket"]');
          if (delivEl) {
            var dTxt = (delivEl.innerText || '').replace(/\s+/g, ' ').trim();
            speak('배송 정보: ' + dTxt.slice(0, 80));
          } else {
            speak('배송 정보를 찾지 못했습니다.');
          }
        }
        break;

      case 'DESCRIBE_IMAGE':
        if (assist) { assist.describeImage(); }
        else { speak('이미지 분석 모듈이 준비되지 않았습니다.'); }
        break;
      case 'ADD_TO_CART':
        if (assist) { assist.addToCart(); }
        else { speak('장바구니 모듈이 없습니다.'); }
        break;

      case 'READ_CART':
        if (assist && typeof assist.readCartContents === 'function') { assist.readCartContents(); }
        else { speak('장바구니 정보를 읽을 수 없습니다.'); }
        break;

      case 'BUY_NOW':
        if (assist && typeof assist.buyNow === 'function') { assist.buyNow(); }
        else { speak('바로 구매 모듈이 없습니다.'); }
        break;

      case 'CHECK_LOGIN':
        if (assist && typeof assist.checkLoginStatus === 'function') { assist.checkLoginStatus(); }
        else { speak('로그인 상태를 확인할 수 없습니다.'); }
        break;

      case 'TOGGLE_OFF':
        if (window.CDADomBuilder) window.CDADomBuilder.unmountAccessibilityView();
        if (window.CDATabIndex)   window.CDATabIndex.restoreOriginalPageFocus();
        break;
    }
  }

  // ── 저장된 검색 결과로 이전/다음 상품 이동 ──────────────────────────────
  function navigateRelative(delta) {
    chrome.storage.local.get(['cdaSearchResults', 'cdaCurrentProductIndex'], function (r) {
      var results = r.cdaSearchResults;
      var cur     = typeof r.cdaCurrentProductIndex === 'number' ? r.cdaCurrentProductIndex : -1;
      if (!results || !results.length) {
        speak('저장된 검색 결과가 없습니다. 검색 결과 페이지에서 상품을 선택해주세요.');
        return;
      }
      var next = cur + delta;
      if (next < 0)              { speak('첫 번째 상품입니다.'); return; }
      if (next >= results.length) { speak('마지막 상품입니다.'); return; }
      var r2 = results[next];
      chrome.storage.local.set({ cdaCurrentProductIndex: next });
      speak((next + 1) + '번 ' + r2.title + '으로 이동합니다.');
      try {
        // 저장해 두었다가 뒤로가기로 복귀했을 때 재실행하도록 설정
        sessionStorage.setItem('cdaPendingResume', JSON.stringify({ type: 'navigateTo', index: next }));
      } catch (e) {}
      setTimeout(function () { window.location.href = r2.url; }, 900);
    });
  }

  // ── AI 자연어 위임 ────────────────────────────────────────────────────────
  function buildPageContext() {
    var state     = window.CDA_STATE || {};
    var targetMap = state.targetMap  || {};
    var root      = document.getElementById('cda-root');
    var isSearch  = !!(window.CDASearchAssist && window.CDASearchAssist.isSearchPage());

    var titleEl = targetMap.productTitle ? document.getElementById(targetMap.productTitle.id) : null;
    var priceEl = targetMap.price        ? document.getElementById(targetMap.price.id)        : null;

    // 현재 보이는 섹션 감지
    var currentSection = '';
    if (root) {
      var secs = Array.from(root.querySelectorAll('.cda-section'));
      var idx  = getCurrentSectionIndex(secs);
      currentSection = (secs[idx] && secs[idx].getAttribute('data-role')) || '';
    }

    return {
      pageType:          isSearch ? 'search' : (document.querySelector('.prod-buy-header__title') ? 'product' : 'home'),
      overlayOpen:       !!root,
      currentSection:    ROLE_LABEL[currentSection] || currentSection,
      availableSections: Object.keys(targetMap).map(function(r){ return ROLE_LABEL[r] || r; }),
      productTitle:      titleEl ? (titleEl.innerText||'').trim().slice(0,80) : '알 수 없음',
      price:             priceEl ? (priceEl.innerText||'').trim().slice(0,40) : '알 수 없음',
    };
  }

  function sendToAI(userText) {
    chrome.storage.local.get(['cdaApiKey'], function (result) {
      if (!result.cdaApiKey) {
        speak('"' + userText + '" 명령을 인식하지 못했습니다. 도움말이라고 말해보세요.');
        return;
      }
      speak('잠깐만요.');

      chrome.runtime.sendMessage({
        type: 'CDA_VOICE_AI',
        command: userText,
        pageContext: buildPageContext(),
      }, function (response) {
        if (!response || !response.success) {
          speak('AI 처리 중 오류가 발생했습니다.');
          return;
        }
        var res = response.result;
        var action = res.action && res.action !== 'null' ? res.action : null;

        // GO_N 처리
        if (action && /^GO_[1-5]$/.test(action)) {
          var n = parseInt(action.replace('GO_', ''));
          if (window.CDASearchAssist) window.CDASearchAssist.navigateTo(n);
          if (res.speak) speak(res.speak);
          return;
        }

        // SEARCH_QUERY 처리
        if (action === 'SEARCH_QUERY') {
          var q = (res.searchQuery || '').trim();
          if (q.length >= 2) {
            if (res.speak) speak(res.speak);
            setTimeout(function() {
              if (window.CDASearchAssist) { window.CDASearchAssist.voiceSearch(q); }
              else { window.location.href = 'https://www.coupang.com/np/search?q=' + encodeURIComponent(q); }
            }, 800);
          } else {
            speak('검색어를 다시 말씀해주세요.');
          }
          return;
        }

        // 나머지 액션 실행
        if (action) executeAction(action);
        if (res.speak) speak(res.speak);
      });
    });
  }

  // ── 음성 인식 ─────────────────────────────────────────────────────────────
  function startListening(searchMode) {
    if (isListening) return;
    _searchMode = !!searchMode;
    // 검색 모드(onend 콜백)일 땐 TTS가 이미 끝났으므로 취소 불필요
    if (!searchMode) speechSynthesis.cancel();
    recognition = new SpeechRecognition();
    recognition.lang = 'ko-KR';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    recognition.onstart = function () {
      isListening = true;
      showBadge(_searchMode ? '🔍 검색어를 말씀해 주세요' : '🎙️ 명령을 말씀해 주세요');
    };
    recognition.onresult = function (e) { processCommand(e.results[0][0].transcript); };
    recognition.onerror  = function (e) {
      if (e.error !== 'no-speech' && e.error !== 'aborted') console.warn('[CDA][voiceCommands] 오류:', e.error);
      hideBadge(300); isListening = false;
    };
    recognition.onend = function () { isListening = false; hideBadge(300); };

    try { recognition.start(); } catch (e) { isListening = false; }
  }

  function stopListening() { if (recognition && isListening) try { recognition.stop(); } catch (e) {} }

  // ── 키보드 트리거 ─────────────────────────────────────────────────────────
  // Space       = 명령 모드 (이동, 읽기, 토글 등)
  // Shift+Space = 검색 모드 (말한 내용을 쿠팡에서 바로 검색)
  document.addEventListener('keydown', function (e) {
    if (e.code !== 'Space' || isListening) return;
    if (!window.location.hostname.includes('coupang.com')) return;

    var active = document.activeElement;
    if (active) {
      var tag = (active.tagName || '').toLowerCase();
      if (['input','textarea','select'].includes(tag) || active.isContentEditable) return;
    }

    e.preventDefault();
    if (e.shiftKey) {
      // 검색 모드 — speak() 완료 후 마이크 시작 (onend로 TTS 끊김 방지)
      var _su = new SpeechSynthesisUtterance('검색어를 말씀해주세요.');
      _su.lang = 'ko-KR'; _su.rate = 1.05;
      _su.onend = function () { startListening(true); };
      speechSynthesis.cancel();
      speechSynthesis.speak(_su);
    } else {
      // 명령 모드
      startListening(false);
    }
  }, true);

  // 다른 확장과 단축키가 충돌해 toggle-cda가 미배정된 경우에만 Alt+Z를 직접 처리한다.
  document.addEventListener('keydown', function (e) {
    if (!_useAltZFallback || !e.altKey || e.ctrlKey || e.shiftKey || e.code !== 'KeyZ') return;
    if (!window.location.hostname.includes('coupang.com')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (document.getElementById('cda-root')) {
      executeAction('TOGGLE_OFF');
    } else {
      document.dispatchEvent(new CustomEvent('CDA_RUN_PIPELINE', { detail: { mode: 'product' } }));
    }
  }, true);

  // ── Alt+R: 마지막 음성 다시 듣기 ────────────────────────────────────────
  document.addEventListener('keydown', function (e) {
    if (!e.altKey || e.code !== 'KeyR') return;
    if (!window.location.hostname.includes('coupang.com')) return;
    e.preventDefault();
    if (!_lastSpokenText) {
      speak('다시 들을 내용이 없습니다.');
      return;
    }
    speechSynthesis.cancel();
    var utt = new SpeechSynthesisUtterance(_lastSpokenText + ' 다시 들으시려면 Alt R을 누르세요.');
    utt.lang = 'ko-KR'; utt.rate = 1.05;
    speechSynthesis.speak(utt);
  }, true);

  // ── 쿠팡 모든 페이지 진입 안내 메시지 ──────────────────────────────────
  if (window.location.hostname.includes('coupang.com')) {
    var _href    = window.location.href;
    var _isLogin   = window.location.hostname.includes('login.coupang.com');
    var _isSearch  = /\/(np\/search|np\/categories|np\/campaigns)/.test(_href);
    var _isProduct = /\/(vp\/products|np\/viewer\/products)/.test(_href);
    var _isHome    = /coupang\.com\/?(\?.*)?$/.test(_href.split('?')[0]);

    var _msg;
    if (_isLogin) {
      _msg = ''; // 로그인 페이지는 아래 별도 처리
    } else if (_isSearch) {
      _msg =
        '쿠팡 검색 결과 페이지입니다. ' +
        '스페이스를 누르고 첫번째, 두번째 라고 말하면 해당 상품으로 이동합니다. ' +
        '가격순, 비교해줘, 켜줘 등도 말할 수 있습니다.';
    } else if (_isProduct) {
      _msg =
        '쿠팡 상품 상세 페이지입니다. ' +
        '스페이스를 누르고 켜줘 라고 하거나 Alt Z를 눌러 접근성 뷰를 여세요. ' +
        '접근성 뷰에서 상품명, 가격, 배송, 리뷰를 순서대로 탐색할 수 있습니다.';
    } else if (_isHome) {
      _msg =
        '쿠팡 홈에 오신 것을 환영합니다. ' +
        'Shift와 스페이스를 함께 누르고 검색어를 말씀해주세요. ' +
        '스페이스를 누르고 도움말 이라고 하면 사용법을 알려드립니다.';
    } else {
      _msg =
        '쿠팡 페이지입니다. ' +
        '스페이스를 누르고 명령을 말씀해주세요.';
    }

    // ── 로그인 페이지 도착 시 자동 포커스 ──────────────────────────────
    if (_isLogin) {
      try {
        chrome.storage.local.get(['cdaFocusLoginField'], function (r) {
          if (!r.cdaFocusLoginField) return;
          chrome.storage.local.remove('cdaFocusLoginField');
          setTimeout(function () {
            var idInput = document.querySelector('input[id*="memberId"], input[id*="id"], input[name*="id"], input[type="text"]');
            if (idInput) {
              idInput.focus();
              speak('로그인 페이지입니다. 아이디 입력란에 포커스했습니다. 크롬 자동완성 또는 키보드로 입력하세요. 입력 후 스페이스를 누르고 로그인이라고 말씀해주세요.');
            } else {
              speak('로그인 페이지입니다. 아이디와 비밀번호를 입력한 후, 스페이스를 누르고 로그인이라고 말씀해주세요.');
            }
          }, 1500);
        });
      } catch(e) {}
    }

    setTimeout(function () { speak(_msg); }, 1500);
  }

  // 뒤로가기 후 복구: 이전에 저장한 내비게이션 명령이 있으면 검색 결과 페이지에서 재실행
  try {
    var pending = sessionStorage.getItem('cdaPendingResume');
    if (pending) {
      var p = JSON.parse(pending);
      if (p && p.type === 'navigateTo' && window.CDASearchAssist && window.CDASearchAssist.isSearchPage && window.CDASearchAssist.isSearchPage()) {
        // 약간 지연 후 실행해서 페이지 렌더링이 끝나게 함
        setTimeout(function(){
          try { window.CDASearchAssist.navigateTo(p.index + 1); } catch(e){}
        }, 900);
        try { sessionStorage.removeItem('cdaPendingResume'); } catch(e){}
      }
    }
  } catch (e) {}

  window.CDAVoiceCommands = {
    start: startListening,
    stop: stopListening,
    test: {
      processCommand: processCommand,
      beginLoginFlow: beginLoginFlow,
      handleLoginFlow: handleLoginFlow,
      normalizeLoginText: normalizeLoginText,
      extractSearchQuery: extractSearchQuery,
    }
  };
  console.log('[CDA][voiceCommands] v2 로드 — 검색/결과 탐색/리뷰 비교 지원');
})();
