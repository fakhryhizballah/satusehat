const Encounter = require("../modelsMongoose/Encounter");
const Observation = require("../modelsMongoose/Observation");
const Lab = require("../modelsMongoose/Lab");
const Patient = require("../modelsMongoose/Patient");
const ServiceRequest = require("../modelsMongoose/ServiceRequest");
const DiagnosticReport = require("../modelsMongoose/DiagnosticReport");
const Specimen = require("../modelsMongoose/Specimen");
const { fetchSatusehat, fetchSatusehatPatch, fetchSatusehatBatch } = require("../helpersfetch/satusehat");
const { permintaan_lab, permintaan_detail_permintaan_lab, template_laboratorium, pegawai, detail_periksa_lab, saran_kesan_lab } = require("../models");
const { ServiceRequestLab } = require("../template/ServiceRequest");
const { SpecimenLab } = require("../template/Specimen");
const { LaboratoryObservation } = require("../template/Observation");
const { DiagnosticReportLab } = require("../template/DiagnosticReport");
const { getPractitioner } = require("./identitas");
const crypto = require('crypto');
const { Op, Sequelize } = require("sequelize");
const { normalizeNumber } = require("../helpers/index")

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
            if (findLab['Permintaan/Hasil'] === 'Hasil') {
                // console.log(findLab)
                const dataServiceRequestLab = new ServiceRequestLab({
                    ...sharedConfig,
                    labSridNominal: srid,
                    loincSystem: findLab.Permintaan_system,
                    loincCode: findLab.Permintaan_code,
                    loincDisplay: findLab.Permintaan_display,
                    codeText: findLab.Pemeriksaan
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
            } else {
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

function groupByKdJenisPrwObject(items = []) {
    return items.reduce((acc, item) => {
        const key = item.kd_jenis_prw;
        (acc[key] ??= []).push(item);
        return acc;
    }, {});
}
async function kirimSpecimenLabs(date) {
    const findPermintaanLab = await permintaan_lab.findAll({
        where: {
            tgl_permintaan: date,
            tgl_sampel: { [Op.ne]: '0000-00-00' }
        },
        // attributes: ['noorder', 'no_rawat', 'tgl_permintaan', 'jam_permintaan', 'diagnosa_klinis'],
        include: [
            {
                model: permintaan_detail_permintaan_lab,
                as: 'permintaan_detail_permintaan_lab',
                // attributes: ['noorder', 'id_template'],
                order: ['kd_jenis_prw', 'DESC'],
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
    let totalBundel = 0;
    for (let x of findPermintaanLab) {
        const cekIsExsis = await Specimen.findOne(
            { "identifier.value": RegExp(`^${x.noorder}-`) },
            'id'
        )
        if (cekIsExsis) {
            continue
        }
        const bundel = {
            resourceType: "Bundle",
            type: "transaction",
            entry: []
        };
        const encounter = await Encounter.findOne(
            { 'identifier.value': x.no_rawat },
            'id identifier subject'
        ).lean();

        if (!encounter?.id || !encounter.subject?.reference) {
            console.warn(`Skip ${x.no_rawat}: Encounter tidak ditemukan atau tidak valid | No Permintaan ${x.noorder}`);
            continue;
        }

        const sharedConfig = {
            patientId: encounter.subject.reference.split("/")[1],
            patientDisplay: encounter.subject.display,
            receivedTime: `${x.tgl_sampel}T${x.jam_sampel}+07:00`,
            collectedDateTime: `${x.tgl_sampel}T${x.jam_sampel}+07:00`
        };
        let mappingSpesiment = groupByKdJenisPrwObject(x.permintaan_detail_permintaan_lab)
        console.log(JSON.stringify(x, null, 2))
        console.log(JSON.stringify(mappingSpesiment, null, 2))
        let listPaket = Object.keys(mappingSpesiment)
        console.log(listPaket)
        for (let z of listPaket) {
            console.log(z)
            let findPaket = await Lab.findOne(
                { 'kd_jenis_prw': z }
                ,
                'nm_perawatan Spesimen_code Spesimen_display Spesimen_system collection_system collection_code collection_display'
            )
            let dataserviceRequestId = []
            for (let y of mappingSpesiment[z]) {
                let idServiceReq = await ServiceRequest.findOne(
                    { 'identifier.value': `${y.noorder}-${y.id_template}` },
                    'id subject identifier'
                )
                if (!idServiceReq) {
                    console.log(`ServiceRequest Tidak di temukan Error ${y.noorder}-${y.id_template} | ${x.no_rawat}`)
                    continue
                }
                dataserviceRequestId.push(idServiceReq.id)
            }
            console.log(dataserviceRequestId)
            console.log(findPaket)
            let dataSpecimenLab = new SpecimenLab({
                ...sharedConfig,
                specimenIdNominal: `${x.noorder}-${z}`,
                typeSystem: findPaket.Spesimen_system,
                typeCode: findPaket.Spesimen_code,
                typeDisplay: findPaket.Spesimen_display,
                methodSystem: findPaket.collection_system,
                methodCode: findPaket.collection_code,
                methodDisplay: findPaket.collection_display,
                serviceRequestId: dataserviceRequestId
            })
            bundel.entry.push({
                fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                resource: dataSpecimenLab,
                request: {
                    method: "POST",
                    url: "Specimen"
                }
            });
            // console.log(mappingSpesiment[x][0].noorder)

        }
        console.log(bundel)
        console.log(JSON.stringify(bundel, null, 2))
        if (bundel.entry.length === 0) {
            console.log(`Tidak ada entry baru untuk dikirim dari spesimen`);
            continue;
        }

        const batchResponse = await fetchSatusehatBatch("POST", bundel);

        // Tangani error / OperationOutcome dari SATUSEHAT tanpa menghentikan loop utama
        const issues = batchResponse?.issue || batchResponse?.response?.issue;
        if (!batchResponse || batchResponse.total === 0 || !Array.isArray(batchResponse.entry)) {
            console.error(`Gagal kirim bundle untuk ${x.noorder}:`, JSON.stringify(issues || batchResponse, null, 2));
            if (issues?.[0]?.code === "duplicate") {
                console.warn(issues[0].details?.text);
            }
            continue;
        }

        console.log(`Berhasil kirim SpecimenLab (${bundel.entry.length} item) untuk ${x.noorder}`);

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
            await Specimen.insertMany(docsToInsert);
            totalBundel++
        }

    }
    console.log(`Bundel Speseimen Terkirim ${totalBundel} dari ${findPermintaanLab.length}`)
}
async function kirimSpecimenLab(date) {
    // 1. Ambil permintaan lab beserta detailnya (1 query SQL)
    // Include template_laboratorium & pegawai dihapus karena tidak dipakai saat membentuk Specimen
    const findPermintaanLab = await permintaan_lab.findAll({
        where: {
            tgl_permintaan: date,
            tgl_sampel: { [Op.ne]: '0000-00-00' }
        },
        include: [
            {
                model: permintaan_detail_permintaan_lab,
                as: 'permintaan_detail_permintaan_lab',
                required: true
            }
        ],
        order: [
            [{ model: permintaan_detail_permintaan_lab, as: 'permintaan_detail_permintaan_lab' }, 'kd_jenis_prw', 'DESC']
        ]
    });

    if (!findPermintaanLab.length) {
        console.log(`Tidak ada permintaan lab pada tanggal ${date}`);
        return;
    }

    // Kumpulkan semua key unik untuk prefetch MongoDB
    const noOrderList = [...new Set(findPermintaanLab.map(x => x.noorder))];
    const noRawatList = [...new Set(findPermintaanLab.map(x => x.no_rawat))];
    const kdJenisPrwSet = new Set();
    const srIdentifierSet = new Set();

    // Simpan hasil grouping di memori agar tidak perlu hitung ulang di loop kedua
    const groupedByOrder = new Map();

    for (const x of findPermintaanLab) {
        const mappingSpesiment = groupByKdJenisPrwObject(x.permintaan_detail_permintaan_lab);
        groupedByOrder.set(x.noorder, mappingSpesiment);

        for (const [kdJenis, items] of Object.entries(mappingSpesiment)) {
            kdJenisPrwSet.add(kdJenis);
            for (const y of items) {
                srIdentifierSet.add(`${y.noorder}-${y.id_template}`);
            }
        }
    }

    const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const noOrderPattern = new RegExp(`^(${noOrderList.map(escapeRegex).join('|')})-`);

    // 2. Prefetch Specimen, Encounter, Lab, dan ServiceRequest secara paralel
    const [existingSpecimens, encounters, paketLabs, serviceRequests] = await Promise.all([
        Specimen.find(
            { 'identifier.value': noOrderPattern },
            { 'identifier.value': 1, _id: 0 }
        ).lean(),

        Encounter.find(
            { 'identifier.value': { $in: noRawatList } },
            { id: 1, identifier: 1, subject: 1, _id: 0 }
        ).lean(),

        Lab.find(
            { kd_jenis_prw: { $in: [...kdJenisPrwSet] } },
            {
                kd_jenis_prw: 1,
                nm_perawatan: 1,
                Spesimen_code: 1,
                Spesimen_display: 1,
                Spesimen_system: 1,
                collection_system: 1,
                collection_code: 1,
                collection_display: 1,
                _id: 0
            }
        ).lean(),

        ServiceRequest.find(
            { 'identifier.value': { $in: [...srIdentifierSet] } },
            { id: 1, identifier: 1, _id: 0 }
        ).lean()
    ]);

    // Bangun struktur lookup O(1)
    const existingSpecimenNoOrders = new Set(
        existingSpecimens.flatMap(sp =>
            (sp.identifier || [])
                .map(i => i.value?.split('-')[0])
                .filter(Boolean)
        )
    );

    const encounterMap = new Map();
    for (const enc of encounters) {
        for (const idf of enc.identifier || []) {
            if (idf.value) encounterMap.set(idf.value, enc);
        }
    }

    const paketMap = new Map(
        paketLabs.map(p => [p.kd_jenis_prw, p])
    );

    const serviceRequestMap = new Map();
    for (const sr of serviceRequests) {
        for (const idf of sr.identifier || []) {
            if (idf.value) serviceRequestMap.set(idf.value, sr);
        }
    }

    // 3. Rakit & kirim bundle tanpa ada query baca lagi di dalam loop
    let totalBundel = 0;

    for (const x of findPermintaanLab) {
        if (existingSpecimenNoOrders.has(x.noorder)) {
            continue;
        }

        const encounter = encounterMap.get(x.no_rawat);
        if (!encounter?.id || !encounter.subject?.reference) {
            console.warn(`Skip ${x.no_rawat}: Encounter tidak ditemukan atau tidak valid | No Permintaan ${x.noorder}`);
            continue;
        }

        const sharedConfig = {
            patientId: encounter.subject.reference.split('/')[1],
            patientDisplay: encounter.subject.display,
            receivedTime: `${x.tgl_sampel}T${x.jam_sampel}+07:00`,
            collectedDateTime: `${x.tgl_sampel}T${x.jam_sampel}+07:00`
        };

        const bundel = {
            resourceType: 'Bundle',
            type: 'transaction',
            entry: []
        };

        const mappingSpesiment = groupedByOrder.get(x.noorder) || {};

        for (const [kdJenis, items] of Object.entries(mappingSpesiment)) {
            const findPaket = paketMap.get(kdJenis);
            if (!findPaket) {
                console.warn(`Mapping Lab tidak ditemukan untuk kd_jenis_prw: ${kdJenis} | ${x.noorder}`);
                continue;
            }

            const dataserviceRequestId = [];
            for (const y of items) {
                const srKey = `${y.noorder}-${y.id_template}`;
                const srDoc = serviceRequestMap.get(srKey);
                if (!srDoc) {
                    console.log(`ServiceRequest tidak ditemukan: ${srKey} | ${x.no_rawat}`);
                    continue;
                }
                dataserviceRequestId.push(srDoc.id);
            }

            if (dataserviceRequestId.length === 0) {
                continue;
            }

            const dataSpecimenLab = new SpecimenLab({
                ...sharedConfig,
                specimenIdNominal: `${x.noorder}-${kdJenis}`,
                typeSystem: findPaket.Spesimen_system,
                typeCode: findPaket.Spesimen_code,
                typeDisplay: findPaket.Spesimen_display,
                methodSystem: findPaket.collection_system,
                methodCode: findPaket.collection_code,
                methodDisplay: findPaket.collection_display,
                serviceRequestId: dataserviceRequestId
            });

            bundel.entry.push({
                fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                resource: dataSpecimenLab,
                request: {
                    method: 'POST',
                    url: 'Specimen'
                }
            });
        }

        if (bundel.entry.length === 0) {
            console.log(`Tidak ada entry baru untuk dikirim dari spesimen ${x.noorder}`);
            continue;
        }

        console.log(JSON.stringify(bundel, null, 2))
        const batchResponse = await fetchSatusehatBatch('POST', bundel);
        const issues = batchResponse?.issue || batchResponse?.response?.issue;
        if (!batchResponse || batchResponse.total === 0 || !Array.isArray(batchResponse.entry)) {
            
            console.error(`Gagal kirim bundle untuk ${x.noorder}:`, JSON.stringify(issues || batchResponse, null, 2));
            if (issues?.[0]?.code === 'duplicate') {
                console.warn(issues[0].details?.text);
            }
            continue;
        }

        console.log(`Berhasil kirim SpecimenLab (${bundel.entry.length} item) untuk ${x.noorder}`);

        const docsToInsert = [];
        for (let i = 0; i < bundel.entry.length; i++) {
            const resEntry = batchResponse.entry[i]?.response;
            if (resEntry?.resourceID) {
                const rawResource = bundel.entry[i].resource;
                const plainDoc = typeof rawResource.toObject === 'function'
                    ? rawResource.toObject()
                    : { ...rawResource };
                delete plainDoc._id;
                plainDoc.id = resEntry.resourceID;
                docsToInsert.push(plainDoc);
            }
        }

        if (docsToInsert.length > 0) {
            await Specimen.insertMany(docsToInsert);
            totalBundel++;
        }
    }

    console.log(`Bundel Specimen Terkirim ${totalBundel} dari ${findPermintaanLab.length}`);
}
async function kirimHasilObservationLabs(date) {
    const findPermintaanLab = await permintaan_lab.findAll({
        where: {
            tgl_permintaan: date,
            tgl_hasil: { [Op.ne]: '0000-00-00' }
        },
        // attributes: ['noorder', 'no_rawat', 'tgl_permintaan', 'jam_permintaan', 'diagnosa_klinis'],
        include: [
            {
                model: permintaan_detail_permintaan_lab,
                as: 'permintaan_detail_permintaan_lab',
                // attributes: ['noorder', 'id_template'],
                order: ['kd_jenis_prw', 'DESC'],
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
    for (let x of findPermintaanLab) {
        const cekIsExsis = await Specimen.aggregate(
            [
                {
                    '$match': {
                        'identifier.value': new RegExp(`^${x.noorder}-`)
                    }
                }, {
                    '$addFields': {
                        'serviceRequestIds': {
                            '$map': {
                                'input': '$request',
                                'as': 'req',
                                'in': {
                                    '$arrayElemAt': [
                                        {
                                            '$split': [
                                                '$$req.reference', '/'
                                            ]
                                        }, 1
                                    ]
                                }
                            }
                        }
                    }
                }, {
                    '$lookup': {
                        'from': 'servicerequests',
                        'localField': 'serviceRequestIds',
                        'foreignField': 'id',
                        'as': 'serviceRequests'
                    }
                }
            ]
        )
        if (!cekIsExsis){
            continue
        }
          let totalBundel = 0;
        console.log(JSON.stringify(cekIsExsis, null, 2))
        for (let y of cekIsExsis){
            const bundel = {
                resourceType: "Bundle",
                type: "transaction",
                entry: []
            };
            for (let z of y.serviceRequests){
                console.log(z.identifier[0].value)
                let isExsis = await Observation.findOne(
                    { 'identifier.value': z.identifier[0].value },
                    'id'
                )
                console.log(isExsis)
                if (isExsis) {
                    continue
                }
                const [noorder, idTemplate] = z.identifier[0].value.split("-");
                let no_rawat = z.encounter.display
                let getHasil = await detail_periksa_lab.findOne({
                    where: {
                        no_rawat: no_rawat,
                        tgl_periksa: date,
                        id_template: idTemplate,
                        nilai: {
                            [Op.and]: [
                                { [Op.not]: null }, // atau [Op.ne]: null
                                { [Op.ne]: '' }
                            ]
                        }
                    },
                    attributes: ['jam', 'nilai','nilai_rujukan']
                })
                if (!getHasil){
                    continue
                }
                console.log(JSON.stringify(getHasil,null,2))
                let findPaket = await Lab.findOne(
                    { 'id_template': idTemplate },
                    // 'Unit_of_Measure'
                )
                console.log(JSON.stringify(findPaket,null,2))
                if (findPaket.Unit_of_Measure){
                    let dataLaboratoryObservation = new LaboratoryObservation({
                        labSridNominal: z.identifier[0].value,
                        typeSystem: findPaket.Code_System,
                        typeCode: findPaket.Code,
                        typeDisplay: findPaket.Display,
                        subject: z.subject,
                        encounter: z.encounter,
                        effectiveDate: `${date}T${getHasil.jam}+07:00`,
                        performer: z.performer,
                        referenceRange: getHasil.nilai_rujukan,
                        specimen: y.id,
                        ServiceRequest: z.id,
                        valueString: getHasil.nilai,
                        valueNilai: normalizeNumber(getHasil.nilai),
                        Unit_of_Measure: findPaket.Unit_of_Measure
                    })
                    bundel.entry.push({
                        fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                        resource: dataLaboratoryObservation,
                        request: {
                            method: "POST",
                            url: "Observation"
                        }
                    });

                }else{
                    let dataLaboratoryObservation = new LaboratoryObservation({
                        labSridNominal: z.identifier[0].value,
                        typeSystem: findPaket.Code_System,
                        typeCode: findPaket.Code,
                        typeDisplay: findPaket.Display,
                        subject: z.subject,
                        encounter: z.encounter,
                        effectiveDate: `${date}T${getHasil.jam}+07:00`,
                        performer: z.performer,
                        referenceRange: getHasil.nilai_rujukan,
                        specimen: y.id,
                        ServiceRequest: z.id,
                        valueString: getHasil.nilai,
                        valueNilai: getHasil.nilai
                    })
                    bundel.entry.push({
                        fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                        resource: dataLaboratoryObservation,
                        request: {
                            method: "POST",
                            url: "Observation"
                        }
                    });

                }
            }
            console.log(JSON.stringify(bundel,null,2))
            const batchResponse = await fetchSatusehatBatch("POST", bundel);

            // Tangani error / OperationOutcome dari SATUSEHAT tanpa menghentikan loop utama
            const issues = batchResponse?.issue || batchResponse?.response?.issue;
            if (!batchResponse || batchResponse.total === 0 || !Array.isArray(batchResponse.entry)) {
                console.error(`Gagal kirim bundle untuk ${x.noorder}:`, JSON.stringify(issues || batchResponse, null, 2));
                if (issues?.[0]?.code === "duplicate") {
                    console.warn(issues[0].details?.text);
                }
                continue;
            }

            console.log(`Berhasil kirim ObservationLAB (${bundel.entry.length} item) untuk ${x.noorder}`);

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
                await Observation.insertMany(docsToInsert);
                totalBundel++
            }
        }
        
    }
    console.log(`Bundel Speseimen Terkirim ${totalBundel} dari ${findPermintaanLab.length}`)
}

async function kirimHasilObservationLab(date) {
    // 1. Ambil daftar noorder yang valid pada tanggal tersebut.
    // Hapus include template_laboratorium & pegawai jika tidak dipakai di bawah
    // (tetap pakai required: true untuk filter permintaan yang punya detail).
    const findPermintaanLab = await permintaan_lab.findAll({
        where: {
            tgl_permintaan: date,
            tgl_hasil: { [Op.ne]: '0000-00-00' }
        },
        attributes: ['noorder'],
        include: [
            {
                model: permintaan_detail_permintaan_lab,
                as: 'permintaan_detail_permintaan_lab',
                attributes: [],
                required: true
            }
        ],
        raw: true
    });

    if (!findPermintaanLab.length) {
        console.log(`Tidak ada permintaan lab pada tanggal ${date}`);
        return;
    }

    const noOrderList = [...new Set(findPermintaanLab.map(x => x.noorder))];
    const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const noOrderPattern = new RegExp(`^(${noOrderList.map(escapeRegex).join('|')})-`);

    // 2. Batch Specimen + lookup ServiceRequest (1 query MongoDB)
    const allSpecimens = await Specimen.aggregate([
        {
            $match: {
                'identifier.value': noOrderPattern
            }
        },
        {
            $addFields: {
                serviceRequestIds: {
                    $map: {
                        input: '$request',
                        as: 'req',
                        in: {
                            $arrayElemAt: [
                                { $split: ['$$req.reference', '/'] },
                                1
                            ]
                        }
                    }
                }
            }
        },
        {
            $lookup: {
                from: 'servicerequests',
                localField: 'serviceRequestIds',
                foreignField: 'id',
                as: 'serviceRequests'
            }
        }
    ]);

    if (!allSpecimens.length) {
        console.log(`Tidak ada Specimen ditemukan untuk tanggal ${date}`);
        return;
    }

    // Kumpulkan semua key unik untuk prefetch tahap berikutnya
    const allSridValues = new Set();
    const allNoRawat = new Set();
    const allTemplateIds = new Set();

    for (const specimen of allSpecimens) {
        for (const sr of specimen.serviceRequests || []) {
            const sridVal = sr.identifier?.[0]?.value;
            if (!sridVal) continue;

            allSridValues.add(sridVal);

            const [, idTemplate] = sridVal.split('-');
            if (idTemplate) allTemplateIds.add(idTemplate);

            const noRawat = sr.encounter?.display;
            if (noRawat) allNoRawat.add(noRawat);
        }
    }

    if (!allSridValues.size) return;

    // 3. Prefetch Observation, detail_periksa_lab, dan Lab secara paralel (masing-masing 1 query)
    const [existingObs, hasilLabs, paketLabs] = await Promise.all([
        Observation.find(
            { 'identifier.value': { $in: [...allSridValues] } },
            { 'identifier.value': 1, _id: 0 }
        ).lean(),

        detail_periksa_lab.findAll({
            where: {
                tgl_periksa: date,
                no_rawat: { [Op.in]: [...allNoRawat] },
                id_template: { [Op.in]: [...allTemplateIds] },
                nilai: {
                    [Op.and]: [
                        { [Op.not]: null },
                        { [Op.ne]: '' }
                    ]
                }
            },
            attributes: ['no_rawat', 'id_template', 'jam', 'nilai', 'nilai_rujukan'],
            raw: true
        }),

        Lab.find({
            id_template: { $in: [...allTemplateIds] }
        }).lean()
    ]);

    // Bangun struktur lookup O(1)
    const existingObsSet = new Set(
        existingObs.flatMap(obs => (obs.identifier || []).map(i => i.value))
    );

    const hasilMap = new Map(
        hasilLabs.map(h => [`${h.no_rawat}|${h.id_template}`, h])
    );

    const paketMap = new Map(
        paketLabs.map(p => [String(p.id_template), p])
    );

    // 4. Rakit & kirim bundle per Specimen tanpa ada query lagi di dalam loop
    let totalBundel = 0;

    for (const specimen of allSpecimens) {
        const bundel = {
            resourceType: 'Bundle',
            type: 'transaction',
            entry: []
        };

        const noorderLabel = specimen.identifier?.[0]?.value?.split('-')[0] || specimen.id;

        for (const sr of specimen.serviceRequests || []) {
            const sridVal = sr.identifier?.[0]?.value;
            if (!sridVal || existingObsSet.has(sridVal)) continue;

            const [, idTemplate] = sridVal.split('-');
            const noRawat = sr.encounter?.display;

            const getHasil = hasilMap.get(`${noRawat}|${idTemplate}`);
            if (!getHasil) continue;

            const findPaket = paketMap.get(String(idTemplate));
            if (!findPaket) {
                console.warn(`Mapping Lab tidak ditemukan untuk id_template: ${idTemplate}`);
                continue;
            }

            const payload = {
                labSridNominal: sridVal,
                typeSystem: findPaket.Code_System,
                typeCode: findPaket.Code,
                typeDisplay: findPaket.Display,
                subject: sr.subject,
                encounter: sr.encounter,
                effectiveDate: `${date}T${getHasil.jam}+07:00`,
                performer: sr.performer,
                referenceRange: getHasil.nilai_rujukan,
                specimen: specimen.id,
                ServiceRequest: sr.id,
                valueString: getHasil.nilai,
                valueNilai: findPaket.Unit_of_Measure
                    ? normalizeNumber(getHasil.nilai)
                    : getHasil.nilai
            };

            if (findPaket.Unit_of_Measure) {
                payload.Unit_of_Measure = findPaket.Unit_of_Measure;
            }

            bundel.entry.push({
                fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                resource: new LaboratoryObservation(payload),
                request: {
                    method: 'POST',
                    url: 'Observation'
                }
            });
        }

        if (!bundel.entry.length) continue;
        console.log(JSON.stringify(bundel,null,2))

        const batchResponse = await fetchSatusehatBatch('POST', bundel);

        const issues = batchResponse?.issue || batchResponse?.response?.issue;
        if (!batchResponse || batchResponse.total === 0 || !Array.isArray(batchResponse.entry)) {
            console.error(`Gagal kirim bundle untuk ${noorderLabel}:`, JSON.stringify(issues || batchResponse, null, 2));
            if (issues?.[0]?.code === 'duplicate') {
                console.warn(issues[0].details?.text);
            }
            continue;
        }

        console.log(`Berhasil kirim ObservationLAB (${bundel.entry.length} item) untuk ${noorderLabel}`);

        const docsToInsert = [];
        for (let i = 0; i < bundel.entry.length; i++) {
            const resEntry = batchResponse.entry[i]?.response;
            if (resEntry?.resourceID) {
                const rawResource = bundel.entry[i].resource;
                const plainDoc = typeof rawResource.toObject === 'function'
                    ? rawResource.toObject()
                    : { ...rawResource };
                delete plainDoc._id;
                plainDoc.id = resEntry.resourceID;
                docsToInsert.push(plainDoc);
            }
        }

        if (docsToInsert.length > 0) {
            await Observation.insertMany(docsToInsert);
            totalBundel++;
        }
    }

    console.log(`Bundel Specimen Terkirim ${totalBundel} dari ${findPermintaanLab.length}`);
}

async function kirimDiagnosticReportLab(date) {
    const dataKesan = await saran_kesan_lab.findAll({
        where: {
            tgl_periksa: date,
            // jam: { [Op.ne]: '0000-00-00' }
        },
        include: [
            {
                model: permintaan_lab,
                as: 'permintaan_lab',
                required: false, // false = LEFT JOIN, true = INNER JOIN
                on: {
                    no_rawat: Sequelize.where(
                        Sequelize.col('saran_kesan_lab.no_rawat'),
                        '=',
                        Sequelize.col('permintaan_lab.no_rawat')
                    ),
                    tgl: Sequelize.where(
                        Sequelize.col('saran_kesan_lab.tgl_periksa'),
                        '=',
                        Sequelize.col('permintaan_lab.tgl_hasil')
                    ),
                    jam: Sequelize.where(
                        Sequelize.col('saran_kesan_lab.jam'),
                        '=',
                        Sequelize.col('permintaan_lab.jam_hasil')
                    )
                }
            }
        ]
    });
    // console.log(JSON.stringify(dataKesan,null,2))
    const bundel = {
        resourceType: "Bundle",
        type: "transaction",
        entry: []
    };
    for (let x of dataKesan){
        console.log(x)
        let isExist = await DiagnosticReport.findOne(
            { "identifier.value": `${x.permintaan_lab.noorder}` },
            "id"   
        )
        if (isExist){
            continue
        }
        let findHasil = await Observation.find(
            { "identifier.value": RegExp(`^${x.permintaan_lab.noorder}`) }
        )
        console.log(x.permintaan_lab.noorder)
        console.log(JSON.stringify(findHasil,null,2))
        let findPermintaan = await ServiceRequest.find(
            { "identifier.value": RegExp(`^${x.permintaan_lab.noorder}`) }
        )
        let findSpesiment = await Specimen.find(
            { "identifier.value": RegExp(`^${x.permintaan_lab.noorder}`) }
        )
        let dataKesan = {
            reportIdNominal: x.permintaan_lab.noorder,
            coding: findHasil.map((item) => item.code.coding[0]),
            patientId: findHasil[0].subject,
            encounterId: findHasil[0].encounter,
            effectiveDateTime: `${x.tgl_periksa}T${x.jam}+07:00`,
            practitionerId: findHasil[0].performer,
            coding: findHasil.map((item) => item.code.coding[0]),
            observationIds: findHasil.map((item) => item.id),
            specimenId: findSpesiment.map((item) => item.id),
            serviceRequestId: findPermintaan.map((item) => item.id),
            conclusion: `kesan: ${x.kesan} | saran: ${x.saran}`
        }
       let dataDiagnosticReportLab = new DiagnosticReportLab(dataKesan)
        bundel.entry.push({
            fullUrl: `urn:uuid:${crypto.randomUUID()}`,
            resource: dataDiagnosticReportLab,
            request: {
                method: "POST",
                url: "DiagnosticReport"
            }
        });
        console.log(JSON.stringify(bundel,null,2))
       
    }
    const batchResponse = await fetchSatusehatBatch("POST", bundel);

    // Tangani error / OperationOutcome dari SATUSEHAT tanpa menghentikan loop utama
    const issues = batchResponse?.issue || batchResponse?.response?.issue;
    if (!batchResponse || batchResponse.total === 0 || !Array.isArray(batchResponse.entry)) {
        console.error(`Gagal kirim bundle untuk ${x.noorder}:`, JSON.stringify(issues || batchResponse, null, 2));
        if (issues?.[0]?.code === "duplicate") {
            console.warn(issues[0].details?.text);
        }
    }

    console.log(`Berhasil kirim DiagnosticReport (${bundel.entry.length} item)`);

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
        await DiagnosticReport.insertMany(docsToInsert);
        // totalBundel++
    }

}



module.exports = {
    kirimServiceRequestLab,
    kirimSpecimenLab,
    kirimDiagnosticReportLab
}