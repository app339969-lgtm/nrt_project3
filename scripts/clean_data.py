"""Reproducible data cleaning pipeline for NR Mart 2024 competition datasets."""

import csv
import json
import re
import statistics
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

RAW_DIR = Path(r"C:\Users\Lenovo\Downloads\NR_Mart_student\NR_Mart_student\data")
OUT_BASE = Path(r"C:\ap3\data")
CLEANED_DIR = OUT_BASE / "cleaned"
QUARANTINE_DIR = OUT_BASE / "quarantine"
METRICS_PATH = OUT_BASE / "cleaning_metrics.json"

CUTOFF_START = datetime(2024, 1, 1, 0, 0, 0)
CUTOFF_END = datetime(2024, 12, 31, 23, 59, 59)


def read_csv(path: Path) -> tuple[list[str], list[dict[str, str]]]:
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        return list(reader.fieldnames or []), list(reader)


def write_csv(path: Path, fieldnames: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def parse_date_flex(raw: str) -> tuple[datetime | None, bool]:
    """Parse YYYY-MM-DD or DD/MM/YYYY; convert BE years (>= 2400) to CE."""
    s = (raw or "").strip()
    if not s:
        return None, False
    be_converted = False
    for fmt in ("%Y-%m-%d", "%d/%m/%Y"):
        try:
            dt = datetime.strptime(s, fmt)
            if dt.year >= 2400:
                dt = dt.replace(year=dt.year - 543)
                be_converted = True
            return dt, be_converted
        except ValueError:
            continue
    return None, False


def parse_datetime_flex(raw: str) -> tuple[datetime | None, bool]:
    """Parse order_datetime across 3 POS formats; convert BE years (>= 2400) to CE."""
    s = (raw or "").strip()
    if not s:
        return None, False
    be_converted = False
    for fmt in ("%Y-%m-%d %H:%M", "%d/%m/%Y %H:%M", "%d-%b-%Y %H:%M"):
        try:
            dt = datetime.strptime(s, fmt)
            if dt.year >= 2400:
                dt = dt.replace(year=dt.year - 543)
                be_converted = True
            return dt, be_converted
        except ValueError:
            continue
    return None, False


def clean_branches(metrics: dict) -> dict[str, dict]:
    cols, rows = read_csv(RAW_DIR / "branches.csv")
    cleaned = []
    for r in rows:
        dt, _ = parse_date_flex(r["open_date"])
        cleaned.append({
            "branch_code": r["branch_code"].strip().upper(),
            "branch_name": r["branch_name"].strip(),
            "province": r["province"].strip(),
            "open_date": dt.strftime("%Y-%m-%d") if dt else r["open_date"].strip(),
            "floor_area_sqm": int(float(r["floor_area_sqm"].strip())),
        })
    write_csv(CLEANED_DIR / "branches.csv", cols, cleaned)
    metrics["branches"] = {"raw_rows": len(rows), "cleaned_rows": len(cleaned), "quarantined_rows": 0}
    return {r["branch_code"]: r for r in cleaned}


def clean_products(metrics: dict) -> dict[str, dict]:
    cols, rows = read_csv(RAW_DIR / "products.csv")
    cat_map = {
        "เครื่องดื่ม": "เครื่องดื่ม",
        "Beverage": "เครื่องดื่ม",
        "ของใช้ในบ้าน": "ของใช้ในบ้าน",
        "ของใช้ส่วนตัว": "ของใช้ส่วนตัว",
        "Personal care": "ของใช้ส่วนตัว",
        "ขนมขบเคี้ยว": "ขนมขบเคี้ยว",
        "ขนม": "ขนมขบเคี้ยว",
        "อาหารแห้ง": "อาหารแห้ง",
        "Dry food": "อาหารแห้ง",
        "เครื่องปรุง": "เครื่องปรุง",
        "เครื่องปรุงรส": "เครื่องปรุง",
        "Seasoning": "เครื่องปรุง",
    }

    seen_pids = set()
    deduped = []
    quarantined = []
    cat_standardized_count = 0

    for r in rows:
        pid = r["product_id"].strip().upper()
        pname = r["product_name"].strip()
        raw_cat = r["category"].strip()
        std_cat = cat_map.get(raw_cat, raw_cat)
        if std_cat != r["category"]:
            cat_standardized_count += 1
        if pid in seen_pids:
            q = dict(r)
            q["quarantine_reason"] = "duplicate_product_id"
            quarantined.append(q)
            continue
        seen_pids.add(pid)
        deduped.append({
            "product_id": pid,
            "product_name": pname,
            "category": std_cat,
            "size": r["size"].strip(),
            "list_price": float(r["list_price"].strip()),
            "cost_price": float(r["cost_price"].strip()) if r["cost_price"].strip() else None,
        })

    # Compute median cost_price / list_price ratio per category for imputation
    ratios_by_cat: dict[str, list[float]] = defaultdict(list)
    all_ratios: list[float] = []
    for r in deduped:
        if r["cost_price"] is not None and r["list_price"] > 0:
            ratio = r["cost_price"] / r["list_price"]
            ratios_by_cat[r["category"]].append(ratio)
            all_ratios.append(ratio)

    global_ratio = statistics.median(all_ratios)
    cost_imputed_count = 0
    for r in deduped:
        if r["cost_price"] is None:
            cat_ratios = ratios_by_cat.get(r["category"], [])
            ratio = statistics.median(cat_ratios) if cat_ratios else global_ratio
            r["cost_price"] = round(r["list_price"] * ratio, 2)
            r["is_cost_imputed"] = "True"
            cost_imputed_count += 1
        else:
            r["is_cost_imputed"] = "False"

    out_cols = cols + ["is_cost_imputed"]
    write_csv(CLEANED_DIR / "products.csv", out_cols, deduped)
    if quarantined:
        write_csv(QUARANTINE_DIR / "products_quarantine.csv", cols + ["quarantine_reason"], quarantined)

    metrics["products"] = {
        "raw_rows": len(rows),
        "cleaned_rows": len(deduped),
        "quarantined_rows": len(quarantined),
        "duplicate_product_id_removed": len(quarantined),
        "category_standardized": cat_standardized_count,
        "cost_price_imputed": cost_imputed_count,
    }
    return {r["product_id"]: r for r in deduped}


def clean_customers(metrics: dict) -> dict[str, dict]:
    cols, rows = read_csv(RAW_DIR / "customers.csv")
    gender_map = {
        "f": "F", "หญิง": "F", "ญ": "F", "female": "F",
        "m": "M", "ชาย": "M", "ช": "M", "male": "M",
        "": "Unknown",
    }
    prov_map = {
        "บุรีรัมย์": "บุรีรัมย์",
        "buriram": "บุรีรัมย์",
        "นครราชสีมา": "นครราชสีมา",
        "โคราช": "นครราชสีมา",
        "nakhon ratchasima": "นครราชสีมา",
        "สุรินทร์": "สุรินทร์",
        "surin": "สุรินทร์",
        "ศรีสะเกษ": "ศรีสะเกษ",
        "sisaket": "ศรีสะเกษ",
        "ขอนแก่น": "ขอนแก่น",
        "khon kaen": "ขอนแก่น",
    }

    cleaned = []
    quarantined = []
    gender_blank_or_std = 0
    prov_std_count = 0
    bdate_reformatted = 0
    bdate_be_converted = 0
    bdate_invalid = 0
    signup_after_cutoff = 0

    for r in rows:
        cid = r["customer_id"].strip().upper()
        raw_g = (r["gender"] or "").strip()
        std_g = gender_map.get(raw_g.lower(), raw_g)
        if std_g != r["gender"]:
            gender_blank_or_std += 1

        raw_p = (r["province"] or "").strip()
        p_no_prefix = re.sub(r"^จ\.", "", raw_p).strip()
        std_p = prov_map.get(p_no_prefix.lower(), p_no_prefix)
        if std_p != r["province"]:
            prov_std_count += 1

        bdt, b_be = parse_date_flex(r["birth_date"])
        if b_be:
            bdate_be_converted += 1
        if "/" in (r["birth_date"] or ""):
            bdate_reformatted += 1
        if bdt is None or bdt.year < 1920 or bdt.year > 2020:
            birth_str = ""
            is_b_invalid = "True"
            bdate_invalid += 1
        else:
            birth_str = bdt.strftime("%Y-%m-%d")
            is_b_invalid = "False"

        sdt, _ = parse_date_flex(r["signup_date"])
        if sdt is None or sdt > CUTOFF_END:
            signup_after_cutoff += 1
            q = dict(r)
            q["quarantine_reason"] = "signup_after_2024_cutoff"
            quarantined.append(q)
            continue

        phone_digits = re.sub(r"\D", "", r["phone"] or "")
        cleaned.append({
            "customer_id": cid,
            "gender": std_g,
            "birth_date": birth_str,
            "province": std_p,
            "member_tier": r["member_tier"].strip(),
            "signup_date": sdt.strftime("%Y-%m-%d"),
            "phone": phone_digits,
            "is_birth_date_invalid": is_b_invalid,
        })

    phone_counts = Counter(r["phone"] for r in cleaned if r["phone"])
    dup_phone_rows = 0
    for r in cleaned:
        is_dup = phone_counts[r["phone"]] > 1
        r["is_duplicate_phone"] = "True" if is_dup else "False"
        if is_dup:
            dup_phone_rows += 1

    out_cols = cols + ["is_birth_date_invalid", "is_duplicate_phone"]
    write_csv(CLEANED_DIR / "customers.csv", out_cols, cleaned)
    if quarantined:
        write_csv(QUARANTINE_DIR / "customers_quarantine.csv", cols + ["quarantine_reason"], quarantined)

    metrics["customers"] = {
        "raw_rows": len(rows),
        "cleaned_rows": len(cleaned),
        "quarantined_rows": len(quarantined),
        "gender_standardized_or_unknown": gender_blank_or_std,
        "province_standardized": prov_std_count,
        "birth_date_reformatted_dmy": bdate_reformatted,
        "birth_date_be_converted": bdate_be_converted,
        "birth_date_invalid_nulled": bdate_invalid,
        "signup_after_cutoff_quarantined": signup_after_cutoff,
        "duplicate_phone_rows_flagged": dup_phone_rows,
    }
    return {r["customer_id"]: r for r in cleaned}


def clean_orders(valid_branches: dict, valid_customers: dict, metrics: dict) -> dict[str, dict]:
    cols, rows = read_csv(RAW_DIR / "orders.csv")

    channel_map = {
        "หน้าร้าน": "หน้าร้าน",
        "store": "หน้าร้าน",
        "online": "Online",
        "ออนไลน์": "Online",
        "line": "LINE",
        "line oa": "LINE",
        "ไลน์": "LINE",
        "": "Unknown",
    }

    # 1. Exact deduplication
    seen_exact = set()
    deduped_exact = []
    exact_dup_removed = 0
    for r in rows:
        key = tuple((r[c] or "") for c in cols)
        if key in seen_exact:
            exact_dup_removed += 1
            continue
        seen_exact.add(key)
        deduped_exact.append(r)

    # 2. Detect conflicting order_ids
    oid_groups: dict[str, list[dict[str, str]]] = defaultdict(list)
    for r in deduped_exact:
        oid_groups[r["order_id"].strip().upper()].append(r)

    cleaned = []
    quarantined = []
    conflicting_rows = 0
    be_dt_converted = 0
    outside_cutoff = 0
    invalid_branch = 0
    branch_upper_fixed = 0
    orphan_cust = 0
    non_member_count = 0
    channel_std_count = 0
    discount_scaled_count = 0

    for oid, grp in oid_groups.items():
        if len(grp) > 1:
            conflicting_rows += len(grp)
            for r in grp:
                q = dict(r)
                q["quarantine_reason"] = "conflicting_duplicate_order_id"
                quarantined.append(q)
            continue

        r = grp[0]
        dt, is_be = parse_datetime_flex(r["order_datetime"])
        if is_be:
            be_dt_converted += 1
        if dt is None or dt < CUTOFF_START or dt > CUTOFF_END:
            outside_cutoff += 1
            q = dict(r)
            q["quarantine_reason"] = "outside_2024_cutoff"
            quarantined.append(q)
            continue

        raw_b = (r["branch_code"] or "").strip()
        std_b = raw_b.upper()
        if std_b != raw_b:
            branch_upper_fixed += 1
        if std_b not in valid_branches:
            invalid_branch += 1
            q = dict(r)
            q["quarantine_reason"] = f"invalid_branch_code:{std_b}"
            quarantined.append(q)
            continue

        cid = (r["customer_id"] or "").strip().upper()
        if cid == "":
            is_member = "False"
            non_member_count += 1
        elif cid not in valid_customers:
            orphan_cust += 1
            q = dict(r)
            q["quarantine_reason"] = f"orphan_customer_id:{cid}"
            quarantined.append(q)
            continue
        else:
            is_member = "True"

        raw_ch = (r["channel"] or "").strip()
        std_ch = channel_map.get(raw_ch.lower(), raw_ch)
        if std_ch != r["channel"]:
            channel_std_count += 1

        disc = float(r["discount_pct"].strip())
        if 0 < disc < 1:
            disc = round(disc * 100, 2)
            discount_scaled_count += 1

        cleaned.append({
            "order_id": oid,
            "order_datetime": dt.strftime("%Y-%m-%d %H:%M:%S"),
            "branch_code": std_b,
            "customer_id": cid,
            "channel": std_ch,
            "payment_method": r["payment_method"].strip(),
            "discount_pct": disc,
            "is_member": is_member,
        })

    out_cols = cols + ["is_member"]
    write_csv(CLEANED_DIR / "orders.csv", out_cols, cleaned)
    if quarantined:
        write_csv(QUARANTINE_DIR / "orders_quarantine.csv", cols + ["quarantine_reason"], quarantined)

    metrics["orders"] = {
        "raw_rows": len(rows),
        "cleaned_rows": len(cleaned),
        "quarantined_rows": len(quarantined),
        "exact_duplicates_removed": exact_dup_removed,
        "conflicting_duplicate_rows_quarantined": conflicting_rows,
        "be_year_converted": be_dt_converted,
        "outside_2024_cutoff_quarantined": outside_cutoff,
        "branch_case_fixed": branch_upper_fixed,
        "invalid_branch_quarantined": invalid_branch,
        "non_member_orders_kept": non_member_count,
        "orphan_customer_quarantined": orphan_cust,
        "channel_standardized_or_unknown": channel_std_count,
        "discount_decimal_to_pct_fixed": discount_scaled_count,
    }
    return {r["order_id"]: r for r in cleaned}


def clean_order_items(valid_orders: dict, valid_products: dict, metrics: dict) -> None:
    cols, rows = read_csv(RAW_DIR / "order_items.csv")

    cleaned = []
    quarantined = []
    price_symbol_cleaned = 0
    price_imputed = 0
    bad_qty = 0
    orphan_prod = 0
    parent_quarantined = 0

    for r in rows:
        oid = (r["order_id"] or "").strip().upper()
        pid = (r["product_id"] or "").strip().upper()

        if pid not in valid_products:
            orphan_prod += 1
            q = dict(r)
            q["quarantine_reason"] = f"orphan_product_id:{pid}"
            quarantined.append(q)
            continue

        if oid not in valid_orders:
            parent_quarantined += 1
            q = dict(r)
            q["quarantine_reason"] = "parent_order_quarantined"
            quarantined.append(q)
            continue

        qty_val = float(r["qty"].strip())
        if qty_val <= 0 or qty_val > 100 or not qty_val.is_integer():
            bad_qty += 1
            q = dict(r)
            q["quarantine_reason"] = f"invalid_or_outlier_qty:{r['qty']}"
            quarantined.append(q)
            continue
        qty_int = int(qty_val)

        raw_price = (r["unit_price"] or "").strip()
        if raw_price == "":
            unit_price = valid_products[pid]["list_price"]
            is_p_imputed = "True"
            price_imputed += 1
        else:
            cleaned_p = re.sub(r"[฿,บาท\s]", "", raw_price)
            if cleaned_p != raw_price:
                price_symbol_cleaned += 1
            unit_price = float(cleaned_p)
            is_p_imputed = "False"

        disc_pct = valid_orders[oid]["discount_pct"]
        cost_price = valid_products[pid]["cost_price"]
        net_sales = round(qty_int * unit_price * (1.0 - disc_pct / 100.0), 2)
        gross_profit = round(net_sales - (qty_int * cost_price), 2)

        cleaned.append({
            "line_id": r["line_id"].strip(),
            "order_id": oid,
            "product_id": pid,
            "qty": qty_int,
            "unit_price": unit_price,
            "is_price_imputed": is_p_imputed,
            "net_sales": net_sales,
            "gross_profit": gross_profit,
        })

    out_cols = cols + ["is_price_imputed", "net_sales", "gross_profit"]
    write_csv(CLEANED_DIR / "order_items.csv", out_cols, cleaned)
    if quarantined:
        write_csv(QUARANTINE_DIR / "order_items_quarantine.csv", cols + ["quarantine_reason"], quarantined)

    metrics["order_items"] = {
        "raw_rows": len(rows),
        "cleaned_rows": len(cleaned),
        "quarantined_rows": len(quarantined),
        "orphan_product_quarantined": orphan_prod,
        "parent_order_quarantined": parent_quarantined,
        "invalid_or_outlier_qty_quarantined": bad_qty,
        "unit_price_symbol_cleaned": price_symbol_cleaned,
        "unit_price_imputed_from_list": price_imputed,
    }


def main() -> None:
    metrics: dict = {}
    branches = clean_branches(metrics)
    products = clean_products(metrics)
    customers = clean_customers(metrics)
    orders = clean_orders(branches, customers, metrics)
    clean_order_items(orders, products, metrics)

    METRICS_PATH.parent.mkdir(parents=True, exist_ok=True)
    with METRICS_PATH.open("w", encoding="utf-8") as f:
        json.dump(metrics, f, ensure_ascii=False, indent=2)
    print(json.dumps(metrics, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
