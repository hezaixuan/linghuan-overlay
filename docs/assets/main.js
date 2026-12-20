/* 灵幻抖音悬浮小窗 · 官网交互脚本（无依赖） */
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

  // 复制邮箱
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    var original = btn.textContent;
    var timer = null;
    btn.addEventListener('click', function () {
      var text = btn.getAttribute('data-copy') || '';
      function done(ok) {
        btn.textContent = ok ? '已复制' : '复制失败，请手动选中';
        clearTimeout(timer);
        timer = setTimeout(function () { btn.textContent = original; }, 1800);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallbackCopy(text)); });
      } else {
        done(fallbackCopy(text));
      }
    });
  });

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
