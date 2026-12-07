#!/usr/bin/env bash
# Runs ON the cPanel server. Piped over SSH by .github/workflows/deploy.yml:
#   ssh user@host "bash -s -- <sha> <run_migrations>" < deploy/remote-deploy.sh
#
# Layout on the server (a git clone of this repo):
#   ~/luxeshine-crm/backend   -> luxeshine-api.oneglobenepal.com (docroot backend/public, alt-php83)
#   ~/luxeshine-crm/frontend  -> luxeshine.oneglobenepal.com     (Passenger Node 22 app, server.js)
#
# Server-only files are untracked in git and are never touched by `git reset --hard`:
#   backend/.env, backend/storage/*, backend/vendor, frontend/server.js,
#   frontend/node_modules (CloudLinux symlink), */public/.htaccess, .user.ini, php.ini
#
# DB SAFETY: migrations only run when the workflow is started manually with
# run_migrations=true. Seeders never run. Nothing here truncates, seeds or rewrites data,
# and backend/.env (DB credentials) is never modified.
set -euo pipefail

TARGET_SHA="${1:?commit sha required}"
RUN_MIGRATIONS="${2:-false}"

APP_DIR="$HOME/luxeshine-crm"
PHP=/opt/alt/php83/usr/bin/php          # CLI `php` on this server is 8.2; Laravel 13 needs 8.3
COMPOSER=/usr/local/bin/composer
NODE_VENV="$HOME/nodevenv/luxeshine-crm/frontend/22/bin/activate"
BUILD_TGZ="$HOME/.luxeshine-next-build.tgz"
FRONTEND_URL="https://luxeshine.oneglobenepal.com"
API_HEALTH_URL="https://luxeshine-api.oneglobenepal.com/up"

log() { printf '\n==> %s\n' "$*"; }

cd "$APP_DIR"
PREV_SHA="$(git rev-parse HEAD)"
changed() { ! git diff --quiet "$PREV_SHA" "$TARGET_SHA" -- "$@"; }

# ---------------------------------------------------------------- code
log "Updating code ${PREV_SHA:0:7} -> ${TARGET_SHA:0:7}"
git fetch --quiet origin main
git reset --hard --quiet "$TARGET_SHA"

# ---------------------------------------------------------------- backend
log "Backend (Laravel)"
cd "$APP_DIR/backend"
$PHP artisan down --retry=15 || true
trap '$PHP "$APP_DIR/backend/artisan" up || true' EXIT   # never leave the API in maintenance mode

if changed backend/composer.json backend/composer.lock || [ ! -f vendor/autoload.php ]; then
  log "composer install (dependencies changed)"
  $PHP $COMPOSER install --no-dev --optimize-autoloader --no-interaction --no-progress
else
  echo "composer.lock unchanged - skipping composer install"
fi

if [ "$RUN_MIGRATIONS" = "true" ]; then
  log "Running pending migrations"
  $PHP artisan migrate --force
fi

$PHP artisan storage:link >/dev/null 2>&1 || true
# Rebuild config/route/view/event caches. Deliberately NOT optimize:clear / cache:clear:
# CACHE_STORE=database, so clearing the cache would write to the production DB.
$PHP artisan optimize
$PHP artisan queue:restart || true
$PHP artisan up
trap - EXIT

# ---------------------------------------------------------------- frontend
log "Frontend (Next.js)"
cd "$APP_DIR/frontend"

if changed frontend/package.json frontend/package-lock.json; then
  log "npm install (dependencies changed)"
  # shellcheck disable=SC1090
  source "$NODE_VENV"
  npm install --no-audit --no-fund
  deactivate || true
else
  echo "package-lock.json unchanged - skipping npm install"
fi

# Swap in the .next build produced by GitHub Actions; keep the previous one for rollback.
rm -rf .next-new .next-prev
mkdir .next-new
tar -xzf "$BUILD_TGZ" -C .next-new --strip-components=1
[ -d .next ] && mv .next .next-prev
mv .next-new .next
rm -f "$BUILD_TGZ"
mkdir -p tmp && touch tmp/restart.txt       # Passenger restarts the Node app

# ---------------------------------------------------------------- health checks
check() {  # url -> succeeds on 2xx/3xx within ~60s
  local code
  for _ in $(seq 1 12); do
    code="$(curl -s -o /dev/null -m 15 -w '%{http_code}' "$1" || true)"
    case "$code" in 2??|3??) echo "OK $code $1"; return 0 ;; esac
    sleep 5
  done
  echo "FAILED (last status $code) $1"; return 1
}

log "Health checks"
if ! check "$FRONTEND_URL"; then
  log "Frontend unhealthy - rolling back to previous .next build"
  if [ -d .next-prev ]; then
    rm -rf .next-failed && mv .next .next-failed && mv .next-prev .next
    touch tmp/restart.txt
  fi
  exit 1
fi
check "$API_HEALTH_URL"

log "Deployed ${TARGET_SHA:0:7}"
