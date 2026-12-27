# syntax=docker/dockerfile:1.7

# ---- Stage 1: Install dependencies & compile TypeScript ----
FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- Stage 2: Production dependencies only ----
FROM node:20-alpine AS prod-deps

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---- Stage 3: Minimal non-root runtime image ----
FROM node:20-alpine AS runtime

ARG APP_VERSION=1.0.0
ENV NODE_ENV=production \
    PORT=5000 \
    APP_VERSION=${APP_VERSION}

LABEL org.opencontainers.image.title="clouddeploy-backend" \
      org.opencontainers.image.description="Production-grade Express/TypeScript/MongoDB API for CloudDeploy" \
      org.opencontainers.image.version="${APP_VERSION}"

WORKDIR /app

RUN apk add --no-cache dumb-init curl

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./

USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:5000/health || exit 1

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/server.js"]
