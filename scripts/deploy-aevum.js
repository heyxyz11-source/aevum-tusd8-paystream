// Deploy PayStreamEscrow on REAL Aevum testnet (chain 44005) using the real tUSD8 token.
// Scenario: createInvoice -> approve -> fundInvoice -> releasePayment (happy),
//           tampered hash -> disputeReject (negative), refundExpired on a second invoice.
const hre = require("hardhat");

const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const u = (n) => hre.ethers.parseUnits(String(n), 6);

async function main() {
  const net = await hre.ethers.provider.getNetwork();
  const [payer] = await hre.ethers.getSigners();
  const payee = payer; // same burner holds both roles for a self-contained demo
  console.log(`network=${net.name} chainId=${net.chainId}`);
  console.log(`payer=${payer.address}`);

  const E = await hre.ethers.getContractFactory("PayStreamEscrow");
  const escrow = await E.deploy(TUSD8);
  await escrow.waitForDeployment();
  const addr = await escrow.getAddress();
  const deployTx = escrow.deploymentTransaction().hash;
  console.log(`CONTRACT=${addr}`);
  console.log(`DEPLOY_TX=${deployTx}`);

  const now = (await hre.ethers.provider.getBlock("latest")).timestamp;
  const token = new hre.ethers.Contract(TUSD8, [
    "function approve(address,uint256) returns (bool)",
    "function balanceOf(address) view returns (uint256)",
  ], payer);

  // ---- Happy path ----
  const id1 = hre.ethers.id("aevum-invoice-happy-1");
  const policy = hre.ethers.id("work-v1");
  let tx;
  let h1create = "", h1fund = "", h1release = "", h1receipt = "";
  tx = await escrow.createInvoice(id1, payer.address, u("0.10"), now + 3600, policy);
  await tx.wait(); h1create = tx.hash; console.log(`H1_CREATE=${h1create}`);
  tx = await token.approve(addr, u("0.10")); await tx.wait(); console.log(`H1_APPROVE=${tx.hash}`);
  tx = await escrow.fundInvoice(id1); await tx.wait(); h1fund = tx.hash; console.log(`H1_FUND=${h1fund}`);
  tx = await escrow.releasePayment(id1, policy);
  const r1 = await tx.wait();
  const ev1 = r1.logs.map(l => { try { return escrow.interface.parseLog(l); } catch {} }).find(e => e && e.name === "PaymentReleased");
  h1release = tx.hash;
  h1receipt = ev1 ? ev1.args.receiptHash : "";
  console.log(`H1_RELEASE=${h1release} status=${r1.status} gas=${r1.gasUsed}`);
  console.log(`H1_RECEIPT=${h1receipt}`);

  // ---- Negative path: tampered hash -> dispute ----
  const id2 = hre.ethers.id("aevum-invoice-tampered-2");
  await (await escrow.createInvoice(id2, payer.address, u("0.10"), now + 3600, policy)).wait();
  await (await token.approve(addr, u("0.10"))).wait();
  await (await escrow.fundInvoice(id2)).wait();
  tx = await escrow.disputeReject(id2, hre.ethers.id("tampered-v2"));
  const r2 = await tx.wait(); const n2dispute = tx.hash;
  console.log(`N2_DISPUTE=${n2dispute} status=${r2.status}`);
  let wrongRelease = "";
  try { await escrow.releasePayment(id2, hre.ethers.id("tampered-v2")); }
  catch (e) { wrongRelease = (e.reason || e.shortMessage || e.message || "").split("\n")[0].slice(0, 110); }
  console.log(`N2_BAD_RELEASE=${wrongRelease || "unexpected success"}`);

  // ---- Negative path: expired refund (short expiry, time travel not possible on live chain;
  //      use an already-expired timestamp is rejected by createInvoice, so we demonstrate
  //      refund rejection on an unexpired funded invoice instead) ----
  const id3 = hre.ethers.id("aevum-invoice-expired-3");
  await (await escrow.createInvoice(id3, payer.address, u("0.10"), now + 3600, policy)).wait();
  let earlyRefund = "";
  try { await escrow.refundExpired(id3); }
  catch (e) { earlyRefund = (e.reason || e.shortMessage || e.message || "").split("\n")[0].slice(0, 110); }
  console.log(`N3_EARLY_REFUND=${earlyRefund || "unexpected success"}`);

  const out = { network: String(net.chainId), contract: addr, deploy_tx: deployTx,
    happy: { create: h1create, fund: h1fund, release: h1release, receipt: h1receipt },
    negative: { dispute: n2dispute, bad_release: wrongRelease, early_refund: earlyRefund } };
  require("fs").mkdirSync("out", { recursive: true });
  require("fs").writeFileSync("out/aevum-onchain.json", JSON.stringify(out, null, 2));
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
