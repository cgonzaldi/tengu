# The database with its structure inside. System packages are updated at build, because the public image is often behind.
FROM postgis/postgis:17-3.7-alpine@sha256:5e7de529a138ed368638dc22552de7e7de948789dee397ddf54587f64e4dedf0
# gosu changes the user at start. This image never starts as root, so it is not needed.
RUN apk upgrade --no-cache && rm -f /usr/local/bin/gosu
COPY db/ /docker-entrypoint-initdb.d/tengu/
COPY --chmod=0755 config/init-db.sh /docker-entrypoint-initdb.d/99-tengu.sh
RUN chmod -R a+rX /docker-entrypoint-initdb.d
USER postgres
