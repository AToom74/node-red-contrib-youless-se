"use strict";

const assert = require("assert");
const http = require("http");
const helper = require("node-red-node-test-helper");
const youlessNode = require("../youless-se.js");

helper.init(require.resolve("node-red"));

// Minimal fake YouLess: serves canned JSON per path and records every request.
function fakeMeter(routes) {
    const requests = [];
    const server = http.createServer((req, res) => {
        requests.push({ url: req.url, headers: req.headers });
        const route = routes[req.url];
        if (route === undefined) {
            res.writeHead(404).end();
            return;
        }
        if (typeof route === "number") {
            res.writeHead(route).end();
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

    // Known gaps, tracked as issues. Remove the skip together with the fix.
    describe("known issues", () => {
        it.skip("does not start polling on a node that was closed during the start delay (#11)", async () => {
            meter = await fakeMeter({ "/d": { model: "LS110" }, "/a?f=j": { cnt: "1", pwr: 5 } });
            await start({ host: meter.host });
            await helper.unload();
            await sleep(2500);
            assert.strictEqual(meter.requests.length, 0);
        });

        it.skip("asks /d once when it fails, not on every poll (#12)", async () => {
            meter = await fakeMeter({ "/a?f=j": { cnt: "1", pwr: 5 } }); // /d answers 404
            await start({ host: meter.host });
            await until(() => meter.count("/a?f=j") >= 3, 8000);
            assert.strictEqual(meter.count("/d"), 1);
        });

        it.skip("treats a response without a numeric power as an error (#13)", async () => {
            meter = await fakeMeter({ "/d": { model: "LS120" }, "/e?f=j": [] });
            const { node, out } = await start({ host: meter.host, model: "LS120" });
            let sent = 0;
            out.on("input", () => sent++);
            await until(() => meter.count("/e?f=j") >= 1);
            await sleep(300);
            assert.strictEqual(sent, 0);
            assert.match(lastStatus(node).text, /^error/);
        });
    });
});
