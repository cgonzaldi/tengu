FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a
WORKDIR /app
COPY config/requirements/worker.txt requirements.txt
RUN pip install --no-cache-dir --require-hashes -r requirements.txt && pip uninstall -y -q --root-user-action=ignore pip \
    && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin tengu
COPY pipeline pipeline
COPY config/worker.sh ./
USER tengu
CMD ["sh", "worker.sh"]
