# Збирається з кореня репозиторію: docker build -f apps/api/Dockerfile .
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
RUN npm ci --workspace @news/api --include-workspace-root --omit=dev
COPY packages/core packages/core
COPY apps/api apps/api
WORKDIR /app/apps/api
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
CMD ["npx", "tsx", "src/main.ts"]
