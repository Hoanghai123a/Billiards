/// <reference path="../pb_data/types.d.ts" />

const relation = (id, name, collectionId, required = true, cascadeDelete = true) => ({ id, name, type: "relation", collectionId, required, cascadeDelete, maxSelect: 1, minSelect: 0, system: false, hidden: false, presentable: false })
const text = (id, name, max, required = false) => ({ id, name, type: "text", required, max, min: 0, pattern: "", system: false, hidden: false, presentable: false, help: "" })

migrate((app) => {
  const stores = app.findCollectionByNameOrId("stores")
  const products = app.findCollectionByNameOrId("products")
  const movements = app.findCollectionByNameOrId("inventory_movements")

  if (!products.fields.getByName("is_ingredient")) products.fields.add(new BoolField({ id: "bool_product_is_ingredient", name: "is_ingredient", required: false }))
  if (!products.fields.getByName("uses_ingredients")) products.fields.add(new BoolField({ id: "bool_product_uses_ingredients", name: "uses_ingredients", required: false }))
  app.save(products)

  let ingredients
  try { ingredients = app.findCollectionByNameOrId("ingredients") } catch (e) {
    ingredients = new Collection({
      type: "base", name: "ingredients",
      fields: [
        relation("relation_ingredient_store", "store", stores.id),
        relation("relation_ingredient_product", "product", products.id, false, true),
        text("text_ingredient_name", "name", 255, true),
        text("text_ingredient_unit", "unit_label", 30, true),
        { id: "number_ingredient_purchase_price", name: "purchase_price", type: "number", required: false, min: 0, max: null, onlyInt: true, default: 0, system: false, hidden: false, presentable: false, help: "" },
        { id: "bool_ingredient_active", name: "is_active", type: "bool", required: false, system: false, hidden: false, presentable: false },
        { id: "autodate_ingredient_created", name: "created", type: "autodate", onCreate: true, onUpdate: false, system: false, hidden: false, presentable: false },
        { id: "autodate_ingredient_updated", name: "updated", type: "autodate", onCreate: true, onUpdate: true, system: false, hidden: false, presentable: false }
      ],
      indexes: ["CREATE UNIQUE INDEX idx_ingredients_store_name ON ingredients (store, name)", "CREATE UNIQUE INDEX idx_ingredients_product ON ingredients (product) WHERE product != ''"],
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null
    })
    app.save(ingredients)
  }

  let recipes
  try { recipes = app.findCollectionByNameOrId("product_recipes") } catch (e) {
    recipes = new Collection({
      type: "base", name: "product_recipes",
      fields: [
        relation("relation_recipe_store", "store", stores.id), relation("relation_recipe_product", "product", products.id), relation("relation_recipe_ingredient", "ingredient", ingredients.id),
        { id: "number_recipe_quantity", name: "quantity", type: "number", required: true, min: 0.001, max: 1000000, onlyInt: false, default: 0, system: false, hidden: false, presentable: false, help: "" },
        { id: "autodate_recipe_created", name: "created", type: "autodate", onCreate: true, onUpdate: false, system: false, hidden: false, presentable: false },
        { id: "autodate_recipe_updated", name: "updated", type: "autodate", onCreate: true, onUpdate: true, system: false, hidden: false, presentable: false }
      ],
      indexes: ["CREATE UNIQUE INDEX idx_recipe_product_ingredient ON product_recipes (product, ingredient)"],
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null
    })
    app.save(recipes)
  }

  if (!movements.fields.getByName("ingredient")) {
    movements.fields.add(new RelationField({ id: "relation_inventory_ingredient", name: "ingredient", collectionId: ingredients.id, required: false, cascadeDelete: false, maxSelect: 1, minSelect: 0 }))
    movements.indexes = [...movements.indexes, "CREATE INDEX idx_inventory_store_ingredient_time ON inventory_movements (store, ingredient, occurred_at)"]
    app.save(movements)
  }
}, (app) => {
  try { const movements = app.findCollectionByNameOrId("inventory_movements"); if (movements.fields.getByName("ingredient")) movements.fields.removeByName("ingredient"); movements.indexes = movements.indexes.filter((value) => !String(value).includes("idx_inventory_store_ingredient_time")); app.save(movements) } catch (e) {}
  try { app.delete(app.findCollectionByNameOrId("product_recipes")) } catch (e) {}
  try { app.delete(app.findCollectionByNameOrId("ingredients")) } catch (e) {}
  try { const products = app.findCollectionByNameOrId("products"); if (products.fields.getByName("is_ingredient")) products.fields.removeByName("is_ingredient"); if (products.fields.getByName("uses_ingredients")) products.fields.removeByName("uses_ingredients"); app.save(products) } catch (e) {}
})
