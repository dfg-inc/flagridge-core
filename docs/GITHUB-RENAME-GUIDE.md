# Переименование репозиториев на GitHub: praxis-* → flagridge-*

Для владельца организации на GitHub. Здесь шаги, порядок, проверки и откат. Составлено по коду репозиториев на 2026-12-11. Чего я не мог увидеть (текущее состояние GitHub, права, настройки), помечено «проверить».

## Зачем

- В коде и CI уже прописаны новые адреса `dfg-inc/flagridge-*`: `.github/workflows/ci.yml` в architect и developer делает `checkout` репозиториев `dfg-inc/flagridge-ba`, `-developer`, `-architect`; `release.yml` в core указывает `https://github.com/dfg-inc/flagridge-core`; в `package.json` и `README.md` каждого репозитория и в `pack-claude-plugins.mjs` стоят те же адреса.
- Пока репозитории на GitHub называются `praxis-*`, эти шаги CI не находят репозиторий, а ссылки в README ведут на редирект.
- В заметках alpha.50 сказано: «публичные репозитории на GitHub переименовываются отдельно; до этого старые адреса `praxis-*` остаются рабочими».

## Что переименовывать

Имя организации в коде: `dfg-inc`. **Проверить**, что публичная организация действительно `dfg-inc` и какие из репозиториев там есть.

| Старое имя (проверить) | Новое имя | Обязательно |
|---|---|---|
| praxis-core | flagridge-core | да |
| praxis-runtime | flagridge-runtime | да |
| praxis-ba | flagridge-ba | да |
| praxis-architect | flagridge-architect | да |
| praxis-developer | flagridge-developer | да |
| praxis-quality | flagridge-quality | да |
| praxis-marketplace | flagridge-marketplace | да (по этому адресу ставят плагины) |
| praxis-docs | flagridge-docs | если репозиторий публичный |
| praxis-content-core, praxis-simpleone-runtime | flagridge-content-core, flagridge-simpleone-runtime | только если они есть на GitHub |

Источник правды по именам: так же называются локальные папки и GitLab-репозитории `https://gl.jetru.by/engineering/ai-tooling/flagridgemarketplace/<имя>`.

## Перед началом

1. Нужны права **Owner** организации или **Admin** на каждый репозиторий.
2. Запишите текущее состояние: список репозиториев, их видимость, ветки по умолчанию, защищённые ветки, секреты Actions, вебхуки, deploy keys, Pages. После переименования всё это сохраняется, но запись нужна для сверки.
3. **Решено (2026-12-11): основной репозиторий GitLab, GitHub дубликат.** Поэтому GitHub нужно только переименовать и потом держать в зеркале GitLab (раздел «Зеркало» ниже). Релизы публикуются из GitLab CI (`publish_release`).
4. Не создавайте новые репозитории с именами `praxis-*` после переименования: GitHub тогда сломает автоматический редирект старого адреса.
5. Закройте или предупредите об открытых pull request и работающих workflow. Они не теряются, но URL в них поменяется.

## Порядок действий

Переименовывайте в таком порядке, потому что CI одних репозиториев делает checkout других:

1. `praxis-ba` → `flagridge-ba`, `praxis-developer` → `flagridge-developer`, `praxis-architect` → `flagridge-architect` (на них ссылаются CI соседей).
2. `praxis-quality` → `flagridge-quality`.
3. `praxis-core` → `flagridge-core`, затем `praxis-runtime` → `flagridge-runtime`.
4. `praxis-marketplace` → `flagridge-marketplace` (в последнюю очередь: это публичная точка установки).
5. `praxis-docs` → `flagridge-docs`, остальные при необходимости.

Для каждого репозитория: GitHub → репозиторий → **Settings → General → Repository name** → ввести новое имя → **Rename**.

## После каждого переименования

1. Обновите локальные remote у всех, кто работает с GitHub-копией: `git remote set-url <имя-remote> https://github.com/dfg-inc/flagridge-<имя>.git`. (Мои локальные `origin` указывают на GitLab; GitHub-remote, если он есть, настроен у вас отдельно, **проверить**.)
2. Проверьте, что адрес отвечает: `git ls-remote https://github.com/dfg-inc/flagridge-<имя>.git` должен вернуть ветки и теги. Старый адрес `…/praxis-<имя>.git` должен редиректить.
3. Проверьте, что остались на месте: секреты и переменные Actions, защита веток, вебхуки, deploy keys, GitHub Pages (если docs публикуются через Pages, URL сайта изменится, **проверить**), Releases и теги.
4. Запустите CI в репозиториях architect и developer (они проверяют соседей по новым именам): `Actions → CI → Run workflow` или пустой коммит в ветку.

## Что обновить в самом коде после переименования

Большая часть уже указывает на новые адреса. Проверьте остатки поиском по всем репозиториям: `grep -rIn "praxis" --exclude-dir=node_modules --exclude-dir=dist .` и поправьте найденное в README, `package.json` (`repository`, `homepage`, `bugs`), `marketplace.json` и документации. По моей проверке в скиллах четырёх ролей упоминаний `praxis` нет.

## Быстрый способ: готовые команды (GitHub CLI)

Нужен установленный `gh` и вход: `gh auth login` (владелец организации). Сначала только чтение:

```bash
gh repo list dfg-inc --limit 50 --json name,visibility,isArchived,pushedAt
```

Сверьте имена со столбцом «Старое имя» выше, затем переименуйте в указанном порядке (подставьте реальные старые имена):

```bash
for pair in praxis-ba:flagridge-ba praxis-developer:flagridge-developer praxis-architect:flagridge-architect \
            praxis-quality:flagridge-quality praxis-core:flagridge-core praxis-runtime:flagridge-runtime \
            praxis-marketplace:flagridge-marketplace praxis-docs:flagridge-docs; do
  old=${pair%%:*}; new=${pair##*:}
  gh repo rename "$new" --repo "dfg-inc/$old" --yes
done
```

Переименование обратимо тем же способом. Не удаляйте и не пересоздавайте репозитории: так пропадут редиректы, звёзды и Releases.

## Зеркало GitLab → GitHub

Раз основной GitLab, GitHub должен получать из него и ветки, и теги, иначе он снова разойдётся:

1. Сначала выполните переименование (выше), и только потом настраивайте зеркало.
2. В GitLab: проект → **Settings → Repository → Mirroring repositories** → адрес `https://github.com/dfg-inc/flagridge-<имя>.git`, направление **Push**, отметьте зеркалирование всех веток и тегов. Для доступа нужен токен GitHub с правом записи в репозиторий (создайте его сами, в чат не присылайте).
3. Решите, нужны ли на GitHub собственные релизы. В репозиториях есть `.github/workflows/release.yml`, который срабатывает на тег `v*`: при зеркалировании тегов он запустится и создаст GitHub Release. Если релизы должны быть только в GitLab, отключите эти workflow на GitHub или уберите триггер.
4. Защитите ветку по умолчанию на GitHub от прямых пушей: пишет туда только зеркало.

## Что ещё называет продукт Praxis (проверено 2026-12-11)

- **Профиль организации** `dfg-inc/.github`: `README.md` и `profile/README.md` (название «Praxis», баннер «Praxis by DFG», таблица репозиториев `praxis-*`, сайт `praxis.dfuture.co`). Обновить после переименования; решить, меняется ли публичный бренд целиком.
- **Приватный репозиторий `praxis-website`** (в локальных папках его нет; у него 4 секрета Actions и 1 открытая issue): переименовать вместе с остальными, если бренд меняется.
- **Права.** Переименование требует роли Admin на репозитории или Owner организации. На 2026-12-11 у `andreymarchenko-design` роль member и maintainer через команду, этого недостаточно.

## Маркетплейс и пользователи

- Пользователи подключают маркетплейс по git URL. Старый URL будет работать через редирект, но в анонсе нужно дать новый адрес и сказать обновиться: `claude plugin marketplace update flagridge`.
- Если адрес маркетплейса поменялся, у пользователей, добавивших его по старому URL, обновление может продолжить идти по редиректу. Надёжнее добавить заново по новому адресу: `claude plugin marketplace add https://github.com/dfg-inc/flagridge-marketplace.git` (или GitLab-адрес, если основной он, см. «Перед началом», п. 3).
- Скачивание релизов (`flagridge-runtime.mcpb`, архивы ролей) с `…/releases` также переедет на новые адреса.

## Проверка, что всё в порядке

- [ ] Все репозитории открываются по новым адресам, старые редиректят.
- [ ] `git clone` по новому адресу проходит.
- [ ] CI зелёный в architect и developer (checkout соседей по новым именам).
- [ ] Для core можно проверить release workflow без публикации: `workflow_dispatch` по существующему тегу (по описанию в `release-process.md`, **проверить** на практике).
- [ ] `claude plugin marketplace add <новый URL>` и установка плагина работают.
- [ ] В README, `package.json`, `marketplace.json` нет `praxis`.

## Если что-то пошло не так

GitHub позволяет переименовать репозиторий обратно тем же путём (Settings → General → Repository name). Редирект с прежнего имени восстанавливается автоматически, пока новое имя не занято. Секреты и история при переименовании не затрагиваются.
