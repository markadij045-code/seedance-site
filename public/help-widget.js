(function(){
  // 🚚 ПЕРЕХВАТЧИК ЗАГРУЗКИ v3: возим файл коробками по 3 МБ, считаем проценты вслух
  function uploadShim(filename, file, opts){
    opts = opts || {};
    var name = filename || (file && file.name) || ('file-' + Date.now());
    var type = (file && file.type) || 'application/octet-stream';
    var statusEl = document.getElementById('status');
    function prog(p){
      if (opts.onUploadProgress) { try { opts.onUploadProgress({ percentage: p }); } catch(e){} }
      if (statusEl) statusEl.textContent = 'Загружаем файл: ' + Math.round(p) + '%';
    }
    function fail(t){ throw new Error('Загрузка не удалась: ' + t); }
    var CHUNK = 3 * 1024 * 1024;
    return file.arrayBuffer().then(function(ab){
      var total = ab.byteLength;
      if (total <= CHUNK) {
        prog(10);
        return fetch('/api/upload?put=1&name=' + encodeURIComponent(name) + '&type=' + encodeURIComponent(type), { method: 'POST', body: file })
          .then(function(r){ if(!r.ok) return r.text().then(fail); prog(100); return r.json(); });
      }
      var parts = [];
      return fetch('/api/upload?mp=create&name=' + encodeURIComponent(name) + '&type=' + encodeURIComponent(type), { method: 'POST' })
        .then(function(r){ if(!r.ok) return r.text().then(fail); return r.json(); })
        .then(function(cr){
          var i = 0;
          function next(){
            if (i * CHUNK >= total) return Promise.resolve();
            var chunk = ab.slice(i * CHUNK, Math.min(total, (i + 1) * CHUNK));
            var pn = i + 1;
            prog((i * CHUNK) / total * 90);
            return fetch('/api/upload?mp=part?key=' + encodeURIComponent(cr.key) + '&uploadId=' + encodeURIComponent(cr.uploadId) + '&partNumber=' + pn, { method: 'POST', body: chunk })
              .then(function(r){ if(!r.ok) return r.text().then(fail); return r.json(); })
              .then(function(pr){ parts.push({ partNumber: pr.partNumber || pn, etag: pr.etag }); i++; return next(); });
          }
          return next().then(function(){
            prog(95);
            return fetch('/api/upload?mp=complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: cr.key, uploadId: cr.uploadId, parts: parts }) })
              .then(function(r){ if(!r.ok) return r.text().then(fail); prog(100); return r.json(); });
          });
        });
    }).then(function(d){
      if (d && d.error) throw new Error(d.error);
      if (statusEl) statusEl.textContent = '';
      return { url: d.url, pathname: d.pathname, downloadUrl: d.url };
    });
  }
  try{
    Object.defineProperty(window, 'blobUpload', {
      configurable: true,
      get: function(){ return uploadShim; },
      set: function(){ /* держим нашу дорогу */ }
    });
  }catch(e){ window.blobUpload = uploadShim; }

  // ⚙️ УПРАВЛЕНИЕ ЗАПУСКОМ: true = заглушка (оплаты НЕ проходят), false = рабочий режим
  var LAUNCH_MODE = true;
  var LAUNCH_MESSAGE = 'Запуск сайта совсем скоро! 🚀 Оплата откроется в ближайшие дни. А пока можешь потестить интерфейс — нажми кнопку и увидишь, как будет работать.';

  var MAINURL='https://www.yoshkin-kot.online';
  var ogu=document.querySelector('meta[property="og:url"]');
  if(ogu)ogu.setAttribute('content',MAINURL+'/');
  var can=document.querySelector('link[rel="canonical"]');
  if(can)can.setAttribute('href',MAINURL+'/');

  var MAXURL='https://max.ru/u/f9LHodD0cOK8_N1RfXgxLPzGiumem7bZA3oTYU5i0BAV5PK6dj7huMZRGGQ';
  var path=location.pathname;
  var key='gen';
  if(path.indexOf('gen.html')!==-1)key='create';
  else if(path.indexOf('images')!==-1)key='images';
  else if(path.indexOf('photo')!==-1)key='photo';
  else if(path.indexOf('avatar')!==-1)key='avatar';
  else if(path.indexOf('music')!==-1)key='music';
  else if(path.indexOf('chat')!==-1)key='chat';
  else if(path==='/')key='home';
  var WS=document.body.hasAttribute('data-ws');

  var PAYRE=/Оплатить|Создать видео|Сгенерировать|Оживить картинку|Запустить генерацию|Создать песню/;

  var GUIDE_ANCHOR = {create:'video', avatar:'avatar'};

  var PHOTONOTE='📸 <b>Про фото и видео:</b> загружай только свои материалы или с согласия владельца. Нейросеть проверяет контент по правилам безопасности и может отклонить его (знаменитости, чужие фото, насилие, 18+). Тогда заказ не выполняется, а деньги автоматически возвращаются на карту в течение 1–3 дней.';

  var DATA={
    create:{t:'Создать видео',s:['Опиши видео словами в поле — это твой промпт для нейросети.','Кружком 「+」 загрузи референсы: до 10 фото, 1 видео (до 15 сек) и 1 звук (до 15 сек). Наведи на миниатюру — увидишь превью.','Напечатай @ — всплывёт список загруженного, клик вставит упоминание прямо в текст. Так нейросеть поймёт, кто где в сцене.','Через всплывающие чипы выбери стиль, формат кадра и длительность (5–30 сек).','Оплати — ролик появится за 1–5 минут.']},
    images:{t:'Генератор изображений',s:['Опиши картинку словами: кто или что в кадре, стиль, свет, настроение.','Чипом ⚙ выбери модель: шесть школ рисования, цена от 5 до 19 🐭 за картинку.','Чипом 🖼 выбери количество: 1, 2 или пакет 4 — четвёртая картинка в подарок.','Чипом 📱 выбери пропорции: 1:1, 16:9, 9:16, 4:3, 3:4.','Оплати — картинки появятся через минуту. Готовую можно кнопкой 「🎬 в референсы」 отправить в 「Создать видео」.']},
    home:{t:'Главная страница',s:['Нажми «Поехали?» — откроется витрина всех услуг.','Выбери карточку услуги — попадёшь на её страницу.','Дальше подсказки будут на самой странице услуги.']},
    photo:{t:'Оживи картинку',s:['Услуга объединена с «Создать видео»: загрузи изображение и опиши сцену.']},
    avatar:{t:'Говорящий аватар',s:['Выбери ведущего — пресет-иллюстрацию (Алина, Макс, Ева или кот Барсик) — или загрузи своё фото, лицо крупно.','Выбери озвучку: своё аудио (MP3/WAV, до 30 сек). Озвучка текстом с выбором голоса откроется после запуска.','Выбери формат видео: 9:16, 16:9 или 1:1.','Оплати — Kling Avatar оживит лицо за 1–5 минут: длина видео равна длине озвучки.']},
    music:{t:'Музыка',s:['Опиши песню словами: о чём она, какое настроение, кто поёт — нейросеть сама напишет текст и споёт.','Или переключись в режим 「Спой мой текст」 и вставь свои куплеты и припев.','В режиме 「мой текст」 выбери длину до 240 секунд — хватит на полноценную песню с бриджем.','Полем стиля задай жанр и инструменты: рок, поп, акустика — что чувствуешь. Галочка 「только музыка」 уберёт голос.','Цена 30 🐭 за генерацию, в ней сразу два варианта трека. Оплати — через минуту-две слушай и скачивай из стены.']},
    chat:{t:'Чат с моделями',s:['Выбери семью моделей: Claude, GPT или Qwen.','В каждой семье две модели: средняя для повседневных вопросов, сильная для сложных задач.','Напиши вопрос или попроси промт / сценарий — ответ за секунды.','Диалоги сохраняются в стену — возвращайся к любому из них.']}
  };
  var FAQ=[
    ['Как оплатить?','Карта, Мир, СБП, SberPay, ЮMoney. Без подписки — одна оплата за один заказ.'],
    ['Когда придёт результат?','Картинки — через минуту после оплаты, видео — через 1–5 минут. Всё появится прямо на странице услуги. Скачивай кнопкой 「Скачать」 — выкладывай куда хочешь.'],
    ['Сколько хранится результат?','Видео и картинки сохраняются в твои работы — смотри и скачивай когда угодно.'],
    ['А если результат не пришёл из-за сбоя?','Напиши в MAX (ссылка внизу страницы): проверим чек и запустим генерацию заново или вернём деньги по оферте.'],
    ['А если нейросеть отклонила контент?','Деньги вернутся автоматически на ту же карту в течение 1–3 рабочих дней. Подробности — в оферте, раздел 「Политика контента и возврата」.'],
    ['Можно фото с людьми?','Да, если у тебя есть согласие человека — это прописано в оферте. Защита от дипфейков встроена в сам движок: он отличает честные сцены от подделок и отказывается снимать вторые. Нам не нужно ничего запрещать руками — движок следит за этим сам.'],
    ['Кто такие ведущие-пресеты?','Алина, Макс, Ева и кот Барсик — иллюстрации-заглушки, чтобы попробовать аватар без своего фото. Их можно использовать свободно. После запуска добавим ИИ-ведущих и озвучку текстом.'],
    ['Зачем регистрация?','Аккаунт хранит твоих ведущих аватара и историю заказов на всех устройствах.']
  ];

  var fl=document.createElement('link');
  fl.rel='stylesheet';
  fl.href='https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap';
  document.head.appendChild(fl);

  var fi=document.createElement('link');
  fi.rel='icon';
  fi.type='image/svg+xml';
  fi.href='/favicon.svg';
  document.head.appendChild(fi);

  var st=document.createElement('style');
  st.textContent=''
  +'body{font-family:\'Inter\',-apple-system,BlinkMacSystemFont,\'Segoe UI\',sans-serif}'
  +'h1,h2,h3,h4,.logo{font-family:\'Space Grotesk\',\'Inter\',sans-serif}'
  +'.logo{white-space:nowrap}'
  +'body{background-image:radial-gradient(900px 500px at 85% -100px,rgba(163,230,53,.06),transparent 60%),radial-gradient(700px 500px at -100px 40%,rgba(59,130,246,.05),transparent 60%);background-attachment:fixed}'
  +'audio{color-scheme:dark}'
  +'.bar #launchBadge,.bar #hwInline,.bar-in>#launchBadge,.bar-in>#hwInline{display:none!important}'
  +'.warn{background:rgba(163,230,53,.06)!important;border-color:rgba(163,230,53,.25)!important;color:#c9cfba!important}'
  +'button,.mode,.tool,.pill,.new-card,.drop{transition:all .2s ease}'
  +'.links a:hover,.menu a:hover{color:#e5e7eb!important}'
  +'::selection{background:#A3E635;color:#000}'
  +'#trustBlock{margin:14px 0 0;padding:12px 14px;border:1px solid rgba(163,230,53,.2);background:rgba(163,230,53,.05);border-radius:12px;color:#9ca3af;font-size:.85rem;line-height:1.6;text-align:left}'
  +'#trustBlock a{color:#A3E635;text-decoration:none}'
  +'.hwNote{margin:10px 0 0;color:#c9cfba;font-size:.85rem;line-height:1.5}'
  +'.hwDl{display:inline-block;margin-top:12px;padding:10px 20px;background:#A3E635;color:#000;border-radius:999px;font-weight:700;text-decoration:none;font-size:.9rem}'
  +'#hwFloat{position:fixed;right:18px;bottom:86px;z-index:400;width:56px;height:56px;border-radius:50%;background:#A3E635;color:#0a0c08;font-size:1.6rem;font-weight:700;border:none;cursor:pointer;box-shadow:0 8px 24px rgba(163,230,53,.4)}'
  +'#hwModal{display:none;position:fixed;inset:0;background:rgba(0,0,0,.8);z-index:401;align-items:center;justify-content:center;padding:20px}'
  +'#hwModal.open{display:flex}'
  +'#hwBox{background:#101308;border:1px solid rgba(163,230,53,.4);border-radius:20px;padding:28px;max-width:520px;width:100%;max-height:85vh;overflow-y:auto;position:relative}'
  +'#hwBox h3{color:#A3E635;margin-bottom:14px;font-size:1.3rem}'
  +'#hwBox .hwPhoto{margin:0 0 14px;padding:12px 14px;background:rgba(255,140,0,.08);border:1px solid rgba(255,140,0,.3);border-radius:12px;color:#e5e7eb;font-size:.88rem;line-height:1.6}'
  +'#hwBox .hwPhoto b{color:#ffb066}'
  +'#hwBox ol{margin:0 0 16px 20px;color:#e5e7eb;line-height:1.7}'
  +'#hwBox h4{color:#fff;margin:14px 0 8px}'
  +'#hwBox .faq{color:#9ca3af;font-size:.9rem;line-height:1.6;margin-bottom:10px}'
  +'#hwBox .faq b{color:#d1d5db}'
  +'#hwClose{position:absolute;top:12px;right:14px;background:none;border:none;color:rgba(255,255,255,.5);font-size:1.4rem;cursor:pointer}'
  +'#hwBox a{color:#A3E635}'
  +'#hwInline{display:block;width:100%;margin-top:10px;padding:10px;border-radius:999px;border:1px solid rgba(163,230,53,.4);background:rgba(163,230,53,.08);color:#A3E635;font-size:.9rem;cursor:pointer}'
  +'.launchBadge{margin:10px 0 0;padding:10px 14px;background:rgba(255,140,0,.12);border:1px solid rgba(255,140,0,.4);border-radius:12px;color:#ffb066;font-size:.9rem;text-align:center;line-height:1.5}'
  +'.menu a.hwActive{color:#fff!important;font-weight:600;position:relative}'
  +'.menu a.hwActive::after{content:"";position:absolute;left:50%;transform:translateX(-50%);bottom:-7px;width:5px;height:5px;border-radius:50%;background:#A3E635}'
  +'.links a.hwActive{color:#fff!important}'
  +'.sidebar a.hwActive{color:#A3E635!important}'
  +'.hwDrop{position:relative;display:inline-block}'
  +'.hwDropBtn{background:none;border:none;color:#9ca3af;font-size:.95rem;cursor:pointer;padding:8px 10px;font-family:inherit}'
  +'.hwDropBtn:hover{color:#e5e7eb}'
  +'.hwDropBtn.hwActive{color:#fff;font-weight:600}'
  +'.hwDropMenu{display:none;position:absolute;top:100%;left:0;background:#101308;border:1px solid rgba(163,230,53,.25);border-radius:12px;padding:8px;min-width:230px;z-index:60;flex-direction:column;gap:2px;box-shadow:0 12px 32px rgba(0,0,0,.5)}'
  +'.hwDrop.open .hwDropMenu,.hwDrop:hover .hwDropMenu{display:flex}'
  +'.hwDropMenu a{display:block;padding:9px 12px;border-radius:8px;color:#e5e7eb;text-decoration:none;font-size:.9rem;white-space:nowrap}'
  +'.hwDropMenu a:hover{background:rgba(163,230,53,.1)}'
  +'.hwDropMenu a.hwActive{color:#A3E635}'
  +'.hwH1{font-size:2rem;margin:26px 0 6px;color:#fff}'
  +'.hwH1sub{color:#9ca3af;font-size:.95rem;margin:0 0 18px}'
  +'.hwGuideLink{margin:12px 0 22px}'
  +'.hwGuideLink a{display:inline-flex;align-items:center;gap:8px;padding:11px 20px;border:1px solid rgba(163,230,53,.45);background:rgba(163,230,53,.08);color:#A3E635;text-decoration:none;font-size:.92rem;font-weight:600;border-radius:999px;transition:.2s}'
  +'.hwGuideLink a:hover{background:rgba(163,230,53,.16);border-color:rgba(163,230,53,.7)}'
  +'.hwSoonTip{display:none;position:fixed;z-index:500;max-width:150px;background:#101308;border:1px solid rgba(163,230,53,.45);color:#e5e7eb;padding:6px 10px;border-radius:8px;font-size:.8rem;line-height:1.4;pointer-events:none;box-shadow:0 10px 26px rgba(0,0,0,.5)}'
  +'.welcome-box{position:relative}'
  +'.welcome-box .welcome-close{position:absolute;top:10px;right:12px;width:34px;height:34px;border-radius:50%;border:none;background:rgba(255,255,255,.08);color:#e5e7eb;font-size:1rem;line-height:1;cursor:pointer;z-index:5;padding:0}'
  +'.welcome-box .welcome-close:hover{background:rgba(255,255,255,.16);color:#fff}'
  +'.hwWelVideo{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:14px;margin:0 0 12px;background:#000;display:block}';
  document.head.appendChild(st);

  function closeWelcomeGlobal(){
    var m=document.getElementById('welcomeModal');
    if(m)m.classList.remove('open');
    try{localStorage.setItem('yk_welcomed','1');}catch(e){}
  }

  var wb=document.querySelector('.welcome-box');
  if(wb&&!wb.getAttribute('data-new')){
    wb.setAttribute('data-new','1');
    wb.innerHTML='<button class="welcome-close" id="hwWelClose" type="button">✕</button>'
      +'<video class="hwWelVideo" src="/cat-dance.mp4.mp4" autoplay muted loop playsinline preload="metadata"></video>'
      +'<h2>🎬 Мурзик уже танцует</h2>'
      +'<p>Ёшкин кот снимает видео и рисует картинки по твоим словам: коты, мемы, говорящие аватары. Выбери услугу — и поехали.</p>'
      +'<div class="gift">🔥 Хиты: 「Музыка」 и 「Аватар」 — песня по твоим словам и ведущий, который говорит твоим голосом</div>'
      +'<button id="hwWelGo">Поехали?</button>';
    wb.querySelector('#hwWelClose').onclick=closeWelcomeGlobal;
    wb.querySelector('#hwWelGo').onclick=closeWelcomeGlobal;
  }

  function fixFooter(){
    var ft=document.querySelector('footer');
    if(!ft)return;
    ft.innerHTML=ft.innerHTML.replace('Малкова Ольга Аркадьевна','Малкова О. А.');
    if(ft.innerHTML.indexOf('Написать в MAX')===-1){
      ft.innerHTML+='<br><a href="'+MAXURL+'" target="_blank" rel="noopener">💬 Написать в MAX — поддержка</a>';
    }
    if(ft.innerHTML.indexOf('www.yoshkin-kot.online')===-1){
      ft.innerHTML+='<br>Сайт: <a href="'+MAINURL+'/">www.yoshkin-kot.online</a>';
    }
  }
  fixFooter();

  var ORDER=[['/gen.html','Создать видео'],['/images.html','Генератор изображений'],['/avatar.html','Аватар'],['/music.html','Музыка'],['/chat.html','Чат'],['/help.html','Помощь'],['/pro-studio.html','PRO-студия']];

  function ensureOrder(container,withPro){
    if(!container)return;
    for(var o=0;o<ORDER.length;o++){
      var h=ORDER[o][0],t=ORDER[o][1];
      if(h==='/pro-studio.html'&&!withPro)continue;
      var el=container.querySelector('a[href="'+h+'"]');
      if(!el){
        el=document.createElement('a');
        el.href=h;el.textContent=t;
        if(h==='/pro-studio.html')el.style.color='#6b7a58';
      }
      container.appendChild(el);
    }
  }

  function ensureAccBtn(){
    var host=document.querySelector('.nav-in')||document.querySelector('.bar-in');
    if(!host||document.getElementById('hwAcc'))return;
    var t='';
    try{t=localStorage.getItem('yk_token')||'';}catch(e){}
    var a=document.createElement('a');
    a.id='hwAcc';
    a.href='/account.html';
    a.textContent=t?'👤 Кабинет':'👤 Войти';
    a.style.cssText='padding:9px 14px;border:1px solid rgba(255,255,255,.16);border-radius:10px;color:#e5e7eb;text-decoration:none;font-size:.88rem;white-space:nowrap';
    host.appendChild(a);
  }

  function ensureRail(){
    var rail=document.querySelector('.rail');
    if(!rail)return;
    var dead=rail.querySelectorAll('a[href="/motion.html"],a[href="/lipsync.html"]');
    for(var dr=0;dr<dead.length;dr++){if(dead[dr].parentNode)dead[dr].parentNode.removeChild(dead[dr]);}
    if(!rail.querySelector('a[href="/images.html"]')){
      var gen=rail.querySelector('a[href="/gen.html"]');
      var a=document.createElement('a');
      a.href='/images.html';
      a.title='Генератор изображений';
      a.textContent='🖼';
      if(gen&&gen.nextSibling){ rail.insertBefore(a,gen.nextSibling); }
      else{ rail.insertBefore(a,rail.firstChild); }
    }
    if(!rail.querySelector('a[href="/chat.html"]')){
      var av=rail.querySelector('a[href="/avatar.html"]');
      var rspacer=rail.querySelector('.rspacer');
      var b=document.createElement('a');
      b.href='/chat.html';
      b.title='Чат с моделями';
      b.textContent='💬';
      if(av&&av.nextSibling){ rail.insertBefore(b,av.nextSibling); }
      else if(rspacer){ rail.insertBefore(b,rspacer); }
      else{ rail.appendChild(b); }
    }
    if(!rail.querySelector('a[href="/music.html"]')){
      var ch=rail.querySelector('a[href="/chat.html"]');
      var rspacer2=rail.querySelector('.rspacer');
      var c=document.createElement('a');
      c.href='/music.html';
      c.title='Музыка';
      c.textContent='🎵';
      if(ch&&ch.nextSibling){ rail.insertBefore(c,ch.nextSibling); }
      else if(rspacer2){ rail.insertBefore(c,rspacer2); }
      else{ rail.appendChild(c); }
    }
  }

  function fixMenu(){
    var hd=document.querySelector('header')||document.querySelector('.top')||document.querySelector('.bar');
    if(hd){
      var kill=hd.querySelectorAll('a[href="/gen.html"],a[href="/cartoon.html"],a[href="/avatar.html"],a[href="/motion.html"],a[href="/lipsync.html"],a[href*="#services"],a[href*="#quality"]');
      for(var k=0;k<kill.length;k++){if(kill[k].parentNode)kill[k].parentNode.removeChild(kill[k]);}
      var hb=hd.querySelectorAll('button');
      for(var k3=0;k3<hb.length;k3++){
        if((hb[k3].textContent||'').trim()==='Создать видео'){hb[k3].parentNode.removeChild(hb[k3]);}
      }
    }
    var as=document.querySelectorAll('.links a, .sidebar a, .menu a');
    for(var i=0;i<as.length;i++){
      var a=as[i];
      var href=a.getAttribute('href')||'';
      var txt=(a.textContent||'').trim();
      if(href==='/'&&txt.indexOf('Генерация')!==-1){
        a.textContent=a.textContent.replace('Генерация','Главная');
      }
      if(href==='/photo.html'){
        a.parentNode.removeChild(a);
        continue;
      }
      if(href==='/cartoon.html'){
        a.parentNode.removeChild(a);
        continue;
      }
      if(href==='/motion.html'||href==='/lipsync.html'){
        if(a.parentNode)a.parentNode.removeChild(a);
        continue;
      }
    }
    var menu=document.querySelector('.menu');
    if(menu&&!menu.querySelector('.hwDrop')){
      var dd=document.createElement('div');dd.className='hwDrop';
      var items=[['/gen.html','Создать видео'],['/images.html','Генератор изображений'],['/avatar.html','Говорящий аватар'],['/music.html','Музыка'],['/chat.html','Чат с моделями']];
      var ih='';
      for(var q=0;q<items.length;q++){ih+='<a href="'+items[q][0]+'">'+items[q][1]+'</a>';}
      dd.innerHTML='<button type="button" class="hwDropBtn">Услуги ▾</button><div class="hwDropMenu">'+ih+'</div>';
      menu.insertBefore(dd,menu.firstChild);
      dd.querySelector('.hwDropBtn').onclick=function(ev){ev.stopPropagation();dd.classList.toggle('open');};
      document.addEventListener('click',function(){dd.classList.remove('open');});
    }
    var svc={'/gen.html':1,'/images.html':1,'/avatar.html':1,'/music.html':1,'/chat.html':1};
    if(svc[path]){
      var db2=document.querySelector('.hwDropBtn');if(db2)db2.classList.add('hwActive');
      var da2=document.querySelector('.hwDropMenu a[href="'+path+'"]');if(da2)da2.classList.add('hwActive');
    }
    if(menu){
      var ml=[['/examples.html','Примеры'],['/help.html','Помощь'],['/pro-studio.html','PRO-студия']];
      for(var mm=0;mm<ml.length;mm++){
        if(!menu.querySelector('a[href="'+ml[mm][0]+'"]')){
          var ma=document.createElement('a');ma.href=ml[mm][0];ma.textContent=ml[mm][1];
          if(ml[mm][0]==='/pro-studio.html')ma.style.color='#6b7a58';
          menu.appendChild(ma);
        }
      }
    }
    ensureOrder(document.querySelector('.links'),false);
    var sb=document.querySelector('.sidebar');
    if(sb){
      var slist=[['/gen.html','📝 Создать видео'],['/images.html','🖼 Генератор изображений'],['/avatar.html','🗣 Говорящий аватар'],['/music.html','🎵 Музыка'],['/chat.html','💬 Чат с моделями'],['/examples.html','Примеры'],['/help.html','Помощь'],['/pro-studio.html','🎛 PRO-студия']];
      for(var s2=0;s2<slist.length;s2++){
        if(!sb.querySelector('a[href="'+slist[s2][0]+'"]')){
          var sa=document.createElement('a');sa.href=slist[s2][0];sa.textContent=slist[s2][1];
          if(slist[s2][0]==='/pro-studio.html')sa.style.color='#6b7a58';
          sb.appendChild(sa);
        }
      }
      var sas=sb.querySelectorAll('a');
      for(var w=0;w<sas.length;w++){
        if((sas[w].getAttribute('href')||'')===path){sas[w].classList.add('hwActive');}
      }
    }
    ensureRail();
    var hl=document.querySelectorAll('.links a, .menu a');
    for(var e2=0;e2<hl.length;e2++){
      if((hl[e2].getAttribute('href')||'')===path){hl[e2].classList.add('hwActive');}
    }
    ensureAccBtn();
  }
  fixMenu();
  var soonTip=null;
  function showSoon(a){
    if(!soonTip){
      soonTip=document.createElement('div');
      soonTip.className='hwSoonTip';
      soonTip.textContent='скоро';
      document.body.appendChild(soonTip);
    }
    var r=a.getBoundingClientRect();
    soonTip.style.left=Math.max(8,Math.min(window.innerWidth-160,r.left))+'px';
    soonTip.style.top=(r.bottom+8)+'px';
    soonTip.style.display='block';
  }
  function hideSoon(){if(soonTip)soonTip.style.display='none';}
  function attachSoon(){
    var as=document.querySelectorAll('a[href="/pro-studio.html"]');
    for(var i=0;i<as.length;i++){
      (function(a){
        if(a.getAttribute('data-soon'))return;
        a.setAttribute('data-soon','1');
        a.addEventListener('mouseenter',function(){showSoon(a);});
        a.addEventListener('mouseleave',hideSoon);
        a.addEventListener('click',function(ev){
          ev.preventDefault();
          ev.stopPropagation();
          showSoon(a);
          setTimeout(hideSoon,1500);
        });
      })(as[i]);
    }
  }
  attachSoon();

  var NAMES={'/gen.html':'Создать видео','/images.html':'Генератор изображений','/avatar.html':'Говорящий аватар','/music.html':'Музыка','/chat.html':'Чат с моделями'};
  var SUBS={'/gen.html':'Опиши сцену словами и загрузи референсы — нейросеть снимет ролик за 1–5 минут','/images.html':'Опиши картинку словами — шесть моделей нарисуют её за минуту','/avatar.html':'Фото + озвучка = ведущий, который говорит твоими словами','/music.html':'Опиши песню словами или вставь свой текст — Suno споёт два варианта за минуту-две','/chat.html':'Шесть моделей для промтов, сценариев и общих вопросов — выбери семью и силу'};
  if(NAMES[path]&&!document.querySelector('h1')){
    var host=document.querySelector('main')||document.querySelector('.container:not(.nav-in):not(.bar-in)')||document.body;
    var h1=document.createElement('h1');
    h1.className='hwH1';
    h1.textContent=NAMES[path];
    host.insertBefore(h1,host.firstChild);
    var sub=document.createElement('div');
    sub.className='hwH1sub';
    sub.textContent=SUBS[path]||'';
    host.insertBefore(sub,h1.nextSibling);
    if(GUIDE_ANCHOR[key]){
      var glink=document.createElement('div');
      glink.className='hwGuideLink';
      glink.innerHTML='<a href="/guide.html#'+GUIDE_ANCHOR[key]+'">🎓 Инструкция по этой услуге — как получить лучший результат</a>';
      host.insertBefore(glink,sub.nextSibling);
    }
  }

  var payBtn=null;
  var btns=document.querySelectorAll('button');
  for(var i=0;i<btns.length;i++){
    var t=btns[i].textContent||'';
    if(/Оплатить|Создать видео|Сгенерировать|Оживить картинку|Создать песню/.test(t)){payBtn=btns[i];break;}
  }
  if(!WS&&payBtn&&!document.getElementById('trustBlock')&&!document.querySelector('.trust')){
    var trust=document.createElement('div');
    trust.id='trustBlock';
    trust.innerHTML='🔒 Официально: самозанятая Малкова О. А., ИНН 420900493994 · <a href="/legal.html">оферта и реквизиты</a>';
    payBtn.parentNode.insertBefore(trust,payBtn);
  }
  if(!WS&&payBtn&&!document.getElementById('contentConfirm')){
    var cc=document.createElement('div');
    cc.id='contentConfirm';
    cc.style.cssText='margin:14px 0 0;padding:14px 16px;background:rgba(255,140,0,.08);border:1px solid rgba(255,140,0,.3);border-radius:12px;color:#e5e7eb;font-size:.88rem;line-height:1.6';
    cc.innerHTML='<b style="color:#ffb066">⚠️ Перед оплатой</b><br>Нейросеть может отклонить контент по правилам безопасности (знаменитости, насилие, чужие фото). Тогда деньги автоматически вернутся на карту в течение 1–3 дней. Подробности — в <a href="/legal.html#content-policy" style="color:#A3E635">оферте</a>.<label style="display:flex;gap:10px;align-items:flex-start;margin-top:10px;cursor:pointer"><input type="checkbox" id="contentAgree" style="width:18px;height:18px;margin-top:2px;accent-color:#A3E635;flex:0 0 auto"><span>Я понимаю, что нейросеть может отклонить контент, и тогда деньги вернутся автоматически</span></label>';
    payBtn.parentNode.insertBefore(cc,payBtn);
  }

  if(LAUNCH_MODE){
    var badgeHTML='🚧 <b>Сайт готовится к запуску</b><br>Оплата откроется в ближайшие дни. Пока можешь потестить интерфейс — всё работает, кроме оплаты.';
    var host2=document.getElementById('wsNotice');
    if(host2){ host2.innerHTML='<div id="launchBadge" class="launchBadge">'+badgeHTML+'</div>'; }
    else if(!WS&&payBtn&&!document.getElementById('launchBadge')){
      var badge=document.createElement('div');
      badge.id='launchBadge';
      badge.className='launchBadge';
      badge.innerHTML=badgeHTML;
      payBtn.parentNode.insertBefore(badge, payBtn);
    }
  }

  var m=document.createElement('div');m.id='hwModal';
  var d=DATA[key]||DATA.create;
  var html='<button id="hwClose">✕</button><h3>❓ '+d.t+' — как это работает</h3>'
    +'<div class="hwPhoto">'+PHOTONOTE+'</div>'
    +'<ol>';
  for(var j=0;j<d.s.length;j++){html+='<li>'+d.s[j]+'</li>';}
  html+='</ol><h4>Частые вопросы</h4>';
  for(var k=0;k<FAQ.length;k++){html+='<div class="faq"><b>'+FAQ[k][0]+'</b><br>'+FAQ[k][1]+'</div>';}
  html+='<p class="faq"><a href="/help.html">Все вопросы и ответы →</a></p>';
  m.innerHTML='<div id="hwBox">'+html+'</div>';
  document.body.appendChild(m);

  function open(){m.classList.add('open');}
  function close(){m.classList.remove('open');}
  m.querySelector('#hwClose').onclick=close;
  m.onclick=function(e){if(e.target===m)close();};

  var fb=document.createElement('button');
  fb.id='hwFloat';fb.type='button';fb.textContent='?';fb.title='Помощь';
  fb.onclick=open;
  document.body.appendChild(fb);

  if(!WS&&payBtn){
    var ib=document.createElement('button');
    ib.id='hwInline';ib.type='button';
    ib.textContent='❓ Пошаговая инструкция — для новичков';
    ib.onclick=open;
    payBtn.parentNode.insertBefore(ib,payBtn);
  }

  // REBRAND: SeedGen → Ёшкин кот (повторный, регистронезависимый)
  function rebrand(){
    function fixText(t){
      return t.replace(/SeedGen/g,'Ёшкин кот').replace(/seedgen/gi,'Ёшкин кот').replace(/www\.yoshkin-kot\.online/g,'www.yoshkin-kot.online');
    }
    if(/eedgen/i.test(document.title))document.title=fixText(document.title);
    var ogt=document.querySelector('meta[property="og:title"]');
    if(ogt&&ogt.content&&/eedgen/i.test(ogt.content))ogt.content=fixText(ogt.content);
    var w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,null);
    var n;
    while(n=w.nextNode()){
      if(/eedgen/i.test(n.nodeValue))n.nodeValue=fixText(n.nodeValue);
    }
  }
  rebrand();
  window.addEventListener('DOMContentLoaded',rebrand);
  window.addEventListener('load',rebrand);
  setInterval(rebrand,3000);

  setInterval(function(){
    var v=document.querySelector('#result video');
    if(v&&v.src&&!v.getAttribute('data-dl')){
      v.setAttribute('data-dl','1');
      var dl=document.createElement('a');
      dl.className='hwDl';
      dl.href=v.src;
      dl.target='_blank';
      dl.rel='noopener';
      dl.textContent='⬇ Скачать видео';
      v.parentNode.insertBefore(dl,v.nextSibling);
      var note=document.createElement('div');
      note.className='hwNote';
      note.textContent='💾 Видео сохраняется в твои работы — смотри и скачивай когда угодно.';
      v.parentNode.insertBefore(note,dl.nextSibling);
    }
  },1000);

  window.addEventListener('load',function(){
    if(!WS&&payBtn&&!document.getElementById('agreeWrap')){
      var wrap=document.createElement('div');
      wrap.id='agreeWrap';
      wrap.style.cssText='margin:16px 0 0;color:#9ca3af;font-size:.9rem;line-height:1.5';
      wrap.innerHTML='<label style="display:flex;gap:10px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="agree" style="width:18px;height:18px;margin-top:2px;accent-color:#A3E635;flex:0 0 auto"><span>Я принимаю условия <a href="/legal.html#offer">публичной оферты</a> и даю согласие на <a href="/legal.html#policy">обработку персональных данных</a></span></label>';
      payBtn.parentNode.insertBefore(wrap,payBtn);
    }
  });
})();
