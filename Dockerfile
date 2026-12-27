# Stage 1: Build backend (Node.js + TypeScript)
FROM node:22-alpine AS server-build
WORKDIR /app/server
COPY server/package.json server/tsconfig.json ./
RUN npm install
COPY server/src ./src
RUN npm run build

# Stage 2: Build frontend (React + TypeScript + Vite)
FROM node:22-alpine AS client-build
WORKDIR /app/client
COPY client/package.json client/tsconfig.json client/vite.config.ts client/index.html ./
RUN npm install
COPY client/src ./src
RUN npm run build

# Stage 3: Production runtime
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY server/package.json ./server/package.json
RUN npm --prefix server install --omit=dev

COPY --from=server-build /app/server/dist ./server/dist
COPY --from=client-build /app/client/dist ./client/dist

EXPOSE 3004

CMD ["node", "server/dist/index.js"]
