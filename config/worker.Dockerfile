FROM python:3.14-slim
WORKDIR /app
RUN pip install --no-cache-dir "psycopg[binary]>=3.2,<4" "httpx>=0.28,<1" "scikit-learn>=1.7,<2"
COPY pipeline pipeline
COPY config/worker.sh ./
CMD ["sh", "worker.sh"]
