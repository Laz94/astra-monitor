#!/usr/bin/env bash
# Репозиторій відкритий. Перевіряє, що в нього не потрапили VIN, ключі обміну, паролі чи резервні копії.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

failed=0
report() {
  echo "✗ $1"
  echo "$2" | cut -c1-160
  failed=1
}
files() { git ls-files -- . ':!*package-lock.json' ':!*.png' ':!*.webp' ':!*.jar'; }

# VIN: 17 знаків без I, O, Q, з літерами й цифрами. Тестові номери містять TEST або ET13G123456.
vins=$(files | xargs grep -InoP '\b(?=[A-Z0-9]*\d{4})(?=[A-Z0-9]*[A-Z]{2})[A-HJ-NPR-Z0-9]{17}\b' | grep -v 'TEST\|W0LPE8ET13G123456' || true)
[ -z "$vins" ] || report 'Схоже на VIN' "$vins"

# Ключ обміну: 32 шістнадцяткові знаки. Дозволені лише очевидно вигадані.
keys=$(files | xargs grep -InoP '\b[0-9a-f]{32}\b' | grep -v '00112233445566778899aabbccddee\|0123456789abcdef0123456789abcdef\|7ff6de64dab8c84cf9c1e05456672ce0' || true)
[ -z "$keys" ] || report 'Схоже на ключ обміну' "$keys"

secrets=$(files | grep -E '\.(jks|keystore|p12|pem|astra|env)$' || true)
[ -z "$secrets" ] || report 'Файл із ключами або копією даних' "$secrets"

codes=$(files | xargs grep -InoP 'ASTRA1:[A-Za-z0-9+/]{40,}|#g=[\w-]{60,}' || true)
[ -z "$codes" ] || report 'Перенесені дані авто' "$codes"

[ "$failed" = 0 ] && echo '✓ Особистих даних не знайдено'
exit "$failed"
