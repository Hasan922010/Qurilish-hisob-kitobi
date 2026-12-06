# Ko'p Qavatli Uylar Qurilish Tashkiloti Uchun Real-Time Hisob-Kitob va Moliyaviy Nazorat Tizimi (TZ + Antigravity Master Prompt)

Ushbu hujjat ko'p qavatli turar-joy majmualarini quruvchi tashkilotning barcha loyihalari (obyektlari) bo'yicha materiallar kirimi-chiqimi, obyektlararo ko'chirish, ombor qoldig'i, yetkazib beruvchilar bilan hisob-kitob, kunlik va umumiy xarajatlar, tushumlar (pul yig'ishtirish) hamda rahbariyat uchun real vaqt rejimida ishlovchi yagona nazorat tizimini noldan oxirigacha qurish uchun to'liq texnik topshiriq va **Antigravity** uchun tayyor master-promptni o'z ichiga oladi.

## 1-QISM. ANTIGRAVITY UCHUN TO'LIQ MASTER PROMPT

Quyidagi matnni to'g'ridan-to'g'ri **Antigravity** (AI dasturlash muhiti) ga nusxalab bering yoki ushbu `.md` faylni loyiha ildiziga (`PROJECT_PROMPT.md`) joylashtirib, *"Ushbu fayldagi texnik topshiriq va bosqichlar asosida loyihani noldan oxirigacha to'liq qurib ber"* deb buyruq bering.

```markdown
Sen tajribali Senior Full-Stack Architect va Python/Django + React/TypeScript dasturchisan.
Vazifa: Ko'p qavatli uylar quradigan tashkilot uchun real vaqt rejimida ishlovchi to'liq hisob-kitob, ombor va moliyaviy nazorat tizimini ("QurilishERP" / "BinoHisob") noldan oxirigacha (backend, frontend, real-time WebSocket, Docker, testlar va seed data bilan) qurib berish.

### 1. TEXNOLOGIK STEK (QAT'IY TALABLAR)
- **Backend:** Python 3.11+, Django 5.x, Django REST Framework (DRF), SimpleJWT (access + refresh token), `django-filter`, `drf-spectacular` (Swagger/OpenAPI).
- **Real-Time:** Django Channels 4.x + `channels-redis` + Redis (ASGI server: `daphne` yoki `uvicorn`).
- **Ma'lumotlar bazasi va Backup:** PostgreSQL 15+ (to'liq `docker-compose.yml` bilan, kunlik avtomatik `pg_dump` zaxira nusxa olish servisi bilan).
- **Frontend:** React 18+ + TypeScript (qat'iy `strict: true`), Vite, Tailwind CSS, `lucide-react`, `recharts` (grafik va diagrammalar uchun), `zustand` (auth va real-time state uchun), `@tanstack/react-query` (API caching va invalidation), `axios` (JWT interceptor bilan).
- **Eksport:** Excel (`.xlsx` — `openpyxl` backendda) va PDF hisobotlar.
- **Til va Valyuta:** Kod, DB jadvallari, API endpointlar va o'zgaruvchilar ingliz tilida; foydalanuvchi interfeysi (UI), tugmalar, jadvallar, xabarlar va hisobotlar **100% o'zbek tilida (lotin alifbosida)**. Asosiy hisob-kitob valyutasi: **UZS (so'm)**, qo'shimcha **USD ($)** va kurs konvertatsiyasi bilan.

### 2. LOYIHA TUZILISHI (MONOREPO)
Loyihani quyidagi tartibda yarat:
- `/backend` — Django + DRF + Channels loyihasi (`config/`, `apps/users/`, `apps/projects/`, `apps/warehouse/`, `apps/finance/`, `apps/reports/`, `apps/realtime/`)
- `/frontend` — React + TypeScript + Vite ilovasi (`src/api/`, `src/store/`, `src/hooks/`, `src/components/`, `src/pages/`, `src/types/`)
- `docker-compose.yml` — `db` (Postgres), `db_backup` (kunlik avtomatik `pg_dump` -> `/backups` papkasiga siqilgan `.sql.gz` saqlaydi, oxirgi 30 kunni ushlab turadi), `redis` (Redis 7), `backend` (Daphne ASGI), `frontend` (Vite dev / Nginx)
- `README.md` — ishga tushirish, `.env.example`, demo login/parollar.

### 3. FOYDALANUVCHI ROLLARI VA RUXSATLAR (RBAC)
Tizimda quyidagi aniq rollar jamlanmasi bo'lishi shart:
1. **`SUPERADMIN`** — Tizim egasi/administratori: foydalanuvchilar yaratish, rollar biriktirish, loyihalar (obyektlar) ochish/yopish, barcha ma'lumotlarni ko'rish va tizim sozlamalari.
2. **`OPERATOR` (Kirim-chiqim kirituvchi)** — Ma'lumotlarni kirituvchi yagona mas'ul xodim (yoki tayinlangan operatorlar):
   - Loyihalarga mahsulot (material) kirimi qilish (miqdor, o'lchov birligi — kub, tonna, dona/razmer, moshin/dona, xalta, narx, valyuta, yetkazib beruvchi, hujjat raqami).
   - Loyihalardan mahsulot sarfi (chiqimi) va bir obyektdan ikkinchi obyektga material ko'chirish (`MaterialTransfer`) qilish.
   - Yetkazib beruvchilarga to'lov qilish (Naqd pul yoki Shotdan o'tkazilgan pul / perechisleniye).
   - Ishchilar haqi (berilgan pullar va qarz), kunlik va qo'shimcha xarajatlarni kiritish.
   - Pul yig'ishtirish (kirimlar: xaridorlardan kvartira to'lovi, investor ulushi, kassa/shot tushumi) kiritish.
   - **Xatoni bekor qilish (Revert):** Operator yozuvni bazadan jismonan o'chira olmaydi (`DELETE` taqiqlangan). Xato kiritilgan yozuvni faqat `POST .../cancel/` endpointi orqali `cancel_reason` (sabab) yozib bekor qiladi (`is_cancelled=True`), bunda ombor qoldig'i va moliyaviy balans avtomatik orqaga qaytadi.
3. **`DIRECTOR` (Boshliq / Rahbar / Ta'sischi)** — Barcha loyihalarni bittada ko'ruvchi oliy nazorat roli:
   - **Asosiy Panel (Joriy ko'rsatkichlar va umumiy statistika):** Barcha qurilish obyektlari bo'yicha yoki tanlangan bitta obyekt kesimida har bir material (Beton, Temir, Plita, G'isht, Sement, Qum, Taxta, Apalafka, Qo'shimcha, Qurilish mahsulotlari) va Ishchilar haqi bo'yicha hajm + Berilgan pullar + Qarz hamda Naqd / Shotdan o'tkazilgan / Umumiy summani bitta ekranda ko'rish.
   - Real-time jonli lenta (Live Feed): Operator hozirgina nima kiritganini yoki bekor qilganini soniyalar ichida ko'rish.
   - Faqat ko'rish va nazorat qilish huquqi (kirim-chiqim raqamlarini qo'lda o'zgartira olmaydi — moliyaviy shaffoflik uchun).
4. **`ACCOUNTANT` (Bosh hisobchi / Moliyaviy nazoratchi)** — Barcha moliyaviy hisob-kitoblarni ko'rish, solishtirish aktlari, Excel/PDF hisobotlarni yuklab olish, kunlik xarajatlarni tekshirish.
5. **`PROJECT_MANAGER` (Obyekt boshlig'i / Prorab)** — Faqat o'ziga biriktirilgan loyihalar (obyektlar) bo'yicha ombor qoldig'i, kunlik xarajatlar va materiallar sarfini ko'ra oladi.

### 4. MA'LUMOTLAR BAZASI MODELLARI (BACKEND)
Har bir modelda `created_at`, `updated_at`, `created_by`, `is_cancelled` (Boolean, default=False), `cancelled_at`, `cancelled_by`, `cancel_reason` va moliyaviy aniqlik uchun `DecimalField(max_digits=18, decimal_places=2)` ishlatilsin.
Valyuta qo'llab-quvvatlanadigan barcha moliyaviy modellarda: `currency` (`UZS` | `USD`, default=`UZS`), `exchange_rate` (default=`1.00`), `amount_uzs` (avtomatik `amount * exchange_rate` hisoblanadigan maydon) bo'lsin.

1. **`User` (`apps/users`)**: `role` (`SUPERADMIN`, `DIRECTOR`, `ACCOUNTANT`, `PROJECT_MANAGER`, `OPERATOR`), `phone`, `full_name`, `assigned_projects` (M2M).
2. **`ConstructionProject` (`apps/projects`)**: `name`, `code`, `address`, `floors_count`, `blocks_count`, `start_date`, `planned_end_date`, `budget_limit`, `status` (`PLANNING`, `ACTIVE`, `PAUSED`, `COMPLETED`).
3. **`Supplier` (`apps/warehouse`)**: `name`, `phone`, `inn`, `contact_person`, `notes`.
4. **`MaterialCategory` va `Material` (`apps/warehouse`)**:
   - Asosiy tizim kategoriyalari (Asosiy Panel kartalari bilan 1-ga-1 bog'langan):
     1. `BETON` — **Beton** (o'lchov birligi: `kub` / m³)
     2. `TEMIR` — **Temir / Armatura** (o'lchov birligi: `tonna`)
     3. `PLITA` — **Plita** (o'lchov birligi: `dona` + qo'shimcha `size_spec` razmeri, masalan `600x120`)
     4. `GISHT` — **G'isht** (o'lchov birligi: `dona` + `truck_count` moshin soni)
     5. `SEMENT` — **Sement** (o'lchov birligi: `tonna` + `bag_count` xalta soni)
     6. `QUM` — **Qum** (o'lchov birligi: `moshin` / `kub`)
     7. `TAXTA` — **Taxta** (o'lchov birligi: `dona` / `m³`)
     8. `APALAFKA` — **Apalafka (Opalubka)** (o'lchov birligi: `soni` / `komplekt`)
     9. `QOSHIMCHA_MAT` — **Qo'shimcha materiallar** (moslashuvchan kategoriya)
     10. `QURILISH_MAX` — **Qurilish mahsulotlari** (umumiy mayda qurilish mollari: mix, sim, kafel, bo'yoq va h.k.)
   - Har bir materialda `min_stock_alert` (minimal qoldiq chegarasi) bo'lsin.
5. **`MaterialIncome` (`apps/warehouse`)** — Loyihaga olib kelingan mahsulotlar:
   - `project` (FK), `material` (FK), `supplier` (FK), `quantity` (Decimal), `secondary_quantity` (ixtiyoriy: xalta soni yoki moshin soni), `size_spec` (plita razmeri), `unit_price` (Decimal), `currency`, `exchange_rate`, `total_price_uzs`, `paid_amount_uzs` (kirim paytida to'langan qismi), `payment_method` (`CASH` - Naqd, `BANK_TRANSFER` - Shotdan o'tkazilgan), `invoice_number`, `date`, `notes`, `created_by`.
   - Qoidasi: Saqlanganda `ProjectStock` avtomatik oshadi (`atomic` tranzaksiya ichida). Agar `paid_amount_uzs > 0` bo'lsa, avtomatik `SupplierPayment` yozuvi yaratiladi (`material_income` va `category_code` bilan bog'langan holda).
6. **`MaterialExpense` (`apps/warehouse`)** — Loyihada ishlatilgan/sarflangan mahsulotlar:
   - `project` (FK), `material` (FK), `quantity` (Decimal), `unit_cost_snapshot`, `total_cost_uzs`, `block_or_floor`, `date`, `notes`, `created_by`.
   - Qoidasi: Omborda yetarli qoldiq bo'lmasa `ValidationError` qaytarsin. Saqlanganda `ProjectStock` avtomatik kamayadi.
7. **`MaterialTransfer` (`apps/warehouse`)** — Bir obyektdan boshqa obyektga material ko'chirish:
   - `from_project` (FK), `to_project` (FK), `material` (FK), `quantity` (Decimal), `unit_cost_snapshot`, `date`, `notes`, `created_by`.
   - Qoidasi: `from_project` omborida yetarli qoldiq bo'lmasa xato qaytarsin. `atomic` tranzaksiya ichida `from_project` omboridan kamaytirib, `to_project` omboriga qo'shsin.
8. **`ProjectStock` (`apps/warehouse`)** — Har bir loyiha kesimidagi joriy mahsulot qoldig'i:
   - `project` (FK), `material` (FK), `quantity_remaining`, `secondary_remaining`, `average_unit_price_uzs`, `total_value_uzs`. `unique_together = ('project', 'material')`.
9. **`SupplierPayment` (`apps/finance`)** — Yetkazib beruvchilarga to'lovlar:
   - `project` (FK), `supplier` (FK), `material_income` (ixtiyoriy FK), `category` (FK `MaterialCategory` — **majburiy**, shunda qaysi material kartasidagi qarz kamayishi aniq bo'ladi!), `amount`, `currency`, `exchange_rate`, `amount_uzs`, `payment_method` (`CASH` - Naqd pul, `BANK_TRANSFER` - Shotdan o'tkazilgan pul), `date`, `notes`, `created_by`.
   - Qoidasi: Agar `material_income` ko'rsatilmagan bo'lsa, to'lov shu loyiha + yetkazib beruvchi + kategoriya bo'yicha to'lanmagan nakladnoylarga FIFO tartibida bog'lanadi yoki umumiy kategoriya qarzidan chegiriladi.
10. **`WorkerPayroll` (`apps/finance`)** — **Ishchilar haqi** (alohida hisob-kitob):
    - `project` (FK), `worker_or_brigade_name`, `work_description`, `accrued_amount_uzs` (hisoblangan haq), `paid_amount_uzs` (berilgan pul), `currency`, `exchange_rate`, `payment_method` (`CASH`, `BANK_TRANSFER`), `date`, `notes`, `created_by`.
    - Qarz = `SUM(accrued_amount_uzs) - SUM(paid_amount_uzs)` (faqat `is_cancelled=False` yozuvlar).
11. **`ProjectExpense` (`apps/finance`)** — **Qo'shimcha xarajatlar** va **Kunlik xarajatlar**:
    - `project` (FK), `category` (`EXTRA` - Qo'shimcha xarajatlar, `MACHINERY` - Texnika, `LOGISTICS` - Transport, `UTILITIES` - Kommunal, `OTHER` - Boshqa), `title`, `amount`, `currency`, `exchange_rate`, `amount_uzs`, `payment_method` (`CASH`, `BANK_TRANSFER`), `date`, `notes`, `created_by`.
12. **`ProjectRevenue` (`apps/finance`)** — Loyiha uchun pul yig'ishtirish (kirimlar):
    - `project` (FK), `source_type` (`APARTMENT_SALE`, `INVESTOR`, `LOAN`, `OTHER`), `payer_name`, `apartment_info`, `amount`, `currency`, `exchange_rate`, `amount_uzs`, `payment_method` (`CASH`, `BANK_TRANSFER`), `date`, `notes`, `created_by`.
13. **`AuditLog` (`apps/realtime`)**: `user`, `action` (`CREATE`, `CANCEL`, `TRANSFER`), `model_name`, `object_id`, `summary`, `timestamp`.

### 5. ASOSIY BIZNES MANTIQLAR, REVERT VA HISOB-KITOB FORMULALARI
Barcha agregatsiyalar faqat **`is_cancelled=False`** bo'lgan yozuvlar ustida bajarilsin:

1. **Har bir material kartasi uchun (Beton, Temir, Plita, G'isht, Sement, Qum, Taxta, Apalafka, Qo'shimcha, Qurilish mahsulotlari):**
   - **Jami miqdor** (olib kelingan + ko'chirib kelingan) va **Omborda qolgan qoldiq** (`quantity_remaining`).
   - **Berilgan pullar:** Shu kategoriyadagi `SUM(SupplierPayment.amount_uzs)`.
   - **Qarz:** Shu kategoriyadagi `SUM(MaterialIncome.total_price_uzs) - SUM(SupplierPayment.amount_uzs)`.
2. **Ishchilar haqi kartasi uchun:** Hisoblangan haq, **Berilgan pullar**, **Qarz**.
3. **Qo'shimcha xarajatlar kartasi uchun:** `SUM(ProjectExpense.amount_uzs)`.
4. **Moliyaviy yakuniy 3 ta karta (pastki o'ng — ham Chiqim, ham Kassa Qoldig'i aniq ajratilgan holda):**
   - **Naqd puli:**
     - *Naqd xarajat (chiqim):* `CASH` usulidagi `SupplierPayment + WorkerPayroll(paid) + ProjectExpense`.
     - *Naqd qoldiq (kassa):* `CASH` usulidagi `ProjectRevenue` minus *Naqd xarajat*.
   - **Shotdan o'tkazilgan pul:**
     - *Shotdan xarajat (chiqim):* `BANK_TRANSFER` usulidagi `SupplierPayment + WorkerPayroll(paid) + ProjectExpense`.
     - *Shot qoldig'i (bank):* `BANK_TRANSFER` usulidagi `ProjectRevenue` minus *Shotdan xarajat*.
   - **Opshiy summa (Shot + Naqd jami):**
     - *Jami xarajat:* `Naqd xarajat + Shotdan xarajat`.
     - *Jami yig'ishtirilgan pul:* `SUM(ProjectRevenue.amount_uzs)`.
     - *Umumiy sof qoldiq:* `Jami yig'ishtirilgan pul - Jami xarajat`.
5. **Kunlik xarajat:** Tanlangan sana (default: bugun) bo'yicha barcha chiqimlar (`SupplierPayment + WorkerPayroll(paid) + ProjectExpense`).
6. **Xavfsiz Bekor Qilish (Revert) qoidasi:**
   - `MaterialIncome` bekor qilinsa: agar `ProjectStock.quantity_remaining < income.quantity` bo'lsa (ya'ni bu material allaqachon ishlatib yuborilgan bo'lsa), bekor qilishga ruxsat berilmasin (`ValidationError`). Aks holda `ProjectStock` kamaytirilsin va unga bog'liq avtomatik `SupplierPayment` ham `is_cancelled=True` qilinsin.
   - `MaterialExpense` yoki `MaterialTransfer` bekor qilinsa: `ProjectStock` qoldig'i teskari tartibda tiklansin.

### 6. REAL-TIME REDIS CHANNELS ARXITEKTURASI
- Django Channels WebSocket endpoint: `ws/dashboard/` (va `ws/projects/<project_id>/`).
- JWT token query param (`?token=<access_token>`) orqali WebSocket autentifikatsiya middleware yozilsin.
- Har safar kirim, sarf, transfer, to'lov, ishchi haqi, xarajat, pul yig'imi yoki bekor qilish (`cancel`) bajarilganda (`transaction.on_commit` ichida) Redis channel layer (`group_send`) ga xabar yuborilsin:
  - `event_type`: `DASHBOARD_UPDATE` | `NEW_TRANSACTION` | `CANCELLED_TRANSACTION` | `LOW_STOCK_ALERT`
  - `project_id`, `updated_cards` (Asosiy Paneldagi barcha 16 ta karta ma'lumotlari), `feed_item`.
- Frontendda custom `useRealtimeDashboard()` hooki ulansin: yangi event kelganda React Query cache invalidate bo'lsin, ekranda jonli indikator (`● Jonli`) va Toast bildirishnoma ko'rinsin.

### 7. FRONTEND DIZAYN VA SAHIFALAR TUZILISHI (EXCEL USLUBIDAGI SODDA INTERFEYS + WIREFRAME)
Frontend dizayni **Microsoft Excel / Google Sheets** ruhida — **maksimal sodda, oq fonli, aniq katakchali (borderli), ortiqcha bezaklarsiz va o'qishga oson** ko'rinishda qurilsin:

0. **Umumiy Vizual Uslub (Excel-style UI):**
   - **Ranglar palitrasi:** Asosiy fon oq (`#FFFFFF`), katak/jadval chegaralari `1px solid #D1D5DB`, jadval sarlavhalari och kulrang (`#F3F4F6`), zebra-qatorlar (`#F9FAFB`), Excel yashil aksenti (`#107C41` — faol menyu, "Saqlash" va "Excelga yuklash" tugmalari uchun), qarzlar uchun to'q qizil (`#B91C1C`), berilgan/kirim pullar uchun to'q yashil (`#15803D`).
   - **Raqamlar:** Barcha pul va miqdor ustunlari o'ngga tekislangan (`text-right`) va `tabular-nums` shriftida bo'lsin (masalan: `25 000 000.00`).
   - **Ortiqcha bezak yo'q:** Katta soyalar, gradientlar, murakkab animatsiyalar ishlatilmasin; ma'lumotlar zich va bitta qarashda ko'rinadigan bo'lsin.

1. **Chap Yon Menyu (Sidebar — `Asosiy panel`):**
   - Yuqorida loyiha tanlash filtri (Dropdown: *"Barcha loyihalar (Jamlanma)"* yoki aniq bitta ko'p qavatli uy loyihasi).
   - Excel varaqlari (Sheet tabs) kabi oddiy, aniq chegara chiziqli ro'yxat:
     1. `Asosiy panel` (Umumiy 4x4 grid ko'rinish)
     2. `Biton` (Beton kirimi, sarfi, qoldig'i va qarzlari)
     3. `Temir` (Temir/Armatura bo'limi)
     4. `Plita` (Plita donasi, razmerlari va hisob-kitobi)
     5. `G'isht` (G'isht moshini, donasi va hisob-kitobi)
     6. `Sment` (Sement tonna, xaltasi va hisob-kitobi)
     7. `Qum` (Qum moshin soni va hisob-kitobi)
     8. `Taxta` (Taxta soni va hisob-kitobi)
     9. `Apalafka` (Opalubka soni va hisob-kitobi)
     10. `Qo'shimcha` (Qo'shimcha materiallar va xarajatlar)
     11. `Qurilish mahsulotlari` (Umumiy qurilish mollari)
     12. `Oylik grafik` (Oylik kirim-chiqim, xarajatlar va tushumlar grafiklari)
     13. `Kunlik xarajat` (Kunlik xarajatlar jadvali va filtr)
   - Pastki qismida Operator uchun `Kirim-chiqim kiritish` va `Obyektlararo ko'chirish` tugmalari, Superadmin uchun `Foydalanuvchilar / Loyihalar`, va `Hisobotlar (Excel/PDF)` bo'limlari.

2. **Asosiy Panel (`/`) — "Asosiy Panel. Joriy ko'rsatkichlar va umumiy statistika":**
   - Yuqori qismida loyiha tanlagich, real-time "Jonli" status belgisi va tezkor "Yig'ishtirilgan pul / Kassa qoldig'i" satri.
   - Asosiy markaziy qism **4 ustunli (4x4) Excel-katak Grid tizimi** ko'rinishida qurilsin (to'g'ri burchakli `1px` kataklar, tepasida material nomi va miqdori, pastida ikkiga bo'lingan **`Berilgan pullar` | `Qarz`** katakchalari, bosilganda o'sha bo'lim jadvaliga o'tadi):
     - **1-qator:**
       1. **Beton kubi** (miqdori m³ + qoldiq) → `Berilgan pullar` | `Qarz`
       2. **Temir tonnasi** (miqdori tonna + qoldiq) → `Berilgan pullar` | `Qarz`
       3. **Plita donasi va razmeri** (dona va o'lchamlar) → `Berilgan pullar` | `Qarz`
       4. **G'isht moshini va donasi** (moshin va dona soni) → `Berilgan pullar` | `Qarz`
     - **2-qator:**
       1. **Sement tonna va xaltasi** (tonna va xalta) → `Berilgan pullar` | `Qarz`
       2. **Qum moshin soni** (moshin soni) → `Berilgan pullar` | `Qarz`
       3. **Taxta soni** (dona / m³) → `Berilgan pullar` | `Qarz`
       4. **Apalafka soni** (soni / komplekt) → `Berilgan pullar` | `Qarz`
     - **3-qator:**
       1. **Qo'shimcha xarajatlar** → (Yagona umumiy xarajat summasi bloki)
       2. **Qo'shimcha (1)** → `Berilgan pullar` | `Qarz`
       3. **Qo'shimcha (2)** → `Berilgan pullar` | `Qarz`
       4. **Qurilish mahsulotlari** → `Berilgan pullar` | `Qarz`
     - **4-qator (Moliyaviy yakun va Ishchilar):**
       1. **Ishchilar haqi** → `Berilgan pullar` | `Qarz`
       2. **Opshiy summa (Shot + Naqd jami)** — *Jami xarajat*, *Jami yig'ilgan pul* va *Umumiy sof qoldiq*
       3. **Naqd puli** — *Naqd xarajat* va *Naqd kassa qoldig'i*
       4. **Shotdan o'tkazilgan pul** — *Shotdan xarajat* va *Shot qoldig'i*
   - Pastki qismda: **Loyihalar solishtirma Excel-jadvali** va ixcham **Real-time Jonli Lenta (Live Feed)**.

3. **Har bir Material / Kategoriya Ichki Sahifasi (`/materials/:code`) — Excel Jadval Ko'rinishida:**
   - Chap menyudan `Biton`, `Temir`, `Plita` va h.k. bosilganda ochiladi.
   - Yuqorida Excel toolbar uslubidagi filtr paneli: Sana oralig'i, Loyiha, Yetkazib beruvchi, Qidiruv, `+ Yangi kirim` (Operator uchun), `Excelga yuklash (.xlsx)`.
   - Yuqorida 4 ta ixcham qator/katak: *Olib kelingan miqdor*, *Sarflangan/Ko'chirilgan miqdor*, *Omborda qolgan qoldiq*, *Berilgan pullar va Qarz*.
   - **Asosiy Jadval (Excel Grid):** `1px` katakchali, ixcham qator balandligi (`py-1.5 px-2.5`), ustunlar: `№`, `Sana`, `Loyiha`, `Yetkazib beruvchi`, `Miqdor (va razmer/moshin/xalta)`, `Narx (UZS/USD)`, `Jami summa`, `To'langan (Naqd/Shot)`, `Qarz`, `Holati`, `Kiritgan xodim`.
   - Jadvalning eng pastida doimiy qotirilgan **`JAMI:` (Excel SUM qatori)** — barcha miqdorlar, summalar, to'lovlar va qarzlar yig'indisini avtomatik ko'rsatib turadi.

4. **Oylik Grafik (`/monthly-charts`) va Kunlik Xarajat (`/daily-expenses`):**
   - `Oylik grafik`: Recharts yordamida soddalashtirilgan oylik Kirim vs Xarajat (Naqd/Shot) grafiklari va pastida oylar kesimidagi Excel jamlanma jadvali.
   - `Kunlik xarajat`: Sana tanlagich bilan kunlik xarajatlarning Excel-jadvali va pastida **`KUNLIK JAMI:`** qatori.

5. **Operator Ish Stoli (`/operator-desk`) va Offline Draft Saqlash:**
   - Sodda, jadvalga o'xshash tezkor kiritish shakli (Tablar: `Mahsulot kirimi`, `Mahsulot sarfi`, `Obyektlararo ko'chirish`, `To'lov (Naqd/Shot)`, `Ishchilar haqi / Xarajat`, `Pul yig'imi`) — Enter/Tab bilan tez to'ldirishga qulay.
   - **Internet uzilishidan himoya (`localStorage` Auto-Save):** Operator forma to'ldirayotganda internet uzilib qolsa yoki sahifa tasodifan yopilsa, kiritilgan ma'lumotlar avtomatik `localStorage` ga qoralama (draft) sifatida saqlansin va qayta kirganda *"Tugallanmagan qoralama tiklandi"* xabari bilan tiklansin; muvaffaqiyatli saqlangandan so'ng qoralama tozalansin.

### 8. ISHNI BAJARISH TARTIBI
1. Backend strukturasi, `settings.py` (DRF, Channels, Redis, CORS, SimpleJWT), `docker-compose.yml` (PostgreSQL, Redis, Daphne, Frontend hamda kunlik `db_backup` servisi bilan) va `.env.example` ni yarat.
2. Barcha modellarni va migratsiyalarni yoz (`atomic` tranzaksiyalar va `is_cancelled` revert mantig'i bilan).
3. Servis qatlami (`services.py`) — Asosiy Panelning barcha 16 ta kartasi uchun aniq agregatsiyalar, valyuta konvertatsiyasi, `MaterialTransfer` va `ProjectStock` yangilanishi shu yerda bo'lsin.
4. API ViewSetlar, Serializerlar, RBAC Permission klasslari va Swagger hujjatini yoz.
5. Redis Channels Consumer, WebSocket routing va JWT middleware ni yoz.
6. Management command (`seed_data.py`) yoz — 3 ta real ko'p qavatli uy loyihasi, chizmadagi barcha 10 ta material turi, ishchilar haqi, obyektlararo transferlar, 30 kunlik kirim-chiqimlar (UZS/USD, Naqd va Shotdan o'tkazilgan) va barcha rollardagi test foydalanuvchilarni yaratsin.
7. Frontendni (`React + TypeScript + Vite + Tailwind`) yuqoridagi Excel-uslubidagi sodda dizayn (4x4 katakchali grid + chap menyu + `JAMI` qatorli jadvallar + `localStorage` draft auto-save) asosida barcha sahifa, komponent, API client va `useRealtimeDashboard` WebSocket hooki bilan to'liq qur.
8. Backend testlarni (`atomic` rollback, revert xavfsizligi, transfer, RBAC) yoz va tekshir.
```

## 2-QISM. CHIZMA ASOSIDAGI FRONTEND VA ARXITEKTURA TAFSILOTLARI

### Asosiy Panel (4x4 Grid) Vizual Tuzilishi

| Qator | 1-ustun | 2-ustun | 3-ustun | 4-ustun |
| :--- | :--- | :--- | :--- | :--- |
| **1-qator** | **Beton kubi** (`Berilgan pullar` \| `Qarz`) | **Temir tonnasi** (`Berilgan pullar` \| `Qarz`) | **Plita donasi va razmeri** (`Berilgan pullar` \| `Qarz`) | **G'isht moshini va donasi** (`Berilgan pullar` \| `Qarz`) |
| **2-qator** | **Sement tonna va xaltasi** (`Berilgan pullar` \| `Qarz`) | **Qum moshin soni** (`Berilgan pullar` \| `Qarz`) | **Taxta soni** (`Berilgan pullar` \| `Qarz`) | **Apalafka soni** (`Berilgan pullar` \| `Qarz`) |
| **3-qator** | **Qo'shimcha xarajatlar** (Umumiy summa bloki) | **Qo'shimcha** (`Berilgan pullar` \| `Qarz`) | **Qo'shimcha** (`Berilgan pullar` \| `Qarz`) | **Qurilish mahsulotlari** (`Berilgan pullar` \| `Qarz`) |
| **4-qator** | **Ishchilar haqi** (`Berilgan pullar` \| `Qarz`) | **Opshiy summa** (Jami xarajat / Yig'ilgan / Qoldiq) | **Naqd puli** (Naqd chiqim / Naqd qoldiq) | **Shotdan o'tkazilgan pul** (Shot chiqim / Shot qoldiq) |

### Rollar Jamlanmasi (Ruxsatlar Matritsasi)

| Funksiya / Modul | Superadmin | Operator (Kirituvchi) | Boshliqlar (Direktor) | Bosh Hisobchi | Prorab (Obyekt rahbari) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Asosiy Panel (4x4 Jamlanma) | To'liq | Cheklangan (faqat o'z kiritganlari) | To'liq (Real-time) | To'liq | Faqat o'z loyihalari |
| Mahsulot kirimi, sarfi va transferi | Ha | Ha | Yo'q (Faqat ko'rish) | Yo'q (Faqat ko'rish) | So'rov / Ko'rish |
| Ishchilar haqi va kunlik xarajat kiritish | Ha | Ha | Yo'q (Faqat ko'rish) | Yo'q | Yo'q |
| Pul yig'imi (Kirim: Naqd / Shot) kiritish | Ha | Ha | Yo'q | Yo'q | Yo'q |
| Xato yozuvni bekor qilish (Revert) | Ha | Ha (sabab bilan) | Yo'q | Yo'q | Yo'q |
| Excel / PDF hisobot yuklash | Ha | Cheklangan | Ha | Ha | Ha (o'z loyihasi) |
| Foydalanuvchi va loyiha yaratish | Ha | Yo'q | Yo'q | Yo'q | Yo'q |

### Real-Time Ma'lumot Oqimi (Redis Channels)

1. **Operator** masalan *"Beton"* bo'limiga `40 kub` beton kirimi qiladi va `Shotdan o'tkazilgan pul` orqali `25,000,000 so'm` to'lov kiritadi (qolgan qismi qarz bo'lib tushadi).
2. **Django REST API** bitta `transaction.atomic()` bloki ichida `MaterialIncome`, `ProjectStock`, `SupplierPayment` va `AuditLog` jadvallarini yangilaydi.
3. `transaction.on_commit()` **Redis Channel Layer** orqali `dashboard_executives` guruhiga WebSocket xabari yuboradi.
4. **Boshliqlar ekranidagi React ilovasi** sahifani yangilamasdan Asosiy Paneldagi **Beton kubi** kartasini (`Berilgan pullar` | `Qarz`), **Opshiy summa** va **Shotdan o'tkazilgan pul** kartalarini hamda **Kunlik xarajat** ko'rsatkichini real vaqtda yangilaydi.

### Antigravity'dan Foydalanish Bo'yicha Qisqa Yo'riqnoma

1. Antigravity'da yangi bo'sh papka oching (masalan `qurilish-hisob-tizimi`).
2. Ushbu `.md` faylni o'sha papka ichiga saqlang.
3. Antigravity chatida **1-QISM** dagi promptni to'liq nusxalab yuboring (yoki `@qurilish_hisob_kitob_antigravity_prompt.md` qilib belgilang).
4. Antigravity kodni yaratib bo'lgach, `docker-compose up --build` buyrug'i bilan ishga tushiring va `python manage.py seed_data` orqali test ma'lumotlarni yuklang.