# bub

A self-hostable link shortener for teams. Early in development.

![The links of an organization, with their destinations and clicks](docs/screenshots/links.png)

![The analytics of an organization, with its clicks per day, per link, by the site they came from and on a map](docs/screenshots/statistics.png)

![The analytics of a single link, with its clicks per day, paths, sources, cities and display sizes](docs/screenshots/link.png)

Organizations own domains, and domains hold links. Members are viewers, editors (manage links) or admins (also manage domains and members, and can rename the organization, change its slug, set its icon or delete it).

The first account created on an instance becomes its administrator, so sign up before you share the address. Administrators can appoint others and decide in the instance settings whether everyone may create organizations, and who may sign up: anyone, only invited people, or only addresses at certain email domains. An invitation link always lets its recipient sign up. When signups are limited to email domains, people at those domains can only change their address to another one there. People join an existing organization through an invitation link from one of its admins. Everyone can delete their own account, except the only administrator of the instance and the only admin of an organization.

## Installation

You need a server with a public address, [Docker](https://docs.docker.com/engine/install/) and a domain for bub itself, such as `bub.example.com`. Add an A record for that domain with the server's IP address, and open ports 80 and 443. Then, on the server:

```sh
mkdir bub && cd bub
curl -fO https://raw.githubusercontent.com/vibewa-re/bub/main/compose.yaml
echo "ORIGIN=https://bub.example.com" > .env     # the address of your bub
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" >> .env
docker compose up -d
```

Open the address and sign up right away, because the first account becomes the administrator. Opening it for the first time takes a few seconds, while the certificate is requested.

This includes [Caddy](https://caddyserver.com), which takes care of HTTPS: bub and every verified domain get a certificate the first time someone opens them.

If Docker says that port 80 or 443 is already in use, the server already has a web server. Keep it and continue with [your own proxy](#with-your-own-proxy).

If you forget your password and email isn't set up, create a link for choosing a new one on the server:

```sh
docker compose exec bub node reset-password.ts you@example.com
```

Without an address, it lists the administrators. If you lost both your authenticator app and your recovery codes, [turn off two-factor authentication](#two-factor-authentication-and-passkeys) the same way.

### Updating

[Make a backup](#backups) first, then:

```sh
docker compose pull bub
docker compose up -d
```

This installs the latest [release](https://github.com/vibewa-re/bub/releases). To choose when to move to a new version, set one in `.env`, such as `BUB_VERSION=1.2`. bub updates its database when it starts, and an older version may not be able to read it afterwards. To go back, restore the backup you made before updating.

If you start bub without Caddy, add `bub` to the end of the second command, here and everywhere else.

### Backups

This writes the whole database to a file, and bub can keep running meanwhile:

```sh
docker compose exec -T bub node backup.ts > bub-backup.db
```

The click counts are part of it, although bub keeps them in a file of their own. While a backup runs, new clicks wait to be counted, and a second backup waits for the first. Keep the file private, because it contains everyone's email addresses and password hashes. If you [limit how long clicks are kept](#click-history), older backups still contain the deleted ones. Also keep a copy of `.env`: without its `BETTER_AUTH_SECRET`, email and Cloudflare for SaaS have to be set up again after restoring, every [webhook](#webhooks) needs a new secret, and [two-factor authentication](#two-factor-authentication-and-passkeys) has to be turned off on the server for everyone who uses it.

For a backup every night at four, create the directory `backups`, run `crontab -e` and add this line with the path of your own directory. It keeps the last 30 days:

```
0 4 * * * cd /home/you/bub && docker compose exec -T bub node backup.ts > backups/$(date +\%F).db && find backups -name '*.db' -mtime +30 -delete
```

Copy the backups to another machine now and then, or they are lost together with the server.

To restore one, which replaces everything bub has now:

```sh
docker compose stop bub
docker compose run --rm -T --no-deps bub sh -c \
  'cat > /data/new.db && test -s /data/new.db && rm -rf /data/bub.db-* && mv /data/new.db /data/bub.db' \
  < bub-backup.db
docker compose up -d
```

To move bub to another server, install it there with the same `.env` and restore a backup.

### With your own proxy

If something else already handles HTTPS on the server, start bub without Caddy:

```sh
docker compose up -d bub
```

bub then listens on `127.0.0.1:3000`. Set `BUB_PORT` in `.env` to use another port. The proxy has to:

- send the traffic of bub's own domain and of all short domains there,
- keep the original `Host` header, or links won't be found,
- set `X-Forwarded-For` to the visitor's address, which the rate limits for logging in and for apps that register themselves, and the [locations](#locations), rely on. With several proxies in a row, set `XFF_DEPTH` in `.env` to how many there are.

#### Caddy

Caddy can get certificates for bub's domains by itself, next to the sites it already serves. Add this to your Caddyfile. A Caddyfile can only have one block without a name at the top, so if yours has one, put `on_demand_tls` in there:

```caddy
{
	on_demand_tls {
		ask http://127.0.0.1:3000/.well-known/bub/certificate
	}
}

https:// {
	tls {
		on_demand
	}
	reverse_proxy 127.0.0.1:3000
}
```

Your other sites keep their own certificates. For this to work, ports 80 and 443 have to be open to everyone. With Cloudflare, set the DNS records to "DNS only".

#### Caddy behind Cloudflare

When bub's own domain (`ORIGIN`) is proxied through Cloudflare (orange cloud), organizations whose short domains are on other Cloudflare accounts — or on other DNS providers — can't point a CNAME to `ORIGIN`: Cloudflare blocks it with **Error 1014 (`CNAME Cross-User Banned`)**. Pointing an A record at `ORIGIN`'s IP doesn't work either, because that IP belongs to Cloudflare (**Error 1000**).

There are two ways to run bub behind Cloudflare so every organization's custom domains work:

##### 1. Proxy only bub itself, and serve short domains directly (`DOMAIN_TARGET`)

Use this when ports 80 and 443 are open to Caddy and you only want `ORIGIN` behind Cloudflare (no Cloudflare API token needed, and no limit on how many domains organizations can add):

1. In Cloudflare, add a **DNS only** (grey cloud) `A` record pointing to your server's IP address, such as `cname.example.com`.
2. Add `DOMAIN_TARGET=cname.example.com` (or your server's IP address directly) to `.env` and run `docker compose up -d`. Using a DNS-only hostname instead of a raw IP means you only update one record if you ever move servers.
3. Keep Caddy's `on_demand_tls` block from [above](#caddy) so Caddy issues certificates for short domains directly.

bub then tells organizations to point their short domains to `cname.example.com` instead of `ORIGIN`. Because that target isn't proxied by Cloudflare, domains on any Cloudflare account (set to **DNS only**) or any other DNS provider work without Error 1014.

##### 2. Keep all traffic behind Cloudflare (Cloudflare for SaaS)

Use this when your server only accepts traffic from Cloudflare (for example, behind a Cloudflare-only firewall or a Cloudflare Tunnel) or you want to keep your server's IP hidden. [Cloudflare for SaaS](https://developers.cloudflare.com/cloudflare-for-saas/) includes 100 free custom hostnames:

1. Under **DNS → Records**, add a **Proxied** record for your fallback origin (such as `fallback.example.com`) pointing to your server (or route it through your Cloudflare Tunnel).
2. Under **SSL/TLS → Custom Hostnames**, turn on **Cloudflare for SaaS** and set the **Fallback Origin** to `fallback.example.com`.
3. Create an API token in Cloudflare with **Zone → SSL and Certificates → Edit** permission for that zone.
4. Set up the connection from Cloudflare to bub in one of two ways:

   - **With a Cloudflare Tunnel (`cloudflared`):** Route the fallback origin through the tunnel directly to `http://127.0.0.1:3000`. The tunnel encrypts origin traffic without needing an origin certificate on the server. Keep `XFF_DEPTH=1` in `.env` and start bub without Caddy (`docker compose up -d bub`).
   - **With Caddy and a Cloudflare Origin Certificate:** Create an origin certificate under **SSL/TLS → Origin Server** for `example.com` and `*.example.com`, save it on the server, and add this to your Caddyfile (merging `servers` into your top block if you already have one):

```caddy
{
	servers {
		trusted_proxies static 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
	}
}

https:// {
	tls /etc/caddy/certs/example.com.pem /etc/caddy/certs/example.com.key
	reverse_proxy 127.0.0.1:3000
}
```

These are [Cloudflare's addresses](https://www.cloudflare.com/ips/), which rarely change. Add `XFF_DEPTH=2` to `.env` and run `docker compose up -d bub`, since visitors pass two proxies (Cloudflare and Caddy).

Because Cloudflare sends the short domain — not `fallback.example.com` — as the TLS SNI when connecting to a fallback origin, a single origin certificate for `example.com` won't match external domains under **Full (strict)** (Error 526). Use **SSL/TLS → Overview → Full** with a single origin certificate (or keep **Full (strict)** if you use Cloudflare Enterprise's Origin Rules SNI override to set SNI to `fallback.example.com`, or if Caddy uses `on_demand_tls` to issue a certificate per domain).

5. In bub, open **Instance settings → Cloudflare for SaaS**, enter the **Zone ID** (from the zone's Overview page) and **API token**, and save. Leave **CNAME target** empty to use the fallback origin, or enter another proxied hostname on the zone.

Once an organization proves ownership of a domain (`_bub.*` TXT record), bub registers it as a custom hostname in Cloudflare automatically and deletes it from Cloudflare when the domain or its organization is deleted. Unverified domains are never registered, so they don't count toward your quota.

If you only ever add subdomains of `example.com` inside the same Cloudflare account, you can skip Cloudflare for SaaS, use **Full (strict)** with the `example.com` origin certificate, and replace `https://` in the Caddyfile above with `example.com, *.example.com`.

### Without Docker

With Node.js 22.18 or newer, clone this repository and set up `.env` as described under [Development](#development), then:

```sh
npm ci
npm run build
node --env-file=.env build
```

Start it from the project root, since migrations are read from `drizzle/`. Behind a proxy, also set `ADDRESS_HEADER=X-Forwarded-For`. The requirements for the proxy are the same as above. To reset a password on the server, run `npm run reset-password you@example.com`, and to turn off two-factor authentication, `npm run disable-two-factor you@example.com`.

To make a backup, run `node --env-file=.env src/commands/backup.ts > bub-backup.db`. To restore it, stop bub, delete everything next to the database whose name starts with the database's and a hyphen, such as `local.db-wal` and `local.db-clicks`, and replace the database with the backup.

## Domains

A domain needs two DNS records, which bub shows after you add it:

- A TXT record proves that the domain is yours. Until bub finds it, the domain can't have links. This keeps organizations on the same instance from taking each other's domains.
- A CNAME or A record sends visitors to the server that bub runs on. By default this points to `ORIGIN`; set `DOMAIN_TARGET` in `.env` to point short domains to an unproxied hostname or IP address instead, or turn on [Cloudflare for SaaS](#2-keep-all-traffic-behind-cloudflare-cloudflare-for-saas) under Instance settings when bub only accepts traffic through Cloudflare.

If the short domain's DNS is on Cloudflare, set Proxy status to **DNS only** (grey cloud) so Caddy can issue a certificate for it — or, when the instance uses Cloudflare for SaaS, start with **DNS only** until Cloudflare finishes issuing the certificate after ownership is confirmed.

To check the second record, bub opens the domain itself and reports common Cloudflare misconfigurations directly (such as Error 1014 when CNAMEing to a proxied domain in another account, Error 1000 when pointing an A record at a Cloudflare IP, or SSL errors). Some networks don't let a server reach its own public address, so bub can report that a domain doesn't lead to it although it works for everyone else. Links work either way.

Names ending in `.localhost` need neither record.

A domain without links can mirror another one of the same organization, either from the start or later on its page. Every link of that domain, including new ones, then works on the mirror too, with the same page for addresses without a link. A mirror can't have links of its own, so it isn't offered when you create one. Clicks on a mirror count for the address on the domain it mirrors.

## Analytics

The Analytics page counts the clicks on all links of an organization, and each link's page those on it alone. Click a row in one of the tables to narrow everything down to it, such as to a link, a site or a browser. The button at the top changes the period, to one of the usual ones or to any days you choose in its calendar. The chart is per hour for a day or less, per day for up to 92 days, and per month beyond that, or per week if you chose up to a year. All times are in UTC.

- **Sources**: the sites that people came from, as far as their browsers say so.
- **Campaigns**: the `utm_source`, `utm_medium`, `utm_campaign`, `utm_term` and `utm_content` of the short link that was opened, such as `go.example.com/menu?utm_campaign=winter`. Those missing there are taken from the link's destination. bub only counts them and doesn't pass them on.
- **Browsers, operating systems and display sizes**: worked out from the `User-Agent` and `Sec-CH-UA` headers. Browsers don't tell their size in pixels there, so it is one of mobile, tablet, desktop and TV. An iPad counts as a Mac when it asks for desktop sites, which it does by default.
- **Locations**: the country, region and city, as a list or on a map. See [below](#locations).

Crawlers, link previews, scripts and other bots are recognized by the same headers. They are redirected as well, but only show up as a number of their own.

### Locations

bub finds out where a click comes from by the visitor's IP address. It looks that up in a database on your server, so it sends no address anywhere, and it stores only the place. With few clicks, a small town together with the hour and the browser can still point to a single person. Such databases are right about the country most of the time, but often only roughly about the city. Clicks through a VPN count for where that is.

The database is the free one of [DB-IP](https://db-ip.com). bub downloads it when it first starts, which is about 60 MB, and replaces it every month. An administrator can switch to GeoLite from [MaxMind](https://www.maxmind.com) under Instance settings, which needs a free account there, or turn locations off. MaxMind's terms don't allow keeping old databases, so if bub can't get a new one for 30 days, it deletes the one it has. Clicks from before the database was there, or while locations were off, stay without one.

The file lies next to bub's database, such as `bub.db-locations`, and takes about 125 MB on the disk, or twice that for a moment while it is replaced. bub only downloads it with 250 MB of free disk space. bub reads only the parts it needs from it, so it takes hardly any memory. It isn't in backups, because bub can always download it again. To download it, the server has to reach `download.db-ip.com`, or for MaxMind `download.maxmind.com` and the storage at Cloudflare that this leads to.

Behind a proxy, bub has to [know the visitor's address](#with-your-own-proxy), or every location is unknown or that of the proxy.

## Click history

bub doesn't keep clicks on their own. It counts how many there were in each hour on each link, by the domain and path that were opened, the site they came from, their campaign, the browser, system and display size, and the [location](#locations). It stores no IP address, no user agent and no full address of the page someone came from. That is also why bub counts clicks and not visitors. The one exception are [webhooks](#webhooks) that are told about clicks.

The counts stay until their link is deleted, unless an administrator sets a limit under Instance settings. Older ones are then deleted automatically, within an hour after a day (in UTC) gets too old.

## Links

A link can lead to a website, or to an email address or phone number with `mailto:` or `tel:`.

The short link itself, both its domain and its path, is locked while you edit a link, because changing it breaks the address that people already have. You can unlock it there, and add the old address as an alias to keep it working. Clicks stay with the link.

A link can have aliases, which are more addresses that lead to the same destination. They can be on any verified domain of the organization. Deleting a domain also deletes the aliases on it, but not links whose main address is elsewhere.

Each link has options for when and for whom it works:

- **Password**: visitors enter it on a small page, and a cookie saves them from doing so again for 30 days. A new password locks everyone out again. bub only stores a hash, so nobody can look the password up later. The page doesn't say whose link it is, unless an admin turns on **Show branding in pages** in the organization's settings.
- **Use limit**: the link stops working after that many clicks. Bots, such as the ones that make previews in chats, are still redirected but don't use it up.
- **Start date** and **expiration**: the link only works in between.
- **Expiration URL**: where visitors go once the link has expired or is used up. It is set together with the expiration or the use limit.
- **Search indexing**: search engines may list the link.

Every link has a QR code, in its menu on the links page and next to its name on its own page. You can choose its colors and the shapes of its dots and corners, put the organization's icon in the middle, and download it as a PNG or SVG. bub warns when the colors make a code hard to scan. The browser makes the code and remembers how the last one looked for the next link.

Two things keep many links in order. Both have a page of their own, where editors create, change and delete them, and the links page can be filtered by them:

- **Folders**: a link is in one folder at most. Those without one are listed as "Uncategorized", which is also where links go when their folder is deleted.
- **Tags**: colored labels that show up next to a link in the list. A link can have several, and filtering by more than one finds the links that have all of them.

To change many links at once, editors select them on the links page: with the checkbox that takes the place of a link's icon, where Shift selects all in between, or by holding a finger on a link. The selection stays while going through pages, searches and filters. Once a whole page is selected, so can be everything on the other pages. A bar then offers to move, tag, archive or delete them.

Archiving a link turns it off until someone unarchives it. It keeps its settings, clicks and paths, so no other link can take those.

Otherwise, while a link doesn't work, its address answers like one without a link, with the page chosen for the domain.

## API

Programs can create, change and delete links, folders and tags, add, verify and delete domains, and read the analytics. The API is at `/api/v1` of your bub, such as `https://bub.example.com/api/v1`.

An admin creates keys on the API keys page in the settings of an organization. A key belongs to the organization and not to whoever created it, so it goes on working when that person leaves. The page shows who created each key and when. bub shows the key itself once and stores only a hash.

A key can do everything, or only what you choose for it: reading or also changing links, folders, tags and domains, and reading the analytics. In the API these are scopes such as `links:read` and `links:write`, where writing includes reading. A request beyond them is refused with `403`. Send it with every request:

```sh
curl https://bub.example.com/api/v1/links \
  -H "Authorization: Bearer bub_…" \
  -H "Content-Type: application/json" \
  -d '{"domainId": "…", "destination": "https://example.com/menu"}'
```

`GET /api/v1/domains` lists the ids of the domains. Without a `path`, the link gets a random one. Links created with a key have no creator.

Everything the API takes and answers is described at `/api/v1/openapi.json`, as [OpenAPI](https://www.openapis.org) 3.1, which tools turn into documentation or into a client for your language. It needs no key. Addresses under `/api/v1` keep working as described there: later versions of bub only add operations, optional parameters and fields. Requests with a field that bub doesn't know are refused, so a typo never goes unnoticed.

### ShareX

[ShareX](https://getsharex.com) can shorten links with bub. Create a key that can read and write links, choose **Use it with ShareX** below it, pick a domain and, if you like, a folder and tags, and download the config. Open the file and ShareX offers to make bub its URL shortener. The file contains the key, so don't share it. To make another one later, choose **Export ShareX config** in the menu of the key and paste the key, because bub doesn't keep it. Both need a verified domain that is no mirror.

### OAuth apps

An app that people log in to needs no key. It sends them to bub, where they log in, choose one of their organizations and allow or deny what the app asks for. The app then acts in that member's name: it can do what they can as a viewer, editor or admin at that moment, or less if it asks for fewer scopes. A lower role later takes away what that role can't do, a higher one adds nothing until they connect the app again, and all of it ends for good when they leave the organization, even if they join again. Links it creates have that member as their creator.

An admin registers an app on the OAuth apps page of the organization's settings, with the addresses it may send people back to. An app on a server gets a secret, which bub shows once. One in a browser or on people's devices gets none. Either way it uses the authorization code flow with PKCE, and `/.well-known/oauth-authorization-server` says where everything is. Access tokens last an hour, and a refresh token replaces both.

The same page lists every app that members connected to the organization, where an admin can disconnect any of them. Everyone finds their own on their account page.

### MCP

AI assistants and other programs that speak the [Model Context Protocol](https://modelcontextprotocol.io) find everything the API offers as tools, and one that points to this documentation, at `/mcp` of your bub, such as `https://bub.example.com/mcp`. Add that address to the program as a remote MCP server, for example:

```sh
claude mcp add --transport http bub https://bub.example.com/mcp
```

The program registers itself and opens bub in the browser to log in, as an OAuth app does. The page that asks for access says where people are sent afterwards, and warns when an app registered itself or belongs to an organization they aren't in, because then its name is all bub knows about it. A program that can't open a browser can send an API key in the `Authorization` header instead. The MCP page in the organization's settings lists the tools, and has the steps that add bub to Claude, ChatGPT, Le Chat, Cursor, VS Code, Windsurf, Claude Code, Codex and Gemini CLI.

### Webhooks

bub can tell other programs when a link is created, changed, deleted or clicked. An admin adds their addresses on the Webhooks page in the organization's settings and chooses the events for each, up to 20 webhooks. bub then sends a `POST` request with JSON such as this:

```json
{
  "id": "evt_…",
  "event": "link.clicked",
  "createdAt": "2026-01-31T12:00:00.000Z",
  "data": {
    "link": { "id": "…", "url": "https://go.example.com/menu", "destination": "https://example.com/menu", … },
    "click": { "source": "example.org", "browser": "Firefox", "country": "US", … }
  }
}
```

The link looks as it does in the API, without its number of clicks. `/api/v1/openapi.json` describes every field. Archiving a link counts as changing it, and so does losing an alias because its domain is deleted. Renaming or deleting a folder or tag doesn't count as changing its links. Clicks of bots aren't sent, and the others contain no IP address and no user agent.

Requests are signed as [Standard Webhooks](https://www.standardwebhooks.com) has it, which has libraries for most languages that check this with the secret. bub shows the secret once, and can replace it with a new one.

[Receiving webhooks](docs/webhooks.md) has everything for writing a receiver: what it has to do, code that verifies requests in JavaScript and Python, and an example to test with. The page of a webhook has the code too, and instructions to copy for an AI agent. Agents that are connected over [MCP](#mcp) find the documentation with the tool `get_guide`.

Any answer with a status from 200 to 299 within 10 seconds means that the event arrived. Otherwise bub tries again after a minute, ten minutes, an hour and six hours. An event can arrive twice, always with the same `id`, and events can arrive in another order than they happened. After 20 events in a row that never arrived, bub turns the webhook off and emails the organization's admins if [email](#email) is on.

The page of a webhook shows its last 100 events with what the receiver answered, for up to seven days, and can send made-up data to try it. For clicks, that means bub keeps those on their own for that long. bub only connects to public addresses, over HTTPS on the usual port.

## Email

Email is optional and set up by an administrator under Instance settings, through an SMTP server, [Resend](https://resend.com) or Amazon SES. New settings take effect once the administrator enters a code that was sent through them. The credentials are stored encrypted with `BETTER_AUTH_SECRET`, so changing that secret means setting email up again. Sending through Amazon SES hasn't been tried with a real AWS account yet, so please [report](https://github.com/vibewa-re/bub/issues) any problems with it.

With email on, everyone has to confirm their address before they can log in, including people who signed up earlier. Changing an address takes effect once the new one is confirmed too. bub then also offers password resets and emails invitations. Without it, admins copy invitation links and send them themselves, and limiting signups to email domains only keeps out people who don't know those domains.

## Two-factor authentication and passkeys

Everyone can turn on two-factor authentication on their account page. Logging in with the password then also takes a code from an authenticator app, or one of ten recovery codes that each work once. Someone who lost both needs whoever runs the server, who can turn it off for them:

```sh
docker compose exec bub node disable-two-factor.ts them@example.com
```

People can also add passkeys, to log in with a fingerprint, face, screen lock or security key instead of the password. A passkey is two factors in one, so it doesn't ask for a code. Passkeys belong to the domain in `ORIGIN` and stop working if bub moves to another one. Browsers only offer them over HTTPS and on `localhost`.

## Avatars

Everyone can set a profile picture on their account page, and admins can set an icon for their organization in its settings. Until then, bub shows the first letter of the name. Either works in two ways:

- **Upload a picture.** The browser cuts it to a square of at most 256 pixels before sending it.
- **Enter the address of a picture**, starting with `https://`. bub downloads the picture once, up to 1 MB, so browsers never contact that site. If the picture there changes, save the address again. bub only connects to public addresses, not to others in the server's network.

bub keeps the pictures in the database, so [backups](#backups) include them, and only shows them to people who are logged in. The one exception is an organization's icon on its [password page](#links), if an admin turns that on.

For people who didn't set a picture, an administrator can turn on those from [Gravatar](https://gravatar.com) under Instance settings. bub then asks gravatar.com for them with a hash of each person's email address, keeps them for an hour and serves them itself. Browsers never contact Gravatar or see the hashes. People without a Gravatar keep their initial.

## Memory and disk space

The counts are in a [DuckDB](https://duckdb.org) file next to the database, such as `bub.db-clicks`. DuckDB adds up millions of clicks in a fraction of a second, whatever they are filtered by, and is part of bub, so there is nothing to install or to look after. New clicks show up right away. A million clicks take about 10 to 15 MB. If the file gets lost or can't be opened as what it is, bub says so in its log, keeps what it can't read next to it and starts counting anew. To get the counts back, [restore a backup](#backups). bub doesn't start while another program has the file open, such as a second bub with the same database.

After an update or a restore, bub gives unused space in the database back to the disk, during which no link can be opened: about a second per 100 MB that stay. With more than 256 MB it leaves the space for what is added later, and says so in its log.

bub takes about 160 MB of memory, and up to about 300 MB while someone looks at analytics. To change how much of that adding up clicks may use, set `ANALYTICS_MEMORY_MB` in `.env` and run `docker compose up -d`. It is `128` if not set and at least `64`. Less makes large periods slower.

These are full page loads with made-up clicks on 500 links within a year, on four processor cores. They were measured without locations, which add about 4 MB per million clicks:

|                                    | 1 million clicks | 10 million clicks |
| ---------------------------------- | ---------------- | ----------------- |
| Last 30 days                       | 0.2 s            | 0.4 s             |
| Last 12 months                     | 0.3 s            | 0.9 s             |
| Last 12 months of the busiest link | 0.2 s            | 0.5 s             |
| Last 12 months with a filter       | 0.2 s            | 0.4 s             |
| Disk space for the counts          | 9 MB             | 81 MB             |

### Updating from 0.3 or older

Those versions kept every click on its own in the database, with its user agent and the full address it came from. When a newer bub first starts, it counts these clicks into the new file, which takes about half a minute for every million. Links work meanwhile, and the analytics fill up as it goes. Only once every click is counted, and the counts of every link agree with the old clicks, does bub delete those and shrink the database. Stopping it in between loses nothing, and neither does a backup made meanwhile. If the counts don't agree, bub counts once more, and if they still don't, it keeps the old clicks and says so in its log. It says so in its log (`docker compose logs bub`) when it is done.

What the old clicks say can't be worked out again afterwards, so [make a backup](#backups) before you update. Clicks that are recognized as bots by now no longer count.

## Site icons

The links list shows the icon of the site each link leads to, except on phones. The analytics do so as well, and also show the icons of the sites that people came from. People's browsers get the icons from [DuckDuckGo](https://duckduckgo.com/duckduckgo-help-pages/privacy/favicons), so it sees those sites' domains and the IP address of whoever looks at them, but not the full destinations or the address of your bub. Names ending in `.local`, `.internal`, `.lan` and the like are never sent. An administrator can switch to Google or turn icons off under Instance settings.

## Development

Requires Node.js 22.18 or newer.

```sh
npm install
cp .env.example .env   # then set BETTER_AUTH_SECRET
npm run dev
```

The SQLite database is created and migrated when the server starts.

Short links are served by the same process: any request whose host isn't the one in `ORIGIN` is looked up as a link. To try it locally, add the domain `go.localhost` and open `http://go.localhost:5173/your-path`.

The API is defined in `src/lib/api/operations.ts`. The server answers requests by that list and the OpenAPI description is worked out from it, so an operation added there is documented and checked without anything else to update. `npm run openapi > openapi.json` writes the description to a file without starting bub.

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

To run your own changes with Docker, use `docker compose up -d --build`.

To release a version, run `npm version 1.2.0 --no-git-tag-version` and commit that, in a pull request or on `main`. Once it is on `main` and all checks pass, GitHub publishes the image, the tag and the release, with everything on `main` up to then. Pushes that leave the version as it is don't release anything.
