# tUSD8 PayStream — Aevum Builder Challenge #1

Autonomous invoice + escrow flow on QDay Aevum Testnet (chain 44005), built around
the official test stablecoin **tUSD8** (`0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals).

## Architecture (targeting the 3 judging criteria)
1. **UX & presentation** — `ui/index.html`: single-file, no-build web dashboard.
   Reads **live chain state** from `https://rpc-test.qday.info` (`eth_chainId`,
   `eth_getCode`, `eth_call` with `getInvoice(bytes32)` selector `0xcb802c8b`),
   verifies the escrow contract, decodes invoice state, and includes an animated
   deterministic demo replay. Opens directly in a browser (no server required).
2. **Demo + verifiable on-chain proof** — `contracts/PayStreamEscrow.sol` emits
   `InvoiceCreated / InvoiceFunded / PaymentReleased(receiptHash) / InvoiceRefunded /
   DisputeRejected`. Every flow produces a tx hash + explorer link
   (https://explorer-test.qday.info/tx/...). Day 1 tests run on a local EVM with
   the same chainId (44005); Day 2 deploys to the real testnet.
3. **Turnkey documentation** — this README + one-command `bash run_demo.sh`.

## Contract features (`PayStreamEscrow.sol`)
- `createInvoice(id, payer, amount, expiry, policyHash)` — payee defines terms.
- `fundInvoice(id)` — payer locks tUSD8 (CEI, requires ERC-20 allowance).
- `releasePayment(id, deliveredHash)` — pays only if `deliveredHash == policyHash`;
  computes and stores an on-chain `receiptHash`.
- `refundExpired(id)` — returns escrow to payer after expiry (captures funded state
  before state change — real bug fixed here).
- `disputeReject(id, deliveredHash)` — rejects bad delivery, keeps funds escrowed.
- Custom errors, no oracles, no upgradeability, no external call before state change.

## Autonomous agents (`agent/engine.py`)
Deterministic `PayerAgent` verifies proof-of-work hash and expiry before releasing;
rejects tampered/expired invoices. A seeded 12-invoice batch mixes valid, tampered,
and expired cases. No LLM, no API key, no network — reproducible transcript hash.

## Quick start (offline, <10 seconds)
```bash
cd /root/security/out/aevum/paystream
bash run_demo.sh          # 6 Solidity tests + metrics table + out/metrics.json
python3 scripts/evaluate.py
# Web UI: open ui/index.html in a browser (no build step)
```

## Day-1 measured result (real execution)
```
6 passing (Solidity tests)
Invoices processed              12
Paid / blocked                  baseline 12/12 (pays all) -> agent 6/6
Tampered deliveries caught      0 -> 3
Expired invoices refunded       0 -> 3
Bad payments released           baseline 6 -> agent 0
Transcript determinism          identical
Engine runtime                  0.001s
```

## Burner wallet (Aevum)
Address: `0x5D3Bb456ae43A2815f5D41A0d13FB528a66130a8`
Key: `/root/security/keys/aevum-burner.key`, chmod 600, **outside the Git repo**.
Fund from https://faucet.qday.info/en (tQDAY for gas + tUSD8; faucet uses human reCAPTCHA).

## Network facts (verified)
Chain ID 44005 (0xabe5) · RPC https://rpc-test.qday.info · explorer
https://explorer-test.qday.info · tUSD8 0x456569838f1d43009A91ebA4263147Afd7233483 (6 dec).
Foundry/Hardhat/ethers work without a QDay-specific SDK. ERC-8004 agent identity is
Phase 1.5 (mainnet Q1 2027) and is deliberately not relied on.

## ✅ REAL Aevum Testnet deployment (chain 44005) — 2026-11-30
Verified via RPC (`eth_getCode` = 7197 bytes) + explorer (HTTP 200):

| Item | Value |
|---|---|
| Contract | `0x3A1C95F8C52584a3937c32eCCc53BB9a63205213` ([explorer](https://explorer-test.qday.info/address/0x3A1C95F8C52584a3937c32eCCc53BB9a63205213)) |
| Deploy tx | `0x00247e51f47e4c7f8a2d7f64428dbefcb275ea1c6f4b529decb52e1622830baf` ([link](https://explorer-test.qday.info/tx/0x00247e51f47e4c7f8a2d7f64428dbefcb275ea1c6f4b529decb52e1622830baf)) |
| createInvoice | `0x95e714b292ee983dc27ce08c3ba9ee6dc7320cdea70b69d1b29af3692521311f` ([link](https://explorer-test.qday.info/tx/0x95e714b292ee983dc27ce08c3ba9ee6dc7320cdea70b69d1b29af3692521311f)) |
| fundInvoice | `0xc4cfc2f80d8d0ac4e344ef9c3f258ce18f084fcc9d8fc879d3ac82b6faa4b609` ([link](https://explorer-test.qday.info/tx/0xc4cfc2f80d8d0ac4e344ef9c3f258ce18f084fcc9d8fc879d3ac82b6faa4b609)) |
| releasePayment | `0x4b6e1dba2cd7193350048eee58c0a81219ae3843cac88e89fe86bcf7602f9492` ([link](https://explorer-test.qday.info/tx/0x4b6e1dba2cd7193350048eee58c0a81219ae3843cac88e89fe86bcf7602f9492)) — status 1, gas 85720 |
| On-chain receipt | `0x5a1c07bc115f947a9048abb257de05a11bf4d5d8eaca32858ca669ff16edf8c5` |
| disputeReject (negative) | `0xc016d2302d91f0330f442d5b21e6dcbfa0185d87d9985b9f1cd62aec2c471ea6` ([link](https://explorer-test.qday.info/tx/0xc016d2302d91f0330f442d5b21e6dcbfa0185d87d9985b9f1cd62aec2c471ea6)) |
| Tampered release / early refund | both **reverted** on-chain (guardrails enforced) |

The Web UI (`ui/index.html`) is pre-filled with the deployed contract and the happy-path
invoice id; it reads live state via `eth_call getInvoice` (state decodes to RELEASED=3).
- `MockTUSD8` (6 decimals) is a local stand-in; the real tUSD8 address is wired in docs/UI.
- Web UI reads live state but does not yet submit write transactions (demo replay mode).
- No malicious code, no attacks — testnet tokens only, per hackathon rules.
