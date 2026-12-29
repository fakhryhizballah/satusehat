const mongoose = require('mongoose');

const medicationRequestSchema = new mongoose.Schema({
    id: {
        type: String,
        unique: true
    },
    resourceType: {
        type: String
    }
}, { strict: false, versionKey: false });
medicationRequestSchema.index({ 'encounter.display': 1 });
medicationRequestSchema.index({ 'medicationReference.reference': 1 });

// Opsional: jika ke depannya memfilter pakai tanggal bertipe Date (lebih disarankan daripada $regex)
medicationRequestSchema.index({ authoredOn: 1 });

// Opsional: compound index jika sering filter encounter.display lalu join/sort
medicationRequestSchema.index({ 'encounter.display': 1, id: 1 });

module.exports = mongoose.model('MedicationRequest', medicationRequestSchema);
