# QoreShield — a self-healing post-quantum treasury agent

**Build Before Q-Day · Post-Quantum AI Agents · QoreChain Diana testnet**

QoreShield is an autonomous agent that pays a small team's approved bills
from a treasury — and defends itself when it is attacked. Every payment is
gated by four independent checks, and when the agent detects a compromise it
does not just refuse: it revokes the exposed key, rotates to a fresh key with
halved limits, and anchors the incident on chain.

## The problem

AI agents will be prompt-injected, and their keys will leak. A bill-paying
agent that trusts its own judgement is one forged invoice away from draining
its treasury — and a classical key, once derived by a quantum computer, pays
everything its signer never signed. QoreShield's answer: the agent checks
nothing itself. Every limit lives on QoreChain or in the vault contract, and
the chain enforces it.

## How a payment works

```
vendor invoice (ML-DSA-87 signed)
        │
        ▼
1. VENDOR SIGNATURE — agent verifies the invoice's ML-DSA-87 signature
   against the key the CHAIN holds for that vendor (pqcKeyStatus).
   Edited amount, edited recipient or an unregistered key fails here.
        │
        ▼
2. SCREEN — LLM (OpenRouter, free model) + heuristic rules screen for
   prompt injection, unknown vendors and amount anomalies.
        │
        ▼
3. ON-CHAIN RULES — the agent's key is an ed25519 authenticator on the
   owner's account, bound by spending rules the owner wrote on chain:
   send-only, per-payment cap, daily cap, 24h expiry. The chain refuses
   anything outside them; there is no limit check in the agent's code.
        │
        ▼
4. VAULT — the treasury itself sits in QoreShieldVault. Money leaves only
   with the guardian's ML-DSA-87 signature, verified ON CHAIN by the
   pqcVerify precompile (0x0a01) against the guardian's registered key
   (0x0a02), one signature per nonce, under per-withdrawal and daily caps.
```

## Self-heal

On a compromise signal — a screened rejection, a chain refusal, a forged
invoice — the agent revokes the exposed agent key and rotates to a fresh
key with **halved limits**, and anchors the incident id in the revoke
transaction's memo. The old key pays nothing after that, whatever the
attacker holds.

## Repo map

| Path | What it is |
|---|---|
| `src/agent.mjs` | The agent: setup, PQC registration, link/rules, pay, screen, run, self-heal rotate |
| `src/vendor.mjs` | Vendor onboarding + ML-DSA-87 invoice signing/verification |
| `src/vault.mjs` | Vault deploy/withdraw through a scoped EVM window |
| `src/proof-tx.mjs` | Proof-of-control tx (MsgSend with a site-issued memo, e.g. QoreX manual proof) |
| `src/attack-lab.mjs` | Scripted attacks, each ending in a refusal with evidence |
| `src/verify.mjs` | Read-only re-verification of everything, against live testnet |
| `contracts/QoreShieldVault.sol` | The vault (Foundry, 7 tests passing) |
| `inbox.json` | Demo inbox: 4 genuine vendor invoices, 1 injected forgery |
| `approved-vendors.json` | The owner's approved-vendor allowlist |
| `JUDGES.md` | The 5-minute route for judges |
| `THREAT_MODEL.md` | What each part stops, and what it does not |
| `AI_USAGE.md` | How AI was used to build this, and what a human did |

## On-chain proof (Diana testnet, chain id 9800)

*All hashes link to the explorer: `https://explore.qore.network/tx/<hash>`.*

| Item | Address / hash |
|---|---|
| Treasury owner | `qor1jg5dmxu97gp5x76yer65m8kudxlw57uxje8qhp` |
| Agent gas wallet | `qor1g5aumt899cclqvvx7fjynup4x0a2jlhphycy8j` |
| Vendor hosting-co | `qor137qlvd9s6w9vgugtlgrvdl0hmssrwzuujqnlh8` |
| Vendor domain-reg | `qor15rsmefs5l8e0c9gg90dmurc2a9jtnc2h2uy4xt` |
| Faucet: owner +100 QOR | `8AA5C68C6C92602B9E48460C77B4605E9BF8C97FAFC7E45C99BE31138A0E443F` |
| Owner ML-DSA-87 registration | `FB38C7ABE3D12F6914A85B35101659C6EDC7E1D91395E6BD9CD0BCD2844BF89B` |
| Gas ML-DSA-87 registration | `EC66AFC336B4468F1E46B473799ABD1A6F9A3A2A50ACB7711581D760AFE1D6E3` |
| hosting-co ML-DSA-87 registration | `71F772BF91830E0811690EB0FA165409AFF2B27BC6DCC0F48450AE068C1BA07A` |
| domain-reg ML-DSA-87 registration | `E7F2A4C3468A5306A5E5EA9BA9DA67C495E145C075CED87958D1D7892A5DA8EE` |
| Owner funds gas (3 QOR) | `873C445A6FF3000FB98FB50F143DDBE6217907EBA5BBD4711E7BAD958604BACF` |
| Agent link (1 QOR / 3 QOR / 24h) | `854A64720E711BDD76A2B1B5C4B17B9B601279AFD14A93AAA524ADD0FA6D0AB5` |
| Demo pay 0.8 QOR (hosting) | `842A5C20805E32031E5EE3824D12A71D4DA2959C38B60FD8E3512E73C09FC582` |
| Demo pay 0.5 QOR (domain) | `73D558BA5307E1CEA84D4EF08A9105BB0BEBD3CFBAE1AA818A83FADA4BC5ACCB` |
| Demo pay 1.0 QOR (API credits) | `8AC91923417E436A0E9C066E6F14826A15D84CFC978741C77E727F48CC839372` |
| Demo 0.9 QOR refused by chain (daily cap) | `4FDF92F0CF71968B680CC6D3899BCBF0CE614A1E0B52D082457EE197EAA5A1C0` |
| Self-heal: old key revoked | `15004A6F4E98BA747F10D9A13BFEC7CED47E35706CF331FC019B67D4DCF8075A` |
| Self-heal: fresh key linked (0.5 / 1.5 QOR) | `AB65BC0997985384F6131855956867A4B81D96BDC10A6BA1CA2E0B1845416191` |
| Vault contract | `0x3a04f5b01a3c3051a19cd6cb820cf3c1f0309853` |
| Vault deploy tx | `0x56075cff160c905edf0ce2e3727b986ad5b2999706b4667e17cebf2c7a88675c` |
| Vault funded (1 QOR) | `0x2a582bf3d88198ba60e437a6d008a8e1256c31de03ee0ccf19a2d8c71a167e83` |
| Vault guardian-signed withdraw (0.5 QOR) | `0x02691c53afed3fc506f644c958f71509f060ec51f3615f6be24016f6eb83bed3` |
| Attack lab: over-limit refused by chain | `773A7BB10BBB11C99B9C518B6D4C41380714AA37C8CD432DF860CA63A1413925` |
| Rule restored after attack lab | `13004F16468CC906BB2FB49CCFD32D9C00E161C85D896483574FAD46E771794A` |

## Quickstart (testnet only)

```bash
npm install
node src/agent.mjs owner-init        # throwaway treasury account
node src/agent.mjs init              # agent key + gas wallet
# fund owner + gas from the faucet: https://dashboard.qorechain.io/faucet
node src/agent.mjs register owner
node src/agent.mjs register gas
node src/agent.mjs fund <gas> 3      # owner funds the gas wallet
node src/agent.mjs link 1 3          # 1 QOR per payment, 3 QOR per day, 24h
node src/agent.mjs rules             # what the chain enforces
node src/vendor.mjs init hosting-co
node src/vendor.mjs register hosting-co
node src/vendor.mjs sign hosting-co inbox/INV-2026-11-001.json  # signs one invoice -> .signed.json
# build inbox.signed.json from the signed files (attack invoice stays unsigned)
node src/agent.mjs run inbox.signed.json    # screen, pay, self-heal on attack
node src/verify.mjs                  # re-verify everything, read-only
node src/attack-lab.mjs             # scripted attacks, all refused
```

Vault (needs Foundry):

```bash
forge test                           # 7 tests, all passing
node src/vault.mjs deploy            # opens a scoped EVM window, deploys
node src/vault.mjs withdraw <to> <QOR>   # guardian ML-DSA-87 signature
```

## What the jury should check

- **Works as described (25%)** — `JUDGES.md` is a 5-minute route: run the
  demo, watch the payments land, watch the forgery refused and the key
  rotate, then re-run `node src/verify.mjs` against live testnet.
- **QoreChain tech (25%)** — hybrid ML-DSA-87 signing, PQC key
  registration, abstract-account authenticators + spending rules, scoped
  EVM window, `pqcVerify`/`pqcKeyStatus` precompiles, `@qorechain/sdk`,
  `@qorechain/evm`, `@qorechain/pqc`, MCP-readable chain state.
- **Post-quantum correctness (20%)** — `THREAT_MODEL.md` lists what each
  part stops and what it does not; `src/attack-lab.mjs` proves the refusals.
- **Originality (15%)** — self-healing rotation + incident anchoring on top
  of the bill-payer shape; the agent's defence is autonomous, not a script.
- **Clarity (15%)** — this README, `JUDGES.md`, the video, and the demo
  inbox that tells the whole story in five invoices.

## Credits

- Built with `@qorechain/sdk` 0.14.0, `@qorechain/evm`, `@qorechain/pqc`,
  `@cosmjs/stargate`, `@noble/curves`, Foundry.
- The vault's precompile interface and the "read the key from the chain,
  verify the signature on chain" pattern follow QoreChain's Workshop 2
  vault; the limits, lock, domain-separated message and events are
  QoreShield's own. Workshop 2's bill-paying agent informed the
  authenticator/spending-rule flow.
- Testnet only. No real funds, no mainnet keys, no seed phrases in the repo.

## Licence

MIT — see `LICENSE`.
