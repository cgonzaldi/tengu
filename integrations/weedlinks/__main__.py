import os

import psycopg

from integrations.weedlinks import sync


def main():
    url, token = os.getenv("WEEDLINKS_API_URL"), os.getenv("WEEDLINKS_API_TOKEN")
    if url and token:
        with psycopg.connect(os.environ["DATABASE_URL"]) as connection:
            sync(connection, url, token)


if __name__ == "__main__":
    main()
