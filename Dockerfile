FROM node:22-bookworm-slim AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    CHROMIUM_PATH=/usr/bin/chromium \
    EDGE_TTS_PYTHON=/usr/bin/python3 \
    FFMPEG_PATH=ffmpeg \
    FFPROBE_PATH=ffprobe \
    PROJECT_STORAGE_DRIVER=filesystem \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true

RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    ffmpeg \
    python3 \
    python3-pip \
    ca-certificates \
    fonts-dejavu-core \
    fonts-noto-core \
    fonts-noto-color-emoji \
    && python3 -m pip install --break-system-packages --no-cache-dir edge-tts==7.2.8 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build --chown=node:node /app /app
RUN mkdir -p cache/tts cache/music cache/uploads output projects/snapshots temp \
    && chown -R node:node cache output projects temp

USER node
EXPOSE 8080
CMD ["npm", "start"]
