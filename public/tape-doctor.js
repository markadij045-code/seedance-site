/* Доктор ленты (Фёдор 3): осиротевшие плитки «в работе» после перезагрузки.
   Режим разработчика: доводит прерванную генерацию до конца (повтор запроса, полка, замер).
   Обычный посетитель: мёртвые плитки убираются с честным сообщением.
   Чужие файлы не правит: использует глобальные функции страницы (tape, renderTape, persistUrl...). */
(function () {
  try { if (sessionStorage.getItem('yk_doctor_ran')) return; sessionStorage.setItem('yk_doctor_ran', '1'); } catch (e) {}
  function ready(fn) { setTimeout(fn, 1200); }
  function notice(msg) { if (typeof window.showToast === 'function') window.showToast(msg); }
  function saveTapeSafe() { if (typeof window.saveTape === 'function') window.saveTape(); }
  function renderSafe() { if (typeof window.renderTape === 'function') window.renderTape(); }

  function cleanAvatar() {
    try {
      var key = 'seedgen_avatar_tape';
      var list = JSON.parse(localStorage.getItem(key) || '[]');
      var dead = list.filter(function (t) { return t.status === 'gen'; });
      if (!dead.length) return;
      list = list.filter(function (t) { return t.status !== 'gen'; });
      localStorage.setItem(key, JSON.stringify(list));
      notice('Прерванная попытка аватара убрана из стены — запусти заново, черновик сохранён.');
    } catch (e) {}
  }

  function toDataUrl(u) {
    return fetch(u).then(function (r) { if (!r.ok) throw new Error('полка не отдала файл'); return r.blob(); })
      .then(function (b) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(new Error('не удалось прочитать файл')); }; r.readAsDataURL(b); }); });
  }

  function resumeOwner(t) {
    var payload = {
      service: 'text2image',
      prompt: (typeof window.buildPrompt === 'function') ? window.buildPrompt(t.prompt || '') : (t.prompt || ''),
      model: t.model, count: t.count || 1, aspect: t.aspect || '1:1',
      resolution: '1K', thinking: 'medium'
    };
    var parent = t.parent && typeof window.find === 'function' ? window.find(t.parent) : null;
    var refP = parent && parent.url ? toDataUrl(parent.url).catch(function () { return null; }) : Promise.resolve(null);
    refP.then(function (ref) {
      if (ref) payload.refImage = ref;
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
        notice('Прерванная генерация доведена до конца: работа в стене ✅');
      });
    }).catch(function (e) {
      var i = window.tape.indexOf(t);
      if (i !== -1) window.tape.splice(i, 1);
      if (window.genProg) delete window.genProg[t.id];
      saveTapeSafe(); renderSafe();
      notice('Прерванную попытку убрать не удалось довести: ' + e.message);
    });
  }

  ready(function () {
    cleanAvatar();
    if (!Array.isArray(window.tape)) return;
    var orphans = window.tape.filter(function (t) { return t.status === 'gen'; });
    if (!orphans.length) return;
    if (window.__ykDev && typeof window.persistUrl === 'function' && typeof window.measureRatio === 'function') {
      resumeOwner(orphans[0]);
      for (var i = 1; i < orphans.length; i++) {
        var j = window.tape.indexOf(orphans[i]);
        if (j !== -1) window.tape.splice(j, 1);
      }
      saveTapeSafe(); renderSafe();
    } else {
      for (var k = 0; k < orphans.length; k++) {
        var idx = window.tape.indexOf(orphans[k]);
        if (idx !== -1) window.tape.splice(idx, 1);
      }
      saveTapeSafe(); renderSafe();
      notice('Прерванные генерации убраны из стены — запусти заново, черновик сохранён.');
    }
  });
})();
