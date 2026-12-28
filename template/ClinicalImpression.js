/**
 * FHIR ClinicalImpression Constructor (SATUSEHAT Kemenkes)
 * @param {Object} config - Konfigurasi data kesan klinis / riwayat perjalanan penyakit
 * @param {string} [config.status='completed'] - Status kesan klinis (default: 'completed')
 * @param {string} [config.codeSystem='http://snomed.info/sct'] - System coding (default: 'http://snomed.info/sct')
 * @param {string} [config.code='312850006'] - Kode SNOMED CT (default: '312850006')
 * @param {string} [config.codeDisplay='History of disorder'] - Display SNOMED CT (default: 'History of disorder')
 * @param {string} config.patientId - ID Pasien dari SatuSehat
 * @param {string} [config.patientDisplay] - Nama Pasien
 * @param {string} config.encounterId - UUID Encounter
 * @param {string} [config.effectiveDateTime] - Waktu pemeriksaan/kejadian klinis (Format ISO, default: sekarang)
 * @param {string} [config.date] - Waktu pencatatan kesan klinis (Format ISO, default: waktu effectiveDateTime)
 * @param {string} config.practitionerId - ID Praktisi / Dokter penilai (Assessor)
 * @param {string} config.summary - Ringkasan klinis / anamnesis / riwayat penyakit pasien
 */
function ClinicalImpressionMedis(config = {}) {
    const nowIsoStr = new Date().toISOString();
    const effective = config.effectiveDateTime || nowIsoStr;

    this.resourceType = "ClinicalImpression";

    this.status = config.status || "completed";
    this.code = {
        coding: [
            {
                system: config.codeSystem || "http://snomed.info/sct",
                code: config.code || "312850006",
                display: config.codeDisplay || "History of disorder"
            }
        ]
    };

    this.subject = config.patientId;

    this.encounter = {
        reference: `Encounter/${config.encounterId || ""}`,
        display: config.encounterDisplay
    };

    this.effectiveDateTime = effective;
    this.date = config.date || effective;

    this.assessor = {
        reference: `Practitioner/${config.practitionerId || ""}`,
        display: config.practitionerDisplay
    };

    this.summary = config.summary || "";
}

module.exports = { ClinicalImpressionMedis };