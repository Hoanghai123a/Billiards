/// <reference path="../pb_data/types.d.ts" />

routerAdd("POST", "/api/print-bridge/action", (c) => {
  // PocketBase executes route callbacks in an isolated JavaScript runtime.
  const printBridgeError = (message) => new BadRequestError(message)

  const printBridgeRecordData = (job) => ({
    id: job.id,
    billId: job.getString("bill_id"),
    printType: job.getString("print_type"),
    status: job.getString("status"),
    attempts: Number(job.get("attempts")) || 0,
    lastError: job.getString("last_error"),
    created: job.getString("created"),
    updated: job.getString("updated"),
    printedAt: job.getString("printed_at"),
  })

  const printBridgeTouchStation = (app, auth, stationId) => {
    const user = app.findRecordById("users", auth.id)
    const previous = Date.parse(String(user.get("print_station_last_seen_at") || "").replace(" ", "T"))
    if (!Number.isFinite(previous) || Date.now() - previous >= 8000 || user.getString("print_station_id") !== stationId) {
      user.set("print_station_id", stationId)
      user.set("print_station_last_seen_at", new Date().toISOString())
      app.save(user)
    }
  }

  const printBridgeStationOnline = (store) => {
    const stations = $app.findRecordsByFilter(
      "users",
      "store = {:store} && role = 'print_station'",
      "fullname,username",
      -1,
      0,
      { store },
    )
    const now = Date.now()
    return stations.some((station) => {
      const lastSeen = Date.parse(String(station.get("print_station_last_seen_at") || "").replace(" ", "T"))
      return Number.isFinite(lastSeen) && now - lastSeen < 30000
    })
  }

  const printBridgeSessionBills = (app, bill) => app.findRecordsByFilter(
    "table_bills",
    "store = {:store} && (session_id = {:session} || id = {:session})",
    "created",
    -1,
    0,
    { store: String(bill.get("store") || ""), session: String(bill.get("session_id") || bill.id) },
  )

  const printBridgeCanViewBill = (app, bill, userId) =>
    String(bill.get("customer") || "") === userId
    || printBridgeSessionBills(app, bill).some((memberBill) => String(memberBill.get("customer") || "") === userId)

  const printBridgeRequireRequester = (app, auth, bill) => {
    if (!auth) throw new UnauthorizedError("Cần đăng nhập")
    const role = String(auth.get("role") || "")
    if (!["admin", "staff"].includes(role) && !printBridgeCanViewBill(app, bill, auth.id))
      throw new ForbiddenError("Bạn không có quyền in hóa đơn này")
  }

  const printBridgeRequireJobViewer = (auth, job) => {
    if (!auth) throw new UnauthorizedError("Cần đăng nhập")
    const role = String(auth.get("role") || "")
    if (!["admin", "staff"].includes(role) && String(job.get("requested_by") || "") !== auth.id)
      throw new ForbiddenError("Bạn chỉ được quản lý lệnh in do mình tạo")
  }

  const printBridgeRequireStation = (auth) => {
    if (!auth) throw new UnauthorizedError("Cần đăng nhập")
    if (auth.get("role") !== "print_station")
      throw new ForbiddenError("Tài khoản này không phải trạm in")
  }

  const info = c.requestInfo()
  const auth = info.auth || c.auth
  const input = info.body || {}
  const action = String(input.action || "")
  const store = auth ? String(auth.get("store") || "") : ""
  if (auth && !store) throw new ForbiddenError("Tài khoản chưa thuộc cửa hàng")

  if (action === "enqueue") {
    if (!auth) throw new UnauthorizedError("Cần đăng nhập")
    const billId = String(input.billId || "").trim()
    const printType = String(input.printType || "bill")
    const requestId = String(input.requestId || "").trim().slice(0, 120)
    const printPayload = String(input.printPayload || "")
    if (!["bill", "session", "inventory"].includes(printType) || (printType !== "inventory" && !billId) || printPayload.length > 600000 || !/^[A-Za-z0-9._:-]{8,120}$/.test(requestId))
      throw printBridgeError("Thông tin lệnh in không hợp lệ")

    let bill = null
    if (printType === "inventory") {
      if (!["admin", "staff"].includes(String(auth.get("role") || ""))) throw new ForbiddenError("Chỉ nhân viên cửa hàng được in tồn kho")
      if (!printPayload) throw printBridgeError("Thiếu nội dung danh sách tồn kho")
    } else {
      bill = $app.findRecordById("table_bills", billId)
      if (String(bill.get("store") || "") !== store)
        throw new ForbiddenError("Hóa đơn khác cửa hàng")
      if (String(bill.get("status") || "") !== "paid")
        throw printBridgeError("Chỉ gửi in hóa đơn đã thanh toán")
      printBridgeRequireRequester($app, auth, bill)
    }

    let queuedJob = null
    let reused = false
    $app.runInTransaction((txApp) => {
      const existingRequest = txApp.findRecordsByFilter(
        "print_jobs",
        "store = {:store} && request_id = {:request}",
        "created",
        1,
        0,
        { store, request: requestId },
      )
      if (existingRequest.length) {
        printBridgeRequireJobViewer(auth, existingRequest[0])
        queuedJob = existingRequest[0]
        reused = true
        return
      }

      const activeJobs = txApp.findRecordsByFilter(
        "print_jobs",
        "store = {:store} && bill_id = {:bill} && print_type = {:type} && (status = 'queued' || status = 'claimed' || status = 'printing')",
        "created",
        1,
        0,
        { store, bill: billId, type: printType },
      )
      if (activeJobs.length) {
        printBridgeRequireJobViewer(auth, activeJobs[0])
        queuedJob = activeJobs[0]
        reused = true
        return
      }

      const job = new Record(txApp.findCollectionByNameOrId("print_jobs"))
      job.set("store", store)
      job.set("bill_id", billId)
      job.set("print_type", printType)
      job.set("print_payload", printPayload)
      job.set("status", "queued")
      job.set("request_id", requestId)
      job.set("requested_by", auth.id)
      job.set("attempts", 0)
      txApp.save(job)
      queuedJob = job
    })
    return c.json(200, { ok: true, job: printBridgeRecordData(queuedJob), reused, stationOnline: printBridgeStationOnline(store) })
  }

  if (action === "claim") {
    printBridgeRequireStation(auth)
    const stationId = String(input.stationId || "").trim().slice(0, 120)
    if (!stationId) throw printBridgeError("Thiếu mã trạm in")
    let claimedJob = null
    const staleBefore = new Date(Date.now() - 120000).toISOString()
    $app.runInTransaction((txApp) => {
      printBridgeTouchStation(txApp, auth, stationId)
      const jobs = txApp.findRecordsByFilter(
        "print_jobs",
        "store = {:store} && (status = 'queued' || (status = 'claimed' && claimed_at <= {:stale}))",
        "created",
        1,
        0,
        { store, stale: staleBefore },
      )
      if (!jobs.length) return
      const job = jobs[0]
      job.set("status", "claimed")
      job.set("claimed_by", auth.id)
      job.set("station_id", stationId)
      job.set("claimed_at", new Date().toISOString())
      job.set("attempts", (Number(job.get("attempts")) || 0) + 1)
      job.set("last_error", "")
      txApp.save(job)
      claimedJob = printBridgeRecordData(job)
    })
    return c.json(200, { ok: true, job: claimedJob })
  }

  if (action === "status") {
    const jobId = String(input.jobId || "").trim()
    if (!jobId) throw printBridgeError("Thiếu mã lệnh in")
    let job = $app.findRecordById("print_jobs", jobId)
    if (String(job.get("store") || "") !== store) throw new ForbiddenError("Lệnh in khác cửa hàng")
    printBridgeRequireJobViewer(auth, job)
    const claimedAt = Date.parse(String(job.get("claimed_at") || "").replace(" ", "T"))
    if (job.get("status") === "printing" && Number.isFinite(claimedAt) && Date.now() - claimedAt > 300000) {
      $app.runInTransaction((txApp) => {
        job = txApp.findRecordById("print_jobs", jobId)
        if (job.get("status") === "printing") {
          job.set("status", "failed")
          job.set("last_error", "Trạm in mất kết nối khi đang in. Hãy kiểm tra máy in trước khi thử lại để tránh in trùng.")
          txApp.save(job)
        }
      })
    }
    return c.json(200, { ok: true, job: printBridgeRecordData(job), stationOnline: printBridgeStationOnline(store) })
  }

  if (action === "printing" || action === "printed" || action === "failed") {
    printBridgeRequireStation(auth)
    const jobId = String(input.jobId || "").trim()
    if (!jobId) throw printBridgeError("Thiếu mã lệnh in")
    let updatedJob = null
    $app.runInTransaction((txApp) => {
      const job = txApp.findRecordById("print_jobs", jobId)
      if (String(job.get("store") || "") !== store || String(job.get("claimed_by") || "") !== auth.id)
        throw new ForbiddenError("Lệnh in không được giao cho trạm này")
      const currentStatus = String(job.get("status") || "")
      if (action === "printed" && currentStatus === "printed") {
        updatedJob = printBridgeRecordData(job)
        return
      }
      if (action === "printing") {
        if (currentStatus !== "claimed") throw new BadRequestError("Lệnh in không còn ở trạng thái chờ")
        job.set("status", "printing")
      } else if (action === "printed") {
        if (currentStatus !== "printing") throw new BadRequestError("Lệnh in chưa bắt đầu")
        job.set("status", "printed")
        job.set("printed_at", new Date().toISOString())
        job.set("last_error", "")
        const billId = String(job.get("bill_id") || "")
        if (String(job.get("print_type") || "") === "inventory") {
          txApp.save(job)
          updatedJob = printBridgeRecordData(job)
          return
        }
        const bill = txApp.findRecordById("table_bills", billId)
        if (bill.get("status") !== "paid") throw new BadRequestError("Hóa đơn không còn ở trạng thái đã thanh toán")
        const prior = txApp.findRecordsByFilter(
          "table_bill_events",
          "store = {:store} && bill_id = {:bill} && (event_type = 'bill_printed' || event_type = 'bill_reprinted')",
          "created",
          1,
          0,
          { store, bill: billId },
        )
        const event = new Record(txApp.findCollectionByNameOrId("table_bill_events"))
        event.set("store", store)
        event.set("bill_id", billId)
        event.set("table_name", String(bill.get("table_name") || "Bàn"))
        event.set("category", "action")
        event.set("event_type", prior.length ? "bill_reprinted" : "bill_printed")
        event.set("title", prior.length ? "In lại hóa đơn" : "In hóa đơn")
        event.set("actor_id", auth.id)
        event.set("actor_name", auth.get("fullname") || auth.get("username") || "Trạm in")
        event.set("actor_role", "print_station")
        event.set("payment_method", bill.get("payment_method") || "")
        event.set("amount", Math.round(Number(bill.get("total_amount")) || 0))
        event.set("details", JSON.stringify({ jobId, printType: job.get("print_type") }))
        event.set("happened_at", new Date().toISOString())
        txApp.save(event)
      } else {
        if (!["claimed", "printing"].includes(currentStatus)) throw new BadRequestError("Lệnh in không thể chuyển sang trạng thái lỗi")
        job.set("status", "failed")
        job.set("last_error", String(input.error || "Không thể in hóa đơn").trim().slice(0, 1000))
      }
      txApp.save(job)
      updatedJob = printBridgeRecordData(job)
    })
    return c.json(200, { ok: true, job: updatedJob })
  }

  if (action === "retry") {
    const jobId = String(input.jobId || "").trim()
    if (!jobId) throw printBridgeError("Thiếu mã lệnh in")
    const job = $app.findRecordById("print_jobs", jobId)
    if (String(job.get("store") || "") !== store) throw new ForbiddenError("Lệnh in khác cửa hàng")
    printBridgeRequireJobViewer(auth, job)
    if (String(job.get("status") || "") !== "failed") throw new BadRequestError("Chỉ thử lại lệnh in bị lỗi")
    if (String(job.get("print_type") || "") === "inventory") {
      if (!job.getString("print_payload")) throw new BadRequestError("Danh sách tồn kho không còn dữ liệu để in")
    } else {
      const bill = $app.findRecordById("table_bills", String(job.get("bill_id") || ""))
      if (String(bill.get("store") || "") !== store || String(bill.get("status") || "") !== "paid")
        throw new BadRequestError("Hóa đơn không còn đủ điều kiện để in")
    }
    job.set("status", "queued")
    job.set("claimed_by", "")
    job.set("claimed_at", "")
    job.set("printed_at", "")
    job.set("last_error", "")
    $app.save(job)
    return c.json(200, { ok: true, job: printBridgeRecordData(job), stationOnline: printBridgeStationOnline(store) })
  }

  if (action === "cancel") {
    const jobId = String(input.jobId || "").trim()
    if (!jobId) throw printBridgeError("Thiếu mã lệnh in")
    const job = $app.findRecordById("print_jobs", jobId)
    if (String(job.get("store") || "") !== store) throw new ForbiddenError("Lệnh in khác cửa hàng")
    printBridgeRequireJobViewer(auth, job)
    if (String(job.get("status") || "") !== "queued") throw new BadRequestError("Chỉ hủy được lệnh đang chờ")
    job.set("status", "cancelled")
    $app.save(job)
    return c.json(200, { ok: true, job: printBridgeRecordData(job) })
  }

  throw printBridgeError("Thao tác trạm in không hợp lệ")
})
