#!/bin/bash
set -e

# Pull out --reset and --seed (accepted in any position); everything else keeps its meaning
COMMAND="dev"
SEED=false
ARGS=()
for arg in "$@"; do
  if [ "$arg" = "--reset" ]; then
    COMMAND="reset"
  elif [ "$arg" = "--seed" ]; then
    SEED=true
  else
    ARGS+=("$arg")
  fi
done
set -- "${ARGS[@]}"

ENV_FILE="${1:-../.env}"

if [ ! -f "$ENV_FILE" ]; then
  echo "Error: env file not found at '$ENV_FILE'"
  echo "Usage: ./migrate.sh [path-to-env-file] [--reset] [--seed] [prisma migrate dev|reset args...]"
  echo "  --reset  run 'prisma migrate reset' instead of 'prisma migrate dev'"
  echo "  --seed   run 'prisma db seed' after migrating (migrate reset already seeds on its own)"
  exit 1
fi
shift || true

set -a
# shellcheck source=/dev/null
source "$ENV_FILE"
set +a

npx prisma migrate "$COMMAND" "$@"

# `prisma migrate reset` runs the seed script itself, so only seed explicitly otherwise
if [ "$SEED" = true ] && [ "$COMMAND" != "reset" ]; then
  npx prisma db seed
fi
