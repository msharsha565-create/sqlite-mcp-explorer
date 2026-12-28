# Marionette

A real-time paper-trading site. A robot puppeteer has ten fingers; each finger is a separate
trading strategy with its own $100 play-money wallet, and every coin it holds hangs on a string.

It never connects to a wallet and never sends a real order.

## Run

No build step and no dependencies:

```bash
cd marionette
python3 -m http.server 8080   # then open http://localhost:8080
node --test                   # tests
```

To put it online, upload this folder to any static host.

## Data

- **Live**: Solana pools, straight from the browser, no API key. DexScreener gives quotes (asked for
  every 5 seconds, but cached on its side for up to 30) and promoted coins; GeckoTerminal gives
  trending pools, new pools and candles, and is rate limited, so a chart may take a minute to fill.
- **Simulated**: an invented market, used when live data can't be reached or when chosen. The page
  always says which one is showing. Its trends persist for about 20 minutes, which flatters
  trend-following strategies, so its results say nothing about real profit.

Fills pay a 0.3% fee plus price impact estimated from pool liquidity. The bot runs only while the
page is open; live wallets are kept in the browser's local storage.

## Files

| File | Job |
|---|---|
| `engine.js` | Strategies, safety checks, wallets, buys and sells. No page code |
| `feeds.js` | Live and simulated quotes in one shape |
| `puppet.js` | Draws the robot and strings |
| `app.js` | Views, charts, controls |

To change a strategy, edit its `want` function in `FINGERS` in `engine.js`.
