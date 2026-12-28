FROM python:3.14-slim
WORKDIR /app
RUN pip install --no-cache-dir "psycopg[binary]>=3.2,<4" "PyJWT>=2.10,<3" "httpx>=0.28,<1"
COPY pipeline pipeline
COPY integrations integrations
COPY tools/issue_token.py tools/issue_token.py
COPY config/seed.sh config/viewer_token.py ./
COPY data/public data/public
CMD ["sh", "seed.sh"]
