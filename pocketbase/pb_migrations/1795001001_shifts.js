/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const stores = app.findCollectionByNameOrId("stores")
  const users = app.findCollectionByNameOrId("users")
  const make = (name, fields, indexes) => { try { app.findCollectionByNameOrId(name); return } catch (e) {} return app.save(new Collection({ type: "base", name, system: false, listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null, fields: fields.concat([{ id: `autodate_${name}_created`, name: "created", type: "autodate", onCreate: true, onUpdate: false, system: false }, { id: `autodate_${name}_updated`, name: "updated", type: "autodate", onCreate: true, onUpdate: true, system: false }]), indexes })) }
  make("shift_staff_options", [
    { id: "relation_shift_option_store", name: "store", type: "relation", collectionId: stores.id, required: true, maxSelect: 1 },
    { id: "relation_shift_option_staff", name: "staff", type: "relation", collectionId: users.id, required: true, maxSelect: 1 },
    { id: "bool_shift_option_active", name: "active", type: "bool", required: false },
  ], ["CREATE UNIQUE INDEX idx_shift_options_store_staff ON shift_staff_options (store, staff)"])
  make("shifts", [
    { id: "relation_shift_store", name: "store", type: "relation", collectionId: stores.id, required: true, maxSelect: 1 },
    { id: "select_shift_status", name: "status", type: "select", values: ["open", "closed"], maxSelect: 1, required: true },
    { id: "date_shift_started", name: "started_at", type: "date", required: true },
    { id: "date_shift_closed", name: "closed_at", type: "date", required: false },
    { id: "relation_shift_closed_by", name: "closed_by", type: "relation", collectionId: users.id, maxSelect: 1 },
    { id: "number_shift_opening_cash", name: "opening_cash", type: "number", required: false },
    { id: "number_shift_revenue", name: "revenue", type: "number", required: false },
    { id: "bool_shift_revenue_override_enabled", name: "revenue_override_enabled", type: "bool", required: false },
    { id: "number_shift_revenue_override", name: "revenue_override", type: "number", required: false },
    { id: "number_shift_revenue_cash", name: "revenue_cash", type: "number", required: false },
    { id: "number_shift_revenue_transfer", name: "revenue_transfer", type: "number", required: false },
    { id: "number_shift_revenue_wallet", name: "revenue_wallet", type: "number", required: false },
    { id: "number_shift_handover_other", name: "handover_other", type: "number", required: false },
    { id: "number_shift_actual_account", name: "actual_account", type: "number", required: false },
    { id: "number_shift_actual_cash", name: "actual_cash", type: "number", required: false },
    { id: "number_shift_actual_other", name: "actual_other", type: "number", required: false },
    { id: "number_shift_theoretical", name: "theoretical_total", type: "number", required: false },
    { id: "number_shift_handed", name: "handed_total", type: "number", required: false },
    { id: "number_shift_difference", name: "difference", type: "number", required: false },
  ], ["CREATE UNIQUE INDEX idx_shifts_open_store ON shifts (store) WHERE status = 'open'"])
  make("shift_members", [
    { id: "relation_shift_member_shift", name: "shift", type: "relation", collectionId: app.findCollectionByNameOrId("shifts").id, required: true, maxSelect: 1, cascadeDelete: true },
    { id: "relation_shift_member_user", name: "user", type: "relation", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
  ], ["CREATE UNIQUE INDEX idx_shift_members_shift_user ON shift_members (shift, user)"])
}, (app) => { for (const name of ["shift_members", "shifts", "shift_staff_options"]) { try { app.delete(app.findCollectionByNameOrId(name)) } catch (e) {} } })

