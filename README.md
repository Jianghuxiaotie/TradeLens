# TradeLens

**[Replay trade #147](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=replay)** · [A-share statements](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=ashares) · [Live overview](https://jianghuxiaotie.github.io/TradeLens/?lang=en) · [简体中文](README.zh-CN.md) · [Download ZIP](https://github.com/Jianghuxiaotie/TradeLens/archive/refs/heads/main.zip)

**How could missing a $223.49 loss leave you $665.52 worse off?**

The synthetic demo skips one trade after two consecutive losses. Miss trade #147 and you avoid a $223.49 loss. Trade #148 now counts as the first loss, so you take #149 instead of skipping it. Four later decisions change, costing **$889.01** in total. The net effect is **−$665.52**.

TradeLens lets you trace those decisions using **Binance, OKX and Bybit** USDT perpetuals or generic trade logs. CSV analysis runs locally in your browser. No login, API key or build step.

[![Strategy fragility report showing missed wins, simulated drawdowns and position size](docs/overview-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en)

Select any of the three questions to reproduce the calculation with the same report and dates. The synthetic demo uses 255 closed trades.

| Question | What the demo shows |
| --- | --- |
| How much do the biggest wins matter? | Miss the top **26 of 150** profitable trades and the sample goes from **+12,486.72** to **−31.40**. |
| How deep is maximum drawdown? | **8.28%** historically. Across 10,000 simulated paths the median is **6.88%** and the 95th percentile is **13.16%**. |
| What if position size doubles? | The share of paths that reach 90% of the starting balance or lower rises from **2.42%** to **14.96%**, up **12.54 percentage points**. |

The balance floor stays fixed. Drawdown is measured from a running peak. Both simulations use the same resampled blocks of five trades. These are historical scenarios, with no model of open losses or exchange liquidation.

## Research

[![A missed loss changes four later decisions in a synthetic trade log](docs/replay-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=replay)

| Open an experiment | What to check |
| --- | --- |
| [Decision replay](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=replay) | Change the loss streak and pause length. Follow a missed trade, switch the loss trigger between gross and net P&L, or compare the pause with taking fewer trades at random. Both triggers settle at net P&L. |
| [Outage impact](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=outage) | Miss consecutive closes and compare with randomly missing the same number of trades, including losses. With entry times, scan hourly windows starting at observed entries. Overlapping windows are dependent. |
| [Missed signals](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=missed) | Match signals to execution status by ID. Compare simulated P&L on filled signals with random omissions, both overall and within UTC month, symbol and side. |
| [Strategy watch](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=watch) | Compare recent net P&L, cash drawdown and losing streaks with non-overlapping blocks of equal size. A flag requires at least 10 earlier blocks and at most 10% as bad or worse. It cannot establish strategy failure. |
| [Drawdown offset](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=rescue) | Pick two reports. Check B during each decline in A, then compare the 50/50 mix with half A and half cash. Both start with equal allocations and hold them without rebalancing. Demo variants share one synthetic ledger. |
| [Forward test](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=forward) | Lock a rule before looking at the next N closes. Choose **Try synthetic data** to evaluate trades 201–250 of [demo.csv](examples/demo.csv). The $50.80 mean misses the $55 threshold. Including five extra trades would reverse that conclusion. |

**Replay assumptions.** Use the complete sequence of opportunities before applying any pause. A skipped trade contributes nothing. A separate missed trade preserves the loss count. The replay assumes sequential trades in close order and holds other outcomes fixed. The default example was chosen in hindsight for its largest absolute effect on later trades. An execution log alone cannot recover blocked signals, overlapping positions or what happened during a real outage.

**Match two CSVs.** In **Missed signals**, select both files and choose **Match by ID**. IDs must be unique within each file and are case-sensitive.

- [Signals CSV](examples/signals.csv) uses `id,signal_time,symbol,side,sim_net`. Supply the UTC signal time, `Long` or `Short`, and simulated P&L after costs for every hypothetical trade, including missed ones.
- [Execution CSV](examples/executions.csv) uses `id,status`. Enter `filled`, `missed` for a confirmed miss, or `partial`. Leave unresolved IDs out. Only matched, fully filled or confirmed missed signals enter the comparison. Simulated amounts can differ from realized cash.

**Keep the next sample hidden.** Open **Forward test** before using ordinary CSV import, which previews P&L. Lock the version, future UTC start, N and mean net P&L threshold. Upload a cumulative generic closed-trades CSV with `time,symbol,side,gross,fee,funding,id`. A close qualifies at or after the start. Optionally require `entryTime` at or after the start too. Each update must retain the previously registered rows in order. Duplicate rows and future closes are rejected. The result appears when the first N qualifying closes are available. The rule passes if their mean meets or exceeds the threshold.

Save the case JSON to resume later. It contains the rules, progress, fingerprint, warnings (including the earliest relevant preview time) and any revealed summary, without raw trades. Warnings rely on timestamps across all reports in this tab, so unrelated accounts may trigger them. Refreshing clears the session. These checks cannot prove completeness, lock time or that the data was unseen elsewhere.

## [Which trades kept you profitable?](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=lab)

In the synthetic demo, miss the 25 largest winners and you still have **+372.12**. Miss one more and you end at **−31.40**. Skip 26 randomly chosen winners instead and the average outcome is **+6,616.56**. The difference shows how much the size of those wins matters.

[![Interactive profit breakpoint with two ways of missing winning trades](docs/breakpoint-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=lab)

Drag the chart to compare the two outcomes. Double the trading fees and the breakpoint moves from **26** to **24**. Select **Find the breakpoint trade** to inspect the exact close that takes the result to zero or below.

### What the two curves mean

- **Largest first** removes the biggest net wins in descending order. Every fee change recalculates each trade and its rank. Removing a trade removes its costs too.
- **Random winners** is the exact average across all equally likely sets of the same size, sampled without replacement from profitable trades only. Subtract the number missed times the average win from the total P&L. Both scenarios keep every loss and flat trade.
- **Share of winning P&L** divides the selected wins by the sum of all positive trades after costs. In the demo, the top 26 account for just **36.96%** of winning P&L, yet removing them wipes out the entire net profit.
- **Share card** saves a PNG locally for profitable samples. [Preview a synthetic card](docs/card-en.png). It contains counts, relative results, a fee setting and the concentration curve. It omits symbols, dates, amounts, and the file name. Review it before sharing. A normal PDF includes trade details.

This measures historical concentration. It cannot establish whether a strategy is overfit, profitable in the future, or dependent on skill. The remaining trades stay fixed. There is no simulated reinvestment.

## Explore the rest of the report

### [How much does the order of losses matter?](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=stress)

Open the synthetic report and switch **Path method** from **Block bootstrap** to **Shuffle order**. Across 10,000 paths, the 95th percentile of maximum drawdown changes from **13.16%** to **10.78%**. Select **Loss streak** or **Ending P&L** to inspect the other distributions.

[![Monte Carlo paths, drawdown percentiles, balance thresholds and a mean test](docs/stress-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=stress)

### [Which days drove the result?](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=calendar)

Select a day on the annual heatmap to see its month, net P&L, costs and trades. The calendar groups closes by UTC date. A flat day and a day without a close have different colors.

[![Annual P&L heatmap, monthly calendar and daily closes](docs/calendar-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=calendar)

### [Compare accounts and strategies](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=compare)

Import one report at a time with its own starting balance and optional account and strategy labels. The first import replaces the three synthetic examples. Use **Add report** for the next file, filter by label, then select **Common dates** to align the reports.

Each return starts at 0% using the balance immediately before the shared UTC dates. The chart uses daily closing balances. Drawdown uses every closed trade, including intraday closes. Reports stay separate. Check that each includes comparable fees and funding.

[![Comparison of three synthetic reports with different balances and trade outcomes](docs/compare-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=compare)

## Run it locally

1. [Download the ZIP](https://github.com/Jianghuxiaotie/TradeLens/archive/refs/heads/main.zip), extract it, and open `index.html` in a modern browser. Keep the folders together.
2. For a standard report, select **Import CSV**, enter the balance just before the first trade and choose or drop your file. Check the detected format, warnings and total, then select **Analyze trades**. **Forward test** and **Missed signals** have separate file pickers.
3. Review the cost breakdown, search the trade history, and explore the stress tests. To keep a copy, print the report to PDF.

Prefer a local server? Run `python -m http.server 8080 --bind 127.0.0.1` from the project directory and open [localhost:8080](http://127.0.0.1:8080/).

**Privacy.** TradeLens reads each CSV locally and never uploads it. **Clear & reset** removes standard reports and labels. Refreshing clears the in-memory session. Downloaded files remain on disk. The hosted demo makes ordinary page requests to GitHub Pages. For a fully offline session, use the extracted files. A saved PDF can include labels, amounts and trade details.

## [A-share statements](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=ashares)

[![Synthetic A-share statement showing four closed positions, one open position and a sale without a matching purchase](docs/ashares-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=ashares)

Try the [synthetic statement](examples/ashares.csv) first. TradeLens matches Chinese column names, which vary by broker. This importer has no broker certification or automatic account sync. Keep account details and real statements private.

1. Follow the statement export steps in [Tonghuashun’s PC guide](https://tzzb.10jqka.com.cn/m/datateachinfo.html). Under **查询 → 交割单**, select the dates, then right-click to save or export the details. Keep the trade dates, times, security codes, sides, quantities, amounts or prices, fees and execution IDs.
2. Choose **Import CSV → A-share statements**. Paste the table from Excel with its header or select one file up to 10 MiB. Use CSV, tab-separated text or a single-sheet XLSX without formulas or merged cells. For legacy binary XLS, paste the table.
3. Confirm that the file covers one CNY cash account, every security started with zero shares and all fills are present. Select **Analyze statement** and check the totals against your broker’s statement.

This separate report uses CNY and Shanghai time (UTC+8). It counts each position from the first buy through the final sale. Open holdings are listed separately. Overselling, ambiguous buy/sell order or corporate actions exclude the entire security. Missing fees leave net P&L blank. The standard USD reports stay unchanged.

Click a security code to check each original row. TradeLens uses the difference between signed cash movements and trade value for costs when available, followed by a total fee column or a breakdown of commission, stamp duty, transfer fees and other reported costs. Check the broker’s definitions before relying on these amounts. The report excludes unrealized P&L.

## Import an exchange export

Use the original headers and one account. Each file must be an unzipped, UTF-8 comma-separated CSV of up to 10 MiB. Select the appropriate **USDT perpetual** report below. Other export types, translated headings and different versions may need conversion to a generic template. The linked fixtures contain only synthetic rows.

| Report and sample CSV | What TradeLens reads | Sample result |
| --- | --- | --- |
| [Binance USDⓈ-M Trade History](examples/binance.csv) | English. Complete one-way positions. Checks reconstructed P&L against the sum of Realized Profit. Fees must be explicitly in USDT. | **17.27** before funding |
| Binance Trade History + [Transaction History](examples/binance-funding.csv) | Select both files together. Matching funding payments count once. Commissions and realized profit in the second file are ignored. | **17.00** after funding |
| [OKX Position history](examples/okx.csv) | English or Simplified Chinese. Fully closed swaps with zero liquidation fees. Combines Pnl, signed Fee and Funding Fee. | **26.82** net |
| [Bybit Closed Positions](examples/bybit.csv) | English. Uses reported net P&L once. Reconstructs gross only with separate opening, closing and funding fees. | **5.63** net |

- **Binance** requires matching date ranges for funding reconciliation. One funding row must map to exactly one position in that symbol, strictly after entry and before final exit. Exact duplicates with the same transaction ID count once. The tool cannot detect a payment missing from your export. Opposite fills at the same timestamp, BNB fees and unclosed positions stop the import.
- **OKX** uses the position update time. Prefer UTC when [exporting Position history](https://www.okx.com/help/how-to-check-download-order-history-position-history-and-trading-history). A recognized time offset is applied once. Fee rebates and partially closed records are unsupported.
- **Bybit** counts one trade per supported close record. Some older Closed P&L files provide only net results. A dash replaces unavailable costs and the fee stress test is disabled. See [Bybit's explanation of closed P&L](https://www.bybit.com/en/help-center/article/Profit-Loss-calculations-USDT-Contract).
- Times without an offset or export time zone use UTC. Verify the date range and totals against your statement. An incomplete period can distort risk statistics.

## Use a generic template

Use a UTF-8 file up to 10 MiB, comma separators and plain decimal numbers. All cash amounts and the starting balance must use the same unit (USD or USDT). The report uses a dollar sign and does no currency conversion. Rename columns to match a template if needed. Choose one layout per file.

| Template | Required columns | One row represents |
| --- | --- | --- |
| [Closed trades](examples/demo.csv) | `time,symbol,side,gross` | A closed `Long` or `Short` at its closing time. Supply realized P&L **before** fees and funding. |
| [Individual fills](examples/fills.csv) | `time,symbol,side,price,qty` | A `Buy` or `Sell` execution. Use a positive price and positive quantity in base units. |

- `time` accepts ISO 8601 timestamps, `YYYY-MM-DD HH:mm:ss`, dates, or Unix seconds (10 digits) and milliseconds (13 digits). Times without an offset use UTC. Equal timestamps keep file order.
- In standard reports, `fee`, `funding`, and `id` are optional columns. If included, fill them on every row. Fees are nonnegative costs. Funding is positive when received and negative when paid. Omitted costs default to zero. Count each payment once.
- For hourly outage tests, supply `entryTime` on every closed trade, no later than `time`. Complete fills supply the first entry time automatically. Windows include their start and exclude their end. Only windows ending by the last recorded entry within the selected close dates are included.
- In standard reports with `id`, identical repeats for the same symbol and ID count once. Conflicts stop the import. Use a unique fill ID for each execution, including partial fills.
- Fills assume a single net position per symbol and linear P&L. Each symbol must start and finish flat. Split a reversal into a close followed by a new entry. Convert contract counts and fees to the required units first.

**Check the math.** Import [fills.csv](examples/fills.csv). One BTC entry and two partial exits form a single trade. The ETH short adds a second. Across all five fills, net P&L is **75.00 gross − 21.77 fees − 0.90 funding paid = 52.33**.

## Read the results

- **Win rate** counts profitable closed trades after costs, including break-even trades in the denominator. **Expectancy** is average net P&L per closed trade.
- **Drawdown** measures decline from the highest realized balance so far, starting with the opening balance. The overview and report comparison use every close. Drawdown offset uses UTC day-end balances and reports changes between window endpoints in percentage points of each report’s opening balance over the shared dates. Losses while positions are open can be larger.
- **Dates** use UTC and count back from the last close in the file. The selected period starts with the balance after earlier trades. Deposits and withdrawals are excluded.
- **Fees doubled** subtracts one more copy of the recorded fees while leaving all other cash flows unchanged.
- **Without the top 5 winners** removes up to five of the largest net wins while holding all other trades fixed.

Where available, **Export PDF** opens the print dialog for the current view. The overview includes the five most recent trades. Trade history prints the current page of results.

### How the stress test works

- **Paths.** Shuffling uses every trade once and preserves total P&L at a given scale. The [circular block bootstrap](https://bashtage.github.io/arch/bootstrap/timeseries-bootstraps.html) draws consecutive groups with replacement, wrapping at the end. It keeps some local dependence and allows total P&L to vary. The default block has five trades. Check how the results change with block size.
- **Reproducibility.** The default is 10,000 paths with seed 42. The chart draws up to 32 paths. All paths count toward the statistics. Large files reduce the path count to fit 20 million simulated trade steps. The screen shows the actual count.
- **Position scale.** Each multiplier scales the recorded net cash P&L along the same paths. The table counts paths that touch the selected fraction of the starting balance or reach zero. Paths continue past zero, so drawdown can exceed 100%. The model omits compounding, open losses, margin and liquidation rules. These frequencies describe the simulation only.
- **Mean test.** A separate one-sided test asks whether the original mean net P&L per trade exceeds zero. It [centers the sample at zero](https://people.duke.edu/~hammill/phs701/ims-05-infer/ims-05-lesson-06/) and resamples circular blocks even in shuffle mode. The approximate p-value is `(1 + draws at or above the observed mean) / (1 + draws)`. It assumes a stable process with short-range dependence and makes no correction for testing many strategies. [A p-value cannot tell you the probability that profits came from luck.](https://www.uab.edu/ccts/images/kaizen/r2t/2025/Review%2016-20_ASA%20Statement%20on%20Pvalues.pdf#page=4)
- **Reporting limits.** TradeLens withholds the p-value below 30 trades, five full blocks or 199 draws, or when there is no variation. These cutoffs do not guarantee a reliable estimate.

## Development

Run `node --test tests/*.test.cjs` with Node.js 22+ to check the importer and metrics. Run `node scripts/demo.cjs` to regenerate the synthetic CSV and its embedded offline copy.

[MIT](LICENSE) · [Inter](https://github.com/rsms/inter) Latin is bundled locally from `@fontsource-variable/inter@5.3.2` under the [SIL Open Font License](assets/OFL-Inter.txt).
