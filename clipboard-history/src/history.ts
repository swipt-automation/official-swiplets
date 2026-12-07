import { z } from "zod";

export const historyLimit = 10;

export const clipSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  savedAt: z.number().int().nonnegative(),
});

export type Clip = z.infer<typeof clipSchema>;

export function parseHistory(text: string): Clip[] {
  return z.array(clipSchema).max(historyLimit).parse(JSON.parse(text));
}

export function addClip(history: Clip[], clip: Clip): Clip[] {
  if (clip.text.trim() === "" || history[0]?.text === clip.text) {
    return history;
  }
  return [clip, ...history].slice(0, historyLimit);
}
