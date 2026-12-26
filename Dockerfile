FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build:api
RUN KORA_LOCAL_API=1 npm run build

FROM node:22-alpine AS api
ENV NODE_ENV=production HOST=0.0.0.0
RUN apk add --no-cache poppler-utils tesseract-ocr tesseract-ocr-data-fra
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/api-dist ./api-dist
COPY api/schema.sql ./api/schema.sql
COPY api/migrations ./api/migrations
COPY scripts ./scripts
USER node
EXPOSE 3000
CMD ["node", "api-dist/main.js"]

FROM nginx:1.28-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
