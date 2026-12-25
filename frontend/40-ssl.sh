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

if [ "${REDIRECT_HTTP_TO_HTTPS:-false}" = "true" ]; then
  PORT80_BLOCK="return 301 https://\$host\$request_uri;"
else
  PORT80_BLOCK="include /etc/nginx/snippets/app-locations.conf;"
fi

cat > /etc/nginx/conf.d/default.conf <<EOF
map \$http_x_forwarded_proto \$forwarded_proto {
    default \$http_x_forwarded_proto;
    ""      \$scheme;
}

server {
    listen 80;
    server_name _;
    ${PORT80_BLOCK}
}

server {
    listen 443 ssl;
    server_name _;

    ssl_certificate /etc/nginx/ssl/cert.pem;
    ssl_certificate_key /etc/nginx/ssl/key.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    include /etc/nginx/snippets/app-locations.conf;
}
EOF
