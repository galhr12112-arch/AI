FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && rm -rf /root/.npm
COPY src ./src
COPY public ./public
COPY scripts ./scripts
ENV NODE_ENV=production PORT=8791 DATA_DIR=/app/data/pg
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 8791
CMD ["node", "--max-old-space-size=256", "--import", "tsx", "src/index.ts"]
