/// <reference path="../pb_data/types.d.ts" />

const publishedNewsInOwnStore = '@request.auth.id != "" && @request.auth.store != "" && store = @request.auth.store && post.status = "published"'
const publishedPostInOwnStore = '@request.auth.id != "" && @request.auth.store != "" && store = @request.auth.store && status = "published"'

migrate((app) => {
  const posts = app.findCollectionByNameOrId("news_posts")
  const comments = app.findCollectionByNameOrId("news_comments")
  const reactions = app.findCollectionByNameOrId("news_reactions")
  posts.listRule = publishedPostInOwnStore
  posts.viewRule = publishedPostInOwnStore
  comments.listRule = publishedNewsInOwnStore
  comments.viewRule = publishedNewsInOwnStore
  reactions.listRule = publishedNewsInOwnStore
  reactions.viewRule = publishedNewsInOwnStore
  app.save(posts)
  app.save(comments)
  app.save(reactions)
}, (app) => {
  ;["news_posts", "news_comments", "news_reactions"].forEach((name) => {
    const collection = app.findCollectionByNameOrId(name)
    collection.listRule = null
    collection.viewRule = null
    app.save(collection)
  })
})
