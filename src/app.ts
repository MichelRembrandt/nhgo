import express, { type RequestHandler } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildServer } from './server.js';
import { requireToken } from './auth.js';

const handleMcp: RequestHandler = async (req, res) => {
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined
    });
    res.on("close", () => {
        transport.close();
        server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
};

/**
 * Builds the Express app. With a token, POST /mcp needs `Authorization: Bearer <token>`
 * and POST /mcp/<token> is accepted as well. Without one, only POST /mcp exists and it is open.
 */
export function createApp(token: string | undefined) {
    const app = express();
    app.use(express.json());
    const auth = requireToken(token);
    app.post("/mcp", auth, handleMcp);
    if (token !== undefined) {
        app.post("/mcp/:token", auth, handleMcp);
    }
    return app;
}
