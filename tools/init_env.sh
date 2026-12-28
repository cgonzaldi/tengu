#!/bin/sh
# Create .env with random local passwords. Never overwrites an existing file.
set -eu
cd "$(dirname "$0")/.."
if [ -e .env ]; then
    echo ".env already exists. Nothing changed."
    exit 0
fi
umask 077
random() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
sed -e "s/^POSTGRES_PASSWORD=$/&$(random)/" \
    -e "s/^AUTHENTICATOR_PASSWORD=$/&$(random)/" \
    -e "s/^PGRST_JWT_SECRET=$/&$(random)/" .env.example > .env
echo "Created .env"
