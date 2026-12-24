set -eu
umask 077
cert="$RUNNER_TEMP/desktop.p12"
keychain="$RUNNER_TEMP/desktop.keychain-db"
password="$(openssl rand -hex 32)"
trap 'rm -f "$cert"' EXIT
printf '%s' "$MAC_P12" | base64 -D > "$cert"
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$cert" -P "$MAC_PASSWORD" -T /usr/bin/codesign -k "$keychain"
security set-key-partition-list -S apple-tool:,apple: -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain"
