/// <reference path="../pb_data/types.d.ts" />

const f = (id, name, type, options = {}) => ({ id, name, type, system: false, hidden: false, presentable: false, required: false, ...options })
const relation = (id, name, collectionId, required = true) => ({ id, name, type: "relation", collectionId, cascadeDelete: false, minSelect: 0, maxSelect: 1, required, system: false, hidden: false, presentable: false })
const base = (name, fields, indexes, rules) => new Collection({ type: "base", name, fields: fields.concat([
  { id: `created_${name}`, name: "created", type: "autodate", onCreate: true, onUpdate: false, system: false, hidden: false, presentable: false },
  { id: `updated_${name}`, name: "updated", type: "autodate", onCreate: true, onUpdate: true, system: false, hidden: false, presentable: false }
]), indexes, listRule: rules.list, viewRule: rules.view, createRule: rules.create, updateRule: rules.update, deleteRule: rules.delete })

migrate((app) => {
  const stores = app.findCollectionByNameOrId("stores")
  const users = app.findCollectionByNameOrId("users")
  const bills = app.findCollectionByNameOrId("table_bills")
  const products = app.findCollectionByNameOrId("products")
  const ownAdmin = '@request.auth.id != "" && @request.auth.role = "admin" && @request.auth.store = store'
  const ownStaff = '@request.auth.id != "" && @request.auth.store = store'

  const campaigns = base("lucky_spin_campaigns", [
    relation("relation_lucky_campaign_store", "store", stores.id),
    relation("relation_lucky_campaign_created_by", "created_by", users.id, false),
    f("text_lucky_campaign_name", "name", "text", { max: 160 }),
    f("bool_lucky_campaign_active", "active", "bool", { default: true }),
    f("date_lucky_campaign_start", "start_at", "date"),
    f("date_lucky_campaign_end", "end_at", "date"),
    f("number_lucky_campaign_min_amount", "min_amount", "number", { min: 0, max: null, onlyInt: true, default: 0 }),
    f("text_lucky_campaign_product_ids", "product_ids", "text", { max: 5000 }),
    f("number_lucky_campaign_min_minutes", "min_minutes", "number", { min: 0, max: null, onlyInt: true, default: 0 }),
    f("text_lucky_campaign_prizes", "prizes", "text", { max: 20000 })
  ], ["CREATE INDEX idx_lucky_campaign_store_active ON lucky_spin_campaigns (store, active, start_at, end_at)"], { list: ownAdmin, view: ownStaff, create: ownAdmin, update: ownAdmin, delete: ownAdmin })

  const results = base("lucky_spin_results", [
    relation("relation_lucky_result_store", "store", stores.id),
    relation("relation_lucky_result_campaign", "campaign", campaigns.id),
    relation("relation_lucky_result_bill", "bill", bills.id),
    relation("relation_lucky_result_actor", "actor", users.id, false),
    f("text_lucky_result_token", "token", "text", { max: 120 }),
    f("select_lucky_result_status", "status", "select", { maxSelect: 1, values: ["pending", "won", "lost"] }),
    f("text_lucky_result_prize_name", "prize_name", "text", { max: 160 }),
    f("text_lucky_result_prize_code", "prize_code", "text", { max: 80 }),
    f("number_lucky_result_prize_index", "prize_index", "number", { min: -1, max: null, onlyInt: true, default: -1 }),
    f("bool_lucky_result_redeemed", "redeemed", "bool", { default: false }),
    f("select_lucky_result_claim_status", "claim_status", "select", { maxSelect: 1, values: ["unclaimed", "processing", "claimed"], default: "unclaimed" }),
    f("date_lucky_result_spun_at", "spun_at", "date"),
    f("date_lucky_result_redeemed_at", "redeemed_at", "date")
  ], [
    "CREATE UNIQUE INDEX idx_lucky_result_bill_campaign ON lucky_spin_results (bill, campaign)",
    "CREATE UNIQUE INDEX idx_lucky_result_token ON lucky_spin_results (token)",
    "CREATE INDEX idx_lucky_result_store_created ON lucky_spin_results (store, created)"
  ], { list: ownStaff, view: ownStaff, create: null, update: null, delete: null })
  app.save(campaigns)
  app.save(results)
}, (app) => {
  ;["lucky_spin_results", "lucky_spin_campaigns"].forEach((name) => { try { app.delete(app.findCollectionByNameOrId(name)) } catch (e) {} })
})
