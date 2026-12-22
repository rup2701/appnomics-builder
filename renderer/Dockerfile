FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium util-linux ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 renderer

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --package-lock=false
COPY server.mjs render.mjs public-fetch.mjs chromium-isolated ./
COPY test ./test
RUN chmod 755 chromium-isolated

ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "server.mjs"]
