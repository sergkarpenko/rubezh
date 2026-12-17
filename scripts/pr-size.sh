#!/bin/sh
# scripts/pr-size.sh <base> <head> — розмір PR за ADR-0036/0061/0069 (ADR-0077, ADR-0312).
#
# Рахує рядки зміни коду (додані + видалені) у дифі <base>...<head> (від merge-base)
# і порівнює з лімітом 500. У підрахунок НЕ входять:
#   - документація: docs/**, *.md            (ADR-0036: docs — без обмежень)
#   - ассети: assets/** і будь-які бінарні   (ADR-0069: ліміти лише для коду)
#   - package-lock.json                      (генерований файл)
#   - тести: *.test.ts, e2e/**               (ADR-0312)
#   - словники перекладу: src/ui/i18n/**     (ADR-0312; сам src/ui/i18n.ts — код)
#   - перенесені й зсунуті рядки коду        (ADR-0312): блок, що зник в одному
#     місці коду й з'явився в іншому (git diff --color-moved=blocks, відступ не
#     важить), і зміни кількості пробілів (git diff -b). Перенесення шукається лише
#     між файлами, що рахуються: рядки з тесту чи словника, що стали кодом, — рахуються;
#     копії одного блоку понад перенесене (багато до одного) — теж рахуються.
# Плановане відхилення (ADR-0061): PR_SIZE_DEVIATION=true — перевищення не валить
# перевірку, лише друкується. У CI прапорець = мітка `size-deviation` на PR.
#
# Локально (прогноз дифа до пушу):  ./scripts/pr-size.sh origin/main HEAD
# Самоперевірка (ADR-0143; перший крок джоби pr-size):  sh scripts/pr-size.sh --self-test
#   — виписані випадки в тимчасовому репозиторії: код 0 — усі зійшлись, 1 — ні.
# Код виходу: 0 — у межах ліміту або відхилення заплановане; 1 — перевищення;
# 2 — неправильні аргументи або помилка git (немає ревізії чи спільного предка,
# ADR-0112): число не пораховано, «0 рядків» і [OK] не друкуються.

set -eu

# Самоперевірка (ADR-0143): кожен випадок — гілка work від main у тимчасовому
# репозиторії, запуск цього самого скрипта і звірка коду виходу та рядків виводу.
ST_FAILED=0
ST_COUNT=0

st_fail() {
    ST_FAILED=$((ST_FAILED + 1))
    echo "[FAIL] $1"
}

# st_case <назва> <код> <зміна на work> <запуск> [<рядок є у виводі>] [<рядка немає>]
st_case() {
    ST_COUNT=$((ST_COUNT + 1))
    git checkout -q -B work main
    git clean -qffdx
    eval "$3"
    git add -A
    git commit -q --allow-empty -m work
    rc=0
    out="$(eval "$4" 2>&1)" || rc=$?
    cd "$ST_REPO"
    if [ "$rc" -ne "$2" ]; then
        st_fail "$1: очікувався код $2, отримано $rc"
        printf '%s\n' "$out"
        return 0
    fi
    if [ -n "${5:-}" ] && ! printf '%s\n' "$out" | grep -q -F -e "$5"; then
        st_fail "$1: у виводі немає «$5»"
        printf '%s\n' "$out"
    fi
    if [ -n "${6:-}" ] && printf '%s\n' "$out" | grep -q -F -e "$6"; then
        st_fail "$1: у виводі є «$6»"
        printf '%s\n' "$out"
    fi
}

self_test() {
    script="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
    T="$(mktemp -d)"
    trap 'rm -rf "$T"' EXIT
    # оточення джоби (GITHUB_ACTIONS=true) і локальні змінні не мають впливати на випадки
    unset GITHUB_ACTIONS PR_SIZE_DEVIATION PR_SIZE_LIMIT
    ST_REPO="$T/r"
    mkdir "$ST_REPO"
    cd "$ST_REPO"
    git init -q .
    git checkout -q -b main
    git config user.email pr-size@example.invalid
    git config user.name pr-size
    git config commit.gpgsign false
    git config core.hooksPath /dev/null
    mkdir -p docs src assets
    echo base > docs/r.md
    echo base > README.md
    echo base > assets/a.png
    echo base > package-lock.json
    seq 10 > src/a.ts
    # блок для перенесень (ADR-0312): у git --color-moved=blocks — від 20 літер і цифр
    printf 'export function alpha(value: number): number {\n    const doubled = value * 2 + 1;\n    return doubled;\n}\n' > src/mv.ts
    cp src/mv.ts src/t.test.ts
    git add -A
    git commit -q -m base
    S='sh "$script"'

    # поза підрахунком — 0 рядків
    st_case 'порожній диф' 0 ':' "$S main work" 'поза підрахунком файлів: 0' '[FAIL]'
    st_case 'лише docs' 0 'echo x >> docs/r.md; echo x > docs/new.md; echo x > docs/x.py' "$S main work" \
        'Разом у підрахунку: 0 рядків (ліміт 500); поза підрахунком файлів: 3'
    st_case '*.md поза docs' 0 'echo x >> README.md; echo x > src/notes.md' "$S main work" \
        'Разом у підрахунку: 0 рядків (ліміт 500); поза підрахунком файлів: 2'
    st_case 'ассет, бінарний, lockfile' 0 \
        'echo x >> assets/a.png; printf "\000\001" > src/b.bin; echo x >> package-lock.json' "$S main work" \
        'Разом у підрахунку: 0 рядків (ліміт 500); поза підрахунком файлів: 3'
    st_case 'assets не в корені' 0 'mkdir -p src/assets; echo x > src/assets/x.ts' "$S main work" \
        '      1  src/assets/x.ts'
    st_case 'тека, схожа на docs' 0 'mkdir docs-extra; echo x > docs-extra/a.ts' "$S main work" \
        'Разом у підрахунку: 1 рядків'

    # код — додані + видалені
    st_case 'код: додані + видалені' 0 'sed -i.bak 1s/1/один/ src/a.ts; rm src/a.ts.bak; echo x >> src/a.ts' \
        "$S main work" '      3  src/a.ts'
    st_case 'шлях не ASCII' 0 'echo x > src/звіт.ts' "$S main work" '      1  src/звіт.ts'
    st_case 'запуск із підтеки' 0 'echo x >> src/a.ts' "(cd docs && $S main work)" '      1  src/a.ts'
    st_case 'диф від merge-base' 0 \
        'git checkout -q -B side main; seq 20 > src/m.ts; git add -A; git commit -q -m side; git checkout -q work; echo x >> docs/r.md' \
        "$S side work" 'Разом у підрахунку: 0 рядків'

    # тести, словники, перенесені й зсунуті рядки (ADR-0312)
    st_case 'тести й e2e' 0 'mkdir -p e2e src/ui; echo x > src/n.test.ts; echo x >> src/t.test.ts; echo x > e2e/s.ts' \
        "$S main work" 'Разом у підрахунку: 0 рядків (ліміт 500); поза підрахунком файлів: 3'
    st_case 'словники — поза, i18n.ts — код' 0 'mkdir -p src/ui/i18n/uk; echo x > src/ui/i18n/uk/a.ts; echo x > src/ui/i18n.ts' \
        "$S main work" 'Разом у підрахунку: 1 рядків (ліміт 500); поза підрахунком файлів: 1'
    st_case 'файл зі «test» у назві — код' 0 'echo x > src/test.ts; echo x > src/a.tests.ts' "$S main work" \
        'Разом у підрахунку: 2 рядків'
    st_case 'перенесення в інший файл' 0 'git mv src/mv.ts src/moved.ts' "$S main work" \
        'Разом у підрахунку: 0 рядків (ліміт 500); поза підрахунком файлів: 0 (docs, *.md, assets, тести, словники, бінарні, lockfile); перенесених і зсунутих рядків коду не враховано: 8'
    st_case 'перенесення з відступом' 0 \
        '{ echo "if (on) {"; sed "s/^/    /" src/mv.ts; echo "}"; } > src/b.ts; rm src/mv.ts' "$S main work" \
        'Разом у підрахунку: 2 рядків (ліміт 500); поза підрахунком файлів: 0 (docs, *.md, assets, тести, словники, бінарні, lockfile); перенесених і зсунутих рядків коду не враховано: 8'
    st_case 'лише пробіли' 0 "sed -i.bak 's/value \\* 2/value  *  2/' src/mv.ts; rm src/mv.ts.bak" "$S main work" \
        'Разом у підрахунку: 0 рядків (ліміт 500); поза підрахунком файлів: 0 (docs, *.md, assets, тести, словники, бінарні, lockfile); перенесених і зсунутих рядків коду не враховано: 2'
    st_case 'з тесту в код — рахується' 0 'cp src/t.test.ts src/c.ts; : > src/t.test.ts' "$S main work" \
        'Разом у підрахунку: 4 рядків (ліміт 500); поза підрахунком файлів: 1'
    st_case 'видалений файл коду' 0 'git rm -q src/mv.ts' "$S main work" '      4  src/mv.ts'
    st_case 'шлях із пробілом' 0 'echo x > "src/a b.ts"' "$S main work" '      1  src/a b.ts'
    st_case 'перенесення з підтеки' 0 'git mv src/mv.ts src/moved.ts; echo x >> src/a.ts' "(cd docs && $S main work)" \
        'Разом у підрахунку: 1 рядків (ліміт 500); поза підрахунком файлів: 0 (docs, *.md, assets, тести, словники, бінарні, lockfile); перенесених і зсунутих рядків коду не враховано: 8'
    st_case 'пробіл у тексті — зміна' 0 "sed -i.bak 's/value \* 2 + 1/value*2+1/' src/mv.ts; rm src/mv.ts.bak" \
        "$S main work" 'Разом у підрахунку: 2 рядків'
    st_case 'шлях у лапках' 0 "echo x > 'src/a\"b.ts'" "$S main work" 'Разом у підрахунку: 1 рядків'
    st_case 'файл docs у корені — код' 0 'rm -rf docs; echo x > docs' "$S main work" 'Разом у підрахунку: 1 рядків'
    st_case 'копії перенесеного блоку' 0 'mv src/mv.ts src/m1.ts; cp src/m1.ts src/m2.ts; cp src/m1.ts src/m3.ts' "$S main work" \
        'Разом у підрахунку: 8 рядків'
    st_case 'новий код понад ліміт з перенесенням' 1 'git mv src/mv.ts src/moved.ts; seq 6 > src/b.ts' \
        "PR_SIZE_LIMIT=5 $S main work" '[FAIL] PR перевищує ліміт ADR-0036: 6 рядків коду' '[OK]'

    # ліміт і відхилення
    st_case 'ліміт 500 — рівно' 0 'seq 500 > src/big.ts' "$S main work" '[OK] У межах ліміту'
    st_case 'ліміт 500 + 1' 1 'seq 501 > src/big.ts' "$S main work" \
        '[FAIL] PR перевищує ліміт ADR-0036: 501 рядків коду (ліміт 500, перевищення 1)' '[OK]'
    st_case 'PR_SIZE_LIMIT — рівно' 0 'seq 5 > src/b.ts' "PR_SIZE_LIMIT=5 $S main work" '[OK] У межах ліміту'
    st_case 'PR_SIZE_LIMIT + 1' 1 'seq 6 > src/b.ts' "PR_SIZE_LIMIT=5 $S main work" '[FAIL] PR перевищує' '[OK]'
    st_case 'мітка size-deviation' 0 'seq 6 > src/b.ts' "PR_SIZE_LIMIT=5 PR_SIZE_DEVIATION=true $S main work" \
        '[OK] Перевищення на 1 рядків — плановане відхилення'
    st_case 'без мітки (false)' 1 'seq 6 > src/b.ts' "PR_SIZE_LIMIT=5 PR_SIZE_DEVIATION=false $S main work" \
        '[FAIL] PR перевищує'
    st_case 'перевищення в CI' 1 'seq 6 > src/b.ts' "PR_SIZE_LIMIT=5 GITHUB_ACTIONS=true $S main work" \
        '::error::PR перевищує' '[OK]'

    # помилки — код 2, без «0 рядків» і [OK] (ADR-0112)
    st_case 'немає ревізії head' 2 ':' "$S main no-such-rev" '[FAIL] Ревізії no-such-rev немає' '[OK]'
    st_case 'немає ревізії base' 2 ':' "$S no-such-rev work" '[FAIL] Ревізії no-such-rev немає' 'Разом у підрахунку'
    st_case 'помилка git у CI' 2 ':' "GITHUB_ACTIONS=true $S no-such-rev work" '::error::Ревізії no-such-rev' '[FAIL]'
    st_case 'немає спільного предка' 2 \
        'git checkout -q --orphan lone; git rm -rqf .; echo x > o.ts; git add o.ts; git commit -q -m lone; git checkout -q work' \
        "$S lone work" 'немає спільного предка' '[OK]'
    # git diff падає після перевірок ревізій: blob гілки work зіпсовано (видалено об'єкт)
    st_case 'помилка git diff' 2 'echo pr-size-self-test > src/c.ts' \
        "rm -f .git/objects/\$(git rev-parse work:src/c.ts | sed 's#^..#&/#') && $S main work" \
        'git diff main...work завершився з помилкою' 'Разом у підрахунку'
    st_case 'один аргумент' 2 ':' "$S main" 'Використання' 'Разом у підрахунку'
    st_case 'три аргументи' 2 ':' "$S main work extra" 'Використання'

    cd /
    if [ "$ST_FAILED" -ne 0 ]; then
        echo "[FAIL] Самоперевірка pr-size.sh: $ST_FAILED з $ST_COUNT"
        return 1
    fi
    echo "[OK] Самоперевірка pr-size.sh: $ST_COUNT випадків"
}

if [ "$#" -eq 1 ] && [ "$1" = "--self-test" ]; then
    self_test
    exit 0
fi

if [ "$#" -ne 2 ]; then
    echo "Використання: $0 <base> <head> | --self-test" >&2
    exit 2
fi

BASE="$1"
HEAD="$2"
LIMIT="${PR_SIZE_LIMIT:-500}"
DEVIATION="${PR_SIZE_DEVIATION:-false}"

# Помилка git — код 2 з поясненням (ADR-0112). Без цього збій git у конвеєрі
# «git diff | awk» губився: awk бачив порожній вхід, скрипт друкував «0 рядків» і [OK].
fail_git() {
    if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
        echo "::error::$1"
    else
        echo "[FAIL] $1"
    fi
    exit 2
}

if ! git rev-parse --verify --quiet "$BASE^{commit}" >/dev/null; then
    fail_git "Ревізії $BASE немає в клоні — розмір не пораховано. Мілкий клон: git fetch --depth=50 origin main (мілка сама гілка — ще git fetch --deepen=50)."
fi
if ! git rev-parse --verify --quiet "$HEAD^{commit}" >/dev/null; then
    fail_git "Ревізії $HEAD немає в клоні — розмір не пораховано."
fi
if ! git merge-base "$BASE" "$HEAD" >/dev/null 2>&1; then
    fail_git "У $BASE і $HEAD немає спільного предка — розмір не пораховано. Мілкий клон: git fetch --depth=50 origin main (мілка сама гілка — ще git fetch --deepen=50)."
fi

# Диф — окремим кроком: код виходу присвоєння = код git, set -e його не губить.
# --no-renames: перейменований файл — видалений + новий; його рядки знайде пошук
# перенесень нижче. Опції, що їх може змінити конфіг git, задано явно; зовнішній
# диф (GIT_EXTERNAL_DIFF чи diff.external у конфігу) вимикає --color-moved навіть із
# --no-ext-diff — тоді перенесення рахується повністю (помилка в безпечний бік).
unset GIT_EXTERNAL_DIFF
if ! NUMSTAT="$(git -c core.quotepath=off diff --no-ext-diff --no-renames --no-relative \
    --numstat "$BASE...$HEAD")"; then
    fail_git "git diff $BASE...$HEAD завершився з помилкою — розмір не пораховано."
fi

# Рядки коду без перенесених і зсунутих (ADR-0312): кольоровий диф із позначкою
# перенесень, у кожного виду рядка — свій колір: червоний (31) і зелений (32) —
# справжні зміни, синій (34) і блакитний (36) — перенесені блоки; зміну кількості
# пробілів (-b, не всіх пробілів: «a b» → «ab» у тексті — зміна) диф прибирає зовсім. Шляхи поза підрахунком виключено pathspec, щоб
# перенесенням не вважалось те, що прийшло з тестів, словників чи документів;
# що виключення збігаються з правилами awk нижче, звіряє самоперевірка.
if ! PATCH="$(git -c core.quotepath=off \
    -c color.diff.old=red -c color.diff.new=green \
    -c color.diff.oldMoved=blue -c color.diff.newMoved=cyan \
    -c color.diff.oldMovedAlternative=blue -c color.diff.newMovedAlternative=cyan \
    -c color.diff.meta=normal -c color.diff.frag=normal -c color.diff.context=normal \
    -c color.diff.func=normal -c color.diff.commit=normal \
    diff --no-ext-diff --no-renames --no-relative --src-prefix=a/ --dst-prefix=b/ \
    --color=always --color-moved=blocks --color-moved-ws=allow-indentation-change \
    --ws-error-highlight=none --ignore-space-change --ignore-space-at-eol "$BASE...$HEAD" -- ':(top)' \
    ':(top,exclude,glob)docs/**' ':(top,exclude,glob)assets/**' ':(top,exclude,glob)e2e/**' \
    ':(top,exclude,glob)src/ui/i18n/**' \
    ':(top,exclude)package-lock.json' ':(top,exclude,glob)**/*.md' ':(top,exclude,glob)**/*.test.ts')"; then
    fail_git "git diff $BASE...$HEAD завершився з помилкою — розмір не пораховано."
fi

COUNTS="$(mktemp)"
trap 'rm -f "$COUNTS"' EXIT
# Шлях файла — з рядків «--- a/…» і «+++ b/…» (заголовки без кольору; рядки
# вмісту завжди з кольором), без хвоста «ESC[m» і табуляції після шляху з пробілом.
printf '%s\n' "$PATCH" | awk -v esc="$(printf '\033')" '
    function strip(p,   i) {
        i = index(p, esc); if (i) p = substr(p, 1, i - 1)
        sub(/\t$/, "", p)
        return p
    }
    /^--- / { minus = strip(substr($0, 7)); next }
    /^\+\+\+ / {
        file = ($0 ~ /^\+\+\+ b\//) ? strip(substr($0, 7)) : minus
        next
    }
    {
        head = substr($0, 1, 6)
        if (head == esc "[31m-" || head == esc "[32m+") n[file]++
        else if (head == esc "[34m-") old_moved++
        else if (head == esc "[36m+") new_moved++
    }
    # перший рядок — порожній шлях: без нього за порожнього файла умова FNR == NR
    # нижче відібрала б і рядки numstat
    # «перенесень» без пари (копії одного блоку, багато до одного) — рахуються
    END {
        printf "\t0\n"
        d = new_moved - old_moved; if (d < 0) d = -d
        printf "\t%d\n", d
        for (f in n) printf "%s\t%d\n", f, n[f]
    }
' > "$COUNTS"

REPORT="$(printf '%s\n' "$NUMSTAT" | awk -F'\t' '
    FNR == NR {                                                 # рядки без перенесених
        if ($1 == "") { unpaired = $2 + 0 } else counted[$1] = $2
        next
    }
        NF < 3 { next }                                         # порожній диф
    {
        path = $3
        if ($1 == "-") { skipped++; next }                      # бінарний файл
        if (path ~ /^docs\// || path ~ /\.md$/) { skipped++; next }
        if (path ~ /^assets\//) { skipped++; next }
        if (path == "package-lock.json") { skipped++; next }
        if (path ~ /\.test\.ts$/ || path ~ /^e2e\//) { skipped++; next }
        if (path ~ /^src\/ui\/i18n\//) { skipped++; next }
        raw = $1 + $2
        # шлях у лапках (з «"», «\\», табуляцією) кольоровий диф пише інакше — рахувати весь
        if (path ~ /^"/) lines = raw
        else lines = (path in counted) ? counted[path] + 0 : 0
        if (lines > raw) lines = raw                            # диф -b інколи довший
        total += lines
        moved += raw - lines
        if (lines > 0) printf "  %5d  %s\n", lines, path
    }
    END {
        if (unpaired > 0) {
            total += unpaired; moved -= unpaired
            printf "  %5d  (копії перенесених блоків без пари)\n", unpaired
        }
        printf "TOTAL %d\n", total + 0
        printf "SKIPPED %d\n", skipped + 0
        printf "MOVED %d\n", moved + 0
    }
' "$COUNTS" -)"

TOTAL="$(printf '%s\n' "$REPORT" | awk '$1 == "TOTAL" { print $2 }')"
SKIPPED="$(printf '%s\n' "$REPORT" | awk '$1 == "SKIPPED" { print $2 }')"
MOVED="$(printf '%s\n' "$REPORT" | awk '$1 == "MOVED" { print $2 }')"

echo "Розмір PR (ADR-0036/0061/0069/0077/0312): $BASE...$HEAD"
printf '%s\n' "$REPORT" | grep -v -E '^(TOTAL|SKIPPED|MOVED) ' || true
echo "Разом у підрахунку: $TOTAL рядків (ліміт $LIMIT); поза підрахунком файлів: $SKIPPED (docs, *.md, assets, тести, словники, бінарні, lockfile); перенесених і зсунутих рядків коду не враховано: $MOVED"

if [ "$TOTAL" -le "$LIMIT" ]; then
    echo "[OK] У межах ліміту"
    exit 0
fi

EXCESS=$((TOTAL - LIMIT))
if [ "$DEVIATION" = "true" ]; then
    echo "[OK] Перевищення на $EXCESS рядків — плановане відхилення (ADR-0061, мітка size-deviation)"
    exit 0
fi

MSG="PR перевищує ліміт ADR-0036: $TOTAL рядків коду (ліміт $LIMIT, перевищення $EXCESS). Розбийте на серію PR або зафіксуйте плановане відхилення у кроці плану і поставте мітку size-deviation (ADR-0061)."
if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
    echo "::error::$MSG"
else
    echo "[FAIL] $MSG"
fi
exit 1
