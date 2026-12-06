import { useEffect, useState } from "react";
import { Box, Icon, Page, Sheet, Spinner, Text, useSnackbar } from "zmp-ui";
import { Navigate } from "react-router-dom";

import { avatarUrl, newsAdminService, newsImageUrl } from "@/api/services";
import type { NewsBlockedAccount, NewsPost, NewsPostStatus } from "@/api/pocketbase";
import AdminNav from "@/components/admin-nav";
import { useAuth } from "@/contexts/AuthContext";
import { formatVietnamDateTime } from "@/utils/format";
import logo from "@/images/logo.jpg";

type Tab = NewsPostStatus | "blocked";
type Action = { type: "reject" | "block"; post: NewsPost } | null;
const messageOf = (error: any) => error?.response?.data?.message || error?.response?.data?.error || error?.response?.message || error?.message || "Không thể thực hiện thao tác";
const tabs: { value: Tab; label: string }[] = [{ value: "pending", label: "Chờ duyệt" }, { value: "published", label: "Đã đăng" }, { value: "rejected", label: "Đã từ chối" }, { value: "blocked", label: "Bị chặn" }];

export default function AdminNewsPage() {
  const { user } = useAuth();
  const { openSnackbar } = useSnackbar();
  const [tab, setTab] = useState<Tab>("pending");
  const [posts, setPosts] = useState<NewsPost[]>([]);
  const [accounts, setAccounts] = useState<NewsBlockedAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [action, setAction] = useState<Action>(null);
  const [reason, setReason] = useState("");

  const load = async (nextTab = tab) => {
    setLoading(true);
    try {
      if (nextTab === "blocked") { setAccounts((await newsAdminService.blockedAccounts()).items); setPosts([]); }
      else { setPosts((await newsAdminService.list(nextTab)).items); setAccounts([]); }
    } catch (error) { openSnackbar({ text: messageOf(error), type: "error", position: "top" }); }
    finally { setLoading(false); }
  };

  useEffect(() => { if (user?.role === "admin") void load(tab); }, [user?.role, tab]);

  const approve = async (post: NewsPost) => {
    setSaving(true);
    try { await newsAdminService.approve(post.id); setPosts((current) => current.filter((item) => item.id !== post.id)); openSnackbar({ text: "Đã duyệt và đăng bài viết", type: "success", position: "top" }); }
    catch (error) { openSnackbar({ text: messageOf(error), type: "error", position: "top" }); }
    finally { setSaving(false); }
  };

  const submitAction = async () => {
    if (!action || !reason.trim()) return;
    setSaving(true);
    try {
      if (action.type === "reject") { await newsAdminService.reject(action.post.id, reason.trim()); setPosts((current) => current.filter((item) => item.id !== action.post.id)); openSnackbar({ text: "Đã từ chối bài viết", type: "success", position: "top" }); }
      else { await newsAdminService.blockAccount(action.post.author.id, true, reason.trim()); openSnackbar({ text: "Đã chặn hoạt động bảng tin của tài khoản", type: "success", position: "top" }); }
      setAction(null); setReason("");
    } catch (error) { openSnackbar({ text: messageOf(error), type: "error", position: "top" }); }
    finally { setSaving(false); }
  };

  const removePost = async (post: NewsPost) => {
    if (!window.confirm("Xóa vĩnh viễn bài viết này cùng bình luận và lượt tim?")) return;
    setSaving(true);
    try { await newsAdminService.remove(post.id); setPosts((current) => current.filter((item) => item.id !== post.id)); openSnackbar({ text: "Đã xóa bài viết", type: "success", position: "top" }); }
    catch (error) { openSnackbar({ text: messageOf(error), type: "error", position: "top" }); }
    finally { setSaving(false); }
  };

  const unblock = async (account: NewsBlockedAccount) => {
    if (!window.confirm(`Mở chặn bảng tin cho ${account.fullname || account.username}?`)) return;
    setSaving(true);
    try { await newsAdminService.blockAccount(account.id, false); setAccounts((current) => current.filter((item) => item.id !== account.id)); openSnackbar({ text: "Đã mở chặn tài khoản", type: "success", position: "top" }); }
    catch (error) { openSnackbar({ text: messageOf(error), type: "error", position: "top" }); }
    finally { setSaving(false); }
  };

  if (user?.role !== "admin") return <Navigate to="/" replace />;

  return <Page className="min-h-screen bg-slate-50 pb-[calc(env(safe-area-inset-bottom,0px)+96px)]">
    <AdminNav />
    <main className="mx-auto w-full max-w-3xl space-y-4 px-3 py-4 sm:px-4">
      <header><Text.Title size="small" className="text-slate-900">Kiểm duyệt bảng tin</Text.Title><Text size="xSmall" className="mt-1 block text-slate-500">Duyệt bài, xử lý nội dung vi phạm và giới hạn tài khoản trong cửa hàng.</Text></header>
      <div role="tablist" className="flex gap-1 overflow-x-auto rounded-xl bg-slate-200 p-1">{tabs.map((item) => <button key={item.value} role="tab" aria-selected={tab === item.value} onClick={() => setTab(item.value)} className={`min-h-10 shrink-0 rounded-lg px-3 text-sm font-semibold ${tab === item.value ? "bg-white text-emerald-800 shadow-sm" : "text-slate-600"}`}>{item.label}</button>)}</div>
      {loading ? <div className="flex justify-center py-16"><Spinner /></div> : tab === "blocked" ? accounts.length === 0 ? <Empty text="Chưa có tài khoản nào bị chặn trên bảng tin." /> : <div className="space-y-3">{accounts.map((account) => <article key={account.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start gap-3"><img src={avatarUrl(account) || logo} alt={`Ảnh đại diện của ${account.fullname || account.username}`} loading="lazy" className="h-10 w-10 shrink-0 rounded-full object-cover" /><div className="min-w-0 flex-1"><p className="font-semibold text-slate-900">{account.fullname || account.username}</p><p className="mt-1 text-xs text-slate-500">@{account.username} · {account.role === "staff" ? "Nhân viên" : "Khách hàng"}</p><p className="mt-2 text-sm text-slate-700"><strong>Lý do:</strong> {account.reason}</p>{account.blockedAt && <p className="mt-1 text-xs text-slate-500">Chặn lúc {formatVietnamDateTime(account.blockedAt)}</p>}</div></div><button disabled={saving} onClick={() => void unblock(account)} className="mt-3 min-h-10 w-full rounded-lg border border-emerald-300 text-sm font-semibold text-emerald-800 disabled:opacity-50">Mở chặn</button></article>)}</div> : posts.length === 0 ? <Empty text={`Không có bài viết ${tab === "pending" ? "chờ duyệt" : tab === "published" ? "đã đăng" : "bị từ chối"}.`} /> : <div className="space-y-3">{posts.map((post) => <article key={post.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="space-y-2 p-4"><div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><img src={avatarUrl(post.author) || logo} alt={`Ảnh đại diện của ${post.author.name}`} loading="lazy" className="h-10 w-10 shrink-0 rounded-full object-cover" /><div className="min-w-0"><p className="truncate font-semibold text-slate-900">{post.author.name}</p><p className="mt-0.5 text-xs text-slate-500">{post.author.role === "admin" ? "Admin" : post.author.role === "staff" ? "Nhân viên" : "Khách hàng"} · {formatVietnamDateTime(post.created)}</p></div></div><span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{post.commentCount} bình luận · {post.likeCount} tim</span></div><p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">{post.content}</p>{post.rejectionReason && <div className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800"><strong>Lý do từ chối:</strong> {post.rejectionReason}</div>}</div>{post.image && <img src={newsImageUrl(post)} alt="Ảnh bài viết cần kiểm duyệt" className="max-h-96 w-full bg-slate-100 object-contain" />}<div className="grid grid-cols-2 gap-2 border-t border-slate-100 p-3">{tab === "pending" && <><button disabled={saving} onClick={() => void approve(post)} className="min-h-10 rounded-lg bg-emerald-700 text-sm font-semibold text-white disabled:opacity-50">Duyệt bài</button><button disabled={saving} onClick={() => { setAction({ type: "reject", post }); setReason(""); }} className="min-h-10 rounded-lg border border-amber-300 text-sm font-semibold text-amber-800 disabled:opacity-50">Từ chối</button></>}<button disabled={saving || post.author.role === "admin"} onClick={() => { setAction({ type: "block", post }); setReason(""); }} className="min-h-10 rounded-lg border border-rose-300 text-sm font-semibold text-rose-700 disabled:opacity-40">Chặn tài khoản</button><button disabled={saving} onClick={() => void removePost(post)} className="min-h-10 rounded-lg bg-rose-700 text-sm font-semibold text-white disabled:opacity-50">Xóa bài</button></div></article>)}</div>}
    </main>
    <Sheet visible={Boolean(action)} onClose={() => !saving && setAction(null)} autoHeight swipeToClose unmountOnClose><Box className="space-y-4 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4"><div className="flex items-center justify-between"><Text.Title size="small">{action?.type === "reject" ? "Từ chối bài viết" : "Chặn hoạt động bảng tin"}</Text.Title><button aria-label="Đóng" onClick={() => setAction(null)} className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100"><Icon icon="zi-close" /></button></div><p className="text-sm text-slate-600">{action?.type === "reject" ? "Tác giả sẽ thấy lý do và có thể chỉnh sửa để gửi lại." : "Tài khoản vẫn dùng được các chức năng khác nhưng không thể đăng bài, bình luận hoặc thả tim."}</p><textarea value={reason} maxLength={500} rows={4} onChange={(event) => setReason(event.target.value)} placeholder="Nhập lý do..." className="w-full resize-none rounded-lg border border-slate-300 p-3 text-base" /><div className="grid grid-cols-2 gap-2"><button disabled={saving} onClick={() => setAction(null)} className="min-h-11 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700">Hủy</button><button disabled={saving || !reason.trim()} onClick={() => void submitAction()} className={`min-h-11 rounded-lg text-sm font-semibold text-white disabled:opacity-50 ${action?.type === "reject" ? "bg-amber-700" : "bg-rose-700"}`}>{saving ? "Đang lưu..." : "Xác nhận"}</button></div></Box></Sheet>
  </Page>;
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-14 text-center text-sm text-slate-500">{text}</div>;
}
