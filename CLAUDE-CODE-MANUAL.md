# CLAUDE-CODE-MANUAL.md — работа с агентом Claude Code на ВМ
Версия 2026-12-21, автор Фёдор 4. Читать вместе с JOURNAL.md и CLAUDE.md.

## 1. Что где живёт
- Агент: Claude Code 2.1.353, установлен глобально на ВМ.
- Шлюз: /home/kot/.claude/settings.json (база https://api.cometapi.com, модель claude-sonnet-5-5, ключ подставлен из .env и не засвечен). Если файл потерялся — повторить шаг 3 из записи журнала 21.12 Фёдор 4.
- Рабочая копия: /home/kot/claude-work-site, ветка claude-rework. Прод: /home/kot/seedance-site — агент туда не ходит.
- Правила агента: CLAUDE.md в корне копии (стоп-лист, целые файлы, node --check, предохранитель grep, коммит и пуш ветки, не сливать в main, не трогать pm2 и секреты).

## 2. Как дать задачу
Шаблон (замени TASK текстом задачи, кавычки оставь):
sudo -u kot bash -lc "cd /home/kot/claude-work-site && claude -p \"TASK\""
В задаче четыре части: где (файл или страница), что сделать, критерий готово, что не трогать.
Плохо: сделай красивее. Хорошо: в public/faq.html добавь FAQPage JSON-LD по существующим вопросам, видимый текст не меняй, критерий валидный JSON и grep FAQPage, коммит и отчёт.
Интерактивный диалог в терминале: sudo -u kot bash -lc "cd /home/kot/claude-work-site && claude" (выход /exit). Владельцу рекомендуется -p: одна команда, один отчёт.
Если зависло на старте: Ctrl+C и повторить с переменными CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_AUTOUPDATER=1 API_TIMEOUT_MS=300000 перед claude. Живость проверяется новой строкой в журнале CometAPI.

## 3. Круг приёмки
1 агент правит копию и коммитит в ветку; 2 смотрим diff: sudo -u kot bash -lc "cd /home/kot/claude-work-site && git diff main --stat && git log --oneline -3"; 3 владелец говорит принимаю; 4 установка на прод командами ниже; 5 запись в журнал; откат git revert хеш.

## 4. Установка на прод (только после приёма владельца)
sudo -u kot bash -lc "cd /home/kot/seedance-site && git fetch origin && git merge --ff-only origin/claude-rework && git push origin main && echo INSTALL_OK"
Предохранитель: node --check по изменённым js; grep по PAYMENTS_LIVE, платёжным адресам и кнопкам, веткам Ranvik — нетронуты; смоук curl -s -o /dev/null -w \"%{http_code}\" https://yoshkin-kot.online/ и по изменённым страницам.
Если менялся api: sudo -u kot bash -lc "cd /home/kot/seedance-site && export $(cat .env | grep -v \"^#\" | xargs) && npx pm2 restart seedgen --update-env"

## 5. Деньги
Журнал CometAPI после каждого блока; sonnet по умолчанию; opus только по слову владельца; мягкий стоп 20 USD в день; бюджет владельца 57 USD на переделку.

## 6. Грабли
- На ПК cmd не понимает PowerShell-строки с точкой с запятой; работаем на ВМ.
- Длинные отчёты читаем частями: sed -n \"1,60p\" файл.
- Секреты в чат и в git не носим; .env агент не читает.
- Закрытые файлы images/previz/prices и касса — только отдельным словом владельца.
- Стиль не внедряем до выбора направления владельцем.

## 7. На чём остановились 21.12
Выдана задача аудита всего сайта read-only с отчётом AUDIT-2026-12-21.md; отчёт ещё не разобран. Дальше: разобрать отчёт частями, выбрать блоки с владельцем, первая правящая задача — механика sitemap/404/robots; стиль отдельной фазой после выбора направления; мост Джарвис-агент — фаза 2.
