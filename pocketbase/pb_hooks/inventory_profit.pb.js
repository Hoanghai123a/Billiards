/// <reference path="../pb_data/types.d.ts" />

routerUse((c) => {
  const request = c.request
  const method = request.method.toUpperCase()
  const path = request.url.path
  const routes = {
    "GET /api/admin/inventory": true,
    "GET /api/admin/inventory/settings": true,
    "PATCH /api/admin/inventory/settings": true,
    "POST /api/admin/inventory/movement": true,
    "GET /api/admin/ingredients": true,
    "POST /api/admin/ingredients": true,
    "PATCH /api/admin/ingredients": true,
    "DELETE /api/admin/ingredients": true,
    "GET /api/admin/product-composition": true,
    "PUT /api/admin/product-composition": true,
    "POST /api/admin/expenses": true,
    "GET /api/admin/dashboard": true
  }
  if (!routes[method + " " + path]) return c.next()

  const info = c.requestInfo()
  const auth = info.authRecord || info.auth || c.auth || null
  if (!auth) throw new UnauthorizedError("Cần đăng nhập")
  if (auth.get("role") !== "admin") throw new ForbiddenError("Chỉ admin mới được thao tác")
  const store = String(auth.get("store") || "")
  if (!store) throw new ForbiddenError("Tài khoản chưa thuộc cửa hàng")

  const sumInventory = (app, field, id) => {
    const result = new DynamicModel({ quantity: 0 })
    app.db().newQuery(
      "SELECT COALESCE(SUM(quantity_delta), 0.0) AS quantity FROM inventory_movements WHERE store = {:store} AND " + field + " = {:id}"
    ).bind({ store, id }).one(result)
    return Number(result.quantity) || 0
  }
  const productInventory = (app, productId) => sumInventory(app, "product", productId)
  const ingredientInventory = (app, ingredientId) => sumInventory(app, "ingredient", ingredientId)

  const ingredientReserved = (app, ingredientId) => {
    const recipes = {}
    app.findRecordsByFilter("product_recipes", "store = {:store} && ingredient = {:ingredient}", "created", -1, 0, { store, ingredient: ingredientId }).forEach((row) => {
      recipes[String(row.get("product") || "")] = Number(row.get("quantity")) || 0
    })
    try {
      const ingredient = app.findRecordById("ingredients", ingredientId)
      const linkedProduct = String(ingredient.get("product") || "")
      if (linkedProduct) recipes[linkedProduct] = (recipes[linkedProduct] || 0) + 1
    } catch (e) {}
    if (!Object.keys(recipes).length) return 0
    return app.findRecordsByFilter("table_bill_items", "store = {:store} && billing_unit != 'hour' && (bill.status = 'open' || bill.status = 'wallet_pending' || bill.status = 'stopped')", "created", -1, 0, { store }).reduce((sum, item) => {
      if (["cancelled", "approval_pending", "rejected"].includes(String(item.get("queue_status") || ""))) return sum
      return sum + (recipes[String(item.get("product") || "")] || 0) * Math.max(0, Number(item.get("quantity")) || 0)
    }, 0)
  }

  const inventoryRequired = () => {
    const value = $app.findRecordById("stores", store).get("inventory_required")
    return value === undefined || value === null || value === "" ? true : value === true || value === 1 || value === "true"
  }

  const inventoryAlertDefault = 2
  const inventoryAlertDays = () => {
    const value = Number($app.findRecordById("stores", store).get("inventory_alert_days"))
    return Number.isInteger(value) && value > 0 ? value : inventoryAlertDefault
  }

  const reservedQuantity = (app, productId) => {
    const bills = app.findRecordsByFilter("table_bills", "store = {:store} && (status = 'open' || status = 'wallet_pending' || status = 'stopped')", "created", -1, 0, { store })
    const activeBills = {}
    bills.forEach((bill) => { activeBills[bill.id] = true })
    const items = app.findRecordsByFilter("table_bill_items", "store = {:store} && product = {:product}", "created", -1, 0, { store, product: productId })
    return items.reduce((sum, item) => {
      if (!activeBills[String(item.get("bill") || "")] || item.get("billing_unit") === "hour" || ["cancelled", "approval_pending", "rejected"].includes(String(item.get("queue_status") || ""))) return sum
      return sum + Math.max(0, Number(item.get("quantity")) || 0)
    }, 0)
  }

  if (method === "GET" && path === "/api/admin/inventory/settings") {
    const raw = $app.findRecordById("stores", store).get("inventory_alert_days")
    return c.json(200, { inventoryRequired: inventoryRequired(), inventoryAlertDays: Number.isInteger(Number(raw)) && Number(raw) > 0 ? Number(raw) : null })
  }

  if (method === "PATCH" && path === "/api/admin/inventory/settings") {
    const input = info.body || {}
    if (typeof input.inventoryRequired !== "boolean") throw new BadRequestError("Thiết lập tồn kho không hợp lệ")
    const alertDays = input.inventoryAlertDays === null || input.inventoryAlertDays === "" ? null : Number(input.inventoryAlertDays)
    if (alertDays !== null && (!Number.isInteger(alertDays) || alertDays < 1 || alertDays > 365)) throw new BadRequestError("Số ngày cảnh báo phải từ 1 đến 365")
    const storeRecord = $app.findRecordById("stores", store)
    storeRecord.set("inventory_required", input.inventoryRequired)
    storeRecord.set("inventory_alert_days", alertDays)
    $app.save(storeRecord)
    return c.json(200, { inventoryRequired: input.inventoryRequired, inventoryAlertDays: alertDays })
  }

  const ingredientJson = (ingredient) => {
    const onHand = ingredientInventory($app, ingredient.id)
    const reserved = ingredientReserved($app, ingredient.id)
    return { id: ingredient.id, store, product: String(ingredient.get("product") || ""), name: ingredient.get("name"), unitLabel: ingredient.get("unit_label") || "đơn vị", purchasePrice: Number(ingredient.get("purchase_price")) || 0, isActive: ingredient.get("is_active") === true, onHand, reserved, available: onHand - reserved }
  }

  if (method === "GET" && path === "/api/admin/ingredients") {
    const items = $app.findRecordsByFilter("ingredients", "store = {:store}", "name", -1, 0, { store }).map(ingredientJson)
    return c.json(200, { items })
  }

  if (["POST", "PATCH"].includes(method) && path === "/api/admin/ingredients") {
    const input = info.body || {}
    const name = String(input.name || "").trim()
    const unitLabel = String(input.unitLabel || "").trim()
    const purchasePrice = Number(input.purchasePrice || 0)
    if (!name || name.length > 255 || !unitLabel || unitLabel.length > 30) throw new BadRequestError("Tên và đơn vị nguyên liệu không hợp lệ")
    if (!Number.isSafeInteger(purchasePrice) || purchasePrice < 0) throw new BadRequestError("Giá nhập phải là số nguyên không âm")
    let saved
    $app.runInTransaction((txApp) => {
      const ingredient = method === "PATCH" ? txApp.findRecordById("ingredients", String(input.id || "")) : new Record(txApp.findCollectionByNameOrId("ingredients"))
      if (method === "PATCH" && ingredient.get("store") !== store) throw new ForbiddenError("Nguyên liệu không thuộc cửa hàng")
      if (ingredient.get("product")) throw new BadRequestError("Hãy sửa nguyên liệu này từ mặt hàng liên kết")
      const duplicate = txApp.findRecordsByFilter("ingredients", "store = {:store} && name = {:name}", "created", 2, 0, { store, name }).find((row) => row.id !== ingredient.id)
      if (duplicate) throw new BadRequestError("Tên nguyên liệu đã tồn tại")
      ingredient.set("store", store); ingredient.set("name", name); ingredient.set("unit_label", unitLabel); ingredient.set("purchase_price", purchasePrice); ingredient.set("is_active", true)
      txApp.save(ingredient); saved = ingredient
    })
    return c.json(200, { item: ingredientJson(saved) })
  }

  if (method === "DELETE" && path === "/api/admin/ingredients") {
    const ingredient = $app.findRecordById("ingredients", String((info.body || {}).id || ""))
    if (ingredient.get("store") !== store) throw new ForbiddenError("Nguyên liệu không thuộc cửa hàng")
    if (ingredient.get("product")) throw new BadRequestError("Không thể xóa nguyên liệu đang liên kết mặt hàng")
    if ($app.findRecordsByFilter("product_recipes", "ingredient = {:ingredient}", "created", 1, 0, { ingredient: ingredient.id }).length) throw new BadRequestError("Nguyên liệu đang được dùng trong công thức")
    if (ingredientInventory($app, ingredient.id) !== 0) throw new BadRequestError("Chỉ được xóa nguyên liệu có tồn bằng 0")
    $app.delete(ingredient)
    return c.json(200, { ok: true })
  }

  if (method === "GET" && path === "/api/admin/product-composition") {
    const product = $app.findRecordById("products", String((info.query || {}).productId || ""))
    if (product.get("store") !== store) throw new ForbiddenError("Mặt hàng không thuộc cửa hàng")
    const ingredients = {}; $app.findRecordsByFilter("ingredients", "store = {:store}", "name", -1, 0, { store }).forEach((row) => { ingredients[row.id] = row })
    const recipe = $app.findRecordsByFilter("product_recipes", "store = {:store} && product = {:product}", "created", -1, 0, { store, product: product.id }).map((row) => {
      const ingredient = ingredients[String(row.get("ingredient") || "")]
      return { ingredientId: ingredient.id, ingredientName: ingredient.get("name"), unitLabel: ingredient.get("unit_label") || "đơn vị", quantity: Number(row.get("quantity")) || 0 }
    })
    return c.json(200, { isIngredient: product.get("is_ingredient") === true, usesIngredients: product.get("uses_ingredients") === true, recipe })
  }

  if (method === "PUT" && path === "/api/admin/product-composition") {
    const input = info.body || {}; const productId = String(input.productId || "")
    const isIngredient = input.isIngredient === true; const usesIngredients = input.usesIngredients === true
    const recipe = Array.isArray(input.recipe) ? input.recipe : []
    if (isIngredient && usesIngredients) throw new BadRequestError("Mặt hàng không thể vừa là nguyên liệu vừa dùng công thức")
    if (usesIngredients && !recipe.length) throw new BadRequestError("Công thức cần ít nhất một nguyên liệu")
    $app.runInTransaction((txApp) => {
      const product = txApp.findRecordById("products", productId)
      if (product.get("store") !== store || product.get("billing_unit") === "hour") throw new ForbiddenError("Mặt hàng không hợp lệ")
      const activeBills = {}
      txApp.findRecordsByFilter("table_bills", "store = {:store} && (status = 'open' || status = 'wallet_pending' || status = 'stopped')", "created", -1, 0, { store }).forEach((bill) => { activeBills[bill.id] = String(bill.get("table_name") || "Bàn") })
      const activeProductItems = txApp.findRecordsByFilter("table_bill_items", "store = {:store} && product = {:product}", "created", -1, 0, { store, product: productId })
      const activeItem = activeProductItems.find((item) => activeBills[String(item.get("bill") || "")])
      if (activeItem) throw new BadRequestError("Không thể đổi cấu hình tồn khi mặt hàng đang có trong hóa đơn mở tại " + activeBills[String(activeItem.get("bill") || "")])
      const seen = {}
      recipe.forEach((line) => {
        const id = String(line.ingredientId || ""); const quantity = Number(line.quantity)
        if (!id || seen[id] || !Number.isFinite(quantity) || quantity <= 0 || Math.round(quantity * 1000) / 1000 !== quantity) throw new BadRequestError("Công thức có nguyên liệu hoặc định lượng không hợp lệ")
        const ingredient = txApp.findRecordById("ingredients", id)
        if (ingredient.get("store") !== store || ingredient.get("is_active") !== true) throw new BadRequestError("Nguyên liệu không khả dụng")
        seen[id] = true
      })
      product.set("is_ingredient", isIngredient); product.set("uses_ingredients", usesIngredients); txApp.save(product)
      const linked = txApp.findRecordsByFilter("ingredients", "store = {:store} && product = {:product}", "created", 1, 0, { store, product: productId })[0]
      if (isIngredient) {
        const ingredient = linked || new Record(txApp.findCollectionByNameOrId("ingredients"))
        ingredient.set("store", store); ingredient.set("product", productId); ingredient.set("name", product.get("name")); ingredient.set("unit_label", product.get("unit_label") || "đơn vị"); ingredient.set("purchase_price", Number(product.get("purchase_price")) || 0); ingredient.set("is_active", true); txApp.save(ingredient)
        if (!linked) {
          const currentStock = productInventory(txApp, productId)
          if (currentStock) {
            const productMove = new Record(txApp.findCollectionByNameOrId("inventory_movements")); productMove.set("store", store); productMove.set("product", productId); productMove.set("movement_type", "adjustment"); productMove.set("quantity_delta", -currentStock); productMove.set("unit_cost", Number(product.get("purchase_price")) || 0); productMove.set("reference_type", "composition_conversion"); productMove.set("source_key", "composition-product-" + productId); productMove.set("note", "Chuyển tồn sang nguyên liệu dùng chung"); productMove.set("actor", auth.id); productMove.set("occurred_at", new Date().toISOString()); txApp.save(productMove)
            const ingredientMove = new Record(txApp.findCollectionByNameOrId("inventory_movements")); ingredientMove.set("store", store); ingredientMove.set("ingredient", ingredient.id); ingredientMove.set("movement_type", "adjustment"); ingredientMove.set("quantity_delta", currentStock); ingredientMove.set("unit_cost", Number(product.get("purchase_price")) || 0); ingredientMove.set("reference_type", "composition_conversion"); ingredientMove.set("source_key", "composition-ingredient-" + productId); ingredientMove.set("note", "Nhận tồn từ mặt hàng dùng chung"); ingredientMove.set("actor", auth.id); ingredientMove.set("occurred_at", new Date().toISOString()); txApp.save(ingredientMove)
          }
        }
      } else if (linked) {
        if (ingredientInventory(txApp, linked.id) !== 0 || txApp.findRecordsByFilter("product_recipes", "ingredient = {:ingredient}", "created", 1, 0, { ingredient: linked.id }).length) throw new BadRequestError("Không thể bỏ liên kết khi nguyên liệu còn tồn hoặc đang có trong công thức")
        txApp.delete(linked)
      }
      txApp.findRecordsByFilter("product_recipes", "store = {:store} && product = {:product}", "created", -1, 0, { store, product: productId }).forEach((row) => txApp.delete(row))
      if (usesIngredients) recipe.forEach((line) => { const row = new Record(txApp.findCollectionByNameOrId("product_recipes")); row.set("store", store); row.set("product", productId); row.set("ingredient", String(line.ingredientId)); row.set("quantity", Number(line.quantity)); txApp.save(row) })
    })
    return c.json(200, { ok: true })
  }

  if (method === "GET" && path === "/api/admin/inventory") {
    const search = String((info.query || {}).search || "").trim().slice(0, 80)
    const stockType = String((info.query || {}).stockType || "product")
    if (stockType === "ingredient") {
      const ingredients = $app.findRecordsByFilter("ingredients", "store = {:store}", "name", -1, 0, { store }).filter((row) => !search || String(row.get("name") || "").toLowerCase().includes(search.toLowerCase()))
      const names = {}; ingredients.forEach((row) => { names[row.id] = String(row.get("name") || "Nguyên liệu") })
      const items = ingredients.map((row) => { const base = ingredientJson(row); return { id: base.id, stockType: "ingredient", name: base.name, category: row.get("product") ? "Mặt hàng kiêm nguyên liệu" : "Nguyên liệu", isActive: base.isActive, billingUnit: "quantity", unitLabel: base.unitLabel, purchasePrice: base.purchasePrice, onHand: base.onHand, reserved: base.reserved, available: base.available, output10Days: 0, outputDays10: 0, inventoryAlertDays: inventoryAlertDays() } })
      const movements = $app.findRecordsByFilter("inventory_movements", "store = {:store} && ingredient != ''", "-occurred_at", 100, 0, { store }).map((movement) => ({ id: movement.id, productId: movement.get("ingredient"), productName: names[String(movement.get("ingredient") || "")] || "Nguyên liệu", stockType: "ingredient", movementType: movement.get("movement_type"), quantityDelta: Number(movement.get("quantity_delta")) || 0, unitCost: Number(movement.get("unit_cost")) || 0, note: movement.get("note") || "", actorName: "", occurredAt: movement.get("occurred_at") }))
      return c.json(200, { items, movements })
    }
    let filter = "store = {:store} && billing_unit != 'hour' && kind != 'service' && is_ingredient != true && uses_ingredients != true"
    const params = { store }
    if (search) { filter += " && name ~ {:search}"; params.search = search }
    const products = $app.findRecordsByFilter("products", filter, "category,name", -1, 0, params)
    const productNames = {}
    const namedProducts = search
      ? $app.findRecordsByFilter("products", "store = {:store}", "category,name", -1, 0, { store })
      : products
    namedProducts.forEach((product) => { productNames[product.id] = String(product.get("name") || "Mặt hàng") })
    const onHandByProduct = {}
    const balances = arrayOf(new DynamicModel({ product: "", quantity: 0 }))
    $app.db().newQuery(
      "SELECT product, TOTAL(quantity_delta) AS quantity FROM inventory_movements WHERE store = {:store} AND product != '' GROUP BY product"
    ).bind({ store }).all(balances)
    balances.forEach((row) => { onHandByProduct[row.product] = Number(row.quantity) || 0 })
    const reservedByProduct = {}
    const reservedByTableByProduct = {}
    $app.findRecordsByFilter(
      "table_bill_items",
      "store = {:store} && billing_unit != 'hour' && (bill.status = 'open' || bill.status = 'wallet_pending' || bill.status = 'stopped')",
      "created",
      -1,
      0,
      { store }
    ).forEach((item) => {
      if (["cancelled", "approval_pending", "rejected"].includes(String(item.get("queue_status") || ""))) return
      const productId = String(item.get("product") || "")
      const quantity = Math.max(0, Number(item.get("quantity")) || 0)
      if (productId) {
        reservedByProduct[productId] = (reservedByProduct[productId] || 0) + quantity
        const billId = String(item.get("bill") || "")
        let tableName = "Bàn chưa xác định"
        if (billId) {
          try {
            const bill = $app.findRecordById("table_bills", billId)
            tableName = String(bill.get("table_name") || "Bàn chưa xác định")
          } catch (e) {}
        }
        if (!reservedByTableByProduct[productId]) reservedByTableByProduct[productId] = {}
        reservedByTableByProduct[productId][tableName] = (reservedByTableByProduct[productId][tableName] || 0) + quantity
      }
    })
    const outputSince = new Date(Date.now() - 10 * 86400000).toISOString()
    const outputByProduct = {}
    const outputDaysByProduct = {}
    $app.findRecordsByFilter("inventory_movements", "store = {:store} && movement_type = 'sale' && occurred_at >= {:since}", "occurred_at", -1, 0, { store, since: outputSince }).forEach((movement) => {
      const productId = String(movement.get("product") || "")
      outputByProduct[productId] = (outputByProduct[productId] || 0) + Math.max(0, -(Number(movement.get("quantity_delta")) || 0))
      const occurredAt = new Date(movement.get("occurred_at"))
      if (Number.isFinite(occurredAt.getTime())) {
        const localDay = new Date(occurredAt.getTime() + 25200000).toISOString().slice(0, 10)
        if (!outputDaysByProduct[productId]) outputDaysByProduct[productId] = {}
        outputDaysByProduct[productId][localDay] = true
      }
    })
    const items = products.map((product) => {
      const onHand = onHandByProduct[product.id] || 0
      const reserved = reservedByProduct[product.id] || 0
      const reservedByTable = Object.entries(reservedByTableByProduct[product.id] || {})
        .map(([tableName, quantity]) => ({ tableName, quantity: Number(quantity) || 0 }))
        .filter((row) => row.quantity > 0)
        .sort((a, b) => a.tableName.localeCompare(b.tableName, "vi"))
      return {
        id: product.id,
        stockType: "product",
        name: product.get("name"),
        category: product.get("category") || "Khác",
        isActive: product.get("is_active") === true,
        billingUnit: product.get("billing_unit") || "quantity",
        unitLabel: product.get("unit_label") || "lần",
        purchasePrice: Number(product.get("purchase_price")) || 0,
        onHand,
        reserved,
        reservedByTable,
        available: onHand - reserved,
        output10Days: outputByProduct[product.id] || 0,
        outputDays10: Object.keys(outputDaysByProduct[product.id] || {}).length,
        inventoryAlertDays: (() => { const value = Number(product.get("inventory_alert_days")); return Number.isInteger(value) && value > 0 ? value : inventoryAlertDays() })()
      }
    })
    const movements = $app.findRecordsByFilter("inventory_movements", "store = {:store}", "-occurred_at", 100, 0, { store })
    const actorNames = {}
    $app.findRecordsByFilter("users", "store = {:store}", "username", -1, 0, { store }).forEach((user) => {
      actorNames[user.id] = String(user.get("fullname") || user.get("username") || "Hệ thống")
    })
    return c.json(200, {
      items,
      movements: movements.map((movement) => {
        const productName = productNames[String(movement.get("product") || "")] || "Mặt hàng"
        const actorName = actorNames[String(movement.get("actor") || "")] || "Hệ thống"
        return {
          id: movement.id,
          productId: movement.get("product"),
          productName,
          stockType: "product",
          movementType: movement.get("movement_type"),
          quantityDelta: Number(movement.get("quantity_delta")) || 0,
          unitCost: Number(movement.get("unit_cost")) || 0,
          note: movement.get("note") || "",
          actorName,
          occurredAt: movement.get("occurred_at")
        }
      })
    })
  }

  if (method === "POST" && path === "/api/admin/inventory/movement") {
    const input = info.body || {}
    const stockType = String(input.stockType || "product")
    const productId = stockType === "product" ? String(input.itemId || input.productId || "") : ""
    const ingredientId = stockType === "ingredient" ? String(input.itemId || "") : ""
    const type = String(input.movementType || "")
    const quantity = Number(input.quantity)
    const unitCost = Number(input.unitCost || 0)
    const note = String(input.note || "").trim().slice(0, 500)
    if ((!productId && !ingredientId) || !["product", "ingredient"].includes(stockType) || !["in", "adjustment"].includes(type)) throw new BadRequestError("Thông tin giao dịch kho không hợp lệ")
    if (!Number.isFinite(quantity) || Math.abs(quantity) > 1000000 || Math.round(quantity * 1000) / 1000 !== quantity || quantity === 0 || (type === "in" && quantity < 0)) throw new BadRequestError("Số lượng phải có tối đa 3 chữ số thập phân; nhập kho cần số dương")
    if (!Number.isSafeInteger(unitCost) || unitCost < 0) throw new BadRequestError("Giá nhập phải là số nguyên không âm")
    const stockRecord = $app.findRecordById(stockType === "product" ? "products" : "ingredients", productId || ingredientId)
    if (stockRecord.get("store") !== store || (stockType === "product" && (stockRecord.get("billing_unit") === "hour" || stockRecord.get("kind") === "service" || stockRecord.get("uses_ingredients") === true || stockRecord.get("is_ingredient") === true))) throw new ForbiddenError("Đối tượng không thuộc kho cửa hàng")
    let result
    $app.runInTransaction((txApp) => {
      const txStock = txApp.findRecordById(stockType === "product" ? "products" : "ingredients", productId || ingredientId)
      if (txStock.get("store") !== store) throw new ForbiddenError("Đối tượng không thuộc kho cửa hàng")
      const onHand = stockType === "product" ? productInventory(txApp, productId) : ingredientInventory(txApp, ingredientId)
      const reserved = stockType === "product" ? reservedQuantity(txApp, productId) : ingredientReserved(txApp, ingredientId)
      if (type === "adjustment" && onHand + quantity < reserved) throw new BadRequestError("Không thể giảm tồn thấp hơn số lượng đang giữ trong hóa đơn")
      const movement = new Record(txApp.findCollectionByNameOrId("inventory_movements"))
      movement.set("store", store)
      movement.set("product", productId)
      movement.set("ingredient", ingredientId)
      movement.set("movement_type", type)
      movement.set("quantity_delta", quantity)
      movement.set("unit_cost", unitCost)
      movement.set("reference_type", "manual")
      movement.set("note", note || (type === "in" ? "Nhập kho" : "Điều chỉnh tồn kho"))
      movement.set("actor", auth.id)
      movement.set("occurred_at", new Date().toISOString())
      txApp.save(movement)
      if (type === "in") {
        const previousCost = Number(txStock.get("purchase_price")) || 0
        const baseQuantity = Math.max(0, onHand)
        txStock.set("purchase_price", baseQuantity + quantity > 0 ? Math.round((baseQuantity * previousCost + quantity * unitCost) / (baseQuantity + quantity)) : unitCost)
        txApp.save(txStock)
      }
      result = { onHand: onHand + quantity, reserved, available: onHand + quantity - reserved }
    })
    return c.json(200, { ok: true, ...result })
  }

  if (method === "POST" && path === "/api/admin/expenses") {
    const input = info.body || {}
    const amount = Number(input.amount)
    const category = String(input.category || "").trim()
    const note = String(input.note || "").trim()
    const spentAt = String(input.spentAt || "")
    const spentDate = /^\d{4}-\d{2}-\d{2}$/.test(spentAt) ? new Date(`${spentAt}T12:00:00+07:00`) : new Date(spentAt)
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestError("Số tiền chi phải là số nguyên dương")
    if (!category || category.length > 80) throw new BadRequestError("Nhóm chi phí là bắt buộc và tối đa 80 ký tự")
    if (note.length > 500) throw new BadRequestError("Ghi chú tối đa 500 ký tự")
    if ((!/^\d{4}-\d{2}-\d{2}$/.test(spentAt) && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(spentAt)) || !Number.isFinite(spentDate.getTime())) throw new BadRequestError("Thời điểm chi không hợp lệ")
    const expense = new Record($app.findCollectionByNameOrId("expenses"))
    expense.set("store", store)
    expense.set("amount", amount)
    expense.set("category", category)
    expense.set("note", note)
    expense.set("spent_at", spentDate.toISOString())
    expense.set("created_by", auth.id)
    $app.save(expense)
    return c.json(200, { id: expense.id, amount, category, note, spentAt })
  }

  if (method === "GET" && path === "/api/admin/dashboard") {
    const query = info.query || {}
    const from = String(query.from || "")
    const to = String(query.to || "")
    const parseRange = (value, end) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const parsed = new Date(`${value}T00:00:00+07:00`)
        return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? new Date(parsed.getTime() + (end ? 86400000 : 0)) : null
      }
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null
      const parsed = new Date(value)
      return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value ? new Date(parsed.getTime() + (end ? 60000 : 0)) : null
    }
    let fromDate = parseRange(from, false)
    let toDate = parseRange(to, true)
    if (!fromDate || !toDate || fromDate >= toDate) throw new BadRequestError("Khoảng thời gian không hợp lệ")
    const selectedDay = String(query.day || "")
    if (selectedDay) {
      const dayStart = new Date(`${selectedDay}T00:00:00+07:00`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDay) || !Number.isFinite(dayStart.getTime()) || new Date(dayStart.getTime() + 25200000).toISOString().slice(0, 10) !== selectedDay) throw new BadRequestError("Ngày xem chi tiết không hợp lệ")
      fromDate = new Date(Math.max(fromDate.getTime(), dayStart.getTime()))
      toDate = new Date(Math.min(toDate.getTime(), dayStart.getTime() + 86400000))
      if (fromDate >= toDate) throw new BadRequestError("Ngày xem chi tiết nằm ngoài khoảng thống kê")
    }
    const fromDb = fromDate.toISOString().replace("T", " ")
    const toDb = toDate.toISOString().replace("T", " ")
    const bills = $app.findRecordsByFilter("table_bills", "store = {:store} && status = 'paid' && paid_at >= {:from} && paid_at < {:to}", "paid_at", -1, 0, { store, from: fromDb, to: toDb })
    const linesByBill = {}
    $app.findRecordsByFilter("table_bill_items", "store = {:store} && bill.status = 'paid' && bill.paid_at >= {:from} && bill.paid_at < {:to}", "created", -1, 0, { store, from: fromDb, to: toDb }).forEach((line) => {
      const billId = String(line.get("bill") || "")
      if (billId) (linesByBill[billId] ||= []).push(line)
    })
    const products = {}
    const daily = {}
    const hourly = {}
    let totalRevenue = 0
    let goodsCost = 0
    let paidBills = 0
    for (const bill of bills) {
      const lines = linesByBill[bill.id] || []
      const gross = lines.reduce((sum, item) => sum + Math.max(0, Number(item.get("line_total")) || 0), 0)
      const paid = Math.max(0, Math.round(Number(bill.get("total_amount")) || 0))
      let allocated = 0
      const date = new Date(new Date(bill.get("paid_at")).getTime() + 25200000).toISOString().slice(0, 10)
      const hour = new Date(Math.floor((new Date(bill.get("paid_at")).getTime() + 25200000) / 3600000) * 3600000 - 25200000).toISOString()
      const day = daily[date] || { date, revenue: 0, productCost: 0, expenses: 0, profit: 0 }
      const hourRow = hourly[hour] || { hour, revenue: 0, productCost: 0, expenses: 0, profit: 0 }
      for (let index = 0; index < lines.length; index++) {
        const line = lines[index]
        const quantity = Math.max(0, Number(line.get("quantity")) || 0)
        const lineGross = Math.max(0, Number(line.get("line_total")) || 0)
        const revenue = index === lines.length - 1 ? paid - allocated : gross ? Math.floor(paid * lineGross / gross) : 0
        allocated += revenue
        const cost = Math.round(quantity * (Number(line.get("purchase_price")) || 0))
        let productId = String(line.get("product") || "")
        let productName = String(line.get("product_name") || "Mặt hàng")
        const unitLabel = String(line.get("unit_label") || "")
        if (!productId) productId = "deleted:" + productName
        const row = products[productId] || { productId, name: productName, unitLabel, outputQuantity: 0, revenue: 0, cost: 0, profit: 0 }
        row.outputQuantity += quantity
        row.revenue += revenue
        row.cost += cost
        row.profit += revenue - cost
        products[productId] = row
        totalRevenue += revenue
        goodsCost += cost
        day.revenue += revenue
        day.productCost += cost
        day.profit += revenue - cost
        hourRow.revenue += revenue
        hourRow.productCost += cost
        hourRow.profit += revenue - cost
      }
      paidBills++
      daily[date] = day
      hourly[hour] = hourRow
    }
    const expenses = $app.findRecordsByFilter("expenses", "store = {:store} && spent_at >= {:from} && spent_at < {:to}", "-spent_at", -1, 0, { store, from: fromDb, to: toDb })
    let otherExpenses = 0
    for (const expense of expenses) {
      const amount = Math.max(0, Math.round(Number(expense.get("amount")) || 0))
      otherExpenses += amount
      const date = new Date(new Date(expense.get("spent_at")).getTime() + 25200000).toISOString().slice(0, 10)
      const hour = new Date(Math.floor((new Date(expense.get("spent_at")).getTime() + 25200000) / 3600000) * 3600000 - 25200000).toISOString()
      const day = daily[date] || { date, revenue: 0, productCost: 0, expenses: 0, profit: 0 }
      const hourRow = hourly[hour] || { hour, revenue: 0, productCost: 0, expenses: 0, profit: 0 }
      day.expenses += amount
      day.profit -= amount
      hourRow.expenses += amount
      hourRow.profit -= amount
      daily[date] = day
      hourly[hour] = hourRow
    }
    return c.json(200, {
      from,
      to,
      summary: { totalRevenue, goodsCost, otherExpenses, totalExpenses: goodsCost + otherExpenses, profit: totalRevenue - goodsCost - otherExpenses, paidBills },
      products: Object.values(products).sort((a, b) => b.revenue - a.revenue),
      daily: Object.values(daily).sort((a, b) => a.date.localeCompare(b.date)),
      hourly: Object.values(hourly).sort((a, b) => a.hour.localeCompare(b.hour)),
      expenses: expenses.map((expense) => ({ id: expense.id, amount: Number(expense.get("amount")) || 0, category: expense.get("category"), note: expense.get("note") || "", spentAt: expense.get("spent_at") }))
    })
  }

  return c.next()
})
