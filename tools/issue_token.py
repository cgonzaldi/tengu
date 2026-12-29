"""Issue, list or cancel Tengu API tokens."""
import argparse
from datetime import UTC, datetime, timedelta
import json
import os
from uuid import UUID, uuid4

import jwt
import psycopg
from psycopg.rows import dict_row

ROLES = ("tengu_viewer", "tengu_partner", "tengu_company")


def issue(connection, secret, partner, role, days):
    if len(secret) < 32:
        raise ValueError("PGRST_JWT_SECRET must be at least 32 characters")
    if not partner.strip() or role not in ROLES or days < 1:
        raise ValueError("A partner, valid role and positive duration are required")
    jti = uuid4()
    issued = datetime.now(UTC).replace(microsecond=0)
    expires = issued + timedelta(days=days)
    token = jwt.encode({"role": role, "sub": partner, "jti": str(jti), "iat": issued,
                        "exp": expires}, secret, algorithm="HS256")
    with connection.transaction():
        if role == "tengu_company":
            connection.execute("""
                UPDATE auth.partner_token SET cancelled_at = now()
                WHERE role = 'tengu_company' AND cancelled_at IS NULL AND expires_at <= now()
            """)
            if connection.execute("""
                SELECT 1 FROM auth.partner_token WHERE role = 'tengu_company' AND cancelled_at IS NULL
            """).fetchone():
                raise ValueError("A company token is already active. Cancel it first")
        connection.execute("""
            INSERT INTO auth.partner_token (jti,partner,role,issued_at,expires_at)
            VALUES (%s,%s,%s,%s,%s)
        """, (jti, partner, role, issued, expires))
    return token


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    new = commands.add_parser("issue")
    new.add_argument("--partner", required=True)
    new.add_argument("--role", required=True, choices=ROLES)
    new.add_argument("--days", type=int, required=True)
    commands.add_parser("list")
    cancel = commands.add_parser("cancel")
    cancel.add_argument("jti", type=UUID)
    args = parser.parse_args()
    if args.command == "issue" and (args.days < 1 or not args.partner.strip()):
        parser.error("Provide a positive number of days and a non-empty partner")
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as connection:
        if args.command == "issue":
            try:
                result = issue(connection, os.environ["PGRST_JWT_SECRET"], args.partner, args.role, args.days)
            except ValueError as error:
                parser.exit(1, f"{error}\n")
        elif args.command == "list":
            rows = connection.execute("SELECT * FROM auth.partner_token ORDER BY issued_at,jti")
            result = json.dumps(rows.fetchall(), default=str, indent=2)
        else:
            row = connection.execute("""
                UPDATE auth.partner_token SET cancelled_at = coalesce(cancelled_at,now())
                WHERE jti = %s RETURNING jti
            """, (args.jti,)).fetchone()
            if row is None:
                parser.exit(1, "Unknown token identifier\n")
            result = str(row["jti"])
    print(result)


if __name__ == "__main__":
    main()
