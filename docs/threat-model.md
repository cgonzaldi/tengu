# Threat model

This covers the public code and the planned hosted trial: a landing page, and a shared Tengu with invented data that approved people use for
14 days after signing in. Review it when the design changes. It names no servers or addresses on purpose.

## What we protect

| What | Why |
|---|---|
| The network and other services around the trial server | The most serious loss. A public service must not become a way in |
| The sign-in service | Other products use it too |
| Names, work emails and companies of trial users | Personal information |
| Passwords, signing keys and tokens | They open everything else |
| The code, images and releases | People run them on their own computers |
| The sample data | It must stay invented. Real company records never enter the trial |

## Who can reach what

| Person or service | Can reach | Cannot reach |
|---|---|---|
| Anyone | The landing page, the trial request form, the sign-in page, the public code | The map page and its API |
| Approved trial user | The map page and its read-only functions | Import, tokens, database, other users' details |
| Expired trial user | The sign-in page | Everything a trial user can reach |
| Contributor | Pull requests | Secrets, releases, `main` without checks |
| The trial server | The sign-in service's public address, its tunnel, image and system updates | Every other server and network |

## Risks and controls

"Ready" means it is in this repository. "Before launch" means the trial does not open without it.

| Risk | Control | State |
|---|---|---|
| A secret is committed | Push protection, secret scan and leak check on each pull request. The check against private terms runs on the author's computer before a push | Ready |
| A dependency or image has a known vulnerability | Locked versions with hashes, images pinned by digest, weekly updates, scans that block a merge | Ready for the hosted images |
| A build action or published image is changed by someone else | Actions pinned to a commit, read-only workflow permissions. Signed build records for images | Ready |
| A visitor reads the API without signing in | Sign-in in front of every path. No published ports | Before launch |
| A trial user writes, or reaches the import | The gateway passes on read-only functions only. The database checks the token, role and expiry again on each call | Ready |
| A person without a current trial reads the data | All visitors share one gateway token, so the database cannot tell people apart. The sign-in layer checks each person and their end date | Before launch |
| One visitor slows the service for everyone | A limit for each person, a short cache, and memory and process limits | Ready. It needs the sign-in gateway to name each person |
| A container is taken over | No root, read-only files, no extra capabilities, a database network with no way out, and a server network closed to everything else | Ready in `compose.hosted.yml`, except the server network, which comes before launch |
| Someone guesses a password | Limits on failed sign-ins, verified email, no open registration | Before launch |
| Robots fill in the request form | A challenge on the form, and a person approves each request | Before launch |
| A trial does not end | An hourly job closes expired accounts and their sessions | Before launch |
| A script from another site runs in the page | Content Security Policy and other headers | Ready |
| The viewer token ends after 365 days | Each deployment renews it in its last 30 days. Images are rebuilt weekly and deployed at least monthly. An expired token turns the page's health check red | Ready |
| We do not notice an attack or an outage | Uptime check, alerts on failed sign-ins, logs kept for 30 days without tokens | Before launch |
| We cannot stop an attack quickly | A tested runbook that closes public access within five minutes | Before launch |

## Accepted for now

- The local `compose.yml` keeps the database image on its current version, so existing data keeps working. That image has known
  vulnerabilities in system packages. Every port is limited to `127.0.0.1`. The hosted trial uses its own patched image (`config/hosted/db.Dockerfile`).
- In the local `compose.yml`, `seed` still runs as root, so that volumes from earlier versions keep working.
