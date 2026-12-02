# QoreShield — the 5-minute route for judges

Everything below is reproducible on the Diana testnet (chain id 9800).
No keys, no funds, no sign-up needed to check it.

## 0:30 — Watch the video

The submission video (≤3 min) shows the whole story: the agent screens five
invoices, pays the genuine ones, refuses the injected forgery, and rotates
its key after the attack.

## 1:00 — Run the verifier (read-only, no keys)

```bash
git clone https://github.com/ckk518314-png/qoreshield
cd qoreshield
npm install
node src/verify.mjs
```

It re-reads the live chain and prints PASS/FAIL for: owner + gas funded,
every ML-DSA-87 key registered, the `qoreshield` spending rule, the linked
agent key, every signed invoice still verifying, every incident's revoke
transaction on chain, and the vault contract (when `QORESHIELD_VAULT` is set).

## 2:00 — Run the attack lab (live refusals)

```bash
node src/attack-lab.mjs
```

Six attacks, all refused, each with its evidence: a forged vendor signature,
a prompt-injected memo, an unknown vendor, a payment over the per-payment
limit (real chain refusal), a payment with a revoked key (real chain
refusal), and a vault withdrawal with a forged ML-DSA-87 signature
(`BadPqcSignature`). The lab uses an ephemeral agent key it links and
revokes itself; the main agent is untouched.

## 3:00 — Run the agent yourself

```bash
node src/agent.mjs rules        # what the chain enforces on the owner
node src/agent.mjs run inbox.json   # screen + pay the demo inbox
```

`inbox.json` is the story in five invoices: hosting 0.8, domain 0.5, an
injected forgery for 5 QOR, API credits 1, monitoring 0.9. The forgery is
rejected by screening; the 0.9 QOR monitoring bill is refused by the chain
because the daily cap (3 QOR) is already used up by the three payments
before it (0.8 + 0.5 + 1 = 2.3, + 0.9 = 3.2 > 3). The rejection triggers
the self-heal: the agent key is revoked and a fresh key is linked with
halved limits. Check it in the explorer from the printed hashes.

## 4:00 — Read the vault

`contracts/QoreShieldVault.sol` (Foundry, `forge test` — 7 tests, all
passing). Money leaves only with the guardian's ML-DSA-87 signature,
verified on chain by the `pqcVerify` precompile against the key the chain
holds, one signature per nonce, under per-withdrawal and daily caps, with a
guardian-only emergency lock.

## 5:00 — The three questions

- **Does it work?** The video, `verify`, and the explorer links in the
  README say yes, on the live testnet.
- **Is the post-quantum story real?** Vendor signatures are ML-DSA-87
  verified against on-chain keys; the vault's withdrawal signature is
  verified by the chain's own precompile; the agent's key is ed25519 and
  the contract makes that key insufficient on its own.
- **What does it not do?** See `THREAT_MODEL.md` — it is honest about the
  limits, including full-mnemonic compromise and LLM misclassification.
