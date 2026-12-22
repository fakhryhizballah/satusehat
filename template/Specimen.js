/**
 * FHIR Specimen Constructor (SATUSEHAT Kemenkes)
 * @param {Object} config - Konfigurasi data spesimen
 * @param {string} [config.orgId] - ID Organisasi Fasyankes dari SatuSehat (default: process.env.Organization_id_SATUSEHAT)
 * @param {string} config.specimenIdNominal - Nomor/ID Specimen internal fasyankes (misal: '00001')
 * @param {string} [config.status='available'] - Status ketersediaan spesimen (default: 'available')
 * @param {string} [config.typeCode='119297000'] - Kode jenis spesimen SNOMED CT (default: '119297000')
 * @param {string} [config.typeDisplay='Blood specimen (specimen)'] - Display jenis spesimen SNOMED CT
 * @param {string} [config.methodCode='82078001'] - Kode metode pengambilan SNOMED CT (default: '82078001')
 * @param {string} [config.methodDisplay='Collection of blood specimen for laboratory (procedure)'] - Display metode pengambilan SNOMED CT
 * @param {string} [config.collectedDateTime] - Waktu pengambilan spesimen (Format ISO, default: sekarang)
 * @param {string} config.patientId - ID Pasien dari SatuSehat
 * @param {string} [config.patientDisplay] - Nama Pasien
 * @param {string|string[]} config.serviceRequestId - ID UUID ServiceRequest (bisa string tunggal atau array string)
 * @param {string} [config.receivedTime] - Waktu spesimen diterima di lab (Format ISO, default: waktu collectedDateTime)
 */
const Org_id = process.env.Organization_id_SATUSEHAT;

function SpecimenLab(config = {}) {
    const organizationId = config.orgId || config.Org_id || Org_id;
    const nowIsoStr = new Date().toISOString();
    const collectedTime = config.collectedDateTime || nowIsoStr;

    this.resourceType = "Specimen";

    this.identifier = [
        {
            system: `http://sys-ids.kemkes.go.id/specimen/${organizationId}`,
            value: config.specimenIdNominal || "",
            assigner: {
                reference: `Organization/${organizationId}`
            }
        }
    ];

    this.status = config.status || "available";

    this.type = {
        coding: [
            {
                system: config.typeSystem,
                code: config.typeCode.toString(),
                display: config.typeDisplay
            }
        ]
    };

    this.collection = {
        method: {
            coding: [
                {
                    system: config.methodSystem ,
                    code: config.methodCode.toString(),
                    display: config.methodDisplay
                }
            ]
        },
        collectedDateTime: collectedTime
    };

    this.subject = {
        reference: `Patient/${config.patientId || ""}`,
        ...(config.patientDisplay && { display: config.patientDisplay })
    };

    // Support string tunggal maupun array jika satu spesimen digunakan untuk beberapa ServiceRequest
    if (config.serviceRequestId) {
        const requests = Array.isArray(config.serviceRequestId)
            ? config.serviceRequestId
            : [config.serviceRequestId];

        this.request = requests.map(id => ({
            reference: `ServiceRequest/${id}`
        }));
    } else {
        this.request = [
            {
                reference: "ServiceRequest/"
            }
        ];
    }

    this.receivedTime = config.receivedTime || collectedTime;
}

module.exports = { SpecimenLab };