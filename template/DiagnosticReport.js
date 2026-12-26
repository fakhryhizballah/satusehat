/**
 * FHIR DiagnosticReport Constructor (SATUSEHAT Kemenkes)
 * @param {Object} config - Konfigurasi data laporan hasil pemeriksaan lab
 * @param {string} [config.orgId] - ID Organisasi Fasyankes dari SatuSehat (default: process.env.Organization_id_SATUSEHAT)
 * @param {string} config.reportIdNominal - Nomor/ID DiagnosticReport internal fasyankes (misal: '5234342')
 * @param {string} [config.identifierUse='official'] - Use pada identifier (default: 'official')
 * @param {string} [config.status='final'] - Status laporan (default: 'final')
 * @param {string} [config.categoryCode='CH'] - Kode kategori HL7 v2-0074 (default: 'CH')
 * @param {string} [config.categoryDisplay='Chemistry'] - Display kategori HL7 v2-0074 (default: 'Chemistry')
 * @param {string} config.loincCode - Kode pemeriksaan panel LOINC (misal: '55231-5')
 * @param {string} config.loincDisplay - Display LOINC (misal: 'Electrolytes panel - Blood')
 * @param {string} config.patientId - ID Pasien dari SatuSehat
 * @param {string} config.encounterId - UUID Encounter
 * @param {string} [config.effectiveDateTime] - Waktu efektif hasil pemeriksaan (Format ISO, default: sekarang)
 * @param {string} [config.issued] - Waktu laporan diterbitkan (Format ISO, default: waktu effectiveDateTime)
 * @param {string} [config.practitionerId] - ID Praktisi / Dokter penanggung jawab lab
 * @param {string[]} [config.observationIds=[]] - Array ID UUID Observation hasil pemeriksaan
 * @param {string|string[]} [config.specimenId] - ID UUID Specimen (bisa string tunggal atau array string)
 * @param {string|string[]} [config.serviceRequestId] - ID UUID ServiceRequest dasar pemeriksaan (bisa string tunggal atau array string)
 * @param {string} [config.conclusion] - Kesimpulan/interpretasi hasil lab (opsional)
 */
const Org_id = process.env.Organization_id_SATUSEHAT;

function DiagnosticReportLab(config = {}) {
    const organizationId = config.orgId || config.Org_id || Org_id;
    const nowIsoStr = new Date().toISOString();
    const effective = config.effectiveDateTime || nowIsoStr;

    this.resourceType = "DiagnosticReport";

    this.identifier = [
        {
            system: `http://sys-ids.kemkes.go.id/diagnostic/${organizationId}/lab`,
            use: config.identifierUse || "official",
            value: config.reportIdNominal || ""
        }
    ];

    this.status = config.status || "final";

    this.category = [
        {
            coding: [
                {
                    system: config.categorySystem || "http://terminology.hl7.org/CodeSystem/v2-0074",
                    code: config.categoryCode || "LAB",
                    display: config.categoryDisplay || "Laboratory"
                }
            ]
        }
    ];

    // Deduplicate coding array by code field (keep first occurrence)
    let coding = config.coding || [
        {
            system: config.loincSystem || "http://loinc.org",
            code: config.loincCode || "",
            display: config.loincDisplay || ""
        }
    ];
    coding = coding.filter(
        (item, index, self) =>
            index === self.findIndex((c) => c.code === item.code)
    );

    this.code = { coding };


    this.subject = config.patientId

    this.encounter = config.encounterId

    this.effectiveDateTime = effective;
    this.issued = config.issued || effective;

    // this.performer = [];
    // if (config.practitionerId) {
    //     this.performer.push({
    //         reference: `Practitioner/${config.practitionerId}`
    //     });
    // }
    // this.performer.push({
    //     reference: `Organization/${organizationId}`
    // });
    this.performer = config.practitionerId

    if (Array.isArray(config.observationIds) && config.observationIds.length > 0) {
        this.result = config.observationIds.map((id, index) => ({
            id: String(index + 1),
            reference: `Observation/${id}`
        }));
    }

    if (config.specimenId) {
        const specimens = Array.isArray(config.specimenId)
            ? config.specimenId
            : [config.specimenId];

        this.specimen = specimens.map(id => ({
            reference: `Specimen/${id}`
        }));
    }

    if (config.serviceRequestId) {
        const requests = Array.isArray(config.serviceRequestId)
            ? config.serviceRequestId
            : [config.serviceRequestId];

        this.basedOn = requests.map(id => ({
            reference: `ServiceRequest/${id}`
        }));
    }

    if (config.conclusion) {
        this.conclusion = config.conclusion;
    }
}

module.exports = { DiagnosticReportLab };