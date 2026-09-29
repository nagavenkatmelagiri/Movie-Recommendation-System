# Stage 1: Build static web assets
FROM node:20-alpine AS builder
WORKDIR /app

# Install npm dependencies
COPY package*.json ./
RUN npm ci

# Copy source and build distribution
COPY . .
RUN npm run build

# Stage 2: Production Nginx Server
FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
