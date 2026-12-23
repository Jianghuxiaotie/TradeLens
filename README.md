# TradeLens

**[Try the profit breakpoint](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=lab)** · [Dashboard](https://jianghuxiaotie.github.io/TradeLens/?lang=en) · [简体中文](README.zh-CN.md) · [Download ZIP](https://github.com/Jianghuxiaotie/TradeLens/archive/refs/heads/main.zip)

**How many of your best trades could you miss before your profit disappears?**

In the synthetic demo, miss the 25 largest winners and you still have **+372.12**. Miss one more and you end at **−31.40**. Skip 26 randomly chosen winners instead and the average outcome is **+6,616.56**. The difference shows how much the size of those wins matters.

[![Interactive profit breakpoint with two ways of missing winning trades](docs/breakpoint-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en&view=lab)

Drag the chart to compare the two outcomes. Double the trading fees and the breakpoint moves from **26** to **24**. Select **Find the breakpoint trade** to inspect the exact close that takes the result to zero or below.

### What the two curves mean

- **Largest first** removes the biggest net wins in descending order. Every fee change recalculates each trade and its rank. Removing a trade removes its costs too.
- **Random winners** is the exact average across all equally likely sets of the same size, sampled without replacement from profitable trades only. Subtract the number missed times the average win from the total P&L. Both scenarios keep every loss and flat trade.
- **Share card** saves a PNG locally for profitable samples. [Preview a synthetic card](docs/card-en.png). It contains counts, relative results, a fee setting and the concentration curve. It omits symbols, dates, amounts, and the file name. Review it before sharing. A normal PDF includes trade details.

This measures historical concentration. It cannot establish whether a strategy is overfit, profitable in the future, or dependent on skill. The remaining trades stay fixed. There is no simulated reinvestment.

## Explore the rest of the report

Analyze **Binance, OKX and Bybit** USDT perpetuals in your browser. Import a supported CSV, check fees and funding, then stress-test drawdown. No login, API key, or build step.

[![TradeLens dashboard showing the synthetic trading report](docs/overview-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en)

## Run it locally

1. [Download the ZIP](https://github.com/Jianghuxiaotie/TradeLens/archive/refs/heads/main.zip), extract it, and open `index.html` in a modern browser. Keep the folders together.
2. Select **Import CSV**, enter the balance just before the first trade and choose or drop your file. Check the detected format, warnings and total, then select **Analyze trades**.
3. Review the cost breakdown, search the trade history, and explore the stress tests. To keep a copy, print the report to PDF.

Prefer a local server? Run `python -m http.server 8080 --bind 127.0.0.1` from the project directory and open [localhost:8080](http://127.0.0.1:8080/).

**Privacy.** TradeLens reads the CSV in your browser and never uploads it. The hosted demo makes ordinary page requests to GitHub Pages. For a fully offline session, use the extracted files. A saved PDF can contain your trading data.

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
- `fee`, `funding`, and `id` are optional columns. If included, fill them on every row. Fees are nonnegative costs. Funding is positive when received and negative when paid. Omitted costs default to zero. Count each payment once.
- With `id`, identical repeats for the same symbol and ID count once. Conflicts stop the import. Use a unique fill ID for each execution, including partial fills.
- Fills assume a single net position per symbol and linear P&L. Each symbol must start and finish flat. Split a reversal into a close followed by a new entry. Convert contract counts and fees to the required units first.

**Check the math.** Import [fills.csv](examples/fills.csv). One BTC entry and two partial exits form a single trade. The ETH short adds a second. Across all five fills, net P&L is **75.00 gross − 21.77 fees − 0.90 funding paid = 52.33**.

## Read the results

- **Win rate** counts profitable closed trades after costs, including break-even trades in the denominator. **Expectancy** is average net P&L per closed trade.
- **Drawdown** measures decline from the highest realized balance so far, starting with the opening balance. Losses while positions are open can be larger.
- **Dates** use UTC and count back from the last close in the file. The selected period starts with the balance after earlier trades. Deposits and withdrawals are excluded.
- **Fees doubled** subtracts one more copy of the recorded fees while leaving all other cash flows unchanged.
- **Stress tests** remove up to five winning trades while holding the others fixed, or shuffle the same cash outcomes in a repeatable order. Shuffling changes drawdowns but preserves final P&L. It ignores position resizing and liquidation. The results describe this sample and cannot forecast future losses.

**Export PDF** opens the print dialog for the current view. The overview includes the five most recent trades. Trade history prints the current page of results.

## Development

Run `node --test tests/*.test.cjs` with Node.js 22+ to check the importer and metrics. Run `node scripts/demo.cjs` to regenerate the synthetic CSV and its embedded offline copy.

[MIT](LICENSE) · [Inter](https://github.com/rsms/inter) Latin is bundled locally from `@fontsource-variable/inter@5.3.2` under the [SIL Open Font License](assets/OFL-Inter.txt).
