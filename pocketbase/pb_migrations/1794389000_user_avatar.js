/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const users = app.findCollectionByNameOrId("users")
  const avatar = users.fields.getByName("avatar")
  avatar.maxSize = 1024 * 1024
  avatar.mimeTypes = ["image/jpeg", "image/png", "image/webp"]
  avatar.thumbs = ["128x128"]
  avatar.protected = false
  app.save(users)
}, (app) => {
  const users = app.findCollectionByNameOrId("users")
  const avatar = users.fields.getByName("avatar")
  avatar.maxSize = 0
  avatar.mimeTypes = ["image/jpeg", "image/png", "image/svg+xml", "image/gif", "image/webp"]
  avatar.thumbs = []
  avatar.protected = false
  app.save(users)
})
