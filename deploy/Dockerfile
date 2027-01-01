# Both containers use the same built document and fingerprinted asset names.
FROM node:22-slim AS build
WORKDIR /site
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend .
RUN npm run build

FROM python:3.15-slim AS api
# Both are in the volume. New data replaces the first file, and the answers of visitors stay in the second.
ENV PYTHONUNBUFFERED=1 NBA_DB=/data/nba.sqlite ANSWERS_DB=/data/answers.sqlite API_DOCS=off
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/nbastats nbastats
COPY frontend/src/lib/leaderboards.json /frontend/src/lib/leaderboards.json
RUN python -m compileall -q nbastats \
    && useradd --uid 10001 --no-create-home app && install -d -o app -g app /data
COPY --from=build /site/dist/index.html /app/index.html
USER app
CMD ["python", "-m", "uvicorn", "nbastats.api:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]

FROM caddy:2 AS web
# It listens on a high port as an ordinary user, and needs no rights of its own.
RUN setcap -r /usr/bin/caddy && adduser -D -H -u 10001 app
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /site/dist /srv
USER app
