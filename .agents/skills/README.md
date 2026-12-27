# Скиллы агента для этого проекта

Отобрано из файла «ТОП-50 скиллов для ИИ-агентов» под задачи проекта:
пиксельный город 1:1 на Three.js, ванильный JS без сборки, PWA, GitHub Pages,
проверка результата скриншотами в headless Chromium.

| Скилл | Откуда | Зачем здесь |
|---|---|---|
| `frontend-design` | anthropics/skills | HUD, панели, диалоги — внешний вид и типографика, чтобы интерфейс не выглядел шаблонным |
| `web-design-guidelines` | vercel-labs/agent-skills | Проверка UI по правилам веба: доступность, размеры касаний, контраст |
| `webapp-testing` | anthropics/skills | Playwright: открыть игру, нажать кнопки, снять скриншот, поймать ошибки консоли — наш основной способ проверки |
| `code-review` | mattpocock/skills | Ревью изменений перед публикацией: стандарты проекта и соответствие задаче |
| `diagnosing-bugs` | mattpocock/skills | Вода, мосты, маршруты, GPS — ошибки ищутся по шагам, с проверкой каждой догадки |
| `research` | mattpocock/skills | Прочитать код, данные и историю перед решением (какие клетки, какие поля в данных OSM) |
| `wayfinder` | mattpocock/skills | Большая работа (перенос функций из 3D-версии) делится на связанные задачи |
| `improve-codebase-architecture` | mattpocock/skills | Модули `world/*` растут — скилл показывает, что мешает их менять |
| `verification-before-completion` | obra/superpowers | Не говорить «готово», пока не прогнаны тесты и не снят скриншот |
| `ponytail` | dietrichgebert/ponytail | Самое маленькое изменение, которое решает задачу: без лишнего кода и зависимостей |
| `handoff` | mattpocock/skills | Сжатый отчёт в конце сессии: решения, состояние, что дальше (у нас есть `HANDOFF.md`) |
| `skill-creator` | anthropics/skills | Свои скиллы под проект: например, «собрать данные OSM» или «проверить мосты скриншотом» |

## Что не взяли и почему

- `vercel-react-best-practices`, `shadcn`, `supabase-postgres-best-practices` — нет React, нет базы.
- `tdd`, `test-driven-development` — в проекте нет тестового каркаса, проверка идёт через браузер (`webapp-testing`).
- `systematic-debugging` — дублирует `diagnosing-bugs`.
- `writing-plans`, `executing-plans`, `to-spec`, `to-tickets` — дублируют `wayfinder`; проект ведёт один человек без тикетов.
- `browser-use`, `agent-browser` — у агента уже есть встроенный браузер.
- `seo-audit`, `copywriting`, `brandkit` — не про игру.
- `pptx`, `docx`, `pdf`, `doc-coauthoring` — документы делаются в Markdown.
- `impeccable` — хорош, но тянет 2,4 МБ скриптов; визуальную полировку закрывают `frontend-design` и `web-design-guidelines`.
- `mcp-builder`, `web-artifacts-builder`, `prototype`, `brainstorming`, `grill-me` — разовые инструменты, не постоянные спутники проекта.

## Как пользоваться

Скиллы лежат в `.agents/skills/<имя>/SKILL.md` и подхватываются автоматически.
Вызвать нужный: `invoke_skill(name="webapp-testing")`.
