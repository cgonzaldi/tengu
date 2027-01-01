FROM python:3.14-slim@sha256:6d1ef73b35eb9aa9e2e268517bc82e2e8ec7a74dbac397b46c70b020331084d0
WORKDIR /app
COPY config/requirements/seed.txt requirements.txt
RUN pip install --no-cache-dir --require-hashes -r requirements.txt && pip uninstall -y -q --root-user-action=ignore pip \
    && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin tengu \
    && install -d -o tengu -g tengu -m 0700 /run/tengu
COPY pipeline pipeline
COPY integrations integrations
COPY tools/issue_token.py tools/issue_token.py
COPY config/seed.sh config/viewer_token.py ./
COPY data/public data/public
USER tengu
CMD ["sh", "seed.sh"]
