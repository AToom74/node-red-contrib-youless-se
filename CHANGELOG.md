# Changelog

All notable changes to this project are documented in this file.

## [Unreleased]

### Changed

- **Less log noise during an outage.** A failed poll still updates the node status (`error (n)`), but the warning is logged once and again only when the reason changes, instead of every poll. The same holds for `Couldn't detect model`, `Error getting phase data` and `Skipping poll`. When the meter answers again after failed polls, the node logs `YouLess reachable again after n failed polls`. The error after 10 failed polls is unchanged. ([#14](https://github.com/AToom74/node-red-contrib-youless-se/issues/14))

## [1.3.0] - 2026-12-11

### Fixed

- **A node closed within a second of its start no longer starts polling.** The delayed start is cancelled on close, and a closed node neither polls nor sends. ([#11](https://github.com/AToom74/node-red-contrib-youless-se/issues/11))
- **Model detection is asked once.** When `/d` answers with a 404 or without a model, the configured model is remembered instead of asking `/d` on every poll; a `restart` message asks again. Any other failure of `/d` (no answer, 401, 5xx) is retried on the next poll. ([#12](https://github.com/AToom74/node-red-contrib-youless-se/issues/12))
- **A response that is not a reading is an error** (error status and warning) instead of an empty or `NaN` payload: an LS110 answer without a numeric `pwr`, an LS120 answer that is empty or has no numeric `pwr`. A power that arrives as a numeric string still counts as a reading, and the payload of a valid reading is unchanged. ([#13](https://github.com/AToom74/node-red-contrib-youless-se/issues/13))

### Changed

- **Auto-discover** honours the netmask (a subnet wider than a /24 is limited to the /24 around the machine), skips host-side Docker/libvirt bridge interfaces, does not scan the machine's own address, and skips the other probes for an address that does not answer at all. ([#15](https://github.com/AToom74/node-red-contrib-youless-se/issues/15))

### Not changed on purpose

- `delivered` and `returned` on the LS120 still report `0` for a tariff the meter does not send; changing that would alter the payload that existing flows read.

### Removed

- Unused `dns.lookup` and `netmask` code. ([#15](https://github.com/AToom74/node-red-contrib-youless-se/issues/15))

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
