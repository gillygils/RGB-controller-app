#!/bin/sh
# Run once inside the web server LXC, as root:
#   sh /var/www/rgb-controller/tools/setup-https.sh
# Browsers only allow USB and Bluetooth on https:// pages, so this adds an
# https:// address next to the existing http:// one, using a home-made certificate.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
CERT=/etc/nginx/rgb-cert
command -v openssl >/dev/null || { apt-get update && apt-get install -y openssl; }

NAMES="DNS:$(hostname)"
for ip in $(hostname -I); do case $ip in *:*) ;; *) NAMES="$NAMES,IP:$ip"; FIRST=${FIRST:-$ip} ;; esac; done
mkdir -p "$CERT"
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=RGB Controller" \
  -addext "subjectAltName=$NAMES" -keyout "$CERT/key.pem" -out "$CERT/cert.pem" 2>/dev/null
chmod 600 "$CERT/key.pem"

cat > /etc/nginx/conf.d/rgb-https.conf <<CONF
server {
    listen 443 ssl;
    ssl_certificate     $CERT/cert.pem;
    ssl_certificate_key $CERT/key.pem;
    root $ROOT;
    index index.html;
    location ~ /\. { deny all; }
    location / { try_files \$uri \$uri/ =404; add_header Cache-Control "no-cache"; }
}
CONF
nginx -t
nginx -s reload 2>/dev/null || systemctl restart nginx
echo
echo "Done. Phone app:  https://$FIRST/"
echo "      Studio:     https://$FIRST/editor/"
echo "The first visit shows a certificate warning: Advanced > Proceed."
