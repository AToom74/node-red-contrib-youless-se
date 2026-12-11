"use strict";

const assert = require("assert");
const http = require("http");
const helper = require("node-red-node-test-helper");
const youlessNode = require("../youless-se.js");
const { pingYouLess, subnetHosts, isContainerInterface } = youlessNode.helpers;

helper.init(require.resolve("node-red"));

// Minimal fake YouLess: serves canned JSON per path and records every request.
function fakeMeter(routes) {
    const requests = [];
    const server = http.createServer((req, res) => {
        requests.push({ url: req.url, headers: req.headers });
        let route = routes[req.url];
        if (typeof route === "function") route = route();
        if (route === undefined) {
            res.writeHead(404).end();
            return;
        }
        if (route === "slow") { // answers, but after longer than the poll interval
            setTimeout(() => {
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ cnt: "1", pwr: 5 }));
            }, 2500);
            return;
        }
        if (route === "drop") { // accepts the connection and hangs up: no HTTP answer
            req.socket.destroy();
            return;
        }
        if (typeof route === "number") {
            res.writeHead(route).end();
            return;
        }
        if (typeof route === "string") { // not JSON, for example a login page
            res.writeHead(200, { "Content-Type": "text/html" }).end(route);
            return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(route));
    });
    return new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () =>
            resolve({
                host: `127.0.0.1:${server.address().port}`,
                requests,
                count: (path) => requests.filter((r) => r.url === path).length,
                close: () => new Promise((done) => server.close(done)),
            })
        );
    });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Resolves with the next message the node sends, or rejects after `ms`.
function nextMessage(helperNode, ms = 5000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("no message within " + ms + " ms")), ms);
        helperNode.once("input", (msg) => {
            clearTimeout(timer);
            resolve(msg);
        });
    });
}

function lastStatus(node) {
    return node.status.lastCall ? node.status.lastCall.args[0] : undefined;
}

async function until(predicate, ms = 5000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (predicate()) return;
        await sleep(50);
    }
    throw new Error("condition not met within " + ms + " ms");
}

describe("youless-se node", function () {
    this.timeout(15000);

    let meter;

    before(() => helper.startServer());
    after(() => helper.stopServer());
    afterEach(async () => {
        await helper.unload();
        if (meter) {
            await meter.close();
            meter = undefined;
        }
    });

    // Loads one youless-se node (id n1) wired to a helper node (id h1).
    async function start(config, credentials) {
        const flow = [
            Object.assign(
                { id: "n1", type: "youless-se", interval: "1", model: "LS110", startAutomatically: true, wires: [["h1"]] },
                config
            ),
            { id: "h1", type: "helper" },
        ];
        await helper.load(youlessNode, flow, credentials || {});
        return { node: helper.getNode("n1"), out: helper.getNode("h1") };
    }

    describe("LS110", () => {
        it("sends power, direction and the counter (comma decimals parsed)", async () => {
            meter = await fakeMeter({
                "/d": { model: "LS110" },
                "/a?f=j": { cnt: "1234,567", pwr: -300, lvl: 90 },
            });
            const { node, out } = await start({ host: meter.host });
            const msg = await nextMessage(out);
            assert.strictEqual(msg.topic, "youless");
            assert.strictEqual(msg.payload.model, "LS110");
            assert.strictEqual(msg.payload.power, -300);
            assert.strictEqual(msg.payload.powerAbsolute, 300);
            assert.strictEqual(msg.payload.isGenerating, true);
            assert.strictEqual(msg.payload.counter, 1234.567);
            assert.strictEqual(msg.payload.signalLevel, 90);
            assert.deepStrictEqual(lastStatus(node), { fill: "green", shape: "dot", text: "-300 W" });
        });

        it("uses the custom topic and rounds numbers when decimal places is set", async () => {
            meter = await fakeMeter({
                "/d": { model: "LS110" },
                "/a?f=j": { cnt: "1,23456", pwr: 100.456 },
            });
            const { out } = await start({ host: meter.host, customTopic: "net/meter", decimalPlaces: 2 });
            const msg = await nextMessage(out);
            assert.strictEqual(msg.topic, "net/meter");
            assert.strictEqual(msg.payload.counter, 1.23);
            assert.strictEqual(msg.payload.power, 100.46);
        });

        it("sends the password as HTTP Basic auth with an empty username", async () => {
            meter = await fakeMeter({
                "/d": { model: "LS110" },
                "/a?f=j": { cnt: "1", pwr: 1 },
            });
            const { out } = await start({ host: meter.host }, { n1: { password: "secret" } });
            await nextMessage(out);
            const request = meter.requests.find((r) => r.url === "/a?f=j");
            assert.strictEqual(request.headers.authorization, "Basic " + Buffer.from(":secret").toString("base64"));
        });
    });

    describe("LS120", () => {
        const routes = {
            "/d": { model: "LS120" },
            "/e?f=j": [{ pwr: 100, net: 5000, p1: 1000, p2: 2000, n1: 300, n2: 400, cs0: 7, ps0: 5, gas: 12.5, wtr: 3.2 }],
            "/f?f=j": { i1: 1.5, v1: 230, l1: -345, i2: 2, v2: 231, l2: 460, i3: 0, v3: 229, l3: 0, tr: 1 },
        };

        it("sums delivery and return tariffs and reports gas, water and S0", async () => {
            meter = await fakeMeter(routes);
            const { out } = await start({ host: meter.host, model: "LS120" });
            const { payload } = await nextMessage(out);
            assert.strictEqual(payload.model, "LS120");
            assert.deepStrictEqual(payload.delivered, { total: 3000, tariff1: 1000, tariff2: 2000 });
            assert.deepStrictEqual(payload.returned, { total: 700, tariff1: 300, tariff2: 400 });
            assert.strictEqual(payload.gas.counter, 12.5);
            assert.strictEqual(payload.water.counter, 3.2);
            assert.strictEqual(payload.s0.counter, 7);
            assert.strictEqual(payload.phases.L2.voltage, 231);
        });

        it("makes a phase current negative only when showNegativeCurrent is on and its power is negative", async () => {
            meter = await fakeMeter(routes);
            const { out } = await start({ host: meter.host, model: "LS120", showNegativeCurrent: true });
            const { payload } = await nextMessage(out);
            assert.strictEqual(payload.phases.L1.current, -1.5); // l1 power is negative
            assert.strictEqual(payload.phases.L2.current, 2); // l2 power is positive
        });

        it("keeps sending data when the phase endpoint is unavailable", async () => {
            meter = await fakeMeter({ "/d": routes["/d"], "/e?f=j": routes["/e?f=j"] });
            const { out } = await start({ host: meter.host, model: "LS120" });
            const { payload } = await nextMessage(out);
            assert.strictEqual(payload.power, 100);
            assert.strictEqual(payload.phases, undefined);
        });
    });

    describe("configuration", () => {
        it("refuses a host with characters that do not belong in an address", async () => {
            meter = await fakeMeter({});
            const { node } = await start({ host: "evil.example/../x?y=1" });
            await until(() => lastStatus(node) && lastStatus(node).text === "invalid host configuration");
            assert.strictEqual(meter.requests.length, 0);
        });

        it("reports a missing host", async () => {
            const { node } = await start({ host: "" });
            await until(() => lastStatus(node) && lastStatus(node).text === "missing host configuration");
        });
    });

    describe("polling", () => {
        it("keeps polling after errors instead of giving up", async () => {
            meter = await fakeMeter({ "/d": { model: "LS110" }, "/a?f=j": 500 });
            const { node } = await start({ host: meter.host });
            await until(() => meter.count("/a?f=j") >= 3, 8000);
            assert.match(lastStatus(node).text, /^error \(\d+\)$/);
        });

        it("starts and stops on control messages, and any other message fetches once", async () => {
            meter = await fakeMeter({ "/d": { model: "LS110" }, "/a?f=j": { cnt: "1", pwr: 5 } });
            const { node, out } = await start({ host: meter.host, startAutomatically: false });

            await sleep(1500);
            assert.strictEqual(meter.requests.length, 0, "nothing is fetched without start");

            node.receive({ payload: "fetch-once" });
            await nextMessage(out);
            assert.strictEqual(meter.count("/a?f=j"), 1);
            await sleep(1500);
            assert.strictEqual(meter.count("/a?f=j"), 1, "a single fetch does not start polling");

            node.receive({ payload: "start" });
            await until(() => meter.count("/a?f=j") >= 3, 6000);

            node.receive({ payload: "stop" });
            assert.deepStrictEqual(lastStatus(node), { fill: "grey", shape: "dot", text: "not running" });
            const after = meter.count("/a?f=j");
            await sleep(1600);
            assert.strictEqual(meter.count("/a?f=j"), after);
        });

        it("stops polling when the node is closed", async () => {
            meter = await fakeMeter({ "/d": { model: "LS110" }, "/a?f=j": { cnt: "1", pwr: 5 } });
            const { out } = await start({ host: meter.host });
            await nextMessage(out);
            await helper.unload();
            const after = meter.count("/a?f=j");
            await sleep(1600);
            assert.strictEqual(meter.count("/a?f=j"), after);
        });
    });

    describe("log volume", () => {
        const calls = (node, method, pattern) =>
            node[method].getCalls().filter((c) => pattern.test(String(c.args[0]))).length;

        it("warns once for an outage and keeps the status current", async () => {
            meter = await fakeMeter({ "/d": "drop", "/a?f=j": "drop" });
            const { node } = await start({ host: meter.host });
            await until(() => meter.count("/a?f=j") >= 4, 10000);
            await sleep(300);
            assert.strictEqual(calls(node, "warn", /Error fetching YouLess data/), 1);
            assert.strictEqual(calls(node, "warn", /Couldn't detect model/), 1);
            assert.match(lastStatus(node).text, /^error \(\d+\)$/);
            assert.ok(Number(/\((\d+)\)/.exec(lastStatus(node).text)[1]) >= 4);
        });

        it("warns again when the reason changes", async () => {
            let polls = 0;
            meter = await fakeMeter({
                "/d": { model: "LS110" },
                "/a?f=j": () => (++polls <= 2 ? "drop" : 500),
            });
            const { node } = await start({ host: meter.host });
            await until(() => polls >= 5, 10000);
            await sleep(300);
            assert.strictEqual(calls(node, "warn", /Error fetching YouLess data/), 2);
        });

        it("says so when the meter is reachable again, and warns again in a later outage", async () => {
            let polls = 0;
            meter = await fakeMeter({
                "/d": { model: "LS110" },
                "/a?f=j": () => {
                    polls++;
                    return polls <= 2 || (polls >= 5 && polls <= 6) ? "drop" : { cnt: "1", pwr: 5 };
                },
            });
            const { node } = await start({ host: meter.host });
            await until(() => polls >= 8, 12000);
            await sleep(300);
            // two outages of two polls each: one warning and one recovery message per outage
            assert.strictEqual(calls(node, "warn", /Error fetching YouLess data/), 2);
            assert.strictEqual(calls(node, "log", /reachable again after 2 failed polls/), 2);
        });

        it("warns once when polls are skipped because the meter answers slowly", async () => {
            meter = await fakeMeter({ "/d": { model: "LS110" }, "/a?f=j": "slow" });
            const { node } = await start({ host: meter.host });
            await until(() => meter.count("/a?f=j") >= 1, 5000);
            await sleep(2800);
            assert.strictEqual(calls(node, "warn", /Skipping poll/), 1);
        });
    });

    describe("closing", () => {
        it("does not start polling on a node that was closed during the start delay", async () => {
            meter = await fakeMeter({ "/d": { model: "LS110" }, "/a?f=j": { cnt: "1", pwr: 5 } });
            await start({ host: meter.host });
            await helper.unload();
            await sleep(2500);
            assert.strictEqual(meter.requests.length, 0);
        });
    });

    describe("model detection", () => {
        it("asks /d once when the device has no /d, not on every poll", async () => {
            meter = await fakeMeter({ "/a?f=j": { cnt: "1", pwr: 5 } }); // /d answers 404
            await start({ host: meter.host });
            await until(() => meter.count("/a?f=j") >= 3, 8000);
            assert.strictEqual(meter.count("/d"), 1);
        });

        it("asks /d once when it answers without a model", async () => {
            meter = await fakeMeter({ "/d": { mac: "aa:bb" }, "/a?f=j": { cnt: "1", pwr: 5 } });
            await start({ host: meter.host });
            await until(() => meter.count("/a?f=j") >= 3, 8000);
            assert.strictEqual(meter.count("/d"), 1);
        });

        it("asks /d again after a temporary error, so a wrong configured model is corrected later", async () => {
            // The configured model (LS110) differs from the real one; /d fails twice, then answers.
            let calls = 0;
            meter = await fakeMeter({
                "/d": () => (++calls <= 2 ? 503 : { model: "LS120" }),
                "/a?f=j": { cnt: "1", pwr: 5 },
                "/e?f=j": [{ pwr: 7 }],
            });
            const { out } = await start({ host: meter.host, model: "LS110" });
            await until(() => meter.count("/d") >= 3, 8000);
            await until(() => meter.count("/e?f=j") >= 1, 4000);
            assert.ok(out);
        });

        it("asks /d again when the device did not answer at all", async () => {
            meter = await fakeMeter({ "/d": "drop", "/a?f=j": "drop" });
            await start({ host: meter.host });
            await until(() => meter.count("/d") >= 3, 8000);
        });

        it("asks /d again after a restart message", async () => {
            meter = await fakeMeter({ "/d": { model: "LS110" }, "/a?f=j": { cnt: "1", pwr: 5 } });
            const { node, out } = await start({ host: meter.host });
            await nextMessage(out);
            assert.strictEqual(meter.count("/d"), 1);
            node.receive({ payload: "restart" });
            await until(() => meter.count("/d") === 2);
        });
    });

    describe("response validation", () => {
        it("treats an LS120 reading without a numeric power as an error", async () => {
            meter = await fakeMeter({ "/d": { model: "LS120" }, "/e?f=j": [] });
            const { node, out } = await start({ host: meter.host, model: "LS120" });
            let sent = 0;
            out.on("input", () => sent++);
            await until(() => meter.count("/e?f=j") >= 1);
            await sleep(300);
            assert.strictEqual(sent, 0);
            assert.match(lastStatus(node).text, /^error/);
        });

        it("treats an LS110 answer that is not a reading (a web page) as an error", async () => {
            meter = await fakeMeter({ "/d": { model: "LS110" }, "/a?f=j": "<html>login</html>" });
            const { node, out } = await start({ host: meter.host });
            let sent = 0;
            out.on("input", () => sent++);
            await until(() => meter.count("/a?f=j") >= 1);
            await sleep(300);
            assert.strictEqual(sent, 0);
            assert.match(lastStatus(node).text, /^error/);
        });

        it("keeps reporting 0 for delivery and return tariffs the meter does not send (unchanged)", async () => {
            meter = await fakeMeter({ "/d": { model: "LS120" }, "/e?f=j": [{ pwr: 100, net: 5000 }] });
            const { out } = await start({ host: meter.host, model: "LS120" });
            const { payload } = await nextMessage(out);
            assert.deepStrictEqual(payload.delivered, { total: 0, tariff1: 0, tariff2: 0 });
            assert.deepStrictEqual(payload.returned, { total: 0, tariff1: 0, tariff2: 0 });
        });

        it("still accepts a power that arrives as a numeric string, and passes it on unchanged", async () => {
            meter = await fakeMeter({ "/d": { model: "LS110" }, "/a?f=j": { cnt: "1", pwr: "250" } });
            const { out } = await start({ host: meter.host });
            const { payload } = await nextMessage(out);
            assert.strictEqual(payload.power, "250");
            assert.strictEqual(payload.powerAbsolute, 250);
        });
    });
});

describe("youless-se discovery", function () {
    this.timeout(15000);

    describe("subnetHosts", () => {
        it("lists the hosts of a /24 except the machine itself", () => {
            const hosts = subnetHosts("192.168.1.10", "255.255.255.0");
            assert.strictEqual(hosts.length, 253);
            assert.strictEqual(hosts[0], "192.168.1.1");
            assert.strictEqual(hosts[hosts.length - 1], "192.168.1.254");
            assert.ok(!hosts.includes("192.168.1.10"));
        });

        it("honours a smaller subnet", () => {
            assert.deepStrictEqual(subnetHosts("192.168.1.130", "255.255.255.252"), ["192.168.1.129"]);
            assert.strictEqual(subnetHosts("192.168.1.130", "255.255.255.128").length, 125);
        });

        it("limits a wider subnet to the /24 around the machine", () => {
            const hosts = subnetHosts("10.1.2.3", "255.255.0.0");
            assert.strictEqual(hosts.length, 253);
            assert.ok(hosts.every((h) => h.startsWith("10.1.2.")));
        });
    });

    it("recognises host-side container networks by interface name", () => {
        for (const name of ["docker0", "br-1a2b3c", "veth12ab", "virbr0"]) assert.ok(isContainerInterface(name), name);
        for (const name of ["eth0", "en0", "wlan0", "enp3s0", "bridge0"]) assert.ok(!isContainerInterface(name), name);
    });

    describe("pingYouLess", () => {
        let meter;
        afterEach(async () => {
            if (meter) await meter.close();
            meter = undefined;
        });

        it("identifies a meter by /d", async () => {
            meter = await fakeMeter({ "/d": { model: "LS120", mac: "aa:bb" } });
            const found = await pingYouLess(meter.host);
            assert.strictEqual(found.model, "LS120");
            assert.strictEqual(found.mac, "aa:bb");
            assert.strictEqual(meter.requests.length, 1);
        });

        it("falls back to the data endpoints when /d does not exist", async () => {
            meter = await fakeMeter({ "/a?f=j": { cnt: "1", pwr: 5 } });
            const found = await pingYouLess(meter.host);
            assert.strictEqual(found.model, "LS110");
        });

        it("ignores a web server that is not a YouLess", async () => {
            meter = await fakeMeter({});
            assert.strictEqual(await pingYouLess(meter.host), null);
            assert.strictEqual(meter.requests.length, 3);
        });

        it("does not try the other endpoints when nothing answers", async () => {
            meter = await fakeMeter({ "/d": "drop", "/a?f=j": "drop", "/e?f=j": "drop" });
            assert.strictEqual(await pingYouLess(meter.host), null);
            assert.strictEqual(meter.requests.length, 1);
        });
    });
});
