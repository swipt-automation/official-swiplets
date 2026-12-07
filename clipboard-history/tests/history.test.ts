import { expect, test } from "bun:test";

import { addClip, type Clip, parseHistory } from "../src/history";

function clip(text: string, savedAt: number): Clip {
  return { id: crypto.randomUUID(), text, savedAt };
}

test("keeps only the newest ten clips across persistence", () => {
  let history: Clip[] = [];
  for (let index = 1; index <= 13; index++) {
    history = addClip(history, clip(`Clip ${index}`, index));
  }

  expect(parseHistory(JSON.stringify(history)).map((item) => item.savedAt))
    .toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4]);
});

test("ignores whitespace and consecutive identical samples, keeping original text", () => {
  const entry = clip("Keep this text\n  with spaces  ", 1);
  const history = addClip([], entry);

  expect(addClip(history, clip(" \n ", 2))).toBe(history);
  expect(addClip(history, clip(entry.text, 3))).toBe(history);
  expect(parseHistory(JSON.stringify(history)).at(0)?.text).toBe(entry.text);
});

test("a distinct later copy can appear again", () => {
  const first = clip("A", 1);
  const second = clip("B", 2);
  const third = clip("A", 3);

  expect(addClip(addClip([first], second), third)).toEqual([third, second, first]);
});

test("invalid history fails instead of being treated as empty", () => {
  expect(() => parseHistory("{broken")).toThrow();
  expect(() => parseHistory(JSON.stringify([{ text: "incomplete" }]))).toThrow();
});
