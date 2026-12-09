import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { addCard, emojisFromPicture, refreshPictures } from "./anki.js";

// Fake network: OpenMoji SVGs on jsDelivr and an AnkiConnect that records calls.
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><circle cx="36" cy="36" r="30"/></svg>';
let calls: { action: string; params: any }[] = [];
let notes: any[] = [];
let openmojiUp = true;

beforeEach(() => {
    calls = [];
    openmojiUp = true;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        if (u.includes("openmoji")) {
            if (!openmojiUp) throw new Error("offline");
            // OpenMoji names ❤️ without FE0F here, to exercise the second spelling.
            return u.endsWith("/2764-FE0F.svg") ? new Response("", { status: 404 }) : new Response(SVG);
        }
        const { action, params } = JSON.parse(String(init!.body));
        calls.push({ action, params });
        const result = ({
            modelNames: ["nhgo"],
            modelFieldNames: ["Word", "Word Furigana", "Word Meaning", "Sentence", "Sentence Furigana", "Sentence Meaning", "Picture", "Notes"],
            modelTemplates: { Recognition: {} },
            addNote: 1,
            findNotes: notes.map((n) => n.noteId),
            notesInfo: notes,
        } as Record<string, unknown>)[action] ?? null;
        return new Response(JSON.stringify({ result, error: null }));
    }) as typeof fetch;
});

const dataUri = `data:image/svg+xml;base64,${Buffer.from(SVG).toString("base64")}`;

test("add_to_anki embeds OpenMoji SVGs as data URIs, no media files", async () => {
    await addCard({ deck: "d", japanese: "人形", wordFurigana: "人形[にんぎょう]", emoji: "🪆❤️", translation: "doll" });
    const picture = calls.find((c) => c.action === "addNote")!.params.note.fields.Picture;
    assert.equal(picture,
        `<img class="emoji" src="${dataUri}" alt="🪆"><img class="emoji" src="${dataUri}" alt="❤️">`);
    assert.ok(!calls.some((c) => c.action === "storeMediaFile"));
});

test("native emoji is kept when OpenMoji can't be reached", async () => {
    openmojiUp = false;
    await addCard({ deck: "d", japanese: "猫", wordFurigana: "猫[ねこ]", emoji: "🐈", translation: "cat" });
    assert.equal(calls.find((c) => c.action === "addNote")!.params.note.fields.Picture, "🐈");
});

test("emojisFromPicture reads old media images, data URIs and plain emoji", () => {
    assert.equal(emojisFromPicture('<img class="emoji" src="nhgo-openmoji-1FA86.svg" alt="🪆">🎍'), "🪆🎍");
    assert.equal(emojisFromPicture(`<img class="emoji" src="${dataUri}" alt="📚">`), "📚");
    assert.equal(emojisFromPicture("😓"), "😓");
});

test("refresh_pictures rewrites old media pictures and skips up-to-date ones", async () => {
    notes = [
        { noteId: 10, fields: { Picture: { value: '<img class="emoji" src="nhgo-openmoji-1FA86.svg" alt="🪆">' } }, cards: [] },
        { noteId: 11, fields: { Picture: { value: `<img class="emoji" src="${dataUri}" alt="📚">` } }, cards: [] },
    ];
    const result = await refreshPictures("deck:*");
    assert.deepEqual(result, { matched: 2, updated: 1, unchanged: 1, failed: [] });
    const update = calls.find((c) => c.action === "updateNoteFields")!.params.note;
    assert.deepEqual(update, { id: 10, fields: { Picture: `<img class="emoji" src="${dataUri}" alt="🪆">` } });
    assert.equal(calls.find((c) => c.action === "findNotes")!.params.query, "note:nhgo (deck:*)");
});
