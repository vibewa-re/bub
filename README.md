# bub

A self-hostable link shortener for teams. Early in development.

Organizations own domains, and domains hold links. Members are viewers, editors (manage links) or admins (also manage domains and members).

The first account created on an instance becomes its administrator, so sign up before you share the address. Administrators can appoint others and decide in the instance settings whether everyone may create organizations, and who may sign up: anyone, only invited people, or only addresses at certain email domains. An invitation link always lets its recipient sign up. People join an existing organization through an invitation link from one of its admins.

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

GitHub runs the same three on every push.

## Production

```sh
npm run build
node --env-file=.env build
```

Start it from the project root, since migrations are read from `drizzle/`.

A reverse proxy has to pass the original `Host` header through, or links won't resolve. Behind a reverse proxy, set `ADDRESS_HEADER` (and `XFF_DEPTH` for `X-Forwarded-For`) so login rate limits apply per visitor.
