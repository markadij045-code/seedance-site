/* Режим разработчика (Фёдор 3), v3.1. Активен ТОЛЬКО когда в этой вкладке принят админ-пароль
   (служебная панель хранит его в sessionStorage yk_admin_pw).
   Для владельца: двери /api видят adminPassword → мышки не списываются, оплата не нужна,
   тратится только баланс провайдеров. Для посетителей скрипт полностью молчит.
   v3: имена полей оплаты как читают страницы (paymentId, confirmationUrl), возврат на эту же
   страницу с ?paymentId=dev-owner, уборка .wsban, видимое превью своего фото на пульте аватара.
   v3.1: бейдж в левом нижнем углу, чтобы не перекрывать шапку и меню. */
(function () {
  function pw() { try { return sessionStorage.getItem('yk_admin_pw') || ''; } catch (e) { return ''; } }
  if (!pw()) return;
  window.__ykDev = true;

  var badge = document.createElement('div');
  badge.textContent = '🛠 режим разработчика: мышки не списываются';
  badge.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:999;background:#101308;border:1px solid rgba(163,230,53,.5);color:#A3E635;font:600 .72rem/1.4 Inter,system-ui,sans-serif;padding:6px 12px;border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,.5);pointer-events:none;max-width:70vw';
  function mountBadge() { if (document.body && !document.body.contains(badge)) document.body.appendChild(badge); }
  mountBadge();
  setInterval(mountBadge, 2000);

  setInterval(function () {
    var nodes = document.querySelectorAll('#launchBadge, .launchBadge, [class*="launchBadge"], .wsban');
    for (var i = 0; i < nodes.length; i++) nodes[i].remove();
    var w = document.getElementById('wsNotice');
    if (w && /готовится к запуску/i.test(w.textContent)) w.innerHTML = '';
    var st = document.getElementById('status');
    if (st && /Создаём платёж/i.test(st.textContent)) st.textContent = '';
  }, 1000);

  // Видимое превью своего фото на пульте аватара (страница показывает его только в меню).
  var photoCard = document.createElement('div');
  photoCard.id = 'ykDevPhoto';
  photoCard.style.cssText = 'display:none;align-items:center;gap:10px;margin:0 0 10px;padding:8px 10px;border:1px solid rgba(163,230,53,.4);border-radius:12px;background:rgba(163,230,53,.06)';
  photoCard.innerHTML = '<img alt="Своё фото" style="width:56px;height:56px;object-fit:cover;border-radius:10px;background:#000"><div style="font:600 .8rem/1.4 Inter,system-ui,sans-serif;color:#e6ecd8">Своё фото на месте<span style="display:block;color:#8b937c;font-weight:500;font-size:.7rem">ведущий выбран, можно отправлять</span></div>';
  var lastPhoto = '';
  setInterval(function () {
    var studio = document.querySelector('.studio');
    if (!studio) return;
    if (!studio.contains(photoCard)) {
      var bar = studio.querySelector('.studio-bar');
      if (bar) studio.insertBefore(photoCard, bar); else studio.appendChild(photoCard);
    }
    var photo = '';
    try {
      var d = JSON.parse(localStorage.getItem('seedgen_avatar_draft') || 'null');
      if (d && d.photo) photo = d.photo;
    } catch (e) {}
    if (photo && photo !== lastPhoto) {
      lastPhoto = photo;
      photoCard.querySelector('img').src = photo;
      photoCard.style.display = 'flex';
    } else if (!photo && lastPhoto) {
      lastPhoto = '';
      photoCard.style.display = 'none';
    }
  }, 1000);

  var origFetch = window.fetch.bind(window);
  function jsonRes(obj) {
    return new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  function paySynthetic() {
    var back = location.origin + location.pathname + '?paymentId=dev-owner';
    return jsonRes({
      paymentId: 'dev-owner',
      id: 'dev-owner',
      status: 'succeeded',
      paid: true,
      dev: true,
      amount: { value: '0.00', currency: 'RUB' },
      confirmationUrl: back,
      confirmation_url: back,
      confirmation: { confirmation_url: back, type: 'redirect' },
      return_url: back
    });
  }
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var method = ((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
    var isApi = url.indexOf('/api/') === 0 || url.indexOf(location.origin + '/api/') === 0;
    if (!isApi) return origFetch(input, init);
    var path = url.replace(location.origin, '').split('?')[0];
    if (path.indexOf('/api/upload') === 0 || path.indexOf('/api/store') === 0) return origFetch(input, init);

    if (path.indexOf('/api/pay') === 0) return Promise.resolve(paySynthetic());
    if (path.indexOf('/api/check-payment') === 0) {
      return Promise.resolve(jsonRes({ status: 'succeeded', paid: true, dev: true }));
    }
    if (path.indexOf('/api/wallet') === 0 && method === 'POST') {
      var wb = {};
      try { wb = JSON.parse((init && init.body) || '{}'); } catch (e) {}
      if (wb.action === 'topup') return Promise.resolve(jsonRes({ mice: 1000000000, dev: true }));
      return Promise.resolve(jsonRes({ mice: 1000000000, packs: [], topups: [], paymentsLive: true, dev: true }));
    }

    if (method === 'POST') {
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
    }
    return origFetch(input, init);
  };
})();
