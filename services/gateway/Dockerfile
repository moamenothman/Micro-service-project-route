
FROM node:22-bookworm-slim AS install

WORKDIR /app

COPY services/gateway/package* ./

RUN npm ci --omit=dev && npm cache clean --force


FROM gcr.io/distroless/nodejs22-debian13:nonroot AS runtime

ENV NODE_ENV=production
ENV PORT=8080
ENV FRONTEND_DIR=/app/frontend

WORKDIR /app

COPY --from=install --chown=nonroot:nonroot /app/node_modules ./node_modules

COPY --chown=nonroot:nonroot services/gateway/src ./src

COPY --chown=nonroot:nonroot scripts/load-secrets.js ./scripts/load-secrets.js

COPY --chown=nonroot:nonroot frontend/ ./frontend/

EXPOSE 8080

CMD ["scripts/load-secrets.js"]
