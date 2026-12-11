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
3. **Проверить**: какой репозиторий сейчас считается основным, GitLab или GitHub. Релизные скрипты публикуют в обе стороны (`publish-gitlab-release.mjs`, `publish-standalone-remote.mjs`, workflow `release.yml` на GitHub). Переименование на GitHub не должно разойтись с GitLab: договоритесь, куда идёт релиз alpha.51.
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
