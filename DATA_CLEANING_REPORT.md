# รายงานการทำความสะอาดและตรวจสอบคุณภาพข้อมูล (NR Mart 2024)

เอกสารนี้สรุปผลการทำความสะอาดข้อมูลทั้ง 5 ตารางจากระบบ POS เก่า 3 ระบบ ด้วยสคริปต์ที่ทำซ้ำได้ ([clean_data.py](file:///C:/ap3/scripts/clean_data.py)) พร้อมรายงาน **Before–After**, **การตรวจสอบคุณภาพข้อมูล 4 มิติ (ระดับชาติ)**, **Data Dictionary**, และ **ข้อเสนอแนะต่อฝ่ายไอที**

---

## 1. สรุปผล Before–After รายตาราง

| ตาราง | ก่อนคลีน (Raw) | หลังคลีน (Cleaned) | ลบซ้ำเป๊ะ (Exact Dup) | แยกเข้า Quarantine | อัตราข้อมูลพร้อมใช้ |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `branches.csv` | 5 | **5** | 0 | 0 | 100.00% |
| `products.csv` | 62 | **60** | 0 | 2 | 96.77% |
| `customers.csv` | 1,520 | **1,519** | 0 | 1 | 99.93% |
| `orders.csv` | 6,989 | **6,842** | 60 | 87 | 97.90% |
| `order_items.csv` | 21,052 | **20,752** | 0 | 300 | 98.57% |
| **รวมทั้งหมด** | **29,628** | **29,178** | **60** | **390** | **98.48%** |

- **ไฟล์ข้อมูลที่คลีนแล้ว:** `C:\ap3\data\cleaned\` (`branches.csv`, `products.csv`, `customers.csv`, `orders.csv`, `order_items.csv`)
- **ไฟล์ข้อมูลที่ถูกคัดแยกพร้อมเหตุผล:** `C:\ap3\data\quarantine\` (`products_quarantine.csv`, `customers_quarantine.csv`, `orders_quarantine.csv`, `order_items_quarantine.csv`)
- **ตัวเลขสถิติแบบ JSON:** [cleaning_metrics.json](file:///C:/ap3/data/cleaning_metrics.json)

---

## 2. รายงานตรวจสอบคุณภาพข้อมูล 4 มิติ (ภารกิจเพิ่มระดับชาติ)

### 2.1 Completeness (ความครบถ้วน)
| ตาราง / คอลัมน์ | ปัญหาที่พบ | จำนวนที่พบ | การจัดการ |
| :--- | :--- | ---: | :--- |
| `products.cost_price` | ค่าว่าง (ไม่มีต้นทุนสินค้า `P0023`, `P0018`) | 2 แถว | เติมด้วยค่ามัธยฐานสัดส่วน `cost_price / list_price` ของหมวดสินค้านั้น และติด flag `is_cost_imputed=True` |
| `customers.gender` | ค่าว่าง | 90 แถว | กำหนดเป็น `"Unknown"` เพื่อไม่ให้ข้อมูลสมาชิกสูญหาย |
| `orders.customer_id` | ค่าว่าง (ลูกค้าที่ไม่ใช่สมาชิก / Walk-in) | 2,384 แถว (คงเหลือ 2,345 หลังกรองแถวอื่น) | **คงไว้ตามกติกาธุรกิจ** และเพิ่มคอลัมน์ `is_member=False` |
| `orders.channel` | ค่าว่าง | 210 แถว | กำหนดเป็น `"Unknown"` |
| `order_items.unit_price` | ค่าว่าง | 422 แถว (ซ่อมได้ 415 แถว) | ดึงราคาขายมาตรฐานจาก `products.list_price` และติด flag `is_price_imputed=True` |

### 2.2 Accuracy (ความถูกต้อง)
| ตาราง / คอลัมน์ | ปัญหาที่พบ | จำนวนที่พบ | การจัดการ |
| :--- | :--- | ---: | :--- |
| `customers.birth_date` | ปี พ.ศ. ในรูปแบบ `DD/MM/YYYY` | 301 แถว | แปลง พ.ศ. $\rightarrow$ ค.ศ. (`-543`) และจัดรูปแบบ `YYYY-MM-DD` |
| `customers.birth_date` | ปีเกิดผิดปกติ (`1900` หรือ `2026–2031`) | 15 แถว | ปรับเป็นค่าว่าง (`NULL`) และติด flag `is_birth_date_invalid=True` |
| `orders.order_datetime` | ปี พ.ศ. (`2567`, `2568`) | 1,032 แถว | แปลง พ.ศ. $\rightarrow$ ค.ศ. (`-543`) |
| `orders.discount_pct` | บันทึกเป็นทศนิยม (`0.05`–`0.20`) ปนกับเปอร์เซ็นต์ (`5.0`–`20.0`) | 98 แถว | คูณ `100` สำหรับค่าที่อยู่ระหว่าง `0 < x < 1` ให้เป็นเปอร์เซ็นต์มาตรฐาน |
| `order_items.qty` | ค่าติดลบ (`-1`, `-2`) หรือผิดปกติ (`999`) | 44 แถว | แยกเข้า Quarantine (`invalid_or_outlier_qty`) |
| `order_items.unit_price` | มีสัญลักษณ์ `฿` หรือคำว่า `บาท` ปนในตัวเลข | 1,113 แถว | ลบ `฿`, `บาท`, `,` และช่องว่างแล้วแปลงเป็นตัวเลขทศนิยม |

### 2.3 Consistency (ความสอดคล้อง)
| ตาราง / คอลัมน์ | ปัญหาที่พบ | จำนวนที่พบ | การจัดการ |
| :--- | :--- | ---: | :--- |
| `products` | `product_id` ซ้ำ (`P0006`, `P0025` มีช่องว่างท้ายชื่อ) | 2 แถว | ตัดช่องว่างและคัดแถวซ้ำเข้า Quarantine |
| `products.category` | ปนภาษาไทย/อังกฤษ และช่องว่างท้ายคำ (`Dry food`, `Seasoning`, `Beverage`, `Personal care`, `ขนม`, `เครื่องปรุงรส`) | 13 แถว | รวมเป็น 6 หมวดมาตรฐานภาษาไทย |
| `customers.gender` | ปนหลายรูปแบบ (`F/M`, `หญิง/ชาย`, `ญ/ช`, `female/male`) + ค่าว่าง | 724 แถว | ปรับเป็น `F`, `M`, `Unknown` |
| `customers.province` | ปน `จ.`, ช่องว่าง, `โคราช`, ภาษาอังกฤษ (`Buriram`, `Surin`, ฯลฯ) | 197 แถว | ปรับเป็นชื่อจังหวัดภาษาไทยมาตรฐาน |
| `customers.phone` | ปนรูปแบบมีขีด (`DDD-DDD-DDDD`) / ไม่มีขีด และพบเบอร์ซ้ำ | 40 แถว (20 คู่) | แปลงเป็นตัวเลข 10 หลักล้วน และติด flag `is_duplicate_phone=True` |
| `orders.order_id` | แถวซ้ำเหมือนกันทุกคอลัมน์ | 60 แถว | ลบแถวซ้ำเป๊ะออก |
| `orders.order_id` | `order_id` ซ้ำแต่สาขา/วิธีชำระเงินขัดแย้งกัน | 16 แถว (8 คู่) | แยกเข้า Quarantine ทั้งคู่เพื่อป้องกันการนับยอดผิดสาขา |
| `orders.branch_code` | ตัวพิมพ์เล็ก (`b01`–`b05`) | 50 แถว | แปลงเป็นตัวพิมพ์ใหญ่ (`B01`–`B05`) |
| `orders.branch_code` | รหัสสาขาไม่มีอยู่จริง (`B06`) | 12 แถว | แยกเข้า Quarantine (`invalid_branch_code:B06`) |
| `orders.customer_id` | รหัสสมาชิกไม่พบใน `customers.csv` (`C090xx`) | 41 แถว | แยกเข้า Quarantine (`orphan_customer_id`) |
| `orders.channel` | ปนหลายภาษา/ช่องว่าง (`Store`, `store `, `Line OA`, `ไลน์`, `ONLINE`, ฯลฯ) + ค่าว่าง | 2,164 แถว | ปรับเป็น `หน้าร้าน`, `Online`, `LINE`, `Unknown` |
| `order_items` | `product_id` ไม่มีในแคตตาล็อก (`P0075`, `P0061`, `PX001`) | 35 แถว | แยกเข้า Quarantine (`orphan_product_id`) |
| `order_items` | รายการสินค้าที่หัวบิล (`order_id`) ถูก Quarantine ไปก่อนหน้า | 221 แถว | Cascade Quarantine เพื่อให้ FK ระหว่างตารางถูกต้อง 100% |

### 2.4 Timeliness (ความทันเวลา / กรอบเวลา)
| ตาราง / คอลัมน์ | ปัญหาที่พบ | จำนวนที่พบ | การจัดการ |
| :--- | :--- | ---: | :--- |
| `customers.signup_date` | วันที่สมัครสมาชิกเกิน Cutoff (`2025`) | 1 แถว | แยกเข้า Quarantine (`signup_after_2024_cutoff`) |
| `orders.order_datetime` | วันที่สั่งซื้ออยู่นอกกรอบปี 2024 (เกิน Cutoff `2024-12-31 23:59:59`) | 18 แถว | แยกเข้า Quarantine (`outside_2024_cutoff`) |

---

## 3. Data Dictionary (โครงสร้างข้อมูลหลังคลีน)

### `cleaned/branches.csv` (5 แถว)
- `branch_code` (String, PK): รหัสสาขา (`B01`–`B05`)
- `branch_name` (String): ชื่อสาขา
- `province` (String): จังหวัดที่ตั้งสาขา
- `open_date` (Date `YYYY-MM-DD`): วันที่เปิดสาขา
- `floor_area_sqm` (Integer): พื้นที่ขาย (ตารางเมตร)

### `cleaned/products.csv` (60 แถว)
- `product_id` (String, PK): รหัสสินค้า (`P0001`–`P0060`)
- `product_name` (String): ชื่อสินค้า (ตัดช่องว่างแล้ว)
- `category` (String): หมวดสินค้ามาตรฐาน 6 หมวด (`เครื่องดื่ม`, `ของใช้ในบ้าน`, `ของใช้ส่วนตัว`, `ขนมขบเคี้ยว`, `อาหารแห้ง`, `เครื่องปรุง`)
- `size` (String): ขนาดบรรจุ
- `list_price` (Float): ราคาขายป้าย (บาท)
- `cost_price` (Float): ราคาทุนต่อหน่วย (บาท)
- `is_cost_imputed` (Boolean): `True` หากถูกเติมต้นทุนด้วยมัธยฐานสัดส่วนต้นทุนของหมวดสินค้า

### `cleaned/customers.csv` (1,519 แถว)
- `customer_id` (String, PK): รหัสสมาชิก
- `gender` (String): เพศมาตรฐาน (`F`, `M`, `Unknown`)
- `birth_date` (Date `YYYY-MM-DD` / Blank): วันเกิด (ว่างหากปีเกิดเดิมไม่สมเหตุสมผล)
- `province` (String): จังหวัดมาตรฐานภาษาไทย
- `member_tier` (String): ระดับสมาชิก (`Bronze`, `Silver`, `Gold`)
- `signup_date` (Date `YYYY-MM-DD`): วันที่สมัครสมาชิก ($\le$ `2024-12-31`)
- `phone` (String): เบอร์โทรศัพท์ 10 หลัก (ตัวเลขล้วน)
- `is_birth_date_invalid` (Boolean): `True` หากวันเกิดเดิมผิดปกติและถูกตั้งเป็นค่าว่าง
- `is_duplicate_phone` (Boolean): `True` หากเบอร์โทรศัพท์ซ้ำกับสมาชิกรายอื่น

### `cleaned/orders.csv` (6,842 แถว)
- `order_id` (String, PK): รหัสคำสั่งซื้อ
- `order_datetime` (Datetime `YYYY-MM-DD HH:MM:SS`): วันเวลาสั่งซื้อ (ค.ศ. ภายในปี 2024)
- `branch_code` (String, FK): รหัสสาขา (`B01`–`B05`)
- `customer_id` (String, FK, Nullable): รหัสสมาชิก (ว่าง = ลูกค้าทั่วไป)
- `channel` (String): ช่องทางขายมาตรฐาน (`หน้าร้าน`, `Online`, `LINE`, `Unknown`)
- `payment_method` (String): วิธีชำระเงิน (`QR พร้อมเพย์`, `เงินสด`, `บัตรเครดิต`)
- `discount_pct` (Float): ส่วนลดระดับบิล (%) ช่วง `0.0`–`20.0`
- `is_member` (Boolean): `True` สำหรับสมาชิก, `False` สำหรับลูกค้าทั่วไป

### `cleaned/order_items.csv` (20,752 แถว)
- `line_id` (String, PK): รหัสรายการสินค้าในบิล
- `order_id` (String, FK): รหัสคำสั่งซื้อ (เชื่อม `cleaned/orders.csv`)
- `product_id` (String, FK): รหัสสินค้า (เชื่อม `cleaned/products.csv`)
- `qty` (Integer): จำนวนสินค้า (> 0 และ $\le 100$)
- `unit_price` (Float): ราคาขายต่อหน่วยสุทธิก่อนส่วนลดบิล (บาท)
- `is_price_imputed` (Boolean): `True` หาก `unit_price` เดิมว่างและถูกเติมจาก `list_price`
- `net_sales` (Float): ยอดสุทธิ = `qty * unit_price * (1 - discount_pct / 100)`
- `gross_profit` (Float): กำไรขั้นต้น = `net_sales - (qty * cost_price)`

---

## 4. ขั้นตอนการรันซ้ำ (Reproducibility)

รันคำสั่งเดียวเพื่อสร้างไฟล์ใน `data/cleaned/`, `data/quarantine/` และ `data/cleaning_metrics.json` ใหม่ทั้งหมด:

```powershell
python C:\ap3\scripts\clean_data.py
```

---

## 5. ข้อเสนอแนะต่อฝ่ายไอทีเพื่อป้องกันปัญหาซ้ำ

1. **บังคับมาตรฐานวันเวลา (ISO 8601 + ค.ศ.):** กำหนดให้ POS ทั้ง 3 ระบบบันทึก `order_datetime` และวันเกิดเป็น ค.ศ. รูปแบบ `YYYY-MM-DD HH:MM:SS` ในโซนเวลา `Asia/Bangkok` เท่านั้น
2. **ใช้ Master Data ร่วมกัน (Single Source of Truth):** รวมแคตตาล็อกสินค้า (`products`) และรหัสสาขา (`branches`) ไว้ที่ส่วนกลาง พร้อม Foreign Key constraints เพื่อไม่ให้เกิดรหัสสินค้าตกหล่น (`P0075`, `PX001`), สาขาผี (`B06`), หรือชื่อหมวดสินค้าคนละภาษา
3. **กำหนด Validation Rule ฝั่งรับข้อมูล (Input Validation):**
   - `discount_pct`: บังคับเก็บเป็นช่วง `0–100` เหมือนกันทุกระบบ (ห้ามเก็บ `0.05` ปนกับ `5.0`)
   - `unit_price` และ `cost_price`: เก็บเป็น Numeric ล้วน ห้ามมี `฿` หรือคำว่า `บาท`
   - `qty`: แยกประเภท `Return/Refund` ออกจาก `Sale` แทนการใส่ค่าติดลบปนในตารางขายปกติ
4. **ป้องกันการชนกันของ `order_id` ข้ามระบบ POS:** ใช้ Prefix ประจำระบบ (เช่น `POS1-`, `POS2-`, `POS3-`) หรือ UUID แทนเลขรันที่ซ้ำกันได้เมื่อรวมไฟล์จาก 3 สาขา/ระบบ
5. **Automated Data Quality Gate:** ตั้งสคริปต์ตรวจ 4 มิติและ Cutoff ก่อนนำเข้า Data Warehouse ทุกวัน หากพบแถวผิดปกติให้แจ้งเตือนและแยกเข้า Quarantine อัตโนมัติ
