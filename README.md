# Trading Atlas

An offline paper tournament for Node.js 22 or newer. All inputs live in `data/cache`. The default seed is `atlas-26`; replays are not stored in the repository, and the server builds each one on demand in a few seconds. No installation, keys, order routing or external services are required.

## Run locally

```sh
npm start
```

Open [Trading Atlas](http://127.0.0.1:3000), select an arena and choose **Start tournament**. The whole market is preselected. Use Tab to reach the choices, arrow keys to switch and Enter to submit. Each game opens paused at round 1. Use the transport controls to play or skip to the champion. Select a field cell, leaderboard name or tape participant for their history. The field supports arrow keys and Enter. The tape loads 100 fills at a time.

**Change arena** returns to the picker. A link like [Bitcoin only](http://127.0.0.1:3000/?arena=BTC) opens that arena directly. Reloading preserves the arena and resets playback to round 1. The server binds to loopback. Use `PORT=4000 npm start` to change the port. Stop with Ctrl+C.

### Arena IDs

Use a class ID below or a single uppercase ticker from its row. The 37 choices share a strict allowlist. Unknown, empty and repeated arena values fail validation.

| Selection | ID | Instruments |
| --- | --- | --- |
| Whole market | `all` | All 32 below |
| Crypto | `crypto` | BTC ETH SOL BNB XRP DOGE ADA AVAX LINK LTC TRX SUI |
| Stocks | `stocks` | AAPL MSFT NVDA TSLA AMZN GOOGL META AMD NFLX COIN PLTR JPM XOM |
| Commodities | `commodities` | GLD (gold), SLV (silver), USO (oil) |
| Indices and bonds | `indices` | SPY QQQ IWM TLT |

Commodity and index choices use the supplied US-listed ETFs, including their original fees and hours.

### CLI and verification

```sh
npm test
npm run tournament
npm run tournament -- --arena BTC
npm run tournament -- --arena stocks
npm run tournament -- my-seed
npm run tournament -- my-seed --arena GLD
```

The CLI is optional. Each run replaces one disk replay in `replay/`. Restart the server after generating a custom seed and select the matching arena. All other arenas use `atlas-26`. Links select the arena only, so a custom seed depends on which CLI replay the server has.

The CLI prints individual fills, total cost components, counts of profitable agents before and after costs, and the elimination breakdown. Positive counts use each account’s cumulative marked market P&L through exit or the final mark, with execution costs and financing subtracted for the net count. Transfers and debt relief never count as trading profit.

While serving, run `node verify.js` for the whole market or `node verify.js TSLA` for a specific arena in another terminal with the same PORT. This checks the HTML and assets, walks all rounds and fills over HTTP, verifies balances and cache reuse, and runs the picker and replay against a simulated DOM. It does not evaluate CSS or render pixels.

## Did they make money?

Choose **Did they make money?** above the replay, or open [the whole-market report](http://127.0.0.1:3000/?arena=all#money) or [the BTC report](http://127.0.0.1:3000/?arena=BTC#money). The view shows final results even if the replay is paused early. Search by name, symbol or family. Click a row, a featured agent or a scatter point for details. The chart highlights the top 100 selected in January–June.

```sh
npm run report
npm run report -- --arena BTC
npm run report -- my-seed --arena stocks
```

The CLI uses the default seed unless one is supplied. It builds in memory without replacing a saved tournament. The HTTP report at `/report?arena=BTC` uses the same locked profiles and seed as the served replay. An agent dialog loads the report on demand and labels final statistics separately from the current replay round. A worker thread computes reports from a private replay copy. The replay and report caches each keep three arenas in memory, with least-recently-used eviction, separate job queues and shared work for simultaneous requests for one arena. No report files are written.

### Survival and trading profit

The **champion** survives all 1,000 rounds. The **best trader** has the highest net trading profit in USDT among everyone, including eliminated agents. Ties retain the lower numeric ID. Rounds survived exclude the elimination round. Profit includes the trading results of that round and any forced exit costs. Final balances include inherited capital, which can dominate the champion’s equity.

- Net trading profit is the final mark or pre-transfer estate less 1,000 USDT, inherited principal and any bad-debt relief. Gross adds execution costs and financing back. Profits earned while trading inherited capital still count.
- The board also compounds each round’s pre-transfer equity divided by opening equity, then subtracts one from the product. A zero balance after bankruptcy gives a total loss. The calculation excludes incoming gifts from that round’s growth and includes them in the next round’s starting balance. A trader can make money in USDT despite a negative compounded percentage if gains occur when the account is larger.
- These are descriptive tournament results. No rank or evaluation is sent back to trading or elimination. The Part 1 JSON manifest and binary book hashes for whole market and BTC are pinned in `report.test.js` and tested before and after analysis.

### Standalone selection and test

All 1,000 locked strategies start again with separate 1,000 USDT accounts. They share the arena’s price clock, order logic, impact, spread, fees, financing and portfolio maintenance rules. There are no deaths, transfers or idle penalties. A bankrupt account stays at zero. Evaluation continues beyond the tournament’s 1,000 rounds through the last cached bars on December 14, 2026, including any final marks after the last common decision.

The fixed selection period starts January 1. The boundary is **July 1, 2026 at 00:00 UTC**, after the last completed June bar and before July opening orders. If the boundary lies between price updates, its mark includes elapsed financing through midnight. Open positions and the original decision cadence carry straight through. Selection return is boundary equity divided by 1,000 minus one. Test return is final equity divided by boundary equity minus one. An account already at zero at the split has zero further change and is counted as a non-positive 0% test return.

The top 100, middle 800 and bottom 100 are formed solely by descending standalone selection returns, using numeric ID to break ties. Means and medians weight strategies equally. The positive share counts strictly positive net test returns. Spearman correlation uses average ranks for ties over the entire field. An undefined correlation cannot pass.

**Held up** requires every check below on unrounded values. Otherwise the verdict is **Did not hold up**.

1. The top 100 median test return exceeds zero after costs.
2. It exceeds the median test return for all 1,000 accounts.
3. Spearman rank correlation between selection and test returns is positive and at least 0.1.

The test benchmarks are cash earning 0% and a 1,000 USDT equal-weight basket. Each instrument gets the same cash budget including spread, impact and fees at its first available July open. The basket holds to the final mark without rebalancing or an exit charge. The benchmarks provide context and are not additional verdict checks.

With 1,000 strategies some will look good by luck alone. The split tests persistence within one short market regime. The strategies can share signals and exposures, and their results are not independent bets. Tournament calendars differ between arenas. A past paper replay is neither real trading nor financial advice.

## Parameters chosen before the 2026 run

These ranges were set before running the carry engine. The old one-hour round trip cost roughly 6 basis points, often too much for the signal to cover. Over days the typical absolute move can be many times larger. A larger move alone creates no predictive edge. No range was selected using the new replay.

| Locked setting | Reason |
| --- | --- |
| Lookback of 3–20 trading days, uniform whole days | Three days smooths single-hour noise. Twenty gives about a trading month while leaving space for a prior close within December. |
| 24 bars per crypto day, 7 per US session | December has 744 closed bars per coin and 146–150 per US symbol (minimum 146 for QQQ). Even 20 days plus a reference close needs only 481 or 141 bars. |
| Review every 24–72 rounds for crypto, 7–21 for US-only, 5–15 for whole market, uniform integers | These clocks give roughly one to three trading days between decisions. Whole market gets about five windows per US trading day. Different schedules spread turnover. |
| No-trade band of 3–10 percentage points of equity in one-point steps | Ignore small allocation drift and routine inheritance while still allowing material resizes and reversals. |
| Gross limit of 0.65–2.00× in 0.01 steps | Retain the original mix of conservative and leveraged profiles, with headroom below the 2.2× maintenance threshold. The limit applies to targets. Cash is allowed. |
| Existing 13 families (7 on one symbol), uniform draws, 3–11 markets capped by availability, two for Pairs and three for Parity | Retain diverse selection rules and the leg counts their portfolio constructions require. |
| Fast mean at one quarter of the slow lookback and Adaptive efficiency threshold 0.32 | Keep the existing separation of fast and slow horizons and the December-only mode rule for comparability. |
| 24-round return window and 10% average gross exposure floor | The tournament rules smooth one-round shocks while ranking cash hiding behind active risk. |

## Tournament

1,000 agents each start with 1,000 USDT. The opener is scored without a death. Each of rounds 2–1,000 eliminates one agent. A survivor holds cash and signed fractional positions. The last survivor owns the final marked pool, including any remaining positions. There is no hypothetical closing fee on that open inventory.

### Decisions and portfolio state

- The engine first reviews each strategy in round 1, then every locked cadence thereafter. A policy returns distinct pairs of symbol and signed fraction of its leverage limit. Absolute fractions may total anywhere from zero to one. For example, a weight of −0.5 under a 1.6× limit targets a short worth 80% of equity. Empty targets mean cash. Between reviews units carry without a trade.
- The built-in rules usually use the full limit when a signal exists. Insufficient closed history on any required symbol or a zero directional signal means flat at review. Lookbacks use the most recent available bars, with an extra prior close for changes. They do not fill gaps or borrow history from another arena.
- After commitment, the opening print determines the change in units needed to reach the target. For a nonzero target within the agent's band of the current signed weight, the engine keeps the units. An omitted symbol or explicit zero closes completely. A reversal is one net order. Price drift or inherited cash can put even an unchanged target outside its band by the next review.
- Simultaneous opens use the same pre-fill equity. Staggered opens use equity at each respective print. Old and new legs may briefly overlap, so actual gross exposure can exceed a target limit and trigger maintenance. There is no free crossing between agents.
- The trade tape counts actual one-sided fills, including forced exits. A resize or reversal is one fill. Positions, financing and costs remain visible in the agent dialog. The field colors reflect marked round returns before inheritance, with thresholds at ±0.2% and ±1%.

### Elimination order

For round t, let B be the previous settlement equity including transfers (1,000 initially), and E the marked equity after costs and financing, before the current inheritance and before any elimination fee. Round trading P&L is E − B. The trailing score compounds the last 24 growth factors E/B, or all available factors early on, then subtracts one. A gift enters the next denominator without becoming a trading gain. Average exposure is the arithmetic mean of round-end absolute marked notional divided by E over the same rounds.

1. Bankrupt agents go first, earliest bankruptcy round first. Shortfalls are written off once and the accounts wait flat at zero. Their displayed return is −100%. A bankrupt estate is zero, so queued accounts receive no transfers while bankruptcies are being processed.
2. An agent averaging strictly below 10% gross exposure ranks behind every active agent. Among idle agents, the least exposed loses.
3. Otherwise the lowest compounded trading return loses. For any remaining tie in the applicable category, the lowest lifetime trading profit after costs loses, then the smallest numeric ID.

The chosen loser sells all positions at current marks with normal costs. Its net cash estate is split equally among survivors. The death card reports the selection score. The death log includes the final exit cost in round P&L. The final equity curve point for a dead agent is its estate just before transfer.

## Strategy freeze

Before the first order, every agent locks one strategy for its entire lifetime. The lock covers the family, ordered market list, lookback days and per-symbol bar counts, leverage limit, review cadence, no-trade band and all other profile fields, including the Adaptive mode and its selection threshold. Prices can change a signal, position direction, size or which eligible market wins a ranking. They cannot change the rule. Each detail dialog shows **Strategy locked at start**, the parameters and the first 12 characters of the verified fingerprint.

### How the lock works

- The engine resolves every mode before calling any policy. It recursively freezes the roster, profiles and nested arrays with `Object.freeze`. Custom policies receive frozen read-only views with write traps, so even non-strict assignments and `Reflect.set` throw a `TypeError`. Orders outside the agent's locked markets are rejected. Policy hooks remain trusted code responsible for implementing their declared rule.
- `freeze.js` computes a SHA-256 fingerprint of each complete JSON profile at startup. Symbol order matters because it breaks ranking ties. After the last settlement the engine recomputes and checks every fingerprint, including eliminated agents and any policy views. A mismatch aborts the run. The server rechecks fingerprints before serving a book. It regenerates older or unversioned CLI replays in memory using their original seed.
- `freeze.test.js` captures a fresh fingerprint on every policy call for all 1,000 agents in whole market and BTC. It checks scheduled reviews through elimination or victory, including reviews preempted by forced liquidation, compares Adaptive orders with the selected rule, changes future prices and volume, and attempts profile mutations. The agent endpoint returns the full profile and fingerprint at any replay round.

### Fixed modes

**Adaptive** makes one decision for all its markets using only bars closed by the first decision and no later than 00:00 UTC on January 1, 2026. For each symbol it divides the absolute net close change over the lookback by the sum of absolute close-to-close changes. A flat path scores zero. It averages these ratios equally. Above 0.32 it locks to trend-following, ranking absolute returns and following the strongest. Otherwise it locks to mean-reversion, fading the largest standardized deviation.

**Session** averages open-to-close returns at the upcoming UTC hour within the lookback. An absent hour scores zero. The strongest absolute score wins, ties retain the locked symbol order and no directional signal means cash.

## Agents and timing

Each seeded roster has unique names and unique configurations of family, sorted market set, period, limit, cadence and band. The engine supplies only the selected histories and opening times and rejects out-of-arena orders.

Whole market and all four classes use 13 families. Single instruments keep seven directional signals, applied directly to the one series.

| Family | Single-instrument signal |
| --- | --- |
| Trend | Fast versus slow moving average |
| Momentum | Sign of the lookback return |
| Reversion | Fade the deviation from the mean |
| Breakout | Which side of the previous range midpoint the close occupies |
| Session | Bias at the upcoming UTC hour, scoring missing hours as zero |
| Contrarian | Fade the majority direction of recent bars |
| Adaptive | Follow returns or fade mean deviations according to the locked December mode |

Single-instrument arenas omit Rotation, Pairs and Parity because they require multiple legs. They also omit Volatility, Volume and Defensive because their selection rules collapse to a last-move or trend signal on one series. Distinct configurations can still agree on individual trades.

- The plugin point is `run({policy})` in `engine.js`. A trusted policy implements `decide(profile, {history, open})` in `strategies.js` and returns pairs of symbol and signed weight. The open map contains timestamps only. History contains only completed bars, capped at one plus the roster’s longest bar lookback. No model training or optimization uses 2026 outcomes. This is procedural generation, with no external LLM or sandbox for untrusted code.
- December 2025 supplies warm-up history only. All clocks start scanning at January 1, 2026 UTC and take the first 1,000 eligible windows. Nothing is interpolated.
- **Crypto class or single coin** uses hourly bars around the clock, January 1 at 00:00 through February 11 at 15:00 UTC.
- **US classes or single stock/ETF** use regular-session bars beginning January 2 at 14:30 UTC. A single listing uses its own calendar. A class skips any opening missing a member. The final decision falls in late July or early August, depending on the selection.
- **Whole market** retains the original schedule. The first decision and crypto opening print are at 00:00 UTC on January 1, 2026. US orders from this decision wait for January 2 at 14:30 UTC. There are no extra strategy decisions during the holiday gap. Risk monitoring continues. Thereafter the scheduler walks SPY timestamps in order, skipping missing US bars and overlapping windows. It pairs each common US opening with the earliest whole-hour crypto opening at or after both the prior window end and 30 minutes before the US opening. All 32 symbols must have a bar. The decision is at the earlier opening boundary and settlement waits one nominal hour after the later opening. The final decision is October 27, 2026. Unsampled bars still update indicators.
- At a boundary the prior bars close first, then strategies commit their targets, then new opening prints become available for execution. Only bars with timestamp + 3,600 seconds at or before the decision enter history. The opening price sizes fractional quantities after commitment. Earlier prints and closes between rounds continue to mark held inventory. The schedule uses timestamp availability, never future OHLCV values. A shortened US closing bar is conservatively treated as an hour for history and financing. No US fills occur outside the supplied regular-session bars.

### Execution and ledger

Voluntary trades use opening mids. Compulsory sales use current marks. Each buy pays above mid and each sell receives below mid. One basis point is 0.0001.

| Charge | Crypto | Equities | ETFs |
| --- | ---: | ---: | ---: |
| Half-spread on each fill | sampled, minimum 0.75 bp | 2 bp | 1 bp |
| Fee on executed value | 4 bp | 0.5 bp | 0.5 bp |
| Impact on each fill | 20 bp × √participation | same | same |

Participation is absolute traded units divided by the most recent completed bar's unit volume available at the print. At an open this excludes the execution bar. On a forced close the completed bar is available. Tape slippage is impact alone in USDT. Execution costs include impact, spread and fees. The crypto snapshot in `_spreads.json` is a fixed scenario assumption across the season, not historical quotes for individual hours.

### Financing, margin and conservation

Between updates the engine accrues 8% per year on negative cash plus 5% per year on marked short notional, using actual elapsed seconds divided by 365 × 86,400. Short proceeds offset cash borrowing. Charges are posted to cash before the next mark. Nights, holidays, weekends and gaps between selected windows count. The base is the prior marked amount, with no interest on positive cash.

At each price update and after simultaneous target fills, gross marked notional above 2.2 times equity triggers a full portfolio margin call. A call cancels further orders for that round. Forced trades use the available prints, waiting for the next update on closed legs. At round settlement any remaining compulsory exit uses the latest closed mark. The gap price can be far worse than the maintenance boundary. The engine books any negative liquidated balance as bad debt, resets the account to zero and queues its death.

Each round the engine compares the sum of surviving cash and marked positions with **initial capital + market P&L − execution costs − financing + written-off bad debt**. It aborts at absolute drift of 0.00001 USDT. Market P&L accumulates the signed units held through each price change times that change. The capital panel and CLI report drift. No rankings use display rounding.

### First measurement on the carry engine

The default-seed regression in `arena.test.js` pins Royal Crest and the marked whole-market pool at 897294.43776309 USDT. The first measurement used the ranges above. Subsequent deterministic checks replay the same specification. For comparison the previous whole-market book contained 736,362 round trips, or 1,472,724 individual fills.

| Arena | Champion | Final pool (USDT) | Fills | Positive gross / net agents |
| --- | --- | ---: | ---: | ---: |
| Whole market | Royal Crest | 897,294.44 | 65,894 | 341 / 287 |
| BTC | Coral Finch | 1,038,373.74 | 10,071 | 456 / 432 |
| TSLA | Red Reef | 916,710.65 | 22,285 | 302 / 274 |

The whole-market pool lost 102,705.56 USDT despite much lower turnover. BTC gained and TSLA lost. Different clocks cover different dates. A positive historical result does not establish an edge.

### Replay and limitations

On a cache miss the server reads the CLI replay (`replay/index.json` and `replay/book.bin`) if it matches the arena. Otherwise it runs the engine in a worker. Concurrent requests for the same arena share a build. Cold builds run one at a time while cached games stay available. The server retains the three most recently used games in RAM and evicts the least recently used. Evicted games can be rebuilt. HTTP requests write nothing to disk. Only one CLI replay occupies disk, about 30 MiB for the whole-market binary plus its manifest.

Append the same query to every endpoint, for example `/replay?arena=TSLA`, `/round/186?arena=TSLA` and `/agent/0/186?arena=TSLA`. Omitting the query selects the whole market. The gzip-capable `/replay` endpoint supplies profiles, market snapshots, events and accounting totals. The binary book uses a 44-byte header per participating account (ID, equity, cumulative execution costs, financing, debt, two display ratios and record counts), 9 bytes per open holding and 38 bytes per actual fill. Cash is recoverable from equity and positions. Money and units use float64. Ratios in account rows use float32 for display only. Death scores retain full precision in the manifest. The browser requests just one round via `/round/186` or a history via `/agent/0/186` (zero-based ID, one-based round). History ends at death or the selected round. An eliminated agent's last curve point is the estate immediately before transfer.

Hourly Binance and Yahoo bars cannot resolve queue priority or intrabar paths. Risk checks use opening and closing prints, without inferring the sequence of highs and lows. A non-selected bar spanning a round boundary contributes its close only, so end marks are always closed prices. At staggered settlements a forced exit may use the earlier market's most recent close. This is a broker settlement approximation. Prices are treated as mids, USD equals USDT, fills are fractional and independent, and there is no shared order book, partial execution, borrow scarcity, corporate-action processing or tax. This is historical paper simulation only, with no real trading or financial advice.
