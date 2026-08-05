# Changelog

All notable changes to this project are documented in this file.

## [1.2.0] - 2026-08-05

### Security

- **Meter password no longer stored in plaintext.** The `password` field moved from the node's `defaults` into Node-RED's `credentials` store, so it's encrypted on disk instead of being serialized in plaintext into `flows.json` and flow exports. ([#1](https://github.com/AToom74/node-red-contrib-youless-se/issues/1))
- **`/youless-se/discover` and `/youless-se/models` admin routes are now permission-checked.** Both routes are wrapped with `RED.auth.needsPermission('youless-se.read')`, so they respect Node-RED editor permissions instead of being open to anyone who can reach the admin API. ([#3](https://github.com/AToom74/node-red-contrib-youless-se/issues/3))
- **Network discovery no longer opens hundreds of connections at once.** The LAN scan behind the Discover button now probes IPs in bounded batches of 20 instead of firing an unlimited `Promise.all` across every host in the subnet. ([#3](https://github.com/AToom74/node-red-contrib-youless-se/issues/3))
- **Discovery errors no longer leak internal details to the client.** The `/discover` endpoint now logs the real error server-side and returns a generic error message in the HTTP response. ([#4](https://github.com/AToom74/node-red-contrib-youless-se/issues/4))
- **Configured host is now validated** before being interpolated into request URLs, rejecting values with characters that have no place in a hostname/IP address. ([#4](https://github.com/AToom74/node-red-contrib-youless-se/issues/4))

### Fixed

- **Overlapping polls.** `fetchData()` now guards against re-entrancy, so a slow poll can no longer overlap with the next scheduled tick when the fetch takes longer than the configured interval. ([#4](https://github.com/AToom74/node-red-contrib-youless-se/issues/4))

### Dependencies

- **`axios` is now an explicit dependency** in `package.json` (pinned to `^1.19.0`), instead of relying on whatever version happened to be hoisted by the host Node-RED runtime. This also makes standalone installs work outside of a Node-RED runtime. ([#2](https://github.com/AToom74/node-red-contrib-youless-se/issues/2))

## [1.1.0] - previous release

- Resilient polling: keep retrying instead of stopping after errors.
- Parse the configured interval as an integer.
- Cache the detected meter model instead of probing the `/d` endpoint on every poll.
- Fork metadata and copyright updates.
