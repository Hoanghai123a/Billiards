/// <reference path="../pb_data/types.d.ts" />

var newsAuth = function (c, adminOnly) {
  const auth = c.requestInfo().auth || c.auth;
  if (!auth) throw new UnauthorizedError("Cần đăng nhập");
  if (!auth.get("store"))
    throw new ForbiddenError("Tài khoản chưa thuộc cửa hàng");
  if (auth.getBool("is_locked") || !auth.getBool("is_approved"))
    throw new ForbiddenError("Tài khoản chưa được phép hoạt động");
  if (adminOnly && auth.get("role") !== "admin")
    throw new ForbiddenError("Chỉ admin cửa hàng mới được thao tác");
  return auth;
};

var newsCanInteract = function (auth) {
  if (auth.getBool("news_blocked"))
    throw new ForbiddenError(
      "Tài khoản của bạn đang bị hạn chế hoạt động trên bảng tin",
    );
};

var newsFindOwned = function (collection, id, store) {
  let record;
  try {
    record = $app.findRecordById(collection, id);
  } catch (error) {
    throw new NotFoundError("Dữ liệu không tồn tại");
  }
  if (String(record.get("store")) !== String(store))
    throw new NotFoundError("Dữ liệu không tồn tại");
  return record;
};

var newsAuthor = function (id) {
  try {
    const user = $app.findRecordById("users", id);
    return {
      id: user.id,
      name: user.get("fullname") || user.get("username") || "Thành viên",
      role: user.get("role") || "user",
      avatar: user.get("avatar") || "",
    };
  } catch (error) {
    return { id, name: "Tài khoản đã xóa", role: "user", avatar: "" };
  }
};

var newsCount = function (collection, filter, params) {
  const result = new DynamicModel({ count: 0 });
  $app
    .db()
    .newQuery(
      "SELECT COUNT(*) AS count FROM " + collection + " WHERE " + filter,
    )
    .bind(params)
    .one(result);
  return Number(result.count || 0);
};

var newsPostJson = function (record, auth) {
  let liked = false;
  try {
    $app.findFirstRecordByFilter(
      "news_reactions",
      "post = {:post} && user = {:user}",
      { post: record.id, user: auth.id },
    );
    liked = true;
  } catch (error) {}
  // shortcut: counts use two small indexed queries per post; batch them when a page grows beyond 20 posts.
  return {
    id: record.id,
    content: record.get("content") || "",
    image: record.get("image") || "",
    imageToken: record.get("image") ? auth.newFileToken() : "",
    status: record.get("status") || "pending",
    rejectionReason: record.get("rejection_reason") || "",
    author: newsAuthor(String(record.get("author"))),
    likeCount: newsCount("news_reactions", "post = {:post}", {
      post: record.id,
    }),
    commentCount: newsCount("news_comments", "post = {:post}", {
      post: record.id,
    }),
    liked,
    created: record.get("created"),
    updated: record.get("updated"),
  };
};

var newsPage = function (info) {
  return Math.max(1, Number((info.query || {}).page) || 1);
};

var newsList = function (filter, sort, page, params, auth) {
  const perPage = 20;
  const records = $app.findRecordsByFilter(
    "news_posts",
    filter,
    sort,
    perPage + 1,
    (page - 1) * perPage,
    params,
  );
  return {
    items: records
      .slice(0, perPage)
      .map((record) => newsPostJson(record, auth)),
    page,
    hasMore: records.length > perPage,
  };
};

var newsSetImage = function (c, record) {
  if (String(c.request.formValue("removeImage") || "") === "true")
    record.set("image", "");
  try {
    const pair = c.request.formFile("image");
    if (pair && pair[1])
      record.set("image", $filesystem.fileFromMultipart(pair[1]));
  } catch (error) {}
};

var newsAudit = function (auth, action, collection, recordId, details) {
  try {
    const log = new Record($app.findCollectionByNameOrId("audit_logs"));
    log.set("store", auth.get("store"));
    log.set("actor", auth.id);
    log.set("action", action);
    log.set("collection", collection);
    log.set("record_id", recordId);
    if (details) log.set("details", JSON.stringify(details));
    $app.save(log);
  } catch (error) {
    console.error("Không thể ghi audit bảng tin:", error);
  }
};

var newsRoute = function (handler) {
  var helpers = [
    ["newsAuth", newsAuth],
    ["newsCanInteract", newsCanInteract],
    ["newsFindOwned", newsFindOwned],
    ["newsAuthor", newsAuthor],
    ["newsCount", newsCount],
    ["newsPostJson", newsPostJson],
    ["newsPage", newsPage],
    ["newsList", newsList],
    ["newsSetImage", newsSetImage],
    ["newsAudit", newsAudit],
  ].map(function (item) {
    return "var " + item[0] + " = " + String(item[1]) + ";";
  }).join("\n");
  return new Function("c", helpers + "\nreturn (" + String(handler) + ")(c);");
};

routerAdd("GET", "/api/news/posts", newsRoute((c) => {
  const auth = newsAuth(c, false);
  const info = c.requestInfo();
  const store = String(auth.get("store"));
  const postId = String((info.query || {}).post || "");
  if (postId) {
    const post = newsFindOwned("news_posts", postId, store);
    if (post.get("status") !== "published")
      throw new NotFoundError("Bài viết không tồn tại");
    return c.json(200, newsPostJson(post, auth));
  }
  return c.json(
    200,
    newsList(
      "store = {:store} && status = 'published'",
      "-created",
      newsPage(info),
      { store },
      auth,
    ),
  );
}));

routerAdd("GET", "/api/news/my-posts", newsRoute((c) => {
  const auth = newsAuth(c, false);
  const info = c.requestInfo();
  return c.json(
    200,
    newsList(
      "store = {:store} && author = {:author}",
      "-created",
      newsPage(info),
      { store: String(auth.get("store")), author: auth.id },
      auth,
    ),
  );
}));

routerAdd("POST", "/api/news/posts", newsRoute((c) => {
  const auth = newsAuth(c, false);
  newsCanInteract(auth);
  const content = String(c.request.formValue("content") || "").trim();
  if (!content || content.length > 3000)
    throw new BadRequestError("Nội dung bài viết phải có từ 1 đến 3000 ký tự");
  const post = new Record($app.findCollectionByNameOrId("news_posts"));
  post.set("store", auth.get("store"));
  post.set("author", auth.id);
  post.set("content", content);
  post.set("status", auth.get("role") === "admin" ? "published" : "pending");
  newsSetImage(c, post);
  $app.save(post);
  return c.json(201, newsPostJson(post, auth));
}));

routerAdd("PATCH", "/api/news/posts/{id}", newsRoute((c) => {
  const auth = newsAuth(c, false);
  newsCanInteract(auth);
  const post = newsFindOwned(
    "news_posts",
    c.request.pathValue("id"),
    auth.get("store"),
  );
  if (String(post.get("author")) !== auth.id)
    throw new ForbiddenError("Bạn không có quyền sửa bài viết này");
  if (post.get("status") === "published")
    throw new BadRequestError("Không thể sửa bài viết đã đăng");
  const content = String(c.request.formValue("content") || "").trim();
  if (!content || content.length > 3000)
    throw new BadRequestError("Nội dung bài viết phải có từ 1 đến 3000 ký tự");
  post.set("content", content);
  post.set("status", "pending");
  post.set("rejection_reason", "");
  post.set("reviewed_by", "");
  post.set("reviewed_at", "");
  newsSetImage(c, post);
  $app.save(post);
  return c.json(200, newsPostJson(post, auth));
}));

routerAdd("DELETE", "/api/news/posts/{id}", newsRoute((c) => {
  const auth = newsAuth(c, false);
  const post = newsFindOwned(
    "news_posts",
    c.request.pathValue("id"),
    auth.get("store"),
  );
  if (String(post.get("author")) !== auth.id && auth.get("role") !== "admin")
    throw new ForbiddenError("Bạn không có quyền xóa bài viết này");
  $app.delete(post);
  if (auth.get("role") === "admin")
    newsAudit(auth, "delete", "news_posts", post.id);
  return c.json(200, { ok: true });
}));

routerAdd("GET", "/api/news/posts/{id}/comments", newsRoute((c) => {
  const auth = newsAuth(c, false);
  const post = newsFindOwned(
    "news_posts",
    c.request.pathValue("id"),
    auth.get("store"),
  );
  if (post.get("status") !== "published")
    throw new NotFoundError("Bài viết không tồn tại");
  const records = $app.findRecordsByFilter(
    "news_comments",
    "post = {:post} && store = {:store}",
    "created",
    200,
    0,
    { post: post.id, store: auth.get("store") },
  );
  return c.json(200, {
    items: records.map((record) => ({
      id: record.id,
      content: record.get("content"),
      author: newsAuthor(String(record.get("author"))),
      created: record.get("created"),
    })),
  });
}));

routerAdd("POST", "/api/news/posts/{id}/comments", newsRoute((c) => {
  const auth = newsAuth(c, false);
  newsCanInteract(auth);
  const info = c.requestInfo();
  const post = newsFindOwned(
    "news_posts",
    c.request.pathValue("id"),
    auth.get("store"),
  );
  if (post.get("status") !== "published")
    throw new BadRequestError("Chỉ được bình luận bài viết đã đăng");
  const content = String((info.body || {}).content || "").trim();
  if (!content || content.length > 500)
    throw new BadRequestError("Bình luận phải có từ 1 đến 500 ký tự");
  const comment = new Record($app.findCollectionByNameOrId("news_comments"));
  comment.set("store", auth.get("store"));
  comment.set("post", post.id);
  comment.set("author", auth.id);
  comment.set("content", content);
  $app.save(comment);
  return c.json(201, {
    id: comment.id,
    content,
    author: newsAuthor(auth.id),
    created: comment.get("created"),
  });
}));

routerAdd("DELETE", "/api/news/comments/{id}", newsRoute((c) => {
  const auth = newsAuth(c, false);
  const comment = newsFindOwned(
    "news_comments",
    c.request.pathValue("id"),
    auth.get("store"),
  );
  if (String(comment.get("author")) !== auth.id && auth.get("role") !== "admin")
    throw new ForbiddenError("Bạn không có quyền xóa bình luận này");
  $app.delete(comment);
  if (auth.get("role") === "admin")
    newsAudit(auth, "delete", "news_comments", comment.id);
  return c.json(200, { ok: true });
}));

routerAdd("POST", "/api/news/posts/{id}/reaction", newsRoute((c) => {
  const auth = newsAuth(c, false);
  newsCanInteract(auth);
  const post = newsFindOwned(
    "news_posts",
    c.request.pathValue("id"),
    auth.get("store"),
  );
  if (post.get("status") !== "published")
    throw new BadRequestError("Chỉ được thả tim bài viết đã đăng");
  let liked = false;
  try {
    const reaction = $app.findFirstRecordByFilter(
      "news_reactions",
      "post = {:post} && user = {:user}",
      { post: post.id, user: auth.id },
    );
    $app.delete(reaction);
  } catch (error) {
    const reaction = new Record(
      $app.findCollectionByNameOrId("news_reactions"),
    );
    reaction.set("store", auth.get("store"));
    reaction.set("post", post.id);
    reaction.set("user", auth.id);
    $app.save(reaction);
    liked = true;
  }
  return c.json(200, {
    liked,
    likeCount: newsCount("news_reactions", "post = {:post}", { post: post.id }),
  });
}));

routerAdd("GET", "/api/admin/news/posts", newsRoute((c) => {
  const auth = newsAuth(c, true);
  const info = c.requestInfo();
  const status = String((info.query || {}).status || "pending");
  if (["pending", "published", "rejected"].indexOf(status) === -1)
    throw new BadRequestError("Trạng thái không hợp lệ");
  return c.json(
    200,
    newsList(
      "store = {:store} && status = {:status}",
      "-created",
      newsPage(info),
      { store: auth.get("store"), status },
      auth,
    ),
  );
}));

routerAdd("POST", "/api/admin/news/posts/{id}/approve", newsRoute((c) => {
  const auth = newsAuth(c, true);
  const post = newsFindOwned(
    "news_posts",
    c.request.pathValue("id"),
    auth.get("store"),
  );
  post.set("status", "published");
  post.set("rejection_reason", "");
  post.set("reviewed_by", auth.id);
  post.set("reviewed_at", new Date().toISOString());
  $app.save(post);
  newsAudit(auth, "approve", "news_posts", post.id);
  return c.json(200, newsPostJson(post, auth));
}));

routerAdd("POST", "/api/admin/news/posts/{id}/reject", newsRoute((c) => {
  const auth = newsAuth(c, true);
  const reason = String((c.requestInfo().body || {}).reason || "").trim();
  if (!reason || reason.length > 500)
    throw new BadRequestError("Lý do từ chối phải có từ 1 đến 500 ký tự");
  const post = newsFindOwned(
    "news_posts",
    c.request.pathValue("id"),
    auth.get("store"),
  );
  post.set("status", "rejected");
  post.set("rejection_reason", reason);
  post.set("reviewed_by", auth.id);
  post.set("reviewed_at", new Date().toISOString());
  $app.save(post);
  newsAudit(auth, "reject", "news_posts", post.id, { reason });
  return c.json(200, newsPostJson(post, auth));
}));

routerAdd("GET", "/api/admin/news/accounts", newsRoute((c) => {
  const auth = newsAuth(c, true);
  const users = $app.findRecordsByFilter(
    "users",
    "store = {:store} && news_blocked = true",
    "-news_blocked_at",
    200,
    0,
    { store: auth.get("store") },
  );
  return c.json(200, {
    items: users.map((user) => ({
      id: user.id,
      username: user.get("username") || "",
      fullname: user.get("fullname") || "",
      avatar: user.get("avatar") || "",
      role: user.get("role") || "user",
      blocked: true,
      reason: user.get("news_blocked_reason") || "",
      blockedAt: user.get("news_blocked_at") || "",
    })),
  });
}));

routerAdd("PATCH", "/api/admin/news/accounts/{id}/block", newsRoute((c) => {
  const auth = newsAuth(c, true);
  const input = c.requestInfo().body || {};
  const blocked = input.blocked;
  if (typeof blocked !== "boolean")
    throw new BadRequestError("Trạng thái chặn không hợp lệ");
  const user = newsFindOwned(
    "users",
    c.request.pathValue("id"),
    auth.get("store"),
  );
  if (user.get("role") === "admin")
    throw new ForbiddenError("Không thể chặn tài khoản admin");
  const reason = String(input.reason || "").trim();
  if (blocked && (!reason || reason.length > 500))
    throw new BadRequestError("Lý do chặn phải có từ 1 đến 500 ký tự");
  user.set("news_blocked", blocked);
  user.set("news_blocked_reason", blocked ? reason : "");
  user.set("news_blocked_at", blocked ? new Date().toISOString() : "");
  user.set("news_blocked_by", blocked ? auth.id : "");
  $app.save(user);
  newsAudit(
    auth,
    blocked ? "block" : "unblock",
    "users",
    user.id,
    blocked ? { reason } : null,
  );
  return c.json(200, { id: user.id, blocked });
}));
