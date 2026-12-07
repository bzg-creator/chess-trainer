# Источники и лицензии

| Материал | Где используется | Источник | Лицензия |
| --- | --- | --- | --- |
| Названия дебютов и ECO (`a.tsv`…`e.tsv`, 3865 строк) | таблица `openings`, название позиции над доской, проверка начала урока | [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings), копия в `data/chess-openings/` из `references/chess-openings` | CC0 1.0 (`data/chess-openings/COPYING.txt`) |
| Организация тренировки | идеи: урок как список веток с ходами и комментариями, слияние общих начал, проверка каждой линии через chess.js, режимы изучения и тренировки | [daxaur/tabia](https://github.com/daxaur/tabia), `references/tabia` | MIT. Код tabia не копировался, данные уроков написаны заново по-русски |
| Фигуры доски (`public/pieces/*.svg`, набор cburnett) | 2D-доска и иконка сайта | Colin M.L. Burnett, через lichess и `references/tabia/src/pieces/cburnett` | CC BY-SA 3.0 (а также GPLv2+ по выбору автора) |
| chess.js | легальность ходов, SAN, FEN | [jhlywa/chess.js](https://github.com/jhlywa/chess.js), npm | BSD-2-Clause |
| Stockfish 19 lite single (`public/engine/`) | «Доиграть с ботом» | [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js), npm `stockfish` | GPL-3.0. Исходники: github.com/official-stockfish/Stockfish и nmrugg/stockfish.js |
| three.js, RoomEnvironment | 3D-сцена главной | npm `three` | MIT |
| Inter, Cormorant Garamond | шрифты интерфейса и заголовков | npm `@fontsource-variable/*` | SIL OFL 1.1 |

Модель Staunton не скачивалась: в проекте ее не было. Король и конь построены в коде (`src/scene/HeroScene.ts`) из профилей точения и силуэта головы, текстура дерева рисуется на canvas. Статичные кадры `public/hero/*.jpg` сняты с этой же сцены скриптом `scripts/capture-hero.mjs`.

Ходы и пояснения уроков (`data/lessons/*.json`) написаны для проекта; главные линии сверены с общеизвестной теорией и проверены через chess.js.

При публикации: Stockfish распространяется по GPL-3.0, поэтому рядом с сайтом нужно указать лицензию и ссылку на исходники движка; для фигур cburnett нужна атрибуция CC BY-SA.
