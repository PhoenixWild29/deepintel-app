# Workstream A4 source findings — 2026-07-11

## Sports Business Journal Europe

No separate current “SBJ Europe” publication or public domain was found. Sports Business Journal publishes international and European coverage through its main `sportsbusinessjournal.com` property, including its public topic index, while full article access remains subscription-oriented. No legitimate dedicated public feed was identified.

Decision: do not add a direct fetcher. Keep the Google News proxy queries for `"Sports Business Journal" Europe sponsorship` and include SBJ in the Lane C license decision. DeepIntel does not fetch subscription article bodies.

## College Football Playoff

`collegefootballplayoff.com` is the official property and has public individual news-release pages plus an official sponsor page. Its News Releases archive is a JavaScript shell: the current list is loaded from `/services/archives.ashx/stories`. The site's robots file explicitly disallows `/services/`, and declares a 30-second crawl delay for allowed paths.

Decision: do not call the disallowed service and do not use a browser to evade the JavaScript wall. Keep the already-shipped Google News queries for `College Football Playoff sponsor` and `CFP official partner`. A direct fetcher can be reconsidered only if CFP publishes an allowed server-rendered index or feed.

## Conduct notes

- Public index pages only; no article-body crawl, login, paywall, CAPTCHA, or headless-browser path.
- Each HTML fetch checks the publisher's robots policy using the honest DeepIntel user agent before requesting the index.
- A robots 401/403/429, server failure, or network failure is fail-closed.
