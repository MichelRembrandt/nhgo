import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.js";
import { readAuthToken, tokensMatch, MIN_TOKEN_LENGTH } from "../src/auth.js";

const TOKEN = "a".repeat(MIN_TOKEN_LENGTH);
const INIT = {
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
};

function listen(token: string | undefined): Promise<{ server: Server; base: string }> {
    return new Promise(resolve => {
        const server = createApp(token).listen(0, "127.0.0.1", () => {
            const { port } = server.address() as AddressInfo;
            resolve({ server, base: `http://127.0.0.1:${port}` });
        });
    });
}

function post(url: string, headers: Record<string, string> = {}) {
    return fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
        body: JSON.stringify(INIT),
    });
}

let locked: { server: Server; base: string };
let open: { server: Server; base: string };
before(async () => { locked = await listen(TOKEN); open = await listen(undefined); });
after(() => { locked.server.close(); open.server.close(); });

test("rejects /mcp without a token", async () => {
    const res = await post(`${locked.base}/mcp`);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("www-authenticate"), null);
});

test("rejects a wrong bearer token", async () => {
    assert.equal((await post(`${locked.base}/mcp`, { authorization: "Bearer nope" })).status, 404);
});

test("rejects a wrong path token", async () => {
    assert.equal((await post(`${locked.base}/mcp/nope`)).status, 404);
});

test("accepts the bearer token", async () => {
    assert.equal((await post(`${locked.base}/mcp`, { authorization: `Bearer ${TOKEN}` })).status, 200);
});

test("accepts the path token", async () => {
    assert.equal((await post(`${locked.base}/mcp/${TOKEN}`)).status, 200);
});

test("without a token configured, /mcp is open and /mcp/<anything> does not exist", async () => {
    assert.equal((await post(`${open.base}/mcp`)).status, 200);
    assert.equal((await post(`${open.base}/mcp/${TOKEN}`)).status, 404);
});

test("readAuthToken: unset is off, short throws", () => {
    assert.equal(readAuthToken({}), undefined);
    assert.equal(readAuthToken({ MCP_AUTH_TOKEN: "  " }), undefined);
    assert.throws(() => readAuthToken({ MCP_AUTH_TOKEN: "short" }));
    assert.equal(readAuthToken({ MCP_AUTH_TOKEN: TOKEN }), TOKEN);
});

test("tokensMatch", () => {
    assert.ok(tokensMatch(TOKEN, TOKEN));
    assert.ok(!tokensMatch(TOKEN + "x", TOKEN));
    assert.ok(!tokensMatch(undefined, TOKEN));
});
