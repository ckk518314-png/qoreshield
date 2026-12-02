# AI usage — how QoreShield was built

Best AI-Native Build requirement: this file documents the workflow, the
generated work and the human contribution.

## Workflow

1. **Recon (AI + human):** the AI assistant read the official rules, prize
   split and Builder FAQ from build.qorechain.io, the Workshop 2 agent and
   vault docs from docs.qorechain.io, and the public project pages of the
   leading entries in the track. The human (Keke Chen) set the goal —
   first place, not a filler submission — and the constraint: testnet only,
   no money spent, no card bound.
2. **Design (human-led):** the human chose the concept — a self-healing
   treasury agent — and the security shape (vendor ML-DSA-87 signatures,
   on-chain spending rules, vault as second lock, autonomous revoke +
   rotate). The AI proposed the component list; the human cut it to what
   fits in the remaining time.
3. **Implementation (AI-generated, human-verified):** the AI wrote the agent
   (`src/agent.mjs`), the vendor tools (`src/vendor.mjs`), the vault
   contract and its tests, the attack lab and the verifier, and the docs.
   The human verified every on-chain result himself (explorer links,
   balances, refusals) before it was claimed anywhere.
4. **Runtime AI (in the product):** the agent itself screens invoices with
   an LLM through OpenRouter (free model, `baidu/ernie-5.5-flash-preview:free`
   by default) as a second opinion next to heuristic rules. If no API key is
   configured, or the call fails, the heuristic verdict stands and the log
   says so — the agent never pays on an LLM answer it did not get.
5. **Video:** the demo video was assembled from real terminal runs and
   explorer pages; nothing in it is staged or simulated.

## What the AI generated

- All source code in `src/` and `contracts/` (Node.js agent, vendor tools,
  vault contract, attack lab, verifier).
- All tests (`forge test`, 7 passing) and the demo inbox.
- This README, `JUDGES.md`, `THREAT_MODEL.md`, and this file.
- The cover image and the video edit.

## What the human did

- Set the goal, the concept and the security requirements.
- Chose the track and the first-place standard.
- Created the accounts, funded the testnet wallets, and verified every
  on-chain transaction and refusal in the explorer.
- Reviewed the threat model and cut every claim the evidence did not support.
- Made the final submission decisions (registration, project page, video).

## Tools

- Muse Spark (Meta) as the coding agent, driven by the human in chat.
- OpenRouter (free model) as the agent's invoice screener at runtime.
- `@qorechain/sdk`, `@qorechain/evm`, `@qorechain/pqc`, Foundry, Node.js.
- No AI-generated keys, seed phrases or credentials exist in this repo.
