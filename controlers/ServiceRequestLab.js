const Encounter = require("../modelsMongoose/Encounter");
const Observation = require("../modelsMongoose/Observation");
const Lab = require("../modelsMongoose/Lab");
const Patient = require("../modelsMongoose/Patient");
const ServiceRequest = require("../modelsMongoose/ServiceRequest");
const { fetchSatusehat, fetchSatusehatPatch, fetchSatusehatBatch } = require("../helpersfetch/satusehat");
const { permintaan_lab, permintaan_detail_permintaan_lab, template_laboratorium, pegawai, } = require("../models");
const { ServiceRequestLab } = require("../template/ServiceRequest");
const { getPractitioner } = require("./identitas");
const crypto = require('crypto');

async function kirimServiceRequestLab(date) {
    const dateFormatted = date.replace(/-/g, "/");
    console.log("Processing Observation Date/No Rawat:", dateFormatted);

    const findPermintaanLab = await permintaan_lab.findAll({
        where: {
            tgl_permintaan: date,
        },
        attributes: ['noorder', 'no_rawat', 'tgl_permintaan', 'jam_permintaan', 'diagnosa_klinis'],
        include: [
            {
                model: permintaan_detail_permintaan_lab,
                as: 'permintaan_detail_permintaan_lab',
                attributes: ['noorder', 'id_template'],
                required: true, // Abaikan permintaan_lab yang tidak punya detail pemeriksaan
                include: [
                    {
                        model: template_laboratorium,
                        as: 'template_laboratorium',
                        attributes: ['Pemeriksaan', 'satuan']
                    }
                ]
            },
            {
                model: pegawai,
                as: 'pegawai',
                attributes: ['nama', 'nik', 'no_ktp']
            }
        ]
    });

    if (!findPermintaanLab.length) {
        console.log(`Tidak ada permintaan lab pada tanggal ${date}`);
        return;
    }

    // Cache practitioner berdasarkan no_ktp untuk menghindari query berulang
    const practitionerCache = new Map();

    for (const permintaan of findPermintaanLab) {
        const noKtp = permintaan.pegawai?.no_ktp;
        if (!noKtp) {
            console.warn(`Skip ${permintaan.no_rawat}: Data pegawai / no_ktp kosong`);
            continue;
        }

        let practitioner = practitionerCache.get(noKtp);
        if (practitioner === undefined) {
            practitioner = await getPractitioner(noKtp, 'id name');
            practitionerCache.set(noKtp, practitioner || null);
        }

        if (!practitioner?.id) {
            console.warn(`Skip ${permintaan.no_rawat}: Practitioner tidak ditemukan untuk NIK ${noKtp}`);
            continue;
        }

        const encounter = await Encounter.findOne(
            { 'identifier.value': permintaan.no_rawat },
            'id identifier subject'
        ).lean();

        if (!encounter?.id || !encounter.subject?.reference) {
            console.warn(`Skip ${permintaan.no_rawat}: Encounter tidak ditemukan atau tidak valid`);
            continue;
        }

        const details = permintaan.permintaan_detail_permintaan_lab || [];
        const sridList = details.map((d) => `${d.noorder}-${d.id_template}`);
        const templateIds = [...new Set(details.map((d) => d.id_template))];

        // Bulk query untuk menghindari N+1 di dalam loop detail
        const [existingRequests, labMappings] = await Promise.all([
            ServiceRequest.find({ 'identifier.value': { $in: sridList } }, 'identifier.value').lean(),
            Lab.find({ id_template: { $in: templateIds } }).lean()
        ]);

        const existingSridSet = new Set(
            existingRequests.flatMap((sr) =>
                Array.isArray(sr.identifier) ? sr.identifier.map((id) => id.value) : []
            )
        );
        const labMap = new Map(labMappings.map((lab) => [String(lab.id_template), lab]));

        const practitionerName = practitioner.name?.[0]?.text || permintaan.pegawai.nama;
        const sharedConfig = {
            patientId: encounter.subject.reference.split("/")[1],
            patientDisplay: encounter.subject.display,
            encounterId: encounter.id,
            encounterDisplay: encounter.identifier?.[0]?.value || permintaan.no_rawat,
            occurrenceDateTime: `${permintaan.tgl_permintaan}T${permintaan.jam_permintaan}+07:00`,
            practitionerId: practitioner.id,
            practitionerName,
            reasonText: permintaan.diagnosa_klinis,
            performerId: "10016424218", // dr. WAHYU FINASARI SAID, Sp.PK
            performerName: "dr. WAHYU FINASARI SAID, Sp.PK"
        };

        const bundel = {
            resourceType: "Bundle",
            type: "transaction",
            entry: []
        };

        for (const detail of details) {
            const srid = `${detail.noorder}-${detail.id_template}`;

            if (existingSridSet.has(srid)) {
                console.log(`Skip (sudah ada): ${srid}`);
                continue;
            }

            const findLab = labMap.get(String(detail.id_template));
            if (!findLab) {
                console.log(`Skip (mapping LOINC tidak ada): ${detail.template_laboratorium?.Pemeriksaan || detail.id_template}`);
                continue;
            }
            // console.log(findLab['Permintaan/Hasil'])
            if (findLab['Permintaan/Hasil'] === 'Hasil'){
                // console.log(findLab)
                const dataServiceRequestLab = new ServiceRequestLab({
                    ...sharedConfig,
                    labSridNominal: srid,
                    loincSystem: findLab.Permintaan_system,
                    loincCode: findLab.Permintaan_code,
                    loincDisplay: findLab.Display,
                    codeText: findLab.Permintaan_display
                });
                // return

                bundel.entry.push({
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: dataServiceRequestLab,
                    request: {
                        method: "POST",
                        url: "ServiceRequest"
                    }
                });
            }else{
                const dataServiceRequestLab = new ServiceRequestLab({
                    ...sharedConfig,
                    labSridNominal: srid,
                    loincSystem: findLab.Code_System,
                    loincCode: findLab.Code,
                    loincDisplay: findLab.Display,
                    codeText: findLab.Pemeriksaan
                });

                bundel.entry.push({
                    fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                    resource: dataServiceRequestLab,
                    request: {
                        method: "POST",
                        url: "ServiceRequest"
                    }
                });
            }

           
        }

        // Jangan kirim request jika tidak ada entry baru yang valid
        if (bundel.entry.length === 0) {
            console.log(`Tidak ada entry baru untuk dikirim pada no_rawat: ${permintaan.no_rawat}`);
            continue;
        }

        const batchResponse = await fetchSatusehatBatch("POST", bundel);

        // Tangani error / OperationOutcome dari SATUSEHAT tanpa menghentikan loop utama
        const issues = batchResponse?.issue || batchResponse?.response?.issue;
        if (!batchResponse || batchResponse.total === 0 || !Array.isArray(batchResponse.entry)) {
            console.error(`Gagal kirim bundle untuk ${permintaan.no_rawat}:`, JSON.stringify(issues || batchResponse, null, 2));
            if (issues?.[0]?.code === "duplicate") {
                console.warn(issues[0].details?.text);
            }
            continue;
        }

        console.log(`Berhasil kirim ServiceRequestLab (${bundel.entry.length} item) untuk ${permintaan.no_rawat}`);

        const docsToInsert = [];
        for (let i = 0; i < bundel.entry.length; i++) {
            const resEntry = batchResponse.entry[i]?.response;
            if (resEntry?.resourceID) {
                const rawResource = bundel.entry[i].resource;
                const plainDoc = typeof rawResource.toObject === 'function' ? rawResource.toObject() : { ...rawResource };
                delete plainDoc._id;
                plainDoc.id = resEntry.resourceID;
                docsToInsert.push(plainDoc);
            }
        }

        if (docsToInsert.length > 0) {
            await ServiceRequest.insertMany(docsToInsert);
        }
    }
}


module.exports = {
    kirimServiceRequestLab
}