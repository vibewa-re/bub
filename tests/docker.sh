#!/usr/bin/env bash
# Installs bub the way the README describes and uses it over HTTPS. Needs Docker, and ports 80,
# 443 and 3000. Certificates come from Caddy itself, because these domains don't exist.
set -euo pipefail
cd "$(dirname "$0")/.."

work=$(mktemp -d)
# Only this machine visits, and GitHub's runners already use port 443 on another local address.
sed -e 's/^\(\s*\)on_demand_tls {/\1local_certs\n&/' \
	-e 's/^\(\s*- \)\(80:80\|443:443\)/\1127.0.0.1:\2/' compose.yaml > "$work/compose.yaml"
grep -q local_certs "$work/compose.yaml"
grep -q 127.0.0.1:443:443 "$work/compose.yaml"
cat > "$work/.env" <<ENV
ORIGIN=https://bub.example.com
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
BUB_VERSION=test
ENV

compose() {
	docker compose --project-name bub-test --project-directory . \
		--file "$work/compose.yaml" --env-file "$work/.env" "$@"
}
finish() {
	local status=$?
	if [ $status != 0 ]; then
		echo 'Programs using the ports:'
		sudo -n ss -tulnp '( sport = :80 or sport = :443 or sport = :3000 )' || true
		compose logs
	fi
	compose down --volumes
	rm -r "$work"
	exit $status
}
trap finish EXIT

# Opens an address as if its domain led to this machine.
visit() {
	curl --silent --insecure --max-time 20 --connect-to ::127.0.0.1: "$@"
}
status() {
	visit --header 'Accept: text/html' --output /dev/null --write-out '%{http_code} %{redirect_url}' "$@" || true
}
expect() {
	if [ "$2" = "$3" ]; then
		echo "ok: $1"
	else
		echo "FAILED: $1: expected '$3', got '$2'"
		exit 1
	fi
}
# Starts everything and waits until Caddy answers, which Docker can't tell.
start() {
	compose up --detach --wait "$@"
	for _ in $(seq 100); do
		if visit --output /dev/null https://bub.example.com/; then return; fi
		sleep 0.2
	done
}
# Runs a script in bub's container with its database open as `db`.
database() {
	compose exec -T bub node -e "
		const db = require('better-sqlite3')(process.env.DATABASE_URL);
		$1"
}

start --build

expect 'the homepage opens over HTTPS' "$(status https://bub.example.com/)" '200 '
expect 'HTTP leads to HTTPS' \
	"$(status http://bub.example.com/login)" '308 https://bub.example.com/login'
expect 'bub does not run as root' "$(compose exec -T bub id -u)" 1000

signup=$(status https://bub.example.com/signup --cookie-jar "$work/cookies" \
	--header 'Origin: https://bub.example.com' \
	--data 'name=Ada&email=ada@example.com&password=correct-horse')
expect 'an account can be created' "$signup" '303 https://bub.example.com/o'
expect 'the session cookie is only sent over HTTPS' \
	"$(grep -c '__Secure-.*session_token' "$work/cookies")" 1

for attempt in 1 2 3 4; do
	login=$(visit https://bub.example.com/login --header 'Accept: application/json' \
		--header 'Origin: https://bub.example.com' --header "X-Forwarded-For: 192.0.2.$attempt" \
		--data 'email=ada@example.com&password=wrong-password')
done
expect 'a made-up address does not get around the rate limit' \
	"$(grep -c 'Too many attempts' <<< "$login")" 1

expect 'an unknown domain gets no certificate' "$(status https://go.example.com/menu)" '000 '
database "
	const now = Date.now();
	db.exec(\`
		INSERT INTO organization (id, name, slug, created_at) VALUES ('o', 'Market', 'market', \${now});
		INSERT INTO domain (id, organization_id, hostname, verified_at) VALUES ('d', 'o', 'go.example.com', \${now});
		INSERT INTO link (id, domain_id, destination) VALUES ('l', 'd', 'https://example.org/menu');
		INSERT INTO link_path (domain_id, path, link_id, position) VALUES ('d', 'menu', 'l', 0);
	\`)"
expect 'a verified domain does, and its links work' \
	"$(status https://go.example.com/menu)" '302 https://example.org/menu'

start --force-recreate
expect 'accounts survive an update' \
	"$(database "console.log(db.prepare('SELECT email FROM user').pluck().get())")" ada@example.com
expect 'links survive an update' \
	"$(status https://go.example.com/menu)" '302 https://example.org/menu'
expect 'sessions survive an update' \
	"$(status https://bub.example.com/o --cookie "$work/cookies")" '200 '

link=$(compose exec -T bub node reset-password.ts ada@example.com | grep '^https://bub')
expect 'a password can be reset on the server' \
	"$(status "$link" --header 'Origin: https://bub.example.com' --data 'password=a-new-password')" \
	'303 https://bub.example.com/login?reset'

database "db.exec('UPDATE user SET two_factor_enabled = 1')"
expect 'two-factor authentication can be turned off on the server' \
	"$(compose exec -T bub node disable-two-factor.ts ada@example.com)" \
	'Two-factor authentication is off for ada@example.com. The password is enough to log in now.'

compose exec -T bub node backup.ts > "$work/backup.db"
database "db.exec('DELETE FROM link; DELETE FROM user')"
expect 'links can be lost' "$(status https://go.example.com/menu)" '404 '
compose stop bub
compose run --rm -T --no-deps bub sh -c \
	'cat > /data/new.db && test -s /data/new.db && rm -f /data/bub.db-* && mv /data/new.db /data/bub.db' \
	< "$work/backup.db"
start
expect 'restoring a backup brings links back' \
	"$(status https://go.example.com/menu)" '302 https://example.org/menu'
expect 'restoring a backup brings accounts back' \
	"$(database "console.log(db.prepare('SELECT email FROM user').pluck().get())")" ada@example.com

compose stop caddy
expect 'another proxy can use bub directly' \
	"$(status http://127.0.0.1:3000/login --header 'Host: bub.example.com' \
		--header 'X-Forwarded-For: 192.0.2.1')" '200 '
