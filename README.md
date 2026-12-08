# nhgo

A small [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server that helps an MCP client such as Claude study Japanese. It looks words up on Jisho, adds nicely styled flashcards to Anki and manages your Anki notes and decks through AnkiConnect.

It runs over stdio or Streamable HTTP and is written in TypeScript.

## Tools

| Tool | Inputs | Description |
| --- | --- | --- |
| `lookup` | `word` | Looks up a Japanese word on [Jisho](https://jisho.org) and returns the raw result as JSON. |
| `add_to_anki` | `deck`, `japanese`, `wordFurigana`, `emoji`, `translation`, optional `alternativeSpelling`, `sentence` + `sentenceFurigana` (required together), `sentenceWordForm`, `sentenceTranslation`, `notes` | Adds a card using nhgo's own dark "nhgo" note type (word + highlighted sentence on the front; meaning, furigana sentence, translation, emoji and note on the back). |
| `list_decks` | | Lists decks with new / learning / due / total counts. |
| `search_notes` | `query`, `limit` | Searches notes with Anki search syntax and returns ids, deck, tags and fields. |
| `update_note` | `noteId`, `fields`, `tags` | Changes fields and/or replaces tags of a note. |
| `delete_notes` | `noteIds` | Permanently deletes notes. |
| `tag_notes` | `noteIds`, `add`, `remove` | Adds and/or removes tags. |
| `move_notes` | `noteIds`, `deck` | Moves notes' cards to another deck. |
| `suspend_notes` | `noteIds`, `suspend` | Suspends or unsuspends notes. |
| `sync` | | Syncs the collection with AnkiWeb. |

### `add_to_anki`

| Input | Required | Shown | Example |
| --- | --- | --- | --- |
| `deck` | yes | | `Japanese` (created if missing) |
| `japanese` | yes | front, large | `行う` |
| `wordFurigana` | yes | back, word with readings | `行[おこな]う` |
| `emoji` | yes | back, as picture | `🎍` |
| `translation` | yes | back | `to carry out, to hold` |
| `alternativeSpelling` | no | back, small under the word | `余り` for あまり |
| `sentence` | no | front | `式を行いました。` |
| `sentenceFurigana` | with `sentence` | back | `式[しき]を 行[おこな]いました。` |
| `sentenceWordForm` | when the word is conjugated in the sentence | highlights the word in blue | `行いました` |
| `sentenceTranslation` | with `sentence` | back | `We held the ceremony.` |
| `notes` | no | back, small italic | usage note |

Furigana use Anki's format: the reading in square brackets right after the kanji, with a space before the kanji. nhgo rejects furigana that don't match the word or sentence (or a `sentenceWordForm` that isn't in the sentence) with an error the calling model can act on. Without `sentenceWordForm`, the word itself (or its alternative spelling) is highlighted when it appears unchanged.

Requires Anki to be running with the [AnkiConnect](https://ankiweb.net/shared/info/2055492159) add-on (listening on `127.0.0.1:8765`). nhgo creates the "nhgo" note type on first use and re-applies its templates and CSS (defined in `src/modules/anki.ts`) once per server start, so there is nothing to set up in Anki. The AnkiConnect URL can be overridden with `ANKI_CONNECT_URL`.

## Requirements

- Node.js 20.12 or newer
- npm

## Setup

```sh
npm install
npm run build
```

The build compiles `src/` to `build/`.

## Usage

The server supports two transports: stdio (the default, normally launched by an MCP client) and Streamable HTTP.

### Claude Desktop

Add it to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "nhgo": {
      "command": "node",
      "args": ["/absolute/path/to/nhgo/build/index.js"]
    }
  }
}
```

### Claude Code

```sh
claude mcp add nhgo -- node /absolute/path/to/nhgo/build/index.js
```

### HTTP

Start the HTTP server (no build needed, it uses `tsx`):

```sh
npm run http
```

It listens on `http://127.0.0.1:3000/mcp` (localhost only). Set `PORT` to change the port and `HOST` to change the bind address:

```sh
PORT=8080 npm run http
```

The server is stateless: each `POST /mcp` request gets its own server and transport instance. `GET` and `DELETE` on `/mcp` return `405 Method Not Allowed`, since there is no SSE stream or session. Connect a client to it, for example:

```sh
claude mcp add --transport http nhgo http://127.0.0.1:3000/mcp
```

### Docker with Cloudflare Tunnel

`docker-compose.yml` runs two containers: `nhgo` (the HTTP server, built from the `Dockerfile`) and `cloudflared`, which connects to a Cloudflare Tunnel and forwards public traffic to `http://nhgo:3000`. No port is opened to your network; the only published port is `127.0.0.1:3000` on the host, for local testing.

1. Create a tunnel in Cloudflare Zero Trust and copy its token.
2. In the Cloudflare tunnel settings, add a public hostname whose service is `http://nhgo:3000`.
3. Copy `.env.example` to `.env` and set `TUNNEL_TOKEN` and `MCP_AUTH_TOKEN`.
4. Start it:

   ```sh
   docker compose up -d --build
   ```

5. Check it locally: `curl -i http://127.0.0.1:3000/mcp` should return `405`.

Set `MCP_AUTH_TOKEN` before exposing the hostname, so the endpoint isn't open to anyone who finds the URL.

#### Anki

The container reaches AnkiConnect on the Docker host through `host.docker.internal` (mapped to the host by `extra_hosts`). Override it with `ANKI_CONNECT_URL` in `.env`.

AnkiConnect only listens on `127.0.0.1` by default, which the container can't reach. In Anki, open Tools > Add-ons > AnkiConnect > Config and set:

```json
"webBindAddress": "0.0.0.0"
```

Then restart Anki. This makes AnkiConnect reachable from your local network too, so keep port `8765` closed in the host firewall to anything but the Docker bridge (for example, `sudo ufw allow from 172.16.0.0/12 to any port 8765` followed by a deny rule for that port). nhgo calls AnkiConnect from the server, not a browser, so `webCorsOriginList` doesn't need changing.

### MCP Inspector

```sh
npx @modelcontextprotocol/inspector node build/index.js
```

## Project structure

```
src/
  index.ts    # Entry point: connects the server to a stdio transport
  http.ts     # Entry point: serves the MCP server over Streamable HTTP (Express)
  server.ts   # Builds the MCP server and registers the tools
  modules/
    jisho.ts  # Jisho API client
    anki.ts   # AnkiConnect client, the "nhgo" note type (templates + CSS) and Anki helpers
Dockerfile          # Multi-stage image running build/http.js
docker-compose.yml  # nhgo + cloudflared
.env.example        # Settings for docker compose
```

## Notes

- Logging goes to stderr, since stdout is reserved for the MCP protocol in stdio mode.

## Credits

Emoji pictures on Anki cards are [OpenMoji](https://openmoji.org) graphics, the open-source emoji and icon project, licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). nhgo has AnkiConnect download them from jsDelivr into Anki's media folder (as `nhgo-openmoji-*.svg`); if a download fails, the native emoji is used.
