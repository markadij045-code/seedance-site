(function(){
  // ❄️ ЗИМНЯЯ ОДЕЖДА: подключаем winter.js, если он ещё не загружен
  if(!document.querySelector('script[src="/winter.js"]')){
    var ws=document.createElement('script');
    ws.src='/winter.js';
    ws.async=false;
    document.head.appendChild(ws);
  }

  // 🚚 ПЕРЕХВАТЧИК ЗАГРУЗКИ v4: коробки по 6 МБ (хранилище требует минимум 5), проценты вслух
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
    var CHUNK = 6 * 1024 * 1024;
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

  // ⚖️ ЮРИДИЧЕСКАЯ СТРОКА: после регистрации ИП вписать сюда ИНН/ОГРНИП одной строкой.
  var LEGAL_LINE = 'ИП Малков Аркадий Николаевич';
  var LEGAL_LINKS = '<a href="/requisites.html">реквизиты</a> · <a href="/license.html">оферта</a>';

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

  var PHOTONOTE='📸 <b>Про фото и видео:</b> загружай только свои материалы или с согласия владельца. Нейросеть проверяет контент по правилам безопасности и может отклонить его (знаменитости, чужие фото, насилие, 18+). Тогда заказ не выполняется, а мышки возвращаются сразу.';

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
    ['Сколько хранится результат?','Работы хранятся 30 дней в твоём кабинете — смотри и скачивай когда угодно в этом окне.'],
    ['А если результат не пришёл из-за сбоя?','Мышки возвращаются сразу, автоматически. Если что-то пошло не так — напиши в MAX (ссылка внизу страницы), проверим и починим.'],
    ['А если нейросеть отклонила контент?','Мышки возвращаются сразу на твой баланс. Подробности — в оферте и политике ИИ-контента.'],
    ['Можно фото с людьми?','Да, если у тебя есть согласие человека — это прописано в оферте. Защита от дипфейков встроена в сам движок: он отличает честные сцены от подделок и отказывается снимать вторые. Нам не нужно ничего запрещать руками — движок следит за этим сам.'],
    ['Кто такие ведущие-пресеты?','Алина, Макс, Ева и кот Барсик — иллюстрации-заглушки, чтобы попробовать аватар без своего фото. Их можно использовать свободно. После запуска добавим ИИ-ведущих и озвучку текстом.'],
    ['Зачем регистрация?','Аккаунт хранит твоих ведущих аватара и историю заказов на всех устройствах. Войти можно почтой с паролем или одним кликом через Яндекс ID.'],
    ['Как попасть в Витрину работ?','У готового результата нажми 「⋯」 → 「Опубликовать」, подтверди согласие на публикацию — работа появится в Витрине. Снять её можно в любой момент.']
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
  +'
