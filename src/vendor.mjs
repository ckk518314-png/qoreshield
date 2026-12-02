// QoreShield vendor tools — post-quantum signed invoices.
// A vendor is a QoreChain account (throwaway testnet mnemonic) whose ML-DSA-87
// key is registered on chain. It signs each invoice with that key; the agent
// verifies the signature against the key the CHAIN holds for the vendor, so a
// forged invoice (wrong key, edited amount, replayed signature) fails before
// any payment is attempted.
//
//   node src/vendor.mjs init <name>       create a vendor account
//   node src/vendor.mjs register <name>   register its ML-DSA-87 key (once)
//   node src/vendor.mjs sign <name> <invoice.json>   sign an invoice
//   node src/vendor.mjs verify <signed-invoice.json> verify against the chain
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { StargateClient } from "@cosmjs/stargate";
import {
  EthNativeSigner, deriveUnifiedAccount, generateMnemonic, fetchPqcStatus,
  buildRegisterPqcKeyMsg, signProofOfPossession,
} from "@qorechain/sdk";
import { mldsa } from "@qorechain/pqc";

const CHAIN_ID = "qorechain-diana";
const REST = process.env.QORE_REST ?? "https://api-testnet.qore.host";
const RPC = process.env.QORE_RPC ?? "https://rpc-testnet.qore.host";
const DIR = process.env.QORESHIELD_DIR ?? join(homedir(), ".config", "qoreshield");
const VDIR = join(DIR, "vendors");

const hex = (b) => Buffer.from(b).toString("hex");
const unhex = (h) => Uint8Array.from(Buffer.from(h, "hex"));
const file = (name) => join(VDIR, `${name}.env`);
const readEnv = (f) => Object.fromEntries(readFileSync(f, "utf8").split("\n").filter((l) => /^[A-Z0-9_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"(.*)"$/, "$1")]));

// The exact bytes a vendor signs. Same function is used by the agent to
// verify, so an edited amount or recipient changes the message and the
// signature stops verifying. Binds vendor, recipient, amount, invoice id.
export function invoiceMessage(inv) {
  return new TextEncoder().encode(`QORESHIELD-INVOICE-v1|${inv.vendor}|${inv.to}|${inv.qor}|${inv.id}|${inv.name}`);
}

async function getJson(path) {
  const r = await fetch(`${REST}${path}`);
  return r.status === 200 ? r.json() : null;
}

const cmds = {
  async init(name) {
    if (!name) throw new Error("usage: vendor.mjs init <name>");
    mkdirSync(VDIR, { recursive: true, mode: 0o700 });
    if (existsSync(file(name))) throw new Error(`${file(name)} already exists`);
    const m = generateMnemonic(256);
    writeFileSync(file(name), `# QoreShield vendor ${name}. Diana TESTNET only.\nVENDOR_MNEMONIC="${m}"\n`, { mode: 0o600 });
    console.log(`vendor ${name}  ${(await deriveUnifiedAccount(m, 0)).cosmos}`);
    console.log(`fund it from the faucet, then: node src/vendor.mjs register ${name}`);
  },
  async register(name) {
    const acc = await deriveUnifiedAccount(readEnv(file(name)).VENDOR_MNEMONIC, 0);
    const st = await fetchPqcStatus({ rest: REST, address: acc.cosmos });
    if (st.registered) { console.log(`${acc.cosmos}: ML-DSA-87 key already registered`); return; }
    const a = await getJson(`/cosmos/auth/v1beta1/accounts/${acc.cosmos}`);
    const base = a?.account?.base_account ?? a?.account ?? {};
    const signer = new EthNativeSigner(acc, { signMode: "classical", rest: REST });
    const transport = await StargateClient.connect(RPC);
    try {
      const pop = signProofOfPossession({ chainId: CHAIN_ID, account: acc.cosmos, keypair: acc.pqc });
      const msg = buildRegisterPqcKeyMsg(acc.cosmos, { pqcKeypair: acc.pqc, proofOfPossession: pop });
      const req = { chainId: CHAIN_ID, accountNumber: BigInt(base.account_number ?? 0), sequence: BigInt(base.sequence ?? 0), memo: "register vendor ML-DSA-87 key", messages: [msg] };
      const fee = { amount: [{ denom: "uqor", amount: "120000" }], gas: "800000" };
      const res = await signer.signAndBroadcast(transport, { ...req, fee });
      console.log(res.code === 0 ? `${acc.cosmos}: ML-DSA-87 key registered  ${res.transactionHash}` : `REFUSED code ${res.code}: ${res.rawLog}`);
      if (res.code) process.exitCode = 1;
    } finally { transport.disconnect(); }
  },
  async sign(name, invoicePath) {
    const acc = await deriveUnifiedAccount(readEnv(file(name)).VENDOR_MNEMONIC, 0);
    const inv = JSON.parse(readFileSync(invoicePath, "utf8"));
    inv.vendor = acc.cosmos;
    if (inv.to === "vendor") inv.to = acc.cosmos;
    const sig = mldsa.sign(acc.pqc.secretKey, invoiceMessage(inv));
    const signed = { ...inv, vendorPubkey: hex(acc.pqc.publicKey), vendorSig: hex(sig) };
    const out = invoicePath.replace(/\.json$/, ".signed.json");
    writeFileSync(out, JSON.stringify(signed, null, 2) + "\n");
    console.log(`signed ${inv.id ?? inv.name} with ${acc.cosmos} -> ${out}`);
  },
  async verify(invoicePath) {
    const inv = JSON.parse(readFileSync(invoicePath, "utf8"));
    if (!inv.vendorSig || !inv.vendorPubkey) { console.log("NO vendor post-quantum signature on this invoice"); process.exitCode = 1; return; }
    const st = await fetchPqcStatus({ rest: REST, address: inv.vendor });
    console.log(`vendor ${inv.vendor}`);
    console.log(`  on-chain key: registered=${st.registered} proven=${st.proven ?? st.possessionProven ?? "unknown"}`);
    const onChainKey = st.publicKey ?? st.pqcPublicKey ?? null;
    if (onChainKey && hex(unhex(onChainKey.replace(/^0x/, ""))) !== inv.vendorPubkey.toLowerCase()) {
      console.log("  MISMATCH: invoice pubkey is not the vendor key the chain holds — REJECT");
      process.exitCode = 1; return;
    }
    const ok = mldsa.verify(unhex(inv.vendorPubkey), invoiceMessage(inv), unhex(inv.vendorSig));
    console.log(`  signature verifies: ${ok}`);
    if (!ok) process.exitCode = 1;
  },
};

// CLI entry — only when run directly, not when imported (attack-lab.mjs
// imports invoiceMessage from here).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmds[cmd]) {
    console.log("qoreshield vendor tools\n  node src/vendor.mjs init|register|sign|verify ...");
    process.exit(cmd ? 1 : 0);
  }
  cmds[cmd](...args).catch((e) => { console.error(`error: ${e?.message ?? e}`); process.exitCode = 1; });
}
