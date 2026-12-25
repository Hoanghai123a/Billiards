import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Icon, Page, Sheet, Spinner, Text, useSnackbar } from "zmp-ui";
import { IoMdChatbubbles, IoMdHeart, IoMdHeartEmpty, IoMdShareAlt } from "react-icons/io";
import { useSearchParams } from "react-router-dom";

import { avatarUrl, newsImageUrl, newsService } from "@/api/services";
import pb from "@/api/pocketbase";
import type { NewsComment, NewsPost } from "@/api/pocketbase";
import StoreHeader from "@/components/store-header";
import { useAuth } from "@/contexts/AuthContext";
import logo from "@/images/logo.jpg";
import { formatVietnamDateTime } from "@/utils/format";

type FeedTab = "feed" | "mine";
const messageOf = (error: any) => error?.response?.data?.message || error?.response?.data?.error || error?.response?.message || error?.message || "Không thể thực hiện thao tác";
const statusLabel = { pending: "Chờ duyệt", published: "Đã đăng", rejected: "Bị từ chối" } as const;
const statusClass = { pending: "bg-amber-100 text-amber-800", published: "bg-emerald-100 text-emerald-800", rejected: "bg-rose-100 text-rose-800" } as const;
const MAX_NEWS_IMAGE_INPUT = 20 * 1024 * 1024;
const MAX_NEWS_IMAGE_SIZE = 1.5 * 1024 * 1024;

async function compressNewsImage(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const source = new Image();
    await new Promise<void>((resolve, reject) => {
      source.onload = () => resolve();
      source.onerror = () => reject(new Error("Không thể đọc ảnh này"));
      source.src = url;
    });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Thiết bị không hỗ trợ nén ảnh");
    const longestSide = Math.max(source.width, source.height);
    const initialScale = Math.min(1, 1600 / longestSide);
    for (let attempt = 0; attempt < 10; attempt++) {
      const scale = Math.max(320 / longestSide, initialScale * 0.85 ** attempt);
      canvas.width = Math.max(1, Math.round(source.width * scale));
      canvas.height = Math.max(1, Math.round(source.height * scale));
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", Math.max(0.58, 0.84 - attempt * 0.03)),
      );
      if (blob && blob.size <= MAX_NEWS_IMAGE_SIZE) {
        return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "anh-bai-viet"}.jpg`, { type: "image/jpeg" });
      }
    }
    throw new Error("Không thể nén ảnh xuống dung lượng phù hợp");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function HomePage() {
  const { user } = useAuth();
  const { openSnackbar } = useSnackbar();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<FeedTab>("feed");
  const [posts, setPosts] = useState<NewsPost[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [blocked, setBlocked] = useState(Boolean(user?.news_blocked));
  const [formVisible, setFormVisible] = useState(false);
  const [editing, setEditing] = useState<NewsPost | null>(null);
  const [content, setContent] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [imageProcessing, setImageProcessing] = useState(false);
  const [removeImage, setRemoveImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [commentPost, setCommentPost] = useState<NewsPost | null>(null);
  const [comments, setComments] = useState<NewsComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [commentSaving, setCommentSaving] = useState(false);
  const [reactingPostIds, setReactingPostIds] = useState<Set<string>>(() => new Set());
  const postsRef = useRef<NewsPost[]>([]);
  const commentPostIdRef = useRef("");
  const reactingPostIdsRef = useRef(new Set<string>());
  const preview = useMemo(() => image ? URL.createObjectURL(image) : "", [image]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => { postsRef.current = posts; }, [posts]);

  const reportError = (error: any) => {
    const text = messageOf(error);
    if (text.includes("hạn chế hoạt động")) setBlocked(true);
    openSnackbar({ text, type: "error", position: "top" });
  };

  const load = async (nextPage = 1, nextTab = tab) => {
    nextPage === 1 ? setLoading(true) : setLoadingMore(true);
    try {
      const result = nextTab === "feed" ? await newsService.list(nextPage) : await newsService.listMine(nextPage);
      let items = result.items;
      const linkedId = nextTab === "feed" ? searchParams.get("post") : "";
      if (nextPage === 1 && linkedId && !items.some((item) => item.id === linkedId)) {
        try { items = [await newsService.get(linkedId), ...items]; } catch { openSnackbar({ text: "Bài viết không tồn tại hoặc bạn không có quyền xem", type: "warning", position: "top" }); }
      }
      setPosts((current) => {
        if (nextPage === 1) return items;
        const existingIds = new Set(current.map((item) => item.id));
        return [...current, ...items.filter((item) => !existingIds.has(item.id))];
      });
      setPage(result.page); setHasMore(result.hasMore);
    } catch (error) { reportError(error); if (nextPage === 1) setPosts([]); }
    finally { setLoading(false); setLoadingMore(false); }
  };

  useEffect(() => { void load(1, tab); }, [tab, user?.id]);

  useEffect(() => {
    if (!user?.id || !user.store) return;
    let active = true;
    const timers = new Map<string, number>();
    const refreshPost = async (postId: string) => {
      try {
        const post = await newsService.get(postId);
        if (active) setPosts((current) => current.map((item) => item.id === postId ? post : item));
      } catch {
        if (active) setPosts((current) => current.filter((item) => item.id !== postId));
      }
    };
    const refreshComments = async (postId: string) => {
      try {
        const result = await newsService.comments(postId);
        if (active && commentPostIdRef.current === postId) setComments(result.items);
      } catch {
        if (active && commentPostIdRef.current === postId) setCommentPost(null);
      }
    };
    const schedulePost = (postId: string) => {
      const existing = timers.get(postId);
      if (existing) window.clearTimeout(existing);
      timers.set(postId, window.setTimeout(() => { timers.delete(postId); void refreshPost(postId); }, 150));
    };
    const refreshVisible = () => {
      if (document.visibilityState !== "visible") return;
      // Reconnect/foreground refreshes should stay bounded even after many "Xem thêm" clicks.
      postsRef.current.slice(0, 20).forEach((post) => schedulePost(post.id));
      if (commentPostIdRef.current) void refreshComments(commentPostIdRef.current);
    };
    const onPost = ({ action, record }: { action: string; record: { id: string } }) => {
      if (action === "delete") {
        setPosts((current) => current.filter((post) => post.id !== record.id));
        if (commentPostIdRef.current === record.id) { commentPostIdRef.current = ""; setCommentPost(null); }
      } else schedulePost(record.id);
    };
    const onReaction = ({ record }: { record: { post?: string } }) => {
      if (!record.post || !postsRef.current.some((post) => post.id === record.post)) return;
      if (postsRef.current.some((post) => post.id === record.post)) schedulePost(record.post);
    };
    const onComment = ({ record }: { record: { post?: string } }) => {
      if (!record.post) return;
      schedulePost(record.post);
      if (commentPostIdRef.current === record.post) void refreshComments(record.post);
    };
    const postSubscription = pb.collection("news_posts").subscribe("*", onPost);
    const reactionSubscription = pb.collection("news_reactions").subscribe("*", onReaction);
    const commentSubscription = pb.collection("news_comments").subscribe("*", onComment);
    const reconnectSubscription = pb.realtime.subscribe("PB_CONNECT", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    void postSubscription.catch((error) => console.warn("Không thể theo dõi bảng tin realtime:", error));
    return () => {
      active = false;
      timers.forEach((timer) => window.clearTimeout(timer));
      document.removeEventListener("visibilitychange", refreshVisible);
      void postSubscription.then((unsubscribe) => unsubscribe()).catch(() => {});
      void reactionSubscription.then((unsubscribe) => unsubscribe()).catch(() => {});
      void commentSubscription.then((unsubscribe) => unsubscribe()).catch(() => {});
      void reconnectSubscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    };
  }, [user?.id, user?.store]);

  const openCreate = () => { setEditing(null); setContent(""); setImage(null); setRemoveImage(false); setFormVisible(true); };
  const openEdit = (post: NewsPost) => { setEditing(post); setContent(post.content); setImage(null); setRemoveImage(false); setFormVisible(true); };

  const chooseImage = async (file?: File) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > MAX_NEWS_IMAGE_INPUT) {
      openSnackbar({ text: "Ảnh phải là JPG, PNG hoặc WebP và không vượt quá 20 MB", type: "warning", position: "top" }); return;
    }
    setImageProcessing(true);
    try { setImage(await compressNewsImage(file)); setRemoveImage(false); }
    catch (error) { reportError(error); }
    finally { setImageProcessing(false); }
  };

  const submit = async () => {
    const trimmed = content.trim();
    if (!trimmed) return openSnackbar({ text: "Vui lòng nhập nội dung bài viết", type: "warning", position: "top" });
    setSaving(true);
    try {
      const saved = editing ? await newsService.update(editing.id, { content: trimmed, image, removeImage }) : await newsService.create({ content: trimmed, image });
      setFormVisible(false); setEditing(null); setContent(""); setImage(null);
      if (tab === "mine") setPosts((current) => editing ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current]);
      else if (saved.status === "published") setPosts((current) => [saved, ...current]);
      openSnackbar({ text: saved.status === "published" ? "Đã đăng bài viết" : "Bài viết đã được gửi và đang chờ duyệt", type: "success", position: "top" });
    } catch (error) { reportError(error); }
    finally { setSaving(false); }
  };

  const removePost = async (post: NewsPost) => {
    if (!window.confirm("Xóa bài viết này? Thao tác không thể hoàn tác.")) return;
    try { await newsService.remove(post.id); setPosts((current) => current.filter((item) => item.id !== post.id)); openSnackbar({ text: "Đã xóa bài viết", type: "success", position: "top" }); }
    catch (error) { reportError(error); }
  };

  const react = async (post: NewsPost) => {
    if (blocked) return openSnackbar({ text: "Tài khoản của bạn đang bị hạn chế hoạt động trên bảng tin", type: "warning", position: "top" });
    if (reactingPostIdsRef.current.has(post.id)) return;
    reactingPostIdsRef.current.add(post.id); setReactingPostIds((current) => new Set(current).add(post.id));
    const optimistic = { ...post, liked: !post.liked, likeCount: Math.max(0, post.likeCount + (post.liked ? -1 : 1)) };
    setPosts((current) => current.map((item) => item.id === post.id ? optimistic : item));
    try { const result = await newsService.react(post.id); setPosts((current) => current.map((item) => item.id === post.id ? { ...item, ...result } : item)); }
    catch (error) { void newsService.get(post.id).then((saved) => setPosts((current) => current.map((item) => item.id === post.id ? saved : item))).catch(() => {}); reportError(error); }
    finally { reactingPostIdsRef.current.delete(post.id); setReactingPostIds((current) => { const next = new Set(current); next.delete(post.id); return next; }); }
  };

  const openComments = async (post: NewsPost) => {
    commentPostIdRef.current = post.id; setCommentPost(post); setComments([]); setCommentText(""); setCommentsLoading(true);
    try { const result = await newsService.comments(post.id); if (commentPostIdRef.current === post.id) setComments(result.items); }
    catch (error) { reportError(error); }
    finally { if (commentPostIdRef.current === post.id) setCommentsLoading(false); }
  };

  const sendComment = async () => {
    if (!commentPost || !commentText.trim()) return;
    setCommentSaving(true);
    try {
      const postId = commentPost.id;
      const saved = await newsService.comment(postId, commentText.trim());
      if (commentPostIdRef.current === postId) setComments((current) => current.some((item) => item.id === saved.id) ? current : [...current, saved]);
      void newsService.get(postId).then((post) => setPosts((current) => current.map((item) => item.id === postId ? post : item))).catch(() => {});
      if (commentPostIdRef.current === postId) setCommentText("");
    } catch (error) { reportError(error); }
    finally { setCommentSaving(false); }
  };

  const removeComment = async (comment: NewsComment) => {
    if (!window.confirm("Xóa bình luận này?")) return;
    try {
      const postId = commentPost?.id;
      await newsService.removeComment(comment.id); setComments((current) => current.filter((item) => item.id !== comment.id));
      if (postId) void newsService.get(postId).then((post) => setPosts((current) => current.map((item) => item.id === postId ? post : item))).catch(() => {});
    } catch (error) { reportError(error); }
  };

  const share = async (post: NewsPost) => {
    const url = `${window.location.origin}/news?post=${encodeURIComponent(post.id)}`;
    try {
      if (navigator.share) await navigator.share({ title: `Bài viết của ${post.author.name}`, text: post.content.slice(0, 120), url });
      else { await navigator.clipboard.writeText(url); openSnackbar({ text: "Đã sao chép liên kết bài viết", type: "success", position: "top" }); }
    } catch (error: any) { if (error?.name !== "AbortError") reportError(error); }
  };

  return <Page className="min-h-screen bg-slate-50 pb-[calc(env(safe-area-inset-bottom,0px)+96px)] dark:bg-black">
    <StoreHeader />
    <main className="mx-auto w-full max-w-2xl space-y-3 px-3 py-3 sm:px-4">
      <div role="tablist" className="grid grid-cols-2 rounded-xl bg-slate-200 p-1">
        <button role="tab" aria-selected={tab === "feed"} onClick={() => setTab("feed")} className={`min-h-10 rounded-lg text-sm font-semibold ${tab === "feed" ? "bg-white text-emerald-800 shadow-sm" : "text-slate-600"}`}>Bảng tin</button>
        <button role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")} className={`min-h-10 rounded-lg text-sm font-semibold ${tab === "mine" ? "bg-white text-emerald-800 shadow-sm" : "text-slate-600"}`}>Bài của tôi</button>
      </div>
      {blocked && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Tài khoản của bạn đang bị hạn chế đăng bài, bình luận và thả tim. Bạn vẫn có thể xem và chia sẻ bài viết.</div>}
      <button type="button" disabled={blocked} onClick={openCreate} className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm disabled:opacity-60">
        <img src={avatarUrl(user) || logo} alt="Ảnh đại diện của bạn" className="h-10 w-10 rounded-full object-cover" /><span className="min-w-0 flex-1 rounded-full bg-slate-100 px-4 py-2 text-sm text-slate-500">Bạn muốn chia sẻ điều gì?</span>
      </button>
      {loading ? <div role="status" className="flex justify-center py-16"><Spinner /></div> : posts.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-14 text-center text-sm text-slate-500">{tab === "feed" ? "Chưa có bài viết nào được đăng." : "Bạn chưa có bài viết nào."}</div> : posts.map((post) => <article key={post.id} id={`news-${post.id}`} className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${searchParams.get("post") === post.id ? "border-emerald-400 ring-2 ring-emerald-100" : "border-slate-200"}`}>
        <header className="flex items-start gap-3 p-4 pb-2"><img src={avatarUrl(post.author) || logo} alt={`Ảnh đại diện của ${post.author.name}`} loading="lazy" className="h-10 w-10 rounded-full object-cover" /><div className="min-w-0 flex-1"><Text size="small" className="block truncate font-semibold text-slate-900">{post.author.name}</Text><Text size="xxSmall" className="mt-0.5 block text-slate-500">{formatVietnamDateTime(post.created)}</Text></div>{tab === "mine" && <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${statusClass[post.status]}`}>{statusLabel[post.status]}</span>}</header>
        <p className="whitespace-pre-wrap break-words px-4 pb-3 text-sm leading-6 text-slate-800">{post.content}</p>
        {post.image && <img src={newsImageUrl(post)} alt="Ảnh bài viết" loading="lazy" className="max-h-[520px] w-full bg-slate-100 object-contain" />}
        {post.status === "rejected" && <div className="mx-4 mb-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><strong>Lý do từ chối:</strong> {post.rejectionReason}</div>}
        {post.status === "published" && <div className="grid grid-cols-3 border-t border-slate-100 p-1.5"><button type="button" disabled={reactingPostIds.has(post.id)} aria-pressed={post.liked} onClick={() => void react(post)} className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold disabled:opacity-60 ${post.liked ? "text-rose-600" : "text-slate-600"}`}>{post.liked ? <IoMdHeart size={21} /> : <IoMdHeartEmpty size={21} />}{post.likeCount}</button><button type="button" onClick={() => void openComments(post)} className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold text-slate-600"><IoMdChatbubbles size={20} />{post.commentCount}</button><button type="button" onClick={() => void share(post)} className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold text-slate-600"><IoMdShareAlt size={21} />Chia sẻ</button></div>}
        {tab === "mine" && <div className="grid grid-cols-2 gap-2 border-t border-slate-100 p-3">{post.status !== "published" && <button type="button" onClick={() => openEdit(post)} className="min-h-10 rounded-lg border border-emerald-300 text-sm font-semibold text-emerald-800">Chỉnh sửa</button>}<button type="button" onClick={() => void removePost(post)} className={`min-h-10 rounded-lg border border-rose-300 text-sm font-semibold text-rose-700 ${post.status === "published" ? "col-span-2" : ""}`}>Xóa bài</button></div>}
      </article>)}
      {hasMore && !loading && <button type="button" disabled={loadingMore} onClick={() => void load(page + 1)} className="min-h-11 w-full rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 disabled:opacity-60">{loadingMore ? "Đang tải..." : "Xem thêm"}</button>}
    </main>

    <Sheet visible={formVisible} onClose={() => !saving && !imageProcessing && setFormVisible(false)} autoHeight swipeToClose unmountOnClose><Box className="space-y-4 px-4 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-4"><div className="flex items-center justify-between"><Text.Title size="small">{editing ? "Chỉnh sửa bài viết" : "Tạo bài viết"}</Text.Title><button type="button" aria-label="Đóng" onClick={() => setFormVisible(false)} className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100"><Icon icon="zi-close" /></button></div><textarea value={content} maxLength={3000} rows={6} onChange={(event) => setContent(event.target.value)} placeholder="Nhập nội dung bạn muốn chia sẻ..." className="w-full resize-none rounded-xl border border-slate-300 p-3 text-base leading-6" />{(preview || (editing?.image && !removeImage)) && <div className="relative overflow-hidden rounded-xl border border-slate-200"><img src={preview || newsImageUrl(editing!)} alt="Ảnh xem trước" className="max-h-64 w-full object-contain" /><button type="button" aria-label="Bỏ ảnh" onClick={() => { setImage(null); setRemoveImage(true); }} className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white"><Icon icon="zi-close" /></button></div>}<label className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 ${imageProcessing ? "cursor-wait opacity-60" : "cursor-pointer"}`}>{imageProcessing ? <><Spinner />Đang nén ảnh...</> : <><Icon icon="zi-photo" />Chọn một ảnh</>}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={imageProcessing} className="sr-only" onChange={(event) => void chooseImage(event.target.files?.[0])} /></label><button type="button" disabled={saving || imageProcessing || !content.trim()} onClick={() => void submit()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 text-sm font-semibold text-white disabled:opacity-50">{saving && <Spinner />}{user?.role === "admin" ? "Đăng bài" : editing ? "Gửi duyệt lại" : "Gửi duyệt"}</button></Box></Sheet>

    <Sheet visible={Boolean(commentPost)} onClose={() => { commentPostIdRef.current = ""; setCommentPost(null); }} autoHeight swipeToClose unmountOnClose><Box className="flex max-h-[80vh] flex-col px-4 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] pt-4"><div className="mb-3 flex items-center justify-between"><Text.Title size="small">Bình luận bài viết</Text.Title><button type="button" aria-label="Đóng bình luận" onClick={() => { commentPostIdRef.current = ""; setCommentPost(null); }} className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100"><Icon icon="zi-close" /></button></div><div className="min-h-24 flex-1 space-y-3 overflow-y-auto py-2">{commentsLoading ? <div className="flex justify-center py-8"><Spinner /></div> : comments.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">Chưa có bình luận nào.</p> : comments.map((comment) => <div key={comment.id} className="flex items-start gap-2"><img src={avatarUrl(comment.author) || logo} alt={`Ảnh đại diện của ${comment.author.name}`} loading="lazy" className="h-8 w-8 rounded-full object-cover" /><div className="min-w-0 flex-1 rounded-xl bg-slate-100 px-3 py-2"><div className="flex items-start justify-between gap-2"><span className="text-xs font-semibold text-slate-900">{comment.author.name}</span>{(comment.author.id === user?.id || user?.role === "admin") && <button type="button" onClick={() => void removeComment(comment)} className="text-xs font-semibold text-rose-700">Xóa</button>}</div><p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{comment.content}</p><span className="mt-1 block text-[10px] text-slate-500">{formatVietnamDateTime(comment.created)}</span></div></div>)}</div>{blocked ? <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Bạn đang bị hạn chế bình luận.</div> : <form onSubmit={(event) => { event.preventDefault(); void sendComment(); }} className="mt-3 flex gap-2 border-t border-slate-200 pt-3"><input value={commentText} maxLength={500} onChange={(event) => setCommentText(event.target.value)} placeholder="Viết bình luận..." className="min-h-11 min-w-0 flex-1 rounded-full border border-slate-300 px-4 text-base" /><button type="submit" disabled={commentSaving || !commentText.trim()} aria-label="Gửi bình luận" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white disabled:opacity-50"><Icon icon="zi-send-solid" /></button></form>}</Box></Sheet>
  </Page>;
}
