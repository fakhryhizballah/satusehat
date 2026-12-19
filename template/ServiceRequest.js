/**
 * FHIR ServiceRequest Constructor (SATUSEHAT Kemenkes)
 * @param {Object} config - Konfigurasi data permintaan pemeriksaan
 * @param {string} config.orgId - ID Organisasi Fasyankes dari SatuSehat
 * @param {string} config.labSridNominal - Nomor/ID ServiceRequest internal fasyankes
 * @param {string} [config.status='active'] - Status permintaan (default: 'active')
 * @param {string} [config.intent='original-order'] - Intent permintaan (default: 'original-order')
 * @param {string} [config.priority='routine'] - Prioritas permintaan (default: 'routine')
 * @param {string} [config.categoryCode='108252007'] - Kode kategori SNOMED CT (default: '108252007')
 * @param {string} [config.categoryDisplay='Laboratory procedure'] - Display kategori SNOMED CT (default: 'Laboratory procedure')
 * @param {string} config.loincCode - Kode pemeriksaan LOINC (misal: '57743-7')
 * @param {string} config.loincDisplay - Teks display LOINC (misal: 'ABO group [Type] in Blood by Confirmatory method')
 * @param {string} [config.codeText] - Nama/deskripsi pemeriksaan lokal (misal: 'Pemeriksaan Golongan Darah')
 * @param {string} config.patientId - ID Pasien dari SatuSehat
 * @param {string} config.encounterId - UUID Encounter
 * @param {string} [config.encounterDisplay] - Deskripsi Encounter (misal: 'Permintaan Pemeriksaan Golongan Darah Selasa, 31 Agustus 2023 pukul 09:30 WIB')
 * @param {string} [config.occurrenceDateTime] - Waktu pelaksanaan pemeriksaan (Format ISO, default: sekarang)
 * @param {string} [config.authoredOn] - Waktu permintaan dibuat (Format ISO, default: waktu occurrenceDateTime)
 * @param {string} config.practitionerId - ID Praktisi / Dokter peminta (Requester)
 * @param {string} config.practitionerName - Nama Praktisi / Dokter peminta
 * @param {string} [config.performerId] - ID Praktisi pelaksana pemeriksaan (opsional)
 * @param {string} [config.performerName] - Nama Praktisi pelaksana pemeriksaan (opsional)
 * @param {string} [config.reasonText] - Alasan klinis permintaan (misal: 'Periksa golongan darah untuk keperluan persiapan transfusi')
 */
const Org_id = process.env.Organization_id_SATUSEHAT

function ServiceRequestLab(config = {}) {
    const nowIsoStr = new Date().toISOString();
    const occurrence = config.occurrenceDateTime || nowIsoStr;

    this.resourceType = "ServiceRequest";

    this.identifier = [
        {
            system: `http://sys-ids.kemkes.go.id/servicerequest/${config.Org_id || Org_id}`,
            value: config.labSridNominal || ""
        }
    ];

    this.status = config.status || "active";
    this.intent = config.intent || "original-order";
    this.priority = config.priority || "routine";

    this.category = [
        {
            coding: [
                {
                    system: "http://snomed.info/sct",
                    code: config.categoryCode || "108252007",
                    display: config.categoryDisplay || "Laboratory procedure"
                }
            ]
        }
    ];

    this.code = {
        coding: [
            {
                system: config.loincSystem || "http://loinc.org",
                code: config.loincCode || "",
                display: config.loincDisplay || ""
            }
        ],
        ...(config.codeText && { text: config.codeText })
    };

    this.subject = {
        reference: `Patient/${config.patientId || ''}`,
        display: `${config.patientDisplay || ''}`
    };

    this.encounter = {
        reference: `Encounter/${config.encounterId || ''}`,
        ...(config.encounterDisplay && { display: config.encounterDisplay })
    };

    this.occurrenceDateTime = occurrence;
    this.authoredOn = config.authoredOn || occurrence;

    this.requester = {
        reference: `Practitioner/${config.practitionerId || ''}`,
        display: config.practitionerName || ""
    };

    // Hanya buat array performer jika ada ID/Nama pelaksana yang dikirim
    if (config.performerId || config.performerName) {
        this.performer = [
            {
                reference: `Practitioner/${config.performerId || ''}`,
                display: config.performerName || ""
            }
        ];
    }

    // Hanya buat array reasonCode jika ada teks alasan yang dikirim
    if (config.reasonText) {
        this.reasonCode = [
            {
                text: config.reasonText
            }
        ];
    }
}

module.exports = { ServiceRequestLab };