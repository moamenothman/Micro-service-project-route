FROM node:22-bookworm-slim

WORKDIR /workspace/tests

COPY tests/package*.json ./

RUN npm ci --no-audit --no-fund

COPY tests/ ./

WORKDIR /workspace

COPY scripts/ ./scripts

CMD ["bash", "./scripts/test.sh"]
