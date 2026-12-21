# Self-hosted Postiz: runbook and founder checklist

Postiz is the tool that puts the Foundation's posts on LinkedIn. This folder runs our own copy, so
the paid Postiz cloud plan can be cancelled once posting works from it.

| File | What it is |
|---|---|
| `docker-compose.yml` | Postiz v2.30.0, PostgreSQL 17, Redis 7.2, Temporal 1.28 (with its own PostgreSQL 16 and Elasticsearch 7.17), optional Caddy. Every image tag is pinned. |
| `env.example` | The settings. `deploy.sh` copies it to `.env` and generates the three secrets. |
| `Caddyfile` | https for the public name, when this stack runs its own Caddy. |
| `preflight.sh` | Read-only: does a host have room? |
| `deploy.sh` | The one command: start or update the stack and install the nightly backup. |
| `backup.sh` | Nightly database dump and uploads tarball, 14 days kept. |
| `smoke.sh` | What CI runs: stack up, API answers 401 without a key, backup works, stack down. |

Steps marked **FOUNDER** need a person. Nothing else in this folder creates a server, changes DNS,
stores a secret outside the host, or touches billing.

## Monthly cost

| Where it runs | Extra cost per month |
|---|---|
| On the existing droplet B, if `preflight.sh` says it fits | $0 |
| On a new DigitalOcean Basic droplet, 2 vCPU / 4 GB / 80 GB (`s-2vcpu-4gb`), the smallest that fits | $24 list price; $28.80 with DigitalOcean's weekly backups |
| The LinkedIn developer app, the DNS record, the TLS certificate | $0 |

A 2 vCPU / 2 GB droplet (`s-2vcpu-2gb`, $18) is the minimum Postiz documents. It is not the pick:
Temporal's Elasticsearch alone holds about 0.7 GB, and the whole stack settles near 2.5 GB.
Confirm the price on DigitalOcean's order page; it is a list price read in December 2026.

What stops: the Postiz cloud plan's monthly charge, at step 9.

## Where to run it

Not measured by the run that wrote this: it had no SSH route to either droplet. What the
Foundation's own records say (Omni repository, `docs/INFRASTRUCTURE.md` and `docs/RUNBOOK-preprod.md`):

| Host | Recorded | Fit |
|---|---|---|
| Droplet A (`aigovops-foundation-v1`) | Production Omni and member data, run natively, no Docker on the image | No. Do not add a public third-party app next to member data. |
| Droplet B | 2 vCPU, 7.8 GiB RAM, 116 GB disk at 7% used (July 2026); its name says 4 GB (June 2026). Already runs the Library stack, Keycloak, Vault, OPA, Grafana, Prometheus, pre-prod Omni, and Caddy on ports 80 and 443 | The candidate. Disk has room. RAM depends on which of the two records is current, so measure it. |

Server addresses are kept out of this public repository; droplet B's is in the Omni repository's
`docs/INFRASTRUCTURE.md`. Measure, read-only, before deciding (it prints free RAM, free disk and `RESULT: fits` or `does not fit`):

```
ssh root@<droplet-b-ip> 'bash -s' < deploy/postiz/preflight.sh
```

One thing to weigh even if it fits: droplet B also holds Vault and the unencrypted peer backups of
production secrets (`docs/RUNBOOK-preprod.md`). Postiz is a public web app from a third party. A
separate $24 droplet keeps the two apart. That choice is a founder's.

## The checklist

Do the steps in this order. Posting keeps working from the cloud plan until step 9.

### 1. FOUNDER: say where it runs

Run the preflight above (or ask an agent with SSH to run it) and pick droplet B or a new droplet.
For a new droplet: DigitalOcean, Create, Droplets, region NYC1, Ubuntu 24.04, Basic, Regular,
$24/month (2 vCPU / 4 GB / 80 GB), your existing SSH key, hostname `aigovops-social`.

### 2. FOUNDER: the DNS record

Cloudflare, zone `aigovops-foundation.com`, DNS, Add record:

| Field | Value |
|---|---|
| Type | `A` |
| Name | `social` |
| IPv4 address | the host's IP (droplet B's is in the Omni repository's `docs/INFRASTRUCTURE.md`) |
| Proxy status | DNS only (grey cloud), so Caddy can get its certificate |
| TTL | Auto |

The public address is then `https://social.aigovops-foundation.com`.

- **Option A, a new droplet:** nothing more to do; `deploy.sh` starts Caddy by itself.
- **Option B, droplet B (it already has Caddy on 80 and 443):** `deploy.sh` sees that and does not
  start a second Caddy. Add this block to the host's Caddyfile and run `systemctl reload caddy`:

```
social.aigovops-foundation.com {
	encode gzip
	request_body {
		max_size 100MB
	}
	reverse_proxy 127.0.0.1:4007
}
```

### 3. Deploy (one command, on the host)

Needs Docker with the compose plugin (`apt-get install -y docker.io docker-compose-v2` on Ubuntu 24.04).

```
git clone https://github.com/aigovops-foundation/aigovops.git /opt/aigovops-trunk
cd /opt/aigovops-trunk/deploy/postiz && ./deploy.sh
```

The first run writes `.env` with fresh secrets, starts everything, installs the nightly backup and
ends with `API answered 401 without a key (401 means it is alive).`
**FOUNDER:** save the file `/opt/aigovops-trunk/deploy/postiz/.env` in 1Password as `Postiz self-hosted .env`.

### 4. FOUNDER: make the first account and the API key

1. Open `https://social.aigovops-foundation.com`, choose Sign up, use the Foundation's posting
   mailbox and a new password saved in 1Password.
2. On the host, close sign-up to everyone else:
   `sed -i 's/^DISABLE_REGISTRATION=.*/DISABLE_REGISTRATION=true/' .env && ./deploy.sh`
3. In Postiz: Settings, Public API, copy the API key. Keep the tab open for step 7.

### 5. FOUNDER: the LinkedIn developer app

Self-hosted Postiz cannot use Postiz's own LinkedIn app. It needs ours. About ten minutes of clicks,
then LinkedIn's review.

1. Open <https://www.linkedin.com/developers/apps/new> and fill in:

   | Field | Value |
   |---|---|
   | App name | `AiGovOps Foundation Social` |
   | LinkedIn Page | the AiGovOps Foundation company page |
   | Privacy policy URL | `https://www.aigovops-foundation.com/privacy.html` |
   | App logo | the Foundation logo, square, at least 100 px |

   Tick the terms box, Create app.
2. Settings tab, Verify: copy the verification link, open it as an admin of the company page, Verify.
3. Products tab, Request access on each of:
   - `Share on LinkedIn` (granted at once)
   - `Sign In with LinkedIn using OpenID Connect` (granted at once)
   - `Advertising API` (a form, then a review). Without it, tokens cannot refresh and the
     organisation scopes are missing. Answers ready to paste:

     | Question | Answer |
     |---|---|
     | Company website | `https://www.aigovops-foundation.com` |
     | What the app does | `Internal tool. The AiGovOps Foundation, a nonprofit, schedules and publishes its own posts to its own LinkedIn company page and its two founders' profiles from a self-hosted copy of the open-source scheduler Postiz. No third-party customers, no advertising campaigns, no data resale.` |
     | Use case | Page management / posting organic content on behalf of the organisation's own page |
     | Who uses it | `Two page administrators, both founders.` |

4. Auth tab, Authorized redirect URLs for your app, add both:

   ```
   https://social.aigovops-foundation.com/integrations/social/linkedin
   https://social.aigovops-foundation.com/integrations/social/linkedin-page
   ```

5. Auth tab, OAuth 2.0 scopes. After the Advertising API is approved the list must show all seven:
   `openid`, `profile`, `w_member_social`, `r_basicprofile`, `rw_organization_admin`,
   `w_organization_social`, `r_organization_social`.
6. Auth tab: copy Client ID and Primary Client Secret. On the host, put them in `.env`
   (`LINKEDIN_CLIENT_ID=`, `LINKEDIN_CLIENT_SECRET=`), run `./deploy.sh`, and save both in 1Password.

**How long the review takes.** LinkedIn promises no time. Expect days, and allow a few weeks; a
refusal comes by email and can be answered and resubmitted.

**What works before approval.** The first two products give `openid`, `profile` and
`w_member_social`: enough for LinkedIn to let a person post as themselves, with a token that lasts
60 days and then needs a fresh sign-in. But Postiz's current docs say it asks for all seven scopes
for the personal channel too and refuses the connection with `NotEnoughScopes` when one is missing.
So try step 6 once before approval: if the personal channel connects, steps 7 and 8 can go ahead
on it; if Postiz shows `NotEnoughScopes`, wait for the approval. Either way the company page needs
the approval, and the cloud plan stays on until step 9.

### 6. FOUNDER: connect LinkedIn

In Postiz: Add channel, `LinkedIn` (your own profile), sign in, Allow. Then Add channel,
`LinkedIn Page`, sign in, pick the Foundation page. Each founder who posts does the first one.

### 7. FOUNDER: point the site at the new Postiz

In the site repository (`aigovops-foundation-site-redesign-June2026-ken-and-bob`), Settings,
Secrets and variables, Actions:

| Kind | Name | Value |
|---|---|---|
| Variable | `POSTIZ_API_URL` | `https://social.aigovops-foundation.com/api` |
| Secret | `POSTIZ_API_KEY` | the key copied in step 4 |

Write down the old value of `POSTIZ_API_URL` (empty means the cloud, `https://api.postiz.com`) and
keep the old key in 1Password: putting both back is the whole rollback.

### 8. Prove it, in this order

1. Actions, `social-post`, Run workflow, mode `channels`. It must list the LinkedIn channels from step 6.
2. Run it again, mode `draft`, slug of a story that has a picture. In Postiz the draft must show
   the picture, and the picture's address must open in a private browser window over https.
3. **FOUNDER:** approve one real test post. Run mode `publish` with that slug and the exact channel
   id. Check it on LinkedIn with its picture.

### 9. FOUNDER: cancel the cloud plan

Only after step 8.3 worked, and for the company page only after LinkedIn approved the Advertising
API. Postiz cloud, Settings, Billing, cancel. Posts already scheduled in the cloud are not moved:
let them go out first, or recreate them.

## Other social channels

Bluesky needs no keys and is already connected. LinkedIn's two keys are in step 5 (LinkedIn itself
waits on the Advertising API review).

For each network below, paste the keys into `.env` on the host, run `./deploy.sh`, and save the
updated `.env` in 1Password. Because `deploy.sh` reads `.env` as shell (`. ./.env`), wrap any value
containing `&`, `$` or a space in single quotes. No secret goes in this repository.

### FOUNDER: Mastodon

- **Redirect address:** `https://social.aigovops-foundation.com/integrations/social/mastodon`
- **Where the keys come from:** Mastodon's app is registered through the instance's API
  (`POST /api/v1/apps`), not in its web pages, with scopes `write:statuses write:media profile`.
  The Foundation's account is on `mastodon.social`, so set `MASTODON_URL=https://mastodon.social`:

```
curl -sS -X POST https://mastodon.social/api/v1/apps \
  -F 'client_name=AiGovOps Foundation Social' \
  -F 'redirect_uris=https://social.aigovops-foundation.com/integrations/social/mastodon' \
  -F 'scopes=write:statuses write:media profile' \
  -F 'website=https://www.aigovops-foundation.com'
```

- Copy `client_id` → `MASTODON_CLIENT_ID` and `client_secret` → `MASTODON_CLIENT_SECRET` from the
  JSON response, then run `./deploy.sh` and connect Mastodon in Postiz.

### FOUNDER: Threads

- **Redirect address:** `https://social.aigovops-foundation.com/integrations/social/threads`
- **Where the keys come from:** Meta for Developers (<https://developers.facebook.com/apps/>), create
  an app with the **Threads API** use case. Add the redirect address under **Use cases → Access the
  Threads API → Settings**, then copy **Threads app ID** → `THREADS_APP_ID` and **Threads app
  secret** → `THREADS_APP_SECRET`.

### FOUNDER: Facebook and Instagram

- **Redirect addresses:**
  - Facebook Page: `https://social.aigovops-foundation.com/integrations/social/facebook`
  - Instagram (through Facebook): `https://social.aigovops-foundation.com/integrations/social/instagram`
  - Instagram standalone: `https://social.aigovops-foundation.com/integrations/social/instagram-standalone`
- **Where the keys come from:**
  - **Facebook Page and Instagram through Facebook:** Meta for Developers
    (<https://developers.facebook.com/apps/>), app with Facebook Login for Business. Add the
    `facebook` and `instagram` redirect addresses and copy **App ID** → `FACEBOOK_APP_ID` and
    **App secret** → `FACEBOOK_APP_SECRET`.
  - **Instagram standalone:** Meta for Developers app with **Instagram API with Instagram Login**.
    Add the `instagram-standalone` redirect address and copy **Instagram app ID** →
    `INSTAGRAM_APP_ID` and **Instagram app secret** → `INSTAGRAM_APP_SECRET`.

### FOUNDER: X

- **Redirect address:** `https://social.aigovops-foundation.com/integrations/social/x`
- **Where the keys come from:** X Developer Portal (<https://developer.x.com/en/portal/dashboard>),
  under the app's **User authentication settings** (paste the redirect address) and **Keys and
  tokens**:
  - **OAuth 1.0a app:** Consumer Keys → **API Key** → `X_API_KEY`, **API Key Secret** →
    `X_API_SECRET`.
  - **OAuth 2.0 app:** set `X_OAUTH_VERSION=2`, and copy OAuth 2.0 **Client ID** → `X_CLIENT_ID`
    and **Client Secret** → `X_CLIENT_SECRET`.
  - **Optional:** set `DISABLE_X_ANALYTICS=true` if the app tier does not include analytics.
- **Billing:** X bills API posting per request with prepaid credits; a founder buys credits in the
  X Developer Portal before posting.

## Backup

`deploy.sh` installs `/etc/cron.d/postiz-backup`: every night at 03:17 host time `backup.sh` writes
`/var/backups/postiz/postiz-db-<time>.sql.gz` and `postiz-uploads-<time>.tar.gz`, checks the dump
is complete, and deletes files older than 14 days. Log: `/var/log/postiz-backup.log`.

The backups sit on the same host. A copy elsewhere is a separate decision.

### Restore

```
cd /opt/aigovops-trunk/deploy/postiz
docker compose stop postiz
zcat /var/backups/postiz/postiz-db-<time>.sql.gz | docker compose exec -T postiz-postgres psql -U postiz -d postiz
docker compose start postiz
docker compose exec -T postiz tar -C / -xzf - < /var/backups/postiz/postiz-uploads-<time>.tar.gz
```

The `.env` from 1Password must be in place first: the database password and `JWT_SECRET` live there.

## Upgrade

Image tags are pinned in `docker-compose.yml`; nothing updates by itself. Postiz ships security
releases often (v2.27 to v2.30 were all security updates in one week of December 2026), so look at
<https://github.com/gitroomhq/postiz-app/releases> monthly, and at once when a release says security.

1. Read the release notes, and compare our compose file with
   <https://github.com/gitroomhq/postiz-docker-compose> for new services or settings.
2. Change the tag in `docker-compose.yml` by pull request. CI runs the smoke test on the new tag.
3. After merge, on the host: `./backup.sh && git pull && ./deploy.sh`.
4. Roll back: put the old tag back, `./deploy.sh`; if the database was migrated, restore the backup from step 3.

## Day to day

| Need | Command, in this folder on the host |
|---|---|
| Is it up? | `docker compose ps` |
| Logs | `docker compose logs --tail 100 postiz` |
| Restart | `docker compose restart postiz` |
| Stop everything, keep the data | `docker compose --profile caddy down` |
| Is the API alive? | `curl -s -o /dev/null -w '%{http_code}\n' https://social.aigovops-foundation.com/api/public/v1/integrations` prints `401` |
