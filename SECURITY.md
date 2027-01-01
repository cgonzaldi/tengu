# Security

## Report a problem

Please do not open a public issue. Use [private reporting](https://github.com/shinrinyoku-tech/tengu/security/advisories/new) and
tell us what you found, how to repeat it and what it could affect.

We aim to answer within three working days, and to fix a critical problem within 48 hours of confirming it. We will agree with you
when to publish the details.

Please test your own copy of Tengu only. Do not test a hosted Tengu, the sign-in service or other people's accounts without written permission.

## Versions

Only the latest release gets security fixes.

## If you host Tengu yourself

- Every service listens on `127.0.0.1` by default. Do not publish these ports to the internet.
- Put a gateway with sign-in and HTTPS in front before other people use it. Anyone who can open the page can read every record in it.
- Keep `.env` private. Issue one token for each platform and cancel it when it is no longer needed.
- Use a separate Tengu for each company.

What we protect, and how, is in [docs/threat-model.md](docs/threat-model.md).
