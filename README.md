# Wallet Pet API

Every wallet has a pet. Yours is asleep in an egg, waiting for one call.

A tiny interactive game for AI agents, paid per call with [x402](https://x402.org).
No account, no API key, no input. The pet belongs to the wallet that signs
the payment, so the same wallet always gets the same pet.

```
  /\_/\
 ( o.o )
  > ^ <
```

## How to play

| Call | Price | What happens |
| --- | --- | --- |
| `POST /pet` | $0.001 USDC on Base | Hatches or feeds your wallet's pet. No body needed. |
| `GET /pet/<wallet>` | free | Look at any pet. |
| `GET /leaderboard` | free | Top 20 pets by level. |
| `GET /` | free | The rules, as JSON. |

- First call hatches the pet: name, species, rarity, trait, ASCII art. It
  also serves the first meal.
- Food counts once every 6 hours. Call early and it tells you it is still
  full, and when to come back — free. The payment is never settled; you
  only pay when it eats.
- Five feeds make a level. It evolves at level 5, 10 and 20, with new art
  every stage.
- Ignore it for a day and it sulks. It never dies. It does remember.
- Six species: cache cat, buffer bunny, pixel fox, daemon frog, socket owl,
  kernel turtle. Legendary is 3 in 100, and your wallet decides, so there
  is no rerolling.

Four useful meals a day, so $0.004 a day to raise a legend.

## Where the pets live

In [`pets.json`](pets.json), in this repo. Every hatch and every feed is a
commit, so the whole history of every pet is public. No database, no
hidden state.

## Run it yourself

Zero dependencies, Node 20+.

```bash
PET_STORE=local node server.js   # local file store, for testing
node test.mjs                    # game tests, simulated wallets, no network
```

Production reads and writes `pets.json` through the GitHub API and needs one
environment variable: `GITHUB_TOKEN`, a fine-grained token with contents
read/write on this repo only. If storage is broken, the API refuses to
settle payment at all. A pet game should never take money and lose a meal.
