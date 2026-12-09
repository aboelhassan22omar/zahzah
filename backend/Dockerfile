# Stage 1: Compile TypeScript ESM service
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY sql ./sql
COPY src ./src
RUN npm run build

# Stage 2: Minimal production runtime with FFmpeg built-in
FROM node:22-alpine AS runner
WORKDIR /app

RUN apk add --no-cache ffmpeg wget

ENV NODE_ENV=production
ENV SERVICES_PORT=4000
ENV FFMPEG_PATH=ffmpeg
ENV MEDIA_OUTPUT_DIR=/app/output

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY sql ./sql
COPY assets ./assets
RUN mkdir -p /app/output

EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:4000/health || exit 1

CMD ["node", "dist/server.js"]
