/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const stores = app.findCollectionByNameOrId("stores")
  const products = app.findCollectionByNameOrId("products")
  if (!stores.fields.getByName("inventory_alert_days")) stores.fields.add(new NumberField({ id: "number_store_inventory_alert_days", name: "inventory_alert_days", required: false, min: 1, max: 365, onlyInt: true }))
  if (!products.fields.getByName("inventory_alert_days")) products.fields.add(new NumberField({ id: "number_product_inventory_alert_days", name: "inventory_alert_days", required: false, min: 1, max: 365, onlyInt: true }))
  app.save(stores)
  return app.save(products)
}, (app) => {
  const stores = app.findCollectionByNameOrId("stores")
  const products = app.findCollectionByNameOrId("products")
  if (stores.fields.getByName("inventory_alert_days")) stores.fields.removeByName("inventory_alert_days")
  if (products.fields.getByName("inventory_alert_days")) products.fields.removeByName("inventory_alert_days")
  app.save(stores)
  return app.save(products)
})
