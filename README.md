# node-red-contrib-youless-se
Node-red contrib for Youless

## Installation

This fork is not published on the npm registry (the name is already taken
by the original `node-red-contrib-youless`). If you run Node-RED in
Docker, see [docker/README.md](docker/README.md) for a `Dockerfile` that
bakes this node into your image at build time, so you don't need to
`npm install` by hand inside a running container.

For a non-Docker install, run inside your Node-RED user directory
(`~/.node-red` by default):

```bash
npm install github:AToom74/node-red-contrib-youless-se#v1.2.0
```

Why this fork

Upstream permanently stopped polling after MAX_ERRORS (10) consecutive
failures (clearInterval), recoverable only by redeploying the flow. A network
interruption longer than a few polls — a switch or AP reboot — would silently
kill the node until manual intervention.

Tested with enelogic firmware and LS120 and LS110 with pvoutput firmware

Reading information from the youless.

Added option to change current to negative values if power in negative.(LS120)

Added autodicovery for Youless devices on local network and detect model(LS120 LS110).

Show's info per phase (LS120)

Watermeter connected to smartmeter.(LS120)

Gasmeter connected to smartmeter. (LS120)

