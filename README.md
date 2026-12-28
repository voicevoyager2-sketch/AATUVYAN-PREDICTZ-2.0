# Matchday Value

A football value finder. You pick a date, it checks 36 competitions, runs the numbers, sends every match through five AI agents and produces up to four singles, one double and one ACCA.

**No bet is certain.** The site shows the real win chance and whether the price is worth taking. When nothing is good enough, it says so.

## Free or full

| | Free mode | Full mode |
|---|---|---|
| Keys | The Odds API, football-data.org, Gemini (all have free plans) | API-Football (paid plan) plus one or more AI keys |
| Competitions | 27 of 36, limited each day by 500 free credits a month | All 36 where the provider lists them |
| Bets checked | Full-time result, handicap, total goals | Also double chance, draw no bet, both teams to score, team goals, corners, shots |
| Data | Form and goals for nine competitions | Form, xG, shots, corners, injuries, weather |
| AI | All agents on Gemini, first 12 matches. News search only if Google allows it on your free key | Up to five different AI companies, every match |

The engine uses free mode when `ODDS_API_KEY` is filled in and `API_FOOTBALL_KEY` is empty. Prices for one competition cost 3 credits. The engine spreads your credits over the month and lists any competition it skipped. Checking cup results can cost 2 credits.

Run the site at least every three days, or older results from some leagues must be checked by hand.

In full mode AI calls are billed by each company, and each match makes five. Set `AI_MAX_FIXTURES=10` at first and set a spending limit in every account. API-Football's own free plan does not work well here because it limits seasons and requests.

## Option 1: private, on your computer

1. Install Node.js 22 or newer from https://nodejs.org
2. Copy `.env.example` to `.env` and paste your keys.
3. In this folder run `npm run check` to test the keys, then `npm start`.
4. Open http://localhost:4170, pick a date and press **Analyse this date**.

There is nothing to install with `npm install`.

## Option 2: on GitHub

1. Create a repository and upload everything in this folder, including the hidden `.github` folder. Use the branch name `main`.
2. **Settings > Pages > Source**: choose **GitHub Actions**.
3. **Settings > Secrets and variables > Actions > Secrets**: add your keys with the names from `.env.example`. Never put a key in a file.
4. **Actions > Analyse matches > Run workflow**: enter a date.

It then runs by itself every morning at about 07:20 Nepal time. The button on the site can also start a run. It asks for a GitHub fine-grained token limited to this repository with "Actions: read and write".

A GitHub Pages site can normally be opened by anyone with the address, and on a free account the repository must be public too. **Check the law where you live before publishing.** Betting, and promoting it, is illegal in some countries, Nepal included.

## Settings

All optional, listed in `.env.example`. On GitHub add them under **Variables**.

- `MY_BOOKMAKERS`: only use prices from bookmakers you have, for example `Bet365,Pinnacle`.
- `AI_MAX_FIXTURES`: limit the AI review to the first matches of the day.
- `DOUBLE_MIN_ODDS`, `ACCA_MIN_ODDS`: combined minimum odds, 2 by default.
- `*_MODEL`: change an AI model when a company retires one.

## How the master prompt is followed

The full prompt is in `prompts/master-prompt.md`. Each agent receives its own parts of it word for word, so editing that file changes how the agents work.

| Part | Where it happens |
|---|---|
| 1 Date and Nepal time | Date picker, `engine/config.mjs` |
| 2 The 36 competitions | `engine/competitions.mjs` |
| 3 Fixture discovery, coverage, unique IDs | `engine/run.mjs`; agent A confirms each match with a second source |
| 4 Form and statistics | `engine/football.mjs` |
| 5 Tactics | Agent C |
| 6 Player availability | Injury feed and agent A |
| 7 Context, rest, weather | `engine/football.mjs` and agent A |
| 8 Poisson, Dixon-Coles, xG, form weighting | `engine/math.mjs` |
| 9 All markets | `engine/markets.mjs` |
| 10 Five independent agents | `engine/agents.mjs`, `engine/providers.mjs` |
| 11 Source checking | Agents A and D; unsafe links are removed |
| 12 Match reports A to I | Full report, section D |
| 13 to 16 Comparison and slips | `engine/slips.mjs`; report sections E to I |
| 17 Report sections A to L | Full report page |
| 18 Strict rules | Limits enforced in code and by `npm test` |
| 19 Large days | Batching, caching, limits disclosed in the report |
| 20 Final mission | The whole run |

**In full mode these are not available from the data source, and shown as "unavailable":** big chances, expected assists, crosses, dribbles, carries, progressive passes, final-third entries, set-piece goals, free-kick statistics, defensive errors and pitch condition. Shots markets appear only when a bookmaker in the feed offers them.

## Judging whether it works

The Track record page stores every slip before kickoff and settles it at a level stake. Follow it on paper, without real money, for at least 200 settled slips. If the return is negative after that, the method is not beating the bookmakers and betting more will not fix it.

`npm test` runs the automated tests. `npm run demo` rebuilds the example page, which uses invented teams.

If betting stops being fun: https://www.gamblingtherapy.org
