"""Deterministic Autonomous Payer & Payee engine for tUSD8 PayStream.

No API key, no LLM, no network. The agents decide from typed, seeded invoice data;
the Solidity contract remains the source of truth for all money movement.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, asdict


@dataclass(frozen=True)
class Invoice:
    id: str
    amount: float          # human tUSD8 units (6 decimals on chain)
    expiry_s: int          # seconds from batch start
    policy_hash: str
    delivered_hash: str    # what the provider actually produced
    payer: str
    payee: str


@dataclass(frozen=True)
class Decision:
    invoice_id: str
    action: str            # RELEASE | REFUND | DISPUTE | REJECT
    reason: str
    amount: float = 0.0


class PayerAgent:
    """Verifies proof-of-work hash before releasing; rejects expired/invalid."""

    def __init__(self, now_s: int = 0):
        self.now_s = now_s

    def decide(self, iv: Invoice) -> Decision:
        if self.now_s > iv.expiry_s:
            return Decision(iv.id, "REFUND", "INVOICE_EXPIRED", iv.amount)
        if iv.delivered_hash != iv.policy_hash:
            return Decision(iv.id, "DISPUTE", "HASH_MISMATCH", iv.amount)
        if iv.amount <= 0:
            return Decision(iv.id, "REJECT", "BAD_AMOUNT", iv.amount)
        return Decision(iv.id, "RELEASE", "PROOF_VERIFIED", iv.amount)


def make_batch(n: int = 12) -> list[Invoice]:
    """Seeded fixture set with a mix of valid, tampered, and expired invoices."""
    out = []
    for i in range(n):
        kind = ["ok", "ok", "tampered", "expired"][i % 4]
        delivered = "work-v1" if kind == "ok" else ("tampered-v2" if kind == "tampered" else "work-v1")
        expiry = 10 if kind == "expired" else 3600
        iid = hashlib.sha256(f"paystream|{i}|{kind}".encode()).hexdigest()[:16]
        out.append(Invoice(
            id=iid, amount=round(1.0 + i * 0.5, 2),
            expiry_s=expiry,
            policy_hash=hashlib.sha256(b"work-v1").hexdigest(),
            delivered_hash=hashlib.sha256(delivered.encode()).hexdigest(),
            payer="payer-agent", payee="payee-agent",
        ))
    return out


def run(n: int = 12, now_s: int = 100) -> dict:
    batch = make_batch(n)
    agent = PayerAgent(now_s=now_s)
    decisions = [agent.decide(iv) for iv in batch]
    released = [d for d in decisions if d.action == "RELEASE"]
    blocked = [d for d in decisions if d.action in ("DISPUTE", "REFUND", "REJECT")]
    reasons = {}
    for d in blocked:
        reasons[d.reason] = reasons.get(d.reason, 0) + 1
    transcript = json.dumps(
        [{"invoice": asdict(iv), "decision": asdict(d)} for iv, d in zip(batch, decisions)],
        sort_keys=True,
    )
    return {
        "invoices": n,
        "released": len(released),
        "blocked": len(blocked),
        "block_reasons": reasons,
        "value_released": round(sum(d.amount for d in released), 2),
        "transcript_sha256": hashlib.sha256(transcript.encode()).hexdigest(),
        "batch": batch,
        "decisions": decisions,
    }


if __name__ == "__main__":
    r = run()
    print(json.dumps({k: v for k, v in r.items() if k not in ("batch", "decisions")}, indent=2))
