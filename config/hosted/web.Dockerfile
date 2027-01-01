# GeoLibre's page and the Tengu panel as static files, served by one small web server.
FROM ghcr.io/opengeos/geolibre:v3.16.0@sha256:06b49adcffebc44f4d3c2f86d8d56d6c16ce7d454c1b0f58cba63bd3b1624246 AS map
ENV GEOLIBRE_APP_NAME=Tengu GEOLIBRE_CAPABILITIES=project:edit,export:data GEOLIBRE_DISABLE_SIDECAR=1 GEOLIBRE_SHARE_URL=off
COPY config/hosted/prepare_map.py /opt/hosted/prepare_map.py
# GeoLibre writes its settings files when it starts, so start it once and stop it when they are ready.
RUN /usr/local/bin/entrypoint.sh & \
    for _ in $(seq 30); do python -c "import urllib.request as u; u.urlopen('http://127.0.0.1/healthz')" 2>/dev/null && break; sleep 1; done \
    && test -s /usr/share/nginx/html/deployment.json \
    && python /opt/hosted/prepare_map.py /usr/share/nginx/html

FROM nginx:1.31-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
RUN apk upgrade --no-cache && adduser -D -H -u 10001 -s /sbin/nologin tengu && rm -rf /usr/share/nginx/html /docker-entrypoint.d/*
COPY --from=map /usr/share/nginx/html /srv/map
COPY web /srv/web
COPY project /srv/project
COPY demo/geolibre-licence.txt /srv/map/geolibre-licence.txt
COPY config/hosted/nginx.conf /etc/nginx/nginx.conf
COPY --chmod=0755 config/hosted/start-web.sh /start-web.sh
USER tengu
ENTRYPOINT ["/start-web.sh"]
