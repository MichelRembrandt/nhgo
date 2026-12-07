import { createHash, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

/** Shortest token accepted, so a weak secret can't be exposed to the internet by accident. */
export const MIN_TOKEN_LENGTH = 32;

/**
 * Reads MCP_AUTH_TOKEN from the environment.
 * Returns undefined when it is unset or empty (auth off), and throws when it is too short.
 */
export function readAuthToken(env: NodeJS.ProcessEnv = process.env): string | undefined {
    const token = env.MCP_AUTH_TOKEN?.trim();
    if (!token) return undefined;
    if (token.length < MIN_TOKEN_LENGTH) {
        throw new Error(
            `MCP_AUTH_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters. ` +
            `Generate one with: openssl rand -hex 32`
        );
    }
    return token;
}

/** Constant-time comparison. Hashing first makes both sides the same length. */
export function tokensMatch(given: string | undefined, expected: string): boolean {
    if (given === undefined) return false;
    const a = createHash("sha256").update(given).digest();
    const b = createHash("sha256").update(expected).digest();
    return timingSafeEqual(a, b);
}

function bearerFrom(header: string | undefined): string | undefined {
    const match = header?.match(/^Bearer\s+(.+)$/i);
    return match?.[1].trim();
}

/**
 * Accepts a request when either:
 * - the route has a `:token` path segment equal to the token (for claude.ai connectors,
 *   which can't send custom headers on most plans), or
 * - the `Authorization: Bearer <token>` header equals the token (for Claude Code and other clients).
 *
 * Rejections answer 404 with no WWW-Authenticate header. A 401 would make Claude start an
 * OAuth discovery flow that this server doesn't support, and 404 doesn't reveal the endpoint.
 * With no token configured, every request is let through.
 */
export function requireToken(token: string | undefined): RequestHandler {
    return (req, res, next) => {
        if (token === undefined) return next();
        const fromPath = req.params?.token as string | undefined;
        const given = fromPath ?? bearerFrom(req.get("authorization"));
        if (tokensMatch(given, token)) return next();
        res.status(404).json({
            jsonrpc: "2.0",
            error: { code: -32001, message: "Not found" },
            id: null,
        });
    };
}
