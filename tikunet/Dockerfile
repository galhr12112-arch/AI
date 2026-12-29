FROM node:22-slim
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npx playwright-core install --with-deps --only-shell chromium && rm -rf /root/.npm
COPY src ./src
COPY public ./public
COPY scripts ./scripts
ENV NODE_ENV=production PORT=8790 DATA_DIR=/app/data/pg
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 8790
# The heap limit leaves room for Chromium on a 512MB server.
CMD ["node", "--max-old-space-size=160", "--import", "tsx", "src/index.ts"]
