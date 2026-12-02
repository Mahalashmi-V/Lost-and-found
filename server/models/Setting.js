import mongoose from "mongoose";

// App-wide settings, stored as a single document.
const settingSchema = new mongoose.Schema(
  {
    _id: { type: String, default: "app" },
    // Unclaimed items are flagged for donation / disposal after this many days
    retentionDays: { type: Number, default: 60, min: 7, max: 730 },
  },
  { timestamps: true }
);

const Setting = mongoose.model("Setting", settingSchema);

export async function getSettings() {
  return (await Setting.findById("app").lean()) || { retentionDays: 60 };
}

export default Setting;
