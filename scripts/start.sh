#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
if [ ! -f .env ]; then
  password=$(openssl rand -hex 24)
  sed "s/^POSTGRES_PASSWORD=$/POSTGRES_PASSWORD=$password/" .env.example > .env
fi
if grep -q '^OLLAMA_URL=http://ollama:11434' .env; then
  docker compose --profile ollama up -d --build
  docker compose exec -T ollama ollama pull "${FINLENS_PULL_MODEL:-qwen3:4b}"
else
  docker compose up -d --build
fi
