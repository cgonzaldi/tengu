"""Keep one valid viewer token for the web gateway. Never prints it."""
import os
from pathlib import Path
import sys

import jwt
import psycopg

from tools.issue_token import issue

RENEW_BEFORE_DAYS = 30


def still_valid(connection, secret, token):
    try:
        claims = jwt.decode(token, secret, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        return False
    return connection.execute("""
        SELECT 1 FROM auth.partner_token
        WHERE jti = %s AND cancelled_at IS NULL AND expires_at > now() + make_interval(days => %s)
    """, (claims["jti"], RENEW_BEFORE_DAYS)).fetchone() is not None


path = Path(sys.argv[1])
secret = os.environ["PGRST_JWT_SECRET"]
with psycopg.connect(os.environ["DATABASE_URL"]) as connection:
    if path.exists() and still_valid(connection, secret, path.read_text()):
        print("Viewer token kept")
    else:
        token = issue(connection, secret, "tengu-web", "tengu_viewer", 365)
        path.touch(mode=0o600)
        path.write_text(token)
        print("Viewer token issued")
