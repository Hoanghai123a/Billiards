/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const items = app.findCollectionByNameOrId("table_bill_items");
  if (!items.fields.getByName("merged_time_snapshot")) {
    items.fields.add(new JSONField({
      name: "merged_time_snapshot", required: false, maxSize: 2000000,
    }));
  }
  app.save(items);
}, (app) => {
  const items = app.findCollectionByNameOrId("table_bill_items");
  items.fields.removeByName("merged_time_snapshot");
  app.save(items);
});
