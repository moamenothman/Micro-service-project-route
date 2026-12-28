
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

SECRETS_DIR="${SECRETS_DIR:-./secrets}"
FORCE=false

case "${1:-}" in
  --force) FORCE=true ;;
  --help)  echo "Usage: $0 [--force]"; exit 0 ;;
  "") ;;
  *) echo "Unknown option: $1" >&2; exit 1 ;;
esac

mkdir -p "$SECRETS_DIR"
chmod 755 "$SECRETS_DIR"

gen_secret() {
  local bytes="$1"

  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes" | tr -d '\n'
  else
    od -An -N "$bytes" -tx1 /dev/urandom | tr -d ' \n'
  fi
}

write_secret() {
  local name="$1"
  local bytes="$2"
  local file="$SECRETS_DIR/$name"
  local temp_file

  if [[ -f "$file" && "$FORCE" == false ]]; then
    echo "[skip] $name already exists"
    return
  fi

  temp_file=$(mktemp "$SECRETS_DIR/.tmp.XXXXXX")
  gen_secret "$bytes" > "$temp_file"
  chmod 644 "$temp_file"
  mv -f "$temp_file" "$file"

  echo "[ok] $name generated"
}

echo "Generating Microshop secrets..."

write_secret db_password 32
write_secret redis_password 32
write_secret jwt_secret 48
write_secret internal_token 32
write_secret admin_password 24

echo "Secrets are ready in $SECRETS_DIR"
