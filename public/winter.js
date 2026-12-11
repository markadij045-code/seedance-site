/* Зимняя одежда студии «Ёшкин кот». Живёт до 1 марта, потом засыпает сама. */
(function () {
  var WINTER_UNTIL = new Date(2027, 2, 1, 0, 0, 0);
  if (new Date() >= WINTER_UNTIL) return;

  var reduce = false;
  try { reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  var CHEV = '<svg class="wchev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:.7;margin-left:2px;vertical-align:-2px" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>';

  var TREE = '<svg class="wtree" width="34" height="40" viewBox="0 0 34 40" aria-hidden="true">'
    + '<path d="M17 4l7 9h-4l6 8h-5l7 9H6l7-9H8l6-8h-4z" fill="#14532d"/>'
    + '<rect x="15" y="30" width="4" height="6" rx="1" fill="#7c4a21"/>'
    + '<ellipse cx="17" cy="5" rx="4" ry="2.4" fill="#f4fbff"/>'
    + '<ellipse cx="10" cy="14" rx="3.4" ry="2" fill="#f4fbff"/>'
    + '<ellipse cx="24" cy="22" rx="3.4" ry="2" fill="#f4fbff"/>'
    + '</svg>';

  function hutSVG(logged) {
    var door = logged
      ? '<path d="M26 36v-9a6 6 0 0 1 12 0v9z" fill="#fbbf24" opacity=".9"/>'
      : '<path d="M26 36v-9a6 6 0 0 1 12 0v9z" fill="#0b0e09"/>';
    var win = logged ? '<circle cx="44" cy="26" r="3.4" fill="#fde68a"/>' : '';
    var chimney = logged ? '<rect x="42" y="8" width="5" height="8" rx="1.5" fill="#bcd9f2"/>' : '';
    var smoke = logged
      ? '<g class="wsmoke"><circle cx="44.5" cy="6" r="2.6" fill="#e6ecd8"/><circle cx="46" cy="3" r="2" fill="#e6ecd8" style="animation-delay:1.1s"/></g>'
      : '';
    return '<svg class="whut" width="64" height="40" viewBox="0 0 64 40" aria-hidden="true">'
      + '<path d="M6 36a26 26 0 0 1 52 0z" fill="#e8f4ff" stroke="#bcd9f2" stroke-width="1.5"/>'
      + '<path d="M10 30a22 22 0 0 1 20-16" stroke="#ffffff" stroke-width="2" fill="none" opacity=".8" stroke-linecap="round"/>'
      + chimney + smoke + door + win
      + '<rect x="4" y="34" width="56" height="4" rx="2" fill="#f4fbff"/>'
      + '</svg>';
  }

  var ICICLES = (function () {
    var lens = [10, 16, 7, 13, 19, 8, 12, 6, 15, 9, 18, 7, 11, 14, 6, 17, 9, 12, 7, 15, 10, 19, 8, 13, 6, 16, 11, 9, 14, 7, 18, 10, 12, 8, 15, 6, 13, 17, 9, 11];
    var step = 1200 / lens.length;
    var d = '';
    for (var i = 0; i < lens.length; i++) {
      var x = i * step;
      d += 'M' + x.toFixed(1) + ' 0 L' + (x + step).toFixed(1) + ' 0 L' + (x + step / 2).toFixed(1) + ' ' + lens[i] + ' Z ';
    }
    return '<svg width="100%" height="20" viewBox="0 0 1200 20" preserveAspectRatio="none" aria-hidden="true">'
      + '<path d="' + d + '" fill="rgba(255,255,255,.34)"/>'
      + '<path d="' + d + '" fill="rgba(190,240,255,.18)" transform="translate(0,1)"/>'
      + '</svg>';
  })();

  var CSS = ''
    + 'body.winter-on header.top{position:relative}'
    + 'body.winter-on .winter-icicles{position:absolute;left:0;right:0;bottom:-19px;height:20px;pointer-events:none;z-index:5}'
    + 'body.winter-on .winter-snow{position:fixed;inset:0;pointer-events:none;z-index:1200;overflow:hidden}'
    + 'body.winter-on .flake{position:absolute;top:-10px;border-radius:50%;background:#fff;animation:wf linear infinite}'
    + 'body.winter-on .flake.back{opacity:.35;filter:blur(1px)}'
    + 'body.winter-on .flake.front{opacity:.7}'
    + '@keyframes wf{0%{transform:translate(0,-6vh)}25%{transform:translate(var(--sw),25vh)}50%{transform:translate(calc(var(--sw)*-0.6),50vh)}75%{transform:translate(var(--sw),75vh)}100%{transform:translate(0,106vh)}}'
    + 'body.winter-on .wtree{position:absolute;right:-10px;top:-14px;z-index:-1}'
    + 'body.winter-on a.logo{position:relative;z-index:0}'
    + 'body.winter-on .winter-hut{display:inline-flex;align-items:center;gap:8px;border-radius:999px 999px 14px 14px;background:linear-gradient(180deg,#f4fbff,#dbeafe);border:1px solid #bcd9f2;color:#0b0e09;position:relative;overflow:visible}'
    + 'body.winter-on .winter-hut .whut{flex:0 0 auto}'
    + 'body.winter-on .winter-hut .whut-lbl{font-weight:700}'
    + 'body.winter-on .wsmoke circle{animation:wsmoke 2.6s ease-out infinite}'
    + '@keyframes wsmoke{0%{transform:translate(0,0) scale(.6);opacity:0}30%{opacity:.55}100%{transform:translate(-4px,-13px) scale(1.35);opacity:0}}'
    + 'body.winter-on .sendbtn,body.winter-on #shopBuy,body.winter-on .tape-empty .fl{position:relative}'
    + 'body.winter-on .wcap{position:absolute;left:14%;right:14%;top:-7px;height:9px;background:#f4fbff;border-radius:8px 8px 4px 4px;box-shadow:0 1px 0 rgba(188,217,242,.85);pointer-events:none}'
    + 'body.winter-on h1.winter-ice{background:linear-gradient(180deg,#f2ffff 0%,#c9f2ff 38%,#8fd8f2 62%,#e6ecd8 88%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 1px 0 rgba(255,255,255,.28))}'
    + '@media (prefers-reduced-motion:reduce){body.winter-on .winter-snow{display:none}body.winter-on .wsmoke circle{animation:none;opacity:.4}}'
    ;

  function token() {
    try { return localStorage.getItem('seedgen_token') || localStorage.getItem('yk_token') || ''; } catch (e) { return ''; }
  }

  function addStyle() {
    if (document.getElementById('winterCSS')) return;
    var s = document.createElement('style');
    s.id = 'winterCSS';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function buildSnow() {
    if (reduce || document.getElementById('winterSnow')) return;
    var box = document.createElement('div');
    box.id = 'winterSnow';
    box.className = 'winter-snow';
    var n = window.innerWidth <= 900 ? 14 : 34;
    for (var i = 0; i < n; i++) {
      var f = document.createElement('span');
      var back = i % 2 === 0;
      f.className = 'flake ' + (back ? 'back' : 'front');
      var size = back ? (2 + Math.random() * 1.5) : (4 + Math.random() * 2.5);
      f.style.width = size.toFixed(1) + 'px';
      f.style.height = size.toFixed(1) + 'px';
      f.style.left = (Math.random() * 100).toFixed(2) + '%';
      f.style.setProperty('--sw', (8 + Math.random() * 22).toFixed(0) + 'px');
      f.style.animationDuration = (back ? 14 + Math.random() * 8 : 8 + Math.random() * 5).toFixed(1) + 's';
      f.style.animationDelay = '-' + (Math.random() * 20).toFixed(1) + 's';
      box.appendChild(f);
    }
    document.body.appendChild(box);
  }

  function addIcicles() {
    var hdr = document.querySelector('header.top') || document.querySelector('header');
    if (!hdr || hdr.querySelector('.winter-icicles')) return;
    var d = document.createElement('div');
    d.className = 'winter-icicles';
    d.innerHTML = ICICLES;
    hdr.appendChild(d);
  }

  function addTree() {
    var logo = document.querySelector('a.logo');
    if (!logo || logo.querySelector('.wtree')) return;
    logo.insertAdjacentHTML('beforeend', TREE);
  }

  function makeHut() {
    var hdr = document.querySelector('header.top') || document.querySelector('header');
    if (!hdr) return;
    var nodes = hdr.querySelectorAll('a,button');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.hasAttribute('data-winter')) continue;
      var t = (el.textContent || '').trim();
      if (/Кабинет|Войти/.test(t) && t.length < 30) {
        el.setAttribute('data-winter', '1');
        el.classList.add('winter-hut');
        var logged = !!token();
        el.innerHTML = hutSVG(logged) + '<span class="whut-lbl">' + (logged ? 'Мой кабинет' : 'Войти') + '</span>';
      }
    }
  }

  function addCaps() {
    var sel = ['.sendbtn', '#shopBuy', '.tape-empty .fl'];
    for (var i = 0; i < sel.length; i++) {
      var nodes = document.querySelectorAll(sel[i]);
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (el.querySelector('.wcap')) continue;
        var c = document.createElement('span');
        c.className = 'wcap';
        el.appendChild(c);
      }
    }
  }

  function iceHeads() {
    var hs = document.querySelectorAll('h1');
    for (var i = 0; i < hs.length; i++) hs[i].classList.add('winter-ice');
  }

  function chevrons() {
    var chips = document.querySelectorAll('.pchip');
    for (var i = 0; i < chips.length; i++) {
      var el = chips[i];
      if (el.querySelector('.wchev')) continue;
      var t = el.textContent || '';
      if (t.indexOf('⌄') === -1) continue;
      el.textContent = t.replace(/\s*⌄\s*$/, '');
      el.insertAdjacentHTML('beforeend', CHEV);
    }
  }

  function pass() {
    if (!document.body) return;
    document.body.classList.add('winter-on');
    addStyle();
    buildSnow();
    addIcicles();
    addTree();
    makeHut();
    addCaps();
    iceHeads();
    chevrons();
  }

  function boot() {
    pass();
    setTimeout(pass, 400);
    setTimeout(pass, 1200);
    var t = null;
    if (window.MutationObserver) {
      var mo = new MutationObserver(function () {
        clearTimeout(t);
        t = setTimeout(function () { chevrons(); addCaps(); makeHut(); }, 150);
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
