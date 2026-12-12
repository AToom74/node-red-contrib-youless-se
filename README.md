# node-red-contrib-youless-se

Node-RED node for [YouLess](https://www.youless.nl/) energy meters (LS110 and LS120): polls the meter and sends the readings as a message.

## Why this fork

Upstream permanently stopped polling after 10 consecutive failures (`clearInterval`), recoverable only by redeploying the flow. A network interruption longer than a few polls, such as a switch or AP reboot, would silently kill the node until manual intervention. This fork keeps retrying, logs a failing poll once per reason, and logs when the meter is reachable again.

The maintainer tests against an LS120 with standard firmware. The LS110 code path (including LS110 with PVOutput firmware) is only covered by the automated tests against a fake meter.

## Installation

The package is installed from GitHub, not from npm. In the Node-RED user directory (for example `/data` in the Docker image):

```bash
npm install git+https://github.com/AToom74/node-red-contrib-youless-se.git
```

Pin a release by adding its tag, so an install never picks up unreleased changes:

```bash
npm install git+https://github.com/AToom74/node-red-contrib-youless-se.git#v1.4.0
```

Restart Node-RED afterwards.

### Supported versions

Node.js 22 or newer and Node-RED 4.1 or newer (`engines` and `node-red.version` in `package.json`). The test suite (`npm test`) runs on Node.js 22 and 24 against Node-RED 5; Node-RED 4.1 on Node.js 22 is what runs in production.

## Configuration

| Option | Description |
| --- | --- |
| Host | IP address or hostname of the meter (required). |
| Interval | Poll interval in seconds. |
| Model | `LS110` or `LS120` (required). The editor can discover meters on the local network and fill this in. |
| Password | Only for password-protected meters, see the note below. |
| Custom topic | Topic of the output message; default `youless`. Use it to tell several meters apart. |
| Decimal places | Maximum number of decimals in numeric values; `-1` leaves the values as received. |
| Auto-start | Start polling on deploy and when Node-RED starts. |
| Show negative current | Make the phase current negative when the phase power is negative (LS120). |

> **Passwords:** an LS120 with firmware 1.6.0-EL and a password set ignores the HTTP Basic authentication this node sends and answers with 403. It expects a login via `/L?w=<password>` and a session cookie. This is not implemented yet, see [#22](https://github.com/AToom74/node-red-contrib-youless-se/issues/22).

## Input

`msg.payload` controls the node:

| Payload | Effect |
| --- | --- |
| `start` | Start polling. |
| `stop` | Stop polling. |
| `restart` | Stop, forget the detected model and start again. |
| anything else | One single poll. |

## Output

One message per poll: `msg.topic` (`youless` or the custom topic) and `msg.payload`, an object. A failed poll sends nothing; the node status turns red and the error is logged.

Fields for both models:

| Field | Description |
| --- | --- |
| `timestamp` | ISO time of the poll. |
| `model` | `LS110` or `LS120`. |
| `power` | Current power in W; negative when feeding in. |
| `powerAbsolute` | Absolute value of `power`. |
| `isGenerating` | `true` when `power` is negative. |

LS110 (and LS110 with PVOutput firmware):

| Field | Description |
| --- | --- |
| `counter` | Energy counter in kWh. |
| `signalLevel` | Signal level, if reported. |

LS120:

| Field | Description |
| --- | --- |
| `net` | Net meter reading in kWh. |
| `delivered`, `returned` | `{ total, tariff1, tariff2 }` in kWh: consumption from and delivery to the grid. |
| `s0` | `{ counter, power, timestamp }` of the S0 input, if present. |
| `gas`, `water` | `{ counter, timestamp }`, if the meter exposes them. |
| `phases` | `{ L1, L2, L3 }`, each `{ current, voltage, power }`. Only if the meter serves `/f` (newer firmware). |
| `tariff`, `activePower`, `peakPower`, `peakTimestamp` | Extra values from the phase endpoint, if reported. |

## Development

```bash
npm install
npm test
```

The tests start the node against a fake HTTP meter.
