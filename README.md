# BinoHisob / QurilishERP — Real-Time Hisob-Kitob va Moliyaviy Nazorat Tizimi

Ko'p qavatli turar-joy majmualarini quruvchi tashkilotlar uchun real vaqt rejimida ishlovchi ombor, materiallar kirimi-chiqimi, obyektlararo ko'chirish, yetkazib beruvchilar bilan hisob-kitob, ishchilar haqi, sotib olingan uylar (snos), kvartira/ijara pullari, kunlik xarajatlar va pul yig'imi (kassa/shot) nazorat tizimi.

## Texnologik stek
- **Backend:** Python 3.12+, Django 5, DRF, SimpleJWT (`HttpOnly` refresh cookie + `token_blacklist`), `django-filter`, `drf-spectacular` (Swagger `/api/docs/`), Django Channels 4 + Redis (Daphne ASGI).
- **DB & Backup:** PostgreSQL 15 + kunlik avtomatik `pg_dump` (`.sql.gz`, 30 kunlik saqlash -> `./backups/`).
- **Frontend:** React 18, TypeScript (`strict: true`), Vite, Tailwind CSS, Zustand, TanStack Query, Recharts, Axios.
- **Eksport:** Excel (`.xlsx` — `openpyxl`) va PDF (`reportlab`).

## Real ishga tushirish (Production — Docker)

```bash
cp .env.example .env
# .env ichida DJANGO_SECRET_KEY, POSTGRES_PASSWORD va INITIAL_ADMIN_PASSWORD ni o'rnating
./run.sh docker
```

Yoki qo'lda:
```bash
docker compose up --build -d
docker compose exec backend python manage.py init_production
```

`init_production` buyrug'i bazaga **hech qanday demo ma'lumot qo'shmaydi** — faqat asosiy qurilish materiallari kategoriyalari va yagona `Superadmin` hisobini yaratadi. Agar `INITIAL_ADMIN_PASSWORD` bo'sh qoldirilgan bo'lsa, bir martalik kuchli parol konsolda chop etiladi.

### Birinchi qadamlar (tizimga kirgandan so'ng)
1. **Boshqaruv paneli (`/admin-panel`)** orqali:
   - **Loyihalar** — o'zingizning real qurilish obyektlaringizni qo'shing.
   - **Yetkazib beruvchilar** — beton, armatura, sement va boshqa yetkazib beruvchilarni kiriting.
   - **Materiallar** — har bir kategoriya ichiga real mahsulot nomlarini qo'shing (yoki yangi kategoriya yarating).
   - **Foydalanuvchilar** — Direktor, Bosh hisobchi, Operator va Prorab hisoblarini yarating.
2. Parolni istalgan vaqtda almashtirish:
   ```bash
   docker compose exec backend python manage.py changepassword admin
   ```

Manzillar:
- **Frontend:** http://localhost:5173
- **Backend API:** http://localhost:8000/api/
- **Swagger / OpenAPI:** http://localhost:8000/api/docs/

## Lokal ishga tushirish va testlar

```bash
# Lokal rejim (SQLite + InMemoryChannelLayer)
./run.sh

# Backend testlar
cd backend
DJANGO_DEBUG=True USE_SQLITE=1 USE_INMEMORY_CHANNELS=1 ../.venv/bin/python manage.py test tests --verbosity=2

# Frontend unit testlar va build
cd ../frontend
npm test
npm run build
```
