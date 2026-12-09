import { highlightFurigana } from "./furigana.js";

const ANKI_CONNECT_URL = process.env.ANKI_CONNECT_URL ?? "http://127.0.0.1:8765";
const ANKI_CONNECT_VERSION = 6;

export async function invoke<T = unknown>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const res = await fetch(ANKI_CONNECT_URL, {
        method: "POST",
        body: JSON.stringify({ action, version: ANKI_CONNECT_VERSION, params }),
    }).catch((err: Error) => {
        throw new Error(`Could not reach AnkiConnect at ${ANKI_CONNECT_URL}. Is Anki running? (${err.message})`);
    });

    const { result, error } = (await res.json()) as { result: T; error: string | null };
    if (error) throw new Error(`AnkiConnect error on "${action}": ${error}`);
    return result;
}

// ---------------------------------------------------------------------------
// Note type managed by nhgo. It is created on first use and its templates and
// styling are re-synced once per server start, so nothing has to be set up in
// Anki by hand. Edit the templates/CSS below and restart nhgo to restyle every
// nhgo card (old and new) at once.
// ---------------------------------------------------------------------------

export const MODEL_NAME = "nhgo";
const TEMPLATE_NAME = "Recognition";

export const MODEL_FIELDS = [
    "Word",
    "Word Furigana",
    "Word Meaning",
    "Sentence",
    "Sentence Furigana",
    "Sentence Meaning",
    "Picture",
    "Notes",
] as const;

const FRONT = `<div lang="ja">
<div class="word">{{Word}}</div>
{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}
<hr>
</div>`;

const BACK = `<div lang="ja">
<div class="word">{{furigana:Word Furigana}}</div>
<div class="meaning">{{Word Meaning}}</div>
{{#Sentence Furigana}}<div class="sentence-back">{{furigana:Sentence Furigana}}</div>{{/Sentence Furigana}}
{{#Sentence Meaning}}<div class="sentence-meaning">{{Sentence Meaning}}</div>{{/Sentence Meaning}}
{{#Picture}}<div class="picture">{{Picture}}</div>{{/Picture}}
{{#Notes}}<div class="notes">Note: {{Notes}}</div>{{/Notes}}
</div>`;

const CSS = `.card {
    font-family: "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", "Meiryo", sans-serif;
    font-size: 25px;
    text-align: center;
    color: #ffffff;
    background-color: #2c2c2c;
    line-height: 1.5;
    padding: 0 12px;
}
.word { font-size: 45px; margin-top: 10px; }
.sentence { font-size: 20px; }
.meaning { font-size: 22px; padding-bottom: 18px; }
.sentence-back { font-size: 24px; line-height: 1.9; }
.sentence-meaning { font-size: 19px; color: #d0d0d0; padding-top: 6px; padding-bottom: 10px; }
.picture { font-size: 56px; line-height: 1.2; padding-top: 14px; }
.picture img { max-width: 80%; max-height: 300px; }
.picture img.emoji { height: 150px; width: 150px; max-width: 40vw; max-height: 40vw; margin: 0 2px; vertical-align: middle; }
.notes { font-size: 15px; font-style: italic; color: #999; line-height: 1.4; max-width: 85%; margin: 0 auto; padding-top: 16px; }
.alt { font-size: 18px; color: #aaa; }
b { color: #5b8bd6; }
hr { border: none; border-top: 1px solid #777; margin: 50px 0 20px; }
ruby rt { font-size: 0.45em; }
`;

let modelReady: Promise<void> | null = null;

async function syncModel(): Promise<void> {
    const models = await invoke<string[]>("modelNames");
    if (!models.includes(MODEL_NAME)) {
        await invoke("createModel", {
            modelName: MODEL_NAME,
            inOrderFields: MODEL_FIELDS,
            css: CSS,
            isCloze: false,
            cardTemplates: [{ Name: TEMPLATE_NAME, Front: FRONT, Back: BACK }],
        });
        return;
    }
    const existing = await invoke<string[]>("modelFieldNames", { modelName: MODEL_NAME });
    for (const [index, fieldName] of MODEL_FIELDS.entries()) {
        if (!existing.includes(fieldName)) {
            await invoke("modelFieldAdd", { modelName: MODEL_NAME, fieldName, index });
        }
    }
    const templates = await invoke<Record<string, unknown>>("modelTemplates", { modelName: MODEL_NAME });
    const name = TEMPLATE_NAME in templates ? TEMPLATE_NAME : Object.keys(templates)[0];
    await invoke("updateModelTemplates", {
        model: { name: MODEL_NAME, templates: { [name]: { Front: FRONT, Back: BACK } } },
    });
    await invoke("updateModelStyling", { model: { name: MODEL_NAME, css: CSS } });
}

export function ensureModel(): Promise<void> {
    if (!modelReady) {
        modelReady = syncModel().catch((err) => {
            modelReady = null; // retry on the next call
            throw err;
        });
    }
    return modelReady;
}

// ---------------------------------------------------------------------------
// Field helpers
// ---------------------------------------------------------------------------

const escapeHtml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Wraps the first occurrence of one of `words` in <b>, which the card CSS colours blue. */
function highlight(text: string, words: string[]): string {
    for (const word of words) {
        const i = text.indexOf(word);
        if (word && i >= 0) return `${text.slice(0, i)}<b>${word}</b>${text.slice(i + word.length)}`;
    }
    return text;
}

const hasKanji = (s: string) => /[\u3400-\u9fff々]/.test(s);
const stripFurigana = (s: string) => s.replace(/\[[^\]]*\]/g, "").replace(/\s/g, "");

/** Throws a message the calling LLM can act on when furigana text doesn't match its plain text. */
function checkFurigana(furiganaName: string, furigana: string, plainName: string, plain: string) {
    if (stripFurigana(furigana) !== plain.replace(/\s/g, "")) {
        throw new Error(`${furiganaName} must be exactly ${plainName} ("${plain}") with readings added in brackets; ` +
            `without the brackets it reads "${stripFurigana(furigana)}".`);
    }
    if (hasKanji(plain) && !furigana.includes("[")) {
        throw new Error(`${furiganaName} has no readings. Put the reading of every kanji in brackets ` +
            `after it, with a space before the kanji, e.g. "毎日[まいにち] 勉強[べんきょう]する".`);
    }
}

// ---------------------------------------------------------------------------
// Emoji pictures: each emoji is swapped for a flat OpenMoji colour SVG
// (CC BY-SA 4.0, https://openmoji.org). The SVG is embedded in the field as a
// data: URI rather than stored as a media file, so it shows on every device
// (AnkiMobile, AnkiDroid) without depending on media sync. If it can't be
// downloaded, the native emoji is kept.
// ---------------------------------------------------------------------------

const OPENMOJI_BASE = "https://cdn.jsdelivr.net/npm/openmoji@15/color/svg/";
const MAX_SVG_BYTES = 64 * 1024;

const hexCodes = (s: string) => [...s].map((c) => c.codePointAt(0)!.toString(16).toUpperCase()).join("-");

/** OpenMoji file names are upper-case code points joined by "-"; whether U+FE0F is kept varies, so try both. */
function openmojiCandidates(emoji: string): string[] {
    return [...new Set([hexCodes(emoji), hexCodes(emoji.replace(/\ufe0f/g, ""))])];
}

const svgCache = new Map<string, Promise<string | undefined>>();

/** The OpenMoji SVG for an emoji as a base64 data: URI, or undefined if it isn't available. */
function openmojiDataUri(emoji: string): Promise<string | undefined> {
    let cached = svgCache.get(emoji);
    if (!cached) {
        cached = (async () => {
            for (const code of openmojiCandidates(emoji)) {
                try {
                    const res = await fetch(`${OPENMOJI_BASE}${code}.svg`, { signal: AbortSignal.timeout(10_000) });
                    if (!res.ok) continue;
                    const svg = Buffer.from(await res.arrayBuffer());
                    if (svg.length > MAX_SVG_BYTES || !svg.toString("utf8", 0, 200).includes("<svg")) continue;
                    return `data:image/svg+xml;base64,${svg.toString("base64")}`;
                } catch {
                    // network error: try the next spelling
                }
            }
            return undefined;
        })();
        svgCache.set(emoji, cached);
        cached.then((uri) => { if (!uri) svgCache.delete(emoji); }); // retry failures next time
    }
    return cached;
}

async function emojiImage(emoji: string): Promise<string> {
    if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(emoji)) return escapeHtml(emoji);
    const uri = await openmojiDataUri(emoji);
    return uri ? `<img class="emoji" src="${uri}" alt="${escapeHtml(emoji)}">` : escapeHtml(emoji);
}

async function pictureField(emojis: string): Promise<string> {
    const graphemes = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(emojis.trim())]
        .map((g) => g.segment)
        .filter((g) => g.trim());
    return (await Promise.all(graphemes.map(emojiImage))).join("");
}

const unescapeHtml = (s: string) =>
    s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

/** Emoji text back from a Picture field: images become their alt text, other tags are dropped. */
export function emojisFromPicture(field: string): string {
    return unescapeHtml(
        field
            .replace(/<img\b[^>]*\balt="([^"]*)"[^>]*>/gi, "$1")
            .replace(/<[^>]*>/g, "")
    ).trim();
}

/**
 * Rebuilds the Picture field of nhgo notes from the emoji they hold, embedding the
 * OpenMoji SVGs. Repairs cards whose picture pointed at a media file (nhgo-openmoji-*.svg)
 * that didn't reach another device, and upgrades native emoji when the download works now.
 */
export async function refreshPictures(query: string) {
    const ids = await invoke<number[]>("findNotes", { query: `note:${MODEL_NAME} (${query})` });
    let updated = 0;
    let unchanged = 0;
    const failed: number[] = [];
    for (const note of await notesInfo(ids)) {
        const current = note.fields["Picture"]?.value ?? "";
        const emojis = emojisFromPicture(current);
        if (!emojis) { unchanged++; continue; }
        const picture = await pictureField(emojis);
        if (picture === current) { unchanged++; continue; }
        try {
            await invoke("updateNoteFields", { note: { id: note.noteId, fields: { Picture: picture } } });
            updated++;
        } catch {
            failed.push(note.noteId);
        }
    }
    return { matched: ids.length, updated, unchanged, failed };
}

// ---------------------------------------------------------------------------
// Adding cards
// ---------------------------------------------------------------------------

export interface CardInput {
    deck: string;
    japanese: string;
    emoji: string;
    wordFurigana: string;
    alternativeSpelling?: string;
    sentenceWordForm?: string;
    translation: string;
    sentence?: string;
    sentenceFurigana?: string;
    sentenceTranslation?: string;
    notes?: string;
}

export async function addCard(
    { deck, japanese, emoji, wordFurigana, alternativeSpelling, translation, sentence, sentenceFurigana, sentenceWordForm, sentenceTranslation, notes }: CardInput
): Promise<number> {
    checkFurigana("wordFurigana", wordFurigana, "japanese", japanese);
    if (sentence) {
        if (!sentenceFurigana) {
            throw new Error("sentenceFurigana is required when a sentence is given: " +
                "repeat the sentence with the reading of every kanji in brackets, e.g. \"スポーツはあまり 好[す]きじゃありません。\"");
        }
        checkFurigana("sentenceFurigana", sentenceFurigana, "sentence", sentence);
        if (sentenceWordForm && !sentence.includes(sentenceWordForm)) {
            throw new Error(`sentenceWordForm "${sentenceWordForm}" does not appear in the sentence. ` +
                "Give the word exactly as it is written there, e.g. \"行いました\" for 行う.");
        }
    }
    await ensureModel();
    await invoke("createDeck", { deck });

    const word = escapeHtml(japanese);
    const alt = alternativeSpelling ? escapeHtml(alternativeSpelling) : "";
    // Prefer the exact form used in the sentence (行いました for 行う), then the word itself.
    const targets = [sentenceWordForm ? escapeHtml(sentenceWordForm) : "", word, alt];
    const plainSentence = sentence ? highlight(escapeHtml(sentence), targets) : "";
    const furiSentence = sentenceFurigana
        ? highlightFurigana(escapeHtml(sentenceFurigana), targets, escapeHtml(wordFurigana))
        : plainSentence;

    const fields: Record<(typeof MODEL_FIELDS)[number], string> = {
        "Word": word,
        // Other common spelling (あまり / 余り) is shown small under the word.
        "Word Furigana": escapeHtml(wordFurigana.trim()) + (alt && alt !== word ? `<div class="alt">${alt}</div>` : ""),
        "Word Meaning": escapeHtml(translation),
        "Sentence": plainSentence,
        "Sentence Furigana": furiSentence,
        "Sentence Meaning": sentenceTranslation ? escapeHtml(sentenceTranslation) : "",
        "Picture": await pictureField(emoji),
        "Notes": notes ? escapeHtml(notes) : "",
    };

    return invoke<number>("addNote", {
        note: {
            deckName: deck,
            modelName: MODEL_NAME,
            fields,
            tags: ["ankimcp"],
            options: { allowDuplicate: true, duplicateScope: "deck" },
        },
    });
}

// ---------------------------------------------------------------------------
// Other AnkiConnect helpers exposed as tools
// ---------------------------------------------------------------------------

interface DeckStats {
    name: string;
    new_count: number;
    learn_count: number;
    review_count: number;
    total_in_deck: number;
}

export async function listDecks() {
    const decks = await invoke<string[]>("deckNames");
    const stats = await invoke<Record<string, DeckStats>>("getDeckStats", { decks });
    return Object.values(stats).map((s) => ({
        deck: s.name,
        new: s.new_count,
        learning: s.learn_count,
        due: s.review_count,
        total: s.total_in_deck,
    }));
}

interface NoteInfo {
    noteId: number;
    modelName: string;
    tags: string[];
    fields: Record<string, { value: string; order: number }>;
    cards: number[];
}

async function notesInfo(notes: number[]): Promise<NoteInfo[]> {
    return invoke<NoteInfo[]>("notesInfo", { notes });
}

export async function searchNotes(query: string, limit: number) {
    const ids = await invoke<number[]>("findNotes", { query });
    const info = await notesInfo(ids.slice(0, limit));
    const deckOf = await invoke<Record<string, number[]>>("getDecks", { cards: info.flatMap((n) => n.cards) });
    const deckByCard = new Map<number, string>();
    for (const [deck, cards] of Object.entries(deckOf)) for (const c of cards) deckByCard.set(c, deck);
    return {
        total: ids.length,
        notes: info.map((n) => ({
            noteId: n.noteId,
            noteType: n.modelName,
            deck: deckByCard.get(n.cards[0]),
            tags: n.tags,
            fields: Object.fromEntries(
                Object.entries(n.fields)
                    .sort(([, a], [, b]) => a.order - b.order)
                    .filter(([, f]) => f.value)
                    .map(([k, f]) => [k, f.value])
            ),
        })),
    };
}

export async function updateNote(noteId: number, fields?: Record<string, string>, tags?: string[]) {
    const note: Record<string, unknown> = { id: noteId };
    if (fields) note.fields = fields;
    if (tags) note.tags = tags;
    await invoke("updateNote", { note });
}

export async function deleteNotes(notes: number[]) {
    await invoke("deleteNotes", { notes });
}

export async function tagNotes(notes: number[], add: string[] = [], remove: string[] = []) {
    if (add.length) await invoke("addTags", { notes, tags: add.join(" ") });
    if (remove.length) await invoke("removeTags", { notes, tags: remove.join(" ") });
}

async function cardsOf(notes: number[]): Promise<number[]> {
    return (await notesInfo(notes)).flatMap((n) => n.cards);
}

export async function moveNotes(notes: number[], deck: string) {
    await invoke("createDeck", { deck });
    await invoke("changeDeck", { cards: await cardsOf(notes), deck });
}

export async function setSuspended(notes: number[], suspended: boolean) {
    await invoke(suspended ? "suspend" : "unsuspend", { cards: await cardsOf(notes) });
}

export async function sync() {
    await invoke("sync");
}
