#!/bin/sh
# Bumper's start on the box. Bumper makes its own CA and server certificate on
# its first start and keeps any it finds, so a changed KEY_TYPE (ec or rsa:
# some MQTT robots only take RSA, Bumper's docs/reference/models.md) would do
# nothing. This moves the old ones aside when the key type changed, then
# starts Bumper, which makes new ones. It never prints a key or a certificate.
set -eu
certs=${BUMPER_CERTS:-/bumper/certs}
want=${CERT_KEY_TYPE:-ec}
case $want in
ec | rsa) ;;
*)
	echo "bumper: KEY_TYPE=$want is neither ec nor rsa; Bumper does not start" >&2
	exit 2
	;;
esac
mkdir -p "$certs"
have=$(cat "$certs/.laib-keytype" 2>/dev/null || true)
if [ -f "$certs/bumper.key" ] && [ "$have" != "$want" ]; then
	old="$certs/alt-$(date +%Y%m%d-%H%M%S)"
	mkdir -p "$old"
	for f in ca.key ca.crt ca.pem bumper.key bumper.crt; do
		if [ -f "$certs/$f" ]; then mv "$certs/$f" "$old/"; fi
	done
	echo "bumper: key type ${have:-unknown} -> $want: the old certificates are in $(basename "$old"), Bumper makes new ones"
fi
echo "$want" >"$certs/.laib-keytype"
echo "bumper: certificates with $want keys"
exec "${BUMPER_BIN:-/bumper/.venv/bin/bumper}"
