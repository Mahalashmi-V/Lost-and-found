import AuditLog, { hashEntry } from "./models/AuditLog.js";

// Append an entry to the tamper-evident audit log. Never throws.
// Writes are queued so each entry links to the one written just before it.
let queue = Promise.resolve();

export function audit(req, action, { targetType, targetId, summary, meta } = {}) {
  const actor = req?.user
    ? { actorType: "admin", actor: req.user.username }
    : req?.member
      ? { actorType: req.member.type, actor: req.member.doc.registerNo || req.member.doc.facultyId }
      : req === "system" ? { actorType: "system", actor: "system" } : { actorType: "anonymous", actor: "" };
  const ip = req?.ip || "";
  queue = queue.then(async () => {
    try {
      const last = await AuditLog.findOne().sort({ seq: -1 }).select("seq hash").lean();
      const entry = {
        seq: (last?.seq || 0) + 1, at: new Date(), ...actor, action,
        targetType, targetId: targetId ? String(targetId) : undefined, summary,
        // plain JSON only, so the stored value hashes the same when read back
        meta: meta === undefined ? undefined : JSON.parse(JSON.stringify(meta)), ip,
        prevHash: last?.hash || "",
      };
      entry.hash = hashEntry(entry);
      await AuditLog.create(entry);
    } catch (err) {
      console.warn("audit write failed:", err.message);
    }
  });
  return queue;
}

// Re-compute every hash in order. Returns { ok, checked, brokenAt? }
export async function verifyChain() {
  let prev = "";
  let expectedSeq = 1;
  let checked = 0;
  for await (const e of AuditLog.find().sort({ seq: 1 }).lean().cursor()) {
    if (e.seq !== expectedSeq) return { ok: false, checked, brokenAt: expectedSeq, reason: "An entry is missing" };
    if (e.prevHash !== prev || hashEntry(e) !== e.hash)
      return { ok: false, checked, brokenAt: e.seq, reason: "An entry was changed" };
    prev = e.hash;
    expectedSeq++;
    checked++;
  }
  return { ok: true, checked };
}
