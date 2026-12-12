Mening qurilish loyihamga mahsulot turiga qarab uning og'irligini (kg/tonna) va uzunligi/hajmini (metr/m³) avtomatik aniqlab beruvchi kalkulyator modulini qo'sh. 

Buning uchun quyidagi ikki usulni birlashtirgan holda ishla:

1. **Tayyor standart materiallar bazasi (JSON/DB):** 
   - Standart qurilish materiallari uchun (masalan: A500C armatura diametrlari, M200-M400 beton markalari, g'isht turlari, profil trubalar) tayyor ma'lumotlar bazasini yarat.
   - Har bir mahsulotning nomi, o'lcham birligi va standart solishtirma og'irligi (masalan, 1 metr armaturaning kg og'irligi yoki 1 m³ betonning tonna og'irligi) bazada saqlansin.

2. **Dinamik hisoblash formulalari:**
   - Foydalanuvchi mahsulot turini va miqdorini (masalan, metrda yoki donada) kiritganda, tizim bazadagi koeffitsient asosida umumiy og'irlikni kilogramm va tonnada hisoblab bersin (va aksincha, tonna kiritilsa, necha metr yoki dona bo'lishini chiqarsin).
   - Agar bazada yo'q, nostandart o'lchamdagi mahsulot (masalan, maxsus o'lchamdagi list yoki taxta) kiritilsa, foydalanuvchidan uning eni, bo'yi, qalinligi va material zichligini so'rab, hajm va og'irlikni formula orqali hisoblasin: 
     `Og'irlik = Hajm × Zichlik`

**Natija formati:**
- Foydalanuvchi uchun tushunarli interfeys (yoki API/funksiya) tuzilmasini yarat.
- Loyihaga yangi materiallarni osongina qo'shish va tahrirlash imkoniyati (CRUD) bo'lsin.