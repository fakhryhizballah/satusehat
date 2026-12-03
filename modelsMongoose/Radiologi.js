const mongoose = require('mongoose');

const radiologiSchema = new mongoose.Schema({
	coding_code: { type: String, required: true, unique: true },
	kd_jenis_prw: { type: String, required: true, unique: true },
	coding_display: { type: String },
	coding_system: { type: String },
}, { strict: false });
//index

module.exports = mongoose.model('Radiologi', radiologiSchema);
