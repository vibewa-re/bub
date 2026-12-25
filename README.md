# bub

A self-hostable link shortener for teams. Early in development.

Organizations own domains, and domains hold links. Members are viewers, editors (manage links) or admins (also manage domains and members).

The first account created on an instance becomes its administrator, so sign up before you share the address. Administrators can appoint others and decide in the instance settings whether everyone may create organizations, and who may sign up: anyone, only invited people, or only addresses at certain email domains. An invitation link always lets its recipient sign up. People join an existing organization through an invitation link from one of its admins.

## Installation

You need a server with a public address, [Docker](https://docs.docker.com/engine/install/) and a domain for bub itself, such as `bub.example.com`. Add an A record for that domain with the server's IP address, and open ports 80 and 443. Then, on the server:

```sh
git clone https://github.com/vibewa-re/bub.git
cd bub
echo "ORIGIN=https://bub.example.com" > .env     # the address of your bub
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" >> .env
docker compose up -d
```

Open the address and sign up right away, because the first account becomes the administrator. Opening it for the first time takes a few seconds, while the certificate is requested.

This includes [Caddy](https://caddyserver.com), which takes care of HTTPS: bub and every verified domain get a certificate the first time someone opens them.

To update, run `git pull` and `docker compose up -d --build`. The database is kept in the Docker volume `bub_data`.

If you forget your password and email isn't set up, create a link for choosing a new one on the server:

```sh
docker compose exec bub node reset-password.ts you@example.com
```

Without an address, it lists the administrators.

### With your own proxy

If something else already handles HTTPS on the server, start bub without Caddy:

```sh
docker compose up -d bub
```

bub then listens on `127.0.0.1:3000`. Set `BUB_PORT` in `.env` to use another port. The proxy has to:

- send the traffic of bub's own domain and of all short domains there,
- keep the original `Host` header, or links won't be found,
- set `X-Forwarded-For` to the visitor's address, which the login rate limits rely on. With several proxies in a row, set `XFF_DEPTH` in `.env` to how many there are.

### Without Docker

With Node.js 22.18 or newer, set up `.env` as described under [Development](#development), then:

```sh
npm ci
npm run build
node --env-file=.env build
```

Start it from the project root, since migrations are read from `drizzle/`. Behind a proxy, also set `ADDRESS_HEADER=X-Forwarded-For`. The requirements for the proxy are the same as above. To reset a password on the server, run `npm run reset-password you@example.com`.

## Domains

A domain needs two DNS records, which bub shows after you add it:

- A TXT record proves that the domain is yours. Until bub finds it, the domain can't have links. This keeps organizations on the same instance from taking each other's domains.
- A CNAME or A record sends visitors to the server that bub runs on.

To check the second one, bub opens the domain itself. Some networks don't let a server reach its own public address, so bub can report that a domain doesn't lead to it although it works for everyone else. Links work either way.

Names ending in `.localhost` need neither record.

## Email

Email is optional and set up by an administrator under Instance settings, through an SMTP server, [Resend](https://resend.com) or Amazon SES. New settings take effect once the administrator enters a code that was sent through them. The credentials are stored encrypted with `BETTER_AUTH_SECRET`, so changing that secret means setting email up again.

With email on, everyone has to confirm their address before they can log in, including people who signed up earlier. bub then also offers password resets and emails invitations. Without it, admins copy invitation links and send them themselves, and limiting signups to email domains only keeps out people who don't know those domains.

## Development

Requires Node.js 22.18 or newer.

```sh
npm install
cp .env.example .env   # then set BETTER_AUTH_SECRET
npm run dev
```

The SQLite database is created and migrated when the server starts.

Short links are served by the same process: any request whose host isn't the one in `ORIGIN` is looked up as a link. To try it locally, add the domain `go.localhost` and open `http://go.localhost:5173/your-path`.

After changing the Better Auth config or the database schema:

```sh
npm run auth:schema    # regenerate the auth tables' schema
npm run db:generate    # write a migration to drizzle/
```

Before committing:

```sh
npm run check
npm run lint
npm test               # builds bub and tests it over HTTP
```

GitHub runs the same three on every push. It also runs `bash tests/docker.sh`, which installs bub with Docker and uses it over HTTPS.
