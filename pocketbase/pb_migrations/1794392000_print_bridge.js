/// <reference path="../pb_data/types.d.ts" />

const textField = (id, name, options = {}) => new TextField({
  id,
  name,
  required: false,
  min: 0,
  max: 255,
  pattern: "",
  ...options,
})

const dateField = (id, name) => new DateField({
  id,
  name,
  required: false,
  min: "",
  max: "",
})

migrate((app) => {
  const users = app.findCollectionByNameOrId("users")
  const roles = users.fields.getByName("role")
  if (roles && !roles.values.includes("print_station")) roles.values = roles.values.concat(["print_station"])
  if (!users.fields.getByName("print_station_id")) users.fields.add(textField("text_user_print_station_id", "print_station_id", { max: 120 }))
  if (!users.fields.getByName("print_station_last_seen_at")) users.fields.add(dateField("date_user_print_station_last_seen", "print_station_last_seen_at"))
  app.save(users)

  let jobs
  try {
    jobs = app.findCollectionByNameOrId("print_jobs")
  } catch (e) {
    const stores = app.findCollectionByNameOrId("stores")
    const users = app.findCollectionByNameOrId("users")
    jobs = new Collection({
      type: "base",
      name: "print_jobs",
      system: false,
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
    })
    jobs.fields.add(new RelationField({ id: "relation_print_job_store", name: "store", collectionId: stores.id, required: true, cascadeDelete: true, maxSelect: 1, minSelect: 0 }))
    jobs.fields.add(textField("text_print_job_bill", "bill_id", { max: 40, required: true }))
    jobs.fields.add(new SelectField({ id: "select_print_job_type", name: "print_type", required: true, maxSelect: 1, values: ["bill", "session"] }))
    jobs.fields.add(new SelectField({ id: "select_print_job_status", name: "status", required: true, maxSelect: 1, values: ["queued", "claimed", "printing", "printed", "failed", "cancelled"] }))
    jobs.fields.add(textField("text_print_job_request", "request_id", { max: 120, required: true }))
    jobs.fields.add(new RelationField({ id: "relation_print_job_requested_by", name: "requested_by", collectionId: users.id, required: false, cascadeDelete: false, maxSelect: 1, minSelect: 0 }))
    jobs.fields.add(textField("text_print_job_station", "station_id", { max: 120 }))
    jobs.fields.add(textField("text_print_job_claimed_by", "claimed_by", { max: 40 }))
    jobs.fields.add(new NumberField({ id: "number_print_job_attempts", name: "attempts", required: false, min: 0, max: null, onlyInt: true, default: 0 }))
    jobs.fields.add(textField("text_print_job_error", "last_error", { max: 1000 }))
    jobs.fields.add(dateField("date_print_job_claimed", "claimed_at"))
    jobs.fields.add(dateField("date_print_job_printed", "printed_at"))
    jobs.fields.add(new AutodateField({ id: "autodate_print_job_created", name: "created", onCreate: true, onUpdate: false, required: false, system: false, hidden: false, presentable: false }))
    jobs.fields.add(new AutodateField({ id: "autodate_print_job_updated", name: "updated", onCreate: true, onUpdate: true, required: false, system: false, hidden: false, presentable: false }))
  }

  app.save(jobs)
  jobs.indexes = [
    "CREATE INDEX idx_print_jobs_store_status_created ON print_jobs (store, status, created)",
    "CREATE UNIQUE INDEX idx_print_jobs_store_request ON print_jobs (store, request_id)",
  ]
  app.save(jobs)
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("print_jobs")) } catch (e) {}
  const users = app.findCollectionByNameOrId("users")
  const roles = users.fields.getByName("role")
  if (roles) roles.values = roles.values.filter((value) => value !== "print_station")
  try { users.fields.removeByName("print_station_id") } catch (e) {}
  try { users.fields.removeByName("print_station_last_seen_at") } catch (e) {}
  app.save(users)
})
