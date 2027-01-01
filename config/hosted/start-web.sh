#!/bin/sh
# Turn the token into an nginx include. It stays on the server and never reaches the browser.
set -eu
umask 077
printf 'proxy_set_header Authorization "Bearer %s";\n' "$(cat /run/tengu/viewer_token)" > /tmp/viewer-token.conf
exec nginx -g 'daemon off;'
