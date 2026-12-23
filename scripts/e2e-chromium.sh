#!/bin/sh
# scripts/e2e-chromium.sh — Chromium і запасні шрифти для джоб e2e (ADR-0342, #1200).
#
# Замість `npx playwright install --with-deps chromium`: той щоразу качав 22 МБ пакунків apt
# з дзеркала azure.archive.ubuntu.com і в 2 % джоб висів 1–20 хв. Тут браузер і шрифти окремо:
#   1) браузер — `npx playwright install chromium` (CDN Playwright);
#   2) шрифти — пакунки .deb з теки кешу ($E2E_FONTS_DIR; у CI її наповнює джоба main), без мережі;
#   3) чого в кеші немає — apt з межею часу й повторами, з другої спроби без дзеркала azure;
#      завантажене лягає в теку кешу. Межа часу — лише на завантаження: dpkg не переривається.
# Шрифти — ті самі дев'ять пакунків, що ставив `--with-deps` (ними малюються «⌖», «⌗», «⧗», «＋»
# у гейтах ширини й висоти — ADR-0341 п. 3). Якщо Playwright просить ще якийсь шрифт або образу
# раннера бракує бібліотеки браузера — помилка чи старий шлях `install-deps`, а не тихий пропуск.
#
#   e2e-chromium.sh             — браузер і шрифти (джоба e2e-shard)
#   e2e-chromium.sh --fonts     — лише шрифти (наповнення кешу на main)
#   e2e-chromium.sh --self-test — перевірка скрипта на заглушках apt, dpkg і npx
#
# Код виходу: 0 — усе стоїть; 1 — не вдалося (червона джоба).

set -eu

FONTS='fonts-freefont-ttf fonts-ipafont-gothic fonts-tlwg-loma-otf fonts-unifont fonts-wqy-zenhei xfonts-cyrillic xfonts-encodings xfonts-scalable xfonts-utils'
DIR="${E2E_FONTS_DIR:-$HOME/.cache/e2e-fonts}"
MIRRORS="${E2E_APT_MIRRORS:-/etc/apt/apt-mirrors.txt}"
APT_LIMIT="${E2E_APT_LIMIT:-60}"
BROWSER_LIMIT="${E2E_BROWSER_LIMIT:-180}"

fail() {
    echo "::error::$1" >&2
    return 1
}

root() {
    if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi
}

# Пакунки з аргументів, яких немає в системі.
missing() {
    for p in "$@"; do
        [ "$(dpkg-query -W -f '${Status}' "$p" 2> /dev/null || true)" = 'install ok installed' ] || echo "$p"
    done
}

missing_fonts() {
    # shellcheck disable=SC2086
    missing $FONTS
}

# Пакунки з теки кешу. Невдача (биті файли, інший випуск Ubuntu) — не помилка: далі apt.
from_cache() {
    ls "$DIR"/*.deb > /dev/null 2>&1 || return 0
    root dpkg -i "$DIR"/*.deb || echo 'Шрифти з кешу не стали — ставлю через apt'
}

# Без дзеркала azure, якщо в переліку є інше.
drop_azure() {
    [ -f "$MIRRORS" ] || return 0
    grep -v 'azure\.' "$MIRRORS" | grep -q '[^[:space:]]' || return 0
    root sed -i '/azure\./d' "$MIRRORS"
}

# Завантаження з межею часу; apt продовжує недокачане з попередньої спроби.
download() {
    root timeout -k 10 "$APT_LIMIT" apt-get update || echo 'apt-get update не вклався в межу часу'
    # shellcheck disable=SC2046
    root timeout -k 10 "$APT_LIMIT" apt-get install -y --no-install-recommends --download-only \
        -o "Dir::Cache::archives=$DIR" $(missing_fonts)
}

from_apt() {
    if ls "$DIR"/*.deb > /dev/null 2>&1; then
        echo '::warning::Кеш шрифтів e2e не підійшов — качаю через apt; змініть ключ кешу в ci.yml і main-test.yml (ADR-0342)'
    fi
    # кеш, що не підійшов, не лишати: інакше він збережеться разом із новими пакунками
    rm -rf "$DIR"
    mkdir -p "$DIR/partial"
    for n in 1 2 3; do
        [ "$n" = 1 ] || drop_azure
        if download; then
            # shellcheck disable=SC2046
            root apt-get install -o DPkg::Lock::Timeout=60 -y --no-install-recommends -o "Dir::Cache::archives=$DIR" $(missing_fonts) || return 1
            root rm -rf "$DIR/partial" "$DIR/lock"
            return 0
        fi
        echo "Шрифти: спроба $n не вдалася"
    done
    return 1
}

fonts() {
    [ -z "$(missing_fonts)" ] || from_cache
    [ -z "$(missing_fonts)" ] || from_apt || fail 'Шрифти e2e не завантажились за три спроби (ADR-0342)' || return 1
    left="$(missing_fonts)"
    [ -z "$left" ] || fail "Шрифти e2e не стоять: $(printf %s "$left" | tr "\n" " ") (ADR-0342)" || return 1
    echo 'Шрифти e2e на місці'
}

browser() {
    for n in 1 2 3; do
        timeout -k 10 "$BROWSER_LIMIT" npx playwright install chromium && return 0
        echo "Chromium: спроба $n не вдалася"
    done
    fail 'Chromium не завантажився за три спроби (ADR-0342)'
}

# Шрифти, яких просить Playwright, а в системі їх немає: перелік $FONTS відстав від нього.
# dry-run називає й пакунки, для яких є лише новіша версія, — встановлені відсіває missing.
extra_fonts() {
    said="$(npx playwright install-deps --dry-run chromium 2>&1 || true)"
    case "$said" in
    *'All system dependencies are installed'* | *'Missing system dependencies'*) ;;
    *) fail "Playwright не назвав своїх пакунків (ADR-0342): $said" || return 1 ;;
    esac
    asked="$(printf '%s\n' "$said" | grep -oE '(^|[^a-z0-9-])x?fonts-[a-z0-9-]+' | sed 's/^[^a-z]*//' | sort -u || true)"
    # shellcheck disable=SC2086
    missing $asked
}

# Бібліотеки, яких бракує браузеру (образ раннера має всі): тоді — старий шлях Playwright.
libraries() {
    lost="$(find "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" -type f \
        \( -name chrome -o -name chrome-headless-shell -o -name headless_shell \) -exec ldd {} \; | grep 'not found' || true)"
    [ -z "$lost" ] || {
        echo "Бракує бібліотек браузера: $lost"
        npx playwright install-deps chromium
    }
}

all() {
    browser || return 1
    fonts || return 1
    extra="$(extra_fonts)" || return 1
    [ -z "$extra" ] || fail "Playwright просить шрифти поза переліком скрипта: $(printf %s "$extra" | tr "\n" " ") (ADR-0342)" || return 1
    libraries
}

# ---- самоперевірка -------------------------------------------------------

self_test() {
    self="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    FAILED=0
    mkdir "$tmp/bin"
    # Заглушки: стан — файли в $S. $S/installed — пакунки в системі; $S/calls — виклики;
    # $S/slow — скільки ще завантажень apt «висить»; $S/bad — кеш не ставиться; $S/lost — пакунок, який apt
    # «поставив», а його немає; $S/nocdn — браузер не качається; $S/limits — межі часу в порядку викликів.
    # «Зависання» без timeout пише в calls «forever»: зняту межу часу видно.
    cat > "$tmp/bin/stub" << 'STUB'
#!/bin/sh
cmd="$(basename "$0")"
case "$cmd" in
id) echo 0 ;;
timeout)
    echo "$3" >> "$S/limits"
    shift 3
    LIMITED=1 exec "$@" ;;
dpkg-query)
    for p in "$@"; do :; done
    grep -qx "$p" "$S/installed" && echo 'install ok installed' ;;
dpkg)
    echo dpkg >> "$S/calls"
    [ ! -e "$S/bad" ] || exit 1
    shift
    for f in "$@"; do basename "$f" .deb >> "$S/installed"; done ;;
apt-get)
    [ "$1" = install ] || { echo update >> "$S/calls" && exit 0; }
    dir='' pk='' only=''
    for a in "$@"; do
        case "$a" in
        Dir::Cache::archives=*) dir="${a#*=}" ;;
        --download-only) only=1 ;;
        fonts-* | xfonts-*) pk="$pk $a" ;;
        esac
    done
    if [ -n "$only" ]; then
        slow="$(cat "$S/slow")"
        if [ "$slow" -gt 0 ]; then
            echo $((slow - 1)) > "$S/slow"
            if [ -n "${LIMITED:-}" ]; then echo hang; else echo forever; fi >> "$S/calls"
            exit 124
        fi
        echo download >> "$S/calls"
        for p in $pk; do echo deb > "$dir/$p.deb"; done
    else
        echo install >> "$S/calls"
        for p in $pk; do [ ! -e "$dir/$p.deb" ] || [ "$p" = "$(cat "$S/lost")" ] || echo "$p" >> "$S/installed"; done
    fi ;;
npx)
    case "$*" in
    *--dry-run*) cat "$S/dry" ;;
    *)
        echo "$2 $3" >> "$S/calls"
        [ "$2" != install ] || [ ! -e "$S/nocdn" ] || exit 1 ;;
    esac ;;
ldd) cat "$S/ldd" ;;
esac
STUB
    chmod +x "$tmp/bin/stub"
    for c in id timeout dpkg-query dpkg apt-get npx ldd; do ln -s stub "$tmp/bin/$c"; done

    # case_ <назва> <код> <виклики через пробіл> <режим> <підготовка>
    case_() {
        rm -rf "$tmp/s" && mkdir -p "$tmp/s/fonts" "$tmp/s/pw"
        S="$tmp/s"
        export S
        : > "$S/installed" && : > "$S/calls" && : > "$S/ldd" && : > "$S/lost" && : > "$S/limits" && echo 0 > "$S/slow"
        echo 'All system dependencies are installed.' > "$S/dry"
        echo x > "$S/pw/chrome"
        printf 'http://azure.archive.ubuntu.com/ubuntu/\tpriority:1\nhttps://archive.ubuntu.com/ubuntu/\tpriority:2\n' > "$S/mirrors"
        eval "$5"
        code=0
        # shellcheck disable=SC2086
        env -u E2E_APT_LIMIT -u E2E_BROWSER_LIMIT PATH="$tmp/bin:$PATH" E2E_FONTS_DIR="$S/fonts" E2E_APT_MIRRORS="$S/mirrors" PLAYWRIGHT_BROWSERS_PATH="$S/pw" \
            sh "$self" $4 > "$S/out" 2>&1 || code=$?
        got="$(tr '\n' ' ' < "$S/calls" | sed 's/ $//')"
        if [ "$code" = "$2" ] && [ "$got" = "$3" ]; then
            echo "[ok] $1"
        else
            echo "[FAIL] $1: код $code, виклики «$got»; очікувалось $2, «$3»" >&2
            FAILED=1
        fi
    }
    expect() {
        if eval "$2"; then echo "[ok] $1"; else echo "[FAIL] $1" >&2 && FAILED=1; fi
    }
    cached='for p in $FONTS; do echo deb > "$S/fonts/$p.deb"; done'

    case_ 'шрифти з кешу — без мережі' 0 'install chromium dpkg' '' "$cached"
    case_ 'шрифти вже стоять — ні кешу, ні мережі' 0 '' --fonts 'printf "%s\n" $FONTS > "$S/installed"'
    case_ 'кешу немає — apt з першої спроби' 0 'update download install' --fonts ''
    expect 'завантажене лишається в теці кешу' '[ "$(ls "$S/fonts" | wc -l)" -eq 9 ]'
    expect 'перша спроба — з дзеркалом azure' 'grep -q azure "$S/mirrors"'
    case_ 'одне зависання — повтор' 0 'update hang update download install' --fonts 'echo 1 > "$S/slow"'
    expect 'друга спроба — без azure, інше дзеркало лишилось' '! grep -q azure "$S/mirrors" && grep -q "https://archive" "$S/mirrors"'
    case_ 'три зависання — помилка' 1 'update hang update hang update hang' --fonts 'echo 3 > "$S/slow"'
    expect 'межа 60 с — на кожному update і завантаженні' '[ "$(tr "\n" " " < "$S/limits")" = "60 60 60 60 60 60 " ]'
    case_ 'три зависання в повному режимі — помилка' 1 'install chromium update hang update hang update hang' '' 'echo 3 > "$S/slow"'
    expect 'межа 180 с — на браузері' '[ "$(head -1 "$S/limits")" = 180 ]'
    case_ 'браузер не качається — три спроби й помилка' 1 'install chromium install chromium install chromium' '' ': > "$S/nocdn"'
    case_ 'apt упорався, а пакунка немає — помилка' 1 'update download install' --fonts 'echo fonts-unifont > "$S/lost"'
    case_ 'битий кеш — apt' 0 'dpkg update download install' --fonts "$cached; : > \"\$S/bad\"; echo x > \"\$S/fonts/old.deb\""
    expect 'про кеш, що не підійшов, є попередження' 'grep -q "^::warning::" "$S/out"'
    expect 'битий кеш не лишився' '[ ! -e "$S/fonts/old.deb" ]'
    case_ 'неповний кеш — решта через apt' 0 'dpkg update download install' --fonts 'echo deb > "$S/fonts/fonts-unifont.deb"'
    case_ 'лише azure в переліку — лишається' 0 'update hang update download install' --fonts \
        'echo 1 > "$S/slow"; echo "http://azure.archive.ubuntu.com/ubuntu/" > "$S/mirrors"'
    expect 'перелік дзеркал не порожній' 'grep -q azure "$S/mirrors"'
    case_ 'Playwright просить новий шрифт — помилка' 1 'install chromium dpkg' '' \
        "$cached; printf 'Missing system dependencies (1):\n  fonts-new-one\n' > \"\$S/dry\""
    case_ 'dry-run упав — помилка, а не тихий пропуск' 1 'install chromium dpkg' '' \
        "$cached; echo \"Error: 'apt-get install -s' exited with code 100\" > \"\$S/dry\""
    case_ 'новіша версія встановленого шрифту в dry-run — не помилка' 0 'install chromium dpkg' '' \
        "$cached; printf 'Missing system dependencies (1):\n  fonts-unifont\n' > \"\$S/dry\""
    case_ 'оновлення бібліотеки в dry-run — не помилка' 0 'install chromium dpkg' '' \
        "$cached; printf 'Missing system dependencies (1):\n  libpango-1.0-0\n' > \"\$S/dry\""
    case_ 'браузеру бракує бібліотеки — install-deps' 0 'install chromium dpkg install-deps chromium' '' \
        "$cached; echo 'libnss3.so => not found' > \"\$S/ldd\""
    [ "$FAILED" = 0 ]
}

case "${1:-}" in
'') all ;;
--fonts) fonts ;;
--self-test) self_test ;;
*)
    echo "Використання: $0 [--fonts | --self-test]" >&2
    exit 2
    ;;
esac
