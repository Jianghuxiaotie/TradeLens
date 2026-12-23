# TradeLens

**[Open the interactive demo](https://jianghuxiaotie.github.io/TradeLens/?lang=en)** · [简体中文](README.zh-CN.md) · [Download ZIP](https://github.com/Jianghuxiaotie/TradeLens/archive/refs/heads/main.zip)

TradeLens turns a CSV of closed trades or individual fills into a trading report in your browser. Trace fees and funding, inspect each trade, and test how much the order of your wins and losses matters. No login, API key, or build step.

**How much of the profit came from just five trades?** In the synthetic demo, the five biggest winners contributed **2,995.10** of **12,486.72** in net profit. Exclude them and **9,491.62** remains. Try the same check on your own history.

[![TradeLens dashboard showing the synthetic trading report](docs/overview-en.png)](https://jianghuxiaotie.github.io/TradeLens/?lang=en)

## Run it locally

1. [Download the ZIP](https://github.com/Jianghuxiaotie/TradeLens/archive/refs/heads/main.zip), extract it, and open `index.html` in a modern browser. Keep the folders together.
2. Select **Import CSV**, enter the starting balance just before the first trade, and choose or drop your file.
3. Review the cost breakdown, search the trade history, and explore the stress tests. To keep a copy, print the report to PDF.

Prefer a local server? Run `python -m http.server 8080 --bind 127.0.0.1` from the project directory and open [localhost:8080](http://127.0.0.1:8080/).

**Privacy.** TradeLens reads the CSV in your browser and never uploads it. The hosted demo makes ordinary page requests to GitHub Pages. For a fully offline session, use the extracted files. A saved PDF can contain your trading data.

## Pick one CSV format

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
