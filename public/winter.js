/* Зимняя одежда студии «Ёшкин кот»: снег, шевроны, ледяные заголовки. Живёт до 1 марта, потом засыпает сама. */
(function () {
  var WINTER_UNTIL = new Date(2027, 2, 1, 0, 0, 0);
  if (new Date() >= WINTER_UNTIL) return;

  var reduce = false;
  try { reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  var CHEV = '<svg class="wchev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:.7;margin-left:2px;vertical-align:-2px" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>';

  var CSS = ''
    + '.winter-snow{position:fixed;inset:0;pointer-events:none;z-index:1200;overflow:hidden}'
    + '.flake{position:absolute;top:-10px;border-radius:50%;background:#fff;animation:wf linear infinite}'
    + '.flake.back{opacity:.35;filter:blur(1px)}'
    + '.flake.front{opacity:.7}'
    + '@keyframes wf{0%{transform:translate(0,-6vh)}25%{transform:translate(var(--sw),25vh)}50%{transform:translate(calc(var(--sw)*-0.6),50vh)}75%{transform:translate(var(--sw),75vh)}100%{transform:translate(0,106vh)}}'
    + '@media (prefers-reduced-motion:reduce){.winter-snow{display:none}}'
    + 'h1.winter-ice{background:linear-gradient(180deg,#f2ffff 0%,#c9f2ff 38%,#8fd8f2 62%,#e6ecd8 88%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 1px 0 rgba(255,255,255,.28))}'
    ;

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

  function iceHeads() {
    var hs = document.querySelectorAll('h1');
    for (var i = 0; i < hs.length; i++) hs[i].classList.add('winter-ice');
  }

  function pass() {
    if (!document.body) return;
    addStyle();
    buildSnow();
    chevrons();
    iceHeads();
  }

  function boot() {
    pass();
    setTimeout(pass, 400);
    setTimeout(pass, 1200);
    var t = null;
    if (window.MutationObserver) {
      var mo = new MutationObserver(function () {
        clearTimeout(t);
        t = setTimeout(function () { chevrons(); iceHeads(); }, 150);
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
