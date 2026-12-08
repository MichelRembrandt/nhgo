import { test } from "node:test";
import assert from "node:assert/strict";
import { highlightFurigana } from "./furigana.js";

// What Anki's {{furigana:}} filter does with the text (same regex as Anki).
const anki = (s: string) => s.replace(/ ?([^ >]+?)\[(.+?)\]/g, "<ruby>$1<rt>$2</rt></ruby>");
const ruby = (base: string, reading: string) => `<ruby>${base}<rt>${reading}</rt></ruby>`;

test("word at the start of a kanji group: reading is split", () => {
    const out = highlightFurigana("ホテルの 宿泊料[しゅくはくりょう]が 高[たか]い。", ["宿泊"], "宿泊[しゅくはく]");
    assert.equal(anki(out), `ホテルの<b>${ruby("宿泊", "しゅくはく")}</b>${ruby("料", "りょう")}が${ruby("高", "たか")}い。`);
});

test("word at the end of a kanji group: reading is split", () => {
    const out = highlightFurigana("秋田県[あきたけん]に 行[い]く。", ["県"], "県[けん]");
    assert.equal(anki(out), `${ruby("秋田", "あきた")}<b>${ruby("県", "けん")}</b>に${ruby("行", "い")}く。`);
});

test("sound change (一本 = いっぽん, 本 = ほん): whole group is bolded", () => {
    const out = highlightFurigana("ペンを 一本[いっぽん]ください。", ["本"], "本[ほん]");
    assert.equal(anki(out), `ペンを<b>${ruby("一本", "いっぽん")}</b>ください。`);
});

test("word in the middle of a group: whole group is bolded", () => {
    const out = highlightFurigana("東京都庁[とうきょうとちょう]", ["京都"], "京都[きょうと]");
    assert.equal(anki(out), `<b>${ruby("東京都庁", "とうきょうとちょう")}</b>`);
});

test("conjugated form spanning a group and okurigana", () => {
    const out = highlightFurigana("式[しき]を 行[おこな]いました。", ["行いました", "行う"], "行[おこな]う");
    assert.equal(anki(out), `${ruby("式", "しき")}を<b>${ruby("行", "おこな")}いました</b>。`);
});

test("kana word in plain text", () => {
    const out = highlightFurigana("スポーツはあまり 好[す]きじゃありません。", ["あまり"], "あまり");
    assert.equal(anki(out), `スポーツは<b>あまり</b>${ruby("好", "す")}きじゃありません。`);
});

test("word made of several groups", () => {
    const out = highlightFurigana("毎日[まいにち] 日本[にほん] 語[ご]を 話[はな]す。", ["日本語"], "日本語[にほんご]");
    assert.equal(anki(out), `${ruby("毎日", "まいにち")}<b>${ruby("日本", "にほん")}${ruby("語", "ご")}</b>を${ruby("話", "はな")}す。`);
});

test("word not in the sentence: text unchanged", () => {
    const text = "猫[ねこ]が 好[す]き。";
    assert.equal(highlightFurigana(text, ["犬"], "犬[いぬ]"), text);
});
