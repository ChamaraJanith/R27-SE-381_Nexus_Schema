import argparse
import hashlib
import json
import random
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, Iterable

from faker import Faker

BCRYPT_CHARS = "./ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
PRECISION_EDGE_VALUES = [
    Decimal("9999999999999.9999"),
    Decimal("123456789012.3457"),
    Decimal("0.0001"),
    Decimal("876543210987.6543"),
]

PII_COLUMNS: dict[str, list[str]] = {
    "customers": ["full_name", "nic_number", "email", "phone", "home_address", "date_of_birth", "password_hash"],
    "accounts": ["account_number"],
    "beneficiaries": ["beneficiary_name", "beneficiary_iban"],
    "transactions": ["counterparty_account"],
    "audit_logs": ["ip_address"],
}


def sql_val(v: Any) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, Decimal)):
        return str(v)
    escaped = str(v).replace("'", "''").replace("\n", " ").replace("\r", " ")
    return f"'{escaped}'"


def fake_bcrypt_hash(seed_str: str) -> str:
    """Fast synthetic 60-char bcrypt-format hash (avoids slow hashing x15k)."""
    digest = hashlib.sha256(seed_str.encode("utf-8")).digest()
    body = "".join(BCRYPT_CHARS[b % 64] for b in (digest + digest)[:53])
    return f"$2b$12${body}"


def fake_sl_nic(index: int) -> str:
    """Guaranteed-unique synthetic Sri Lankan NIC formats (old & new)."""
    if index % 2 == 0:
        yy = 60 + (index % 39)
        digits = f"{1000000 + index:07d}"
        suffix = "V" if index % 4 == 0 else "X"
        return f"{yy}{digits}{suffix}"
    yyyy = 1970 + (index % 35)
    digits = f"{10000000 + index:08d}"
    return f"{yyyy}{digits}"


def rand_timestamp(rng: random.Random, start_year: int = 2022, end_year: int = 2026) -> str:
    start = datetime(start_year, 1, 1)
    end = datetime(end_year, 12, 1)
    delta_secs = int((end - start).total_seconds())
    ts = start + timedelta(seconds=rng.randint(0, delta_secs))
    return ts.strftime("%Y-%m-%d %H:%M:%S")


def write_inserts(
    f,
    table: str,
    columns: list[str],
    rows: Iterable[tuple[Any, ...]],
    batch_size: int,
) -> int:
    col_sql = ", ".join(columns)
    buf: list[str] = []
    count = 0

    for row in rows:
        buf.append("(" + ", ".join(sql_val(x) for x in row) + ")")
        count += 1
        if len(buf) >= batch_size:
            f.write(f"INSERT INTO {table} ({col_sql}) VALUES\n  " + ",\n  ".join(buf) + ";\n")
            buf.clear()

    if buf:
        f.write(f"INSERT INTO {table} ({col_sql}) VALUES\n  " + ",\n  ".join(buf) + ";\n")

    f.write("\n")
    return count


def compute_table_counts(total_rows: int) -> dict[str, int]:
    if total_rows < 50:
        raise ValueError("--rows must be >= 50")
    n_customers = max(10, round(total_rows * 0.15))
    n_accounts = max(15, round(total_rows * 0.20))
    n_beneficiaries = max(10, round(total_rows * 0.10))
    n_audit_logs = max(10, round(total_rows * 0.10))
    n_transactions = total_rows - (n_customers + n_accounts + n_beneficiaries + n_audit_logs)
    return {
        "customers": n_customers,
        "accounts": n_accounts,
        "beneficiaries": n_beneficiaries,
        "transactions": n_transactions,
        "audit_logs": n_audit_logs,
    }


def generate_ddl(strict_pg: bool) -> str:
    fk_acc = " REFERENCES customers(customer_id)" if strict_pg else ""
    fk_ben = " REFERENCES customers(customer_id)" if strict_pg else ""
    fk_txn = " REFERENCES accounts(account_id)" if strict_pg else ""
    fk_aud = " REFERENCES customers(customer_id)" if strict_pg else ""
    return f"""-- R27-SE-381 Nexus Schema: Synthetic Banking / Fintech Benchmark Dump
-- Mode: {"strict-pg (live loadable)" if strict_pg else "offline-dirty (includes C2 quarantine anomalies)"}

CREATE TABLE IF NOT EXISTS customers (
    customer_id INTEGER PRIMARY KEY,
    full_name VARCHAR(150) NOT NULL,
    nic_number VARCHAR(20) NOT NULL,
    email VARCHAR(160) UNIQUE NOT NULL,
    phone VARCHAR(25),
    home_address TEXT,
    date_of_birth DATE,
    password_hash VARCHAR(100) NOT NULL,
    kyc_tier VARCHAR(16) NOT NULL,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS accounts (
    account_id INTEGER PRIMARY KEY,
    customer_id INTEGER NOT NULL{fk_acc},
    account_number VARCHAR(24) UNIQUE NOT NULL,
    branch_code VARCHAR(12) NOT NULL,
    account_type VARCHAR(24) NOT NULL,
    currency VARCHAR(3) NOT NULL,
    balance DECIMAL(18, 4) NOT NULL,
    overdraft_limit DECIMAL(18, 4),
    status VARCHAR(16) NOT NULL,
    opened_at TIMESTAMP NOT NULL,
    closed_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS beneficiaries (
    beneficiary_id INTEGER PRIMARY KEY,
    customer_id INTEGER NOT NULL{fk_ben},
    beneficiary_name VARCHAR(150) NOT NULL,
    beneficiary_iban VARCHAR(34) NOT NULL,
    bank_name VARCHAR(100) NOT NULL,
    relationship VARCHAR(32) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS transactions (
    txn_id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL{fk_txn},
    counterparty_account VARCHAR(24),
    txn_type VARCHAR(24) NOT NULL,
    amount DECIMAL(18, 4) NOT NULL,
    fx_rate DECIMAL(12, 6) NOT NULL,
    fee_amount DECIMAL(18, 4),
    txn_timestamp TIMESTAMP NOT NULL,
    channel VARCHAR(24) NOT NULL,
    merchant_note TEXT,
    status VARCHAR(16) NOT NULL,
    is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
    tombstone_flag BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS audit_logs (
    log_id INTEGER PRIMARY KEY,
    customer_id INTEGER{fk_aud},
    event_type VARCHAR(32) NOT NULL,
    ip_address VARCHAR(45),
    actor_role VARCHAR(32) NOT NULL,
    payload_json JSONB,
    created_at TIMESTAMP NOT NULL,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE
);

"""


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate synthetic banking SQL dump for Nexus Schema.")
    parser.add_argument("--rows", type=int, default=100000, help="Total rows across all 5 tables (default: 100000)")
    parser.add_argument("--seed", type=int, default=42, help="Random seed for reproducibility")
    parser.add_argument(
        "--mode",
        choices=["offline-dirty", "strict-pg"],
        default="offline-dirty",
        help="offline-dirty injects C2 anomaly strings/orphan FKs; strict-pg is loadable via psql",
    )
    parser.add_argument("--batch-size", type=int, default=1, help="Rows per INSERT (1 = best for line-by-line streaming)")
    parser.add_argument("--out-dir", type=str, default="data/dumps", help="Output directory")
    args = parser.parse_args()

    strict_pg = args.mode == "strict-pg"
    counts = compute_table_counts(args.rows)
    rng = random.Random(args.seed)
    fake = Faker()
    Faker.seed(args.seed)

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = f"nexus_banking_{args.rows}_{args.mode.replace('-', '_')}"
    sql_path = out_dir / f"{stem}.sql"
    manifest_path = out_dir / f"{stem}_manifest.json"

    anomalies: dict[str, list[str]] = {
        "malformed_date": [],
        "non_numeric_amount": [],
        "orphan_fk": [],
        "precision_edge": [],
        "tombstone_soft_delete": [],
        "empty_string_vs_null": [],
    }

    with sql_path.open("w", encoding="utf-8") as f:
        f.write(generate_ddl(strict_pg))

        # 1. customers (15%)
        def gen_customers():
            n = counts["customers"]
            for i in range(1, n + 1):
                fname = fake.first_name().lower()
                lname = fake.last_name().lower()
                full_name = f"{fname.title()} {lname.title()}"
                nic = fake_sl_nic(i)
                email = f"{fname}.{lname}.{i}@nexusbank.test"
                phone = f"+94{rng.choice(['70', '71', '74', '75', '76', '77', '78'])}{1000000 + (i * 7 % 8999999):07d}"

                roll_addr = rng.random()
                if roll_addr < 0.04:
                    home_address = ""
                    anomalies["empty_string_vs_null"].append(f"customers:{i}")
                elif roll_addr < 0.08:
                    home_address = None
                else:
                    home_address = fake.address().replace("\n", ", ")

                if not strict_pg and rng.random() < 0.006:
                    dob = rng.choice(["1995-13-45", "31/02/1990", "INVALID_DOB"])
                    anomalies["malformed_date"].append(f"customers:{i}")
                else:
                    dob = fake.date_of_birth(minimum_age=18, maximum_age=75).isoformat()

                pwd_hash = fake_bcrypt_hash(f"cust-{args.seed}-{i}")
                kyc_tier = rng.choices(["TIER_1", "TIER_2", "TIER_3"], weights=[45, 35, 20])[0]

                is_deleted = rng.random() < 0.02
                deleted_at = rand_timestamp(rng, 2025, 2026) if is_deleted else None
                if is_deleted:
                    anomalies["tombstone_soft_delete"].append(f"customers:{i}")

                yield (i, full_name, nic, email, phone, home_address, dob, pwd_hash, kyc_tier, is_deleted, deleted_at)

        written_c = write_inserts(
            f,
            "customers",
            [
                "customer_id", "full_name", "nic_number", "email", "phone",
                "home_address", "date_of_birth", "password_hash", "kyc_tier",
                "is_deleted", "deleted_at",
            ],
            gen_customers(),
            args.batch_size,
        )

        # 2. accounts (20%)
        def gen_accounts():
            nc, na = counts["customers"], counts["accounts"]
            for i in range(1, na + 1):
                if not strict_pg and rng.random() < 0.006:
                    cust_id = nc + 5000 + i
                    anomalies["orphan_fk"].append(f"accounts:{i}")
                else:
                    cust_id = i if i <= nc else rng.randint(1, nc)

                acct_num = f"10{1000000000 + i:010d}"
                branch_code = f"BR-{rng.randint(1, 25):03d}"
                acct_type = rng.choices(["SAVINGS", "CURRENT", "FIXED_DEPOSIT", "SALARY"], weights=[45, 25, 15, 15])[0]
                currency = rng.choices(["LKR", "USD", "EUR", "GBP"], weights=[70, 18, 7, 5])[0]

                r_bal = rng.random()
                if not strict_pg and r_bal < 0.005:
                    balance: Any = rng.choice(["N/A", "CORRUPT_BAL"])
                    anomalies["non_numeric_amount"].append(f"accounts:{i}")
                elif r_bal < 0.025:
                    balance = rng.choice(PRECISION_EDGE_VALUES)
                    anomalies["precision_edge"].append(f"accounts:{i}")
                else:
                    balance = Decimal(f"{rng.randint(500, 5000000)}.{rng.randint(0, 9999):04d}")

                overdraft = None if rng.random() < 0.35 else Decimal(f"{rng.choice([0, 25000, 100000])}.0000")
                status = rng.choices(["ACTIVE", "DORMANT", "CLOSED"], weights=[85, 10, 5])[0]
                opened_at = rand_timestamp(rng, 2020, 2025)
                closed_at = rand_timestamp(rng, 2025, 2026) if status == "CLOSED" else None
                if status == "CLOSED":
                    anomalies["tombstone_soft_delete"].append(f"accounts:{i}")

                yield (i, cust_id, acct_num, branch_code, acct_type, currency, balance, overdraft, status, opened_at, closed_at)

        written_a = write_inserts(
            f,
            "accounts",
            [
                "account_id", "customer_id", "account_number", "branch_code",
                "account_type", "currency", "balance", "overdraft_limit",
                "status", "opened_at", "closed_at",
            ],
            gen_accounts(),
            args.batch_size,
        )

        # 3. beneficiaries (10%)
        def gen_beneficiaries():
            nc, nb = counts["customers"], counts["beneficiaries"]
            for i in range(1, nb + 1):
                cust_id = rng.randint(1, nc)
                b_name = fake.name()
                iban = f"LK{rng.randint(10, 99)}NXBK{100000000000 + i:012d}"
                bank_name = rng.choice(["Nexus National Bank", "Metro Commercial", "Island Trust", "Global Clearing Corp"])
                rel = rng.choice(["FAMILY", "VENDOR", "LANDLORD", "SELF", "OTHER"])
                is_active = rng.random() > 0.1
                yield (i, cust_id, b_name, iban, bank_name, rel, is_active)

        written_b = write_inserts(
            f,
            "beneficiaries",
            [
                "beneficiary_id", "customer_id", "beneficiary_name",
                "beneficiary_iban", "bank_name", "relationship", "is_active",
            ],
            gen_beneficiaries(),
            args.batch_size,
        )

        # 4. transactions (45%)
        def gen_transactions():
            na, nt = counts["accounts"], counts["transactions"]
            for i in range(1, nt + 1):
                if not strict_pg and rng.random() < 0.008:
                    acct_id = na + 9000 + i
                    anomalies["orphan_fk"].append(f"transactions:{i}")
                else:
                    acct_id = rng.randint(1, na)

                txn_type = rng.choices(
                    ["TRANSFER", "DEPOSIT", "WITHDRAWAL", "FX_EXCHANGE", "BILL_PAY"],
                    weights=[40, 20, 15, 10, 15],
                )[0]
                counterparty = None if txn_type in ("DEPOSIT", "WITHDRAWAL") else f"20{rng.randint(1000000000, 9999999999)}"

                r_amt = rng.random()
                if not strict_pg and r_amt < 0.007:
                    amount: Any = rng.choice(["N/A", "ERR_AMT", "--"])
                    anomalies["non_numeric_amount"].append(f"transactions:{i}")
                elif r_amt < 0.025:
                    amount = rng.choice(PRECISION_EDGE_VALUES)
                    anomalies["precision_edge"].append(f"transactions:{i}")
                else:
                    amount = Decimal(f"{rng.randint(50, 750000)}.{rng.randint(0, 9999):04d}")

                fx_rate = (
                    Decimal(f"{rng.uniform(0.0025, 350.0):.6f}")
                    if txn_type == "FX_EXCHANGE"
                    else Decimal("1.000000")
                )
                fee_amount = None if rng.random() < 0.25 else Decimal(f"{rng.randint(0, 500)}.{rng.randint(0, 9999):04d}")

                if not strict_pg and rng.random() < 0.007:
                    txn_ts = rng.choice(["2026-13-45 25:61:00", "NOT_A_DATE"])
                    anomalies["malformed_date"].append(f"transactions:{i}")
                else:
                    txn_ts = rand_timestamp(rng, 2024, 2026)

                channel = rng.choice(["MOBILE_APP", "WEB_PORTAL", "ATM", "BRANCH", "API"])
                r_note = rng.random()
                if r_note < 0.05:
                    note = ""
                    anomalies["empty_string_vs_null"].append(f"transactions:{i}")
                elif r_note < 0.15:
                    note = None
                else:
                    note = f"{txn_type.title()} ref {100000 + i}"

                status = rng.choices(["POSTED", "PENDING", "FAILED", "REVERSED"], weights=[85, 5, 5, 5])[0]
                is_reversed = status == "REVERSED"
                tombstone_flag = rng.random() < 0.02
                if tombstone_flag:
                    anomalies["tombstone_soft_delete"].append(f"transactions:{i}")

                yield (
                    i, acct_id, counterparty, txn_type, amount, fx_rate, fee_amount,
                    txn_ts, channel, note, status, is_reversed, tombstone_flag,
                )

        written_t = write_inserts(
            f,
            "transactions",
            [
                "txn_id", "account_id", "counterparty_account", "txn_type", "amount",
                "fx_rate", "fee_amount", "txn_timestamp", "channel", "merchant_note",
                "status", "is_reversed", "tombstone_flag",
            ],
            gen_transactions(),
            args.batch_size,
        )

        # 5. audit_logs (10%)
        def gen_audit_logs():
            nc, nl = counts["customers"], counts["audit_logs"]
            for i in range(1, nl + 1):
                cust_id = None if rng.random() < 0.1 else rng.randint(1, nc)
                event_type = rng.choice(
                    ["LOGIN_OK", "LOGIN_FAIL", "PWD_RESET", "KYC_UPDATE", "LIMIT_CHANGE", "ACCOUNT_CLOSE"]
                )
                ip_addr = f"10.{rng.randint(0, 255)}.{rng.randint(0, 255)}.{rng.randint(1, 254)}"
                actor = rng.choice(["CUSTOMER", "TELLER", "SYSTEM", "COMPLIANCE_OFFICER"])
                payload = json.dumps(
                    {
                        "device": rng.choice(["android", "ios", "web", "api-gateway"]),
                        "mfa_verified": rng.random() > 0.15,
                        "risk_score": round(rng.uniform(0.0, 1.0), 4),
                        "meta": {"attempt": rng.randint(1, 4)},
                    }
                )
                created_at = rand_timestamp(rng, 2024, 2026)
                is_archived = rng.random() < 0.03
                if is_archived:
                    anomalies["tombstone_soft_delete"].append(f"audit_logs:{i}")
                yield (i, cust_id, event_type, ip_addr, actor, payload, created_at, is_archived)

        written_l = write_inserts(
            f,
            "audit_logs",
            [
                "log_id", "customer_id", "event_type", "ip_address",
                "actor_role", "payload_json", "created_at", "is_archived",
            ],
            gen_audit_logs(),
            args.batch_size,
        )

    actual_total = written_c + written_a + written_b + written_t + written_l
    manifest = {
        "dataset": stem,
        "seed": args.seed,
        "mode": args.mode,
        "sql_file": str(sql_path.resolve()),
        "total_rows": actual_total,
        "table_counts": {
            "customers": written_c,
            "accounts": written_a,
            "beneficiaries": written_b,
            "transactions": written_t,
            "audit_logs": written_l,
        },
        "pii_columns": PII_COLUMNS,
        "anomaly_summary": {k: len(v) for k, v in anomalies.items()},
        "anomaly_record_keys": anomalies,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    print(f"Generated: {sql_path} ({actual_total:,} rows)")
    print(f"Manifest : {manifest_path}")
    print("Table breakdown:", manifest["table_counts"])
    print("Injected anomalies:", manifest["anomaly_summary"])


if __name__ == "__main__":
    main()