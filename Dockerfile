# Aria Time server: API + HR website in one image.
# Build from the repository root:  docker build -t aria-time .

FROM node:24-alpine AS portal
WORKDIR /src/portal
COPY portal/package*.json ./
RUN npm ci
COPY portal/ ./
RUN npm run build

FROM node:24-alpine AS api
WORKDIR /src/api
COPY api/package*.json ./
RUN npm ci
COPY api/ ./
RUN npm run build

FROM node:24-alpine
ENV NODE_ENV=production PORT=3000 PORTAL_DIR=/app/portal
WORKDIR /app
COPY api/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=api /src/api/dist ./dist
COPY --from=portal /src/portal/dist ./portal
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/server.js"]
