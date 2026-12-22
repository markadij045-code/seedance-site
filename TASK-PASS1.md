# Задача: проход 1 — единая касса, мышки, оплата на ВСЕХ услугах
Исполнитель: Claude Code на ВМ, копия /home/kot/claude-work-site, ветка claude-rework. Прод не трогать. Коммит на каждый файл. Модель sonnet, мягкий стоп 20 USD в день.
Цель: один кошелёк мышки; оплата работает от начала до конца на четырёх услугах (видео, картинки, чат, музыка); замки owner-only остаются ОТДЕЛЬНЫМ флагом до слова владельца.

## Файлы и правки
- lib/pricing.js (новый): единые тарифы. Видео: HappyWan 39+сек×(12/24/48 для 480/720/1080); Seedance 2.0 129+(сек−5)×15+надбавка 0/200/300; Seedance 2.5 199+(сек−5)×30+надбавка. Картинки: цена модели × количество (пакет 4 = ×3). Чат: по моделям (взять текущие MICE из api/chat.js). Музыка: 30.
- Списание: новая функция spendMice(сессия, сумма, причина) с проверкой баланса и атомарной записью в ledger; refundMice при сбое. Положить в lib/ или api/wallet.js, не ломая пополнение.
- api/pay.js: priceFor знает text2image, music, chat; accept:true из UI-чекбоксов оферты/ПДн; successUrl/failUrl возвращают И order И paymentId; animate/cartoon убрать или редирект /gen.html.
- api/generate.js: тарифы из lib/pricing.js; объявить OPENAI_IMAGE_MODELS с реальными id ИЛИ убрать 5 моделей из списка images.html; verifyBankPayment с minRub и usedAt; failPaid на всех ошибках после оплаты; валидация промпта ДО верификации.
- api/chat.js: замок owner-only СОХРАНИТЬ; добавить spendMice до вызова провайдера и refundMice при ошибке/пустом ответе; цены из lib/pricing.js.
- api/music.js: исправить res.status = число на res.status(code).json(...); замок СОХРАНИТЬ; spendMice 30 до вызова, refundMice при ошибке; цена из pricing.
- public/gen-app.js: чекбоксы оферты/ПДн и accept:true, pd:true; initPaymentReturn читает order И paymentId, payfail=1 показывает «Оплата не завершена, черновик сохранён»; кнопка «Создать · N мышек» с живым пересчётом.
- public/images.html: ТОЛЬКО платёжная часть (accept, text2image, order/paymentId). Визуал НЕ трогать.
- public/chat.html и public/music.html: показать цену в мышках и баланс; замок НЕ снимать; визуальную переделку НЕ делать.
- api/check-payment.js: не ломать, оба ключа уже работают.

## Запреты
.env, PAYMENTS_LIVE, банковские ключи, снятие замков owner-only, robots.txt/sitemap.xml, логика пополнения topup, визуальная переделка страниц, структура data/ledger.json кроме добавления записей списания.

## Приёмка
node --check всех правленых; сценарии: pay без accept → 403 с текстом оферты; pay с accept → 200 с order и paymentId; чужой paymentId → отклон; повторный paymentId → отклон; чат/музыка под владельцем: мышки списаны до вызова, возвращены при ошибке провайдера; под гостем: owner-only без изменений; баланс никогда не уходит в минус.
Отчёт: файлы, что изменено, что не тронуто, результаты сценариев.
