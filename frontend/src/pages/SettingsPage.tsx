import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Database,
  KeyRound,
  Monitor,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { NumericInput } from "../components/NumericInput";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { clearAllDrafts, countSavedDrafts } from "../utils/drafts";
import { formatMoney, roleLabel } from "../utils/format";
import type { Currency, SystemSettings, User } from "../types";

type SettingsTab = "profile" | "interface" | "company" | "system";

export function SettingsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const prefs = useUIStore((s) => s.prefs);
  const setPref = useUIStore((s) => s.setPref);
  const setSelectedProjectId = useUIStore((s) => s.setSelectedProjectId);
  const wsConnected = useUIStore((s) => s.wsConnected);
  const addToast = useUIStore((s) => s.addToast);

  const isSuperAdmin = user?.role === "SUPERADMIN";
  const initialTabParam = searchParams.get("tab") as SettingsTab | null;
  const [tab, setTab] = useState<SettingsTab>(() => {
    if (
      initialTabParam &&
      (["profile", "interface"].includes(initialTabParam) ||
        (isSuperAdmin && ["company", "system"].includes(initialTabParam)))
    ) {
      return initialTabParam;
    }
    return "profile";
  });
  const [draftCount, setDraftCount] = useState(() => countSavedDrafts());

  // Test-mode reset & demo state (Superadmin only)
  const [resetScope, setResetScope] = useState<"transactions_only" | "full_clean">("transactions_only");
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [switchToReal, setSwitchToReal] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [resetErr, setResetErr] = useState("");

  // Profile state
  const [profileForm, setProfileForm] = useState({
    full_name: user?.full_name ?? "",
    phone: user?.phone ?? "",
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileErr, setProfileErr] = useState("");

  // Password state
  const [pwdForm, setPwdForm] = useState({
    old_password: "",
    new_password: "",
    confirm_password: "",
  });
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdErr, setPwdErr] = useState("");

  // System settings state (Superadmin editable)
  const { data: sysSettings, isLoading: loadingSys, isError: sysError } = useQuery<SystemSettings>({
    queryKey: ["system-settings"],
    queryFn: async () => (await apiClient.get("/auth/settings/")).data,
  });

  const [companyForm, setCompanyForm] = useState({
    company_name: "BinoHisob",
    company_subtitle: "Qurilish nazorati",
    company_phone: "",
    company_address: "",
    company_inn: "",
    default_usd_rate: "12850",
    default_currency: "UZS" as Currency,
    low_stock_alerts_enabled: true,
    allow_operator_cancel: true,
    allow_operator_edit: false,
    period_lock_date: "",
    is_test_mode: true,
  });
  const [savingCompany, setSavingCompany] = useState(false);
  const [companyErr, setCompanyErr] = useState("");

  useEffect(() => {
    const qTab = searchParams.get("tab") as SettingsTab | null;
    if (
      qTab &&
      (["profile", "interface"].includes(qTab) ||
        (isSuperAdmin && ["company", "system"].includes(qTab)))
    ) {
      setTab(qTab);
    }
  }, [searchParams, isSuperAdmin]);

  useEffect(() => {
    if (user) {
      setProfileForm({ full_name: user.full_name || "", phone: user.phone || "" });
    }
  }, [user]);

  useEffect(() => {
    if (sysSettings) {
      setCompanyForm({
        company_name: sysSettings.company_name || "BinoHisob",
        company_subtitle: sysSettings.company_subtitle || "",
        company_phone: sysSettings.company_phone || "",
        company_address: sysSettings.company_address || "",
        company_inn: sysSettings.company_inn || "",
        default_usd_rate: String(Number(sysSettings.default_usd_rate || 12850)),
        default_currency: sysSettings.default_currency || "UZS",
        low_stock_alerts_enabled: Boolean(sysSettings.low_stock_alerts_enabled),
        allow_operator_cancel: Boolean(sysSettings.allow_operator_cancel),
        allow_operator_edit: Boolean(sysSettings.allow_operator_edit),
        period_lock_date: sysSettings.period_lock_date || "",
        is_test_mode: Boolean(sysSettings.is_test_mode),
      });
    }
  }, [sysSettings]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileErr("");
    setSavingProfile(true);
    try {
      const res = await apiClient.patch<User>("/auth/me/", profileForm);
      setUser(res.data);
      addToast("success", "Profil ma'lumotlari saqlandi!");
    } catch (err) {
      setProfileErr(extractErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdErr("");
    if (pwdForm.new_password !== pwdForm.confirm_password) {
      setPwdErr("Yangi parol va tasdiqlash paroli bir-biriga mos emas.");
      return;
    }
    setSavingPwd(true);
    try {
      await apiClient.post("/auth/change-password/", {
        old_password: pwdForm.old_password,
        new_password: pwdForm.new_password,
      });
      setPwdForm({ old_password: "", new_password: "", confirm_password: "" });
      addToast("success", "Parol muvaffaqiyatli yangilandi!");
    } catch (err) {
      setPwdErr(extractErrorMessage(err));
    } finally {
      setSavingPwd(false);
    }
  };

  const handleSaveSystem = async (e: React.FormEvent) => {
    e.preventDefault();
    setCompanyErr("");
    setSavingCompany(true);
    try {
      const res = await apiClient.patch<SystemSettings>("/auth/settings/", {
        ...companyForm,
        period_lock_date: companyForm.period_lock_date || null,
        default_usd_rate: companyForm.default_usd_rate || "12850",
      });
      queryClient.setQueryData(["system-settings"], res.data);
      addToast("success", "Tizim sozlamalari saqlandi!");
    } catch (err) {
      setCompanyErr(extractErrorMessage(err));
    } finally {
      setSavingCompany(false);
    }
  };

  const handleClearDrafts = () => {
    clearAllDrafts();
    setDraftCount(0);
    addToast("info", "Barcha saqlangan forma qoralamalari tozalandi.");
  };

  const handleToggleTestMode = async (nextMode: boolean) => {
    setResetErr("");
    try {
      const res = await apiClient.patch<SystemSettings>("/auth/settings/", {
        is_test_mode: nextMode,
      });
      queryClient.setQueryData(["system-settings"], res.data);
      addToast(
        nextMode ? "warning" : "success",
        nextMode
          ? "Sinov (Test) rejimi yoqildi. Endi bemalol test qilib, so'ngra tozalashingiz mumkin."
          : "Real ish rejimi faollashtirildi. Bazani tasodifiy tozalash bloklandi."
      );
    } catch (err) {
      setResetErr(extractErrorMessage(err));
    }
  };

  const handleLoadDemo = async () => {
    setResetErr("");
    setLoadingDemo(true);
    try {
      const res = await apiClient.post<{ detail: string }>("/auth/settings/load-demo/");
      queryClient.invalidateQueries();
      addToast("success", res.data.detail);
    } catch (err) {
      setResetErr(extractErrorMessage(err));
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleResetTestData = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetErr("");
    setResetting(true);
    try {
      const res = await apiClient.post<{ detail: string }>("/auth/settings/reset-data/", {
        scope: resetScope,
        current_password: resetPassword,
        confirm_text: resetConfirm,
        switch_to_real_mode: switchToReal,
      });
      // Clear saved Operator Desk drafts & project selection so UI starts 100% clean
      clearAllDrafts();
      setDraftCount(0);
      setSelectedProjectId(null);
      setResetPassword("");
      setResetConfirm("");
      queryClient.invalidateQueries();
      addToast("success", res.data.detail);
    } catch (err) {
      setResetErr(extractErrorMessage(err));
    } finally {
      setResetting(false);
    }
  };

  const tabs: { key: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: "profile", label: "Profil va parol", icon: UserIcon },
    { key: "interface", label: "Interfeys", icon: Monitor },
    ...(isSuperAdmin
      ? [
          { key: "company" as SettingsTab, label: "Tashkilot va moliya", icon: Building2 },
          { key: "system" as SettingsTab, label: "Xavfsizlik va tizim", icon: Shield },
        ]
      : []),
  ];

  return (
    <div className="space-y-4 max-w-4xl">
      {/* Header */}
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[17px] font-bold text-slate-900">Sozlanmalar</h1>
          <p className="text-[12px] text-slate-600">
            Shaxsiy profil, parol, ko&apos;rinish parametrlari{isSuperAdmin ? " hamda tashkilot va moliya sozlamalari" : ""}
          </p>
        </div>
        <div className="text-[12px] text-slate-600">
          Rol: <span className="font-semibold text-slate-900">{user ? roleLabel(user.role) : "-"}</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Sozlanmalar bo'limlari">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.key);
                setSearchParams({ tab: t.key });
              }}
              className={active ? "excel-btn-primary" : "excel-btn-secondary"}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Profile & Password */}
      {tab === "profile" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleSaveProfile} className="surface-card p-4 space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-[#E2E8F0]">
              <UserIcon className="w-4 h-4 text-[#107C41]" aria-hidden="true" />
              <h2 className="font-bold text-[14px] text-slate-900">Shaxsiy ma&apos;lumotlar</h2>
            </div>

            <div>
              <label htmlFor="set-username" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Login
              </label>
              <input
                id="set-username"
                name="username"
                type="text"
                autoComplete="username"
                disabled
                value={user?.username ?? ""}
                className="excel-input w-full bg-[#F1F5F9] text-slate-600 cursor-not-allowed"
              />
            </div>

            <div>
              <label htmlFor="set-fullname" className="block text-[12px] font-semibold text-slate-700 mb-1">
                F.I.Sh *
              </label>
              <input
                id="set-fullname"
                name="full_name"
                type="text"
                required
                value={profileForm.full_name}
                onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                className="excel-input w-full"
              />
            </div>

            <div>
              <label htmlFor="set-phone" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Telefon raqami
              </label>
              <NumericInput
                id="set-phone"
                name="phone"
                mode="phone"
                placeholder="+998 90 123 45 67"
                value={profileForm.phone}
                onValueChange={(v) => setProfileForm({ ...profileForm, phone: v })}
                className="excel-input w-full tabular-nums"
              />
            </div>

            {profileErr && (
              <div className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                {profileErr}
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button type="submit" disabled={savingProfile} className="excel-btn-primary">
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{savingProfile ? "Saqlanmoqda..." : "Profilni saqlash"}</span>
              </button>
            </div>
          </form>

          <form onSubmit={handleChangePassword} className="surface-card p-4 space-y-3">
            <input
              type="text"
              name="username"
              autoComplete="username"
              aria-label="Foydalanuvchi nomi"
              value={user?.username ?? ""}
              readOnly
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
            />
            <div className="flex items-center gap-2 pb-2 border-b border-[#E2E8F0]">
              <KeyRound className="w-4 h-4 text-[#107C41]" aria-hidden="true" />
              <h2 className="font-bold text-[14px] text-slate-900">Parolni o&apos;zgartirish</h2>
            </div>

            <div>
              <label htmlFor="set-old-pwd" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Joriy parol *
              </label>
              <input
                id="set-old-pwd"
                name="old_password"
                type="password"
                autoComplete="current-password"
                required
                value={pwdForm.old_password}
                onChange={(e) => setPwdForm({ ...pwdForm, old_password: e.target.value })}
                className="excel-input w-full"
              />
            </div>

            <div>
              <label htmlFor="set-new-pwd" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Yangi parol (kamida 8 belgi) *
              </label>
              <input
                id="set-new-pwd"
                name="new_password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={pwdForm.new_password}
                onChange={(e) => setPwdForm({ ...pwdForm, new_password: e.target.value })}
                className="excel-input w-full"
              />
            </div>

            <div>
              <label htmlFor="set-confirm-pwd" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Yangi parolni tasdiqlang *
              </label>
              <input
                id="set-confirm-pwd"
                name="confirm_password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={pwdForm.confirm_password}
                onChange={(e) => setPwdForm({ ...pwdForm, confirm_password: e.target.value })}
                className="excel-input w-full"
              />
            </div>

            {pwdErr && (
              <div className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                {pwdErr}
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button type="submit" disabled={savingPwd} className="excel-btn-primary">
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{savingPwd ? "Yangilanmoqda..." : "Parolni yangilash"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tab 2: Interface Preferences */}
      {tab === "interface" && (
        <div className="surface-card p-4 space-y-4">
          <div className="pb-2 border-b border-[#E2E8F0]">
            <h2 className="font-bold text-[14px] text-slate-900">Ko&apos;rinish va qulaylik sozlamalari</h2>
            <p className="text-[12px] text-slate-600">
              Ushbu sozlamalar joriy brauzeringizda saqlanadi va darhol qo&apos;llanadi.
            </p>
          </div>

          <div className="divide-y divide-[#E2E8F0]">
            <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-semibold text-[13px] text-slate-900">
                  Barcha summalarda tiyin (.00) ko&apos;rsatish
                </div>
                <div className="text-[12px] text-slate-600">
                  Namuna: <span className="font-semibold tabular-nums text-slate-900">{formatMoney(1250000)} so&apos;m</span>
                </div>
              </div>
              <input
                id="pref-show-decimals"
                name="show_decimals"
                type="checkbox"
                checked={prefs.showDecimals}
                onChange={(e) => setPref("showDecimals", e.target.checked)}
                className="w-4 h-4 accent-[#107C41]"
              />
            </label>

            <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-semibold text-[13px] text-slate-900">Ixcham Excel jadval rejimi</div>
                <div className="text-[12px] text-slate-600">
                  Kichik ekranlarda ko&apos;proq qator ko&apos;rinishi uchun jadval kataklari zichlashtiriladi.
                </div>
              </div>
              <input
                id="pref-compact-tables"
                name="compact_tables"
                type="checkbox"
                checked={prefs.compactTables}
                onChange={(e) => setPref("compactTables", e.target.checked)}
                className="w-4 h-4 accent-[#107C41]"
              />
            </label>

            <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-semibold text-[13px] text-slate-900">Jonli bildirishnomalar (Toast)</div>
                <div className="text-[12px] text-slate-600">
                  Yangi kirim-chiqim yoki kam qoldiq haqida ekranda xabarnoma chiqarish.
                </div>
              </div>
              <input
                id="pref-toast-notifications"
                name="toast_notifications"
                type="checkbox"
                checked={prefs.toastNotifications}
                onChange={(e) => setPref("toastNotifications", e.target.checked)}
                className="w-4 h-4 accent-[#107C41]"
              />
            </label>

            <div className="pt-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[13px] text-slate-900">Saqlangan forma qoralamalari</div>
                <div className="text-[12px] text-slate-600">
                  Operator oynasida tugallanmagan qoralamalar soni: <strong>{draftCount} ta</strong>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearDrafts}
                disabled={draftCount === 0}
                className="excel-btn-secondary text-[#B91C1C]"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Qoralamalarni tozalash</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Company & Finance Settings (Superadmin only) */}
      {tab === "company" && isSuperAdmin && (
        <form onSubmit={handleSaveSystem} className="surface-card p-4 space-y-4">
          <div className="pb-2 border-b border-[#E2E8F0]">
            <h2 className="font-bold text-[14px] text-slate-900">Tashkilot va moliya parametrlari</h2>
            <p className="text-[12px] text-slate-600">
              Kompaniya nomi yon menyu va Excel/PDF hisobot sarlavhalarida, USD kursi esa barcha kiritish formalarida avtomatik qo&apos;llanadi.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sys-company-name" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Tashkilot nomi *
              </label>
              <input
                id="sys-company-name"
                name="company_name"
                type="text"
                required
                value={companyForm.company_name}
                onChange={(e) => setCompanyForm({ ...companyForm, company_name: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="sys-company-subtitle" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Qisqa tavsif (menyu ostida)
              </label>
              <input
                id="sys-company-subtitle"
                name="company_subtitle"
                type="text"
                value={companyForm.company_subtitle}
                onChange={(e) => setCompanyForm({ ...companyForm, company_subtitle: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="sys-company-phone" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Tashkilot telefoni
              </label>
              <NumericInput
                id="sys-company-phone"
                name="company_phone"
                mode="phone"
                placeholder="+998 71 200 00 00"
                value={companyForm.company_phone}
                onValueChange={(v) => setCompanyForm({ ...companyForm, company_phone: v })}
                className="excel-input w-full tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="sys-company-inn" className="block text-[12px] font-semibold text-slate-700 mb-1">
                STIR / INN
              </label>
              <input
                id="sys-company-inn"
                name="company_inn"
                type="text"
                value={companyForm.company_inn}
                onChange={(e) => setCompanyForm({ ...companyForm, company_inn: e.target.value })}
                className="excel-input w-full tabular-nums"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="sys-company-address" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Yuridik manzil
              </label>
              <input
                id="sys-company-address"
                name="company_address"
                type="text"
                value={companyForm.company_address}
                onChange={(e) => setCompanyForm({ ...companyForm, company_address: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#E2E8F0] grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sys-default-currency" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Asosiy valyuta
              </label>
              <select
                id="sys-default-currency"
                name="default_currency"
                value={companyForm.default_currency}
                onChange={(e) =>
                  setCompanyForm({ ...companyForm, default_currency: e.target.value as Currency })
                }
                className="excel-input w-full"
              >
                <option value="UZS">UZS (O&apos;zbek so&apos;mi)</option>
                <option value="USD">USD (AQSh dollari)</option>
              </select>
            </div>
            <div>
              <label htmlFor="sys-usd-rate" className="block text-[12px] font-semibold text-slate-700 mb-1">
                Standart USD kursi (1 USD = UZS) *
              </label>
              <NumericInput
                id="sys-usd-rate"
                name="default_usd_rate"
                mode="rate"
                min={1}
                required
                value={companyForm.default_usd_rate}
                onValueChange={(v) => setCompanyForm({ ...companyForm, default_usd_rate: v })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
          </div>

          {companyErr && (
            <div className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
              {companyErr}
            </div>
          )}

          <div className="pt-2 flex justify-end">
            <button type="submit" disabled={savingCompany} className="excel-btn-primary">
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{savingCompany ? "Saqlanmoqda..." : "Saqlash"}</span>
            </button>
          </div>
        </form>
      )}

      {/* Tab 4: Security & System (Superadmin only) */}
      {tab === "system" && isSuperAdmin && (
        loadingSys ? (
          <div role="status" className="surface-card p-6 text-center text-[13px] text-slate-600">
            Tizim sozlamalari yuklanmoqda...
          </div>
        ) : sysError || !sysSettings ? (
          <div role="alert" className="surface-card border-red-300 bg-red-50 px-4 py-3 text-[13px] text-red-800">
            Tizim sozlamalarini yuklab bo&apos;lmadi. Sahifani yangilab qayta urinib ko&apos;ring.
          </div>
        ) : (
        <div className="space-y-4">
          {/* Test Mode & Reset to Real Production Card */}
          <div className="surface-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
              <div className="flex items-center gap-2">
                {companyForm.is_test_mode ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
                )}
                <h2 className="font-bold text-[14px] text-slate-900">
                  Sinov (Test) rejimi va Real ishga o&apos;tish
                </h2>
              </div>

              <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-[#F8FAFC] p-0.5" role="radiogroup" aria-label="Tizim ish rejimi">
                <button
                  type="button"
                  role="radio"
                  aria-checked={companyForm.is_test_mode}
                  onClick={() => handleToggleTestMode(true)}
                  className={`px-2.5 py-1 rounded text-[12px] font-semibold transition-colors ${
                    companyForm.is_test_mode
                      ? "bg-amber-500 text-white"
                      : "text-slate-700 hover:text-slate-900"
                  }`}
                >
                  Sinov (Test) rejimi
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!companyForm.is_test_mode}
                  onClick={() => handleToggleTestMode(false)}
                  className={`px-2.5 py-1 rounded text-[12px] font-semibold transition-colors ${
                    !companyForm.is_test_mode
                      ? "bg-[#107C41] text-white"
                      : "text-slate-700 hover:text-slate-900"
                  }`}
                >
                  Real ish rejimi
                </button>
              </div>
            </div>

            {resetErr && (
              <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                {resetErr}
              </div>
            )}

            {companyForm.is_test_mode ? (
              <div className="space-y-3">
                <div className="rounded-[5px] border border-amber-300 bg-amber-50/80 px-3 py-2 text-[12px] text-amber-950 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Sinov rejimi faol:</strong> o&apos;zingiz xohlagan test ma&apos;lumotlarni kiritib
                    tizimni sinab ko&apos;ring. Ishonch hosil qilgach, pastdagi tugma orqali test yozuvlarni tozalab
                    Real ishni boshlaysiz.
                  </span>
                  <button
                    type="button"
                    disabled={loadingDemo}
                    onClick={handleLoadDemo}
                    className="excel-btn-secondary text-[12px] shrink-0"
                  >
                    <Database className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{loadingDemo ? "Yuklanmoqda..." : "Namuna (demo) yuklash"}</span>
                  </button>
                </div>

                <form onSubmit={handleResetTestData} className="rounded-[6px] border border-red-200 bg-red-50/40 p-3.5 space-y-3">
                  <div className="font-bold text-[13px] text-[#B91C1C]">
                    Test ma&apos;lumotlarni tozalash (Real ishga tayyorlash)
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[12px]">
                    <label
                      className={`rounded-[5px] border p-2.5 cursor-pointer flex items-start gap-2 ${
                        resetScope === "transactions_only"
                          ? "border-[#107C41] bg-white"
                          : "border-[#CBD5E1] bg-white/70"
                      }`}
                    >
                      <input
                        type="radio"
                        name="reset_scope"
                        value="transactions_only"
                        checked={resetScope === "transactions_only"}
                        onChange={() => setResetScope("transactions_only")}
                        className="mt-0.5 accent-[#107C41]"
                      />
                      <span>
                        <strong className="block text-slate-900">Faqat operatsiyalarni tozalash (Tavsiya)</strong>
                        <span className="text-slate-600">
                          Kirim, sarf, transfer, to&apos;lov, ish haqi, uylar, kvartira puli, tushum va ombor qoldig&apos;i
                          o&apos;chadi ({sysSettings?.system_info?.transactions_count ?? 0} ta yozuv).{" "}
                          <strong>Loyihalar, mahsulotlar, yetkazib beruvchilar va xodimlar saqlanadi.</strong>
                        </span>
                      </span>
                    </label>

                    <label
                      className={`rounded-[5px] border p-2.5 cursor-pointer flex items-start gap-2 ${
                        resetScope === "full_clean"
                          ? "border-[#B91C1C] bg-white"
                          : "border-[#CBD5E1] bg-white/70"
                      }`}
                    >
                      <input
                        type="radio"
                        name="reset_scope"
                        value="full_clean"
                        checked={resetScope === "full_clean"}
                        onChange={() => setResetScope("full_clean")}
                        className="mt-0.5 accent-[#B91C1C]"
                      />
                      <span>
                        <strong className="block text-slate-900">Barchasini 0 dan tozalash</strong>
                        <span className="text-slate-600">
                          Barcha operatsiyalar + test loyihalar, yetkazib beruvchilar, mahsulotlar va boshqa
                          foydalanuvchilar o&apos;chadi. Faqat 11 ta asosiy kategoriya va sizning Superadmin hisobingiz qoladi.
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="reset-password" className="block text-[12px] font-semibold text-slate-700 mb-1">
                        Joriy Superadmin parolingiz *
                      </label>
                      <input
                        id="reset-password"
                        name="reset_password"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                        className="excel-input w-full bg-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="reset-confirm" className="block text-[12px] font-semibold text-slate-700 mb-1">
                        Tasdiqlash uchun <code>TOZALASH</code> deb yozing *
                      </label>
                      <input
                        id="reset-confirm"
                        name="reset_confirm"
                        type="text"
                        required
                        placeholder="TOZALASH"
                        value={resetConfirm}
                        onChange={(e) => setResetConfirm(e.target.value)}
                        className="excel-input w-full bg-white"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-[12px] text-slate-800 cursor-pointer">
                    <input
                      id="reset-switch-real"
                      name="switch_to_real_mode"
                      type="checkbox"
                      checked={switchToReal}
                      onChange={(e) => setSwitchToReal(e.target.checked)}
                      className="w-4 h-4 accent-[#107C41]"
                    />
                    <span>Tozalashdan so&apos;ng avtomatik <strong>Real ish rejimi</strong>ga o&apos;tkazish</span>
                  </label>

                  {resetErr && (
                    <div className="rounded-[5px] border border-[#B91C1C] bg-white text-[#B91C1C] px-3 py-2 text-[12px]">
                      {resetErr}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={resetting || resetConfirm.trim().toUpperCase() !== "TOZALASH" || !resetPassword}
                      className="inline-flex items-center gap-1.5 rounded-[5px] bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold px-3.5 py-1.5 text-[12.5px] disabled:opacity-45 transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {resetting
                          ? "Tozalanmoqda..."
                          : switchToReal
                          ? "Test ma'lumotlarni tozalab, Real ishni boshlash"
                          : "Test ma'lumotlarni tozalash"}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <div className="rounded-[5px] border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-[12.5px] text-emerald-950">
                <strong>Real ish rejimi faol.</strong> Tasodifiy o&apos;chirib yuborishning oldini olish uchun
                bazani tozalash va demo yuklash funksiyalari himoyalangan (bloklangan).
              </div>
            )}
          </div>

          <form onSubmit={handleSaveSystem} className="surface-card p-4 space-y-3">
            <div className="pb-2 border-b border-[#E2E8F0]">
              <h2 className="font-bold text-[14px] text-slate-900">Nazorat va xavfsizlik qoidalari</h2>
            </div>

            {companyErr && (
              <div role="alert" className="rounded-[5px] border border-red-300 bg-red-50 text-red-800 px-3 py-2 text-[12px]">
                {companyErr}
              </div>
            )}

            <div className="divide-y divide-[#E2E8F0]">
              <label className="py-2.5 flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="font-semibold text-[13px] text-slate-900">
                    Omborda kam qoldiq ogohlantirishlari
                  </div>
                  <div className="text-[12px] text-slate-600">
                    Material minimal qoldiq chegarasidan tushganda real-time ogohlantirish yuborish.
                  </div>
                </div>
                <input
                  id="sys-low-stock"
                  name="low_stock_alerts_enabled"
                  type="checkbox"
                  checked={companyForm.low_stock_alerts_enabled}
                  onChange={(e) =>
                    setCompanyForm({ ...companyForm, low_stock_alerts_enabled: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#107C41]"
                />
              </label>

              <label className="py-2.5 flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="font-semibold text-[13px] text-slate-900">
                    Operator o&apos;z yozuvini bekor qila olsin
                  </div>
                  <div className="text-[12px] text-slate-600">
                    O&apos;chirilsa, barcha bekor qilish amallarini faqat Superadmin bajara oladi.
                  </div>
                </div>
                <input
                  id="sys-allow-op-cancel"
                  name="allow_operator_cancel"
                  type="checkbox"
                  checked={companyForm.allow_operator_cancel}
                  onChange={(e) =>
                    setCompanyForm({ ...companyForm, allow_operator_cancel: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#107C41]"
                />
              </label>

              <label className="py-2.5 flex items-center justify-between gap-4 cursor-pointer">
                <div>
                  <div className="font-semibold text-[13px] text-slate-900">
                    Operator mavjud hujjatni tahrirlay olsin
                  </div>
                  <div className="text-[12px] text-slate-600">
                    Yoqilsa, operator faqat o&apos;zi kiritgan va yopilmagan davrdagi hujjatni tahrirlashi mumkin.
                  </div>
                </div>
                <input
                  id="sys-allow-op-edit"
                  name="allow_operator_edit"
                  type="checkbox"
                  checked={companyForm.allow_operator_edit}
                  onChange={(e) =>
                    setCompanyForm({ ...companyForm, allow_operator_edit: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#107C41]"
                />
              </label>

              <div className="py-2.5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-[13px] text-slate-900">
                    Davrni yopish sanasi (Zakrytie perioda)
                  </div>
                  <div className="text-[12px] text-slate-600">
                    Ushbu sana va undan oldingi sanalarda kirim, sarf, to&apos;lov va bekor qilish taqiqlanadi.
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    id="sys-period-lock"
                    name="period_lock_date"
                    type="date"
                    aria-label="Davrni yopish sanasi"
                    value={companyForm.period_lock_date}
                    onChange={(e) =>
                      setCompanyForm({ ...companyForm, period_lock_date: e.target.value })
                    }
                    className="excel-input text-[12px]"
                  />
                  {companyForm.period_lock_date && (
                    <button
                      type="button"
                      onClick={() => setCompanyForm({ ...companyForm, period_lock_date: "" })}
                      className="excel-btn-secondary text-[11px] py-1"
                    >
                      Ochish
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button type="submit" disabled={savingCompany} className="excel-btn-primary">
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{savingCompany ? "Saqlanmoqda..." : "Qoidalarni saqlash"}</span>
              </button>
            </div>
          </form>

          <div className="surface-card p-4 space-y-3">
            <div className="pb-2 border-b border-[#E2E8F0]">
              <h2 className="font-bold text-[14px] text-slate-900">Tizim holati</h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[12px]">
              <div className="rounded-[5px] border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                <div className="text-slate-600">Ma&apos;lumotlar bazasi</div>
                <div className="font-bold text-slate-900 mt-0.5 uppercase">
                  {sysSettings?.system_info?.db_engine ?? "-"}
                </div>
              </div>
              <div className="rounded-[5px] border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                <div className="text-slate-600">Jonli aloqa (WS)</div>
                <div className={`font-bold mt-0.5 ${wsConnected ? "text-[#15803D]" : "text-amber-700"}`}>
                  {wsConnected ? "Ulangan (Jonli)" : "Uzilgan"}
                </div>
              </div>
              <div className="rounded-[5px] border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                <div className="text-slate-600">Faol foydalanuvchilar</div>
                <div className="font-bold text-slate-900 mt-0.5 tabular-nums">
                  {sysSettings?.system_info?.active_users_count ?? 0} ta
                </div>
              </div>
              <div className="rounded-[5px] border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                <div className="text-slate-600">Faol loyihalar</div>
                <div className="font-bold text-slate-900 mt-0.5 tabular-nums">
                  {sysSettings?.system_info?.projects_count ?? 0} ta
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => navigate("/opening-balances")}
                className="excel-btn-primary"
              >
                Boshlang&apos;ich qoldiqlarni kiritish →
              </button>
              <button
                type="button"
                onClick={() => navigate("/admin-panel")}
                className="excel-btn-secondary"
              >
                Loyihalar, xodimlar va yetkazib beruvchilar →
              </button>
              <button
                type="button"
                onClick={() => navigate("/reports")}
                className="excel-btn-secondary"
              >
                Excel / PDF hisobotlar →
              </button>
            </div>
          </div>
        </div>
        )
      )}
    </div>
  );
}
