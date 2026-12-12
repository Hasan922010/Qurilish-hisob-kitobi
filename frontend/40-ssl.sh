#!/bin/sh
set -eu

if [ "${ENABLE_HTTPS:-false}" != "true" ]; then
  exit 0
fi

mkdir -p /etc/nginx/ssl
if [ ! -s /etc/nginx/ssl/cert.pem ] || [ ! -s /etc/nginx/ssl/key.pem ]; then
  SAN_IP="${SSL_SAN_IP:-127.0.0.1}"
  openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
    -keyout /etc/nginx/ssl/key.pem \
    -out /etc/nginx/ssl/cert.pem \
    -subj "/CN=${SAN_IP}" \
    -addext "subjectAltName=IP:${SAN_IP},DNS:localhost"
  chmod 600 /etc/nginx/ssl/key.pem
fi

HTTPS_PORT_OUT="${HTTPS_PUBLIC_PORT:-8443}"

cat > /etc/nginx/conf.d/default.conf <<EOF
server {
    listen 80;
    server_name _;

    location /api/health/ {
        proxy_pass http://backend:8000/api/health/;
        proxy_set_header Host \$host;
    }

    location / {
        return 301 https://\$host:${HTTPS_PORT_OUT}\$request_uri;
    }
}

server {
    listen 443 ssl;
    server_name _;

    ssl_certificate /etc/nginx/ssl/cert.pem;
    ssl_certificate_key /etc/nginx/ssl/key.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    include /etc/nginx/snippets/app-locations.conf;
}
EOF
