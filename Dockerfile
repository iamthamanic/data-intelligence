FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit
COPY src ./src
COPY schema.sql ./
USER node
ENV HOST=0.0.0.0
CMD ["node","--experimental-strip-types","src/main.ts"]
