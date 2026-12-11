"""Pre-process cleaned NR Mart 2024 CSVs into compact JSON for the web dashboard."""

import csv
import json
import math
import statistics
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

CLEANED_DIR = Path(r"C:\ap3\data\cleaned")
METRICS_PATH = Path(r"C:\ap3\data\cleaning_metrics.json")
OUT_JSON = Path(r"C:\ap3\public\data\dashboard_data.json")


def load_csv(name: str) -> list[dict[str, str]]:
    with (CLEANED_DIR / f"{name}.csv").open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def percentile(sorted_vals: list[float], p: float) -> float:
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * p
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return round(sorted_vals[int(k)], 2)
    return round(sorted_vals[f] * (c - k) + sorted_vals[c] * (k - f), 2)


def desc_stats(vals: list[float]) -> dict:
    s = sorted(vals)
    q1 = percentile(s, 0.25)
    q3 = percentile(s, 0.75)
    return {
        "count": len(s),
        "mean": round(statistics.mean(s), 2),
        "median": round(statistics.median(s), 2),
        "std": round(statistics.stdev(s), 2) if len(s) > 1 else 0.0,
        "min": round(s[0], 2),
        "q1": q1,
        "q3": q3,
        "iqr": round(q3 - q1, 2),
        "p95": percentile(s, 0.95),
        "max": round(s[-1], 2),
    }


def make_histogram(vals: list[float], bins: int = 12) -> dict:
    mn, mx = min(vals), max(vals)
    step = (mx - mn) / bins if mx > mn else 1.0
    counts = [0] * bins
    labels = []
    for i in range(bins):
        lo = mn + i * step
        hi = mn + (i + 1) * step
        labels.append(f"{lo:,.0f}–{hi:,.0f}")
    for v in vals:
        idx = min(int((v - mn) / step), bins - 1)
        counts[idx] += 1
    return {"labels": labels, "counts": counts}


def pearson(xs: list[float], ys: list[float]) -> float:
    n = len(xs)
    if n < 2:
        return 0.0
    mx, my = statistics.mean(xs), statistics.mean(ys)
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    denx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    deny = math.sqrt(sum((y - my) ** 2 for y in ys))
    return round(num / (denx * deny), 3) if denx > 0 and deny > 0 else 0.0


def main() -> None:
    branches_raw = load_csv("branches")
    products_raw = load_csv("products")
    customers_raw = load_csv("customers")
    orders_raw = load_csv("orders")
    items_raw = load_csv("order_items")

    with METRICS_PATH.open("r", encoding="utf-8") as f:
        cleaning_metrics = json.load(f)

    # Index lookup tables
    branches = [
        {
            "code": b["branch_code"],
            "name": b["branch_name"],
            "province": b["province"],
            "open_date": b["open_date"],
            "area": int(b["floor_area_sqm"]),
        }
        for b in branches_raw
    ]
    branch_idx = {b["code"]: i for i, b in enumerate(branches)}

    categories = sorted({p["category"] for p in products_raw})
    cat_idx = {c: i for i, c in enumerate(categories)}

    products = [
        {
            "id": p["product_id"],
            "name": p["product_name"],
            "catIdx": cat_idx[p["category"]],
            "category": p["category"],
            "size": p["size"],
            "list_price": float(p["list_price"]),
            "cost_price": float(p["cost_price"]),
            "imputed": p["is_cost_imputed"] == "True",
        }
        for p in products_raw
    ]
    prod_idx = {p["id"]: i for i, p in enumerate(products)}

    channels = ["หน้าร้าน", "Online", "LINE", "ไม่ระบุ"]
    chan_idx = {c: i for i, c in enumerate(channels)}

    payments = sorted({o["payment_method"] for o in orders_raw})
    pay_idx = {p: i for i, p in enumerate(payments)}

    cust_map = {c["customer_id"]: c for c in customers_raw}
    tiers = ["ไม่ใช่สมาชิก", "Bronze", "Silver", "Gold", "สมาชิก-ไม่พบรหัส"]
    tier_idx = {t: i for i, t in enumerate(tiers)}

    # Pre-aggregate order totals from items
    order_sales = defaultdict(float)
    order_profit = defaultdict(float)
    order_qty = defaultdict(int)
    orders_with_items = set()
    for it in items_raw:
        oid = it["order_id"]
        orders_with_items.add(oid)
        order_sales[oid] += float(it["net_sales"])
        order_profit[oid] += float(it["gross_profit"])
        order_qty[oid] += int(it["qty"])

    orders_compact = []
    order_id_to_idx = {}
    ref_date = datetime(2024, 12, 31, 23, 59, 0)

    # RFM accumulators
    cust_orders = defaultdict(list)

    for o in orders_raw:
        oid = o["order_id"]
        if oid not in orders_with_items:
            continue
        dt = datetime.strptime(o["order_datetime"], "%Y-%m-%d %H:%M:%S")
        cid = o["customer_id"]
        is_mem = 1 if o["is_member"] == "True" else 0
        if is_mem and cid in cust_map:
            t_name = cust_map[cid]["member_tier"]
        elif o.get("customer_type") == "สมาชิก-ไม่พบรหัส":
            t_name = "สมาชิก-ไม่พบรหัส"
        else:
            t_name = "ไม่ใช่สมาชิก"
        ns = round(order_sales[oid], 2)
        gp = round(order_profit[oid], 2)
        qty = order_qty[oid]

        o_idx = len(orders_compact)
        order_id_to_idx[oid] = o_idx
        # [oid, month(1-12), dow(0=Mon..6=Sun), hour, branchIdx, chanIdx, payIdx, discPct, isMember, tierIdx, netSales, grossProfit, totalQty]
        orders_compact.append([
            oid,
            dt.month,
            dt.weekday(),
            dt.hour,
            branch_idx[o["branch_code"]],
            chan_idx.get(o["channel"], 3),
            pay_idx[o["payment_method"]],
            float(o["discount_pct"]),
            is_mem,
            tier_idx[t_name],
            ns,
            gp,
            qty,
        ])

        if is_mem and cid in cust_map:
            cust_orders[cid].append((dt, ns, gp))

    # Compact items: [orderIdx, prodIdx, qty, netSales, grossProfit]
    items_compact = [
        [
            order_id_to_idx[it["order_id"]],
            prod_idx[it["product_id"]],
            int(it["qty"]),
            round(float(it["net_sales"]), 2),
            round(float(it["gross_profit"]), 2),
        ]
        for it in items_raw
    ]

    # Customer Demographics & RFM
    demo_gender = Counter(c["gender"] for c in customers_raw)
    demo_prov = Counter(c["province"] for c in customers_raw)
    demo_tier = Counter(c["member_tier"] for c in customers_raw)

    age_groups = Counter()
    age_gender = defaultdict(lambda: {"F": 0, "M": 0, "ไม่ระบุ": 0})
    for c in customers_raw:
        if c["birth_date"]:
            by = int(c["birth_date"][:4])
            age = 2024 - by
            if age < 25:
                grp = "<25"
            elif age < 35:
                grp = "25-34"
            elif age < 45:
                grp = "35-44"
            elif age < 55:
                grp = "45-54"
            else:
                grp = "55+"
        else:
            grp = "ไม่ระบุ"
        age_groups[grp] += 1
        g_key = c["gender"] if c["gender"] in ("F", "M") else "ไม่ระบุ"
        age_gender[grp][g_key] += 1

    # RFM segmentation for active members
    rfm_records = []
    for cid, olist in cust_orders.items():
        last_dt = max(x[0] for x in olist)
        recency = (ref_date - last_dt).days
        freq = len(olist)
        monetary = round(sum(x[1] for x in olist), 2)
        profit = round(sum(x[2] for x in olist), 2)
        rfm_records.append({
            "cid": cid,
            "tier": cust_map[cid]["member_tier"],
            "province": cust_map[cid]["province"],
            "r": recency,
            "f": freq,
            "m": monetary,
            "p": profit,
        })

    # Score R (lower better), F (higher better), M (higher better) into segments
    r_med = statistics.median(x["r"] for x in rfm_records)
    f_med = statistics.median(x["f"] for x in rfm_records)
    m_med = statistics.median(x["m"] for x in rfm_records)

    seg_summary = defaultdict(lambda: {"count": 0, "sales": 0.0, "profit": 0.0, "orders": 0, "r_sum": 0})
    for x in rfm_records:
        if x["r"] <= r_med and x["f"] >= f_med and x["m"] >= m_med:
            seg = "Champions (ซื้อบ่อย ยอดสูง ล่าสุด)"
        elif x["f"] >= f_med and x["m"] >= m_med:
            seg = "Loyal High-Value (ลูกค้าประจำยอดสูง)"
        elif x["r"] <= r_med and x["m"] < m_med:
            seg = "Potential Loyalists (มาใหม่/ซื้อล่าสุด)"
        elif x["r"] > r_med and x["f"] < f_med:
            seg = "At Risk / Hibernating (ห่างหายนาน)"
        else:
            seg = "Need Attention (ปานกลาง)"
        s = seg_summary[seg]
        s["count"] += 1
        s["sales"] = round(s["sales"] + x["m"], 2)
        s["profit"] = round(s["profit"] + x["p"], 2)
        s["orders"] += x["f"]
        s["r_sum"] += x["r"]

    rfm_segments = [
        {
            "segment": seg,
            "customers": v["count"],
            "sales": v["sales"],
            "profit": v["profit"],
            "orders": v["orders"],
            "avg_monetary": round(v["sales"] / v["count"], 2),
            "avg_recency": round(v["r_sum"] / v["count"], 1),
        }
        for seg, v in sorted(seg_summary.items(), key=lambda kv: kv[1]["sales"], reverse=True)
    ]

    # EDA stats & distributions
    order_net_vals = [o[10] for o in orders_compact]
    order_profit_vals = [o[11] for o in orders_compact]
    order_disc_vals = [o[7] for o in orders_compact]
    item_qty_vals = [it[2] for it in items_compact]
    item_price_vals = [float(it["unit_price"]) for it in items_raw]
    item_disc_vals = [orders_compact[it[0]][7] for it in items_compact]
    item_net_vals = [it[3] for it in items_compact]
    item_prof_vals = [it[4] for it in items_compact]

    corr_vars = ["จำนวนชิ้น (qty)", "ราคา/หน่วย", "ส่วนลด (%)", "ยอดสุทธิ", "กำไรขั้นต้น"]
    corr_vecs = [
        [float(x) for x in item_qty_vals],
        item_price_vals,
        item_disc_vals,
        item_net_vals,
        item_prof_vals,
    ]
    corr_matrix = [
        [pearson(corr_vecs[i], corr_vecs[j]) for j in range(len(corr_vars))]
        for i in range(len(corr_vars))
    ]

    eda = {
        "stats": {
            "order_net_sales": desc_stats(order_net_vals),
            "order_gross_profit": desc_stats(order_profit_vals),
            "order_discount_pct": desc_stats(order_disc_vals),
            "item_qty": desc_stats([float(x) for x in item_qty_vals]),
            "item_unit_price": desc_stats(item_price_vals),
        },
        "histograms": {
            "order_net_sales": make_histogram(order_net_vals, bins=12),
            "item_qty": {
                "labels": [str(i) for i in range(1, 11)] + ["11+"],
                "counts": [
                    sum(1 for q in item_qty_vals if q == i) for i in range(1, 11)
                ] + [sum(1 for q in item_qty_vals if q > 10)],
            },
        },
        "boxplots": {
            "order_net_sales_by_channel": {
                ch: [
                    desc_stats([o[10] for o in orders_compact if o[5] == ci])[k]
                    for k in ("min", "q1", "median", "q3", "max")
                ]
                for ci, ch in enumerate(channels)
            },
            "order_net_sales_by_branch": {
                b["name"]: [
                    desc_stats([o[10] for o in orders_compact if o[4] == bi])[k]
                    for k in ("min", "q1", "median", "q3", "max")
                ]
                for bi, b in enumerate(branches)
            },
        },
        "correlation": {"labels": corr_vars, "matrix": corr_matrix},
    }

    data_dictionary = [
        {"table": "orders", "field": "order_id", "type": "String (PK)", "desc": "รหัสคำสั่งซื้อที่ไม่ซ้ำกัน (หลังตัดซ้ำ 60 แถวและแยกขัดแย้ง 16 แถว)"},
        {"table": "orders", "field": "order_datetime", "type": "Datetime", "desc": "วันเวลาสั่งซื้อมาตรฐาน ค.ศ. ภายในปี 2024 (แปลง พ.ศ. 1,032 แถว)"},
        {"table": "orders", "field": "branch_code", "type": "String (FK)", "desc": "รหัสสาขา B01–B05 (แยก B06 ที่ไม่มีตัวตนออก)"},
        {"table": "orders", "field": "customer_id", "type": "String (FK, Nullable)", "desc": "รหัสสมาชิก (ค่าว่าง = ลูกค้าทั่วไป Non-Member 2,345 บิล)"},
        {"table": "orders", "field": "channel", "type": "Category", "desc": "ช่องทางขายมาตรฐาน: หน้าร้าน, Online, LINE, Unknown"},
        {"table": "orders", "field": "payment_method", "type": "Category", "desc": "วิธีชำระเงิน: QR พร้อมเพย์, เงินสด, บัตรเครดิต"},
        {"table": "orders", "field": "discount_pct", "type": "Float (%)", "desc": "ส่วนลดระดับบิล 0–20% (แปลงทศนิยม 0.05–0.2 เป็น % 98 แถว)"},
        {"table": "orders", "field": "is_member", "type": "Boolean", "desc": "True หากเป็นสมาชิก, False หากเป็น Non-Member"},
        {"table": "order_items", "field": "line_id", "type": "String (PK)", "desc": "รหัสรายการสินค้าในบิล"},
        {"table": "order_items", "field": "qty", "type": "Integer", "desc": "จำนวนชิ้น (> 0 และ <= 100)"},
        {"table": "order_items", "field": "unit_price", "type": "Float (THB)", "desc": "ราคาขายต่อหน่วย (ล้างสัญลักษณ์ ฿/บาท และเติมค่าว่างจาก list_price)"},
        {"table": "order_items", "field": "net_sales", "type": "Float (THB)", "desc": "ยอดสุทธิ = qty × unit_price × (1 - discount_pct / 100)"},
        {"table": "order_items", "field": "gross_profit", "type": "Float (THB)", "desc": "กำไรขั้นต้น = net_sales - (qty × cost_price)"},
        {"table": "products", "field": "product_id", "type": "String (PK)", "desc": "รหัสสินค้า P0001–P0060"},
        {"table": "products", "field": "category", "type": "Category", "desc": "หมวดสินค้ามาตรฐาน 6 หมวดภาษาไทย"},
        {"table": "products", "field": "cost_price", "type": "Float (THB)", "desc": "ต้นทุนต่อหน่วย (เติมค่าว่าง 2 รายการด้วยมัธยฐานสัดส่วนหมวด)"},
        {"table": "customers", "field": "member_tier", "type": "Category", "desc": "ระดับสมาชิก: Bronze, Silver, Gold"},
        {"table": "customers", "field": "province", "type": "Category", "desc": "จังหวัดมาตรฐานภาษาไทย"},
        {"table": "branches", "field": "floor_area_sqm", "type": "Integer (ตร.ม.)", "desc": "พื้นที่ขายของสาขา ใช้คำนวณยอดขาย/ตร.ม."},
    ]

    payload = {
        "meta": {
            "title": "NR Mart 2024 Sales & Executive Analytics",
            "cutoff": "2024-12-31 23:59:59",
            "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "cleaning_metrics": cleaning_metrics,
        },
        "branches": branches,
        "categories": categories,
        "channels": channels,
        "payments": payments,
        "tiers": tiers,
        "products": products,
        "orders": orders_compact,
        "items": items_compact,
        "demographics": {
            "total_members": len(customers_raw),
            "active_members_2024": len(cust_orders),
            "gender": dict(demo_gender),
            "province": dict(demo_prov.most_common()),
            "tier": dict(demo_tier),
            "age_gender": {k: age_gender[k] for k in ["<25", "25-34", "35-44", "45-54", "55+", "ไม่ระบุ"] if k in age_gender},
        },
        "rfm_segments": rfm_segments,
        "eda": eda,
        "data_dictionary": data_dictionary,
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    with OUT_JSON.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    size_kb = OUT_JSON.stat().st_size / 1024
    print(f"Generated {OUT_JSON} ({size_kb:.1f} KB)")
    print(f"Orders: {len(orders_compact)}, Items: {len(items_compact)}, Total Net Sales: {sum(order_net_vals):,.2f}, Gross Profit: {sum(order_profit_vals):,.2f}")


if __name__ == "__main__":
    main()
