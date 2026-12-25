FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY . .
ARG VITE_API_URL=http://localhost:8000/api
ARG VITE_WS_URL=ws://localhost:8000/ws
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL
RUN npm run build

FROM nginx:1.27-alpine
RUN apk add --no-cache openssl
COPY nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx-locations.conf /etc/nginx/snippets/app-locations.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY 40-ssl.sh /docker-entrypoint.d/40-ssl.sh
RUN chmod +x /docker-entrypoint.d/40-ssl.sh
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80 443
CMD ["nginx", "-g", "daemon off;"]
