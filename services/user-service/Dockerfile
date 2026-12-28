
FROM node:22-bookworm-slim AS install

WORKDIR /app

COPY services/user-service/package* ./

RUN npm ci --omit=dev && npm cache clean --force


FROM gcr.io/distroless/nodejs22-debian13:nonroot AS runtime

ENV NODE_ENV=production
ENV PORT=3001

WORKDIR /app

COPY --from=install --chown=nonroot:nonroot /app/node_modules ./node_modules

COPY --chown=nonroot:nonroot services/user-service/src ./src

COPY --chown=nonroot:nonroot scripts/load-secrets.js ./scripts/load-secrets.js

EXPOSE 3001

CMD ["scripts/load-secrets.js"]
