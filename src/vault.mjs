// QoreShield vault tools — deploy and operate QoreShieldVault on the Diana
// EVM lane (chain id 9800) through a scoped EVM window.
//
// Every EVM transaction needs a registered ML-DSA-87 key and a live
// authorisation window for the sender. The window is opened by a native-lane
// message signed hybrid (secp256k1 + ML-DSA-87); this script opens one when
// needed, then sends the EVM transaction inside it.
//
//   node src/vault.mjs status [0x...]     read the vault (no keys)
//   node src/vault.mjs deploy              open window, deploy, record address
//   node src/vault.mjs withdraw <0x to> <QOR>   guardian ML-DSA-87 signature
//   node src/vault.mjs lock|unlock        guardian-only emergency lock
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { StargateClient } from "@cosmjs/stargate";
import { createPublicClient, createWalletClient, http, encodePacked, parseEther } from "viem";
import {
  qorechainTestnet, evmWindowStatus, openEvmWindowMessage, evmWindowCost,
  evmAccountFromPrivateKey, deployContract, writeContract,
} from "@qorechain/evm";
import { EthNativeSigner, deriveUnifiedAccount, deriveEvmAccount } from "@qorechain/sdk";
import { mldsa } from "@qorechain/pqc";

const CHAIN_ID = "qorechain-diana";
const EVM_CHAIN_ID = 9800;
const REST = process.env.QORE_REST ?? "https://api-testnet.qore.host";
const RPC = process.env.QORE_RPC ?? "https://rpc-testnet.qore.host";
const EVM_RPC = process.env.QORE_EVM_RPC;
const EXPLORER = "https://explore.qore.network/address/";
const DIR = process.env.QORESHIELD_DIR ?? join(homedir(), ".config", "qoreshield");
const DEPLOYMENTS = join(dirname(fileURLToPath(import.meta.url)), "..", "deployments", "diana.json");
const ARTIFACT = join(dirname(fileURLToPath(import.meta.url)), "..", "out", "QoreShieldVault.sol", "QoreShieldVault.json");

const readEnv = (file) => Object.fromEntries(readFileSync(file, "utf8").split("\n").filter((l) => /^[A-Z0-9_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"(.*)"$/, "$1")]));
const loadDeployment = () => existsSync(DEPLOYMENTS) ? JSON.parse(readFileSync(DEPLOYMENTS, "utf8")) : {};
const artifact = () => JSON.parse(readFileSync(ARTIFACT, "utf8"));

async function getJson(path) {
  const r = await fetch(`${REST}${path}`);
  return r.status === 200 ? r.json() : null;
}
const publicClient = () => createPublicClient({ chain: qorechainTestnet, transport: EVM_RPC ? http(EVM_RPC) : http() });

async function accounts() {
  const mnemonic = readEnv(join(DIR, "owner.env")).QORE_MNEMONIC;
  const unified = await deriveUnifiedAccount(mnemonic, 0);
  const evm = await deriveEvmAccount(mnemonic);
  return { unified, evm, wallet: evmAccountFromPrivateKey(`0x${Buffer.from(evm.privateKey).toString("hex")}`) };
}

// Broadcast a native-lane message set with the owner's hybrid keys.
async function broadcastNative(acc, messages, memo) {
  const a = await getJson(`/cosmos/auth/v1beta1/accounts/${acc.cosmos}`);
  const base = a?.account?.base_account ?? a?.account ?? {};
  const signer = new EthNativeSigner(acc, { signMode: "hybrid", rest: REST });
  const transport = await StargateClient.connect(RPC);
  try {
    const fee = { amount: [{ denom: "uqor", amount: "120000" }], gas: "800000" };
    return await signer.signAndBroadcast(transport, { chainId: CHAIN_ID, accountNumber: BigInt(base.account_number ?? 0), sequence: BigInt(base.sequence ?? 0), memo, messages, fee });
  } finally { transport.disconnect(); }
}

// Make sure a scoped EVM window is live for the sender; open one if not.
async function ensureWindow(owner, evmAddress) {
  const w = await evmWindowStatus({ rest: REST, address: evmAddress });
  if (w.live && w.remainingTxs > 0) {
    console.log(`EVM window live: ${w.remainingTxs} txs, ${w.remainingBlocks} blocks left`);
    return;
  }
  console.log("opening a scoped EVM window (600 blocks, 5 txs)...");
  const msg = openEvmWindowMessage({
    sender: owner.cosmos, blocks: 600, maxTxs: 5,
    maxValue: evmWindowCost({ gas: 3000000n, maxFeePerGas: 112500000000n }) * 5n,
  });
  const res = await broadcastNative(owner, [msg], "qoreshield: open scoped EVM window");
  if (res.code) throw new Error(`window open refused: ${res.rawLog}`);
  console.log(`window opened  ${res.transactionHash}`);
  await new Promise((s) => setTimeout(s, 5000));
}

const cmds = {
  async status(addr) {
    const vault = addr ?? loadDeployment().vault;
    if (!vault) throw new Error("no vault address: pass one or run deploy first");
    const client = publicClient();
    const abi = artifact().abi;
    const [guardian, nonce, locked, perCap, dayCap, balance] = await Promise.all([
      client.readContract({ address: vault, abi, functionName: "guardian" }),
      client.readContract({ address: vault, abi, functionName: "nonce" }),
      client.readContract({ address: vault, abi, functionName: "locked" }),
      client.readContract({ address: vault, abi, functionName: "perWithdrawalCap" }),
      client.readContract({ address: vault, abi, functionName: "dailyCap" }),
      client.getBalance({ address: vault }),
    ]);
    console.log(`vault     ${vault}  ${EXPLORER}${vault}`);
    console.log(`guardian  ${guardian}`);
    console.log(`balance   ${Number(balance) / 1e18} QOR   nonce ${nonce}   locked ${locked}`);
    console.log(`caps      ${Number(perCap) / 1e18} QOR per withdrawal / ${Number(dayCap) / 1e18} QOR per day`);
  },
  async deploy() {
    const { unified, evm, wallet } = await accounts();
    console.log(`guardian (EVM)  ${evm.address}`);
    await ensureWindow(unified, evm.address);
    const client = publicClient();
    const walletClient = createWalletClient({ chain: qorechainTestnet, transport: EVM_RPC ? http(EVM_RPC) : http(), account: wallet });
    const { abi, bytecode } = artifact();
    const hash = await deployContract(walletClient, {
      abi, bytecode: bytecode.object ?? bytecode,
      args: [evm.address, parseEther("1"), parseEther("3")],
    });
    console.log(`deploy tx  ${hash} — waiting for receipt...`);
    const receipt = await client.waitForTransactionReceipt({ hash });
    const vault = receipt.contractAddress;
    console.log(`vault deployed  ${vault}  ${EXPLORER}${vault}`);
    mkdirSync(dirname(DEPLOYMENTS), { recursive: true });
    writeFileSync(DEPLOYMENTS, JSON.stringify({ chain: "qorechain-diana", chainId: 9800, vault, guardian: evm.address, perWithdrawalCapQor: "1", dailyCapQor: "3", deployTx: hash }, null, 2) + "\n");
    console.log(`recorded in deployments/diana.json`);
  },
  async fund(qor) {
    const { unified, evm, wallet } = await accounts();
    const vault = loadDeployment().vault;
    if (!vault) throw new Error("no vault deployed yet");
    await ensureWindow(unified, evm.address);
    const client = publicClient();
    const walletClient = createWalletClient({ chain: qorechainTestnet, transport: EVM_RPC ? http(EVM_RPC) : http(), account: wallet });
    const hash = await walletClient.sendTransaction({ to: vault, value: parseEther(qor) });
    console.log(`funded vault with ${qor} QOR  ${hash}`);
    await client.waitForTransactionReceipt({ hash });
  },
  async withdraw(to, qor) {
    const { unified, evm, wallet } = await accounts();
    const vault = loadDeployment().vault;
    if (!vault) throw new Error("no vault deployed yet");
    const client = publicClient();
    const { abi } = artifact();
    const nonce = await client.readContract({ address: vault, abi, functionName: "nonce" });
    const amount = parseEther(qor);
    // The exact bytes the contract checks: abi.encodePacked("QoreShield:withdraw:v1",
    // block.chainid, address(this), to, amount, nonce).
    const message = encodePacked(
      ["string", "uint256", "address", "address", "uint256", "uint256"],
      ["QoreShield:withdraw:v1", BigInt(EVM_CHAIN_ID), vault, to, amount, nonce],
    );
    const sig = mldsa.sign(unified.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
    console.log(`guardian ML-DSA-87 signature ready (nonce ${nonce}, ${qor} QOR -> ${to.slice(0, 10)}...)`);
    await ensureWindow(unified, evm.address);
    const walletClient = createWalletClient({ chain: qorechainTestnet, transport: EVM_RPC ? http(EVM_RPC) : http(), account: wallet });
    const hash = await writeContract(walletClient, { address: vault, abi, functionName: "withdraw", args: [to, amount, `0x${Buffer.from(sig).toString("hex")}`] });
    console.log(`withdraw tx  ${hash}`);
    const receipt = await client.waitForTransactionReceipt({ hash });
    console.log(receipt.status === "success" ? `WITHDREW ${qor} QOR from the vault` : `withdraw FAILED (status ${receipt.status})`);
  },
  async lock() { await cmds.setLock(true); },
  async unlock() { await cmds.setLock(false); },
  async setLock(locked) {
    const { unified, evm, wallet } = await accounts();
    const vault = loadDeployment().vault;
    if (!vault) throw new Error("no vault deployed yet");
    await ensureWindow(unified, evm.address);
    const walletClient = createWalletClient({ chain: qorechainTestnet, transport: EVM_RPC ? http(EVM_RPC) : http(), account: wallet });
    const hash = await writeContract(walletClient, { address: vault, abi: artifact().abi, functionName: locked ? "lock" : "unlock", args: [] });
    console.log(`vault ${locked ? "locked" : "unlocked"}  ${hash}`);
  },
};

const [cmd, ...args] = process.argv.slice(2);
if (!cmds[cmd]) {
  console.log("qoreshield vault tools (Diana EVM lane, chain 9800)\n  node src/vault.mjs status|deploy|withdraw|lock|unlock");
  process.exit(cmd ? 1 : 0);
}
cmds[cmd](...args).catch((e) => { console.error(`error: ${e?.message ?? e}`); process.exitCode = 1; });
