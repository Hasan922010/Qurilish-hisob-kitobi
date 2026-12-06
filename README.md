# BinoHisob / QurilishERP — Real-Time Hisob-Kitob va Moliyaviy Nazorat Tizimi

Ko'p qavatli turar-joy majmualarini quruvchi tashkilotlar uchun real vaqt rejimida ishlovchi ombor, materiallar kirimi-chiqimi, obyektlararo ko'chirish, yetkazib beruvchilar bilan hisob-kitob, ishchilar haqi, kunlik xarajatlar va pul yig'imi (kassa/shot) nazorat tizimi.

## Texnologik stek
- **Backend:** Python 3.12, Django 5, DRF, SimpleJWT, `django-filter`, `drf-spectacular` (Swagger `/api/docs/`), Django Channels 4 + Redis (Daphne ASGI).
- **DB & Backup:** PostgreSQL 15 + kunlik avtomatik `pg_dump` (`.sql.gz`, 30 kunlik saqlash -> `./backups/`).
- **Frontend:** React 18, TypeScript (`strict: true`), Vite, Tailwind CSS (Excel uslubidagi sodda interfeys), Zustand, TanStack Query, Recharts, Axios.
- **Eksport:** Excel (`.xlsx` — `openpyxl`) va PDF (`reportlab`).

## Tezkor ishga tushirish (Docker)

```bash
cp .env.example .env
# .env ichida DJANGO_SECRET_KEY va POSTGRES_PASSWORD ni o'zgartiring
docker compose up --build -d
docker compose exec backend python manage.py seed_data
```

Manzillar:
- **Frontend:** http://localhost:5173
- **Backend API:** http://localhost:8000/api/
- **Swagger / OpenAPI:** http://localhost:8000/api/docs/

## Demo foydalanuvchilar (`seed_data` yuklangandan keyin)

| Rol | Login | Parol | Ruxsatlar |
| :--- | :--- | :--- | :--- |
| Superadmin | `admin` | `Admin123!` | To'liq boshqaruv (foydalanuvchilar, loyihalar, barcha hisobotlar) |
| Direktor (Boshliq) | `director` | `Director123!` | Barcha loyihalar real-time nazorati (faqat ko'rish + eksport) |
| Bosh hisobchi | `accountant` | `Account123!` | Barcha moliyaviy jadval va Excel/PDF eksportlar |
| Operator | `operator` | `Oper123!` | Kirim, sarf, transfer, to'lov, ish haqi, tushum kiritish va bekor qilish |
| Prorab | `prorab` | `Prorab123!` | Faqat o'ziga biriktirilgan loyiha (`Chilonzor Residence`) |

## Lokal testlarni ishga tushirish

```bash
# Backend testlar (SQLite + InMemory Channels)
cd backend
DJANGO_DEBUG=True USE_SQLITE=1 USE_INMEMORY_CHANNELS=1 ../.venv/bin/python manage.py test tests --verbosity=2

# Frontend typecheck & production build
cd ../frontend
npm install
npm run build
```
