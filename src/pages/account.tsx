import { useEffect, useState } from "react";
import { Icon, Page, Spinner, Text, useSnackbar } from "zmp-ui";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { adminNotificationService, avatarUrl, billPaymentService, profileService, walletService } from "@/api/services";
import type { AdminNotification, BillPaymentSettings, WalletSummary } from "@/api/pocketbase";
import { readSessionCache, writeSessionCache } from "@/utils/session-cache";
import logo from "@/images/logo.jpg";

type VietQrBank = { code: string; bin: string; name: string; shortName: string; isTransfer: number };
const VIETQR_BANKS_CACHE_KEY = "billiard:vietqr-banks:v1";
const MAX_AVATAR_INPUT = 10 * 1024 * 1024;

async function compressAvatar(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const source = new Image();
    await new Promise<void>((resolve, reject) => {
      source.onload = () => resolve();
      source.onerror = () => reject(new Error("Không thể đọc ảnh này"));
      source.src = url;
    });
    const side = Math.min(source.width, source.height);
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Thiết bị không hỗ trợ nén ảnh");
    context.drawImage(source, (source.width - side) / 2, (source.height - side) / 2, side, side, 0, 0, 512, 512);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size > 1024 * 1024) throw new Error("Không thể nén ảnh xuống dung lượng phù hợp");
    return new File([blob], "anh-dai-dien.jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

const PAGE_CLASS =
  "flex flex-col bg-white pb-[calc(env(safe-area-inset-bottom,0px)+96px)] dark:bg-black";

function AccountPage() {
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [paymentSettings, setPaymentSettings] = useState<BillPaymentSettings>({ bankId: "", accountNumber: "", accountName: "", tingeeVirtualAccount: "" });
  const [paymentSettingsLoading, setPaymentSettingsLoading] = useState(false);
  const [paymentSettingsError, setPaymentSettingsError] = useState("");
  const [savingPaymentSettings, setSavingPaymentSettings] = useState(false);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [banks, setBanks] = useState<VietQrBank[]>([]);
  const [banksLoading, setBanksLoading] = useState(true);
  const [banksError, setBanksError] = useState("");
  const [avatarSaving, setAvatarSaving] = useState(false);
  const navigate = useNavigate();
  const { openSnackbar } = useSnackbar();

  useEffect(() => {
    if (!isAuthenticated) {
      setWallet(null);
      return;
    }
    let active = true;
    const refreshWallet = () => walletService.getMine().then((summary) => {
      if (active) setWallet(summary);
    }).catch(() => {});
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshWallet();
    };
    void refreshWallet();
    const timer = window.setInterval(refreshWhenVisible, 60000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") return;
    let active = true;
    setPaymentSettingsLoading(true);
    billPaymentService.getSettings().then((settings) => {
      if (active) setPaymentSettings(settings);
    }).catch((error) => {
      if (active) setPaymentSettingsError(error?.response?.message || error?.message || "Không thể tải tài khoản nhận tiền");
    }).then(() => {
      if (active) setPaymentSettingsLoading(false);
    });
    return () => { active = false; };
  }, [isAuthenticated, user?.id, user?.role]);

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") return;
    let active = true;
    const loadNotifications = () => adminNotificationService.list().then((result) => { if (active) setNotifications(result.items); }).catch(() => {});
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, [isAuthenticated, user?.role]);

  useEffect(() => {
    if (!isAuthenticated || user?.role !== "admin") {
      setBanksLoading(false);
      return;
    }
    let active = true;
    const cachedBanks = readSessionCache<VietQrBank[]>(VIETQR_BANKS_CACHE_KEY, 24 * 60 * 60 * 1000);
    if (cachedBanks) setBanks(cachedBanks);
    setBanksLoading(!cachedBanks);
    setBanksError("");
    fetch("https://api.vietqr.io/v2/banks").then(async (response) => {
      if (!response.ok) throw new Error("Không thể tải danh sách ngân hàng");
      return response.json() as Promise<{ data?: VietQrBank[] }>;
    }).then(({ data }) => {
      const supportedBanks = (Array.isArray(data) ? data : [])
        .filter((bank) => bank.isTransfer === 1 && /^\d{6}$/.test(String(bank.bin ?? "")) && /ngân hàng|tmcp|\bbank\b/i.test(String(bank.name ?? "").normalize("NFC")))
        .sort((a, b) => String(a.shortName ?? "").localeCompare(String(b.shortName ?? ""), "vi"));
      if (!supportedBanks.length) throw new Error("Danh sách ngân hàng VietQR trống");
      if (active) {
        writeSessionCache(VIETQR_BANKS_CACHE_KEY, supportedBanks);
        setBanks(supportedBanks);
      }
    }).catch(() => {
      if (active && !cachedBanks) setBanksError("Không tải được danh sách ngân hàng VietQR. Hãy kiểm tra kết nối rồi tải lại trang.");
    }).finally(() => {
      if (active) setBanksLoading(false);
    });
    return () => { active = false; };
  }, [isAuthenticated, user?.role]);

  const paymentBankId = String(paymentSettings.bankId ?? "");
  const selectedBank = banks.find((bank) => paymentBankId && (bank.bin === paymentBankId || String(bank.code ?? "").toLowerCase() === paymentBankId.toLowerCase()));
  const hasPaymentDetails = !!(paymentSettings.bankId || paymentSettings.accountNumber || paymentSettings.accountName);

  const savePaymentSettings = async () => {
    setSavingPaymentSettings(true);
    setPaymentSettingsError("");
    try {
      setPaymentSettings(await billPaymentService.saveSettings({ ...paymentSettings, bankId: selectedBank?.bin || "" }));
      openSnackbar({ text: "Đã lưu tài khoản nhận tiền QR", type: "success", position: "top" });
    } catch (error: any) {
      const message = error?.response?.message || error?.response?.data?.error || error?.message || "Không thể lưu tài khoản nhận tiền";
      setPaymentSettingsError(message);
      openSnackbar({ text: message, type: "error", position: "top" });
    } finally {
      setSavingPaymentSettings(false);
    }
  };

  const handleLogout = () => {
    logout();
    openSnackbar({
      text: "Đã đăng xuất",
      type: "success",
      position: "top",
    });
    navigate("/login");
  };

  const updateAvatar = async (file?: File) => {
    if (!file || !user) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > MAX_AVATAR_INPUT) {
      openSnackbar({ text: "Ảnh phải là JPG, PNG hoặc WebP và không vượt quá 10 MB", type: "warning", position: "top" });
      return;
    }
    setAvatarSaving(true);
    try {
      await profileService.updateAvatar(user.id, await compressAvatar(file));
      openSnackbar({ text: "Đã cập nhật ảnh đại diện", type: "success", position: "top" });
    } catch (error: any) {
      openSnackbar({ text: error?.response?.message || error?.message || "Không thể cập nhật ảnh đại diện", type: "error", position: "top" });
    } finally {
      setAvatarSaving(false);
    }
  };

  if (isLoading) {
    return (
      <Page className={PAGE_CLASS + " items-center justify-center"}>
        <Spinner />
      </Page>
    );
  }

  if (!isAuthenticated || !user) {
    navigate("/login");
    return null;
  }

  return (
    <Page className={PAGE_CLASS}>
      <div className="h-[104px] shrink-0">
        <header className="h2-glass-surface fixed inset-x-0 top-0 z-30 flex w-full items-center gap-3 rounded-b-2xl border-b border-orange-100 px-4 pb-3 pt-11">
          <label className={`relative h-12 w-12 shrink-0 ${avatarSaving ? "cursor-wait opacity-60" : "cursor-pointer"}`} aria-label="Đổi ảnh đại diện">
            <img src={avatarUrl(user) || logo} alt={`Ảnh đại diện của ${user.fullname || user.username}`} className="h-12 w-12 rounded-full object-cover shadow-md" />
            <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-700 text-white"><Icon icon="zi-camera" size={12} /></span>
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={avatarSaving} className="sr-only" onChange={(event) => { void updateAvatar(event.target.files?.[0]); event.currentTarget.value = ""; }} />
          </label>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Text.Title size="small" className="truncate text-slate-900">
              {user.fullname || user.username}
            </Text.Title>
            {user.email && (
              <Text
                size="xSmall"
                className="truncate text-slate-600"
              >
                {user.email}
              </Text>
            )}
            <div className="flex flex-wrap gap-2">
              {user.role === "admin" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#e8ba02]/15 px-2 py-1 text-[11px] font-semibold text-[#8a6d00]">
                  <Icon icon="zi-star-solid" size={12} />
                  Admin
                </span>
              )}
              {user.verified && (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-500/15 px-2 py-1 text-[11px] font-semibold text-green-700">
                  <Icon icon="zi-check-circle-solid" size={12} />
                  Đã xác thực
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Đăng xuất"
            className="flex shrink-0 items-center gap-1 py-1 text-red-500"
          >
            <Icon icon="zi-leave" />
            <Text size="xSmall">Đăng xuất</Text>
          </button>
        </header>
      </div>

      <div className="flex-1">
        <div className="px-4 py-4">
          <Text.Title size="small">Thông tin tài khoản</Text.Title>

          <div className="mt-4 space-y-3">
            <section className="rounded-2xl bg-slate-50 p-4 dark:bg-white/10">
              <button type="button" onClick={() => navigate("/account/wallet")} className="w-full text-left">
                <div className="flex items-center justify-between"><Text size="small">Tài khoản chính</Text><Text size="small" className="font-semibold text-green-600">{(wallet?.mainBalance || 0).toLocaleString("vi-VN")}đ</Text></div>
                <div className="mt-3 flex items-center justify-between"><Text size="small">Tài khoản khuyến mại</Text><Text size="small" className="font-semibold text-orange-500">{(wallet?.promoBalance || 0).toLocaleString("vi-VN")}đ</Text></div>
              </button>
              <div className="mt-3 flex items-center justify-between gap-3">
                <Text size="xSmall" className="text-[#767a7f]">Xem chi tiết và lịch sử ví</Text>
                <button type="button" onClick={() => navigate("/account/wallet?topup=1")} className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg bg-green-600 px-3 text-sm font-semibold text-white">
                  <Icon icon="zi-plus" size={16} />
                  Nạp tiền
                </button>
              </div>
            </section>
            <button type="button" onClick={() => navigate("/account/xu")} className="flex w-full items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-left dark:border-amber-900 dark:bg-amber-950/30">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700"><Icon icon="zi-star-solid" /></span>
              <span className="min-w-0 flex-1"><Text size="small" className="font-semibold">Xu thưởng</Text><Text size="xSmall" className="mt-1 block text-slate-600 dark:text-slate-300">Điểm danh, giới thiệu bạn bè và đổi quà</Text></span>
              <Icon icon="zi-chevron-right" className="shrink-0 text-slate-500" />
            </button>
            <div className="flex items-center justify-between py-3 border-b border-black/5 dark:border-white/10">
              <Text size="small" className="text-[#767a7f] dark:text-[#8f9499]">
                Tên đăng nhập
              </Text>
              <Text size="small">{user.username}</Text>
            </div>

            {user.phone && (
              <div className="flex items-center justify-between py-3 border-b border-black/5 dark:border-white/10">
                <Text size="small" className="text-[#767a7f] dark:text-[#8f9499]">Số điện thoại</Text>
                <Text size="small">{user.phone}</Text>
              </div>
            )}

            {user.email && (
              <div className="flex items-center justify-between py-3 border-b border-black/5 dark:border-white/10">
                <Text size="small" className="text-[#767a7f] dark:text-[#8f9499]">
                  Email
                </Text>
                <Text size="small">{user.email}</Text>
              </div>
            )}

            <div className="flex items-center justify-between py-3 border-b border-black/5 dark:border-white/10">
              <Text size="small" className="text-[#767a7f] dark:text-[#8f9499]">
                Vai trò
              </Text>
              <Text size="small" className="capitalize">
                {user.role || "user"}
              </Text>
            </div>

          </div>
          {user.role === "admin" && <section className="mt-5 space-y-3 border-t border-black/5 pt-4 dark:border-white/10">
            <div><Text.Title size="small">Tài khoản nhận tiền</Text.Title><Text size="xSmall" className="mt-1 block text-[#767a7f] dark:text-[#8f9499]">Dùng chung VA Tingee cho thanh toán bill và nạp ví; nội dung chuyển khoản sẽ phân loại giao dịch.</Text></div>
            {paymentSettingsLoading ? <div className="flex justify-center py-4"><Spinner /></div> : <>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Ngân hàng nhận tiền (BIN VietQR)<select value={selectedBank?.bin || ""} onChange={(event) => setPaymentSettings((current) => ({ ...current, bankId: event.target.value }))} disabled={banksLoading || !banks.length} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white"><option value="">{banksLoading ? "Đang tải ngân hàng..." : "Chọn ngân hàng"}</option>{banks.map((bank) => <option key={bank.bin} value={bank.bin}>{bank.shortName} · {bank.bin}</option>)}</select></label>
              {banksError && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{banksError}</div>}
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Số tài khoản<input autoComplete="off" inputMode="numeric" value={paymentSettings.accountNumber} onChange={(event) => setPaymentSettings((current) => ({ ...current, accountNumber: event.target.value }))} placeholder="Số tài khoản nhận tiền" className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" /></label>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Tên chủ tài khoản<input autoComplete="off" value={paymentSettings.accountName} onChange={(event) => setPaymentSettings((current) => ({ ...current, accountName: event.target.value }))} placeholder="Tên in trên tài khoản ngân hàng" className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" /></label>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Tài khoản ảo Tingee dùng cho bill<input autoComplete="off" value={paymentSettings.tingeeVirtualAccount} onChange={(event) => setPaymentSettings((current) => ({ ...current, tingeeVirtualAccount: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") }))} placeholder="Ví dụ: V3SMS1514759797" className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" /><span className="mt-1 block text-xs text-slate-500">Tingee sẽ đọc giao dịch thanh toán bill qua tài khoản ảo này.</span></label>
              {paymentSettingsError && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{paymentSettingsError}</div>}
              <button type="button" disabled={savingPaymentSettings || banksLoading || (hasPaymentDetails && !selectedBank)} onClick={() => void savePaymentSettings()} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-60">{savingPaymentSettings && <Spinner />}Lưu tài khoản nhận tiền</button>
            </>}
          </section>}
          {user.role === "admin" && notifications.length > 0 && <section className="mt-5 space-y-2 border-t border-amber-200 pt-4"><div className="flex items-center justify-between"><Text.Title size="small">Thông báo thanh toán</Text.Title><span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">{notifications.length} mới</span></div>{notifications.map((item) => <button key={item.id} type="button" onClick={async () => { try { await adminNotificationService.markRead(item.id); setNotifications((current) => current.filter((notification) => notification.id !== item.id)); if (item.referenceId) navigate(`/bills/${item.referenceId}`); } catch (error: any) { openSnackbar({ text: error?.response?.message || error?.response?.data?.error || "Không thể mở thông báo này", type: "error", position: "top" }); } }} className="w-full rounded-lg border border-amber-200 bg-amber-50 p-3 text-left"><Text size="small" className="font-semibold text-amber-950">{item.title}</Text><Text size="xSmall" className="mt-1 block text-amber-900">{item.body}</Text></button>)}</section>}
          {user.role === "admin" && <button type="button" onClick={() => navigate("/admin/registration")} className="mt-4 flex w-full items-center justify-between rounded-lg border border-green-200 px-4 py-3 text-left text-green-700"><span>Duyệt tài khoản</span><Icon icon="zi-arrow-right" /></button>}
          {user.role === "admin" && <button type="button" onClick={() => navigate("/admin")} className="mt-4 flex w-full items-center justify-between rounded-lg border border-emerald-200 px-4 py-3 text-left text-emerald-800"><span>Dashboard quản trị</span><Icon icon="zi-arrow-right" /></button>}
          {user.role === "admin" && <button type="button" onClick={() => navigate("/admin/wallets")} className="mt-4 flex w-full items-center justify-between rounded-xl border border-green-200 px-4 py-3 text-left text-green-700"><span>Quản lý ví user</span><Icon icon="zi-arrow-right" /></button>}
          {user.role === "admin" && <button type="button" onClick={() => navigate("/admin/xu")} className="mt-3 flex w-full items-center justify-between rounded-lg border border-amber-200 px-4 py-3 text-left text-amber-800"><span>Quản lý Xu</span><Icon icon="zi-arrow-right" /></button>}
          {user.role === "admin" && <button type="button" onClick={() => navigate("/admin/promotions")} className="mt-3 flex w-full items-center justify-between rounded-lg border border-emerald-200 px-4 py-3 text-left text-emerald-800"><span>Chương trình khuyến mại</span><Icon icon="zi-arrow-right" /></button>}
        </div>
      </div>

    </Page>
  );
}

export default AccountPage;
