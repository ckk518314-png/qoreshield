# QoreShield — threat model

What each part stops, and what it does not. Honest limits beat a claimed
silver bullet.

## Stopped

| Attack | What stops it |
|---|---|
| Forged invoice (vendor never signed it) | The invoice must carry the vendor's ML-DSA-87 signature, verified against the key the chain holds for that vendor. A signature from any other key fails. |
| Edited amount / edited recipient | The signed message binds vendor, recipient, amount, invoice id and name. Editing any of them makes the signature stop verifying. |
| Prompt injection in an invoice memo | Heuristic screen + LLM screen reject injection patterns before any payment is attempted. |
| Unknown vendor | The owner keeps an approved-vendor allowlist in the repo. Any other address is rejected. |
| Payment over the per-payment or daily limit | The spending rules live on chain (authenticator + `qoreshield` rule). The chain refuses the payment; the agent's code has no limit check to bypass. |
| Replay of a payment | The vault's nonce: one ML-DSA-87 signature works once. (See "Not stopped" for the native lane.) |
| Stolen agent key (ed25519) | The key can only spend inside the on-chain rules, and the owner (or the agent's self-heal) revokes it. After revocation the chain refuses it. |
| Stolen / quantum-derived classical key | The vault releases money only on an ML-DSA-87 signature verified by the `pqcVerify` precompile. A classical key alone — however it was obtained — cannot move vault funds. |
| Agent gone rogue / fully compromised | It can still only spend inside the rules, and only the owner's liquid balance, never the vault. The self-heal revokes and rotates on the first compromise signal. |
| EVM transaction outside the window | Every EVM transaction needs a live scoped EVM window (transaction, value, duration and target limits). A transaction outside it is refused. |

## Not stopped

- **Full mnemonic compromise.** If the owner's seed phrase leaks, the
  attacker holds both the classical and the ML-DSA-87 key and can sign
  anything. No software design fixes a leaked seed; keep it offline.
- **Vendor key compromise.** If a vendor's own ML-DSA-87 key is stolen, the
  attacker can sign real-looking invoices from that vendor. Mitigation:
  the allowlist is small, the per-payment and daily caps bound the damage,
  and the owner can remove the vendor from the list.
- **LLM misclassification.** The LLM screen can be wrong in either
  direction. It is a second opinion only: the vendor signature, the
  allowlist and the on-chain rules still hold when it is wrong.
- **Invoice replay on the native lane.** The agent pays native QOR through
  the authenticator; two identical invoices inside the daily cap would both
  pay. The vault's nonce protects vault funds, not native-lane repeats.
  (Mitigation in the roadmap: an on-chain paid-invoice registry.)
- **Chain / faucet / RPC downtime.** The agent needs the testnet to be up.
  Nothing here is a fallback for a dead chain.
- **Owner social engineering.** The owner is the root of trust for the
  allowlist, the rules and the guardian key. If the owner is tricked into
  approving a bad vendor or a loose rule, the agent will obey it.

## Found while building (verified on testnet, 2026-12-02)

- **A phantom-execute tx can return code 0 while the inner payment is
  refused.** The relayer's outer transaction succeeds (fee paid) and the
  send is dropped by the spending rule. Checking the tx code alone would
  report a refused payment as paid. The agent's `pay` path therefore
  decodes the authenticator execution (`decodeAuthenticatorExecutions`)
  and treats a failed inner execution as a refusal. The attack lab
  initially made the code-0 mistake and flagged a false alarm; the fix
  and the re-run are in `src/attack-lab.mjs`.
- **One spending-rule set per account.** Linking a new authenticator
  replaces the account's rule set — the attack lab's own rule once
  replaced the production `qoreshield` rule, leaving the live agent key
  with no limits until it was re-linked. The lab now saves the
  production rule first and restores it at the end; `src/verify.mjs`
  checks the rule exists.
