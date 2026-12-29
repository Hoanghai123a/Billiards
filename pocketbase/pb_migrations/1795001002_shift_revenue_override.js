/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const shifts = app.findCollectionByNameOrId("shifts")
  if (!shifts.fields.getByName("revenue_override_enabled")) shifts.fields.add(new BoolField({ id: "bool_shift_revenue_override_enabled", name: "revenue_override_enabled", required: false }))
  if (!shifts.fields.getByName("revenue_override")) shifts.fields.add(new NumberField({ id: "number_shift_revenue_override", name: "revenue_override", required: false }))
  return app.save(shifts)
}, (app) => {
  const shifts = app.findCollectionByNameOrId("shifts")
  try { shifts.fields.removeByName("revenue_override_enabled") } catch (e) {}
  try { shifts.fields.removeByName("revenue_override") } catch (e) {}
  return app.save(shifts)
})
