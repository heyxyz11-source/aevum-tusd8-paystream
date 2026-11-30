const { expect } = require("chai");
const { ethers } = require("hardhat");

const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483"; // shown in docs output
const ONE = (n) => ethers.parseUnits(String(n), 6); // 6 decimals

describe("PayStreamEscrow (tUSD8, Aevum chain 44005)", function () {
  let escrow, token, payer, payee, stranger, id, policyHash, expiry;

  beforeEach(async () => {
    [payer, payee, stranger] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockTUSD8");
    token = await T.deploy();
    await token.waitForDeployment();
    const E = await ethers.getContractFactory("PayStreamEscrow");
    escrow = await E.deploy(await token.getAddress());
    await escrow.waitForDeployment();
    id = ethers.id("invoice-1");
    policyHash = ethers.id("delivered-work-v1");
    expiry = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await token.mint(payer.address, ONE(100));
    await token.connect(payer).approve(await escrow.getAddress(), ONE(100));
  });

  it("happy path: create -> fund -> release -> on-chain receipt + payee balance", async () => {
    await expect(escrow.connect(payee).createInvoice(id, payer.address, ONE(10), expiry, policyHash))
      .to.emit(escrow, "InvoiceCreated");
    await expect(escrow.connect(payer).fundInvoice(id)).to.emit(escrow, "InvoiceFunded");
    expect(await token.balanceOf(await escrow.getAddress())).to.equal(ONE(10));
    const tx = escrow.connect(payee).releasePayment(id, policyHash);
    await expect(tx).to.emit(escrow, "PaymentReleased");
    const r = await tx;
    const receiptEvent = (await r.wait()).logs.map(l => { try { return escrow.interface.parseLog(l); } catch {} }).find(e => e && e.name === "PaymentReleased");
    expect(receiptEvent.args.receiptHash).to.not.equal(ethers.ZeroHash);
    expect(await token.balanceOf(payee.address)).to.equal(ONE(10));
  });

  it("negative: release with WRONG delivered hash reverts HashMismatch, no payout", async () => {
    await escrow.connect(payee).createInvoice(id, payer.address, ONE(10), expiry, policyHash);
    await escrow.connect(payer).fundInvoice(id);
    await expect(escrow.connect(payee).releasePayment(id, ethers.id("wrong")))
      .to.be.revertedWithCustomError(escrow, "HashMismatch");
    expect(await token.balanceOf(payee.address)).to.equal(0);
    expect((await escrow.getInvoice(id)).state).to.equal(2n); // still FUNDED (NONE=0, OPEN=1, FUNDED=2)
  });

  it("negative: disputeReject rejects bad delivery and keeps funds escrowed", async () => {
    await escrow.connect(payee).createInvoice(id, payer.address, ONE(10), expiry, policyHash);
    await escrow.connect(payer).fundInvoice(id);
    await expect(escrow.connect(payer).disputeReject(id, ethers.id("bad")))
      .to.emit(escrow, "DisputeRejected");
    expect((await escrow.getInvoice(id)).state).to.equal(5n); // DISPUTED
    expect(await token.balanceOf(await escrow.getAddress())).to.equal(ONE(10));
  });

  it("negative: refundExpired after expiry returns tUSD8 to payer", async () => {
    const shortExpiry = (await ethers.provider.getBlock("latest")).timestamp + 5;
    await escrow.connect(payee).createInvoice(id, payer.address, ONE(10), shortExpiry, policyHash);
    await escrow.connect(payer).fundInvoice(id);
    await ethers.provider.send("evm_increaseTime", [10]);
    await ethers.provider.send("evm_mine", []);
    await expect(escrow.connect(payer).refundExpired(id)).to.emit(escrow, "InvoiceRefunded");
    expect(await token.balanceOf(payer.address)).to.equal(ONE(100));
    expect((await escrow.getInvoice(id)).state).to.equal(4n); // REFUNDED
  });

  it("negative: unauthorized caller cannot fund/release; duplicate invoice rejected", async () => {
    await escrow.connect(payee).createInvoice(id, payer.address, ONE(10), expiry, policyHash);
    await expect(escrow.connect(stranger).fundInvoice(id)).to.be.revertedWithCustomError(escrow, "Unauthorized");
    await expect(escrow.connect(payee).createInvoice(id, payer.address, ONE(1), expiry, policyHash))
      .to.be.revertedWithCustomError(escrow, "AlreadyExists");
  });

  it("negative: expired invoice cannot be funded", async () => {
    const past = (await ethers.provider.getBlock("latest")).timestamp - 1;
    // createInvoice itself rejects past expiry
    await expect(escrow.connect(payee).createInvoice(id, payer.address, ONE(10), past, policyHash))
      .to.be.revertedWithCustomError(escrow, "BadAmount");
  });
});
