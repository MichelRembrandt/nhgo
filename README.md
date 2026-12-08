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

Furigana use Anki's format: the reading in square brackets right after the kanji, with a space before the kanji. nhgo rejects furigana that don't match the word or sentence (or a `sentenceWordForm` that isn't in the sentence) with an error the calling model can act on. Without `sentenceWordForm`, the word itself (or its alternative spelling) is highlighted when it appears unchanged. When the word is part of a longer kanji group in `sentenceFurigana` (宿泊 in 宿泊料[しゅくはくりょう]), nhgo splits the group's reading using `wordFurigana`, so the right reading sits over the bold word. If the reading can't be split, for example because of a sound change like 一本[いっぽん] for 本[ほん], the whole group is bolded.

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

Run the tests with:

```sh
npm test
```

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

It listens on `http://127.0.0.1:3000/mcp` (localhost only). Set `PORT` to change the port:

```sh
PORT=8080 npm run http
```

The server is stateless: each `POST /mcp` request gets its own server and transport instance. Connect a client to it, for example:

```sh
claude mcp add --transport http nhgo http://127.0.0.1:3000/mcp
```

### Protecting the HTTP endpoint

Set `MCP_AUTH_TOKEN` before exposing the server beyond localhost (for example through a Cloudflare Tunnel). It must be at least 32 characters:

```sh
export MCP_AUTH_TOKEN=$(openssl rand -hex 32)
npm run http
```

With a token set, a request is accepted in one of two ways:

| Client | URL | Credential |
| --- | --- | --- |
| claude.ai custom connector | `https://your-host/mcp/<token>` | Token in the path |
| Claude Code and other clients that can send headers | `https://your-host/mcp` | `Authorization: Bearer <token>` |

```sh
claude mcp add --transport http nhgo https://your-host/mcp --header "Authorization: Bearer $MCP_AUTH_TOKEN"
```

Anything else gets a plain `404`, with no `WWW-Authenticate` header, so Claude treats the server as one without OAuth instead of trying to sign in. Without `MCP_AUTH_TOKEN` the endpoint is open and the server prints a warning.

Treat the connector URL like a password: anyone who has it can use the server. To revoke access, change the token and update the connector.

### MCP Inspector

```sh
npx @modelcontextprotocol/inspector node build/index.js
```

## Tests

```sh
npm test
```

## Project structure

```
src/
  index.ts    # Entry point: connects the server to a stdio transport
  http.ts     # Entry point: serves the MCP server over Streamable HTTP
  app.ts      # Express app and routes for the HTTP transport
  auth.ts     # MCP_AUTH_TOKEN check (path segment or bearer header)
  server.ts   # Builds the MCP server and registers the tools
  modules/
    jisho.ts  # Jisho API client
    furigana.ts  # Parses Anki furigana text and highlights the studied word in it
    anki.ts   # AnkiConnect client, the "nhgo" note type (templates + CSS) and Anki helpers
```

## Notes

- Logging goes to stderr, since stdout is reserved for the MCP protocol in stdio mode.

## Credits

Emoji pictures on Anki cards are [OpenMoji](https://openmoji.org) graphics, the open-source emoji and icon project, licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). nhgo has AnkiConnect download them from jsDelivr into Anki's media folder (as `nhgo-openmoji-*.svg`); if a download fails, the native emoji is used.
