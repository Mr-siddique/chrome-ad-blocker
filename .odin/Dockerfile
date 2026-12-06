# Sandbox image for Odin. Node 22 matches CI (.github/workflows/ci.yml); npm 10 ships with it.
FROM node:22.12.0-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
