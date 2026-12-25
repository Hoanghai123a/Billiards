/// <reference path="../pb_data/types.d.ts" />

const textField = (id, name, options = {}) => new TextField({ id, name, required: false, min: 0, max: 255, pattern: "", ...options })

migrate((app) => {
  const jobs = app.findCollectionByNameOrId("print_jobs")
  const type = jobs.fields.getByName("print_type")
  if (type && !type.values.includes("inventory")) type.values = type.values.concat(["inventory"])
  const billId = jobs.fields.getByName("bill_id")
  if (billId) billId.required = false
  if (!jobs.fields.getByName("print_payload")) jobs.fields.add(textField("text_print_job_payload", "print_payload", { max: 600000 }))
  app.save(jobs)
}, (app) => {
  const jobs = app.findCollectionByNameOrId("print_jobs")
  try { jobs.fields.removeByName("print_payload") } catch (e) {}
  const type = jobs.fields.getByName("print_type")
  if (type) type.values = type.values.filter((value) => value !== "inventory")
  app.save(jobs)
})
