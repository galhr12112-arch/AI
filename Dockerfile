FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production PORT=8787 DATABASE_PATH=/app/data/forkcast.db
EXPOSE 8787
CMD ["node", "--import", "tsx", "server/index.ts"]
