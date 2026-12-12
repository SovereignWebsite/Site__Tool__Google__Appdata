# v0.1.0 (11 Dec 2026)

First release, by cl-1.google.dev@dinis, of the Google cell's proof-of-concept browser library (cell charter steps 1 to 3, AgileCell__Platform__Google 697bace).

- token.mjs: sign-in with the Google Identity Services token model; five scopes; incremental grant; token in memory only.
- keystore.mjs: ECDH P-256 user key pair; private key wrapped by a passkey PRF output (HKDF) or a recovery phrase (PBKDF2, 600,000 iterations); column key for Sheets.
- appdata.mjs: JSON files in the Drive app data folder; the user's key blob.
- sheets.mjs: tables in Google Sheets with drive.file; confidential columns encrypted in the browser.

Tested against an in-memory fake of Google (tests/), not yet against Google itself: no OAuth client exists for this site yet.
