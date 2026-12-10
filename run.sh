#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

# Pick first free port starting from preferred port (avoids EADDRINUSE)
pick_port() {
  python3 - "$1" <<'PY'
import socket, sys
for port in range(int(sys.argv[1]), 65535):
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind(("0.0.0.0", port))
        print(port)
        sys.exit(0)
    except OSError:
        continue
sys.exit(1)
PY
}

if [[ "${1:-}" == "docker" ]]; then
  if [[ ! -f .env ]]; then
    python3 - <<'PY'
import secrets
from pathlib import Path
text = Path(".env.example").read_text()
text = text.replace("change-me-to-a-long-random-secret-in-production", secrets.token_urlsafe(48))
text = text.replace("change-me-strong-db-password", secrets.token_urlsafe(24))
Path(".env").write_text(text)
PY
    echo ".env tasodifiy xavfsiz kalitlar bilan yaratildi."
  fi
  BACKEND_PORT="$(pick_port "${BACKEND_PORT:-8000}")"
  FRONTEND_PORT="$(pick_port "${FRONTEND_PORT:-5173}")"
  BACKEND_PORT="$BACKEND_PORT" FRONTEND_PORT="$FRONTEND_PORT" \
    CORS_ALLOWED_ORIGINS="http://localhost:${FRONTEND_PORT},http://127.0.0.1:${FRONTEND_PORT}" \
    VITE_API_URL="http://localhost:${BACKEND_PORT}/api" \
    VITE_WS_URL="ws://localhost:${BACKEND_PORT}/ws" \
    docker compose up --build -d
  docker compose exec backend python manage.py init_production
  echo ""
  echo "Docker muhiti tayyor (PostgreSQL + Redis + Daphne + Nginx):"
  echo "  Frontend: http://localhost:${FRONTEND_PORT}"
  echo "  API Docs: http://localhost:${BACKEND_PORT}/api/docs/"
  echo "  Superadmin parolini o'zgartirish: docker compose exec backend python manage.py changepassword admin"
  exit 0
fi

VENV_BIN="$ROOT_DIR/.venv/bin"
if [[ ! -x "$VENV_BIN/python" ]]; then
  echo "Xato: .venv topilmadi. Avval: uv venv .venv && uv pip install --python .venv/bin/python -r backend/requirements.txt" >&2
  exit 1
fi
if [[ ! -d "$ROOT_DIR/frontend/node_modules" ]]; then
  echo "Frontend paketlari o'rnatilmoqda..."
  npm --prefix "$ROOT_DIR/frontend" install
fi

BACKEND_PORT="$(pick_port "${BACKEND_PORT:-8000}")"
FRONTEND_PORT="$(pick_port "${FRONTEND_PORT:-5173}")"

# shortcut: local mode uses SQLite + InMemoryChannelLayer; run `./run.sh docker` for PostgreSQL + Redis
export DJANGO_DEBUG=True
export USE_SQLITE=1
export USE_INMEMORY_CHANNELS=1
export CORS_ALLOWED_ORIGINS="http://localhost:${FRONTEND_PORT},http://127.0.0.1:${FRONTEND_PORT}"

echo "1/3 Migratsiya va boshlang'ich tizim bazasi (init_production) tekshirilmoqda..."
(cd "$ROOT_DIR/backend" && "$VENV_BIN/python" manage.py migrate --noinput >/dev/null && "$VENV_BIN/python" manage.py init_production)

BACK_PID=""
FRONT_PID=""
cleanup() {
  [[ -n "$FRONT_PID" ]] && kill "$FRONT_PID" 2>/dev/null || true
  [[ -n "$BACK_PID" ]] && kill "$BACK_PID" 2>/dev/null || true
}
trap cleanup INT TERM EXIT

echo "2/3 Backend (Daphne ASGI + auto-reload) ishga tushmoqda -> http://127.0.0.1:${BACKEND_PORT}"
(cd "$ROOT_DIR/backend" && exec "$VENV_BIN/python" manage.py runserver "127.0.0.1:${BACKEND_PORT}") &
BACK_PID=$!

echo "3/3 Frontend (Vite) ishga tushmoqda -> http://localhost:${FRONTEND_PORT}"
VITE_API_URL="http://localhost:${BACKEND_PORT}/api" \
VITE_WS_URL="ws://localhost:${BACKEND_PORT}/ws" \
  npm --prefix "$ROOT_DIR/frontend" run dev -- --port "$FRONTEND_PORT" --strictPort &
FRONT_PID=$!

sleep 2
cat <<EOF

============================================================
  BinoHisob / QurilishERP ishga tushdi! (To'xtatish: Ctrl+C)
============================================================
  Frontend : http://localhost:${FRONTEND_PORT}
  API Docs : http://127.0.0.1:${BACKEND_PORT}/api/docs/

  Boshqaruv:
    Boshqaruv paneli (/admin-panel) orqali real loyihalar,
    yetkazib beruvchilar, materiallar va xodimlarni qo'shing.
    Parolni o'zgartirish: .venv/bin/python backend/manage.py changepassword admin

  PostgreSQL + Redis (Docker) uchun: ./run.sh docker
============================================================
EOF

wait "$BACK_PID" "$FRONT_PID"
