import { useEffect, useState } from "react";
import { Page, Spinner, Text, useSnackbar } from "zmp-ui";
import {
  luckySpinService,
  type LuckySpinCampaign,
  type LuckySpinClaimStatus,
  type LuckySpinPrize,
  type LuckySpinResult,
} from "@/api/services";
import { useAuth } from "@/contexts/AuthContext";

const dateInput = (date: Date) => {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
};
const blank = (): LuckySpinPrize => ({
  name: "",
  description: "",
  probability: 0,
  stock: 0,
});
const labels: Record<LuckySpinClaimStatus, string> = {
  unclaimed: "Chưa nhận",
  processing: "Đang xử lý",
  claimed: "Đã nhận",
};

export default function AdminLuckySpinPage() {
  const { user } = useAuth();
  const { openSnackbar } = useSnackbar();
  const [campaign, setCampaign] = useState<LuckySpinCampaign | null>(null);
  const [results, setResults] = useState<LuckySpinResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    won: 0,
    unclaimed: 0,
    processing: 0,
    claimed: 0,
    prizes: [] as { name: string; count: number }[],
  });
  const [filters, setFilters] = useState<{
    from: string;
    to: string;
    campaignId: string;
    claimStatus: "" | LuckySpinClaimStatus;
  }>({ from: "", to: "", campaignId: "", claimStatus: "" });
  const [form, setForm] = useState({
    name: "Quay số may mắn",
    active: true,
    startAt: dateInput(new Date()),
    endAt: dateInput(new Date(Date.now() + 30 * 86400000)),
    minAmount: "0",
    minMinutes: "0",
    prizes: [blank()] as LuckySpinPrize[],
  });
  const load = async () => {
    try {
      const data = await luckySpinService.adminGet(filters);
      const nextResults = data.results || [];
      const fallbackStats = {
        total: nextResults.length,
        won: nextResults.filter((item) => item.status === "won").length,
        unclaimed: nextResults.filter(
          (item) =>
            item.status === "won" &&
            (item.claimStatus || "unclaimed") === "unclaimed",
        ).length,
        processing: nextResults.filter(
          (item) => item.claimStatus === "processing",
        ).length,
        claimed: nextResults.filter((item) => item.claimStatus === "claimed")
          .length,
        prizes: Object.entries(
          nextResults
            .filter((item) => item.status === "won")
            .reduce<Record<string, number>>((counts, item) => {
              counts[item.prizeName] = (counts[item.prizeName] || 0) + 1;
              return counts;
            }, {}),
        ).map(([name, count]) => ({ name, count })),
      };
      setCampaign(data.campaign);
      setResults(nextResults);
      setStats(data.stats || fallbackStats);
      setSelected([]);
      if (data.campaign)
        setForm({
          ...data.campaign,
          minAmount: String(data.campaign.minAmount),
          minMinutes: String(data.campaign.minMinutes),
          prizes: data.campaign.prizes,
        });
    } catch (reason: any) {
      openSnackbar({
        text: reason?.response?.data?.error || "Không thể tải cấu hình",
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (user?.role === "admin") void load();
  }, [user?.role]);
  if (user?.role !== "admin") return null;
  const total = form.prizes.reduce(
    (sum, prize) => sum + Number(prize.probability || 0),
    0,
  );
  const filteredIds = results.map((item) => item.id);
  const allSelected =
    filteredIds.length > 0 &&
    filteredIds.every((id) => selected.includes(id));
  const updatePrize = (index: number, value: Partial<LuckySpinPrize>) =>
    setForm({
      ...form,
      prizes: form.prizes.map((prize, itemIndex) =>
        itemIndex === index ? { ...prize, ...value } : prize,
      ),
    });
  const save = async () => {
    const start = new Date(form.startAt);
    const end = new Date(form.endAt);
    if (
      !form.name.trim() ||
      start >= end ||
      !form.prizes.length ||
      form.prizes.some(
        (prize) =>
          !prize.name.trim() || prize.probability < 0 || prize.stock < 0,
      ) ||
      total > 100
    ) {
      openSnackbar({
        text: "Vui lòng kiểm tra cấu hình chương trình và phần thưởng",
        type: "warning",
      });
      return;
    }
    setSaving(true);
    try {
      await luckySpinService.save({
        name: form.name.trim(),
        active: form.active,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        minAmount: Number(form.minAmount) || 0,
        minMinutes: Number(form.minMinutes) || 0,
        productIds: [],
        prizes: form.prizes,
      });
      openSnackbar({ text: "Đã lưu chương trình quay số", type: "success" });
      await load();
    } catch (reason: any) {
      openSnackbar({
        text: reason?.response?.data?.error || "Không thể lưu cấu hình",
        type: "error",
      });
    } finally {
      setSaving(false);
    }
  };
  const bulkStatus = async (claimStatus: LuckySpinClaimStatus) => {
    try {
      await luckySpinService.updateClaimStatus(selected, claimStatus);
      openSnackbar({ text: "Đã cập nhật trạng thái", type: "success" });
      await load();
    } catch (reason: any) {
      openSnackbar({
        text: reason?.response?.data?.error || "Không thể cập nhật trạng thái",
        type: "error",
      });
    }
  };
  const selectAllControl = (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={allSelected}
        disabled={!filteredIds.length}
        onChange={(e) => setSelected(e.target.checked ? filteredIds : [])}
      />
      Chọn tất cả danh sách
    </label>
  );
  return (
    <Page className="min-h-screen bg-slate-50 pb-24">
      <main className="mx-auto w-full max-w-4xl space-y-4 px-4 py-4">
        <Text.Title size="small">Quay số may mắn</Text.Title>
        {loading ? (
          <Spinner />
        ) : (
          <>
            <section className="space-y-3 rounded-xl border bg-white p-4">
              <Text.Title size="small">Cấu hình chương trình</Text.Title>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="min-h-11 w-full rounded-lg border px-3"
                placeholder="Tên chương trình"
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) =>
                    setForm({ ...form, active: e.target.checked })
                  }
                />
                Đang bật
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="datetime-local"
                  value={form.startAt}
                  onChange={(e) =>
                    setForm({ ...form, startAt: e.target.value })
                  }
                  className="min-h-11 rounded border px-2"
                />
                <input
                  type="datetime-local"
                  value={form.endAt}
                  onChange={(e) => setForm({ ...form, endAt: e.target.value })}
                  className="min-h-11 rounded border px-2"
                />
              </div>
            </section>
            <section className="space-y-3 rounded-xl border bg-white p-4">
              <div className="flex justify-between">
                <Text.Title size="small">Phần thưởng</Text.Title>
                <span>Tổng tỷ lệ {total}%</span>
              </div>
              {form.prizes.map((prize, index) => (
                <div
                  key={index}
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                >
                  <input
                    placeholder="Tên giải"
                    value={prize.name}
                    onChange={(e) =>
                      updatePrize(index, { name: e.target.value })
                    }
                    className="min-h-10 rounded border px-2"
                  />
                  <input
                    type="number"
                    value={prize.probability}
                    onChange={(e) =>
                      updatePrize(index, {
                        probability: Number(e.target.value),
                      })
                    }
                    className="min-h-10 rounded border px-2"
                  />
                  <input
                    type="number"
                    value={prize.stock}
                    onChange={(e) =>
                      updatePrize(index, { stock: Number(e.target.value) })
                    }
                    className="min-h-10 rounded border px-2"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        prizes: form.prizes.filter((_, i) => i !== index),
                      })
                    }
                    className="rounded border text-rose-700"
                  >
                    Xóa
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setForm({ ...form, prizes: [...form.prizes, blank()] })
                }
                className="min-h-10 rounded border px-3"
              >
                Thêm phần thưởng
              </button>
              <button
                type="button"
                disabled={saving || total > 100}
                onClick={() => void save()}
                className="min-h-11 w-full rounded bg-emerald-700 text-white"
              >
                {saving ? "Đang lưu..." : "Lưu cấu hình"}
              </button>
            </section>
            <section className="space-y-3 rounded-xl border bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <Text.Title size="small">Danh sách đã thưởng</Text.Title>
                {selectAllControl}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <input
                  type="date"
                  value={filters.from}
                  onChange={(e) =>
                    setFilters({ ...filters, from: e.target.value })
                  }
                  className="min-h-10 rounded border px-2"
                />
                <input
                  type="date"
                  value={filters.to}
                  onChange={(e) =>
                    setFilters({ ...filters, to: e.target.value })
                  }
                  className="min-h-10 rounded border px-2"
                />
                <select
                  value={filters.campaignId}
                  onChange={(e) =>
                    setFilters({ ...filters, campaignId: e.target.value })
                  }
                  className="min-h-10 rounded border px-2"
                >
                  <option value="">Tất cả chương trình</option>
                  {campaign && (
                    <option value={campaign.id}>{campaign.name}</option>
                  )}
                </select>
                <select
                  value={filters.claimStatus}
                  onChange={(e) =>
                    setFilters({
                      ...filters,
                      claimStatus: e.target.value as typeof filters.claimStatus,
                    })
                  }
                  className="min-h-10 rounded border px-2"
                >
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(labels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void load()}
                className="min-h-10 rounded bg-slate-800 px-3 text-white"
              >
                Lọc danh sách
              </button>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[
                  ["Tổng lượt", stats.total],
                  ["Trúng", stats.won],
                  ["Chưa nhận", stats.unclaimed],
                  ["Đang xử lý", stats.processing],
                  ["Đã nhận", stats.claimed],
                ].map(([label, count]) => (
                  <span
                    key={String(label)}
                    className="rounded bg-slate-50 p-3 text-sm"
                  >
                    {label} <b>{count}</b>
                  </span>
                ))}
              </div>
              <div className="rounded border p-3 text-sm">
                {stats.prizes.map((prize) => (
                  <span key={prize.name} className="mr-3">
                    {prize.name}: <b>{prize.count}</b>
                  </span>
                ))}
              </div>
              {selected.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(labels).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() =>
                        void bulkStatus(value as LuckySpinClaimStatus)
                      }
                      className="min-h-10 rounded border px-3"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <div className="space-y-2">
                {results.map((item) => (
                  <label
                    key={item.id}
                    className="flex justify-between gap-3 rounded border p-3 text-sm"
                  >
                    <span className="flex min-w-0 gap-2">
                      <input
                        type="checkbox"
                        checked={selected.includes(item.id)}
                        disabled={false}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, item.id]
                              : selected.filter((id) => id !== item.id),
                          )
                        }
                      />
                      <span className="truncate">
                        {item.prizeName || "Chưa quay"} ·{" "}
                        {item.prizeCode || item.billId}
                      </span>
                    </span>
                    <span>
                      {item.status !== "won"
                        ? "Không trúng"
                        : labels[item.claimStatus]}
                    </span>
                  </label>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </Page>
  );
}
