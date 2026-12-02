/* ============================================================
   翻页时钟 · 现代重实现
   - 零依赖、零框架：全部逻辑 ~10KB
   - 翻转动画交给 CSS 3D + 合成层，JS 不再逐帧绘制
   - 单一定时器，对齐整秒边界，页面隐藏即停摆
   - 农历模块按需懒加载（js/lunar.js）
   ============================================================ */
(function () {
  'use strict';

  var root = document.documentElement;

  // 取本脚本 URL 上的 ?v=，给按需加载的 lunar.js 复用同一个版本号，
  // 免得换了版本浏览器还拿着旧的 CSS/JS（静态托管没有文件名哈希）
  var SELF = (document.currentScript && document.currentScript.src) || '';
  var VM = /[?&]v=([^&]+)/.exec(SELF);
  var VER = VM ? '?v=' + VM[1] : '';
  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };

  /* ================= 默认值与持久化 ================= */
  var DEFAULTS = {
    cardStyle: 1,       // 1 = 带卡片底板  0 = 无遮罩，只留数字
    anim: 1,            // 1 = 翻页  0 = 直接跳动
    dur: 520,           // 翻页时长(ms)
    weight: 700,        // 数字字重
    hourFormat: 0,      // 0 = 12h(带 AM/PM)  1 = 24h  2 = 024h(补零)
    scale: 80,
    brightness: 100,
    opacity: 100,
    showBg: true,
    showSecond: true,
    greg: true,         // 公历日期
    lunar: false,       // 农历
    veil: 45,
    spinH: 0,
    spinM: 5,
    spinS: 0
  };
  var STORE_KEY = 'flipclock.v2';
  var state = readState();

  function readState() {
    var s = {};
    for (var k in DEFAULTS) s[k] = DEFAULTS[k];
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        for (var key in s) {
          if (o[key] !== undefined && typeof o[key] === typeof s[key]) s[key] = o[key];
        }
      } else {
        // 兼容旧版页面留下的 localStorage.info
        var old = localStorage.getItem('info');
        if (old) {
          var v = JSON.parse(old);
          if (typeof v.hourFormat === 'number') s.hourFormat = v.hourFormat;
          if (typeof v.scale === 'number') s.scale = v.scale;
          if (typeof v.brightness === 'number') s.brightness = v.brightness;
          if (typeof v.showBg === 'boolean') s.showBg = v.showBg;
          if (typeof v.showSecond === 'boolean') s.showSecond = v.showSecond;
          if (typeof v.my_h === 'number') s.spinH = v.my_h;
          if (typeof v.my_m === 'number') s.spinM = v.my_m;
          if (typeof v.my_s === 'number') s.spinS = v.my_s;
        }
      }
    } catch (e) { /* 隐私模式等：静默降级 */ }
    return s;
  }

  var saveTimer = 0;
  function saveState() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
    }, 240);
  }

  /* ================= 工具 ================= */
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* ================= 卡片 ================= */
  var FACE = '<div class="face"><span class="digit"></span><span class="ampm"></span></div>';
  var CARD_HTML =
    '<div class="half half--t">' + FACE + '</div>' +
    '<div class="half half--b">' + FACE + '</div>' +
    '<div class="flap flap--t">' + FACE + '</div>' +
    '<div class="flap flap--b">' + FACE + '</div>';

  // 与旧版一致：AM 印在上半张、PM 印在下半张，各自随叶片翻走
  function paint(face, text, ap, bottom) {
    var d = face.firstElementChild, a = face.lastElementChild;
    if (d.textContent !== text) d.textContent = text;
    var label = ap ? (bottom ? (ap === 'PM' ? 'PM' : '') : (ap === 'AM' ? 'AM' : '')) : '';
    if (a.textContent !== label) a.textContent = label;
  }

  function makeCard() {
    var el = document.createElement('div');
    el.className = 'card';
    el.innerHTML = CARD_HTML;

    var ht = el.querySelector('.half--t .face');
    var hb = el.querySelector('.half--b .face');
    var ft = el.querySelector('.flap--t .face');
    var fb = el.querySelector('.flap--b .face');

    var cur = null, curAp = '', settled = false, fallback = 0, mid = 0;

    function settle() {
      clearTimeout(fallback);
      clearTimeout(mid);
      el.classList.remove('is-flipping', 'is-squash');
      paint(ht, cur, curAp, false);
      paint(hb, cur, curAp, true);
      settled = true;
    }

    // 第二片（落在下方的新值）结束即完成
    el.addEventListener('animationend', function (e) {
      if (e.animationName === 'flapBot' && e.target.classList.contains('flap--b')) settle();
    });

    return {
      el: el,
      set: function (text, ap, instant) {
        ap = ap || '';
        if (text === cur && ap === curAp) return;

        var prev = cur, prevAp = curAp;
        cur = text; curAp = ap;

        if (instant || !settled) {
          settle();
          paint(ft, cur, curAp, false);
          paint(fb, cur, curAp, true);
          return;
        }

        // 无遮罩时没有卡板挡着，两片叶子会和新旧数字叠成双影，
        // 改用「上半压扁 → 换字 → 下半展开」的折法
        if (!state.cardStyle) {
          paint(ht, prev, prevAp, false);
          paint(hb, prev, prevAp, true);

          if (el.classList.contains('is-squash')) {
            el.classList.remove('is-squash');
            void el.offsetWidth;
          }
          el.classList.add('is-squash');

          mid = setTimeout(function () {
            paint(ht, text, ap, false);
            paint(hb, text, ap, true);
          }, state.dur * 0.5);

          clearTimeout(fallback);
          fallback = setTimeout(settle, state.dur + 60);
          return;
        }

        // 静态面：上半显示新值，下半保持旧值
        paint(ht, text, ap, false);
        paint(hb, prev, prevAp, true);
        // 叶片：上叶带走旧值，下叶落在新值
        paint(ft, prev, prevAp, false);
        paint(fb, text, ap, true);

        if (el.classList.contains('is-flipping')) {
          el.classList.remove('is-flipping');
          void el.offsetWidth;          // 仅在中途重启时才强制回流
        }
        el.classList.add('is-flipping');

        clearTimeout(fallback);
        fallback = setTimeout(settle, 900);
      }
    };
  }

  /* ================= 时间源 ================= */
  var mode = 0;           // 0 时钟 / 1 倒计时 / 2 正计时
  var running = false;
  var origin = 0;         // 倒计时：目标时间戳；正计时：起点时间戳
  var acc = 0;            // 暂停时冻结的毫秒数
  var total = 0;          // 倒计时总时长
  var tickId = 0;

  function nowMs() { return Date.now(); }

  function remainMs() { return Math.max(0, origin - nowMs()); }
  function elapsedMs() { return Math.max(0, nowMs() - origin); }

  function hmsFrom(ms, round) {
    var t = Math.max(0, round === 'up' ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
    return {
      h: Math.floor(t / 3600),
      m: Math.floor(t / 60) % 60,
      s: t % 60
    };
  }

  /* ================= 渲染 ================= */
  var timerEl = $('#timer');
  var dateEl = $('#dateLine');
  var watchEl = $('#watch');
  var ppBtn = $('#ppBtn');

  var cardH = makeCard(), cardM = makeCard(), cardS = makeCard();
  timerEl.appendChild(cardH.el);
  timerEl.appendChild(cardM.el);
  timerEl.appendChild(cardS.el);

  function hourText(h, isClock) {
    if (!isClock) return pad2(h);                      // 计时模式统一补零，竖屏下单张卡只有一个「0」太空
    if (state.hourFormat === 0) return String(h % 12 || 12);
    return state.hourFormat === 1 ? String(h) : pad2(h);
  }

  function render() {
    var h, m, s, ap = '';

    if (mode === 0) {
      var d = new Date();
      h = d.getHours(); m = d.getMinutes(); s = d.getSeconds();
      if (state.hourFormat === 0) ap = h < 12 ? 'AM' : 'PM';
    } else if (mode === 1) {
      var left = running ? remainMs() : acc;
      if (left <= 0 && running) { finishCountdown(); left = 0; }
      var t = hmsFrom(left, 'up');
      h = t.h; m = t.m; s = t.s;
      ap = '';
    } else {
      var el2 = running ? elapsedMs() : acc;
      var e2 = hmsFrom(el2, 'down');
      h = e2.h; m = e2.m; s = e2.s;
      ap = '';
    }

    // 跳动模式 = 直接换字，不跑翻转
    var instant = !state.anim;
    cardH.set(hourText(h, mode === 0), ap, instant);
    cardM.set(pad2(m), '', instant);
    if (state.showSecond) cardS.set(pad2(s), '', instant);

    // 日期行只在跨天/开关变化时重算
    if (state.greg || state.lunar) syncDate();
  }

  function finishCountdown() {
    running = false;
    acc = 0;
    stopLoop();
  }

  /* ================= 走时调度 ================= */
  // 只睡到「下一次读数真正变化」的那一刻，不用 setInterval 空转：
  // 时钟对齐墙钟整秒；倒计时/正计时对齐自身的亚秒边界，读数不会滞后。
  function nextDelay() {
    var now = nowMs();
    if (mode === 0) return 1000 - (now % 1000) + 8;

    if (mode === 1) {
      var r = origin - now;
      if (r <= 0) return 60;
      var w = r % 1000;                 // 距离下一次进位还有多少毫秒
      return (w < 8 ? w + 1000 : w) + 8;
    }

    return 1000 - ((now - origin) % 1000) + 8;
  }

  function schedule() {
    clearTimeout(tickId);
    if (document.hidden) return;
    if (mode !== 0 && !running) return;
    tickId = setTimeout(function () {
      render();
      schedule();
    }, nextDelay());
  }

  function stopLoop() {
    clearTimeout(tickId);
    tickId = 0;
    setWatchPaused(!running);
    schedule();
  }

  function kick() {
    clearTimeout(tickId);
    render();
    schedule();
  }

  /* ================= 计时控制 ================= */
  function setWatchPaused(paused) {
    watchEl.classList.toggle('is-paused', !!paused);
    ppBtn.setAttribute('aria-label', paused ? '继续' : '暂停');
  }

  function showWatch(on) {
    watchEl.hidden = !on;
    if (on) setWatchPaused(!running);
  }

  function startCountdown(ms) {
    ms = Math.max(1000, ms | 0);
    total = ms;
    acc = ms;
    origin = nowMs() + ms;
    mode = 1;
    running = true;
    showWatch(true);
    kick();
  }

  function startStopwatch() {
    acc = 0;
    origin = nowMs();
    mode = 2;
    running = true;
    showWatch(true);
    kick();
  }

  function toggleRun() {
    if (mode === 0) return;
    if (running) {
      acc = mode === 1 ? remainMs() : elapsedMs();
      running = false;
    } else {
      if (mode === 1) {
        if (acc <= 0) acc = total;              // 归零后再按播放＝重来
        origin = nowMs() + acc;
      } else {
        origin = nowMs() - acc;
      }
      running = true;
    }
    setWatchPaused(!running);
    schedule();
  }

  function toClock() {
    mode = 0;
    running = false;
    acc = 0;
    showWatch(false);
    kick();
  }

  /* ================= 农历（按需加载） ================= */
  var lunarApi = null;
  var lunarLoading = false;

  function loadLunar(done) {
    if (lunarApi) { done(); return; }
    if (lunarLoading) return;
    lunarLoading = true;

    var s = document.createElement('script');
    s.src = 'js/lunar.js' + VER;
    s.async = true;
    s.onload = function () { lunarApi = window.LunarCal || null; lunarLoading = false; done(); };
    s.onerror = function () { lunarLoading = false; };
    document.head.appendChild(s);
  }

  function dayKey(d) { return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }

  var WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  var dateCache = { key: '', html: '' };

  function seg(cls, text) { return '<span class="' + cls + '">' + text + '</span>'; }

  function buildDateLine() {
    var out = [];
    var now = new Date();

    if (state.greg) {
      out.push(seg('d', now.getFullYear() + '年' + (now.getMonth() + 1) + '月' + now.getDate() + '日'));
      out.push(seg('w', '星期' + WEEK[now.getDay()]));
    }

    if (state.lunar && lunarApi) {
      var info = lunarApi.get(now);
      if (info) {
        if (out.length) out.push('<i class="sep">·</i>');
        out.push(seg('tag', '农历'));
        out.push(seg('md', info.monthName + info.dayName));
        out.push('<i class="sep">·</i>');
        out.push(seg('gz', info.ganZhi + info.zodiac + '年'));
        var tail = info.festival || info.term;
        if (tail) {
          out.push('<i class="sep">·</i>');
          out.push(seg(info.festival ? 'fest' : 'term', tail));
        }
      }
    }
    return out.join('');
  }

  function syncDate() {
    if (!state.greg && !state.lunar) {
      dateEl.hidden = true;
      dateEl.classList.remove('is-in');
      dateCache.key = '';
      return;
    }

    // 开了农历但模块还没到：先把公历摆出来，加载完再补全
    if (state.lunar && !lunarApi) loadLunar(function () { syncDate(); })

    var now = new Date();
    var key = [state.greg ? 1 : 0, state.lunar ? 1 : 0, lunarApi ? 1 : 0, dayKey(now)].join('|');
    if (key !== dateCache.key) {
      dateCache.key = key;
      dateCache.html = buildDateLine();
      dateEl.innerHTML = dateCache.html;
    }

    if (dateEl.hidden) {
      dateEl.hidden = false;
      requestAnimationFrame(function () { dateEl.classList.add('is-in'); });
    }
  }

  /* ================= 亮度 / 缩放 / 背景 ================= */
  function hs(v, k, a) {
    var c = Math.round(v * k);
    if (a === undefined || a >= 1) return 'rgb(' + c + ',' + c + ',' + c + ')';
    return 'rgba(' + c + ',' + c + ',' + c + ',' + a + ')';
  }

  // 亮度 = 颜色乘系数；不透明度 = 颜色带 alpha。
  // 两者都写进 CSS 变量，而不是给整块加 filter/opacity——那会让翻转重新栅格化。
  function applyPaint() {
    var k = clamp(state.brightness / 100, 0.2, 1);
    var a = clamp(state.opacity / 100, 0.1, 1);
    // 卡板完全跟随滑块（照片才能透出来），数字留一个下限：
    // 数字跟着一起淡到 25% 就彻底读不出来了，而用户要的是「看见壁纸」，不是「看不见时间」
    var da = Math.max(a, 0.55);

    root.style.setProperty('--card-a', hs(22, k, a));
    root.style.setProperty('--card-b', hs(12, k, a));
    root.style.setProperty('--digit', hs(188, k, da));
    root.style.setProperty('--ampm', hs(185, k, da));
    root.style.setProperty('--seam-c', hs(0, k, Math.max(a, 0.4)));
    // 农历行不跟着变淡；有背景图时提亮一档，否则灰字压在照片上读不出来
    root.style.setProperty('--lunar-c', hs(root.dataset.hasBg === '1' ? 198 : 106, k));
  }

  function applyBrightness() { applyPaint(); }
  function applyOpacity() { applyPaint(); }

  function applyScale(p) {
    root.style.setProperty('--scale', clamp(p, 20, 100) / 100);
  }

  function applyShowBg(on) {
    root.dataset.bg = on ? '1' : '0';
  }

  var rowDur = $('#rowDur');

  function applyStyle() {
    root.dataset.plate = state.cardStyle ? '1' : '0';   // 别叫 data-card，会和面板里的按钮属性撞
    root.dataset.flip = state.anim ? '1' : '0';
    root.style.setProperty('--weight', state.weight);
    root.style.setProperty('--dur', clamp(state.dur, 200, 900) + 'ms');
    rowDur.hidden = !state.anim;      // 跳动模式下调时长没有意义
  }

  function applyShowSecond(on) {
    root.dataset.sec = on ? '1' : '0';
    cardS.el.hidden = !on;
    cardS.set(pad2(new Date().getSeconds()), '', true);
  }

  /* ================= 自定义背景图 ================= */
  // 照片放 IndexedDB（localStorage 塞不下），渲染前先缩到 2560 再编码，
  // 免得几 MB 的原图拖慢解码、也让存储占用可控。
  var bgEl = $('#bg');
  var rowVeil = $('#rowVeil');
  var btnBgClear = $('#btnBgClear');
  var MAX_BG = 2560;
  var bgUrl = '';

  function applyVeil(p) {
    root.style.setProperty('--veil', clamp(p, 0, 90) / 100);
  }

  function applyBg(blob) {
    if (bgUrl) { URL.revokeObjectURL(bgUrl); bgUrl = ''; }

    if (blob) {
      bgUrl = URL.createObjectURL(blob);
      bgEl.style.backgroundImage = 'url("' + bgUrl + '")';
      bgEl.classList.add('is-on');
      root.dataset.hasBg = '1';
    } else {
      bgEl.style.backgroundImage = '';
      bgEl.classList.remove('is-on');
      delete root.dataset.hasBg;
    }

    rowVeil.hidden = !blob;
    btnBgClear.disabled = !blob;
    applyPaint();                  // 农历行颜色依赖是否有背景图
  }

  /* --- IndexedDB 薄封装 --- */
  function bgOpen() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no idb')); return; }
      var req = indexedDB.open('flipclock', 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function bgRun(mode, fn) {
    return bgOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('assets', mode);
        var out, r;
        try { r = fn(tx.objectStore('assets')); } catch (e) { reject(e); return; }
        if (r) {
          r.onsuccess = function () { out = r.result; };
          r.onerror = function () { reject(r.error); };
        }
        tx.oncomplete = function () { db.close(); resolve(out); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
      });
    });
  }

  var bgStore = {
    get: function () { return bgRun('readonly', function (st) { return st.get('bg'); }); },
    put: function (blob) { return bgRun('readwrite', function (st) { return st.put(blob, 'bg'); }); },
    del: function () { return bgRun('readwrite', function (st) { return st.delete('bg'); }); }
  };

  /* --- 读入 → 缩放 → 编码 --- */
  function fitImage(file, done) {
    var url = URL.createObjectURL(file);
    var img = new Image();

    img.onload = function () {
      var iw = img.naturalWidth || img.width;
      var ih = img.naturalHeight || img.height;
      var k = Math.min(1, MAX_BG / Math.max(iw, ih));
      var w = Math.max(1, Math.round(iw * k));
      var h = Math.max(1, Math.round(ih * k));

      var cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      var cx = cv.getContext('2d');
      cx.imageSmoothingEnabled = true;
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);

      cv.toBlob(function (blob) {
        if (!blob) return;
        if (blob.type === 'image/webp') { done(blob); return; }
        cv.toBlob(function (b2) { if (b2) done(b2); }, 'image/jpeg', .86);   // 老内核不支持 webp 编码
      }, 'image/webp', .86);
    };

    img.onerror = function () { URL.revokeObjectURL(url); };
    img.src = url;
  }

  function setBg(file) {
    if (!file || !/^image\//i.test(file.type || '')) return;
    fitImage(file, function (blob) {
      applyBg(blob);
      bgStore.put(blob).catch(function () {});
    });
  }

  function clearBg() {
    applyBg(null);
    bgStore.del().catch(function () {});
  }

  /* ================= 设置面板 ================= */
  var setbox = $('#setbox');
  var gear = $('#gear');
  var panel = $('#panel');

  function openPanel(on) {
    panel.hidden = !on;
    setbox.classList.toggle('is-open', on);
    gear.setAttribute('aria-expanded', on ? 'true' : 'false');
  }

  gear.addEventListener('click', function (e) {
    e.stopPropagation();
    openPanel(panel.hidden);
  });

  document.addEventListener('pointerdown', function (e) {
    if (panel.hidden) return;
    if (!setbox.contains(e.target)) openPanel(false);
  });

  // —— 小时格式
  var segBtns = panel.querySelectorAll('.seg button[data-hf]');   // 只认小时格式，别把新加的 seg 也挂上
  function syncSeg() {
    for (var i = 0; i < segBtns.length; i++) {
      segBtns[i].classList.toggle('on', +segBtns[i].dataset.hf === state.hourFormat);
    }
  }
  for (var i = 0; i < segBtns.length; i++) {
    segBtns[i].addEventListener('click', function () {
      state.hourFormat = +this.dataset.hf;
      syncSeg();
      saveState();
      kick();
    });
  }

  // —— 数字样式 / 变化方式 / 字重
  function bindSeg(sel, attr, key, cast) {
    var btns = panel.querySelectorAll(sel);
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function () {
        state[key] = cast(this.dataset[attr]);
        syncSegOne(btns, attr, key, cast);
        applyStyle();
        saveState();
        kick();
      });
    }
    return { sync: function () { syncSegOne(btns, attr, key, cast); } };
  }

  function syncSegOne(btns, attr, key, cast) {
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('on', cast(btns[i].dataset[attr]) === state[key]);
    }
  }

  var segCard = bindSeg('[data-card]', 'card', 'cardStyle', Number);
  var segAnim = bindSeg('[data-anim]', 'anim', 'anim', Number);
  var segWeight = bindSeg('[data-weight]', 'weight', 'weight', Number);

  // —— 通用滑块
  function bindSlider(el, valEl, min, max, key, after) {
    var live = null;

    function set(v, fire) {
      v = Math.round(clamp(v, min, max));
      el.style.setProperty('--p', ((v - min) / (max - min)) * 100);
      el.setAttribute('aria-valuenow', v);
      if (valEl) valEl.textContent = v;
      state[key] = v;
      if (fire) { after(v); saveState(); }
    }

    function fromClientX(x) {
      var r = el.getBoundingClientRect();
      var p = (x - r.left) / (r.width || 1);
      return min + p * (max - min);
    }

    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      live = true;
      set(fromClientX(e.clientX), true);
    });
    el.addEventListener('pointermove', function (e) {
      if (!live) return;
      set(fromClientX(e.clientX), true);
    });
    el.addEventListener('pointerup', function (e) {
      live = null;
      try { el.releasePointerCapture(e.pointerId); } catch (err) {}
    });
    el.addEventListener('pointercancel', function () { live = null; });

    el.addEventListener('keydown', function (e) {
      var d = 0;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') d = -1;
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') d = 1;
      else if (e.key === 'Home') { set(min, true); return; }
      else if (e.key === 'End') { set(max, true); return; }
      else return;
      e.preventDefault();
      set(state[key] + d, true);
    });

    return { set: set, sync: function () { set(state[key], false); } };
  }

  var swScale = bindSlider($('#slScale'), $('#valScale'), 20, 100, 'scale', applyScale);
  var swBright = bindSlider($('#slBright'), $('#valBright'), 20, 100, 'brightness', applyBrightness);
  var swAlpha = bindSlider($('#slAlpha'), $('#valAlpha'), 10, 100, 'opacity', applyOpacity);
  var swDur = bindSlider($('#slDur'), $('#valDur'), 200, 900, 'dur', applyStyle);
  var swVeil = bindSlider($('#slVeil'), $('#valVeil'), 0, 90, 'veil', applyVeil);

  // —— 背景图
  var fileBg = $('#fileBg');

  $('#btnBgPick').addEventListener('click', function () { fileBg.click(); });

  fileBg.addEventListener('change', function () {
    if (fileBg.files && fileBg.files[0]) setBg(fileBg.files[0]);
    fileBg.value = '';                         // 允许连续选同一个文件
  });

  btnBgClear.addEventListener('click', clearBg);

  // 拖图片进来也算（顺手）
  function hasFiles(dt) {
    return !!dt && Array.prototype.indexOf.call(dt.types || [], 'Files') >= 0;
  }
  document.addEventListener('dragover', function (e) {
    if (hasFiles(e.dataTransfer)) e.preventDefault();
  });
  document.addEventListener('drop', function (e) {
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    setBg(e.dataTransfer.files[0]);
  });

  // —— 显示项
  var ckBg = $('#ckBg'), ckSec = $('#ckSec'), ckGreg = $('#ckGreg'), ckLunar = $('#ckLunar');

  ckBg.addEventListener('change', function () {
    state.showBg = ckBg.checked; applyShowBg(state.showBg); saveState();
  });
  ckSec.addEventListener('change', function () {
    state.showSecond = ckSec.checked; applyShowSecond(state.showSecond); saveState(); kick();
  });
  ckGreg.addEventListener('change', function () {
    state.greg = ckGreg.checked;
    dateCache.key = '';
    syncDate();
    saveState();
  });

  ckLunar.addEventListener('change', function () {
    state.lunar = ckLunar.checked;
    dateCache.key = '';
    syncDate();
    saveState();
  });

  // —— 正计时
  $('#btnPos').addEventListener('click', function () {
    startStopwatch();
    openPanel(false);
  });
  $('#btnPosReset').addEventListener('click', function () {
    toClock();
  });

  // —— 倒计时预设
  var cdBtns = panel.querySelectorAll('[data-cd]');
  for (var j = 0; j < cdBtns.length; j++) {
    cdBtns[j].addEventListener('click', function () {
      startCountdown(+this.dataset.cd * 60000);
      openPanel(false);
    });
  }
  $('#btnCdOff').addEventListener('click', function () {
    toClock();
  });

  // —— 自定义滚轮
  function makeSpin(el, key) {
    var max = +el.dataset.max;
    var list = el.querySelector('.spin__list');
    var html = '';
    for (var n = 0; n < max; n++) html += '<div>' + pad2(n) + '</div>';
    list.innerHTML = html;

    var idx = clamp(state[key] | 0, 0, max - 1);

    function apply(v) {
      idx = clamp(Math.round(v), 0, max - 1);
      list.style.setProperty('--i', idx);
      el.setAttribute('aria-valuenow', idx);
      state[key] = idx;
      saveState();
    }

    function step(d) { apply(idx + d); }

    el.querySelector('.spin__up').addEventListener('click', function (e) { e.stopPropagation(); step(1); });
    el.querySelector('.spin__dn').addEventListener('click', function (e) { e.stopPropagation(); step(-1); });

    el.addEventListener('wheel', function (e) {
      if (!e.deltaY) return;
      e.preventDefault();
      step(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });

    var dragFrom = 0, dragIdx = 0, dragging = false;
    el.addEventListener('pointerdown', function (e) {
      dragging = true;
      dragFrom = e.clientY;
      dragIdx = idx;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      apply(dragIdx - Math.round((e.clientY - dragFrom) / 18));
    });
    el.addEventListener('pointerup', function (e) {
      dragging = false;
      try { el.releasePointerCapture(e.pointerId); } catch (err) {}
    });

    apply(idx);
    return { get: function () { return idx; } };
  }

  var spinH = makeSpin($('#spinH'), 'spinH');
  var spinM = makeSpin($('#spinM'), 'spinM');
  var spinS = makeSpin($('#spinS'), 'spinS');

  $('#btnCdCustom').addEventListener('click', function () {
    var ms = (spinH.get() * 3600 + spinM.get() * 60 + spinS.get()) * 1000;
    startCountdown(Math.max(1000, ms));
    openPanel(false);
  });

  /* ================= 全屏 ================= */
  var fsBtn = $('#fsBtn');

  function isFull() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  fsBtn.addEventListener('click', function () {
    var el = document.documentElement;
    if (isFull()) {
      (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
    } else {
      var req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
      if (req) {
        var r = req.call(el);
        if (r && r.catch) r.catch(function () {});
      }
    }
  });

  /* ================= 键盘 ================= */
  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === ' ' || e.key === 'Enter') {
      if (mode > 0) { e.preventDefault(); toggleRun(); }
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      fsBtn.click();
    } else if (e.key === 'l' || e.key === 'L') {
      ckLunar.checked = !ckLunar.checked;
      ckLunar.dispatchEvent(new Event('change'));
    } else if (e.key === 'Escape') {
      if (!panel.hidden) { openPanel(false); e.stopPropagation(); }
    }
  });

  ppBtn.addEventListener('click', toggleRun);
  $('#xBtn').addEventListener('click', toClock);

  /* ================= 可见性 ================= */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      clearTimeout(tickId);
    } else {
      render();
      schedule();
    }
  });

  window.addEventListener('pagehide', function () {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
  });

  /* ================= 启动 ================= */
  syncSeg();
  swScale.sync();
  swBright.sync();
  swAlpha.sync();
  swDur.sync();
  segCard.sync();
  segAnim.sync();
  segWeight.sync();
  swVeil.sync();
  applyBg(null);
  if (window.indexedDB) {
    bgStore.get().then(function (blob) { if (blob) applyBg(blob); }).catch(function () {});
  }
  applyScale(state.scale);
  applyPaint();
  applyStyle();
  applyVeil(state.veil);
  applyShowBg(state.showBg);
  applyShowSecond(state.showSecond);
  ckBg.checked = state.showBg;
  ckSec.checked = state.showSecond;
  ckGreg.checked = state.greg;
  ckLunar.checked = state.lunar;

  render();
  schedule();
})();
