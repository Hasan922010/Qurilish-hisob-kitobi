import re
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from rest_framework.exceptions import ValidationError

from apps.warehouse.models import Material, MaterialCategory

D_ZERO = Decimal("0")
D_1000 = Decimal("1000")

# Standard construction material densities (kg/m3)
MATERIAL_DENSITIES: list[dict[str, Any]] = [
    {"code": "STEEL", "name": "Po'lat / Armatura / Profil truba", "density_kg_m3": 7850},
    {"code": "CONCRETE", "name": "Beton (og'ir M150-M400)", "density_kg_m3": 2400},
    {"code": "BRICK", "name": "Qizil g'isht (keramik)", "density_kg_m3": 1800},
    {"code": "GAZOBLOK", "name": "Gazoblok (avtoklav)", "density_kg_m3": 600},
    {"code": "TIMBER", "name": "Taxta (qarag'ay / quruq)", "density_kg_m3": 550},
    {"code": "ALUMINIUM", "name": "Alyuminiy", "density_kg_m3": 2700},
    {"code": "GLASS", "name": "Shisha", "density_kg_m3": 2500},
]


def _q(val: Decimal, places: int = 6) -> Decimal:
    fmt = Decimal("1") if places == 0 else Decimal(f"1e-{places}")
    return val.quantize(fmt, rounding=ROUND_HALF_UP)


def extract_plita_length_m(
    size_spec: str | None,
    fallback_len: Decimal | None = None,
    material_name: str = "",
) -> Decimal:
    """Resolve one Plita piece length in meters from size_spec ('600x120', '6000x1200', '6.0x1.2m', 'PK 60-12') or standard_length_m."""
    spec_text = (size_spec or "").strip()
    if not spec_text and fallback_len is not None and Decimal(fallback_len) > D_ZERO:
        return Decimal(fallback_len)

    def _scale_num(raw: Decimal) -> Decimal:
        if raw >= D_1000:
            return _q(raw / D_1000, 3)
        if raw >= Decimal("100"):
            return _q(raw / Decimal("100"), 3)
        if raw > Decimal("25"):
            return _q(raw / Decimal("10"), 3)
        if raw > D_ZERO:
            return _q(raw, 3)
        return D_ZERO

    for idx, text in enumerate((spec_text, material_name or "")):
        if idx == 1 and fallback_len is not None and Decimal(fallback_len) > D_ZERO:
            return Decimal(fallback_len)
        if not text:
            continue
        # 1. Explicit dimension pairs (e.g. 800x6000, 600x120, 4.8x1.2m): use longest side
        pair = re.search(
            r"(\d+(?:[.,]\d+)?)\s*[xх*×]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|sm|metr|m)?",
            text,
            re.IGNORECASE,
        )
        if pair:
            a = Decimal(pair.group(1).replace(",", "."))
            b = Decimal(pair.group(2).replace(",", "."))
            unit = (pair.group(3) or "").lower()
            longest = max(a, b)
            if unit == "mm":
                return _q(longest / D_1000, 3)
            if unit in ("cm", "sm"):
                return _q(longest / Decimal("100"), 3)
            if unit in ("m", "metr"):
                return _q(longest, 3)
            return _scale_num(longest)
        # 2. Explicit unit suffix on single value (e.g. '1800mm', '4.2m')
        u_match = re.search(r"(\d+(?:[.,]\d+)?)\s*(mm|cm|sm|metr|m)\b", text, re.IGNORECASE)
        if u_match:
            val = Decimal(u_match.group(1).replace(",", "."))
            unit = u_match.group(2).lower()
            if unit == "mm":
                return _q(val / D_1000, 3)
            if unit in ("cm", "sm"):
                return _q(val / Decimal("100"), 3)
            return _q(val, 3)
        # 3. Slab series prefix (e.g. 'PK 18-12', 'PK 60-12' -> decimeters when 2 digits)
        pk_match = re.search(r"(?:PK|PB|ПК|ПБ)\s*[-№]?\s*(\d{2,4})", text, re.IGNORECASE)
        if pk_match:
            raw = Decimal(pk_match.group(1))
            if raw >= D_1000:
                return _q(raw / D_1000, 3)
            if raw >= Decimal("100"):
                return _q(raw / Decimal("100"), 3)
            return _q(raw / Decimal("10"), 3)
        # 4. Generic numeric fallback
        m = re.search(r"(\d+(?:[.,]\d+)?)", text)
        if m:
            scaled = _scale_num(Decimal(m.group(1).replace(",", ".")))
            if scaled > D_ZERO:
                return scaled
    return Decimal(fallback_len) if fallback_len and Decimal(fallback_len) > D_ZERO else D_ZERO


def _rebar_t_per_m(d_mm: int) -> Decimal:
    # GOST mass per meter: d^2 / 162 kg/m -> divide by 1000 for metric tons/m
    kg_per_m = Decimal(d_mm * d_mm) / Decimal("162")
    return _q(kg_per_m / D_1000, 6)


def _tube_t_per_m(a_mm: int, b_mm: int, t_mm: Decimal) -> Decimal:
    # Hollow rectangular steel tube cross-section: (2*(a+b)*t - 4*t^2) mm^2 -> m^2 * 7850 kg/m3
    area_mm2 = Decimal(2 * (a_mm + b_mm)) * t_mm - Decimal("4") * t_mm * t_mm
    kg_per_m = (area_mm2 / Decimal("1000000")) * Decimal("7850")
    return _q(kg_per_m / D_1000, 6)


def _steel_linear_item(name: str, kg_per_m: str, length_m: str, note: str) -> dict[str, Any]:
    kg_m = Decimal(kg_per_m)
    return {
        "category_code": "TEMIR",
        "category_defaults": ("Temir / Armatura", "tonna", "", 2),
        "name": name,
        "unit": "metr",
        "secondary_unit": "tonna",
        "secondary_per_unit": _q(kg_m / D_1000, 6),
        "standard_length_m": Decimal(length_m),
        "specs": f"{note} ({kg_m} kg/m, xlyst {Decimal(length_m):g}m)",
    }


# Standard materials catalog matching project MaterialCategory codes
STANDARD_MATERIALS: list[dict[str, Any]] = [
    # 1. A500C Armatura diametrlari (d8 - d32)
    *[
        {
            "category_code": "TEMIR",
            "category_defaults": ("Temir / Armatura", "tonna", "", 2),
            "name": f"Armatura A500C d{d} (11.7m)",
            "unit": "metr",
            "secondary_unit": "tonna",
            "secondary_per_unit": _rebar_t_per_m(d),
            "standard_length_m": Decimal("11.700"),
            "specs": f"A500C d{d} mm ({_q(_rebar_t_per_m(d) * D_1000, 3)} kg/m, xlyst 11.7m)",
        }
        for d in (8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32)
    ],
    # 2. Profil trubalar
    *[
        {
            "category_code": "TEMIR",
            "category_defaults": ("Temir / Armatura", "tonna", "", 2),
            "name": f"Profil truba {a}x{b}x{t} (6m)",
            "unit": "metr",
            "secondary_unit": "tonna",
            "secondary_per_unit": _tube_t_per_m(a, b, Decimal(str(t))),
            "standard_length_m": Decimal("6.000"),
            "specs": f"{a}x{b}x{t} mm ({_q(_tube_t_per_m(a, b, Decimal(str(t))) * D_1000, 3)} kg/m, 7850 kg/m3)",
        }
        for a, b, t in [
            (20, 20, "1.5"),
            (40, 20, "2"),
            (40, 40, "2"),
            (50, 50, "3"),
            (60, 40, "3"),
            (80, 80, "3"),
            (100, 100, "4"),
        ]
    ],
    # 3. Ugolnik (GOST 8509), Shveller (GOST 8240), Dvutavr, Dumaloq truba, Polosa, Kvadrat, Katanka
    *[
        _steel_linear_item(name, kg_per_m, length_m, note)
        for name, kg_per_m, length_m, note in [
            # Ugolniklar
            ("Ugolnik 25x25x3 (6m)", "1.12", "6.000", "GOST 8509 burchaklik 25x25x3 mm"),
            ("Ugolnik 32x32x3 (6m)", "1.46", "6.000", "GOST 8509 burchaklik 32x32x3 mm"),
            ("Ugolnik 40x40x4 (6m)", "2.42", "6.000", "GOST 8509 burchaklik 40x40x4 mm"),
            ("Ugolnik 45x45x4 (6m)", "2.73", "6.000", "GOST 8509 burchaklik 45x45x4 mm"),
            ("Ugolnik 50x50x4 (6m)", "3.05", "6.000", "GOST 8509 burchaklik 50x50x4 mm"),
            ("Ugolnik 50x50x5 (6m)", "3.77", "6.000", "GOST 8509 burchaklik 50x50x5 mm"),
            ("Ugolnik 63x63x5 (6m)", "4.81", "6.000", "GOST 8509 burchaklik 63x63x5 mm"),
            ("Ugolnik 75x75x6 (6m)", "6.89", "6.000", "GOST 8509 burchaklik 75x75x6 mm"),
            ("Ugolnik 90x90x7 (12m)", "9.61", "12.000", "GOST 8509 burchaklik 90x90x7 mm"),
            ("Ugolnik 100x100x8 (12m)", "12.20", "12.000", "GOST 8509 burchaklik 100x100x8 mm"),
            # Shvellerlar
            ("Shveller 8P (12m)", "7.05", "12.000", "GOST 8240 shveller 8P"),
            ("Shveller 10P (12m)", "8.59", "12.000", "GOST 8240 shveller 10P"),
            ("Shveller 12P (12m)", "10.40", "12.000", "GOST 8240 shveller 12P"),
            ("Shveller 14P (12m)", "12.30", "12.000", "GOST 8240 shveller 14P"),
            ("Shveller 16P (12m)", "14.20", "12.000", "GOST 8240 shveller 16P"),
            ("Shveller 18P (12m)", "16.30", "12.000", "GOST 8240 shveller 18P"),
            ("Shveller 20P (12m)", "18.40", "12.000", "GOST 8240 shveller 20P"),
            ("Shveller 24P (12m)", "24.00", "12.000", "GOST 8240 shveller 24P"),
            # Dvutavr (qo'shtavr balka)
            ("Dvutavr 12B1 (12m)", "11.50", "12.000", "Qo'shtavr balka 12B1"),
            ("Dvutavr 16B1 (12m)", "15.80", "12.000", "Qo'shtavr balka 16B1"),
            ("Dvutavr 20B1 (12m)", "21.30", "12.000", "Qo'shtavr balka 20B1"),
            ("Dvutavr 24M (12m)", "38.30", "12.000", "Qo'shtavr balka 24M"),
            ("Dvutavr 30B1 (12m)", "32.90", "12.000", "Qo'shtavr balka 30B1"),
            # Dumaloq trubalar
            ("Dumaloq truba d20x2.5 (6m)", "1.08", "6.000", "Po'lat dumaloq truba Ø20x2.5 mm"),
            ("Dumaloq truba d25x2.8 (6m)", "1.53", "6.000", "Po'lat dumaloq truba Ø25x2.8 mm"),
            ("Dumaloq truba d32x3.0 (6m)", "2.15", "6.000", "Po'lat dumaloq truba Ø32x3.0 mm"),
            ("Dumaloq truba d40x3.0 (6m)", "2.74", "6.000", "Po'lat dumaloq truba Ø40x3.0 mm"),
            ("Dumaloq truba d50x3.5 (6m)", "4.01", "6.000", "Po'lat dumaloq truba Ø50x3.5 mm"),
            ("Dumaloq truba d76x3.5 (6m)", "6.26", "6.000", "Po'lat dumaloq truba Ø76x3.5 mm"),
            ("Dumaloq truba d108x4.0 (6m)", "10.26", "6.000", "Po'lat dumaloq truba Ø108x4.0 mm"),
            ("Dumaloq truba d159x4.5 (12m)", "17.15", "12.000", "Po'lat dumaloq truba Ø159x4.5 mm"),
            # Polosa, Kvadrat prut, Katanka
            ("Polosa po'lat 25x4 (6m)", "0.785", "6.000", "Po'lat polosa 25x4 mm"),
            ("Polosa po'lat 40x4 (6m)", "1.256", "6.000", "Po'lat polosa 40x4 mm"),
            ("Polosa po'lat 50x5 (6m)", "1.963", "6.000", "Po'lat polosa 50x5 mm"),
            ("Kvadrat prut 10x10 (6m)", "0.785", "6.000", "Kvadrat po'lat 10x10 mm"),
            ("Kvadrat prut 12x12 (6m)", "1.130", "6.000", "Kvadrat po'lat 12x12 mm"),
            ("Kvadrat prut 14x14 (6m)", "1.539", "6.000", "Kvadrat po'lat 14x14 mm"),
            ("Katanka sim d6.5 (11.7m)", "0.260", "11.700", "Katanka sim Ø6.5 mm"),
        ]
    ],
    # 4. List po'lat va Bog'lash simi
    *[
        {
            "category_code": "TEMIR",
            "category_defaults": ("Temir / Armatura", "tonna", "", 2),
            "name": f"List po'lat {t_mm}mm ({w_mm}x{l_mm})",
            "unit": "dona",
            "secondary_unit": "tonna",
            "secondary_per_unit": _q(
                (Decimal(l_mm) * Decimal(w_mm) * Decimal(t_mm) * Decimal("7850")) / Decimal("1000000000000"), 6
            ),
            "standard_length_m": _q(Decimal(l_mm) / D_1000, 3),
            "specs": f"{t_mm}x{w_mm}x{l_mm} mm issiq prokat list ({_q((Decimal(l_mm) * Decimal(w_mm) * Decimal(t_mm) * Decimal('7850')) / Decimal('1000000000'), 2)} kg/dona)",
        }
        for t_mm, w_mm, l_mm in [
            ("2", 1250, 2500),
            ("3", 1250, 2500),
            ("4", 1250, 2500),
            ("5", 1250, 2500),
            ("6", 1500, 6000),
            ("8", 1500, 6000),
            ("10", 1500, 6000),
        ]
    ],
    {
        "category_code": "TEMIR",
        "category_defaults": ("Temir / Armatura", "tonna", "", 2),
        "name": "Bog'lash simi d1.2mm (vyazanka)",
        "unit": "kg",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("0.001000"),
        "standard_length_m": Decimal("0.000"),
        "specs": "1.2 mm qizdirilgan bog'lash simi (1000 kg = 1 tonna)",
    },
    # 5. Beton markalari M150 - M400
    *[
        {
            "category_code": "BETON",
            "category_defaults": ("Beton", "kub", "", 1),
            "name": f"Beton {mark}",
            "unit": "kub",
            "secondary_unit": "tonna",
            "secondary_per_unit": Decimal(density_t),
            "standard_length_m": Decimal("0.000"),
            "specs": f"{mark} tayyor beton ({int(Decimal(density_t) * D_1000)} kg/m3)",
        }
        for mark, density_t in [
            ("M150 (B12.5)", "2.300000"),
            ("M200 (B15)", "2.350000"),
            ("M250 (B20)", "2.380000"),
            ("M300 (B22.5)", "2.400000"),
            ("M350 (B25)", "2.420000"),
            ("M400 (B30)", "2.450000"),
        ]
    ],
    # 6. G'isht, Gazoblok va Shlakoblok
    {
        "category_code": "GISHT",
        "category_defaults": ("G'isht", "dona", "moshin", 4),
        "name": "Qizil g'isht oddiy (250x120x65)",
        "unit": "dona",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("0.003300"),
        "standard_length_m": Decimal("0.250"),
        "specs": "1NF 250x120x65 mm (~3.3 kg/dona)",
    },
    {
        "category_code": "GISHT",
        "category_defaults": ("G'isht", "dona", "moshin", 4),
        "name": "Qizil g'isht yarim qalin (250x120x88)",
        "unit": "dona",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("0.004200"),
        "standard_length_m": Decimal("0.250"),
        "specs": "1.4NF 250x120x88 mm (~4.2 kg/dona)",
    },
    {
        "category_code": "GISHT",
        "category_defaults": ("G'isht", "dona", "moshin", 4),
        "name": "Silikat g'isht (250x120x88)",
        "unit": "dona",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("0.004800"),
        "standard_length_m": Decimal("0.250"),
        "specs": "Silikat 250x120x88 mm (~4.8 kg/dona)",
    },
    {
        "category_code": "GISHT",
        "category_defaults": ("G'isht", "dona", "moshin", 4),
        "name": "Gazoblok D600 (600x300x200)",
        "unit": "dona",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("0.021600"),
        "standard_length_m": Decimal("0.600"),
        "specs": "600x300x200 mm (0.036 m3, 21.6 kg/dona)",
    },
    {
        "category_code": "GISHT",
        "category_defaults": ("G'isht", "dona", "moshin", 4),
        "name": "Gazoblok D600 (600x300x100)",
        "unit": "dona",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("0.010800"),
        "standard_length_m": Decimal("0.600"),
        "specs": "600x300x100 mm (0.018 m3, 10.8 kg/dona)",
    },
    {
        "category_code": "GISHT",
        "category_defaults": ("G'isht", "dona", "moshin", 4),
        "name": "Shlakoblok (390x190x190)",
        "unit": "dona",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("0.018500"),
        "standard_length_m": Decimal("0.390"),
        "specs": "390x190x190 mm (~18.5 kg/dona)",
    },
    # 7. Sement, Qum/Shag'al, Taxta/Brus va Plita
    {
        "category_code": "SEMENT",
        "category_defaults": ("Sement", "tonna", "xalta", 5),
        "name": "Sement M400 (50kg qop)",
        "unit": "qop",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("0.050000"),
        "standard_length_m": Decimal("0.000"),
        "specs": "50 kg qop (20 qop = 1 tonna)",
    },
    {
        "category_code": "SEMENT",
        "category_defaults": ("Sement", "tonna", "xalta", 5),
        "name": "Sement M500 (50kg qop)",
        "unit": "qop",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("0.050000"),
        "standard_length_m": Decimal("0.000"),
        "specs": "M500 D0 50 kg qop (20 qop = 1 tonna)",
    },
    {
        "category_code": "QUM",
        "category_defaults": ("Qum", "moshin", "kub", 6),
        "name": "Daryo qumi (yuvilgan)",
        "unit": "kub",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("1.550000"),
        "standard_length_m": Decimal("0.000"),
        "specs": "Yuvilgan daryo qumi (~1550 kg/m3)",
    },
    {
        "category_code": "QUM",
        "category_defaults": ("Qum", "moshin", "kub", 6),
        "name": "Shag'al / Sheben 5-20mm",
        "unit": "kub",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("1.450000"),
        "standard_length_m": Decimal("0.000"),
        "specs": "Maydalangan shag'al 5-20 mm (~1450 kg/m3)",
    },
    {
        "category_code": "QUM",
        "category_defaults": ("Qum", "moshin", "kub", 6),
        "name": "Klinets (mayda shag'al)",
        "unit": "kub",
        "secondary_unit": "tonna",
        "secondary_per_unit": Decimal("1.500000"),
        "standard_length_m": Decimal("0.000"),
        "specs": "Klinets 0-5 mm (~1500 kg/m3)",
    },
    {
        "category_code": "TAXTA",
        "category_defaults": ("Taxta", "dona", "m³", 7),
        "name": "Taxta qarag'ay 50x150x6000",
        "unit": "dona",
        "secondary_unit": "m³",
        "secondary_per_unit": Decimal("0.045000"),
        "standard_length_m": Decimal("6.000"),
        "specs": "50x150x6000 mm (0.045 m3/dona, ~24.75 kg)",
    },
    {
        "category_code": "TAXTA",
        "category_defaults": ("Taxta", "dona", "m³", 7),
        "name": "Taxta qarag'ay 25x150x6000",
        "unit": "dona",
        "secondary_unit": "m³",
        "secondary_per_unit": Decimal("0.022500"),
        "standard_length_m": Decimal("6.000"),
        "specs": "25x150x6000 mm (0.0225 m3/dona, ~12.38 kg)",
    },
    {
        "category_code": "TAXTA",
        "category_defaults": ("Taxta", "dona", "m³", 7),
        "name": "Brus qarag'ay 100x100x6000",
        "unit": "dona",
        "secondary_unit": "m³",
        "secondary_per_unit": Decimal("0.060000"),
        "standard_length_m": Decimal("6.000"),
        "specs": "100x100x6000 mm (0.060 m3/dona, ~33.0 kg)",
    },
    {
        "category_code": "TAXTA",
        "category_defaults": ("Taxta", "dona", "m³", 7),
        "name": "Brus qarag'ay 150x150x6000",
        "unit": "dona",
        "secondary_unit": "m³",
        "secondary_per_unit": Decimal("0.135000"),
        "standard_length_m": Decimal("6.000"),
        "specs": "150x150x6000 mm (0.135 m3/dona, ~74.25 kg)",
    },
    {
        "category_code": "TAXTA",
        "category_defaults": ("Taxta", "dona", "m³", 7),
        "name": "Reyka qarag'ay 40x50x6000",
        "unit": "dona",
        "secondary_unit": "m³",
        "secondary_per_unit": Decimal("0.012000"),
        "standard_length_m": Decimal("6.000"),
        "specs": "40x50x6000 mm (0.012 m3/dona, ~6.6 kg)",
    },
    *[
        {
            "category_code": "PLITA",
            "category_defaults": ("Plita", "dona", "", 3),
            "name": name,
            "unit": "dona",
            "secondary_unit": "tonna",
            "secondary_per_unit": Decimal(ton_per_unit),
            "standard_length_m": Decimal(len_m),
            "specs": f"Temir-beton yopma plita {len_m}x1.2m ({Decimal(ton_per_unit) * D_1000:g} kg/dona)",
        }
        for name, ton_per_unit, len_m in [
            ("Plita PK 42-12-8 (4.2x1.2m)", "1.450000", "4.200"),
            ("Plita PK 48-12-8 (4.8x1.2m)", "1.650000", "4.800"),
            ("Plita PK 60-12-8 (6.0x1.2m)", "2.050000", "6.000"),
            ("Plita PK 63-12-8 (6.3x1.2m)", "2.150000", "6.300"),
        ]
    ],
]


def seed_standard_materials(user=None) -> tuple[int, int]:
    """Idempotently populate standard construction materials into Material catalog."""
    cats_by_code = {c.code: c for c in MaterialCategory.objects.filter(is_cancelled=False)}
    created_count = 0
    for item in STANDARD_MATERIALS:
        code = item["category_code"]
        cat = cats_by_code.get(code)
        if cat is None:
            name, unit_lbl, sec_lbl, order = item["category_defaults"]
            cat, _ = MaterialCategory.objects.get_or_create(
                code=code,
                defaults={
                    "name": name,
                    "unit_label": unit_lbl,
                    "secondary_unit_label": sec_lbl,
                    "display_order": order,
                    "is_system": True,
                },
            )
            cats_by_code[code] = cat

        _, created = Material.objects.get_or_create(
            category=cat,
            name=item["name"],
            defaults={
                "unit": item["unit"],
                "secondary_unit": item["secondary_unit"],
                "secondary_per_unit": item["secondary_per_unit"],
                "standard_length_m": item["standard_length_m"],
                "specs": item["specs"],
                "created_by": user,
            },
        )
        if created:
            created_count += 1
    return created_count, Material.objects.filter(is_cancelled=False).count()


def calculate_standard_material(mat: Material, input_unit: str, qty: Decimal) -> dict[str, Any]:
    """Bidirectionally convert a standard Material across base unit, secondary unit, kg, tonna, metr, kub, dona."""
    if qty <= 0:
        raise ValidationError({"quantity": "Miqdor 0 dan katta bo'lishi kerak."})

    unit = (mat.unit or "").strip()
    sec_unit = (mat.secondary_unit or "").strip()
    sec_factor = Decimal(mat.secondary_per_unit or 0)
    std_len = Decimal(mat.standard_length_m or 0)

    u_low = unit.lower()
    s_low = sec_unit.lower()
    in_raw = (input_unit or unit).strip()
    in_low = in_raw.lower()

    # Step 1: Convert input_qty into base unit
    def _norm(u: str) -> str:
        return "kub" if u in ("m3", "m³") else u

    n_in = _norm(in_low)
    n_u = _norm(u_low)
    n_s = _norm(s_low)
    is_piece_in = in_low == "dona" or in_low.startswith("dona (")
    if n_in == n_u:
        base_qty = qty
    elif sec_unit and sec_factor > 0 and n_in == n_s:
        base_qty = qty / sec_factor
    elif in_low == "kg":
        if u_low == "tonna":
            base_qty = qty / D_1000
        elif s_low == "tonna" and sec_factor > 0:
            base_qty = (qty / D_1000) / sec_factor
        elif s_low == "kg" and sec_factor > 0:
            base_qty = qty / sec_factor
        else:
            raise ValidationError({"input_unit": f"'{mat.name}' uchun kg koeffitsiyenti belgilanmagan."})
    elif in_low == "tonna":
        if u_low == "kg":
            base_qty = qty * D_1000
        elif s_low == "kg" and sec_factor > 0:
            base_qty = (qty * D_1000) / sec_factor
        else:
            raise ValidationError({"input_unit": f"'{mat.name}' uchun tonna koeffitsiyenti belgilanmagan."})
    elif is_piece_in and std_len > 0:
        if u_low == "metr":
            base_qty = qty * std_len
        elif s_low == "metr" and sec_factor > 0:
            base_qty = (qty * std_len) / sec_factor
        else:
            raise ValidationError({"input_unit": f"'{mat.name}' uchun dona konversiyasi sozlanmagan."})
    elif in_low == "metr" and std_len > 0 and u_low == "dona":
        base_qty = qty / std_len
    else:
        raise ValidationError({"input_unit": f"'{in_raw}' birligi '{mat.name}' uchun qo'llab-quvvatlanmaydi."})

    sec_qty = (base_qty * sec_factor) if (sec_unit and sec_factor > 0) else None

    # Step 2: Derive kg, tonna, length_m, volume_m3, pieces
    weight_ton = None
    weight_kg = None
    if u_low == "tonna":
        weight_ton = base_qty
    elif s_low == "tonna" and sec_qty is not None:
        weight_ton = sec_qty
    elif u_low == "kg":
        weight_kg = base_qty
    elif s_low == "kg" and sec_qty is not None:
        weight_kg = sec_qty

    if weight_ton is not None and weight_kg is None:
        weight_kg = weight_ton * D_1000
    elif weight_kg is not None and weight_ton is None:
        weight_ton = weight_kg / D_1000

    length_m = None
    if u_low == "metr":
        length_m = base_qty
    elif s_low == "metr" and sec_qty is not None:
        length_m = sec_qty
    elif u_low == "dona" and std_len > 0:
        length_m = base_qty * std_len

    pieces = None
    if u_low == "dona":
        pieces = base_qty
    elif length_m is not None and std_len > 0:
        pieces = length_m / std_len

    volume_m3 = None
    if u_low in ("kub", "m3", "m³"):
        volume_m3 = base_qty
    elif s_low in ("kub", "m3", "m³") and sec_qty is not None:
        volume_m3 = sec_qty

    return {
        "mode": "standard",
        "material_id": mat.id,
        "material_name": mat.name,
        "base_unit": unit,
        "base_quantity": str(_q(base_qty, 4)),
        "secondary_unit": sec_unit or None,
        "secondary_quantity": str(_q(sec_qty, 4)) if sec_qty is not None else None,
        "weight_kg": str(_q(weight_kg, 2)) if weight_kg is not None else None,
        "weight_ton": str(_q(weight_ton, 4)) if weight_ton is not None else None,
        "length_m": str(_q(length_m, 2)) if length_m is not None else None,
        "volume_m3": str(_q(volume_m3, 4)) if volume_m3 is not None else None,
        "pieces": str(_q(pieces, 2)) if pieces is not None else None,
    }


def calculate_custom_material(
    *,
    shape: str,
    length_mm: Decimal,
    width_mm: Decimal,
    thickness_mm: Decimal,
    density_kg_m3: Decimal,
    wall_mm: Decimal = D_ZERO,
    count: Decimal = Decimal("1"),
) -> dict[str, Any]:
    """Compute volume and weight (Og'irlik = Hajm * Zichlik) for non-standard sheets, timber, or tubes."""
    if length_mm <= 0 or width_mm <= 0 or thickness_mm <= 0 or density_kg_m3 <= 0 or count <= 0:
        raise ValidationError({"detail": "O'lchamlar, zichlik va soni 0 dan katta bo'lishi kerak."})

    len_m = length_mm / D_1000
    if shape == "tube":
        if wall_mm <= 0 or (wall_mm * 2) >= min(width_mm, thickness_mm):
            raise ValidationError({"wall_mm": "Devor qalinligi profil o'lchamining yarmidan kichik bo'lishi kerak."})
        area_mm2 = (Decimal("2") * (width_mm + thickness_mm) * wall_mm) - (Decimal("4") * wall_mm * wall_mm)
        unit_vol_m3 = (area_mm2 / Decimal("1000000")) * len_m
    else:
        unit_vol_m3 = (length_mm * width_mm * thickness_mm) / Decimal("1000000000")

    total_vol_m3 = unit_vol_m3 * count
    unit_weight_kg = unit_vol_m3 * density_kg_m3
    total_weight_kg = total_vol_m3 * density_kg_m3
    total_weight_ton = total_weight_kg / D_1000

    return {
        "mode": "custom",
        "shape": shape,
        "unit_volume_m3": str(_q(unit_vol_m3, 6)),
        "total_volume_m3": str(_q(total_vol_m3, 4)),
        "unit_weight_kg": str(_q(unit_weight_kg, 3)),
        "total_weight_kg": str(_q(total_weight_kg, 2)),
        "total_weight_ton": str(_q(total_weight_ton, 4)),
        "total_length_m": str(_q(len_m * count, 2)),
    }
