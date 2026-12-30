// 红果短剧（hongguoduanju.com）站点适配脚本（注入到页面执行）
// 1) 落地首屏（/?tab=home 或 /）自动滚入内容区：打开即可浏览/观看，不卡在下载引导页
// 2) 隐藏「下载 App / 添加桌面」等下载入口，拦截下载链接与唤起客户端的自定义协议
// 3) 搜索页（/search）补齐官网失效的搜索框，可直接输入关键词搜索
// 4) 窄窗口下官网把头部「登录」按钮藏掉（DOM 里还在、rect 为 0），在右上角补一个「登录」按钮，
//    点击触发官网原登录弹窗（手机验证码 / 红果·抖音 App 扫码）；登录后官网按钮消失则自动隐藏
// 5) 右上角「我的」抽屉：复用网页登录 Cookie 调官网 PC 同源接口，展示观看历史 / 收藏 / 点赞，点击直达播放
module.exports = `(function () {
  if (window.__lhHongguo) { window.__lhHongguo.tick(); return; }
  var EXACT = {
    '下载': 1, '下载App': 1, '下载红果短剧App': 1, '下载红果短剧': 1, '立即下载': 1,
    '下载客户端': 1, '扫码下载': 1, '打开App': 1, '添加红果短剧到桌面': 1, '添加桌面': 1
  };
  var DL_HREF = /(?:^|\\/)\\/?download(?:\\b|\\/|\\?|$)/i;
  var CUSTOM_SCHEME = /^(?!https?:)[a-z][a-z0-9+.-]*:/i;

  function hostOk() {
    return /(^|\\.)hongguoduanju\\.com$/i.test(location.hostname);
  }
  function isRoot() {
    return hostOk() && (location.pathname === '' || location.pathname === '/');
  }
  function visibleVideo() {
    var vs = document.querySelectorAll('video');
    for (var i = 0; i < vs.length; i++) {
      var r = vs[i].getBoundingClientRect();
      if (r.width > 120 && r.height > 120) return true;
    }
    return false;
  }
  function bodyHas(s) {
    return !!(document.body && (document.body.textContent || '').indexOf(s) >= 0);
  }
  // 落地首屏（下载引导页）特征：根路径 + 没有可见播放器 + 出现下载/滑动提示
  function inLanding() {
    if (!isRoot() || visibleVideo()) return false;
    return bodyHas('免费好剧') || bodyHas('滑动查看更多短剧') || bodyHas('下载红果短剧App');
  }
  function dismissSurvey() {
    var els = document.querySelectorAll('button, div, span, a');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.children && el.children.length) continue;
      var tx = (el.textContent || '').replace(/\\s+/g, '');
      if (tx === '暂不参与' || tx === '暂不参与调研' || tx === '以后再说' || tx === '暂不填写') {
        try { el.click(); return true; } catch (e) {}
      }
    }
    return false;
  }
  function enterFeed() {
    var step = Math.max(window.innerHeight || 0, 700);
    try { window.scrollTo(0, step); } catch (e) {}
    try { window.scrollBy(0, step); } catch (e) {}
    try {
      var target = document.body || document.documentElement;
      target.dispatchEvent(new WheelEvent('wheel', { deltaY: step, bubbles: true, cancelable: true }));
    } catch (e) {}
  }
  function hideNode(el) {
    if (!el || el.getAttribute('data-lh-hg') === '1') return;
    el.setAttribute('data-lh-hg', '1');
    el.style.setProperty('display', 'none', 'important');
  }
  // 命中的是内层文字 / 图标时，把只包裹它的外层按钮 / 悬浮容器一起隐藏，避免悬停又弹出二维码
  function hideAncestor(el) {
    var p = el.parentElement;
    if (!p || /^(BODY|HTML|MAIN|NAV|HEADER|SECTION)$/.test(p.tagName)) return;
    var et = (el.textContent || '').replace(/\\s+/g, '');
    var pt = (p.textContent || '').replace(/\\s+/g, '');
    if (pt && pt === et && p.children.length <= 2) hideNode(p);
  }
  function hideDownloads() {
    var els = document.querySelectorAll('a, button');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.getAttribute('data-lh-hg') === '1') continue;
      var tx = (el.textContent || '').replace(/\\s+/g, '');
      var href = (el.getAttribute('href') || '').trim();
      if (EXACT[tx] || (href && (DL_HREF.test(href) || CUSTOM_SCHEME.test(href)))) {
        hideNode(el);
        hideAncestor(el);
      }
    }
    // 下载二维码浮层 / 弹窗 / 悬停气泡：整块隐藏（只匹配小尺寸的浮层，不动正文）
    var boxes = document.querySelectorAll('div');
    for (var j = 0; j < boxes.length; j++) {
      var b = boxes[j];
      if (b.getAttribute('data-lh-hg') === '1') continue;
      if (b.children.length > 8) continue;
      var t = (b.textContent || '').replace(/\\s+/g, '');
      var hit = t.indexOf('扫码下载') >= 0 || t.indexOf('红果短剧APP下载二维码') >= 0 || (t.indexOf('下载安装') >= 0 && t.indexOf('红果短剧') >= 0 && t.length < 80);
      if (!hit) continue;
      var r = b.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.width > 400 || r.height > 420) continue;
      var pos = '';
      try { pos = getComputedStyle(b).position; } catch (e) {}
      if (pos === 'fixed' || pos === 'absolute' || pos === 'relative') hideNode(b);
    }
  }
  function blockClicks(e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = (a.getAttribute('href') || '').trim();
    if (DL_HREF.test(href) || CUSTOM_SCHEME.test(href)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  // 搜索页（/search）：官网网页版把头部搜索框 display:none 藏掉了，只剩一句失效的占位文案；
  // 这里在页面中央补一个可用的搜索框，提交后直接跳 /search/<关键词>（官网结果页本身可用）
  function isSearchHome() {
    return hostOk() && /^\\/search\\/?$/.test(location.pathname);
  }
  function ensureSearchStyle() {
    if (document.getElementById('lh-hg-style')) return;
    var st = document.createElement('style');
    st.id = 'lh-hg-style';
    st.textContent =
      '#lh-hg-search{position:fixed;left:50%;top:42%;transform:translate(-50%,-50%);z-index:60;display:flex;align-items:center;gap:10px;width:min(560px,calc(100vw - 56px));}' +
      '#lh-hg-search input{flex:1;min-width:0;height:48px;padding:0 20px;border-radius:24px;border:1px solid rgba(255,255,255,.18);background:#1c1e20;color:#f3f3f3;font-size:16px;font-family:inherit;outline:none;box-sizing:border-box;box-shadow:0 8px 24px rgba(0,0,0,.35);}' +
      '#lh-hg-search input::placeholder{color:rgba(255,255,255,.42);}' +
      '#lh-hg-search input:focus{border-color:rgba(255,255,255,.45);background:#202224;}' +
      '#lh-hg-search button{flex:none;height:48px;padding:0 26px;border:0;border-radius:24px;cursor:pointer;font-size:16px;font-weight:600;font-family:inherit;color:#fff;background:linear-gradient(135deg,#ff7a3d,#ff4d2e);box-shadow:0 8px 20px rgba(255,90,46,.3);}' +
      '#lh-hg-search button:hover{filter:brightness(1.08);}' +
      '#lh-hg-search button:active{filter:brightness(.95);}';
    (document.head || document.documentElement).appendChild(st);
  }
  function enhanceSearch() {
    var bar = document.getElementById('lh-hg-search');
    if (!isSearchHome()) { if (bar) bar.style.display = 'none'; return; }
    // 官网自带的失效占位文案：每次 tick 都压掉（SPA 重新渲染会再生成）
    var ph = null;
    var ps = document.querySelectorAll('p, div, span');
    for (var i = 0; i < ps.length; i++) {
      var el = ps[i];
      if (el.children && el.children.length) continue;
      if ((el.textContent || '').replace(/\\s+/g, '').indexOf('输入关键词搜索短剧或演员') >= 0) {
        if (el.getAttribute('data-lh-hg') !== '1') { try { el.style.setProperty('display', 'none', 'important'); } catch (e) {} el.setAttribute('data-lh-hg', '1'); }
        ph = el;
      }
    }
    if (bar) { bar.style.display = 'flex'; return; }
    if (!ph) return;
    ensureSearchStyle();
    bar = document.createElement('div');
    bar.id = 'lh-hg-search';
    bar.innerHTML = '<input id="lh-hg-input" type="search" placeholder="输入关键词搜索短剧或演员" autocomplete="off" aria-label="搜索短剧或演员"><button id="lh-hg-btn" type="button">搜索</button>';
    (document.body || document.documentElement).appendChild(bar);
    var input = bar.querySelector('input');
    var btn = bar.querySelector('button');
    var go = function () {
      var kw = (input.value || '').trim();
      if (!kw) { input.focus(); return; }
      location.href = 'https://hongguoduanju.com/search/' + encodeURIComponent(kw);
    };
    btn.addEventListener('click', go);
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); go(); }
    });
  }

  // 官网头部右侧控件（搜索 / 登录 / 注册）的最左边界：补充按钮一律放在它们左侧，避免遮挡
  function headerLeftmost() {
    var els = document.querySelectorAll('a, button');
    var left = null;
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.id === 'lh-hg-login' || el.id === 'lh-hg-mine' || (el.closest && el.closest('#lh-hg-login, #lh-hg-mine'))) continue;
      var tx = (el.textContent || '').replace(/\\s+/g, '');
      var aria = el.getAttribute('aria-label') || '';
      if (tx !== '登录' && tx !== '注册' && aria.indexOf('搜索') < 0) continue;
      var r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.top < 0 || r.top > 60) continue;
      if (r.right < (window.innerWidth || 0) - 420) continue;
      // 宽屏搜索按钮位于整条搜索表单右端，需向左取到表单/头部控件容器的左边界
      var x = r.left;
      var cur = el.parentElement;
      for (var k = 0; cur && k < 4 && cur !== document.body && cur !== document.documentElement; k++, cur = cur.parentElement) {
        var cr = cur.getBoundingClientRect();
        if (cr.height <= 64 && cr.width <= 480 && cr.width >= r.width && cr.top >= 0 && cr.left <= x) x = cr.left;
        else break;
      }
      if (left === null || x < left) left = x;
    }
    return left;
  }
  function rightOffsetFor(x) {
    var w = window.innerWidth || 0;
    return Math.max(40, Math.min(Math.round(w * 0.55), Math.round(w - x + 10)));
  }

  // 登录入口：窄窗口下官网把头部「登录」按钮藏掉，这里在右上角补一个「登录」按钮，
  // 点击后直接触发官网原登录弹窗；官网自己的登录按钮可见或已登录（按钮不存在）时隐藏
  function findOfficialLogin() {
    var els = document.querySelectorAll('button, a');
    var hiddenOne = null;
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.id === 'lh-hg-login' || (el.closest && el.closest('#lh-hg-login'))) continue;
      var tx = (el.textContent || '').replace(/\\s+/g, '');
      if (tx !== '登录') continue;
      var r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { el: el, visible: true };
      if (!hiddenOne) hiddenOne = el;
    }
    return hiddenOne ? { el: hiddenOne, visible: false } : null;
  }
  function ensureLoginStyle() {
    if (document.getElementById('lh-hg-login-style')) return;
    var st = document.createElement('style');
    st.id = 'lh-hg-login-style';
    st.textContent =
      '#lh-hg-login{position:fixed;top:14px;right:88px;z-index:1100;height:34px;padding:0 18px;border:0;border-radius:17px;cursor:pointer;font-size:14px;font-weight:600;font-family:inherit;color:#fff;background:linear-gradient(135deg,#ff7a3d,#ff4d2e);box-shadow:0 6px 16px rgba(255,90,46,.32);}' +
      '#lh-hg-login:hover{filter:brightness(1.08);}' +
      '#lh-hg-login:active{filter:brightness(.95);}';
    (document.head || document.documentElement).appendChild(st);
  }
  // 官网登录弹窗已打开（弹窗盖在页面上，此时不需要再显示右上角的补充登录按钮）
  function loginModalOpen() {
    var divs = document.querySelectorAll('div');
    for (var i = 0; i < divs.length; i++) {
      var el = divs[i];
      if (el.children.length > 40) continue;
      if ((el.textContent || '').replace(/\\s+/g, '').indexOf('登录发现更多精彩内容') >= 0) {
        var r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return true;
      }
    }
    return false;
  }
  function enhanceLogin() {
    var btn = document.getElementById('lh-hg-login');
    if (loginModalOpen()) { if (btn) btn.style.display = 'none'; return; }
    var off = findOfficialLogin();
    if (!off || off.visible) { if (btn) btn.style.display = 'none'; return; }
    if (!btn) {
      ensureLoginStyle();
      btn = document.createElement('button');
      btn.id = 'lh-hg-login';
      btn.type = 'button';
      btn.textContent = '登录';
      btn.title = '登录红果短剧（手机验证码 / 扫码）';
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var t = findOfficialLogin();
        if (t && t.el) { try { t.el.click(); } catch (err) {} }
      });
      (document.body || document.documentElement).appendChild(btn);
    }
    btn.style.display = 'block';
    var refX = null;
    var mineBtn = document.getElementById('lh-hg-mine');
    if (mineBtn && mineBtn.style.display !== 'none') {
      var mr = mineBtn.getBoundingClientRect();
      if (mr.width > 0) refX = mr.left;
    }
    if (refX === null) refX = headerLeftmost();
    if (refX !== null) btn.style.right = rightOffsetFor(refX) + 'px';
  }

  // 「我的」抽屉：用网页已有登录态直接请求官网 PC 同源接口，无需复制桌面端签名栈
  var MINE_TABS = [
    { key: 'history', label: '观看历史', api: '/api/pc/watch-history/' },
    { key: 'bookshelf', label: '收藏', api: '/api/pc/bookshelf-list/' },
    { key: 'likes', label: '点赞', api: '/api/pc/liked-list/' }
  ];
  var mine = {
    open: false, tab: 'history', profile: null, loaded: {},
    items: { history: [], bookshelf: [], likes: [] },
    offsets: {}, hasMore: {}, loading: false, error: ''
  };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ensureMineStyle() {
    if (document.getElementById('lh-hg-mine-style')) return;
    var st = document.createElement('style');
    st.id = 'lh-hg-mine-style';
    st.textContent =
      '#lh-hg-mine{position:fixed;top:14px;right:52px;z-index:1100;height:34px;padding:0 16px;border:1px solid rgba(255,255,255,.18);border-radius:17px;cursor:pointer;font-size:14px;font-weight:600;font-family:inherit;color:#fff;background:rgba(28,30,32,.88);box-shadow:0 6px 16px rgba(0,0,0,.3);}' +
      '#lh-hg-mine:hover{background:rgba(48,50,54,.95);}' +
      '#lh-hg-drawer-mask{position:fixed;left:0;top:0;right:0;bottom:0;z-index:1200;background:rgba(0,0,0,.58);}' +
      '#lh-hg-drawer{position:fixed;top:0;right:0;bottom:0;z-index:1201;width:min(420px,92vw);background:#181a1c;color:#f3f3f3;display:flex;flex-direction:column;box-shadow:-12px 0 40px rgba(0,0,0,.5);font-family:inherit;box-sizing:border-box;}' +
      '#lh-hg-drawer *{box-sizing:border-box;}' +
      '#lh-hg-drawer-head{display:flex;align-items:center;gap:12px;padding:18px 18px 14px;border-bottom:1px solid #2a2c2f;}' +
      '#lh-hg-drawer-avatar{width:42px;height:42px;border-radius:50%;object-fit:cover;background:#333;flex:none;}' +
      '#lh-hg-drawer-avatar-ph{width:42px;height:42px;border-radius:50%;background:linear-gradient(135deg,#ff7a3d,#ff4d2e);color:#fff;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700;flex:none;}' +
      '#lh-hg-drawer-name{font-size:16px;font-weight:600;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
      '#lh-hg-drawer-close{width:30px;height:30px;border:0;border-radius:15px;background:#2a2c2f;color:#ddd;font-size:18px;line-height:1;cursor:pointer;flex:none;}' +
      '#lh-hg-drawer-tabs{display:flex;gap:6px;padding:10px 14px;border-bottom:1px solid #2a2c2f;}' +
      '#lh-hg-drawer-tabs button{flex:1;height:34px;border:0;border-radius:17px;background:transparent;color:#b8bcc2;font-size:14px;font-family:inherit;cursor:pointer;}' +
      '#lh-hg-drawer-tabs button.on{background:linear-gradient(135deg,#ff7a3d,#ff4d2e);color:#fff;font-weight:600;}' +
      '#lh-hg-drawer-body{flex:1;overflow:auto;padding:8px 14px 20px;}' +
      '#lh-hg-drawer-tip{padding:24px 12px;text-align:center;color:#91969d;font-size:14px;line-height:1.7;}' +
      '#lh-hg-drawer-tip button{margin-top:14px;height:34px;padding:0 20px;border:0;border-radius:17px;background:linear-gradient(135deg,#ff7a3d,#ff4d2e);color:#fff;font-size:14px;font-weight:600;cursor:pointer;}' +
      '.lh-hg-item{display:flex;gap:12px;padding:9px 6px;border-radius:10px;cursor:pointer;align-items:center;}' +
      '.lh-hg-item:hover{background:#24272a;}' +
      '.lh-hg-item img{width:52px;height:70px;border-radius:6px;object-fit:cover;background:#2a2c2f;flex:none;}' +
      '.lh-hg-item-nocover{width:52px;height:70px;border-radius:6px;background:#2a2c2f;color:#7a8088;display:flex;align-items:center;justify-content:center;font-size:12px;flex:none;}' +
      '.lh-hg-item-main{min-width:0;flex:1;}' +
      '.lh-hg-item-title{font-size:14px;font-weight:600;line-height:1.4;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}' +
      '.lh-hg-item-sub{margin-top:6px;font-size:12px;color:#91969d;}' +
      '#lh-hg-drawer-more{display:block;width:100%;height:36px;margin:8px 0 4px;border:1px solid #3a3d42;border-radius:18px;background:#222427;color:#ddd;font-size:13px;font-family:inherit;cursor:pointer;}';
    (document.head || document.documentElement).appendChild(st);
  }
  function mineApi(path, params) {
    var url = path;
    if (params) {
      var q = [];
      for (var k in params) if (Object.prototype.hasOwnProperty.call(params, k)) q.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
      if (q.length) url += '?' + q.join('&');
    }
    return fetch(url, { credentials: 'include', cache: 'no-store', headers: { 'Accept': 'application/json' } }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw new Error('unauthorized');
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    });
  }
  function tabConf(key) {
    for (var i = 0; i < MINE_TABS.length; i++) if (MINE_TABS[i].key === key) return MINE_TABS[i];
    return MINE_TABS[0];
  }
  function loadMineTab(key, append) {
    var conf = tabConf(key);
    var offset = append ? (mine.offsets[key] || 0) : 0;
    mine.loading = true;
    renderMineDrawer();
    return mineApi(conf.api, { offset: String(offset), count: '20' }).then(function (j) {
      var d = j && j.data ? j.data : {};
      var items = Array.isArray(d.items) ? d.items : [];
      mine.items[key] = append ? (mine.items[key] || []).concat(items) : items;
      mine.hasMore[key] = !!d.has_more && Number(d.next_offset) > offset;
      mine.offsets[key] = Number(d.next_offset) || items.length;
      mine.loaded[key] = true;
      mine.error = '';
    }).catch(function (err) {
      if (err && err.message === 'unauthorized') { mine.profile = null; mine.error = 'unauthorized'; }
      else mine.error = '加载失败，请重试';
    }).then(function () { mine.loading = false; renderMineDrawer(); });
  }
  function loadMineProfile() {
    return mineApi('/api/pc/profile/').then(function (j) {
      mine.profile = (j && j.profile) || null;
      mine.error = '';
    }).catch(function () { mine.profile = null; });
  }
  function itemInfo(key, it) {
    var sd = it && it.series_detail && typeof it.series_detail === 'object' ? it.series_detail : {};
    var sid = String((it && (it.series_id || sd.series_id)) || '');
    var title = String((it && (it.series_title || sd.series_name)) || '未知短剧');
    var cover = String((it && (it.series_cover_url || sd.series_cover)) || '');
    var ep = Number(it && it.watched_episode) || 0;
    var cnt = Number(sd.episode_cnt) || 0;
    var sub = key === 'history'
      ? (ep > 0 ? '看到第 ' + ep + ' 集 · 继续观看' : '继续观看')
      : ((key === 'likes' ? '点赞' : '收藏') + (cnt > 0 ? ' · 共 ' + cnt + ' 集' : ''));
    var href = '/player?series_id=' + encodeURIComponent(sid);
    if (key === 'history') {
      if (it.item_id) href += '&chapter_id=' + encodeURIComponent(it.item_id);
      if (ep > 0) href += '&episode=' + encodeURIComponent(ep);
    }
    return { sid: sid, title: title, cover: cover, sub: sub, href: href };
  }
  function renderMineDrawer() {
    var box = document.getElementById('lh-hg-drawer');
    if (!box || !mine.open) return;
    var prof = mine.profile;
    var head = box.querySelector('#lh-hg-drawer-head');
    if (prof && prof.avatarUrl) {
      head.innerHTML = '<img id="lh-hg-drawer-avatar" src="' + esc(prof.avatarUrl) + '" alt="">' +
        '<div id="lh-hg-drawer-name">' + esc(prof.nickname || '我的账号') + '</div>' +
        '<button id="lh-hg-drawer-close" type="button" aria-label="关闭">×</button>';
    } else {
      head.innerHTML = '<div id="lh-hg-drawer-avatar-ph">我</div>' +
        '<div id="lh-hg-drawer-name">' + esc(prof && prof.nickname ? prof.nickname : (mine.error === 'unauthorized' ? '未登录' : '我的红果账号')) + '</div>' +
        '<button id="lh-hg-drawer-close" type="button" aria-label="关闭">×</button>';
    }
    head.querySelector('#lh-hg-drawer-close').addEventListener('click', closeMineDrawer);
    var tabs = box.querySelector('#lh-hg-drawer-tabs');
    tabs.innerHTML = '';
    for (var i = 0; i < MINE_TABS.length; i++) {
      (function (t) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = t.label;
        if (mine.tab === t.key) b.className = 'on';
        b.addEventListener('click', function () {
          if (mine.tab === t.key) return;
          mine.tab = t.key;
          renderMineDrawer();
          if (!mine.loaded[t.key]) loadMineTab(t.key, false);
        });
        tabs.appendChild(b);
      })(MINE_TABS[i]);
    }
    var body = box.querySelector('#lh-hg-drawer-body');
    body.innerHTML = '';
    if (mine.error === 'unauthorized') {
      body.innerHTML = '<div id="lh-hg-drawer-tip">登录后即可查看观看历史、收藏与点赞<div><button id="lh-hg-drawer-login" type="button">去登录</button></div></div>';
      body.querySelector('#lh-hg-drawer-login').addEventListener('click', function () {
        var t = findOfficialLogin();
        if (t && t.el) { try { t.el.click(); } catch (e) {} }
      });
      return;
    }
    if (!mine.loaded[mine.tab]) {
      body.innerHTML = '<div id="lh-hg-drawer-tip">加载中…</div>';
      return;
    }
    var list = mine.items[mine.tab] || [];
    if (!list.length) {
      body.innerHTML = '<div id="lh-hg-drawer-tip">暂无' + esc(tabConf(mine.tab).label) + '</div>';
      return;
    }
    for (var j = 0; j < list.length; j++) {
      (function (info) {
        if (!info.sid) return;
        var row = document.createElement('div');
        row.className = 'lh-hg-item';
        row.innerHTML = (info.cover ? '<img src="' + esc(info.cover) + '" alt="" loading="lazy">' : '<div class="lh-hg-item-nocover">剧集</div>') +
          '<div class="lh-hg-item-main"><div class="lh-hg-item-title">' + esc(info.title) + '</div><div class="lh-hg-item-sub">' + esc(info.sub) + '</div></div>';
        row.addEventListener('click', function () {
          closeMineDrawer();
          location.href = info.href;
        });
        body.appendChild(row);
      })(itemInfo(mine.tab, list[j]));
    }
    if (mine.hasMore[mine.tab]) {
      var more = document.createElement('button');
      more.id = 'lh-hg-drawer-more';
      more.type = 'button';
      more.textContent = mine.loading ? '加载中…' : '加载更多';
      more.disabled = mine.loading;
      more.addEventListener('click', function () { loadMineTab(mine.tab, true); });
      body.appendChild(more);
    }
  }
  function closeMineDrawer() {
    mine.open = false;
    var m = document.getElementById('lh-hg-drawer-mask');
    var b = document.getElementById('lh-hg-drawer');
    if (m && m.parentNode) m.parentNode.removeChild(m);
    if (b && b.parentNode) b.parentNode.removeChild(b);
  }
  function openMineDrawer() {
    ensureMineStyle();
    if (document.getElementById('lh-hg-drawer')) return;
    var mask = document.createElement('div');
    mask.id = 'lh-hg-drawer-mask';
    mask.addEventListener('click', closeMineDrawer);
    var box = document.createElement('div');
    box.id = 'lh-hg-drawer';
    box.innerHTML = '<div id="lh-hg-drawer-head"></div><div id="lh-hg-drawer-tabs"></div><div id="lh-hg-drawer-body"></div>';
    (document.body || document.documentElement).appendChild(mask);
    (document.body || document.documentElement).appendChild(box);
    mine.open = true;
    renderMineDrawer();
    loadMineProfile().then(function () {
      if (!mine.open) return;
      renderMineDrawer();
      return loadMineTab(mine.tab, false);
    });
  }
  function enhanceMine() {
    var btn = document.getElementById('lh-hg-mine');
    if (loginModalOpen()) { if (btn) btn.style.display = 'none'; return; }
    if (!btn) {
      ensureMineStyle();
      btn = document.createElement('button');
      btn.id = 'lh-hg-mine';
      btn.type = 'button';
      btn.textContent = '我的';
      btn.title = '观看历史 / 收藏 / 点赞';
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (mine.open) closeMineDrawer(); else openMineDrawer();
      });
      (document.body || document.documentElement).appendChild(btn);
    }
    btn.style.display = 'block';
    var leftmost = headerLeftmost();
    if (leftmost !== null) btn.style.right = rightOffsetFor(leftmost) + 'px';
  }

  var landingTimer = null;
  function tick() {
    if (!hostOk()) return;
    try { hideDownloads(); } catch (e) {}
    try { enhanceSearch(); } catch (e) {}
    try { enhanceMine(); } catch (e) {}
    try { enhanceLogin(); } catch (e) {}
    // 官网调研弹窗（「暂不参与」）：播放流页面也可能弹，任何页面都尝试关掉
    try { if (bodyHas('暂不参与')) dismissSurvey(); } catch (e) {}
    try {
      // 仅在停在落地首屏顶部时滚入内容；用户已向下浏览时不反复拉回
      if (inLanding() && (window.scrollY || 0) < 120) {
        if (!landingTimer) {
          landingTimer = setTimeout(function () {
            landingTimer = null;
            try { if (inLanding() && (window.scrollY || 0) < 120) enterFeed(); } catch (e) {}
          }, 350);
        }
      }
    } catch (e) {}
  }

  window.__lhHongguo = { tick: tick };
  document.addEventListener('click', blockClicks, true);
  document.addEventListener('DOMContentLoaded', tick);
  window.addEventListener('load', tick);
  window.addEventListener('popstate', tick);
  window.addEventListener('hashchange', tick);
  window.addEventListener('resize', tick);
  setInterval(tick, 800);
})()`;
