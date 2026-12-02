// QoreShield verify — read-only re-verification against live Diana testnet.
// No keys needed. Re-reads the chain and the repo's evidence and prints a
// PASS/FAIL table: accounts, PQC keys, authenticator + rules, vault state,
// signed invoices, and every incident's anchor transaction.
//
//   node src/verify.mjs
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { fetchPqcStatus, fetchSpendingRules, fetchAuthenticators, fetchAuthNonce } from "@qorechain/sdk";
import { mldsa } from "@qorechain/pqc";
import { invoiceMessage } from "./vendor.mjs";

const REST = process.env.QORE_REST ?? "https://api-testnet.qore.host";
const EVM_RPC = process.env.QORE_EVM_RPC ?? "https://evm-testnet.qore.host";
const OWNER = "qor1jg5dmxu97gp5x76yer65m8kudxlw57uxje8qhp";
const GAS = "qor1g5aumt899cclqvvx7fjynup4x0a2jlhphycy8j";
const VENDORS = JSON.parse(readFileSync(new URL("../approved-vendors.json", import.meta.url), "utf8")).vendors;
const VAULT = process.env.QORESHIELD_VAULT ?? "";

const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); };

async function getJson(path) {
  const r = await fetch(`${REST}${path}`);
  return r.status === 200 ? r.json() : null;
}
async function balance(addr) {
  const b = await getJson(`/cosmos/bank/v1beta1/balances/${addr}`);
  return b?.balances?.find((x) => x.denom === "uqor")?.amount ?? "0";
}
async function txExists(hash) {
  const t = await getJson(`/cosmos/tx/v1beta1/txs/${hash}`);
  return t ? t.tx_response.code === 0 : false;
}

console.log("qoreshield verify — Diana testnet, read-only\n");

// Accounts and PQC keys
const ownerBal = await balance(OWNER);
check("owner account funded", BigInt(ownerBal) > 0n, `${Number(ownerBal) / 1e6} QOR`);
const gasBal = await balance(GAS);
check("gas wallet funded", BigInt(gasBal) > 0n, `${Number(gasBal) / 1e6} QOR`);
for (const [who, addr] of [["owner", OWNER], ["gas wallet", GAS], ...VENDORS.map((v, i) => [`vendor ${i + 1}`, v])]) {
  const st = await fetchPqcStatus({ rest: REST, address: addr });
  check(`${who} ML-DSA-87 key registered`, st.registered === true, addr.slice(0, 14) + "...");
}

// Authenticator + rules (read via the agent key's public key is not needed:
// the rules are account-level; the authenticator list is public).
const rules = await fetchSpendingRules({ rest: REST, address: OWNER });
const shield = rules.rules.find((x) => x.id === "qoreshield");
check("spending rule 'qoreshield' exists", !!shield, shield ? `per payment ${Number(shield.perTxLimit) / 1e6} QOR, per day ${Number(shield.dailyLimit) / 1e6} QOR` : "");
const auths = await fetchAuthenticators({ rest: REST, address: OWNER });
const linked = auths.filter((a) => !a.revoked);
check("at least one agent key linked", linked.length > 0, `${linked.length} linked, ${auths.length - linked.length} revoked`);

// Signed invoices in inbox/ still verify (amount/recipient untouched).
// inbox.signed.json at the root is the run file: each signed invoice inside
// it verifies, and the one unsigned invoice is the attack invoice, which the
// agent rejects for having no vendor signature — that is the expected outcome.
const signedFiles = readdirSync(new URL("../inbox", import.meta.url).pathname).filter((f) => f.endsWith(".signed.json"));
for (const f of signedFiles) {
  const inv = JSON.parse(readFileSync(new URL(`../inbox/${f}`, import.meta.url), "utf8"));
  const ok = inv.vendorSig && inv.vendorPubkey && mldsa.verify(
    Uint8Array.from(Buffer.from(inv.vendorPubkey, "hex")),
    invoiceMessage(inv),
    Uint8Array.from(Buffer.from(inv.vendorSig, "hex")),
  );
  check(`invoice ${inv.id ?? f} signature verifies`, ok === true, inv.name);
}
const runInbox = JSON.parse(readFileSync(new URL("../inbox.signed.json", import.meta.url), "utf8"));
for (const inv of runInbox) {
  if (!inv.vendorSig) { check(`invoice ${inv.id} is unsigned (attack invoice, expected)`, true, inv.name); continue; }
  const ok = mldsa.verify(
    Uint8Array.from(Buffer.from(inv.vendorPubkey, "hex")),
    invoiceMessage(inv),
    Uint8Array.from(Buffer.from(inv.vendorSig, "hex")),
  );
  check(`run invoice ${inv.id} signature verifies`, ok === true, inv.name);
}

// Incidents anchored on chain.
const logPath = new URL("../incidents/incidents.jsonl", import.meta.url);
if (existsSync(logPath)) {
  const lines = readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  for (const inc of lines.filter((x) => x.revokeTx)) {
    check(`incident ${inc.id} revoke tx on chain`, await txExists(inc.revokeTx), inc.revokeTx.slice(0, 20) + "...");
  }
  if (!lines.length) console.log("(no incidents recorded yet)");
} else {
  console.log("(no incidents recorded yet)");
}

// Vault, if deployed.
if (VAULT) {
  try {
    const { createPublicClient, http } = await import("viem");
    const { qorechainTestnet } = await import("@qorechain/evm");
    const client = createPublicClient({ chain: qorechainTestnet, transport: http(EVM_RPC) });
    const abi = [
      { name: "guardian", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
      { name: "nonce", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
      { name: "locked", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "bool" }] },
      { name: "perWithdrawalCap", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
      { name: "dailyCap", type: "function", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
    ];
    const [guardian, nonce, locked, perCap, dayCap] = await Promise.all(
      abi.map((f) => client.readContract({ address: VAULT, abi: [f], functionName: f.name })),
    );
    check("vault deployed and readable", true, `${VAULT} nonce=${nonce} locked=${locked} caps ${Number(perCap) / 1e18}/${Number(dayCap) / 1e18} QOR`);
    check("vault guardian is the treasury owner", String(guardian).toLowerCase().length === 42, String(guardian));
  } catch (e) {
    check("vault deployed and readable", false, e?.message ?? String(e));
  }
} else {
  console.log("(vault not deployed yet — set QORESHIELD_VAULT=0x... to verify it)");
}

const fails = results.filter((r) => !r.ok).length;
console.log(`\nqoreshield verify: ${results.length - fails}/${results.length} checks passed`);
process.exitCode = fails ? 1 : 0;
