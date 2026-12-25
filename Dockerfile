# Both of the first stages make nothing but JavaScript, which is the same for every kind of processor.
# So they run on the one of the computer that builds the image, also when the image is for another.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/editor/package.json apps/editor/
COPY apps/server/package.json apps/server/
RUN npm ci
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/editor apps/editor
COPY apps/server apps/server
RUN npm run build

FROM --platform=$BUILDPLATFORM node:24-alpine AS server
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
RUN npm ci --omit=dev --workspace @mindmap/server
COPY packages/core/src packages/core/src
COPY apps/server/src apps/server/src
COPY --from=build /app/apps/editor/dist apps/editor/dist
RUN mkdir /maps

FROM node:24-alpine
ENV NODE_ENV=production MINDMAP_IN_CONTAINER=1
WORKDIR /app
COPY --from=server /app ./
COPY --from=server --chown=node:node /maps /maps
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1
CMD ["node", "apps/server/src/main.ts"]
