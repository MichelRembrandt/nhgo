// Helpers for Anki furigana text such as "ホテルの 宿泊料[しゅくはくりょう]が 高[たか]い".
// Anki reads "base[reading]" where the base runs back to the previous space or ">".

/** A piece of furigana text: a kanji group with its reading, or plain text. */
export interface Segment {
    base: string;
    reading?: string;
}

const RUBY = / ?([^ >\[\]]+?)\[([^\]]+)\]/g;

export function parseFurigana(text: string): Segment[] {
    const segments: Segment[] = [];
    let last = 0;
    for (const m of text.matchAll(RUBY)) {
        if (m.index > last) segments.push({ base: text.slice(last, m.index) });
        segments.push({ base: m[1], reading: m[2] });
        last = m.index + m[0].length;
    }
    if (last < text.length) segments.push({ base: text.slice(last) });
    return segments;
}

/** Writes segments back as Anki furigana; every group gets a leading space, which Anki drops. */
export function renderFurigana(segments: Segment[]): string {
    return segments.map((s) => (s.reading === undefined ? s.base : ` ${s.base}[${s.reading}]`)).join("");
}

const isKana = (s: string) => /^[぀-ヿー]+$/.test(s);
const toHiragana = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/**
 * Reading of `text` according to the word's own furigana ("宿泊[しゅくはく]"), when `text`
 * is kana or a run of whole groups from it. Undefined when it can't be known.
 */
function readingOf(text: string, wordFurigana: string): string | undefined {
    if (isKana(text)) return toHiragana(text);
    const segs = parseFurigana(wordFurigana.trim());
    for (let i = 0; i < segs.length; i++) {
        let base = "";
        let reading = "";
        for (let j = i; j < segs.length && base.length < text.length; j++) {
            base += segs[j].base;
            reading += segs[j].reading ?? segs[j].base;
        }
        if (base === text) return toHiragana(reading);
    }
    return undefined;
}

/**
 * Wraps the first occurrence of one of `words` in <b> (coloured blue by the card CSS).
 * When the word covers only part of a kanji group (宿泊 in 宿泊料[しゅくはくりょう]) the
 * group's reading is split around it using the word's own reading from `wordFurigana`:
 * " 宿泊[しゅくはく]</b> 料[りょう]". When that isn't possible (一本[いっぽん] for 本[ほん],
 * a sound change) the whole group is bolded so the reading stays over the right kanji.
 */
export function highlightFurigana(text: string, words: string[], wordFurigana = ""): string {
    const segments = parseFurigana(text);
    const plain = segments.map((s) => s.base).join("");

    for (const word of words) {
        if (!word) continue;
        const start = plain.indexOf(word);
        if (start < 0) continue;
        const end = start + word.length;

        const before: Segment[] = [];
        const bold: Segment[] = [];
        const after: Segment[] = [];
        let pos = 0;
        for (const seg of segments) {
            const s = pos;
            const e = pos + seg.base.length;
            pos = e;
            if (e <= start) { before.push(seg); continue; }
            if (s >= end) { after.push(seg); continue; }

            const pre = seg.base.slice(0, Math.max(0, start - s));
            const post = seg.base.slice(seg.base.length - Math.max(0, e - end));
            const mid = seg.base.slice(pre.length, seg.base.length - post.length);

            if (seg.reading === undefined) {
                if (pre) before.push({ base: pre });
                bold.push({ base: mid });
                if (post) after.push({ base: post });
                continue;
            }
            if (!pre && !post) { bold.push(seg); continue; }

            const midReading = readingOf(mid, wordFurigana);
            const r = seg.reading;
            if (midReading && !post && r.endsWith(midReading) && r.length > midReading.length) {
                before.push({ base: pre, reading: r.slice(0, r.length - midReading.length) });
                bold.push({ base: mid, reading: midReading });
            } else if (midReading && !pre && r.startsWith(midReading) && r.length > midReading.length) {
                bold.push({ base: mid, reading: midReading });
                after.push({ base: post, reading: r.slice(midReading.length) });
            } else {
                bold.push(seg); // can't split the reading: bold the whole group
            }
        }
        return `${renderFurigana(before)}<b>${renderFurigana(bold)}</b>${renderFurigana(after)}`;
    }
    return text;
}
