/// <reference path="../pb_data/types.d.ts" />

const newsRelation = (id, name, collectionId, required = true, cascadeDelete = false) => ({ id, name, type: "relation", collectionId, required, cascadeDelete, maxSelect: 1, minSelect: 0, system: false, hidden: false, presentable: false })
const newsText = (id, name, max, required = false) => ({ id, name, type: "text", required, max, min: 0, pattern: "", system: false, hidden: false, presentable: false, help: "" })
const newsDate = (id, name) => ({ id, name, type: "date", required: false, min: "", max: "", system: false, hidden: false, presentable: false })
const newsAutoDate = (id, name, onUpdate) => ({ id, name, type: "autodate", onCreate: true, onUpdate, system: false, hidden: false, presentable: false })

migrate((app) => {
  const stores = app.findCollectionByNameOrId("stores")
  const users = app.findCollectionByNameOrId("users")

  if (!users.fields.getByName("news_blocked")) users.fields.add(new BoolField({ id: "bool_user_news_blocked", name: "news_blocked", required: false }))
  if (!users.fields.getByName("news_blocked_reason")) users.fields.add(new TextField({ id: "text_user_news_blocked_reason", name: "news_blocked_reason", required: false, max: 500 }))
  if (!users.fields.getByName("news_blocked_at")) users.fields.add(new DateField({ id: "date_user_news_blocked_at", name: "news_blocked_at", required: false }))
  if (!users.fields.getByName("news_blocked_by")) users.fields.add(new RelationField({ id: "relation_user_news_blocked_by", name: "news_blocked_by", collectionId: users.id, required: false, cascadeDelete: false, maxSelect: 1, minSelect: 0 }))
  app.save(users)

  let posts
  try { posts = app.findCollectionByNameOrId("news_posts") } catch (error) {
    posts = new Collection({
      type: "base", name: "news_posts",
      fields: [
        newsRelation("relation_news_post_store", "store", stores.id, true, true),
        newsRelation("relation_news_post_author", "author", users.id, true, false),
        newsText("text_news_post_content", "content", 3000, true),
        { id: "file_news_post_image", name: "image", type: "file", required: false, maxSelect: 1, maxSize: 5 * 1024 * 1024, mimeTypes: ["image/jpeg", "image/png", "image/webp"], thumbs: ["800x0"], protected: true, system: false, hidden: false, presentable: false },
        { id: "select_news_post_status", name: "status", type: "select", required: true, maxSelect: 1, minSelect: 0, values: ["pending", "published", "rejected"], system: false, hidden: false, presentable: false },
        newsText("text_news_post_rejection", "rejection_reason", 500),
        newsRelation("relation_news_post_reviewer", "reviewed_by", users.id, false, false),
        newsDate("date_news_post_reviewed", "reviewed_at"),
        newsAutoDate("autodate_news_post_created", "created", false),
        newsAutoDate("autodate_news_post_updated", "updated", true)
      ],
      indexes: ["CREATE INDEX idx_news_posts_store_status_created ON news_posts (store, status, created)", "CREATE INDEX idx_news_posts_author_created ON news_posts (author, created)"],
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null
    })
    app.save(posts)
  }

  try { app.findCollectionByNameOrId("news_comments") } catch (error) {
    app.save(new Collection({
      type: "base", name: "news_comments",
      fields: [
        newsRelation("relation_news_comment_store", "store", stores.id, true, true),
        newsRelation("relation_news_comment_post", "post", posts.id, true, true),
        newsRelation("relation_news_comment_author", "author", users.id, true, false),
        newsText("text_news_comment_content", "content", 500, true),
        newsAutoDate("autodate_news_comment_created", "created", false),
        newsAutoDate("autodate_news_comment_updated", "updated", true)
      ],
      indexes: ["CREATE INDEX idx_news_comments_post_created ON news_comments (post, created)", "CREATE INDEX idx_news_comments_store_created ON news_comments (store, created)"],
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null
    }))
  }

  try { app.findCollectionByNameOrId("news_reactions") } catch (error) {
    app.save(new Collection({
      type: "base", name: "news_reactions",
      fields: [
        newsRelation("relation_news_reaction_store", "store", stores.id, true, true),
        newsRelation("relation_news_reaction_post", "post", posts.id, true, true),
        newsRelation("relation_news_reaction_user", "user", users.id, true, true),
        newsAutoDate("autodate_news_reaction_created", "created", false)
      ],
      indexes: ["CREATE UNIQUE INDEX idx_news_reactions_post_user ON news_reactions (post, user)", "CREATE INDEX idx_news_reactions_store_created ON news_reactions (store, created)"],
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null
    }))
  }
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("news_reactions")) } catch (error) {}
  try { app.delete(app.findCollectionByNameOrId("news_comments")) } catch (error) {}
  try { app.delete(app.findCollectionByNameOrId("news_posts")) } catch (error) {}
  try {
    const users = app.findCollectionByNameOrId("users")
    ;["news_blocked_by", "news_blocked_at", "news_blocked_reason", "news_blocked"].forEach((name) => { if (users.fields.getByName(name)) users.fields.removeByName(name) })
    app.save(users)
  } catch (error) {}
})
