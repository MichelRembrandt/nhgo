import { createApp } from './app.js';
import { readAuthToken } from './auth.js';

const token = readAuthToken();
if (token === undefined) {
    console.error("WARNING: MCP_AUTH_TOKEN is not set, so /mcp is open to anyone who can reach it.");
}

const app = createApp(token);

const port = Number(process.env.PORT ?? 3000);
app.listen(port, "127.0.0.1", () =>
    console.error(`MCP listening on http://127.0.0.1:${port}/mcp${token ? " (token required)" : ""}`)
);
