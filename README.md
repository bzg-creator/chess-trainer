# Шахматный тренер

Сайт для изучения дебютов: выбрать дебют, разобрать теорию по веткам, потренировать разные ответы бота и доиграть позицию со Stockfish.

- **Главная** (`/`): 3D-сцена с конем и королем (three.js), ссылки «Дебюты», «Гамбиты», «Защиты» и кнопка Train Now. На телефоне, при `prefers-reduced-motion` и без WebGL показывается статичный кадр.
- **Урок** (`/learn/:slug?tab=theory|training`): слева каталог с поиском, в центре доска и вкладки «Теория» и «Тренировка», справа чей ход, история партии и подсказка.
- **Раздел каталога** (`/learn?group=openings|gambits|defenses`).

Стек: React 19, TypeScript, Vite, chess.js, three.js, Express 5, SQLite (`node:sqlite`, встроен в Node), Stockfish 19 lite single-thread (WASM в Web Worker).

## Запуск

Нужен Node.js 22.13 или новее (проверено на 24). Нативных модулей нет.

```powershell
npm install
npm run dev
```

- Сайт: http://localhost:5190 (Vite), API: http://localhost:5191 (`API_PORT`). Vite проксирует `/api`.
- База создается сама в `var/chess.db`: при старте сервер применяет миграции, импортирует названия дебютов (один раз) и пересобирает каталог уроков из `data/lessons/*.json`. Прогресс не трогается.

Сборка и запуск собранной версии одним процессом:

```powershell
npm run build
npm start
```

`npm start` отдает сайт и API на http://localhost:5191.

## Команды

| Команда | Что делает |
| --- | --- |
| `npm run dev` | API и Vite вместе |
| `npm run build` | проверка типов и сборка в `dist/` |
| `npm start` | собранный сайт и API на одном порту |
| `npm run typecheck` | только проверка типов |
| `npm test` | unit-тесты логики урока (Vitest) |
| `npm run test:e2e` | браузерные сценарии (Playwright): собирает сайт и поднимает сервер на 5193 с базой `var/e2e.db` |
| `npm run validate` | проверка всех веток через chess.js и сверка с базой chess-openings |
| `npm run db:migrate` | применить миграции |
| `npm run db:seed` | переимпорт дебютов и уроков |
| `npm run db:reset` | удалить базу (вместе с прогрессом) и создать заново |
| `npm run capture:hero` | переснять статичные кадры главной (нужен `npm run dev`) |

Тестам e2e нужен браузер Playwright: `npx playwright install chromium`, если его нет.

## Как добавить урок

1. Создайте `data/lessons/<slug>.json` по образцу `queens-gambit.json`:

   ```json
   {
     "slug": "french",
     "title": "Французская защита",
     "category": "defenses",
     "side": "b",
     "eco": "C00",
     "openingPgn": "1. e4 e6",
     "summary": "Коротко, о чем дебют.",
     "sort": 4,
     "lines": [
       {
         "slug": "advance",
         "name": "Вариант продвижения, 3.e5",
         "idea": "Идея ветки, видна в теории и в первой подсказке.",
         "moves": [
           { "san": "e4" },
           { "san": "e6", "note": "Пояснение после хода.", "hint": "Подсказка без самого хода." },
           { "san": "d4" },
           { "san": "d5" },
           { "san": "e5" },
           { "san": "c5", "note": "Сразу бьем по цепи.", "hint": "Подорвите основание пешечной цепи." }
         ]
       }
     ]
   }
   ```

   - `category`: `openings` (Дебюты), `gambits` (Гамбиты) или `defenses` (Защиты).
   - `side`: за кого играет ученик. Бот ходит за другую сторону и выбирает ответы из веток.
   - Каждая ветка идет с первого хода. Ветки с общим началом сливаются в дерево, поэтому общий ствол можно писать без пояснений: они берутся из любой ветки, где есть.
   - `openingPgn` должен быть в базе chess-openings, а `eco` совпадать с ней.
   - Тексты по-русски, без длинного тире: проверка это ловит.
2. Запустите `npm run validate`. Скрипт проигрывает каждую ветку через chess.js, требует каноническую SAN, ловит повторы веток и ветки, которые являются началом другой.
3. Перезапустите сервер (или `npm run db:seed`): урок появится в каталоге.

## Устройство

```
data/lessons/*.json        уроки: ветки, пояснения, подсказки
data/chess-openings/*.tsv  названия дебютов lichess (CC0), копия references/chess-openings
server/migrations/*.sql    миграции SQLite (schema_migrations)
server/db.ts               открытие базы и миграции
server/lessons.ts          чтение и проверка уроков, разбор TSV
server/seed.ts             загрузка каталога и названий в базу
server/app.ts              API: /api/lessons, /api/openings/name, /api/progress
src/shared/tree.ts         дерево урока, выбор ответа бота, конец ветки
src/components/Board.tsx   доска: перетаскивание, ход двумя нажатиями, клавиатура
src/components/Trainer.tsx теория, тренировка, подсказки, партия со Stockfish
src/lib/engine.ts          UCI-обертка Stockfish в Web Worker
src/scene/HeroScene.ts     3D-сцена главной
public/engine/             Stockfish, копируется из node_modules при npm install
public/hero/               статичные кадры главной
```

Ответ бота в режиме «Разные ответы» случайный, но с весом в пользу веток, которые реже проходили. В режиме «Одна ветка» бот всегда идет по выбранной ветке. Прогресс хранится по slug урока и ветки, поэтому пересборка каталога его не сбрасывает.

Источники и лицензии: [SOURCES.md](SOURCES.md). План: [PROGRESS.md](PROGRESS.md).
