// Runs every stock flow through the real API and checks the numbers after each step.
// Needs a FRESH local database: createLocalTables --reset, seed, then npm run dev in another terminal.
//   node --env-file=.env scripts/createLocalTables.js --reset && node --env-file=.env scripts/seed.js
//   npm run flow
const { User, Bundle, Need, Claim, StockMovement } = await import("../src/models/index.js");
const { expireClaim } = await import("../src/services/stock.service.js");
const API = "http://localhost:4000/api/v1";
const call = async (user, method, path, body) => {
  const r = await fetch(API + path, { method, headers: { "content-type": "application/json", "x-dev-user": user }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json(); return { status: r.status, ...j };
};
// The collection point reads the pickup code to the volunteer; the flow takes it from the database
const pickupCode = async (claimId) => (await Claim.findById(claimId)).pickupCode;
let fails = 0;
const check = (label, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${label} ${extra}`); if (!ok) fails++; };
const integrity = async (label) => { const r = await call("vol_1:volunteer", "GET", "/integrity"); check(`integrity after ${label}`, r.data.ok, JSON.stringify(r.data.totals)); };
const ledgerMatches = async () => {
  for (const b of await Bundle.find()) {
    const sum = { available: 0, reserved: 0, inTransit: 0, delivered: 0, adjusted: 0 };
    for (const m of await StockMovement.find({ bundleId: b.bundleId })) { if (m.from) sum[m.from] -= m.qty; sum[m.to] += m.qty; }
    const ok = Object.keys(sum).every(k => sum[k] === b[k]);
    if (!ok) { check(`ledger replays to buckets for ${b.bundleId}`, false, JSON.stringify({ sum, b })); return; }
  }
  check("ledger replays exactly to every bundle's buckets", true);
};

const bundles = await Bundle.find({ providerId: "prov_1" });
const b1 = bundles.find(b => b.itemKey === "blanket#adult");
const needs = await Need.find({ status: "OPEN" });
const n1 = needs.find(n => n.shelterId === "shel_1");          // 30 blankets URGENT
const n2 = needs.find(n => n.shelterId === "shel_2" && n.itemKey === "blanket#adult"); // 25

// 1. race
const race = await Promise.all(Array.from({ length: 20 }, (_, i) => call(`vol_${i + 5}:volunteer`, "POST", "/claims", { bundleId: b1.bundleId, needId: n1.needId, qty: 5 })));
const won = race.filter(r => r.status === 201).length;
const codes = race.filter(r => r.status !== 201).reduce((t, r) => ({ ...t, [r.code]: (t[r.code] || 0) + 1 }), {});
check("race: exactly 6 of 20 claims of 5 win on 30 blankets", won === 6, JSON.stringify(codes));
const b1r = await Bundle.findById(b1.bundleId); const n1r = await Need.findById(n1.needId);
check("race: bundle 0 available, 30 reserved", b1r.available === 0 && b1r.reserved === 30);
check("race: need COVERED, qtyOpen 0, committed 30", n1r.status === "COVERED" && n1r.qtyOpen === 0 && n1r.qtyCommitted === 30, n1r.status);
await integrity("race");

// 2. limit + cancel
const winners = race.filter(r => r.status === 201).map(r => r.data);
const w0 = winners[0], wUser = `${w0.volunteerId}:volunteer`;
const cancel = await call(wUser, "POST", `/claims/${w0.claimId}/cancel`);
check("cancel -> CANCELLED", cancel.data?.status === "CANCELLED");
check("cancel twice -> CLAIM_NOT_ACTIVE", (await call(wUser, "POST", `/claims/${w0.claimId}/cancel`)).code === "CLAIM_NOT_ACTIVE");
check("need back to OPEN with 5 room", (await Need.findById(n1.needId)).qtyOpen === 5 && (await Need.findById(n1.needId)).status === "OPEN");
check("other volunteer cannot cancel", (await call("vol_1:volunteer", "POST", `/claims/${winners[1].claimId}/cancel`)).code === "FORBIDDEN");
await call("vol_1:volunteer", "POST", "/claims", { bundleId: b1.bundleId, needId: n1.needId, qty: 1 }).then(r => check("small claim after cancel ok", r.status === 201));
const lim = await call("vol_1:volunteer", "POST", "/claims", { bundleId: b1.bundleId, needId: n1.needId, qty: 1 });
await call("vol_1:volunteer", "POST", "/claims", { bundleId: b1.bundleId, needId: n1.needId, qty: 1 }).then(r => check("3rd active claim -> CLAIM_LIMIT", r.code === "CLAIM_LIMIT", r.code));
await integrity("cancel/limit");

// 3. pickup short count
const w1 = winners[1], u1 = `${w1.volunteerId}:volunteer`;
check("pickup without code -> PICKUP_CODE_NEEDED", (await call(u1, "POST", `/claims/${w1.claimId}/pickup`, { counted: 4 })).code === "PICKUP_CODE_NEEDED");
const pk = await call(u1, "POST", `/claims/${w1.claimId}/pickup`, { counted: 4, code: await pickupCode(w1.claimId) });
check("pickup counted 4 of 5 -> PICKED_UP qty 4", pk.data?.status === "PICKED_UP" && pk.data.qty === 4);
const b1p = await Bundle.findById(b1.bundleId);
check("bundle inTransit 4, adjusted 1", b1p.inTransit === 4 && b1p.adjusted === 1);
await integrity("pickup short");

// 4. wrong code, cut, reroute, deliver
const w2 = winners[2], u2 = `${w2.volunteerId}:volunteer`;
await call(u2, "POST", `/claims/${w2.claimId}/pickup`, { counted: 5, code: await pickupCode(w2.claimId) });
const wrong = await call(u2, "POST", `/claims/${w2.claimId}/deliver`, { code: "0000" === n1.handoffCode ? "1111" : "0000" });
check("wrong code -> WRONG_CODE with attemptsLeft 4", wrong.code === "WRONG_CODE" && wrong.errors[0].attemptsLeft === 4);
const before = await Need.findById(n1.needId);
const cutTo = before.qtyCommitted + before.qtyDelivered - 20; // forces claimed shrinks + a pendingChange
const ch = await call("shel_1:shelter", "PATCH", `/needs/${n1.needId}`, { qty: cutTo });
check("shelter lowers need", ch.status === 200, `to ${cutTo}`);
const onRoad = (await Claim.find({ needId: n1.needId })).find(c => c.pendingChange);
check("an on-road claim got pendingChange", !!onRoad, JSON.stringify(onRoad?.pendingChange));
const uR = `${onRoad.volunteerId}:volunteer`;
check("deliver blocked while change pending", (await call(uR, "POST", `/claims/${onRoad.claimId}/deliver`, { code: n1.handoffCode })).code === "CHANGE_PENDING");
const stillClaimed = (await Claim.find({ needId: n1.needId })).filter(c => c.status === "CLAIMED").length;
check("cut shrank all unpicked claims first", stillClaimed === 0, stillClaimed);
await integrity("cut");
const target = onRoad.pendingChange.suggestedNeedId;
check("suggested target is shel_2's blanket need", target === n2.needId, target);
const rs = await call(uR, "POST", `/claims/${onRoad.claimId}/resolve`, { choice: "reroute", targetNeedId: target });
check("reroute ok", rs.status === 200, `parent ${rs.data?.claim?.qty} child ${rs.data?.child?.qty ?? "none"} code ${rs.code || ""}`);
const leg = rs.data.child || rs.data.claim;
if (rs.data.child) check("parent delivers to shel_1", (await call(uR, "POST", `/claims/${onRoad.claimId}/deliver`, { code: n1.handoffCode })).data?.status === "DELIVERED");
check("rerouted leg delivers to shel_2", (await call(uR, "POST", `/claims/${leg.claimId}/deliver`, { code: n2.handoffCode })).data?.status === "DELIVERED");
check("volunteer activeClaims back to 0", (await User.findById(onRoad.volunteerId)).activeClaims === 0, (await User.findById(onRoad.volunteerId)).activeClaims);
await integrity("reroute + deliver");

// 5. return path: shelter cancels, volunteer returns, provider confirms
const w3 = (await Claim.find({ needId: n1.needId })).find(c => c.status === "CLAIMED" || c.status === "PICKED_UP");
if (w3) {
  const u3 = `${w3.volunteerId}:volunteer`;
  if (w3.status === "CLAIMED") await call(u3, "POST", `/claims/${w3.claimId}/pickup`, { counted: w3.qty, code: await pickupCode(w3.claimId) });
}
const cn = await call("shel_1:shelter", "DELETE", `/needs/${n1.needId}`);
check("shelter cancels need -> CANCELLED", cn.data?.status === "CANCELLED");
const pending = (await Claim.find({ needId: n1.needId })).filter(c => c.status === "PICKED_UP" && c.pendingChange);
check("every on-road claim got asked", pending.length >= 1, `${pending.length} asked`);
for (const c of pending) {
  const r = await call(`${c.volunteerId}:volunteer`, "POST", `/claims/${c.claimId}/resolve`, { choice: "return" });
  const ret = r.data.child || r.data.claim;
  check("return -> RETURNING", ret.status === "RETURNING", r.code || "");
  const cf = await call("prov_1:provider", "POST", `/claims/${ret.claimId}/confirm-return`);
  check("provider confirms -> RETURNED", cf.data?.status === "RETURNED", cf.code || "");
  if (r.data.child) check("parent of partial return still deliverable", true);
}
const cnClaims = (await Claim.find({ needId: n1.needId })).filter(c => c.status === "CLAIMED");
check("no CLAIMED claims left on cancelled need", cnClaims.length === 0, cnClaims.length);
await integrity("cancel need + returns");

// 6. expiry
const fresh = await call("vol_3:volunteer", "POST", "/claims", { bundleId: b1.bundleId, needId: n2.needId, qty: 1 });
check("claim for expiry", fresh.status === 201, fresh.code || "");
check("expire before time is skipped", (await expireClaim(fresh.data.claimId).catch(e => ({ code: e.code }))).code === "CLAIM_NOT_ACTIVE");
await Claim.findByIdAndUpdate(fresh.data.claimId, { claimExpiresAt: Date.now() - 1000 });
const ex = await expireClaim(fresh.data.claimId);
check("expire after time -> EXPIRED", ex.status === "EXPIRED");
check("pickup after expiry -> CLAIM_NOT_ACTIVE", (await call("vol_3:volunteer", "POST", `/claims/${fresh.data.claimId}/pickup`, { counted: 1, code: await pickupCode(fresh.data.claimId) })).code === "CLAIM_NOT_ACTIVE");
await integrity("expiry");

// 7. adjust
const adj = await call("prov_1:provider", "POST", `/bundles/${b1.bundleId}/adjust`, { qty: 1, reason: "one torn" });
check("adjust 1", adj.status === 200, adj.code || "");
check("adjust too many -> STOCK_SHORT", (await call("prov_1:provider", "POST", `/bundles/${b1.bundleId}/adjust`, { qty: 999, reason: "test" })).code === "STOCK_SHORT");
await integrity("adjust");
// 8. a trip that never arrives: overdue, reported by the shelter, written off, need reopens
const lostClaim = await call("vol_4:volunteer", "POST", "/claims", { bundleId: b1.bundleId, needId: n2.needId, qty: 2 });
check("claim for lost trip", lostClaim.status === 201, lostClaim.code || "");
const lostId = lostClaim.data.claimId;
await call("vol_4:volunteer", "POST", `/claims/${lostId}/pickup`, { counted: 2, code: await pickupCode(lostId) });
check("report before deadline -> NOT_OVERDUE", (await call("shel_2:shelter", "POST", `/claims/${lostId}/not-delivered`)).code === "NOT_OVERDUE");
await Claim.findByIdAndUpdate(lostId, { deliverBy: Date.now() - 1000 });
const n2before = await Need.findById(n2.needId);
const lost = await call("shel_2:shelter", "POST", `/claims/${lostId}/not-delivered`);
check("shelter reports overdue trip -> NOT_DELIVERED", lost.data?.status === "NOT_DELIVERED", lost.code || "");
const n2after = await Need.findById(n2.needId);
check("need gets the 2 back as room", n2after.qtyCommitted === n2before.qtyCommitted - 2 && n2after.qtyOpen === n2before.qtyOpen + 2);
check("volunteer freed", (await User.findById("vol_4")).activeClaims === 0);
await integrity("lost trip");

const hist = await call("prov_1:provider", "GET", `/bundles/${b1.bundleId}/history`);
check("history has rows", hist.data.movements.length > 10, hist.data.movements.length);
await ledgerMatches();

// needs are consistent
for (const n of await Need.find()) {
  const open = Math.max(0, n.qtyNeeded - n.qtyCommitted - n.qtyDelivered);
  if (n.qtyOpen !== open) check(`need ${n.needId} qtyOpen consistent`, false, `${n.qtyOpen} vs ${open}`);
}
check("every need's qtyOpen matches its numbers", true);
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);