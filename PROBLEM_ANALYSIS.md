# วิเคราะห์โจทย์: การแข่งขันทักษะการวิเคราะห์ข้อมูล ระดับ ปวช. (รายการที่ 59)

> **หัวข้อ:** วิเคราะห์ข้อมูลยอดขาย NR Mart ปี 2024  
> **เวลาแข่งขัน:** 08.00–16.30 น. (รวม 8 ชั่วโมง 30 นาที) · **รูปแบบทีม:** ทีมละ 2 คน · **โฟลเดอร์ข้อมูล:** `data/` (CSV, UTF-8)

---

## 1. ภาพรวมสถานการณ์และเป้าหมายทางธุรกิจ

- **องค์กร:** **NR Mart** ร้านค้าปลีกชุมชน 5 สาขา ใน 3 จังหวัดภาคอีสานตอนล่าง ได้แก่ **บุรีรัมย์ นครราชสีมา และสุรินทร์**
- **ผู้รับสารหลัก:** ผู้บริหารที่กำลังจะ **วางแผนงบประมาณปี 2568 (ค.ศ. 2025)** และต้องการ **เว็บแดชบอร์ดออนไลน์ที่ใช้ตัดสินใจได้จริง**
- **บริบทของข้อมูล:**
  - ข้อมูลถูกส่งออกมาจาก **ระบบ POS เก่า 3 ระบบ** ที่นำมารวมกันแบบ **ยังไม่ได้ตรวจสอบ** (มีโอกาสสูงที่จะเกิดปัญหาด้านความสอดคล้อง รูปแบบวันที่ ปี พ.ศ./ค.ศ. ค่าซ้ำ และค่าผิดปกติ)
  - **จุดตัดข้อมูล (Data Cutoff):** ถึงวันที่ **31 ธันวาคม 2024 เวลา 23:59 น.**

---

## 2. โครงสร้างข้อมูล สูตรคำนวณ และความสัมพันธ์ระหว่างตาราง

### 2.1 รายละเอียดไฟล์ข้อมูล (`data/`, CSV UTF-8)

| ไฟล์ | คำอธิบาย | คอลัมน์ | Primary Key / Foreign Key |
| :--- | :--- | :--- | :--- |
| `orders.csv` | หัวบิล 1 แถวต่อ 1 คำสั่งซื้อ | `order_id`, `order_datetime`, `branch_code`, `customer_id`, `channel`, `payment_method`, `discount_pct` | **PK:** `order_id` <br> **FK:** `branch_code`, `customer_id` (nullable) |
| `order_items.csv` | รายการสินค้าในบิล | `line_id`, `order_id`, `product_id`, `qty`, `unit_price` | **PK:** `line_id` <br> **FK:** `order_id`, `product_id` |
| `products.csv` | แคตตาล็อกสินค้า | `product_id`, `product_name`, `category`, `size`, `list_price`, `cost_price` | **PK:** `product_id` |
| `customers.csv` | สมาชิก | `customer_id`, `gender`, `birth_date`, `province`, `member_tier`, `signup_date`, `phone` | **PK:** `customer_id` |
| `branches.csv` | สาขา | `branch_code`, `branch_name`, `province`, `open_date`, `floor_area_sqm` | **PK:** `branch_code` |

### 2.2 ผังความสัมพันธ์ (ER Diagram)

```mermaid
erDiagram
    branches ||--o{ orders : "branch_code"
    customers ||--o{ orders : "customer_id (nullable)"
    orders ||--|{ order_items : "order_id"
    products ||--o{ order_items : "product_id"

    branches {
        string branch_code PK
        string branch_name
        string province
        date open_date
        float floor_area_sqm
    }
    customers {
        string customer_id PK
        string gender
        date birth_date
        string province
        string member_tier
        date signup_date
        string phone
    }
    orders {
        string order_id PK
        datetime order_datetime
        string branch_code FK
        string customer_id FK
        string channel
        string payment_method
        float discount_pct
    }
    order_items {
        string line_id PK
        string order_id FK
        string product_id FK
        int qty
        float unit_price
    }
    products {
        string product_id PK
        string product_name
        string category
        string size
        float list_price
        float cost_price
    }
```

### 2.3 กฎธุรกิจและสูตรคำนวณจากฝ่ายไอที

1. **ยอดสุทธิของรายการ (Net Sales):**
   $$\text{Net Sales} = \text{qty} \times \text{unit\_price} \times \left(1 - \frac{\text{discount\_pct}}{100}\right)$$
2. **กำไรขั้นต้นของรายการ (Gross Profit):**
   $$\text{Gross Profit} = \text{Net Sales} - (\text{qty} \times \text{cost\_price})$$
   - **อัตรากำไรขั้นต้น (Gross Margin %):** $\frac{\text{Gross Profit}}{\text{Net Sales}} \times 100$
3. **ลูกค้าที่ไม่ใช่สมาชิก:** จะไม่มี `customer_id` (เป็นค่าว่าง `NULL` ใน `orders.csv` — **ห้ามลบทิ้ง** เพราะเป็นยอดขายจริงหน้าร้าน/ทั่วไป ให้จัดกลุ่มเป็น `"Non-Member"` หรือ `"Walk-in"` ในการวิเคราะห์)
4. **ระบบเก่าบางระบบบันทึกปีเป็น พ.ศ.:** ต้องตรวจจับและแปลงปี พ.ศ. (เช่น 2567 $\rightarrow$ 2024 โดยลบ 543) ให้เป็น ค.ศ. มาตรฐานเดียวกัน

---

## 3. กับดักข้อมูลและปัญหาที่คาดว่าจะพบ (อิง 4 มิติคุณภาพข้อมูล)

เนื่องจากข้อมูลมาจาก **POS เก่า 3 ระบบที่รวมกันแบบไม่ได้ตรวจสอบ** ควรตั้งสมมติฐานและเขียนสคริปต์ตรวจสอบให้ครอบคลุม **4 มิติคุณภาพข้อมูล (ระดับชาติ)** ดังนี้:

| มิติคุณภาพข้อมูล | สิ่งที่ต้องตรวจสอบในชุดข้อมูล NR Mart | แนวทางจัดการ & ข้อควรระวัง |
| :--- | :--- | :--- |
| **1. Completeness (ความครบถ้วน)** | • ค่าว่างใน `orders.customer_id` (แยกแยะระหว่างไม่ใช่สมาชิก vs ข้อมูลหาย)<br>• ค่าว่างในคอลัมน์สำคัญ เช่น `order_datetime`, `branch_code`, `product_id`, `qty`, `unit_price`, `cost_price`, `birth_date`, `province`<br>• บิลใน `orders` ที่ไม่มีรายการใน `order_items` (หรือกลับกัน) | • `customer_id` ว่าง $\rightarrow$ คงไว้และติดป้าย `Non-Member`<br>• คอลัมน์ตัวเลข/วันเวลาสำคัญที่หาย $\rightarrow$ บันทึกจำนวนที่พบ ประเมินผลกระทบ และจัดการตามกติกาที่ระบุใน Data Dictionary |
| **2. Accuracy (ความถูกต้อง)** | • **ปี พ.ศ. ปน ค.ศ.** ใน `order_datetime`, `birth_date`, `signup_date`, `open_date` (เช่น ปี `2567`, `25xx` หรือ `2024` ปนกัน)<br>• `qty <= 0`, `unit_price <= 0`, `cost_price <= 0`, `discount_pct < 0` หรือ `> 100`<br>• `unit_price < cost_price` (ขายขาดทุน) หรือ `unit_price` ต่างจาก `list_price` ผิดปกติ<br>• `birth_date` ที่ทำให้อายุติดลบ หรืออายุ > 100 ปี | • แปลงปีที่ `>= 2400` ให้ลบ `543` เพื่อเป็น ค.ศ.<br>• ตรวจสอบรายการคืนสินค้า/ยกเลิกบิล (`qty < 0`) ก่อนลบหรือแยกวิเคราะห์<br>• เก็บสถิติ **Before vs After** ทุกครั้งที่มีการแก้ไขหรือคัดกรองแถวออก |
| **3. Consistency (ความสอดคล้อง)** | • **ค่าซ้ำ (Duplicates)** จากการรวม 3 POS: `order_id` ซ้ำ, `line_id` ซ้ำ, `customer_id` หรือ `phone` ซ้ำ<br>• **ความสัมพันธ์ข้ามตาราง (Referential Integrity):** `branch_code` ไม่มีใน `branches.csv`, `product_id` ไม่มีใน `products.csv`, `order_id` ใน `order_items` ไม่มีใน `orders`<br>• **รูปแบบข้อความ/หมวดหมู่ไม่ตรงกัน:** เช่น `channel` (`หน้าร้าน`/`Store`/`POS`, `Online`/`Web`, `LINE`/`Line`), `province` (`นครราชสีมา`/`โคราช`, ช่องว่างหน้า-หลัง, ตัวพิมพ์เล็ก-ใหญ่), `gender`, `member_tier`, `size` (หน่วย g/kg/ml/L), เบอร์โทรมีขีด/ไม่มีขีด | • ทำ Standardization (Trim, Case normalization, Mapping dictionary) ให้เหลือชุดค่ามาตรฐานเดียวกัน<br>• ตรวจความสอดคล้องของวันที่ เช่น `signup_date` ต้องไม่เกิดหลัง `order_datetime` ของสมาชิกคนนั้น (หรือ `open_date` ของสาขา) |
| **4. Timeliness (ความทันเวลา/กรอบเวลา)** | • ข้อมูลที่อยู่นอกช่วงปี 2024 หรือ **เกิน Cutoff วันที่ 31 ธันวาคม 2024 เวลา 23:59 น.**<br>• ข้อมูลตกหล่น/ล่าช้าในช่วงปลายปีหรือช่วงเปลี่ยนระบบ POS | • กรอง/รายงานจำนวนแถวที่อยู่นอกกรอบเวลา `2024-01-01 00:00:00` ถึง `2024-12-31 23:59:59` อย่างโปร่งใส |

---

## 4. การแมปคำถามผู้บริหาร 5 ข้อ สู่การวิเคราะห์และกราฟ

| คำถามผู้บริหาร | ตารางที่ต้องเชื่อม | ตัวชี้วัดหลัก (KPIs) & มุมมองวิเคราะห์ | กราฟ/ตารางที่แนะนำบน Dashboard |
| :--- | :--- | :--- | :--- |
| **1. สาขาใดสร้างยอดขายและกำไรขั้นต้นได้ดีที่สุด และสาขาใดควรปรับปรุง เพราะอะไร?** | `orders` + `order_items` + `products` + `branches` | • ยอดขายสุทธิ, กำไรขั้นต้น, Gross Margin %, จำนวนบิล, ยอดเฉลี่ยต่อบิล (AOV)<br>• **ตัวชี้วัดประสิทธิภาพพื้นที่:** ยอดขาย/ตร.ม. และ กำไร/ตร.ม. (`floor_area_sqm`), อายุสาขา (`open_date`)<br>• เจาะลึกสาขาที่ต้องปรับปรุง: ดูสัดส่วนหมวดสินค้า, ส่วนลดเฉลี่ย, ช่องทางขาย | • Bar/Combo Chart เปรียบเทียบ Sales vs Gross Profit vs Margin % รายสาขา<br>• Scatter Plot: `floor_area_sqm` vs ยอดขาย/กำไร<br>• ตารางจัดอันดับสาขาพร้อม Drill-down |
| **2. ยอดขายมีฤดูกาลหรือช่วงพีกเมื่อใด และหมวดสินค้าใดขึ้นลงตามฤดูกาล?** | `orders` + `order_items` + `products` | • แนวโน้มรายเดือน / รายสัปดาห์ / รายวันในสัปดาห์ / รายชั่วโมง<br>• ช่วงเทศกาล (ปีใหม่, สงกรานต์, เปิดเทอม, ปลายปี)<br>• ยอดขายและกำไรแยกตาม `category` รายเดือน | • Line Chart รายเดือน (Sales & Orders)<br>• Heatmap (วันในสัปดาห์ × ชั่วโมง หรือ เดือน × Category)<br>• Stacked Area / Multi-line แยก `category` |
| **3. นโยบายส่วนลดคุ้มค่าหรือไม่?** | `orders` + `order_items` + `products` | • เปรียบเทียบ Order ที่มีส่วนลด (`discount_pct > 0`) vs ไม่มีส่วนลด (`0%`)<br>• ดู **AOV, จำนวนชิ้น/บิล, Gross Profit/บิล, Gross Margin %** แยกตามช่วงส่วนลด (เช่น 0%, 1–5%, 6–10%, >10%)<br>• ตรวจหาสินค้า/หมวดที่ให้ส่วนลดแล้ว **กำไรขั้นต้นลดลงหรือติดลบ** | • Grouped Bar / Dual-axis Chart: ช่วงส่วนลด vs AOV & Gross Margin %<br>• Scatter Plot: `discount_pct` vs Gross Profit<br>• ตารางสินค้าที่ Margin ติดลบเมื่อลดราคา |
| **4. ช่องทางขาย (หน้าร้าน / Online / LINE) เปลี่ยนไปอย่างไรตลอดปี?** | `orders` + `order_items` + `products` + (`branches`) | • แนวโน้มยอดขาย, จำนวนบิล, และสัดส่วน % Share ของ `หน้าร้าน`, `Online`, `LINE` รายเดือนตลอดปี 2024<br>• เปรียบเทียบ AOV, Gross Margin %, `payment_method` และ `member_tier` ของแต่ละช่องทาง | • 100% Stacked Bar / Area Chart สัดส่วนช่องทางรายเดือน<br>• Multi-line Chart ยอดขายแยกตาม Channel<br>• KPI Cards เปรียบเทียบ AOV & Margin ราย Channel |
| **5. ลูกค้ากลุ่มใดควรลงทุนทำการตลาดเพิ่ม?** | `orders` + `order_items` + `products` + `customers` | • เปรียบเทียบ **สมาชิก vs Non-Member** (สัดส่วนยอดขาย, ความถี่, AOV)<br>• วิเคราะห์สมาชิกตาม `member_tier`, ช่วงอายุ (`birth_date`), `gender`, `province`, อายุการเป็นสมาชิก (`signup_date`)<br>• **RFM Analysis** (Recency, Frequency, Monetary) เพื่อหา High-Value / Rising / At-Risk | • Segment Matrix / RFM Bubble Chart<br>• Bar Chart ยอดขาย & กำไรแยกตาม `member_tier` และกลุ่มอายุ<br>• ตาราง Top Segments พร้อมข้อเสนอแนะแคมเปญ |

---

## 5. เช็กลิสต์ภารกิจที่ต้องส่ง (ภายใน 16.30 น.)

### ภารกิจหลัก (5 รายการ)
1. **เตรียมข้อมูล (Data Preparation):**
   - [ ] ตรวจความครบถ้วน ชนิดข้อมูล หน่วย ค่าซ้ำ และความสัมพันธ์ข้ามตาราง
   - [ ] ทำความสะอาด จัดการค่าว่างและค่าผิดปกติ (รวมปี พ.ศ. และ Non-Member)
   - [ ] **รายงาน Before–After** (จำนวนแถว/ปัญหาที่พบก่อนแก้ และผลลัพธ์หลังแก้)
   - [ ] **Data Dictionary** ครบทุกตารางและคอลัมน์ที่สร้างเพิ่ม
   - [ ] **ขั้นตอนที่ทำซ้ำได้ (Reproducible Pipeline)** เช่น สคริปต์ Python / Notebook ที่รันซ้ำได้ทันที
2. **สำรวจข้อมูล (EDA):**
   - [ ] สถิติเชิงพรรณนา (Mean, Median, SD, Min, Max, IQR)
   - [ ] การกระจาย (Distribution), แนวโน้มตามเวลา (Time Trend), ความสัมพันธ์ระหว่างตัวแปร (Correlation)
   - [ ] การเปรียบเทียบข้ามกลุ่ม (สาขา / ช่องทาง / หมวดสินค้า / กลุ่มลูกค้า)
   - [ ] สรุป **Insight 3–5 ข้อ** พร้อม **ตัวเลขอ้างอิง** และ **ข้อจำกัดของข้อมูล**
3. **เว็บไซต์นำเสนอข้อมูลออนไลน์ (Online Web Dashboard):**
   - [ ] หน้าแรกเป็น **ภาพรวม KPI** แล้วสามารถ **เจาะลึก (Drill-down)** ได้
   - [ ] มี **ตัวกรอง (Filter)** (ช่วงวันที่, สาขา, ช่องทาง, หมวดสินค้า, กลุ่มลูกค้า)
   - [ ] มี **ค้นหา (Search)** และ **ส่งออกข้อมูล (Export CSV/Excel)**
   - [ ] รองรับ **UI States ครบ:** กำลังโหลด (`Loading`), ไม่มีข้อมูล (`Empty`), เกิดข้อผิดพลาด (`Error`)
   - [ ] Deploy ออนไลน์พร้อม **URL**, **บัญชีทดสอบ (Test Account)** และ **Quick Guide** ให้กรรมการ
4. **อินโฟกราฟิกคู่มือการใช้งาน (1 หน้า):**
   - [ ] สรุปวิธีเข้าใช้งาน ตัวกรอง การเจาะลึก การส่งออก และบัญชีทดสอบ ใน 1 หน้าอ่านง่าย
5. **สไลด์นำเสนอ 10 นาที:**
   - [ ] โครงสร้างชัดเจน: **ปัญหา $\rightarrow$ วิธีทำ $\rightarrow$ ข้อค้นพบ $\rightarrow$ ข้อเสนอแนะ (งบปี 2568)**

### ภารกิจเพิ่ม (ระดับชาติ)
- [ ] **รายงานตรวจสอบคุณภาพข้อมูล 4 มิติ:** `Completeness`, `Accuracy`, `Consistency`, `Timeliness` พร้อม **ตัวเลขสถิติจริง**
- [ ] **ข้อเสนอแนะต่อฝ่ายไอที:** แนวทางป้องกันปัญหาซ้ำที่ต้นทาง (เช่น บังคับ Input validation ปี ค.ศ., ใช้ Master Data เดียวกันทั้ง 3 POS, Primary/Foreign Key constraints, Automated ETL checks)

---

## 6. แนวทางเทคโนโลยีที่แนะนำ (Tech Stack)

1. **Data Cleaning & EDA:** **Python (`pandas`, `numpy`, `matplotlib`/`seaborn`, Jupyter Notebook)**
   - เขียนสคริปต์ทำความสะอาดข้อมูลให้รันซ้ำได้ (`clean_data.py` หรือ `01_data_cleaning.ipynb`) และบันทึก log สรุป Before–After อัตโนมัติเป็นตัวเลขสำหรับรายงาน 4 มิติ
   - ส่งออกข้อมูลที่สะอาดแล้วเป็นไฟล์ CSV/Parquet/JSON สำหรับให้เว็บแดชบอร์ดนำไปแสดงผลได้ทันทีโดยไม่หน่วง
2. **เว็บไซต์แดชบอร์ดออนไลน์:** **Next.js (React) + Recharts/Tailwind CSS** หรือ **Streamlit**
   - **Next.js / React:** เหมาะกับ UI ที่สวยงาม คุม Loading / Empty / Error states ได้ละเอียด ทำระบบ Login (Test Account) และ Drill-down/Export CSV ได้คล่องตัว Deploy ง่ายบน Vercel
   - **Streamlit:** ทางเลือกสำรองหากต้องการขึ้นระบบเร็วด้วย Python ล้วน (มี `st.spinner`, empty state, `st.download_button` ในตัว และ Deploy บน Streamlit Community Cloud)

---

## 7. แผนแบ่งงานทีม 2 คน (08.00–16.30 น.)

| ช่วงเวลา | คนที่ 1: Data & Analytics Lead | คนที่ 2: Web Dashboard & Presentation Lead |
| :--- | :--- | :--- |
| **08.00–09.30** (1.5 ชม.) | ตรวจโครงสร้าง CSV ทั้ง 5 ไฟล์, หา Anomaly (พ.ศ., ค่าซ้ำ, FK ขาด, Cutoff), เขียนสคริปต์ Clean & คำนวณ Before–After + 4 มิติ | วางโครงสร้างเว็บ Dashboard, ตั้งค่าโปรเจกต์/Auth (Test Account), ออกแบบ Layout KPI Overview + Filter + Loading/Empty/Error States |
| **09.30–11.30** (2.0 ชม.) | ทำ Data Dictionary, รัน EDA ตอบคำถามผู้บริหาร 5 ข้อ, สรุปตัวเลข Insights 3–5 ข้อและข้อจำกัดข้อมูล | เชื่อมข้อมูลที่ Clean แล้วเข้า Dashboard, สร้างกราฟหลัก + Drill-down + Search + Export CSV |
| **11.30–13.30** (2.0 ชม.) | ตรวจทานตัวเลข Insights กับ Dashboard ให้ตรงกัน 100%, จัดทำรายงาน Data Quality 4 มิติ + ข้อเสนอแนะฝ่ายไอที | Deploy เว็บออนไลน์, ทดสอบ UI States (`Loading`/`Empty`/`Error`) และทดสอบบัญชีกรรมการจริง |
| **13.30–15.30** (2.0 ชม.) | ช่วยทำสไลด์นำเสนอ 10 นาที (ปัญหา $\rightarrow$ วิธีทำ $\rightarrow$ ข้อค้นพบ $\rightarrow$ ข้อเสนอแนะงบ 2568) | ทำ **อินโฟกราฟิกคู่มือการใช้งาน 1 หน้า** + Quick Guide บนเว็บ/เอกสารส่งกรรมการ |
| **15.30–16.30** (1.0 ชม.) | ตรวจเช็กลิสต์ส่งงานครบทุกข้อ + ซ้อมพูด 10 นาทีร่วมกัน + ส่งงานก่อน 16.30 น. | ทดสอบ URL/บัญชีทดสอบรอบสุดท้าย + ตรวจไฟล์ส่ง (สไลด์, อินโฟกราฟิก, รายงาน, โค้ด) |
