# Data layer tests

Create a Python 3.12+ virtual environment in the repository and install the project
with `python -m pip install -e '.[boundaries,forecast]'`. Run the local tests with
`python -m unittest discover -s tests/data -v`.

For the integration suite, export disposable values for `POSTGRES_PASSWORD`,
`AUTHENTICATOR_PASSWORD` and `PGRST_JWT_SECRET`. Use URL-safe passwords for this
stack, and use at least 32 characters for the JWT secret. Point `DATABASE_URL`
at database `tengu` as user `postgres` on `127.0.0.1:5446` using the matching
database password. Export `TENGU_DATA_TEST=1` to enable the integration tests.

```sh
docker compose -f tests/data/compose.test.yml up -d --wait
python -m unittest discover -s tests/data -v
docker compose -f tests/data/compose.test.yml down -v
```

The suite loads sample data and creates test token metadata in the dedicated database.

## Locked versions

The images and the GitHub checks install exact versions with hashes from `config/requirements/*.txt`. After changing an `.in` file there, run this for it:

```sh
uv pip compile --universal --python-version 3.14 --generate-hashes seed.in -o seed.txt
```
