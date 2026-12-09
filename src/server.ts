import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { fetchJisho } from './modules/jisho.js';
import {
    addCard, refreshPictures, listDecks, searchNotes, updateNote, deleteNotes, tagNotes, moveNotes, setSuspended, sync, MODEL_FIELDS
} from './modules/anki.js';

const text = (text: string) => ({ content: [{ type: "text" as const, text }] });

export function buildServer() {
    const server = new McpServer({
        name: "nhgo",
        version: "1.0.0"
    });

    server.registerTool(
        'lookup',
        {
            title: 'Lookup word on Jisho',
            description: 'Lookup a japanese word on the online dictionary Jisho',
            inputSchema: {
                word: z.string().min(1).max(10)
                    .describe('Japanese word to look up, written in kanji, hiragana or katakana')
            },
            annotations: {
                readOnlyHint: true
            }
        },
        async ({ word }) => text(JSON.stringify(await fetchJisho(word)))
    );

    server.registerTool(
        'add_to_anki',
        {
            title: 'Add card to anki',
            description: 'Add a flash card with a japanese phrase or word to the specified anki deck. ' +
                'Always provide furigana: wordFurigana for the word, and sentenceFurigana whenever you give a sentence. ' +
                'When the word appears conjugated or otherwise changed in the sentence, also give sentenceWordForm.',
            inputSchema: {
                deck: z.string().min(1).max(20)
                    .describe('Title of the deck the card will be added to'),
                japanese: z.string().min(1).max(20)
                    .describe('Japanese word or phrase that will be studied - in kanji, hiragana or katakana'),
                emoji: z.string().min(1).max(5).describe('(Combination of) emoji(s) representing the Japanese word'),
                wordFurigana: z.string().min(1).max(60).describe(
                    'REQUIRED furigana for the word, in Anki furigana format: the word with the hiragana reading of ' +
                    'each kanji (group) in square brackets right after it, e.g. "勉強[べんきょう]", "食[た]べる", ' +
                    '"日本語[にほんご]". Use the reading that fits the sentence. For a word without kanji, repeat it as is ("あまり"). ' +
                    'Removing the brackets must give back exactly the japanese field. Shown on the back of the card'
                ),
                alternativeSpelling: z.string().min(1).max(20).optional().describe(
                    'Optional other common spelling, e.g. the kanji form 余り for a word usually written あまり. Shown small under the word'
                ),
                translation: z.string().min(1).max(120).describe(
                    'English translation of the word or phrase. ' +
                    'If there are synonyms, limit to one or two of the most straight forward translation(s).' +
                    'If a sentence is provided, the translation should be the correct translation in the context of the sentence.'
                ),
                sentence: z.string().min(1).max(200).optional().describe(
                    'Optional Japanese sentence (plain, no readings) giving the context in which the word was encountered. ' +
                    'Shown on the front of the card together with the word'
                ),
                sentenceFurigana: z.string().min(1).max(400).optional().describe(
                    'REQUIRED when a sentence is given: the same sentence in Anki furigana format, ' +
                    'where every kanji (group) is followed by its hiragana reading in square brackets and preceded by a space, ' +
                    'e.g. "スポーツはあまり 好[す]きじゃありません。" or "私[わたし]は 日本語[にほんご]を 勉強[べんきょう]する". ' +
                    'Removing the brackets and spaces must give back exactly the sentence. Shown on the back of the card'
                ),
                sentenceWordForm: z.string().min(1).max(40).optional().describe(
                    'The word exactly as it is written in the sentence, used to highlight it there. ' +
                    'Provide it whenever the sentence uses a different form than the japanese field, ' +
                    'e.g. "行いました" for 行う, "植えて" for 植える, "高かった" for 高い. Must appear verbatim in the sentence. ' +
                    'Can be left out when the word appears unchanged'
                ),
                sentenceTranslation: z.string().min(1).max(300).optional().describe(
                    'Include if a sentence was provided. Shown on the back of the card'
                ),
                notes: z.string().min(1).max(300).optional().describe(
                    'Optional short usage note (nuance, common collocation, grammar). Shown at the bottom of the back'
                )
            }
        },
        async (card) => text(`Added card (note id ${await addCard(card)})`)
    );

    const noteIds = z.array(z.number().int()).min(1).max(500).describe('Anki note ids, e.g. from search_notes');
    const json = (value: unknown) => text(JSON.stringify(value));

    server.registerTool(
        'list_decks',
        {
            title: 'List Anki decks',
            description: 'List all Anki decks with their number of new, learning, due and total cards',
            inputSchema: {},
            annotations: { readOnlyHint: true }
        },
        async () => json(await listDecks())
    );

    server.registerTool(
        'search_notes',
        {
            title: 'Search Anki notes',
            description: 'Search notes using Anki search syntax and return their id, deck, tags and fields. ' +
                'Examples: \'deck:Japanese\', \'Word:食べる\', \'tag:ankimcp added:7\', \'deck:Japanese is:due\', \'note:nhgo rated:1:1\'',
            inputSchema: {
                query: z.string().min(1).max(200).describe('Anki search query'),
                limit: z.number().int().min(1).max(100).default(20).describe('Maximum number of notes to return')
            },
            annotations: { readOnlyHint: true }
        },
        async ({ query, limit }) => json(await searchNotes(query, limit))
    );

    server.registerTool(
        'update_note',
        {
            title: 'Update Anki note',
            description: 'Change fields and/or replace the tags of an existing note. ' +
                `Cards made by add_to_anki use the "nhgo" note type with fields: ${MODEL_FIELDS.join(', ')}. ` +
                'Fields are HTML; wrap the studied word in <b> to highlight it in blue.',
            inputSchema: {
                noteId: z.number().int().describe('Id of the note to update'),
                fields: z.record(z.string(), z.string()).optional().describe('Field name to new value; omitted fields are left unchanged'),
                tags: z.array(z.string()).optional().describe('Full new list of tags (replaces the existing tags)')
            }
        },
        async ({ noteId, fields, tags }) => {
            await updateNote(noteId, fields, tags);
            return text(`Updated note ${noteId}`);
        }
    );

    server.registerTool(
        'delete_notes',
        {
            title: 'Delete Anki notes',
            description: 'Permanently delete notes and all their cards and review history. Confirm with the user first.',
            inputSchema: { noteIds },
            annotations: { destructiveHint: true }
        },
        async ({ noteIds }) => {
            await deleteNotes(noteIds);
            return text(`Deleted ${noteIds.length} note(s)`);
        }
    );

    server.registerTool(
        'tag_notes',
        {
            title: 'Add or remove tags',
            description: 'Add and/or remove tags on notes',
            inputSchema: {
                noteIds,
                add: z.array(z.string().regex(/^\S+$/)).optional().describe('Tags to add (no spaces)'),
                remove: z.array(z.string().regex(/^\S+$/)).optional().describe('Tags to remove (no spaces)')
            }
        },
        async ({ noteIds, add, remove }) => {
            await tagNotes(noteIds, add, remove);
            return text(`Updated tags on ${noteIds.length} note(s)`);
        }
    );

    server.registerTool(
        'move_notes',
        {
            title: 'Move notes to deck',
            description: 'Move all cards of the given notes to another deck, creating it if needed',
            inputSchema: {
                noteIds,
                deck: z.string().min(1).max(100).describe('Target deck name (use "::" for subdecks)')
            }
        },
        async ({ noteIds, deck }) => {
            await moveNotes(noteIds, deck);
            return text(`Moved ${noteIds.length} note(s) to ${deck}`);
        }
    );

    server.registerTool(
        'suspend_notes',
        {
            title: 'Suspend or unsuspend notes',
            description: 'Suspend notes (they stop showing up in reviews) or unsuspend them again',
            inputSchema: {
                noteIds,
                suspend: z.boolean().default(true).describe('true to suspend, false to unsuspend')
            }
        },
        async ({ noteIds, suspend }) => {
            await setSuspended(noteIds, suspend);
            return text(`${suspend ? 'Suspended' : 'Unsuspended'} ${noteIds.length} note(s)`);
        }
    );

    server.registerTool(
        'refresh_pictures',
        {
            title: 'Refresh card pictures',
            description: 'Rebuild the emoji picture on existing nhgo cards with embedded OpenMoji images. ' +
                'Use it to repair cards whose picture shows as missing on another device, or to upgrade cards that show a plain emoji.',
            inputSchema: {
                query: z.string().min(1).max(200).default('deck:*')
                    .describe('Anki search to limit which nhgo notes are refreshed, e.g. "deck:Japanese" or "added:7". Defaults to all')
            }
        },
        async ({ query }) => json(await refreshPictures(query))
    );

    server.registerTool(
        'sync',
        {
            title: 'Sync Anki',
            description: 'Sync the local Anki collection with AnkiWeb',
            inputSchema: {}
        },
        async () => {
            await sync();
            return text('Synced with AnkiWeb');
        }
    );

    return server;
}
