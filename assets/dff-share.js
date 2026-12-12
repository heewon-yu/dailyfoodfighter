/* Everyday.zip — 결과 페이지 공유 바 (2026-12-04)
 * 사용: 페이지에 <div class="dff-share" data-dff-share="문구"></div> 를 두고 이 스크립트를 한 번 불러온다.
 * - Web Share API(navigator.share)를 지원하면 '공유하기', 항상 '링크 복사'를 붙인다.
 * - 링크 복사는 클립보드 API 실패 시 execCommand로 한 번 더 시도한다.
 * - GA4 'share' 이벤트로 어느 페이지가 공유되는지 남긴다(전송 실패는 조용히 무시).
 * - JS가 없으면 빈 div만 남고 아무것도 그리지 않는다.
 */
(function () {
  'use strict';

  var STYLE_ID = 'dff-share-style';
  var CSS = [
    '.dff-share{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:28px 0 0;padding:14px 16px;',
    'border:1px solid var(--dff-share-line,#e2e8f0);border-radius:14px;background:var(--dff-share-bg,#f8fafc);',
    'font-size:13.5px;line-height:1.45;color:var(--dff-share-ink,#475569)}',
    '.dff-share__label{flex:1 1 180px;min-width:0;font-weight:700;color:var(--dff-share-title,#1e293b)}',
    '.dff-share__label small{display:block;margin-top:2px;font-weight:500;font-size:12px;color:var(--dff-share-ink,#64748b)}',
    '.dff-share button{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px;border-radius:999px;',
    'border:1px solid var(--dff-share-line,#cbd5e1);background:#fff;color:var(--dff-share-ink,#334155);',
    'font:inherit;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,color .15s}',
    '.dff-share button:hover{border-color:var(--dff-share-accent,#475569);color:var(--dff-share-accent,#0f172a)}',
    '.dff-share button:focus-visible{outline:3px solid var(--dff-share-accent,#475569);outline-offset:2px}',
    '.dff-share button[data-state="done"]{border-color:#0f766e;background:#ecfdf5;color:#0f766e}',
    '@media(max-width:520px){.dff-share{gap:7px;padding:12px 13px}.dff-share button{flex:1 1 0;justify-content:center;min-height:44px;padding:0 10px;font-size:13px}}'
  ].join('');

  function addStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function track(method) {
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'share', {
          method: method,
          content_type: 'page',
          item_id: location.pathname
        });
      }
    } catch (e) { /* 애널리틱스 실패는 무시 */ }
  }

  function fallbackCopy(text) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        ok ? resolve() : reject(new Error('copy blocked'));
      } catch (e) {
        reject(e);
      }
    });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () { return fallbackCopy(text); });
    }
    return fallbackCopy(text);
  }

  function flash(btn, label, doneText) {
    btn.textContent = doneText;
    btn.setAttribute('data-state', 'done');
    setTimeout(function () {
      btn.textContent = label;
      btn.removeAttribute('data-state');
    }, 1800);
  }

  function describe() {
    var m = document.querySelector('meta[name="description"]');
    var text = m && m.getAttribute('content') ? m.getAttribute('content').trim() : '';
    if (text.length > 90) text = text.slice(0, 90).replace(/\s+\S*$/, '') + '…';
    return text;
  }

  function build(box) {
    if (box.getAttribute('data-dff-share-ready') === '1') return;
    box.setAttribute('data-dff-share-ready', '1');

    var label = document.createElement('span');
    label.className = 'dff-share__label';
    var main = box.getAttribute('data-dff-share') || '이 결과가 도움이 됐다면 공유해 주세요';
    label.textContent = main;
    var sub = box.getAttribute('data-dff-share-note');
    if (sub) {
      var small = document.createElement('small');
      small.textContent = sub;
      label.appendChild(small);
    }
    box.appendChild(label);

    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = '🔗 링크 복사';
    copyBtn.addEventListener('click', function () {
      copyText(location.href).then(function () {
        flash(copyBtn, '🔗 링크 복사', '복사됨 ✓');
        track('copy_link');
      }).catch(function () {
        flash(copyBtn, '🔗 링크 복사', '주소창에서 복사');
      });
    });
    box.appendChild(copyBtn);

    if (navigator.share) {
      var shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.textContent = '📤 공유하기';
      shareBtn.addEventListener('click', function () {
        navigator.share({
          title: document.title,
          text: describe(),
          url: location.href
        }).then(function () {
          track('web_share');
        }).catch(function () { /* 사용자가 취소한 경우 */ });
      });
      box.appendChild(shareBtn);
    }
  }

  function init() {
    var boxes = document.querySelectorAll('[data-dff-share]');
    if (!boxes.length) return;
    addStyle();
    for (var i = 0; i < boxes.length; i++) build(boxes[i]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
