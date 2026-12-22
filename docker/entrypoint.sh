#!/usr/bin/env sh
set -eu

if [ ! -f ./scriptorium.json ]; then
  echo 'Mount the configuration of the sites at /app/scriptorium.json.' >&2
  exit 1
fi

exec "$@"
