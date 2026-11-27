# syntax=docker/dockerfile:1.7
# WorkSphere API + worker image (build context: repository root).
FROM node:22-alpine AS deps
WORKDIR /app
COPY shared ./shared
COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci --ignore-scripts

FROM deps AS build
COPY backend ./backend
RUN cd backend && npx prisma generate && npm run build && npm prune --omit=dev --ignore-scripts && npx prisma generate

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
RUN apk add --no-cache tini && addgroup -S app && adduser -S app -G app
WORKDIR /app/backend
COPY --from=build --chown=app:app /app/backend/node_modules ./node_modules
COPY --from=build --chown=app:app /app/backend/dist ./dist
COPY --from=build --chown=app:app /app/backend/prisma ./prisma
COPY --from=build --chown=app:app /app/backend/package.json ./package.json
RUN mkdir -p storage var && chown app:app storage var
USER app
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:4000/health || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
# The worker uses the same image with: command: ["node", "dist/worker.js"]
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
