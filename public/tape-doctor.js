/* Доктор ленты (Фёдор 3), v3.
   1) Чинит невидимое окошко одобрения траты на странице картинок: возвращает .approve
      position:fixed поверх композера (после чисток 15.12 окошко открывалось, но рисовалось
      под композером — клик уходил в пустоту и у посетителей, и в режиме разработчика).
   2) Осиротевшие плитки «в работе»: в режиме разработчика один раз доводятся до конца,
      при ошибке причина в консоль и тост, плитка остаётся; у посетителя убираются с сообщением.
   Чужие файлы не правит: стиль добавляется в head страницы, используются глобальные функции страницы. */
(function () {
  // --- починка окошка одобрения (для всех режимов, до любых проверок) ---
  if (!document.getElementById('ykFixApprove')) {
    var st = document.createElement('style');
    st.id = 'ykFixApprove';
    st.textContent =
      '.approve{display:none;position:fixed;left:50%;transform:translateX(-50%);bottom:132px;z-index:60;' +
      'width:min(560px,94vw);background:rgba(14,18,16,.97);border:1px solid #232b16;border-radius:16px;' +
      'padding:14px;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 12px 40px rgba(0,0,0,.55)}' +
      '.approve.open{display:block}' +
      '.approve .at{font-size:13px;color:#cfd6c0;margin-bottom:10px}' +
      '.approve .at b{color:#A3E635}' +
      '.approve .ab{display:flex;gap:8px;flex-wrap:wrap}' +
      '.approve .ab button{padding:9px 14px;border-radius:10px;border:1px solid #232b16;background:#0e1210;color:#cfd6c0;font-size:12px;cursor:pointer}' +
      '.approve .ab button.go{background:#A3E635;color:#0b0e09;border-color:#A3E635;font-weight:700}';
    (document.head || document.documentElement).appendChild(st);
  }

  function log(msg) {
    console.log('[doctor] ' + msg);
    try { localStorage.setItem('yk_doctor_last', new Date().toISOString() + ' ' + msg); } catch (e) {}
    (window.__doctorLog = window.__doctorLog || []).push(msg);
  }
  try { if (sessionStorage.getItem('yk_doctor_ran')) return; sessionStorage.setItem('yk_doctor_ran', '1'); } catch (e) {}
  function notice(msg) { if (typeof window.showToast === 'function') window.showToast(msg); }
  function saveTapeSafe() { if (typeof window.saveTape === 'function') window.saveTape(); }
  function renderSafe() { if (typeof window.renderTape === 'function') window.renderTape(); }
  function triedIds() { try { return JSON.parse(localStorage.getItem('yk_doctor_tried') || '[]'); } catch (e) { return []; } }
  function markTried(id) { var l = triedIds(); l.push(id); localStorage.setItem('yk_doctor_tried', JSON.stringify(l.slice(-40))); }

  function cleanAvatar() {
    try {
      var key = 'seedgen_avatar_tape';
      var list = JSON.parse(localStorage.getItem(key) || '[]');
      var dead = list.filter(function (t) { return t.status === 'gen'; });
      if (!dead.length) return;
      list = list.filter(function (t) { return t.status !== 'gen'; });
      localStorage.setItem(key, JSON.stringify(list));
      log('аватар: убрано прерванных плиток: ' + dead.length);
      notice('Прерванная попытка аватара убрана из стены — черновик сохранён.');
    } catch (e) { log('аватар: ошибка уборки ' + e.message); }
  }

  function toDataUrl(u) {
    return fetch(u).then(function (r) { if (!r.ok) throw new Error('полка не отдала файл'); return r.blob(); })
      .then(function (b) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(new Error('не удалось прочитать файл')); }; r.readAsDataURL(b); }); });
  }

  function resumeOwner(t) {
    markTried(t.id);
    log('довожу плитку ' + t.id + ' модель ' + t.model);
    var payload = {
      service: 'text2image',
      prompt: (typeof window.buildPrompt === 'function') ? window.buildPrompt(t.prompt || '') : (t.prompt || ''),
      model: t.model, count: t.count || 1, aspect: t.aspect || '1:1',
      resolution: '1K', thinking: 'medium'
    };
    var parent = t.parent && typeof window.find === 'function' ? window.find(t.parent) : null;
    var refP = parent && parent.url ? toDataUrl(parent.url).catch(function (e) { log('референс не читается: ' + e.message); return null; }) : Promise.resolve(null);
    refP.then(function (ref) {
      if (ref) payload.refImage = ref;
      log('запрос генерации для плитки ' + t.id);
      return fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d.error) throw new Error(d.error);
      var urls = d.image ? [d.image] : (d.images || []);
      if (!urls.length) throw new Error('модель не вернула картинки');
      urls = urls.map(function (u) { return (u.indexOf('data:') === 0 || u.indexOf('http') === 0) ? u : ('data:image/png;base64,' + u); });
      return Promise.all(urls.map(function (u) { return window.persistUrl(u); }));
    }).then(function (saved) {
      return Promise.all(saved.map(function (u) { return window.measureRatio(u); })).then(function (ratios) {
        t.status = 'done'; t.url = saved[0]; t.ratio = ratios[0]; t.measured = true;
        for (var i = 1; i < saved.length; i++) {
          window.tape.push({ id: window.uid(), kind: 'img', status: 'done', url: saved[i], ratio: ratios[i], measured: true, prompt: t.prompt, model: t.model, aspect: t.aspect, count: 1, parent: t.parent || null, ts: Date.now() });
        }
        if (window.genProg) delete window.genProg[t.id];
        saveTapeSafe(); renderSafe();
        log('плитка ' + t.id + ' доведена до конца');
        notice('Прерванная генерация доведена до конца: работа в стене ✅');
      });
    }).catch(function (e) {
      log('плитка ' + t.id + ' НЕ доведена: ' + e.message + ' — плитка остаётся в ленте');
      notice('Довести прерванную генерацию не вышло: ' + e.message + ' — плитка осталась, причина в консоли.');
    });
  }

  setTimeout(function () {
    cleanAvatar();
    if (!Array.isArray(window.tape)) { log('лента не найдена, выход'); return; }
    var tried = triedIds();
    var orphans = window.tape.filter(function (t) { return t.status === 'gen' && tried.indexOf(t.id) === -1; });
    if (!orphans.length) { log('осиротевших плиток нет'); return; }
    log('найдено осиротевших плиток: ' + orphans.length + ', режим разработчика: ' + !!window.__ykDev);
    if (window.__ykDev && typeof window.persistUrl === 'function' && typeof window.measureRatio === 'function') {
      resumeOwner(orphans[0]);
    } else {
      for (var k = 0; k < orphans.length; k++) {
        var idx = window.tape.indexOf(orphans[k]);
        if (idx !== -1) window.tape.splice(idx, 1);
      }
      saveTapeSafe(); renderSafe();
      log('посетитель: убрано плиток ' + orphans.length);
      notice('Прерванные генерации убраны из стены — запусти заново, черновик сохранён.');
    }
  }, 1200);
})();
