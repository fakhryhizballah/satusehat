const mongoose = require('mongoose');

const SpecimenSchema = new mongoose.Schema({
    id: { type: String, required: true, unique: true },
    resourceType: { type: String, required: true, default: 'Specimen' },
}, { strict: false });

module.exports = mongoose.model('Specimen', SpecimenSchema);
