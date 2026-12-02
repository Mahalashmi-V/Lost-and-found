import mongoose from "mongoose";

export const CATEGORIES = [
  "Electronics",
  "ID & Cards",
  "Wallets & Bags",
  "Keys",
  "Clothing",
  "Books & Stationery",
  "Bottles & Containers",
  "Jewelry & Accessories",
  "Other",
];

const itemSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 1000 },
    category: { type: String, enum: CATEGORIES, default: "Other" },
    locationFound: { type: String, trim: true, maxlength: 100 },
    dateFound: { type: Date, default: Date.now },
    // Photos (up to 5). `image` is always the first one — the cover shown on cards.
    images: { type: [String], default: [] },
    image: String,
    // Identifying details only admins see (e.g. "card inside says J. Doe").
    // Used to check a claimant's proof of ownership. Never sent to the public list.
    privateNotes: { type: String, trim: true, maxlength: 1000, select: false },
    // available -> on the public list, students can request it
    // reserved  -> a claim was approved; waiting for the student to collect it
    // claimed   -> handed over to its owner (shown as "Returned")
    // disposed  -> never claimed; donated or thrown away after the retention period
    status: { type: String, enum: ["available", "reserved", "claimed", "disposed"], default: "available" },
    // Clean-up: an admin can keep an item longer than the normal retention period
    keepUntil: Date,
    disposal: {
      action: { type: String, enum: ["donated", "discarded", "other"] },
      note: String,
      at: Date,
      by: String,
    },
    // Who it is reserved for / was returned to
    claimedBy: {
      name: String,
      studentId: String,
      email: String,
      phone: String,
      reservedAt: Date,
      claimedAt: Date,     // when it was physically handed over
      handedOverBy: String,
      idVerified: Boolean,
    },
    // Trash: "deleted" items are hidden everywhere and permanently removed after 30 days
    deletedAt: Date,
    deletedBy: String,
    statusBeforeDelete: String,
  },
  { timestamps: true }
);

// Every query skips items in the Trash unless it passes { withDeleted: true }
function hideDeleted() {
  if (this.getOptions().withDeleted) return;
  const q = this.getQuery();
  if (!("deletedAt" in q)) this.where({ deletedAt: null });
}
for (const op of ["find", "findOne", "countDocuments", "findOneAndUpdate", "updateOne", "updateMany", "distinct"])
  itemSchema.pre(op, hideDeleted);
itemSchema.pre("aggregate", function () {
  if (!this.options.withDeleted) this.pipeline().unshift({ $match: { deletedAt: null } });
});

export default mongoose.model("Item", itemSchema);
