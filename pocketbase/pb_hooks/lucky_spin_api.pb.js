/// <reference path="../pb_data/types.d.ts" />
const isNoPrize = (prize) => prize && String(prize.name || "").trim().toLowerCase() === "chúc bạn may mắn lần sau"
routerAdd("GET", "/api/admin/lucky-spin", (c) => { const info = c.requestInfo(); const auth = info.auth || c.auth; if (!auth || String(auth.get("role") || "") !== "admin") throw new ForbiddenError("Chỉ admin mới được thao tác"); const store = String(auth.get("store") || ""); if (!store) throw new ForbiddenError("Tài khoản chưa thuộc cửa hàng"); const query = c.request.url.query(); const from = String(query.get("from") || ""); const to = String(query.get("to") || ""); const campaignId = String(query.get("campaignId") || ""); const claimStatus = String(query.get("claimStatus") || ""); let filter = "store = {:store}"; const params = { store }; if (campaignId) { filter += " && campaign = {:campaignId}"; params.campaignId = campaignId } if (claimStatus) { filter += " && claim_status = {:claimStatus}"; params.claimStatus = claimStatus } if (from) { filter += " && spun_at >= {:from}"; params.from = from } if (to) { filter += " && spun_at <= {:to}"; params.to = to } let campaign = null; try { const rows = $app.findRecordsByFilter("lucky_spin_campaigns", "store = {:store}", "-created", 100, 0, { store }); campaign = rows[0] || null } catch (e) {} let results = []; try { results = $app.findRecordsByFilter("lucky_spin_results", filter, "-created", 500, 0, params) } catch (e) {} const prizeCounts = {}; results.filter((r) => r.get("status") === "won").forEach((r) => { const name = r.get("prize_name") || "Không rõ"; prizeCounts[name] = (prizeCounts[name] || 0) + 1 }); const stats = { total: results.length, won: results.filter((r) => r.get("status") === "won").length, unclaimed: results.filter((r) => (r.get("claim_status") || "unclaimed") === "unclaimed").length, processing: results.filter((r) => r.get("claim_status") === "processing").length, claimed: results.filter((r) => r.get("claim_status") === "claimed").length, prizes: Object.entries(prizeCounts).map(([name, count]) => ({ name, count })) }; return c.json(200, { campaign: campaign ? { id: campaign.id, name: campaign.get("name"), active: campaign.getBool("active"), startAt: campaign.get("start_at"), endAt: campaign.get("end_at"), minAmount: Number(campaign.get("min_amount")) || 0, productIds: JSON.parse(campaign.get("product_ids") || "[]"), minMinutes: Number(campaign.get("min_minutes")) || 0, prizes: JSON.parse(campaign.get("prizes") || "[]") } : null, results: results.map((r) => ({ id: r.id, billId: r.get("bill"), campaignId: r.get("campaign"), token: r.get("token"), status: r.get("status"), prizeName: r.get("prize_name") || "", prizeCode: r.get("prize_code") || "", prizeIndex: Number(r.get("prize_index")), redeemed: r.getBool("redeemed"), claimStatus: r.get("claim_status") || "unclaimed", spunAt: r.get("spun_at") || "", created: r.get("created") })), stats }) })
routerAdd("PUT", "/api/admin/lucky-spin", (c) => {
  const info = c.requestInfo()
  const auth = info.auth || c.auth
  if (!auth || String(auth.get("role") || "") !== "admin") throw new ForbiddenError("Chỉ admin mới được thao tác")
  const store = String(auth.get("store") || "")
  if (!store) throw new ForbiddenError("Tài khoản chưa thuộc cửa hàng")
  const input = info.body || info.data || {}
  const cleanText = (value, max) => String(value == null ? "" : value).trim().slice(0, max)
  const name = cleanText(input.name, 160)
  const startAt = cleanText(input.startAt, 40)
  const endAt = cleanText(input.endAt, 40)
  const minAmount = Number(input.minAmount || 0)
  const minMinutes = Number(input.minMinutes || 0)
  const productIds = Array.isArray(input.productIds) ? input.productIds.map((id) => cleanText(id, 50)).filter(Boolean) : []
  const prizes = Array.isArray(input.prizes) ? input.prizes.map((prize) => ({
    name: cleanText(prize.name, 160),
    description: cleanText(prize.description, 500),
    probability: Number(prize.probability),
    stock: Number(prize.stock),
    used: isNoPrize(prize) ? 0 : Math.max(0, Math.floor(Number(prize.used) || 0))
  })) : []

  if (!name || !Number.isSafeInteger(minAmount) || minAmount < 0 || !Number.isSafeInteger(minMinutes) || minMinutes < 0 || !Number.isFinite(Date.parse(startAt)) || !Number.isFinite(Date.parse(endAt)) || Date.parse(startAt) >= Date.parse(endAt)) {
    throw new BadRequestError("Thông tin chương trình không hợp lệ")
  }
  if (!prizes.length || prizes.some((prize) => !prize.name || !Number.isFinite(prize.probability) || prize.probability < 0 || prize.probability > 100 || !Number.isSafeInteger(prize.stock) || prize.stock < prize.used) || prizes.reduce((sum, prize) => sum + prize.probability, 0) > 100) {
    throw new BadRequestError("Phần thưởng hoặc tổng tỷ lệ không hợp lệ")
  }
  for (const id of productIds) {
    if ($app.findRecordById("products", id).get("store") !== store) throw new BadRequestError("Mặt hàng không thuộc cửa hàng")
  }

  let record
  const existing = $app.findRecordsByFilter("lucky_spin_campaigns", "store = {:store}", "-created", 1, 0, { store })
  let existingPrizes = []
  if (existing.length) { try { existingPrizes = JSON.parse(existing[0].get("prizes") || "[]") } catch (e) {} }
  const normalizedPrizes = prizes.map((prize) => {
    const previous = existingPrizes.find((saved) => saved.name === prize.name)
    return { ...prize, used: isNoPrize(prize) ? 0 : Math.max(prize.used, Number(previous && previous.used) || 0) }
  })
  if (normalizedPrizes.some((prize) => prize.stock < prize.used)) throw new BadRequestError("Tồn kho không được thấp hơn số phần thưởng đã trúng")
  if (existing.length) record = existing[0]
  else {
    record = new Record($app.findCollectionByNameOrId("lucky_spin_campaigns"))
    record.set("store", store)
  }
  record.set("name", name)
  record.set("active", input.active === true || input.active === "true")
  record.set("start_at", startAt)
  record.set("end_at", endAt)
  record.set("min_amount", minAmount)
  record.set("min_minutes", minMinutes)
  record.set("product_ids", JSON.stringify(productIds))
  record.set("prizes", JSON.stringify(normalizedPrizes))
  record.set("created_by", auth.id)
  $app.save(record)
  return c.json(200, { campaign: { id: record.id, name: record.get("name"), active: record.getBool("active"), startAt: record.get("start_at"), endAt: record.get("end_at"), minAmount, productIds, minMinutes, prizes: normalizedPrizes } })
})
routerAdd("POST", "/api/admin/lucky-spin/redeem", (c) => {
  const info = c.requestInfo()
  const auth = info.auth || c.auth
  const store = String(auth && auth.get("store") || "")
  if (!auth || !["admin", "staff"].includes(String(auth.get("role") || ""))) throw new ForbiddenError("Bạn không có quyền")
  const result = $app.findRecordById("lucky_spin_results", String((info.body || info.data || {}).id || ""))
  if (result.get("store") !== store) throw new ForbiddenError("Kết quả khác cửa hàng")
  if (result.get("status") !== "won") throw new BadRequestError("Kết quả chưa có phần thưởng")
  if (!result.getBool("redeemed")) {
    result.set("redeemed", true)
    result.set("redeemed_at", new Date().toISOString())
    result.set("actor", auth.id)
    $app.save(result)
  }
  return c.json(200, { id: result.id, billId: result.get("bill"), campaignId: result.get("campaign"), token: result.get("token"), status: result.get("status"), prizeName: result.get("prize_name") || "", prizeCode: result.get("prize_code") || "", prizeIndex: Number(result.get("prize_index")), redeemed: result.getBool("redeemed"), spunAt: result.get("spun_at") || "", created: result.get("created") })
})
routerAdd("POST", "/api/admin/lucky-spin/claim-status", (c) => {
  const info = c.requestInfo(); const auth = info.auth || c.auth
  if (!auth || String(auth.get("role") || "") !== "admin") throw new ForbiddenError("Chỉ admin mới được thao tác")
  const store = String(auth.get("store") || ""); const input = info.body || info.data || {}
  const ids = Array.isArray(input.ids) ? input.ids.map(String).filter(Boolean) : []
  const claimStatus = String(input.claimStatus || "")
  if (!store || !ids.length || !["unclaimed", "processing", "claimed"].includes(claimStatus)) throw new BadRequestError("Danh sách hoặc trạng thái không hợp lệ")
  let updated = 0
  $app.runInTransaction((tx) => { ids.forEach((id) => { const result = tx.findRecordById("lucky_spin_results", id); if (result.get("store") !== store || result.get("status") !== "won") return; result.set("claim_status", claimStatus); result.set("redeemed", claimStatus === "claimed"); result.set("redeemed_at", claimStatus === "claimed" ? new Date().toISOString() : ""); result.set("actor", auth.id); tx.save(result); updated += 1 }) })
  return c.json(200, { updated })
})
routerAdd("POST", "/api/lucky-spin/prepare", (c) => {
  const info = c.requestInfo()
  const auth = info.auth || c.auth
  const role = String(auth && auth.get("role") || "")
  const store = String(auth && auth.get("store") || "")
  if (!auth || !["admin", "staff"].includes(role)) throw new ForbiddenError("Bạn không có quyền")
  if (!store) throw new ForbiddenError("Tài khoản chưa thuộc cửa hàng")
  const billId = String((info.body || info.data || {}).billId || "").trim()
  const bill = $app.findRecordById("table_bills", billId)
  if (bill.get("store") !== store) throw new ForbiddenError("Bill khác cửa hàng")
  if (bill.get("status") !== "paid") throw new BadRequestError("Bill chưa thanh toán")
  const now = new Date().toISOString()
  const campaigns = $app.findRecordsByFilter("lucky_spin_campaigns", "store = {:store} && active = true && start_at <= {:now} && end_at >= {:now}", "-created", 1, 0, { store, now })
  const campaign = campaigns[0]
  if (!campaign) return c.json(200, { eligible: false, reason: "Hiện chưa có chương trình quay số", result: null })

  const minAmount = Number(campaign.get("min_amount")) || 0
  if (Number(bill.get("total_amount")) < minAmount) return c.json(200, { eligible: false, reason: "Bill chưa đạt mức tiền tối thiểu", result: null })
  const items = $app.findRecordsByFilter("table_bill_items", "bill = {:bill}", "created", -1, 0, { bill: bill.id })
  let productIds = []
  try { productIds = JSON.parse(campaign.get("product_ids") || "[]") } catch (e) {}
  if (productIds.length && !productIds.some((id) => items.some((item) => item.get("product") === id))) return c.json(200, { eligible: false, reason: "Bill chưa có mặt hàng áp dụng", result: null })
  const minMinutes = Number(campaign.get("min_minutes")) || 0
  if (minMinutes > 0) {
    const playedMinutes = items.filter((item) => item.get("billing_unit") === "hour").reduce((sum, item) => {
      const start = Date.parse(item.get("started_at"))
      const end = Date.parse(item.get("stopped_at") || bill.get("paid_at"))
      return sum + (Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) / 60000 : 0)
    }, 0)
    if (playedMinutes < minMinutes) return c.json(200, { eligible: false, reason: "Bill chưa đạt thời lượng tối thiểu", result: null })
  }

  const existing = $app.findRecordsByFilter("lucky_spin_results", "bill = {:bill} && campaign = {:campaign}", "-created", 1, 0, { bill: billId, campaign: campaign.id })
  let result = existing[0]
  if (!result) {
    result = new Record($app.findCollectionByNameOrId("lucky_spin_results"))
    result.set("store", store)
    result.set("campaign", campaign.id)
    result.set("bill", billId)
    result.set("token", $security.randomString(48))
    result.set("status", "pending")
    result.set("prize_index", -1)
    $app.save(result)
  }
  const dto = { id: result.id, billId: result.get("bill"), campaignId: result.get("campaign"), token: result.get("token"), status: result.get("status"), prizeName: result.get("prize_name") || "", prizeCode: result.get("prize_code") || "", prizeIndex: Number(result.get("prize_index")), redeemed: result.getBool("redeemed"), spunAt: result.get("spun_at") || "", created: result.get("created") }
  let prizes = []
  try { prizes = JSON.parse(campaign.get("prizes") || "[]").map((prize, index) => ({ ...prize, index })) } catch (e) {}
  return c.json(200, { eligible: true, result: dto, prizes, qrUrl: "/lucky-spin?token=" + encodeURIComponent(result.get("token")) })
})
routerAdd("POST", "/api/lucky-spin/spin", (c) => {
  const info = c.requestInfo()
  const auth = info.auth || c.auth
  const input = info.body || info.data || {}
  const token = String(input.token || "").trim()
  const billId = String(input.billId || "").trim()
  let response
  $app.runInTransaction((tx) => {
    let result
    if (token) {
      const rows = tx.findRecordsByFilter("lucky_spin_results", "token = {:token}", "-created", 1, 0, { token })
      result = rows[0]
    } else {
      if (!auth) throw new UnauthorizedError("Cần đăng nhập")
      const store = String(auth.get("store") || "")
      const rows = tx.findRecordsByFilter("lucky_spin_results", "store = {:store} && bill = {:bill}", "-created", 1, 0, { store, bill: billId })
      result = rows[0]
    }
    if (!result) throw new BadRequestError("Mã quay số không hợp lệ")
    if (auth && String(auth.get("store") || "") !== result.get("store")) throw new ForbiddenError("Kết quả khác cửa hàng")
    if (result.get("status") !== "pending") {
      response = { id: result.id, billId: result.get("bill"), campaignId: result.get("campaign"), token: result.get("token"), status: result.get("status"), prizeName: result.get("prize_name") || "", prizeCode: result.get("prize_code") || "", prizeIndex: Number(result.get("prize_index")), redeemed: result.getBool("redeemed"), spunAt: result.get("spun_at") || "", created: result.get("created") }
      return
    }

    const campaign = tx.findRecordById("lucky_spin_campaigns", result.get("campaign"))
    let prizes = []
    try { prizes = JSON.parse(campaign.get("prizes") || "[]") } catch (e) {}
    const available = prizes.map((prize, index) => ({ ...prize, index })).filter((prize) => Number(prize.probability) > 0 && (isNoPrize(prize) || Number(prize.used || 0) < Number(prize.stock || 0)))
    const sample = parseInt($security.sha256($security.randomString(32)).slice(0, 8), 16) / 0x100000000 * 100
    let selected = null
    let cumulative = 0
    for (const prize of available) {
      cumulative += Number(prize.probability) || 0
      if (sample < cumulative) { selected = prize; break }
    }
    result.set("status", selected && !isNoPrize(selected) ? "won" : "lost")
    result.set("prize_name", selected ? selected.name : "Không trúng thưởng")
    result.set("prize_index", selected ? selected.index : -1)
    result.set("prize_code", selected && !isNoPrize(selected) ? "LS-" + new Date().getTime().toString(36).toUpperCase() + "-" + $security.randomString(5).toUpperCase() : "")
    result.set("spun_at", new Date().toISOString())
    if (auth) result.set("actor", auth.id)
    tx.save(result)
    if (selected && !isNoPrize(selected)) {
      campaign.set("prizes", JSON.stringify(prizes.map((prize, index) => index === selected.index ? { ...prize, used: (Number(prize.used) || 0) + 1 } : prize)))
      tx.save(campaign)
    }
    response = { id: result.id, billId: result.get("bill"), campaignId: result.get("campaign"), token: result.get("token"), status: result.get("status"), prizeName: result.get("prize_name") || "", prizeCode: result.get("prize_code") || "", prizeIndex: Number(result.get("prize_index")), redeemed: result.getBool("redeemed"), spunAt: result.get("spun_at") || "", created: result.get("created") }
  })
  return c.json(200, response)
})
routerAdd("GET", "/api/lucky-spin/result", (c) => {
  const token = String(c.request.url.query().get("token") || "").trim()
  if (!token) throw new BadRequestError("Thiếu mã quay số")
  const rows = $app.findRecordsByFilter("lucky_spin_results", "token = {:token}", "-created", 1, 0, { token })
  const result = rows[0]
  if (!result) throw new BadRequestError("Mã quay số không hợp lệ")
  const campaign = $app.findRecordById("lucky_spin_campaigns", result.get("campaign"))
  let prizes = []
  try { prizes = JSON.parse(campaign.get("prizes") || "[]").map((prize, index) => ({ ...prize, index })) } catch (e) {}
  return c.json(200, { id: result.id, billId: result.get("bill"), campaignId: result.get("campaign"), token: result.get("token"), status: result.get("status"), prizeName: result.get("prize_name") || "", prizeCode: result.get("prize_code") || "", prizeIndex: Number(result.get("prize_index")), redeemed: result.getBool("redeemed"), spunAt: result.get("spun_at") || "", created: result.get("created"), prizes })
})
