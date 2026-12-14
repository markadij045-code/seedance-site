/* Режим разработчика (Фёдор 3). Активен ТОЛЬКО когда в этой вкладке принят админ-пароль
   (служебная панель хранит его в sessionStorage yk_admin_pw).
   Для владельца: двери /api видят adminPassword → мышки не списываются, оплата не нужна,
   тратится только баланс провайдеров. Для посетителей скрипт полностью молчит.
   Чужие файлы не правятся: сервер сам подключает этот скрипт к каждой html-странице. */
(function () {
  function pw() { try { return sessionStorage.getItem('yk_admin_pw') || ''; } catch (e) { return ''; } }
  if (!pw()) return;
  window.__ykDev = true;

  var badge = document.createElement('div');
  badge.textContent = '🛠 режим разработчика: мышки не списываются, тратится баланс провайдеров';
  badge.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:8px;z-index:999;background:#101308;border:1px solid rgba(163,230,53,.5);color:#A3E635;font:600 .72rem/1.4 Inter,system-ui,sans-serif;padding:6px 12px;border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,.5);pointer-events:none;max-width:94vw;text-align:center';
  function mountBadge() { if (!document.body.contains(badge)) document.body.appendChild(badge); }
  mountBadge();
  setInterval(mountBadge, 2000);

  setInterval(function () {
    var b = document.getElementById('launchBadge');
    if (b) b.remove();
    var w = document.getElementById('wsNotice');
    if (w && w.querySelector('.launchBadge')) w.innerHTML = '';
  }, 1200);

  var origFetch = window.fetch.bind(window);
  function jsonRes(obj) {
    return new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var method = ((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
    var isApi = url.indexOf('/api/') === 0 || url.indexOf(location.origin + '/api/') === 0;
    if (!isApi || method !== 'POST') return origFetch(input, init);
    var path = url.replace(location.origin, '');
    if (path.indexOf('/api/upload') === 0) return origFetch(input, init);

    if (path.indexOf('/api/pay') === 0) {
      return Promise.resolve(jsonRes({ id: 'dev-owner', status: 'succeeded', paid: true, amount: { value: '0.00', currency: 'RUB' }, confirmation: { confirmation_url: location.href }, dev: true }));
    }
    if (path.indexOf('/api/check-payment') === 0) {
      return Promise.resolve(jsonRes({ status: 'succeeded', paid: true, dev: true }));
    }
    if (path.indexOf('/api/wallet') === 0) {
      var wb = {};
      try { wb = JSON.parse((init && init.body) || '{}'); } catch (e) {}
      if (wb.action === 'topup') return Promise.resolve(jsonRes({ mice: 1000000000, dev: true }));
      return Promise.resolve(jsonRes({ mice: 1000000000, packs: [], topups: [], paymentsLive: true, dev: true }));
    }

    var body = init && init.body;
    if (typeof body === 'string') {
      try {
        var obj = JSON.parse(body);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          obj.adminPassword = pw();
          init = Object.assign({}, init, { body: JSON.stringify(obj) });
          return origFetch(input, init);
        }
      } catch (e) {}
    }
    return origFetch(input, init);
  };
})();
