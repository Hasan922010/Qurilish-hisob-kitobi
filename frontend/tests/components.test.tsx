import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { CancelModal } from "../src/components/CancelModal";
import { BrigadeEditModal } from "../src/components/BrigadeEditModal";
import { CommandPalette } from "../src/components/CommandPalette";
import { ConfirmModal } from "../src/components/ConfirmModal";
import { DatePeriodPicker } from "../src/components/DatePeriodPicker";
import { DocPrintModal } from "../src/components/desk/DocPrintModal";
import { ExcelSheetFrame } from "../src/components/desk/ExcelSheetFrame";
import { focusFirstFormField, FormaModal, trapFocusOnTab } from "../src/components/ListShell";
import { NumericInput } from "../src/components/NumericInput";
import { PaginationBar } from "../src/components/PaginationBar";
import { SearchableSelect } from "../src/components/SearchableSelect";
import { SortableTh } from "../src/components/SortableTh";
import { QuickCatalogModal } from "../src/components/CatalogSelect";
import { MaterialCardsGrid } from "../src/components/MaterialCardsGrid";
import { BrigadeCardActions, BrigadePayDebtModal } from "../src/components/BrigadePayDebtModal";
import { DashboardPage } from "../src/pages/DashboardPage";
import { FoodPage } from "../src/pages/FoodPage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

test("NumericInput formats currency, rate, and phone values with proper inputMode", () => {
  const moneyHtml = renderToStaticMarkup(
    <NumericInput mode="currency" value="1000000" onValueChange={() => {}} aria-label="Summa" />
  );
  assert.match(moneyHtml, /value="1 000 000"/);
  assert.match(moneyHtml, /inputMode="decimal"/i);

  const phoneHtml = renderToStaticMarkup(
    <NumericInput mode="phone" value="998901234567" onValueChange={() => {}} aria-label="Tel" />
  );
  assert.match(phoneHtml, /value="\+998 90 123 45 67"/);
  assert.match(phoneHtml, /inputMode="tel"/i);
});

test("SearchableSelect renders combobox ARIA contract and selected label", () => {
  const html = renderToStaticMarkup(
    <SearchableSelect
      id="mat-sel"
      ariaLabel="Material tanlash"
      emptyLabel="Barchasi"
      value="2"
      onChange={() => {}}
      options={[
        { value: "1", label: "Beton M350" },
        { value: "2", label: "Armatura d14" },
      ]}
    />
  );
  assert.match(html, /role="combobox"/);
  assert.match(html, /aria-haspopup="listbox"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-label="Material tanlash"/);
  assert.match(html, /Armatura d14/);
  assert.match(html, /aria-label="Material tanlash ni tozalash"/);
});

test("SortableTh and PaginationBar render sort direction and page bounds", () => {
  const thAsc = renderToStaticMarkup(
    <table><thead><tr><SortableTh label="Sana" field="date" ordering="date" onSort={() => {}} /></tr></thead></table>
  );
  const thDesc = renderToStaticMarkup(
    <table><thead><tr><SortableTh label="Sana" field="date" ordering="-date" onSort={() => {}} /></tr></thead></table>
  );
  assert.match(thAsc, /aria-sort="ascending"/);
  assert.match(thDesc, /aria-sort="descending"/);

  assert.equal(renderToStaticMarkup(<PaginationBar page={1} totalCount={20} onPageChange={() => {}} />), "");

  const pgHtml = renderToStaticMarkup(
    <PaginationBar page={2} pageSize={25} totalCount={75} onPageChange={() => {}} />
  );
  assert.match(pgHtml, /26–50/);
  assert.match(pgHtml, /2 \/ 3/);
});

test("CancelModal renders dialog semantics only when open", () => {
  assert.equal(
    renderToStaticMarkup(<CancelModal open={false} title="Kirim #1" onClose={() => {}} onConfirm={() => {}} />),
    ""
  );
  const openHtml = renderToStaticMarkup(
    <CancelModal open={true} title="Kirim #1" error="Sabab kamida 3 belgi" onClose={() => {}} onConfirm={() => {}} />
  );
  assert.match(openHtml, /role="dialog"/);
  assert.match(openHtml, /aria-modal="true"/);
  assert.match(openHtml, /Kirim #1/);
  assert.match(openHtml, /Sabab kamida 3 belgi/);
});

test("QuickCatalogModal renders supplier and project forms with dialog semantics", () => {
  const qc = new QueryClient();
  const supHtml = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <QuickCatalogModal open={true} kind="supplier" initialName="Zavod" onClose={() => {}} onCreated={() => {}} />
    </QueryClientProvider>
  );
  assert.match(supHtml, /role="dialog"/);
  assert.match(supHtml, /Yangi yetkazib beruvchi qo&#x27;shish|Yangi yetkazib beruvchi/);
  assert.match(supHtml, /value="Zavod"/);

  const projHtml = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <QuickCatalogModal open={true} kind="project" initialName="Mega City" onClose={() => {}} onCreated={() => {}} />
    </QueryClientProvider>
  );
  assert.match(projHtml, /Yangi loyiha/);
  assert.match(projHtml, /value="MEGA_CITY"/);
});

test("FormaModal, and CommandPalette render 1C structure and ARIA contracts", () => {
  const modalHtml = renderToStaticMarkup(
    <FormaModal open={true} title="Hujjat #1" maxWidthClass="max-w-5xl" onClose={() => {}}>
      <div>Forma</div>
    </FormaModal>
  );
  assert.match(modalHtml, /role="dialog"/);
  assert.match(modalHtml, /aria-modal="true"/);
  assert.match(modalHtml, /max-w-5xl/);
  assert.match(modalHtml, /Hujjat #1/);

  const paletteHtml = renderToStaticMarkup(
    <CommandPalette
      open={true}
      onClose={() => {}}
      items={[{ id: "1", group: "Asosiy", label: "Asosiy panel", onSelect: () => {} }]}
    />
  );
  assert.match(paletteHtml, /role="dialog"/);
  assert.match(paletteHtml, /Asosiy panel/);

  const printHtml = renderToStaticMarkup(
    <DocPrintModal
      payload={{
        title: "Kirim yuk xati (Nakladnoy M-4)",
        docNumber: "KR-2026-0001",
        date: "2026-12-13",
        projectName: "Chilonzor 12",
        statusLabel: "O'tkazilgan",
        headers: ["Material", "Miqdor"],
        rows: [["Beton M350", "10 kub"]],
        totalAmount: 5000000,
      }}
      onClose={() => {}}
    />
  );
  assert.match(printHtml, /KR-2026-0001/);
  assert.match(printHtml, /Nakladnoy M-4/);
  assert.match(printHtml, /Beton M350/);
});

test("ExcelSheetFrame renders 3-zone 1C layout with primary Save action on the left and keyboard hints", () => {
  const frameHtml = renderToStaticMarkup(
    <ExcelSheetFrame
      title="Mahsulot kirimi"
      rowCount={3}
      readyCount={2}
      saving={false}
      error=""
      onAddRow={() => {}}
      onClear={() => {}}
      onBackToList={() => {}}
      onSubmit={() => {}}
    >
      <tbody>
        <tr><td>1</td></tr>
      </tbody>
    </ExcelSheetFrame>
  );
  const saveIdx = frameHtml.indexOf('type="submit"');
  const addRowIdx = frameHtml.indexOf("Qator");
  assert.ok(saveIdx > 0 && addRowIdx > saveIdx, "Primary Saqlash button must appear before Qator on far left");
  assert.match(frameHtml, /sticky top-0/);
  assert.match(frameHtml, /sticky bottom-0/);
  assert.match(frameHtml, /Insert/);
  assert.match(frameHtml, /F2/);
  assert.match(frameHtml, /F4/);
  assert.match(frameHtml, /Ctrl\+Del/);
});

test("DatePeriodPicker renders weekly/monthly/yearly/day summary and stepper controls", () => {
  const html = renderToStaticMarkup(
    <DatePeriodPicker
      value={{ mode: "week", dateFrom: "2026-12-07", dateTo: "2026-12-13" }}
      onChange={() => {}}
      onExportExcel={() => {}}
      onExportPdf={() => {}}
    />
  );
  assert.match(html, /Hafta: 07\.12 – 13\.12\.2026/);
  assert.match(html, /aria-label="Hafta: 07\.12 – 13\.12\.2026 — Davr va kalendar tanlash"/);
  assert.match(html, /aria-haspopup="dialog"/);
  assert.match(html, /aria-label="Oldingi davr"/);
  assert.match(html, /aria-label="Keyingi davr"/);
});

test("FoodPage renders simple Oziq-ovqat layout, tabs, and per-product cards section", () => {
  const qc = new QueryClient();
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <FoodPage />
    </QueryClientProvider>
  );
  assert.match(html, /Oziq-ovqat — Kirim, Chiqim va To&#x27;lovlar/);
  assert.match(html, /Kirimlar/);
  assert.match(html, /Chiqimlar/);
  assert.match(html, /To&#x27;lovlar/);
  assert.match(html, /Har bir mahsulot hisob-kitobi/);
});

test("MaterialCardsGrid labels negative debt_uzs as Avans instead of negative debt", () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <MaterialCardsGrid
        items={[
          {
            code: "BETON",
            kind: "material",
            title: "Beton",
            unit_label: "kub",
            secondary_unit_label: "",
            total_quantity: "10.00",
            secondary_quantity: "0.00",
            used_quantity: "0.00",
            remaining_quantity: "10.00",
            remaining_secondary: "0.00",
            total_cost_uzs: "5000000.00",
            paid_uzs: "8000000.00",
            debt_uzs: "-3000000.00",
            size_specs: [],
            route: "/materials/BETON",
          },
        ]}
      />
    </MemoryRouter>
  );
  assert.match(html, /Avans:/);
  assert.match(html, /3\s000\s000/);
  assert.doesNotMatch(html, />-\s*3/);
});

test("BrigadePayDebtModal preselects clicked brigade and shows date, amount, and debt hint", () => {
  const qc = new QueryClient();
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <BrigadePayDebtModal
        target={{ brigade_id: 7, project: 5, name: "YURIS O'KTAM AKA", debt_uzs: "39000000.00" }}
        brigades={[
          {
            id: 7,
            project: 5,
            project_name: "O'KTAM",
            name: "YURIS O'KTAM AKA",
            leader_name: "",
            phone: "",
            specialty: "YURIS",
            notes: "",
            created_at: "",
          },
        ]}
        onClose={() => {}}
      />
    </QueryClientProvider>
  );
  assert.match(html, /Brigada qarzini to&#x27;lash/);
  assert.match(html, /YURIS O&#x27;KTAM AKA/);
  assert.match(html, /To&#x27;lov sanasi/);
  assert.match(html, /To&#x27;lov summasi/);
  assert.match(html, /To&#x27;lov usuli/);
});

test("BrigadePayDebtModal supports accrue mode with date and amount only (no payment method)", () => {
  const qc = new QueryClient();
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <BrigadePayDebtModal
        target={{
          brigade_id: 7,
          project: 5,
          name: "YURIS O'KTAM AKA",
          debt_uzs: "39000000.00",
          mode: "accrue",
        }}
        brigades={[
          {
            id: 7,
            project: 5,
            project_name: "O'KTAM",
            name: "YURIS O'KTAM AKA",
            leader_name: "",
            phone: "",
            specialty: "YURIS",
            notes: "",
            created_at: "",
          },
        ]}
        onClose={() => {}}
      />
    </QueryClientProvider>
  );
  assert.match(html, /Brigada oyligini hisoblash/);
  assert.match(html, /YURIS O&#x27;KTAM AKA/);
  assert.match(html, /Hisoblash sanasi/);
  assert.match(html, /Hisoblanadigan summa/);
  assert.doesNotMatch(html, /To&#x27;lov usuli/);
});

test("focusFirstFormField prioritizes data-autofocus and form inputs over header close buttons", () => {
  const mk = (id: string, sel = "") => ({ id, sel, focused: false, focus() { this.focused = true; } });
  const closeBtn = mk("close-x");
  const projSel = mk("proj-select");
  const nameInput = mk("proj-name");
  const amountInput = mk("bpd-amount");
  const fakeModal = {
    querySelector(q: string) {
      if (q.includes("[data-autofocus]")) return amountInput;
      if (q.includes("input:")) return nameInput;
      if (q.includes("select")) return projSel;
      return closeBtn;
    },
  } as unknown as HTMLElement;
  focusFirstFormField(fakeModal);
  assert.equal(amountInput.focused, true);
  assert.equal(closeBtn.focused, false);

  const withoutAutofocus = {
    querySelector(q: string) {
      if (q.includes("[data-autofocus]")) return null;
      if (q.includes("input:")) return nameInput;
      return closeBtn;
    },
  } as unknown as HTMLElement;
  nameInput.focused = false;
  focusFirstFormField(withoutAutofocus);
  assert.equal(nameInput.focused, true);
  assert.equal(closeBtn.focused, false);
});

test("ConfirmModal and BrigadeEditModal render dialog semantics and accessible labels", () => {
  assert.equal(
    renderToStaticMarkup(
      <ConfirmModal open={false} title="O'chirish" message="Ishonchingiz komilmi?" onClose={() => {}} onConfirm={() => {}} />
    ),
    ""
  );
  const confirmHtml = renderToStaticMarkup(
    <ConfirmModal
      open={true}
      title="Brigadani o'chirish"
      message="Ustalar 1 ni o'chirasizmi?"
      confirmLabel="Ha, o'chirish"
      onClose={() => {}}
      onConfirm={() => {}}
    />
  );
  assert.match(confirmHtml, /role="dialog"/);
  assert.match(confirmHtml, /Brigadani o&#x27;chirish/);
  assert.match(confirmHtml, /Ha, o&#x27;chirish/);

  const qc = new QueryClient();
  const editHtml = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <BrigadeEditModal
        value={{
          id: 9,
          project: "",
          name: "Suvoqchilar",
          leader_name: "Ali",
          phone: "998901112233",
          specialty: "Suvoq",
        }}
        onChange={() => {}}
        onClose={() => {}}
      />
    </QueryClientProvider>
  );
  assert.match(editHtml, /Brigadani tahrirlash/);
  assert.match(editHtml, /value="Suvoqchilar"/);
  assert.match(editHtml, /inputMode="tel"/i);
});

test("MaterialCardsGrid renders semantic link and remaining_secondary rather than total secondary_quantity", () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <MaterialCardsGrid
        items={[
          {
            kind: "material",
            code: "ARMATURA",
            title: "Armatura",
            unit_label: "dona",
            secondary_unit_label: "tonna",
            total_quantity: "100.00",
            total_meters: "0.00",
            used_quantity: "60.00",
            used_meters: "0.00",
            remaining_quantity: "40.00",
            remaining_meters: "0.00",
            secondary_quantity: "10.00",
            remaining_secondary: "4.00",
            total_cost_uzs: "1000000.00",
            paid_uzs: "1000000.00",
            debt_uzs: "0.00",
            size_specs: [],
            route: "/materials/ARMATURA",
          },
        ]}
      />
    </MemoryRouter>
  );
  assert.match(html, /href="\/materials\/ARMATURA"/);
  assert.match(html, /40 dona \(4 tonna\)/);
  assert.doesNotMatch(html, /10 tonna/);
});

test("focusFirstFormField button fallback and trapFocusOnTab keep Tab inside dialog", () => {
  let focused = "";
  const firstBtn = { focus: () => { focused = "first"; } };
  const lastBtn = { focus: () => { focused = "last"; } };
  const container = {
    contains: () => false,
    querySelector: (sel: string) => (sel.includes("button:not([disabled])") ? firstBtn : null),
    querySelectorAll: () => [firstBtn, lastBtn],
  } as unknown as HTMLElement;

  focusFirstFormField(container, true);
  assert.equal(focused, "first");

  const origDoc = globalThis.document;
  globalThis.document = { activeElement: null } as unknown as Document;
  try {
    let prevented = false;
    trapFocusOnTab(container, {
      key: "Tab",
      shiftKey: true,
      preventDefault: () => { prevented = true; },
    } as unknown as KeyboardEvent);
    assert.equal(prevented, true);
    assert.equal(focused, "last");
  } finally {
    globalThis.document = origDoc;
  }
});

test("DashboardPage renders Brigadalar hisob-kitobi, BrigadeCardActions, and project-required QuickCatalogModal", () => {
  const origStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = {
    getItem: (k: string) => (k === "qurilish_dash_tab_v1" ? "brigades" : null),
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  };
  try {
    const qc = new QueryClient();
    qc.setQueryData(["dashboard", null, "", ""], {
      cards: [],
      brigade_cards: [
        {
          brigade_id: 7,
          project: 5,
          project_name: "O'KTAM",
          name: "YURIS O'KTAM AKA",
          leader_name: "",
          specialty: "YURIS",
          phone: "",
          entries_count: 2,
          accrued_uzs: "44000000.00",
          paid_uzs: "5000000.00",
          debt_uzs: "39000000.00",
        },
      ],
      project_comparison: [],
      recent_feed: [],
      today_date: "2026-12-26",
      today_expense_uzs: "0",
      today_cash_expense_uzs: "0",
      today_bank_expense_uzs: "0",
      summary_totals: {
        materials_count: 0,
        materials_total_cost_uzs: "0",
        materials_paid_uzs: "0",
        materials_debt_uzs: "0",
        food_products_count: 0,
        food_total_cost_uzs: "0",
        food_paid_uzs: "0",
        food_debt_uzs: "0",
        payroll_accrued_uzs: "0",
        payroll_paid_uzs: "0",
        payroll_debt_uzs: "0",
        opening_expense_uzs: "0",
        subsequent_expense_uzs: "0",
        extra_expense_uzs: "0",
        houses_count: 0,
        houses_agreed_uzs: "0",
        houses_paid_uzs: "0",
        houses_debt_uzs: "0",
        apartment_allowance_uzs: "0",
        director_taken_uzs: "0",
        director_returned_uzs: "0",
        director_held_uzs: "0",
        debtors_total_uzs: "0",
        debtors_paid_uzs: "0",
        debtors_remaining_uzs: "0",
        total_debt_uzs: "0",
      },
    });
    const dashHtml = renderToStaticMarkup(
      <MemoryRouter>
        <QueryClientProvider client={qc}>
          <DashboardPage />
        </QueryClientProvider>
      </MemoryRouter>
    );
    assert.match(dashHtml, /Brigadalar hisob-kitobi \(UZS\)/);
    assert.match(dashHtml, /YURIS O&#x27;KTAM AKA/);
    assert.doesNotMatch(dashHtml, /Yangi brigada/);

    const actionsHtml = renderToStaticMarkup(
      <BrigadeCardActions
        brigade={{ brigade_id: 7, project: 5, name: "YURIS O'KTAM AKA", debt_uzs: "39000000.00" }}
        selectedProjectId={5}
        onSelect={() => {}}
      />
    );
    assert.match(actionsHtml, /Oylik hisoblash/);
    assert.match(actionsHtml, /Qarzni to&#x27;lash/);

    const modalHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <QuickCatalogModal open={true} kind="brigade" onClose={() => {}} onCreated={() => {}} />
      </QueryClientProvider>
    );
    assert.match(modalHtml, /Yangi brigada qo&#x27;shish/);
    assert.match(modalHtml, /Loyiha \*/);
    assert.doesNotMatch(modalHtml, /Barcha loyihalar \(Umumiy\)/);
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = origStorage;
  }
});
