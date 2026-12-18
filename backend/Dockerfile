FROM node:22-slim

WORKDIR /app

ENV NODE_ENV=production

# Copy dependency manifests first for better layer caching
COPY package*.json ./
RUN npm ci --omit=dev

# Copy application source (includes default assets in uploads/)
COPY . .

# Ensure uploads directory exists and is writable by the non-root node user
RUN mkdir -p /app/uploads && chown -R node:node /app

USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
