import { createHtmlIndexSource } from "./html-index-source";

export const usopcSource = createHtmlIndexSource({
  source: "usopc",
  sourceName: "USOPC Press Releases",
  indexUrl: "https://www.usopc.org/press-releases",
  pathPattern: /^\/news\/20\d{2}\//i,
  cap: 3,
  priorityCategory: "deals",
  tags: ["usopc", "olympics"],
});

export const fetchUsopc = usopcSource.fetch;
