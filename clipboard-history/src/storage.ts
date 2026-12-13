import { dataDirectory } from "@swipt/api/file-system";

import { type Clip, parseHistory } from "./history";

export function historyFile() {
  return dataDirectory.file("history.json");
}

export async function readHistory(file = historyFile()): Promise<Clip[]> {
  return (await file.stat()) === null ? [] : parseHistory(await file.text());
}
