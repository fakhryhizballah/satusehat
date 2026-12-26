const mongoose = require("mongoose");

const diagnosticReportSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    resourceType: {
      type: String,
      required: true,
        default: "DiagnosticReport",
    },
  },
  { strict: false },
);

module.exports = mongoose.model("DiagnosticReport", diagnosticReportSchema);
