/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const events = app.findCollectionByNameOrId("table_bill_events")
  const field = events.fields.getByName("event_type")
  for (const value of ["light_on", "light_off"]) {
    if (field && !field.values.includes(value)) field.values = field.values.concat([value])
  }
  app.save(events)
})

