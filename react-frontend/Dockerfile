# Stage 1: Build static web assets
FROM node:20-alpine AS builder
WORKDIR /app

# Install npm dependencies
COPY package*.json ./
RUN npm ci

# Copy source and build distribution
COPY . .
# The address of Django as browsers reach it, without a path. The build stops if it is missing.
ARG VITE_API_BASE_URL
ARG VITE_TMDB_API_KEY
RUN npm run build

# Stage 2: Production Nginx Server
FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
# nginx fills in ${API_ORIGIN} when the container starts
ARG VITE_API_BASE_URL
ENV API_ORIGIN=$VITE_API_BASE_URL
COPY nginx.conf /etc/nginx/templates/default.conf.template

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
