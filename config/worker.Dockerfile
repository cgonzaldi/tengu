FROM python:3.14-slim@sha256:6d1ef73b35eb9aa9e2e268517bc82e2e8ec7a74dbac397b46c70b020331084d0
WORKDIR /app
COPY config/requirements/worker.txt requirements.txt
RUN pip install --no-cache-dir --require-hashes -r requirements.txt && pip uninstall -y -q --root-user-action=ignore pip \
    && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin tengu
COPY pipeline pipeline
COPY data/public data/public
COPY config/worker.sh ./
USER tengu
CMD ["sh", "worker.sh"]
