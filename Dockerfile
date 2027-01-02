FROM node:22-bookworm-slim AS frontend-builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.11.0 --activate
COPY app/package.json app/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY app/index.html app/postcss.config.js app/tsconfig.json app/tsconfig.node.json app/vite.config.ts ./
COPY app/public ./public
COPY app/src ./src
RUN pnpm build

FROM rust:bookworm AS backend-builder
WORKDIR /usr/src/app
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev ca-certificates && rm -rf /var/lib/apt/lists/*
COPY app/src-tauri/Cargo.toml app/src-tauri/Cargo.lock ./
COPY app/src-tauri/src ./src
RUN cargo build --locked --release

FROM debian:bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libssl3 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=backend-builder /usr/src/app/target/release/app /app/server
COPY --from=frontend-builder /app/dist /app/dist
ENV PORT=8550 HOST=0.0.0.0 STATIC_DIR=/app/dist DATA_DIR=/app/data
EXPOSE 8550
CMD ["/app/server"]
