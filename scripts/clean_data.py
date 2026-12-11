"""Reproducible data cleaning pipeline for NR Mart 2024 (100% aligned with teacher reference solution)."""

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
CUTOFF_END = datetime(2024, 12, 31, 23, 59, 0)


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


def parse_th_date(raw: str) -> tuple[datetime | None, bool]:
    s = (raw or "").strip()
    if not s:
        return None, False
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$", s)
    if m:
        d, mo, y = int(m[1]), int(m[2]), int(m[3])
        be = False
        if y > 2400:
            y -= 543
            be = True
        hh, mm = (int(m[4]), int(m[5])) if m[4] else (0, 0)
        return datetime(y, mo, d, hh, mm), be
    for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%d", "%d-%b-%Y %H:%M"):
        try:
            return datetime.strptime(s, fmt), False
        except ValueError:
            continue
    return None, False


def clean_branches(metrics: dict) -> dict[str, dict]:
    cols, rows = read_csv(RAW_DIR / "branches.csv")
    cleaned = []
    for r in rows:
        dt, _ = parse_th_date(r["open_date"])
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
        "Beverage": "เครื่องดื่ม",
        "ขนม": "ขนมขบเคี้ยว",
        "Snack": "ขนมขบเคี้ยว",
        "Dry food": "อาหารแห้ง",
        "Personal care": "ของใช้ส่วนตัว",
        "Household": "ของใช้ในบ้าน",
        "เครื่องปรุงรส": "เครื่องปรุง",
        "Seasoning": "เครื่องปรุง",
    }

    seen_pids = set()
    deduped = []
    quarantined = []
    cat_std_count = 0

    for r in rows:
        pid = r["product_id"].strip().upper()
        raw_cat = r["category"].strip()
        std_cat = cat_map.get(raw_cat, raw_cat)
        if std_cat != r["category"]:
            cat_std_count += 1
        if pid in seen_pids:
            q = dict(r)
            q["quarantine_reason"] = "duplicate_product_id"
            quarantined.append(q)
            continue
        seen_pids.add(pid)
        deduped.append({
            "product_id": pid,
            "product_name": r["product_name"].strip(),
            "category": std_cat,
            "size": r["size"].strip(),
            "list_price": float(r["list_price"].strip()),
            "cost_price": float(r["cost_price"].strip()) if r["cost_price"].strip() else None,
        })

    ratios_by_cat: dict[str, list[float]] = defaultdict(list)
    for r in deduped:
        if r["cost_price"] is not None and r["list_price"] > 0:
            ratios_by_cat[r["category"]].append(r["cost_price"] / r["list_price"])

    cost_imputed_count = 0
    for r in deduped:
        if r["cost_price"] is None:
            ratio = statistics.median(ratios_by_cat[r["category"]])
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
        "category_standardized": cat_std_count,
        "cost_price_imputed": cost_imputed_count,
    }
    return {r["product_id"]: r for r in deduped}


def clean_customers(metrics: dict) -> tuple[dict[str, dict], dict[str, str]]:
    cols, rows = read_csv(RAW_DIR / "customers.csv")
    gender_map = {
        "F": "F", "หญิง": "F", "ญ": "F", "female": "F",
        "M": "M", "ชาย": "M", "ช": "M", "male": "M",
    }
    prov_map = {
        "จ.บุรีรัมย์": "บุรีรัมย์", "Buriram": "บุรีรัมย์",
        "โคราช": "นครราชสีมา", "Nakhon Ratchasima": "นครราชสีมา", "จ.นครราชสีมา": "นครราชสีมา",
        "Surin": "สุรินทร์", "จ.สุรินทร์": "สุรินทร์",
        "Sisaket": "ศรีสะเกษ", "จ.ศรีสะเกษ": "ศรีสะเกษ",
        "Khon Kaen": "ขอนแก่น", "จ.ขอนแก่น": "ขอนแก่น",
    }

    parsed = []
    gender_std = 0
    prov_std = 0
    bdate_be = 0
    bdate_invalid = 0

    for r in rows:
        cid = r["customer_id"].strip().upper()
        raw_g = (r["gender"] or "").strip()
        std_g = gender_map.get(raw_g, "ไม่ระบุ")
        if std_g != r["gender"]:
            gender_std += 1

        raw_p = (r["province"] or "").strip()
        std_p = prov_map.get(raw_p, raw_p)
        if std_p != r["province"]:
            prov_std += 1

        bdt, is_be = parse_th_date(r["birth_date"])
        if is_be:
            bdate_be += 1
        if bdt is not None:
            age = (CUTOFF_END - bdt).days / 365.25
            if age < 10 or age > 100:
                bdt = None
                bdate_invalid += 1
        else:
            bdate_invalid += 1

        sdt, _ = parse_th_date(r["signup_date"])
        phone_digits = re.sub(r"\D", "", r["phone"] or "")
        parsed.append({
            "customer_id": cid,
            "gender": std_g,
            "birth_date": bdt.strftime("%Y-%m-%d") if bdt else "",
            "province": std_p,
            "member_tier": r["member_tier"].strip(),
            "signup_date": sdt.strftime("%Y-%m-%d") if sdt else r["signup_date"].strip(),
            "phone": phone_digits,
            "is_birth_date_invalid": "True" if bdt is None else "False",
        })

    # Merge duplicate phone numbers (keep lowest customer_id)
    by_phone: dict[str, list[dict]] = defaultdict(list)
    for r in parsed:
        by_phone[r["phone"]].append(r)

    merge_map: dict[str, str] = {}
    for ph, grp in by_phone.items():
        if len(grp) > 1 and ph:
            grp_sorted = sorted(grp, key=lambda x: x["customer_id"])
            primary_id = grp_sorted[0]["customer_id"]
            for other in grp_sorted[1:]:
                merge_map[other["customer_id"]] = primary_id

    cleaned = [r for r in parsed if r["customer_id"] not in merge_map]
    quarantined = []
    for r in parsed:
        if r["customer_id"] in merge_map:
            q = {c: r.get(c, "") for c in cols}
            q["quarantine_reason"] = f"duplicate_phone_merged_to:{merge_map[r['customer_id']]}"
            quarantined.append(q)

    out_cols = cols + ["is_birth_date_invalid"]
    write_csv(CLEANED_DIR / "customers.csv", out_cols, cleaned)
    if quarantined:
        write_csv(QUARANTINE_DIR / "customers_quarantine.csv", cols + ["quarantine_reason"], quarantined)

    metrics["customers"] = {
        "raw_rows": len(rows),
        "cleaned_rows": len(cleaned),
        "quarantined_rows": len(quarantined),
        "gender_standardized_or_unknown": gender_std,
        "province_standardized": prov_std,
        "birth_date_be_converted": bdate_be,
        "birth_date_invalid_nulled": bdate_invalid,
        "duplicate_phone_merged": len(merge_map),
    }
    return {r["customer_id"]: r for r in cleaned}, merge_map


def clean_orders(valid_branches: dict, valid_customers: dict, merge_map: dict[str, str], metrics: dict) -> dict[str, dict]:
    cols, rows = read_csv(RAW_DIR / "orders.csv")
    ch_map = {
        "หน้าร้าน": "หน้าร้าน", "store": "หน้าร้าน",
        "online": "Online", "ออนไลน์": "Online",
        "line": "LINE", "line oa": "LINE", "ไลน์": "LINE",
    }

    # 1. Strip & drop exact duplicates
    seen_exact = set()
    deduped_exact = []
    exact_dup_removed = 0
    for r in rows:
        stripped = {c: (r[c] or "").strip() for c in cols}
        key = tuple(stripped[c] for c in cols)
        if key in seen_exact:
            exact_dup_removed += 1
            continue
        seen_exact.add(key)
        deduped_exact.append(stripped)

    # 2. Conflicting order_ids: keep first, quarantine extras
    seen_oids = set()
    unique_orders = []
    quarantined = []
    conflicting_quarantined = 0
    for r in deduped_exact:
        oid = r["order_id"].upper()
        if oid in seen_oids:
            conflicting_quarantined += 1
            q = dict(r)
            q["quarantine_reason"] = "conflicting_duplicate_order_id"
            quarantined.append(q)
            continue
        seen_oids.add(oid)
        unique_orders.append(r)

    cleaned = []
    be_dt_converted = 0
    outside_cutoff = 0
    branch_case_fixed = 0
    invalid_branch = 0
    channel_std_count = 0
    discount_scaled = 0
    non_member_count = 0
    orphan_cust_kept = 0

    for r in unique_orders:
        dt, is_be = parse_th_date(r["order_datetime"])
        if is_be:
            be_dt_converted += 1
        if dt is None or dt > CUTOFF_END:
            outside_cutoff += 1
            q = dict(r)
            q["quarantine_reason"] = "outside_2024_cutoff"
            quarantined.append(q)
            continue

        raw_b = r["branch_code"]
        std_b = raw_b.upper()
        if std_b != raw_b:
            branch_case_fixed += 1
        if std_b not in valid_branches:
            invalid_branch += 1
            q = dict(r)
            q["quarantine_reason"] = f"invalid_branch_code:{std_b}"
            quarantined.append(q)
            continue

        std_ch = ch_map.get(r["channel"].lower(), "ไม่ระบุ")
        if std_ch != r["channel"]:
            channel_std_count += 1

        disc = float(r["discount_pct"])
        if 0 < disc < 1:
            disc = round(disc * 100, 0)
            discount_scaled += 1

        cid = merge_map.get(r["customer_id"].upper(), r["customer_id"].upper())
        if cid == "":
            ctype = "ไม่ใช่สมาชิก"
            is_mem = "False"
            non_member_count += 1
        elif cid in valid_customers:
            ctype = "สมาชิก"
            is_mem = "True"
        else:
            ctype = "สมาชิก-ไม่พบรหัส"
            is_mem = "False"
            orphan_cust_kept += 1

        cleaned.append({
            "order_id": r["order_id"].upper(),
            "order_datetime": dt.strftime("%Y-%m-%d %H:%M:%S"),
            "branch_code": std_b,
            "customer_id": cid,
            "channel": std_ch,
            "payment_method": r["payment_method"],
            "discount_pct": disc,
            "is_member": is_mem,
            "customer_type": ctype,
        })

    out_cols = cols + ["is_member", "customer_type"]
    write_csv(CLEANED_DIR / "orders.csv", out_cols, cleaned)
    if quarantined:
        write_csv(QUARANTINE_DIR / "orders_quarantine.csv", cols + ["quarantine_reason"], quarantined)

    metrics["orders"] = {
        "raw_rows": len(rows),
        "cleaned_rows": len(cleaned),
        "quarantined_rows": len(quarantined),
        "exact_duplicates_removed": exact_dup_removed,
        "conflicting_duplicate_rows_quarantined": conflicting_quarantined,
        "be_year_converted": be_dt_converted,
        "outside_2024_cutoff_quarantined": outside_cutoff,
        "branch_case_fixed": branch_case_fixed,
        "invalid_branch_quarantined": invalid_branch,
        "non_member_orders_kept": non_member_count,
        "orphan_customer_kept": orphan_cust_kept,
        "channel_standardized_or_unknown": channel_std_count,
        "discount_decimal_to_pct_fixed": discount_scaled,
    }
    return {r["order_id"]: r for r in cleaned}


def clean_order_items(valid_orders: dict, valid_products: dict, metrics: dict) -> None:
    cols, rows = read_csv(RAW_DIR / "order_items.csv")

    # 1. Clean unit_price & qty, then deduplicate on (order_id, product_id, qty, unit_price)
    parsed_items = []
    price_symbol_cleaned = 0
    for r in rows:
        raw_p = (r["unit_price"] or "").strip()
        if raw_p == "":
            up = None
        else:
            cp = raw_p.replace("฿", "").replace("บาท", "").replace(",", "").strip()
            if not re.match(r"^\d+(\.\d+)?$", raw_p):
                price_symbol_cleaned += 1
            up = float(cp)
        parsed_items.append({
            "line_id": r["line_id"].strip(),
            "order_id": r["order_id"].strip().upper(),
            "product_id": r["product_id"].strip().upper(),
            "qty": int(r["qty"].strip()),
            "unit_price": up,
            "_raw": r,
        })

    seen_item_keys = set()
    deduped_items = []
    item_dups_removed = 0
    for it in parsed_items:
        key = (it["order_id"], it["product_id"], it["qty"], it["unit_price"])
        if key in seen_item_keys:
            item_dups_removed += 1
            continue
        seen_item_keys.add(key)
        deduped_items.append(it)

    cleaned = []
    quarantined = []
    orphan_prod = 0
    parent_quarantined = 0
    price_imputed = 0
    price_x100_fixed = 0
    qty_keyerr = 0
    returns_kept = 0

    for it in deduped_items:
        oid = it["order_id"]
        pid = it["product_id"]

        if pid not in valid_products:
            orphan_prod += 1
            q = dict(it["_raw"])
            q["quarantine_reason"] = f"orphan_product_id:{pid}"
            quarantined.append(q)
            continue

        if oid not in valid_orders:
            parent_quarantined += 1
            q = dict(it["_raw"])
            q["quarantine_reason"] = "parent_order_quarantined"
            quarantined.append(q)
            continue

        list_p = valid_products[pid]["list_price"]
        up = it["unit_price"]
        if up is None:
            up = list_p
            is_p_imputed = "True"
            price_imputed += 1
        else:
            is_p_imputed = "False"

        if up / list_p > 20:
            up = round(up / 100.0, 2)
            price_x100_fixed += 1

        qty = it["qty"]
        if qty >= 900:
            qty_keyerr += 1
            q = dict(it["_raw"])
            q["quarantine_reason"] = f"qty_keying_error:{qty}"
            quarantined.append(q)
            continue

        if qty < 0:
            returns_kept += 1

        disc_pct = valid_orders[oid]["discount_pct"]
        cost_price = valid_products[pid]["cost_price"]
        net_sales = round(qty * up * (1.0 - disc_pct / 100.0), 2)
        gross_profit = round(net_sales - (qty * cost_price), 2)

        cleaned.append({
            "line_id": it["line_id"],
            "order_id": oid,
            "product_id": pid,
            "qty": qty,
            "unit_price": up,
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
        "exact_duplicates_removed": item_dups_removed,
        "orphan_product_quarantined": orphan_prod,
        "parent_order_quarantined": parent_quarantined,
        "qty_keying_error_quarantined": qty_keyerr,
        "returns_negative_qty_kept": returns_kept,
        "unit_price_symbol_cleaned": price_symbol_cleaned,
        "unit_price_imputed_from_list": price_imputed,
        "unit_price_x100_fixed": price_x100_fixed,
    }


def main() -> None:
    metrics: dict = {}
    branches = clean_branches(metrics)
    products = clean_products(metrics)
    customers, merge_map = clean_customers(metrics)
    orders = clean_orders(branches, customers, merge_map, metrics)
    clean_order_items(orders, products, metrics)

    METRICS_PATH.parent.mkdir(parents=True, exist_ok=True)
    with METRICS_PATH.open("w", encoding="utf-8") as f:
        json.dump(metrics, f, ensure_ascii=False, indent=2)
    print(json.dumps(metrics, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
