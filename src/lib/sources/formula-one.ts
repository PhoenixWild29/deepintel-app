// Public Formula 1 latest-news XML. Missing dates use fetch time; article pages
// are never fetched to derive them.
import { createRssSource } from "./rss-source";

export const formulaOneSource = createRssSource({
  source: "formula_one",
  sourceName: "Formula 1",
  feedUrl: "https://www.formula1.com/en/latest/all.xml",
  category: "property",
  tags: ["formula-1", "motorsport"],
  cap: 3,
});

export const fetchFormulaOne = formulaOneSource.fetch;
