// QoreShield proof-of-control transaction — plain MsgSend from the owner
// account with a custom memo, broadcast by the owner's hybrid keys.
//
// Used when a site asks the owner to prove control of an address by sending
// a testnet transaction carrying a site-issued memo (e.g. QoreChain
// registration step 4, Connect QoreX manual proof).
//
//   node src/proof-tx.mjs <to> <qor> <memo>
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { StargateClient } from "@cosmjs/stargate";
import { EthNativeSigner, deriveUnifiedAccount } from "@qorechain/sdk";

const CHAIN_ID = "qorechain-diana";
const REST = process.env.QORE_REST ?? "https://api-testnet.qore.host";
const RPC = process.env.QORE_RPC ?? "https://rpc-testnet.qore.host";
const DIR = process.env.QORESHIELD_DIR ?? join(homedir(), ".config", "qoreshield");
const toUqor = (qor) => String(Math.round(Number(qor) * 1e6));

const readEnv = (file) => Object.fromEntries(readFileSync(file, "utf8").split("\n").filter((l) => /^[A-Z0-9_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"(.*)"$/, "$1")]));

const [to, qor, memo] = process.argv.slice(2);
if (!to || !qor || !memo) {
  console.log("usage: node src/proof-tx.mjs <to> <qor> <memo>");
  process.exit(1);
}
const owner = await deriveUnifiedAccount(readEnv(join(DIR, "owner.env")).QORE_MNEMONIC, 0);
const msg = { typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner.cosmos, toAddress: to, amount: [{ denom: "uqor", amount: toUqor(qor) }] } };
const a = await (await fetch(`${REST}/cosmos/auth/v1beta1/accounts/${owner.cosmos}`)).json();
const base = a?.account?.base_account ?? a?.account ?? {};
const signer = new EthNativeSigner(owner, { signMode: "hybrid", rest: REST });
const transport = await StargateClient.connect(RPC);
try {
  const req = { chainId: CHAIN_ID, accountNumber: BigInt(base.account_number ?? 0), sequence: BigInt(base.sequence ?? 0), memo, messages: [msg] };
  const fee = { amount: [{ denom: "uqor", amount: "120000" }], gas: "800000" };
  const res = await signer.signAndBroadcast(transport, { ...req, fee });
  if (res.code) { console.log(`REFUSED code ${res.code}: ${res.rawLog}`); process.exitCode = 1; }
  else console.log(`proof tx sent  ${res.transactionHash}\n  from ${owner.cosmos}\n  to   ${to}  ${qor} QOR\n  memo "${memo}"\n  explorer https://explore.qore.network/tx/${res.transactionHash}`);
} finally { transport.disconnect(); }
