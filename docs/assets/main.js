/* 灵幻悬浮小窗 · 官网交互脚本（无依赖） */
(function () {
  'use strict';

  // 年份
  var year = String(new Date().getFullYear());
  document.querySelectorAll('[data-year]').forEach(function (el) { el.textContent = year; });

  // 滚动进场
  var reveals = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion || !('IntersectionObserver' in window)) {
    reveals.forEach(function (el) { el.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var el = entry.target;
        var delay = 0;
        var parent = el.parentElement;
        if (parent) {
          var sibs = Array.prototype.filter.call(parent.children, function (c) {
            return c.classList && c.classList.contains('reveal');
          });
          delay = Math.min(sibs.indexOf(el), 8) * 70;
        }
        setTimeout(function () { el.classList.add('in'); }, Math.max(0, delay));
        io.unobserve(el);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach(function (el) { io.observe(el); });
  }

  // 页内锚点：自己接管滚动（预览面板的内嵌 frame 里，原生 #hash 跳转有时不会滚动）
  var currentPage = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  function scrollToHash(hash, smooth) {
    if (!hash || hash === '#') return false;
    var target = null;
    try { target = document.querySelector(hash); } catch (e) { target = null; }
    if (!target) return false;
    target.scrollIntoView({ behavior: smooth && !reduceMotion ? 'smooth' : 'auto', block: 'start' });
    return true;
  }
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (href.charAt(0) === '#') {
      if (scrollToHash(href, true)) {
        e.preventDefault();
        if (history.replaceState) { try { history.replaceState(null, '', href); } catch (err) {} }
      }
      return;
    }
    var m = href.match(/^(?:\.\/)?([a-z0-9-]+\.html)?#(.+)$/i);
    if (m && (!m[1] || m[1].toLowerCase() === currentPage)) {
      if (scrollToHash('#' + m[2], true)) e.preventDefault();
    }
  });
  // 从其它页面带着 #hash 进来（或刷新时），加载后主动滚到目标区块
  if (location.hash) {
    var initialHash = location.hash;
    window.addEventListener('load', function () {
      setTimeout(function () { scrollToHash(initialHash, false); }, 80);
    });
  }

  // 复制邮箱（按钮与 mailto 链接通用：拦截默认跳转，改为复制地址，避免系统没有邮件客户端时弹出「选择打开方式」）
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    var original = btn.textContent;
    var timer = null;
    btn.addEventListener('click', function (e) {
      if (btn.tagName === 'A') e.preventDefault();
      var text = btn.getAttribute('data-copy') || '';
      function done(ok) {
        btn.textContent = ok ? (btn.getAttribute('data-copy-done') || '已复制') : '复制失败，请手动选中';
        clearTimeout(timer);
        timer = setTimeout(function () { btn.textContent = original; }, 2200);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallbackCopy(text)); });
      } else {
        done(fallbackCopy(text));
      }
    });
  });

  // 下载页：探测各条加速线路是否可用，主按钮自动切到优先级最高且可用的那条
  (function () {
    var cards = document.querySelectorAll('.dl-card[data-dl]');
    if (!cards.length || typeof fetch !== 'function' || typeof AbortController !== 'function') return;
    var names = ['线路一', '线路二', '线路三', '线路四', '线路五', '线路六'];
    cards.forEach(function (card) {
      var main = card.querySelector('.dl-main');
      var links = Array.prototype.slice.call(card.querySelectorAll('a[data-mirror]'));
      var lineEl = card.querySelector('[data-line-name]');
      if (!main || !links.length) return;
      var urls = links.map(function (a) { return a.href; });
      var alive = urls.map(function () { return false; });
      var pending = urls.length;
      var decided = false;

      function decide() {
        if (decided) return;
        decided = true;
        for (var i = 0; i < alive.length; i++) {
          if (alive[i]) {
            main.href = urls[i];
            if (lineEl) lineEl.textContent = '已自动选择：' + names[i] + ' · 点击直接下载';
            return;
          }
        }
        if (lineEl) lineEl.textContent = '若下载没有开始，请点下方「换条线路」';
      }

      urls.forEach(function (url, i) {
        var ctrl = new AbortController();
        var over = false;
        var timer = setTimeout(function () {
          over = true;
          try { ctrl.abort(); } catch (e) {}
          if (--pending <= 0) decide();
        }, 4000);
        fetch(url, { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal })
          .then(function () {
            clearTimeout(timer);
            try { ctrl.abort(); } catch (e) {}
            if (over) return;
            over = true;
            alive[i] = true;
            if (--pending <= 0) decide();
          })
          .catch(function () {
            clearTimeout(timer);
            if (over) return;
            over = true;
            if (--pending <= 0) decide();
          });
      });
      // 最多等 2 秒收集结果，之后按优先级选一条
      setTimeout(decide, 2000);
    });
  })();

  // 下载点击静默计数：只上报不展示；作者在 stats.html 查看
  (function () {
    var COUNTER = 'https://abacus.jasoncameron.dev/hit/hezaixuan-linghuan/';
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var card = a.closest('.dl-card[data-dl]');
      if (!card) return;
      var isDownload = a.classList.contains('dl-main') || a.hasAttribute('data-mirror');
      if (!isDownload) return;
      var key = card.getAttribute('data-dl') === 'source' ? 'source' : 'portable';
      try {
        fetch(COUNTER + key + '?_=' + Date.now(), { mode: 'no-cors', cache: 'no-store', keepalive: true }).catch(function () {});
      } catch (err) {}
    });
  })();

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }
})();
