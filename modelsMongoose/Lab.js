const mongoose = require('mongoose');

const labSchema = new mongoose.Schema({
    id: { type: String, required: true, unique: true },
    kd_jenis_prw: { type: String },
    nm_perawatan: { type: String },
    id_template: { type: Number, unique: true },
    code: { type: String, required: true },
    display: { type: String, required: true },
}, { strict: false });

module.exports = mongoose.model('Lab', labSchema);
