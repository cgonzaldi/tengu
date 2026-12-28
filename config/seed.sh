#!/bin/sh
set -eu
python -m pipeline.load
echo "Data loaded"
if [ -n "$WEEDLINKS_API_URL" ] && [ -n "$WEEDLINKS_API_TOKEN" ]; then
    python -m integrations.weedlinks || echo "Weedlinks could not be read. Species names are unchanged."
fi
python viewer_token.py /run/tengu/viewer_token
