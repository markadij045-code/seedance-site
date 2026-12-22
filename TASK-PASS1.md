# Задача: проход 1 — единая касса, мышки, оплата на всех услугах
Исполнитель: Claude Code, копия /home/kot/claude-work-site, ветка claude-rework.
Прод не трогать. Коммит на каждый файл. Модель sonnet. Мягкий стоп 20 USD в день.
Цель: один кошелёк мышки. Оплата работает end-to-end на четырёх услугах: видео, картинки, чат, музыка.
Замки owner-only остаются отдельным флагом до слова владельца.
## Файлы и правки
- lib/pricing.js новый: единые тарифы.
  Видео HappyWan: 39 + сек*12/24/48 для 480/720/1080.
  Seedance 2.0: 129 + (сек-5)*15 + надбавка 0/200/300.
  Seedance 2.5: 199 + (сек-5)*30 + надбавка 0/200/300.
  Картинки: цена модели * количество, пакет 4 = *3.
  Чат: по моделям, взять текущие MICE из api/chat.js.
  Музыка: 30.
- spendMice(сессия, сумма, причина): проверка баланса, атомарная запись в ledger.
- refundMice при сбое. Положить в lib/ или api/wallet.js. Пополнение не ломать.
- api/pay.js: priceFor знает text2image, music, chat.
  accept:true из UI-чекбоксов оферты и ПДн.
  successUrl и failUrl возвращают И order И paymentId.
  animate/cartoon убрать или редирект на /gen.html.
- api/generate.js: тарифы из lib/pricing.js.
  Объявить OPENAI_IMAGE_MODELS с реальными id ИЛИ убрать 5 моделей из списка images.html.
  verifyBankPayment с minRub и usedAt.
  failPaid на всех ошибках после оплаты.
  Валидация промпта ДО верификации оплаты.
- api/chat.js: замок owner-only СОХРАНИТЬ.
  spendMice до вызова провайдера. refundMice при ошибке или пустом ответе.
  Цены из lib/pricing.js.
- api/music.js: исправить res.status = число на res.status(code).json(...).
  Замок СОХРАНИТЬ. spendMice 30 до вызова. refundMice при ошибке.
- public/gen-app.js: чекбоксы оферты и ПДн, передавать accept:true и pd:true.
  initPaymentReturn читает order И paymentId.
  payfail=1 показывает: Оплата не завершена, черновик сохранён.
  Кнопка Создать с живой ценой в мышках.
- public/images.html: ТОЛЬКО платёжная часть (accept, text2image, order/paymentId).
  Визуал НЕ трогать.
- public/chat.html и public/music.html: цена в мышках и баланс.
  Замок НЕ снимать. Визуальную переделку НЕ делать.
- api/check-payment.js: не ломать.
## Запреты
- .env и секреты не читать.
- PAYMENTS_LIVE и банковские ключи не менять.
- Замки owner-only не снимать.
- robots.txt и sitemap.xml не трогать.
- Логику пополнения topup не менять.
- Визуальную переделку страниц не делать.
- Сервер и pm2 не запускать.
- curl и fetch к банку и провайдерам не делать.
- Генерации не вызывать.
- Структуру data/ledger.json не менять, кроме записей списания.
## Приёмка
- node --check всех правленых файлов.
- Статический разбор и отчёт: файлы, что изменено, что не тронуто.
- Живые сценарии оплаты и генерации: отдельный шаг владельца после merge.
