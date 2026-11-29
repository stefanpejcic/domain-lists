# domain-lists

## Project structure

```
domain-lists/
├── .gitignore
├── README.md
├── install.sh
├── cron.sh            # the cron job (runs inside the container every hour)
├── keywords.json      # tracked keywords for /trending (edit, no code change needed)
├── providers.json     # DNS provider display names + parking providers (edit, no code change needed)
├── tailwind.config.js
├── scripts/
│   ├── download_zones.py          # CZDS auth + download helpers (also usable standalone)
│   ├── process_zones.py           # download -> parse -> diff each zone (domains + DNS providers), write lists/json
│   ├── generate_providers.py      # combines per-TLD provider stats into json/providers.json
│   ├── generate_distribution.py
│   ├── extract_short_domains.py
│   ├── tld_scrapper.py
│   ├── notify.py                  # sends an alert email (reads EMAIL from website/.env)
│   ├── generate_keyword_lists.py  # filters today's new/all.txt.gz by keywords.json
│   ├── generate_threat_matches.py # cross-references the last 7 days of new domains against threat feeds
│   ├── generate_sitemap.py        # writes sitemap.xml from json/ (needs SITE_URL in website/.env)
│   ├── generate_og_images.py      # writes website/static/og/*.png from sitemap.xml
│   └── build_css.sh               # compiles website/static/css/style.css (Tailwind, standalone CLI)
└── website/
    ├── app.py           # also exposes /api/v1/* (JSON/CSV, rate-limited)
    ├── .env              # EMAIL=..., SITE_URL=... (gitignored)
    ├── static/
    │   ├── css/           # input.css (tracked) + style.css (generated, gitignored)
    │   └── og/            # generated OG images (gitignored)
    └── templates/
        ├── base.html          # shared header/footer/layout + SEO meta
        ├── index.html
        ├── deleted_browse.html
        ├── tld_browse.html
        ├── dropped.html        # combined "deleted today" browse page
        ├── trending.html       # keyword-filtered "new today" browse page
        ├── threats.html        # new domains matched against threat intel feeds
        └── patterns.html
```

### API

`/api/v1` lists available endpoints. Unlike the browser download flow (which
gates files behind a captcha/countdown and single-use tokens), the API is
meant for scripts: no token dance, just a 60 requests/minute per-IP limit.

- `GET /api/v1/summary` — global totals
- `GET /api/v1/tlds` (or `?format=csv`) — stats for every TLD
- `GET /api/v1/tld/<tld>` — stats for one TLD
- `GET /api/v1/tld/<tld>/<kind>` — direct `.txt.gz` download (`kind` is
  `new`, `deleted`, `new_active`, `moved` or `went_live`; `tld=all` combines
  every TLD). Full zone lists (`domains`, every registered domain) are not
  shared, because the ICANN CZDS terms don't allow passing zone files on;
  they are only used for the counts.

### When zones are processed

Registries publish their zones in CZDS once a day, anywhere from 00:00 to
~10:00 UTC (.com around 06:00, .xyz sometimes after 09:00), and the time
drifts. `cron.sh` therefore runs every hour, and `process_zones.py` asks
CZDS (HEAD, `Last-Modified`) whether a zone has a newer version than our
snapshot; only those are downloaded. Each snapshot is dated by the zone's
`Last-Modified` (Europe/Belgrade), so a date's lists always compare two
consecutive publications. Zones published less than 20 hours ago aren't
asked about at all.

### DNS providers, moves and parked domains

Besides the domain names, `process_zones.py` keeps each domain's NS and DS
records, reduced to a provider label (`ns1.cloudflare.com` -> `cloudflare`,
`ns-1.awsdns-12.co.uk` -> `awsdns`, the domain's own nameservers ->
`(self)`) and a DNSSEC flag, in `lists/<date>/ns/<tld>.txt.gz`. Joining it
with the previous snapshot gives, per TLD and date:

- `new_active/` - new domains minus those on parking/for-sale nameservers
- `moved/` - `domain<TAB>old provider<TAB>new provider`
- `json/<tld>/providers/<date>.json` - domains, new, parked, gained, lost,
  deleted and DNSSEC counts per provider, plus the biggest provider-to-provider flows

`scripts/generate_providers.py` combines these into `json/providers.json`
for `/providers`, `/providers/<label>`, `/moves` and `/api/v1/providers`.
`providers.json` at the repo root holds display names and the list of
parking providers; edit it, no code change needed.

Zone files only list domains with nameservers. "Deleted" therefore means
the domain left the zone (expired, on hold, or nameservers removed), not
that it can be registered: expired domains usually stay registered for
another 30-35 days.

### Pending drops and domains going live

- `/pending-drop`: an expired gTLD domain leaves the zone, then spends ~30
  days in redemption and 5 in pending delete before it can be registered.
  `process_zones.py` keeps, per TLD, the domains that left the zone 28-38
  days ago and never reappeared in a `new` list since
  (`lists/pending_drop/<tld>.txt.gz`), and buckets them by expected drop date
  (left + 35 days) into `lists/pending_drop/by_date/<date>.txt.gz` and
  `json/pending_drop.json`. `process_zones.py --pending` rebuilds them from
  the lists on disk. Dated lists are kept 40 days (`KEEP_DAYS`) for this.
- `/went-live`: moves from a parking provider to a real one
  (`lists/<date>/went_live/`, same format as `moved/`).

### Trending keyword lists

`/trending` and `/trending/<keyword>` browse domains registered today that
match a tracked keyword (e.g. "ai", "crypto"). Generated by
`scripts/generate_keyword_lists.py`, which filters `lists/<date>/new/all.txt.gz`
by substring match against the domain name with its TLD stripped off (so
`.ai` domains don't auto-match "ai"). It's a discovery tool, not a precision
filter — expect some false positives (e.g. "domain" contains "ai"). Run it
after `process_zones.py`; edit `keywords.json` at the repo root to change
which keywords are tracked, no code changes needed.

### Threat matches

`/threats` and `/threats/<source>` list domains registered in the last 7 days
(`WINDOW_DAYS`) that a threat intel source already flags. Feeds usually flag a
domain a few days after it's registered, so checking only today's new domains
would miss most of them. The lists are generated by
`scripts/generate_threat_matches.py`, which runs after `process_zones.py`.

- **Feeds** (all free, no API key):
  - OpenPhish
  - PhishTank (set `PHISHTANK_APP_KEY` in `website/.env` for a higher download limit)
  - CERT Polska
  - Phishing Army
  - Phishing.Database

  For each feed entry we take the hostname and check its dot-suffixes
  (`evil.sub.example.co.uk` → `example.co.uk` → `co.uk`...) against the set of
  new domains, and the first hit wins. No public-suffix list is needed,
  because a match only counts when that exact suffix is a domain we tracked as
  newly registered.
- **Google Safe Browsing** needs `G_API_KEY` in `website/.env`, and is skipped
  if that's unset. It works the other way round: we send our own new domains
  to Google's `threatMatches:find` API in batches of up to 500, and Google
  returns the ones it flags, so matches are exact. To stay within the API
  quota, it only checks the latest day's new domains.

URLhaus is no longer used, because abuse.ch retired its public downloads (they
now return 410 Gone) and requires an Auth-Key.

Results are leads to investigate, not verified verdicts. Every source can have
false positives.

### Daily pipeline

`cron.sh` runs inside the `domains` container every 6 hours. Inside it,
`process_zones.py` works through every zone the CZDS account is approved for
(from the CZDS links API), two at a time. For each zone it:

1. downloads it to `downloads/<tld>.txt.gz`,
2. streams it through `gzip | awk | sort -u | gzip` to get the sorted domain list,
3. diffs that against the previous snapshot with `comm` to get the new and deleted domains,
4. writes `lists/<date>/{domains,new,deleted}/<tld>.txt.gz` and `json/<tld>/`,
5. deletes the zone file.

Nothing is held in RAM, and only the zones currently being processed are on
disk. `com` is about 5GB gzipped. `sort` is capped at 256MB, because the
container has 1GB.

The first run of a day does the work. Later runs only retry zones that failed,
and otherwise exit straight away (exit code 2) without re-running the other
scripts. Run `process_zones.py com` to redo one zone, or use `--force` to redo
them all.

Retention: only the newest full `domains/` snapshot per TLD is kept, because
it's needed for the next diff and for downloads. Other dated lists and json
are kept for 30 days (`KEEP_DAYS`).

### Failure alerts

`process_zones.py` emails an alert through `scripts/notify.py` in these cases:

- zones fail. A given set of failed zones is reported at most once a day, and
  the zones are retried on the next run.
- CZDS can't be reached, or login fails.
- zones disappear from the CZDS approved list (for example when access
  expires). Re-request them at https://czds.icann.org/.

`notify.py` uses the local `sendmail` when installed. Otherwise it uses SMTP
to `SMTP_HOST:SMTP_PORT`, which defaults to `host.containers.internal:25`,
the host's mail server. The recipient is `EMAIL` in `website/.env`, which
falls back to `stefan@pejcic.rs`.

All paths in `scripts/` and `website/app.py` are resolved relative to the
repo root, so the app works regardless of where it's installed/cloned.

### Created at runtime (gitignored)

These are generated by the scripts/cron job and are not tracked in git:

```
downloads/            # zone files, each deleted right after it is processed
tmp/                  # sort scratch space for process_zones.py
lists/<date>/...      # generated domains / new / deleted / keywords / threats lists per TLD
json/...              # per-TLD stats, summary.json, pattern_counters.json, keywords.json, threats.json
venv/                  # Python virtualenv, created by install.sh
*_log.txt              # script run logs (icann_download_log.txt, zone_processing_log.txt, ...)
sitemap.xml             # written by scripts/generate_sitemap.py
website/static/css/style.css  # written by scripts/build_css.sh
website/static/og/            # written by scripts/generate_og_images.py
```
