const mongoose = require('mongoose');

const clinicalImpressionSchema = new mongoose.Schema({
    id: { type: String, required: true, unique: true },
    resourceType: { type: String, required: true, default: 'ClinicalImpression' },
}, { strict: false });

module.exports = mongoose.model('ClinicalImpression', clinicalImpressionSchema);
