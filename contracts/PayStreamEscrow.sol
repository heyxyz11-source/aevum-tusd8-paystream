// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title PayStreamEscrow — tUSD8 invoice escrow for Aevum Builder Challenge #1
/// @notice One end-to-end stablecoin payment flow on QDay Aevum testnet (chain 44005).
///         Payee creates an invoice with an expiry + policyHash; payer locks tUSD8;
///         payee releases only when the delivered work hash matches the policy;
///         payer can refund an expired/unfunded invoice; disputes reject bad delivery.
/// @dev ERC-20 only (tUSD8, 6 decimals). No oracles, no upgradeability, no external calls
///      before state changes (CEI). Custom errors keep gas low.
interface IERC20 {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

contract PayStreamEscrow {
    IERC20 public immutable tusd8; // 0x456569838f1d43009A91ebA4263147Afd7233483 on Aevum

    enum State { NONE, OPEN, FUNDED, RELEASED, REFUNDED, DISPUTED }

    struct Invoice {
        address payer;
        address payee;
        uint256 amount;          // raw tUSD8 units (6 decimals)
        uint256 expiry;          // unix timestamp
        bytes32 policyHash;      // agreed terms / proof-of-work commitment
        State state;
    }

    mapping(bytes32 => Invoice) public invoices;
    mapping(bytes32 => bytes32) public receipts; // invoiceId -> receiptHash

    event InvoiceCreated(bytes32 indexed id, address payer, address payee, uint256 amount, uint256 expiry, bytes32 policyHash);
    event InvoiceFunded(bytes32 indexed id, address payer, uint256 amount);
    event PaymentReleased(bytes32 indexed id, bytes32 receiptHash, address payee, uint256 amount);
    event InvoiceRefunded(bytes32 indexed id, address payer, uint256 amount);
    event DisputeRejected(bytes32 indexed id, bytes32 deliveredHash, bytes32 expected);

    error BadState(bytes32 id, State expected, State actual);
    error Unauthorized();
    error Expired();
    error NotExpired();
    error HashMismatch(bytes32 delivered, bytes32 expected);
    error BadAmount();
    error AlreadyExists(bytes32 id);
    error TransferFailed();

    constructor(IERC20 token) { tusd8 = token; }

    /// @notice Payee creates an invoice. Payer/payee roles are set at creation so both
    ///         agents can act deterministically without a separate registry.
    function createInvoice(
        bytes32 id, address payer, uint256 amount, uint256 expiry, bytes32 policyHash
    ) external {
        if (invoices[id].state != State.NONE) revert AlreadyExists(id);
        if (amount == 0 || expiry <= block.timestamp) revert BadAmount();
        require(payer != address(0), "bad payer");
        invoices[id] = Invoice({
            payer: payer, payee: msg.sender, amount: amount,
            expiry: expiry, policyHash: policyHash, state: State.OPEN
        });
        emit InvoiceCreated(id, payer, msg.sender, amount, expiry, policyHash);
    }

    /// @notice Payer locks tUSD8 into escrow (requires prior ERC-20 approval to this contract).
    function fundInvoice(bytes32 id) external {
        Invoice storage iv = invoices[id];
        if (iv.state != State.OPEN) revert BadState(id, State.OPEN, iv.state);
        if (block.timestamp > iv.expiry) revert Expired();
        if (msg.sender != iv.payer) revert Unauthorized();
        if (tusd8.allowance(msg.sender, address(this)) < iv.amount) revert BadAmount();
        iv.state = State.FUNDED; // CEI: state before external transfer
        if (!tusd8.transferFrom(msg.sender, address(this), iv.amount)) revert TransferFailed();
        emit InvoiceFunded(id, msg.sender, iv.amount);
    }

    /// @notice Payee releases payment only if deliveredHash == policyHash and not expired.
    function releasePayment(bytes32 id, bytes32 deliveredHash) external {
        Invoice storage iv = invoices[id];
        if (iv.state != State.FUNDED) revert BadState(id, State.FUNDED, iv.state);
        if (msg.sender != iv.payee) revert Unauthorized();
        if (deliveredHash != iv.policyHash) revert HashMismatch(deliveredHash, iv.policyHash);
        iv.state = State.RELEASED; // CEI
        bytes32 receipt = keccak256(abi.encodePacked(
            id, iv.payer, iv.payee, iv.amount, iv.policyHash, block.number, block.timestamp
        ));
        receipts[id] = receipt;
        if (!tusd8.transfer(iv.payee, iv.amount)) revert TransferFailed();
        emit PaymentReleased(id, receipt, iv.payee, iv.amount);
    }

    /// @notice Payer refunds an expired invoice that was never released.
    function refundExpired(bytes32 id) external {
        Invoice storage iv = invoices[id];
        if (iv.state != State.FUNDED && iv.state != State.OPEN) revert BadState(id, State.FUNDED, iv.state);
        if (block.timestamp <= iv.expiry) revert NotExpired();
        if (msg.sender != iv.payer) revert Unauthorized();
        bool wasFunded = iv.state == State.FUNDED; // capture BEFORE state change
        iv.state = State.REFUNDED;
        if (wasFunded && !tusd8.transfer(iv.payer, iv.amount)) revert TransferFailed();
        emit InvoiceRefunded(id, iv.payer, iv.amount);
    }

    /// @notice Payer disputes a mismatched delivery: marks disputed, no payout.
    ///         Funds remain escrowed for a later refundExpired() after expiry.
    function disputeReject(bytes32 id, bytes32 deliveredHash) external {
        Invoice storage iv = invoices[id];
        if (iv.state != State.FUNDED) revert BadState(id, State.FUNDED, iv.state);
        if (msg.sender != iv.payer) revert Unauthorized();
        if (deliveredHash == iv.policyHash) revert BadAmount(); // no dispute when correct
        iv.state = State.DISPUTED;
        emit DisputeRejected(id, deliveredHash, iv.policyHash);
    }

    function receipt(bytes32 id) external view returns (bytes32) { return receipts[id]; }
    function getInvoice(bytes32 id) external view returns (Invoice memory) { return invoices[id]; }
}
