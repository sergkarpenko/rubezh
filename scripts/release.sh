#!/bin/sh
# scripts/release.sh — реліз-тег і GitHub Release з опису PR (ADR-0256, Т.312).
#
# Реліз створює workflow `release` після мержу PR — без браузера власника. Назви він
# бере з рядків опису PR, що починаються (без відступу) з «Release-Tag:», наприклад:
#
#     Release-Tag: v0.25.0
#     Release-Tag: phase31-complete
#
# Назва й текст релізу — файл `docs/releases/<тег>.md` у тому самому PR: перший рядок
# «# Назва», решта — тіло. `vX.Y.Z` — звичайний реліз (latest), звіряється з `version`
# у package.json (ADR-0055); `phaseN-complete` — пре-реліз. Тег ставить сам запит
# створення релізу — на merge-коміт PR. Режими:
#   PR_BODY="…" release.sh — друкує назви тегів (по одній на рядок); без рядків — нічого
#   release.sh --preview   — джоба release-check: назви, вільні теги, файли тексту, версія
#   release.sh --publish   — джоба publish: створює релізи на $MERGE_SHA
#                            (ручний запуск — $INPUT_TAG на $INPUT_SHA)
#   release.sh --self-test — перевірка скрипта на виписаних випадках
#
# Код виходу: 0 — гаразд (зокрема «рядків немає»); 1 — помилка.

set -eu

NAME_RE='^(v[0-9]+\.[0-9]+\.[0-9]+|phase[0-9]+-complete)$'
ROOT="${RELEASE_ROOT:-.}"
NL='
'

fail() {
    echo "::error::$1" >&2
    return 1
}

summary() {
    echo "$1" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
}

check_name() {
    case "$1" in
    *"$NL"*) fail "Недопустима назва реліз-тегу (ADR-0256): «$1»" || return 1 ;;
    esac
    printf '%s\n' "$1" | grep -Eq "$NAME_RE" ||
        fail "Недопустима назва реліз-тегу: «$1» (очікується vX.Y.Z або phaseN-complete, ADR-0256)" || return 1
    printf '%s\n' "$1"
}

check_sha() {
    case "$1" in
    *[!0-9a-f]* | '') fail "Очікується повний sha (40 знаків), отримано «$1»" || return 1 ;;
    esac
    [ "${#1}" -eq 40 ] || fail "Очікується повний sha (40 знаків), отримано «$1»" || return 1
}

from_body() {
    names="$(printf '%s\n' "$1" | tr -d '\r' |
        sed -n 's/^Release-Tag:[[:space:]]*//p' |
        sed 's/[[:space:]]*$//' | grep -v '^$' | sort -u || true)"
    [ -n "$names" ] || return 0
    printf '%s\n' "$names" | while IFS= read -r name; do
        check_name "$name" || exit 1
    done
}

# Файл тексту релізу: перший рядок «# Назва», далі непорожнє тіло.
notes_title() {
    file="$ROOT/docs/releases/$1.md"
    [ -f "$file" ] || fail "Немає файла тексту релізу docs/releases/$1.md (ADR-0256)" || return 1
    title="$(sed -n '1s/^# //p' "$file" | tr -d '\r')"
    [ -n "$title" ] || fail "docs/releases/$1.md: перший рядок має бути «# Назва релізу»" || return 1
    [ -n "$(sed '1d' "$file" | tr -d '[:space:]')" ] ||
        fail "docs/releases/$1.md: після назви немає тексту релізу" || return 1
    printf '%s\n' "$title"
}

# vX.Y.Z має збігатися з version у package.json того самого коміту (ADR-0055).
check_version() {
    case "$1" in
    v*) ;;
    *) return 0 ;;
    esac
    version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$ROOT/package.json" | head -n 1)"
    [ "v$version" = "$1" ] ||
        fail "Тег $1 не відповідає version $version у package.json (ADR-0055)" || return 1
}

# Коміт наявного тегу: друкує sha коміту; порожньо — тегу немає (404).
# Анотований тег розіменовується до коміту. Інша помилка API — код 1.
tag_commit() {
    if ! ref="$(gh api "repos/${GITHUB_REPOSITORY}/git/ref/tags/$1" \
        --jq '.object.type + " " + .object.sha' 2> "$ERR")"; then
        grep -q 'HTTP 404' "$ERR" && return 0
        fail "Не вдалося перевірити тег $1: $(cat "$ERR")" || return 1
    fi
    case "$ref" in
    'tag '*) gh api "repos/${GITHUB_REPOSITORY}/git/tags/${ref#tag }" --jq .object.sha ;;
    *) printf '%s\n' "${ref#* }" ;;
    esac
}

# Чи є вже GitHub Release цього тегу: друкує «yes» або нічого (404).
release_exists() {
    if ! gh api "repos/${GITHUB_REPOSITORY}/releases/tags/$1" --jq .id > /dev/null 2> "$ERR"; then
        grep -q 'HTTP 404' "$ERR" && return 0
        fail "Не вдалося перевірити реліз $1: $(cat "$ERR")" || return 1
    fi
    echo yes
}

preview() {
    tags="$(from_body "${PR_BODY:-}")" || return 1
    if [ -z "$tags" ]; then
        summary "Рядків Release-Tag в описі PR немає — після мержу реліз не створюється."
        return 0
    fi
    for tag in $tags; do
        existing="$(tag_commit "$tag")" || return 1
        [ -z "$existing" ] ||
            fail "Тег $tag уже існує (коміт $existing) — workflow його не пересуне (ADR-0256)" || return 1
        title="$(notes_title "$tag")" || return 1
        check_version "$tag" || return 1
        summary "Після мержу буде створено реліз \`$tag\` — «$title» — на merge-коміті цього PR."
    done
}

publish() {
    if [ "${GITHUB_EVENT_NAME:-}" = "workflow_dispatch" ]; then
        tags="$(check_name "${INPUT_TAG:-}")" || return 1
        sha="${INPUT_SHA:-}"
    else
        tags="$(from_body "${PR_BODY:-}")" || return 1
        sha="${MERGE_SHA:-}"
    fi
    if [ -z "$tags" ]; then
        summary "Рядків Release-Tag в описі PR немає — реліз не створюється."
        return 0
    fi
    check_sha "$sha" || return 1
    # коміт має бути в історії main: main збігається з ним або попереду
    status="$(gh api "repos/${GITHUB_REPOSITORY}/compare/${sha}...main" --jq .status)" || return 1
    case "$status" in
    ahead | identical) ;;
    *) fail "Коміт $sha не в історії main (compare: $status)" || return 1 ;;
    esac
    # спершу всі перевірки, потім створення: пара тегів не лишається наполовину створеною через текст чи версію
    for tag in $tags; do
        notes_title "$tag" > /dev/null || return 1
        check_version "$tag" || return 1
        existing="$(tag_commit "$tag")" || return 1
        [ -z "$existing" ] || [ "$existing" = "$sha" ] ||
            fail "Тег $tag уже існує на $existing, а не на $sha — workflow тегів не пересуває (ADR-0256)" || return 1
    done
    for tag in $tags; do
        exists="$(release_exists "$tag")" || return 1
        if [ -n "$exists" ]; then
            summary "Реліз \`$tag\` уже є — без змін."
            continue
        fi
        title="$(notes_title "$tag")"
        sed '1d' "$ROOT/docs/releases/$tag.md" | sed '/./,$!d' > "$BODY"
        case "$tag" in
        v*) pre=false latest=true ;;
        *) pre=true latest=false ;;
        esac
        gh api "repos/${GITHUB_REPOSITORY}/releases" -f "tag_name=$tag" -f "target_commitish=$sha" \
            -f "name=$title" -F "body=@$BODY" -F "prerelease=$pre" -f "make_latest=$latest" --jq .html_url
        summary "Створено реліз \`$tag\` → \`$sha\`."
    done
}

# ---- самоперевірка -------------------------------------------------------

# expect <мітка> <очікуваний код> <очікуваний вивід> <команда…>
expect() {
    label="$1" want_code="$2" want_out="$3"
    shift 3
    code=0
    out="$("$@" 2> /dev/null)" || code=$?
    if [ "$code" != "$want_code" ] || [ "$out" != "$want_out" ]; then
        echo "[FAIL] $label: код $code, вивід «$out»; очікувалось $want_code, «$want_out»" >&2
        FAILED=1
    else
        echo "[ok] $label"
    fi
}

# Заглушка gh: STUB_REF — відповідь git/ref/tags («commit <sha>», «tag <sha об'єкта>», порожньо — 404,
# «boom» — інша помилка), STUB_TAGGED — коміт анотованого тегу, STUB_CMP — статус compare («boom» —
# помилка), STUB_REL — «yes», коли реліз уже є («boom» — помилка); створення — рядок у $CALLS.
stub_gh() {
    case "$2" in
    */git/ref/tags/*)
        case "${STUB_REF:-}" in
        '') echo 'gh: Not Found (HTTP 404)' >&2 && return 1 ;;
        boom) echo 'gh: Server Error (HTTP 502)' >&2 && return 1 ;;
        *) echo "$STUB_REF" ;;
        esac
        ;;
    */git/tags/*) echo "$STUB_TAGGED" ;;
    */compare/*)
        [ "${STUB_CMP:-}" != boom ] || { echo 'gh: Server Error (HTTP 502)' >&2 && return 1; }
        echo "${STUB_CMP:-ahead}"
        ;;
    */releases/tags/*)
        case "${STUB_REL:-}" in
        '') echo 'gh: Not Found (HTTP 404)' >&2 && return 1 ;;
        boom) echo 'gh: Server Error (HTTP 502)' >&2 && return 1 ;;
        *) echo 1 ;;
        esac
        ;;
    */releases) echo "$4 $6 $8 ${12} ${14} $(tr '\n' '~' < "${10#body=@}")" >> "$CALLS" ;;
    esac
}

# run_stub <режим> <VAR=значення…> — режим із заглушкою; друкує рядки створення релізів
run_stub() {
    mode="$1"
    shift
    (
        for kv in "$@"; do export "$kv"; done
        gh() { stub_gh "$@"; }
        : > "$CALLS"
        "$mode" > /dev/null || exit 1
        tr '\n' '|' < "$CALLS"
    )
}

self_test() {
    FAILED=0
    # підсумок джоби — лише від справжніх режимів, не від випадків самоперевірки
    GITHUB_STEP_SUMMARY=/dev/null
    A=6bbff2732a86ef98c3fc68ebdd47152eb34321a7
    B=d9ab9b7d8b75bedbac90a5ecc49899665970e57c
    CALLS="$(mktemp)" GITHUB_REPOSITORY=o/r
    ROOT="$(mktemp -d)"
    export GITHUB_REPOSITORY
    mkdir -p "$ROOT/docs/releases"
    printf '{\n  "name": "rubezh",\n  "version": "0.25.0",\n  "type": "module"\n}\n' > "$ROOT/package.json"
    printf '# v0.25.0 — проба\n\nПерший рядок.\n- другий\n' > "$ROOT/docs/releases/v0.25.0.md"
    printf '# phase31-complete\n\nФазу завершено.\n' > "$ROOT/docs/releases/phase31-complete.md"
    printf '# лише назва\n\n' > "$ROOT/docs/releases/v0.26.0.md"
    printf 'без назви\n\nтекст\n' > "$ROOT/docs/releases/phase32-complete.md"
    BOTH="опис${NL}Release-Tag: v0.25.0${NL}Release-Tag:  phase31-complete  ${NL}Iter-Tag: iter-31.9"
    V_CALL="tag_name=v0.25.0 target_commitish=$A name=v0.25.0 — проба prerelease=false make_latest=true Перший рядок.~- другий~|"
    P_CALL="tag_name=phase31-complete target_commitish=$A name=phase31-complete prerelease=true make_latest=false Фазу завершено.~|"

    # назви з опису PR
    expect 'опис без рядків' 0 '' from_body 'звичайний опис'
    expect 'два теги, за абеткою' 0 "phase31-complete${NL}v0.25.0" from_body "$BOTH"
    expect 'рядок з відступом — не тег' 0 '' from_body '  Release-Tag: v0.25.0'
    expect 'CRLF і повтор' 0 'v0.25.0' from_body "$(printf 'Release-Tag: v0.25.0\r\nRelease-Tag: v0.25.0\r\n')"
    expect 'недопустима назва' 1 '' from_body 'Release-Tag: iter-T.312'
    expect 'версія без патча' 1 '' from_body 'Release-Tag: v0.25'
    expect 'назва з новим рядком (ручний запуск)' 1 '' check_name "v0.25.0${NL}x"
    # файл тексту і версія
    expect 'назва релізу з файла' 0 'v0.25.0 — проба' notes_title v0.25.0
    expect 'файла немає' 1 '' notes_title v0.27.0
    expect 'файл без тексту' 1 '' notes_title v0.26.0
    expect 'файл без назви' 1 '' notes_title phase32-complete
    expect 'версія збігається' 0 '' check_version v0.25.0
    expect 'версія інша' 1 '' check_version v0.26.0
    expect 'тег фази версію не звіряє' 0 '' check_version phase31-complete
    # preview
    expect 'preview: без рядків' 0 '' run_stub preview 'PR_BODY=опис'
    expect 'preview: два вільні теги' 0 '' run_stub preview "PR_BODY=$BOTH"
    expect 'preview: тег зайнятий' 1 '' run_stub preview "PR_BODY=$BOTH" "STUB_REF=commit $A"
    expect 'preview: помилка API' 1 '' run_stub preview "PR_BODY=$BOTH" 'STUB_REF=boom'
    expect 'preview: версія не та' 1 '' run_stub preview 'PR_BODY=Release-Tag: v0.26.0'
    # publish
    expect 'publish: без рядків' 0 '' run_stub publish 'PR_BODY=опис' "MERGE_SHA=$A"
    expect 'publish: два релізи' 0 "$P_CALL$V_CALL" run_stub publish "PR_BODY=$BOTH" "MERGE_SHA=$A"
    expect 'publish: тег уже на цьому коміті — реліз створюється' 0 "$V_CALL" \
        run_stub publish 'PR_BODY=Release-Tag: v0.25.0' "MERGE_SHA=$A" "STUB_REF=commit $A"
    expect 'publish: реліз уже є — без змін' 0 '' \
        run_stub publish "PR_BODY=$BOTH" "MERGE_SHA=$A" "STUB_REF=commit $A" 'STUB_REL=yes'
    expect 'publish: анотований тег на цьому коміті' 0 "$V_CALL" run_stub publish \
        'PR_BODY=Release-Tag: v0.25.0' "MERGE_SHA=$A" "STUB_REF=tag $B" "STUB_TAGGED=$A"
    expect 'publish: анотований тег на іншому коміті' 1 '' run_stub publish \
        'PR_BODY=Release-Tag: v0.25.0' "MERGE_SHA=$A" "STUB_REF=tag $A" "STUB_TAGGED=$B"
    expect 'publish: помилка перевірки релізу — не створює' 1 '' \
        run_stub publish "PR_BODY=$BOTH" "MERGE_SHA=$A" 'STUB_REL=boom'
    expect 'publish: помилка compare' 1 '' run_stub publish "PR_BODY=$BOTH" "MERGE_SHA=$A" 'STUB_CMP=boom'
    expect 'publish: тег на іншому коміті' 1 '' \
        run_stub publish "PR_BODY=$BOTH" "MERGE_SHA=$A" "STUB_REF=commit $B"
    expect 'publish: коміт не в main' 1 '' run_stub publish "PR_BODY=$BOTH" "MERGE_SHA=$A" 'STUB_CMP=diverged'
    expect 'publish: короткий sha' 1 '' run_stub publish "PR_BODY=$BOTH" 'MERGE_SHA=6bbff27'
    expect 'publish: другий тег без файла — жодного релізу' 1 '' \
        run_stub publish "PR_BODY=Release-Tag: v0.25.0${NL}Release-Tag: phase33-complete" "MERGE_SHA=$A"
    expect 'publish: ручний запуск' 0 "$P_CALL" run_stub publish 'GITHUB_EVENT_NAME=workflow_dispatch' \
        'INPUT_TAG=phase31-complete' "INPUT_SHA=$A" "PR_BODY=$BOTH"
    expect 'publish: ручний запуск, недопустима назва' 1 '' run_stub publish \
        'GITHUB_EVENT_NAME=workflow_dispatch' 'INPUT_TAG=latest' "INPUT_SHA=$A"

    rm -rf "$CALLS" "$ROOT"
    [ "$FAILED" = 0 ]
}

ERR="$(mktemp)"
BODY="$(mktemp)"
trap 'rm -f "$ERR" "$BODY"' EXIT

case "${1:-}" in
--preview) preview ;;
--publish) publish ;;
--self-test) self_test ;;
'') from_body "${PR_BODY:-}" ;;
*)
    echo "Використання: $0 [--preview | --publish | --self-test]" >&2
    exit 2
    ;;
esac
