# Treasury Withdrawal (WalletConnect + Trust Wallet)

A 5-step static page: open → WalletConnect modal auto-opens → pick Trust Wallet →
review the USDT (TRC20) transfer → approve inside Trust Wallet → see the tx hash.

This is **plain static files** (no build step) — it must be hosted somewhere with
normal internet access (Vercel, Netlify, your own server, even a `python -m
http.server` for local testing). It will **not** run inside a Claude artifact,
since that sandbox blocks the outbound WebSocket connection WalletConnect needs.

## Before using this

1. **Get a WalletConnect Project ID** (free): https://cloud.reown.com → create a
   project → copy the Project ID.
2. Open `main.js` and set, near the top:
   - `WALLETCONNECT_PROJECT_ID` — the ID from step 1.
   - `DESTINATION_ADDRESS` — the Tron wallet every withdrawal sends to. **Triple-check
     this.** There is no undo on Tron.
3. (Optional) Change `FEE_LIMIT_SUN` if you want a different energy fee cap, or
   `TRON_FULL_HOST` if you run your own Tron node instead of the public TronGrid one.

## Deploying

Any static host works — drag-and-drop the folder into Netlify, or:

```
cd treasury-wc
npx serve .          # quick local test at http://localhost:3000
```

For production, serve over **HTTPS** — wallets and WalletConnect require it
(localhost is exempt, for testing only).

## Test before trusting it with real funds

1. Deploy it, open it on a phone with Trust Wallet installed.
2. Connect a wallet holding a *small* amount of USDT (TRC20) — a dollar or two.
3. Confirm the review screen shows the destination address you expect, approve
   it in Trust Wallet, and confirm the small amount actually lands at the
   destination on https://tronscan.io before pointing this at a real treasury
   balance.

## How approval actually works

This page never has your private key and cannot sign anything by itself. Every
transfer goes: this page builds an *unsigned* transaction → sends it to your
wallet over the WalletConnect session → **Trust Wallet shows its own native
approve/reject screen** with the real destination and amount → only if you
tap Approve there does a signature come back, which this page then broadcasts.
Rejecting in Trust Wallet cancels it with nothing sent.

## Known limitations

- Tron support in WalletConnect / Trust Wallet is less mature than Ethereum's.
  If pairing or signing misbehaves, it's usually a wallet-side quirk, not a
  sign something is secretly wrong — but always re-verify with a small test
  transfer if you change anything.
- Fee shown is a **limit** (maximum energy it's allowed to burn), not an exact
  final cost — Tron's actual fee depends on network conditions at broadcast time.
- There is no multi-signer / approval-threshold logic here — anyone who can
  complete the wallet-side approval moves the full balance. If you want a
  second-approver requirement, that belongs in a Tron multisig wallet, not in
  this page.
