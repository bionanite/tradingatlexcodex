# Trading Atlas

An offline paper tournament for Node.js 22 or newer. All inputs live in `data/cache`. The default seed is `atlas-26`; replays are not stored in the repository, and the server builds each one on demand in about two seconds. No installation, keys, order routing or external services are required.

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

While serving, run `node verify.js` for the whole market or `node verify.js TSLA` for a specific arena in another terminal with the same PORT. This checks the HTML and assets, walks all rounds and fills over HTTP, verifies balances and cache reuse, and runs the picker and replay against a simulated DOM. It does not evaluate CSS or render pixels.

## Tournament

**1,000 scored rounds = one opener + 999 eliminations.** Each of 1,000 agents starts with exactly 1,000 USDT. Round 1 affects equity without eliminating anyone. In rounds 2 through 1,000, the lowest absolute-currency round P&L after all costs and before inheritance loses, even when every trader made money. An exact tie at the lowest P&L eliminates only the smallest zero-based agent ID among those tied. Display rounding does not affect the comparison. Everyone has already paid to close every leg, so the entire loser balance transfers equally to the other players with no additional fill. The last survivor owns the pool.

Each round requires trading. Agents target 65–200% of starting round equity as gross notional. Signed portfolio weights must have absolute sum one, with distinct symbols. Positions expire each round. This makes liquidation unambiguous and creates substantial turnover. Inheritance can dominate performance, so the agent view separates net trading P&L from transfers. The grid shows net return before the transfer, with color breaks at ±0.2% and ±1%. The outlined cross is the current death. The death log identifies the largest detractor, or the weakest leg in a positive round.

## Strategy freeze

Before the first order, every agent locks one strategy for its entire lifetime. The lock covers the family, ordered market list, lookback, leverage and all other profile fields, including the Adaptive mode and its selection threshold. Prices can change a signal, position direction, size or which eligible market wins a ranking. They cannot change the rule. Each detail dialog shows **Strategy locked at start**, the parameters and the first 12 characters of the verified fingerprint.

### How the lock works

- The engine resolves every mode before calling any policy. It recursively freezes the roster, profiles and nested arrays with `Object.freeze`. Custom policies receive frozen read-only views with write traps, so even non-strict assignments and `Reflect.set` throw a `TypeError`. Orders outside the agent's locked markets are rejected. Policy hooks remain trusted code responsible for implementing their declared rule.
- `freeze.js` computes a SHA-256 fingerprint of each complete JSON profile at startup. Symbol order matters because it breaks ranking ties. After the last settlement the engine recomputes and checks every fingerprint, including eliminated agents and any policy views. A mismatch aborts the run. The server rechecks fingerprints before serving a book. It regenerates older, unversioned CLI replays in memory using their original seed.
- `freeze.test.js` captures a fresh fingerprint on every policy call for all 1,000 agents in whole market and BTC. It checks the number of calls through elimination or victory, compares Adaptive orders with the selected rule, changes future prices and volume, and attempts profile mutations. The agent endpoint returns the full profile and fingerprint at any replay round.

### The two rule changes

**Adaptive** makes one decision for all its markets using only bars closed by the first decision and no later than 00:00 UTC on January 1, 2026. For each symbol it divides the absolute net close change over the lookback by the sum of absolute close-to-close changes. A flat path scores zero. It averages these ratios equally. Above 0.32 it locks to trend-following, ranking absolute returns and following the strongest. Otherwise it locks to mean-reversion, fading the largest standardized deviation. On `main` it recomputed the choice per symbol every round. With the default seed, 11 whole-market agents chose trend-following and 64 chose mean-reversion.

**Session** always scores the average open-to-close return for the upcoming UTC hour within the lookback. Missing hours score zero. The strongest absolute score wins, ties retain the locked symbol order and a zero signal goes long under the existing mandatory-exposure rule. This removes the trend fallback on `main`. The other 11 families retain their trading rules.

### Default-seed comparison

All values are final pool balances in USDT. The changed orders affect costs, eliminations and subsequent transfers. The regression test in `arena.test.js` now pins the whole-market result on `strategyfreeze` to Silver Ridge and 466747.12429621327 USDT.

| Arena | `main` champion | `main` pool | `strategyfreeze` champion | Frozen pool |
| --- | --- | ---: | --- | ---: |
| Whole market | Silver Ridge | 469,725.99 | Silver Ridge | 466,747.12 |
| BTC | Solar River | 385,357.53 | Jade Falcon | 384,828.19 |
| TSLA | Nova Crane | 657,952.91 | Quartz Orbit | 664,126.75 |

## Agents and timing

Every arena uses unique names and unique combinations of family, sorted symbol set, lookback and leverage. Lookbacks span 8–94 bars. Single-coin Session uses at least 24 bars to observe the upcoming hour. The engine loads only the selected price series, supplies only those histories and opening times to policies, and rejects out-of-arena orders.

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

- The plugin point is `run({policy})` in `engine.js`. A trusted policy implements `decide(profile, {history, open})` in `strategies.js` and returns pairs of symbol and signed weight. The open map contains timestamps only. History provides up to 96 completed bars per symbol. No model training or optimization uses 2026 outcomes. This is procedural generation, with no external LLM or sandbox for untrusted code.
- December 2025 supplies warm-up history only. All clocks start scanning at January 1, 2026 UTC and take the first 1,000 eligible windows. Nothing is interpolated.
- **Crypto class or single coin** uses hourly bars around the clock, January 1 at 00:00 through February 11 at 15:00 UTC.
- **US classes or single stock/ETF** use regular-session bars beginning January 2 at 14:30 UTC. A single listing uses its own calendar. A class skips any opening missing a member. The final decision falls in late July or early August, depending on the selection.
- **Whole market** retains the original schedule. The first decision and crypto opening print are at 00:00 UTC on January 1, 2026. US orders from this decision wait for January 2 at 14:30 UTC. No extra trades or decisions occur during the holiday gap. Thereafter the scheduler walks SPY timestamps in order, skipping missing US bars and overlapping windows. It pairs each common US opening with the earliest whole-hour crypto opening at or after both the prior window end and 30 minutes before the US opening. All 32 symbols must have a bar. The decision is at the earlier opening boundary and settlement waits one nominal hour after the later opening. The final decision is October 27, 2026. Unsampled bars still update indicators.
- At a boundary the prior bars close first, then strategies commit their targets, then new opening prints become available for execution. Only bars with timestamp + 3,600 seconds at or before the decision enter history. The opening price sizes fractional quantities after commitment. Automatic bar-close exits and isolated margin stops are precommitted. The schedule uses timestamp availability, never future OHLCV values. A shortened US closing bar is conservatively treated as an hour for history and financing. No US fills occur outside the supplied regular-session bars.

### Execution and ledger

The mid reference is the open for entry, and close or margin trigger for exit. Each buy pays above mid and each sell receives below mid. One basis point is 0.0001.

| Charge | Crypto | Equities | ETFs |
| --- | ---: | ---: | ---: |
| Half-spread on each fill | sampled, minimum 0.75 bp | 2 bp | 1 bp |
| Fee on executed value | 4 bp | 0.5 bp | 0.5 bp |
| Impact on each fill | 20 bp × √participation | same | same |

Participation is absolute units divided by the most recent fully closed bar's unit volume at decision time. Both sides use this liquidity estimate to avoid knowledge of the execution bar's total volume. Tape slippage is impact alone in USDT. Execution costs include impact, spread and fees. The crypto snapshot in `_spreads.json` is a fixed scenario assumption across the season, not historical quotes for individual hours.

Each leg receives isolated collateral proportional to its absolute portfolio weight. Financing charges 8% annually on notional above collateral plus 5% on full short notional, divided by 8,760 for one hour per trade, including early exits. The maintenance trigger solves for gross marked notional equal to 2.2 times leg equity after entry costs. If the bar low (long) or high (short) crosses that level, the leg exits there with normal costs. Financing settles at round end.

After each transfer the engine independently sums living balances and subtracts the expected pool of 1,000,000 USDT plus cumulative gross market P&L less execution and financing costs. It aborts on absolute drift of 0.00001 USDT or more, or on insolvency. The capital panel reports current drift and the CLI reports maximum absolute drift. Display rounding never enters the ledger.

### Replay and limitations

On a cache miss the server reads the CLI replay (`replay/index.json` and `replay/book.bin`) if it matches the arena. Otherwise it runs the engine in a worker. Concurrent requests for the same arena share a build. Cold builds run one at a time while cached games stay available. The server retains the three most recently used games in RAM and evicts the least recently used. Evicted games can be rebuilt. HTTP requests write nothing to disk. Only one CLI replay occupies disk, about 44 MB for the whole market.

Append the same query to every endpoint, for example `/replay?arena=TSLA`, `/round/186?arena=TSLA` and `/agent/0/186?arena=TSLA`. Omitting the query selects the whole market. The gzip-capable `/replay` endpoint supplies profiles, market snapshots, events and accounting totals. The binary book stores each active agent's ID, equity, cumulative costs and financing, followed by its legs. The browser requests just one round via `/round/186` or a history via `/agent/0/186` (zero-based ID, one-based round). History ends at death or the selected round. An eliminated agent's last curve point is the estate immediately before transfer.

Hourly Binance and Yahoo bars cannot resolve queue priority, intrabar paths or exact margin-call times. The tape groups calls with the bar's exits. Prices are treated as mids, USD equals USDT, fills are fractional and independent, and there is no shared order book, gap through stops, partial execution, borrow scarcity, corporate-action processing, tax or overnight position carry. Missing timestamps affect the calendar. Fixed trading costs and forced turnover can materially reduce the pool. Survival is a game outcome and does not establish a profitable strategy. This is historical simulation only, with no real trading or financial advice.
