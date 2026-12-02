import Notification from "./models/Notification.js";

// Create in-app notifications. Never throws: a failed notification must not
// break the action that triggered it (approving a claim, uploading an item...).
//
//   notifyMember({ type: "student", id }, { type, title, body, link })
//   notifyAdmins({ type, title, body, link })

export async function notifyMember(member, n) {
  if (!member?.id || !["student", "faculty"].includes(member.type)) return;
  try {
    await Notification.create({ recipientType: member.type, recipient: member.id, link: "/dashboard", ...n });
  } catch (err) {
    console.warn("notify failed:", err.message);
  }
}

export async function notifyAdmins(n) {
  try {
    await Notification.create({ recipientType: "admin", link: "/admin", ...n });
  } catch (err) {
    console.warn("notify failed:", err.message);
  }
}

// The member (student/faculty) a claim or lost report belongs to
export const claimOwner = (c) =>
  c.claimantType === "faculty" ? { type: "faculty", id: c.faculty } : { type: "student", id: c.student };
export const reportOwner = (r) =>
  r.ownerType === "faculty" ? { type: "faculty", id: r.faculty } : { type: "student", id: r.student };
