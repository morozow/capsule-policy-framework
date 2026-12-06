# ─── Stage 1: Builder ─────────────────────────────────────────────────────────
# Installs all dependencies and produces the production build artifact.
FROM node:20-alpine AS builder

WORKDIR /app

# Copy dependency manifests first to leverage Docker layer caching.
COPY package.json package-lock.json ./

RUN npm ci --prefer-offline

# Copy source and config files required for the build.
COPY tsconfig.json runtime.config.ts ./
COPY src/ ./src/
COPY public/ ./public/

ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}

ARG BUILD_DATE
ARG GIT_SHA

RUN npm run build

# ─── Stage 2: Runtime ─────────────────────────────────────────────────────────
# Minimal image that serves only the compiled output.
FROM node:20-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Copy only the production build artifact from the builder stage.
COPY --from=builder /app/out/dist ./out/dist
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/package-lock.json ./package-lock.json

# Install only production dependencies.
RUN npm ci --omit=dev --prefer-offline

EXPOSE 3000

# Health check: verifies the process is alive every 30 seconds.
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "out/dist/src/index.js"]
