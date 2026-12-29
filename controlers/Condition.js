const { EncounterDiagnosis } = require('../template/Condition');
const Encounter = require("../modelsMongoose/Encounter");
const Condition = require("../modelsMongoose/Condition");
const Icd10 = require("../modelsMongoose/Icd10");
const { diagnosa_pasien, penyakit } = require("../models");
const { fetchSatusehat, fetchSatusehatPatch, fetchSatusehatBatch } = require("../helpersfetch/satusehat");
const { Op } = require("sequelize");
async function kirimICD10Old(date) {
    let dateFormatted = date.split("-").join("/").replace(/-/g, "/");
    console.log("Processing Kirim ICD 10 Date/No Rawat:", dateFormatted);
    const encounters = await Encounter.find({
        'identifier.value': { $regex: new RegExp(`^${dateFormatted}`) },
        'diagnosis': { '$exists': false }
    }, 'identifier subject id class');
    console.log("Total Encounter:", encounters.length);
    for (let x of encounters) {
        let status = ""
        if (x.class.code === "IMP") {
            status = "Ranap"
        } else {
            status = "Ralan"
        }
        let dataCondition = await diagnosa_pasien.findAll({
            where: {
                no_rawat: x.identifier[0].value,
                status: status
            },
            order: [
                ['prioritas', 'ASC']
            ],
            attributes: ['no_rawat', 'kd_penyakit', 'status', 'prioritas', 'status_penyakit'],
            include: [{
                model: penyakit,
                as: 'penyakit',
                attributes: ['kd_penyakit', 'nm_penyakit','im']
            }]
        })
        if (dataCondition.length == 0) {
            console.log('dataCondition')
            // console.log(dataCondition)

        }
        let bundel = {
            "resourceType": "Bundle",
            "type": "transaction",
            "entry": []
        }
        for (let y of dataCondition) {
            let findisExist = await fetchSatusehat("GET", `/Condition?encounter=${x.id}&code=${y.dataValues.kd_penyakit}`)
            if (findisExist.total > 0) {
                let diagnosa_pasien = []
                diagnosa_pasien.push({
                    "condition": {
                        "display": findisExist.entry[0].resource.code.coding[0].display,
                        "reference": "Condition/" + findisExist.entry[0].resource.id
                    },
                    "use": {
                        "coding": [
                            {
                                "code": "DD",
                                "display": "Discharge diagnosis",
                                "system": "http://terminology.hl7.org/CodeSystem/diagnosis-role"
                            }
                        ]
                    }
                })
                let addDiagnosis = [
                    {
                        "op": "add",
                        "path": "/diagnosis",
                        "value": diagnosa_pasien
                    }
                ]
                let updateEncounter = await fetchSatusehatPatch("PATCH", `Encounter/${x.id}`, addDiagnosis);
                await Encounter.updateOne({ id: x.id }, { diagnosis: updateEncounter.diagnosis, meta: updateEncounter.meta })
                let finddataCondition = await Condition.findOne({
                    'id': findisExist.entry[0].resource.id
                })
                if (!finddataCondition) {
                    let dataExist = await Condition.create(findisExist.entry[0].resource);
                }
                continue
            }
            let findCekICD10 = await Icd10.find({
                CODE: y.dataValues.kd_penyakit
            })
            if (findCekICD10.length == 0) {
                continue
            }
            const diagnosisData = new EncounterDiagnosis({
                icdCode: findCekICD10[0].CODE,
                icdDisplay: findCekICD10[0].DISPLAY,
                patientId: x.subject.reference.split("/")[1],
                patientName: x.subject.display,
                encounterId: x.id,
                encounterDisplay: x.identifier[0].value,
            });
            bundel.entry.push({
                "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                "resource": diagnosisData,
                "request": {
                    "method": "POST",
                    "url": `Condition`
                }
            });
        }
        if (bundel.entry.length > 0) {
            console.log(JSON.stringify(bundel, null, 2));
            let kirimBundle = await fetchSatusehatBatch("POST", bundel).catch((err) => {
                console.log(JSON.stringify(err, null, 2));
                return
            });
            if (kirimBundle.total == 0) {
                console.log("Error Kirim ICD 10 Date/No Rawat:", x.identifier[0].value);
                console.log(JSON.stringify(kirimBundle.response.issue, null, 2));
                if (kirimBundle.response.issue[0].code == "duplicate") {
                    console.log(JSON.stringify(bundel, null, 2));
                    console.log(kirimBundle.response.issue[0].details.text);
                    return
                } else {
                    continue
                }
            }
            let diagnosa_pasien = []
            for (let i = 0; i < bundel.entry.length; i++) {
                let data = bundel.entry[i].resource;
                data.id = kirimBundle.entry[i].response.resourceID;
                let x = await Condition.create(data).catch(err => console.log(err));
                diagnosa_pasien.push({
                    "condition": {
                        "display": data.code.coding[0].display,
                        "reference": "Condition/" + kirimBundle.entry[i].response.resourceID
                    },
                    "use": {
                        "coding": [
                            {
                                "code": "DD",
                                "display": "Discharge diagnosis",
                                "system": "http://terminology.hl7.org/CodeSystem/diagnosis-role"
                            }
                        ]
                    }
                })
            }
            let addDiagnosis = [
                {
                    "op": "add",
                    "path": "/diagnosis",
                    "value": diagnosa_pasien
                }
            ]
            let updateEncounter = await fetchSatusehatPatch("PATCH", `Encounter/${x.id}`, addDiagnosis);
            await Encounter.updateOne({ id: x.id }, { diagnosis: updateEncounter.diagnosis, meta: updateEncounter.meta })
            console.log("Finish Kirim ICD 10 Date/No Rawat:", x.identifier[0].value);
        }


    }
    console.log("Selesai Kirim ICD 10 " + date);
    return
}
async function runWithConcurrency(items, limit, worker) {
    const results = [];
    for (let i = 0; i < items.length; i += limit) {
        const chunk = items.slice(i, i + limit);
        const chunkResults = await Promise.all(chunk.map(worker));
        results.push(...chunkResults);
    }
    return results;
}
function buildDiagnosisEntry(conditionId, display) {
    return {
        condition: {
            display,
            reference: `Condition/${conditionId}`
        },
        use: {
            coding: [
                {
                    code: "DD",
                    display: "Discharge diagnosis",
                    system: "http://terminology.hl7.org/CodeSystem/diagnosis-role"
                }
            ]
        }
    };
}

async function kirimICD10(date) {
    const dateFormatted = date.replace(/-/g, "/");
    console.log("Processing Kirim ICD 10 Date/No Rawat:", dateFormatted);

    // 1. Ambil SEMUA Encounter pada tanggal tersebut (hapus filter diagnosis $exists: false)
    // Sertakan field 'diagnosis' agar bisa membandingkan apakah ada diagnosa tambahan
    const encounters = await Encounter.find(
        {
            'identifier.value': { $regex: new RegExp(`^${dateFormatted}`) }
        },
        'identifier subject id class diagnosis'
    ).lean();

    if (encounters.length === 0) {
        console.log("Total Encounter: 0");
        return;
    }

    const noRawatList = [...new Set(encounters.map(e => e.identifier?.[0]?.value).filter(Boolean))];
    const encounterIds = encounters.map(e => e.id);

    // 2. Batch query Sequelize: semua diagnosa_pasien sekaligus
    const allDiagnosa = await diagnosa_pasien.findAll({
        where: {
            no_rawat: { [Op.in]: noRawatList }
        },
        order: [['prioritas', 'ASC']],
        attributes: ['no_rawat', 'kd_penyakit', 'status', 'prioritas', 'status_penyakit'],
        include: [
            {
                model: penyakit,
                as: 'penyakit',
                attributes: ['kd_penyakit', 'nm_penyakit', 'im']
            }
        ],
        raw: true
    });

    const diagnosaMap = new Map();
    const allIcdCodes = new Set();

    for (const d of allDiagnosa) {
        const key = `${d.no_rawat}|${d.status}`;
        if (!diagnosaMap.has(key)) diagnosaMap.set(key, []);
        diagnosaMap.get(key).push(d);
        if (d.kd_penyakit) allIcdCodes.add(d.kd_penyakit);
    }

    // 3. Batch query MongoDB: master ICD-10
    const icdDocs = await Icd10.find({ CODE: { $in: [...allIcdCodes] } }).lean();
    const icdMap = new Map(icdDocs.map(doc => [doc.CODE, doc]));

    // 4. Batch query MongoDB: Condition lokal yang sudah tersimpan
    const localConditions = await Condition.find(
        { 'encounter.reference': { $in: encounterIds.map(id => `Encounter/${id}`) } },
        'id code encounter'
    ).lean();

    const localConditionMap = new Map(); // key: `${encId}|${code}` -> cond
    for (const cond of localConditions) {
        const encId = cond.encounter?.reference?.split('/')[1];
        const code = cond.code?.coding?.[0]?.code;
        if (encId && code) {
            localConditionMap.set(`${encId}|${code}`, cond);
        }
    }

    // 5. Klasifikasi awal: mana yang sudah lengkap vs belum lengkap (untuk log di awal)
    const pendingEncounters = [];
    let countSudahLengkap = 0;
    let countTanpaDiagnosa = 0;

    for (const enc of encounters) {
        const noRawat = enc.identifier?.[0]?.value;
        const status = enc.class?.code === "IMP" ? "Ranap" : "Ralan";
        const dataCondition = diagnosaMap.get(`${noRawat}|${status}`) || [];

        if (dataCondition.length === 0) {
            countTanpaDiagnosa++;
            continue;
        }

        // Ambil daftar reference Condition yang sudah nempel di Encounter
        const existingRefs = new Set(
            (enc.diagnosis || [])
                .map(d => d?.condition?.reference)
                .filter(Boolean)
        );

        // Cek apakah SEMUA diagnosa SIMRS (yang valid di master ICD-10) sudah ada di Encounter
        const hasUnsynced = dataCondition.some(diag => {
            const code = diag.kd_penyakit;
            if (!icdMap.has(code)) return false; // skip jika tidak ada di master ICD-10
            const localCond = localConditionMap.get(`${enc.id}|${code}`);
            if (!localCond) return true; // Condition belum pernah dikirim sama sekali
            return !existingRefs.has(`Condition/${localCond.id}`); // Condition ada, tapi belum nempel di Encounter
        });

        if (!hasUnsynced) {
            countSudahLengkap++;
        } else {
            pendingEncounters.push({ enc, noRawat, status, dataCondition });
        }
    }

    console.log(
        `Ringkasan Awal [${dateFormatted}] -> Total: ${encounters.length} | Sudah Lengkap: ${countSudahLengkap} | Belum/Ada Tambahan: ${pendingEncounters.length} | Tanpa Diagnosa SIMRS: ${countTanpaDiagnosa}`
    );

    if (pendingEncounters.length === 0) {
        console.log("Semua Encounter sudah sinkron. Selesai Kirim ICD 10 " + date);
        return;
    }

    // Counter hasil eksekusi
    let countBerhasil = 0;
    let countGagal = 0;
    let countDiSkip = 0;

    const conditionBulkOps = [];
    const encounterBulkOps = [];
    const CONCURRENCY_LIMIT = 5;

    // 6. Proses hanya Encounter yang belum lengkap atau memiliki diagnosa tambahan
    await runWithConcurrency(pendingEncounters, CONCURRENCY_LIMIT, async ({ enc, noRawat, dataCondition }) => {
        // Ambil Condition existing di SATUSEHAT untuk Encounter ini (cegah duplikat remote)
        const remoteConditionMap = new Map();
        try {
            const remoteRes = await fetchSatusehat("GET", `/Condition?encounter=${enc.id}`);
            if (remoteRes?.total > 0 && Array.isArray(remoteRes.entry)) {
                for (const item of remoteRes.entry) {
                    const res = item.resource;
                    const code = res?.code?.coding?.[0]?.code;
                    if (code) remoteConditionMap.set(code, res);
                }
            }
        } catch (err) {
            countGagal++;
            console.error(`Gagal GET Condition SATUSEHAT untuk Encounter ${enc.id}:`, err);
            return;
        }

        // Pertahankan diagnosa yang sudah ada di Encounter sebelumnya
        const existingDiagnosis = Array.isArray(enc.diagnosis) ? [...enc.diagnosis] : [];
        const existingRefs = new Set(existingDiagnosis.map(d => d?.condition?.reference).filter(Boolean));
        const newDiagnosisEntries = [];

        const bundel = {
            resourceType: "Bundle",
            type: "transaction",
            entry: []
        };

        for (const diag of dataCondition) {
            const code = diag.kd_penyakit;
            const cacheKey = `${enc.id}|${code}`;

            // Cek 1: Sudah ada di MongoDB lokal
            const localCond = localConditionMap.get(cacheKey);
            if (localCond) {
                const ref = `Condition/${localCond.id}`;
                if (!existingRefs.has(ref)) {
                    newDiagnosisEntries.push(
                        buildDiagnosisEntry(localCond.id, localCond.code.coding[0].display)
                    );
                    existingRefs.add(ref);
                }
                continue;
            }

            // Cek 2: Sudah ada di SATUSEHAT (remote)
            const remoteCond = remoteConditionMap.get(code);
            if (remoteCond) {
                const ref = `Condition/${remoteCond.id}`;
                if (!existingRefs.has(ref)) {
                    newDiagnosisEntries.push(
                        buildDiagnosisEntry(remoteCond.id, remoteCond.code.coding[0].display)
                    );
                    existingRefs.add(ref);
                }
                conditionBulkOps.push({
                    updateOne: {
                        filter: { id: remoteCond.id },
                        update: { $setOnInsert: remoteCond },
                        upsert: true
                    }
                });
                continue;
            }

            // Cek 3: Validasi master ICD-10
            const icdRef = icdMap.get(code);
            if (!icdRef) continue;

            const diagnosisData = new EncounterDiagnosis({
                icdCode: icdRef.CODE,
                icdDisplay: icdRef.DISPLAY,
                patientId: enc.subject.reference.split("/")[1],
                patientName: enc.subject.display,
                encounterId: enc.id,
                encounterDisplay: noRawat
            });

            bundel.entry.push({
                fullUrl: `urn:uuid:${crypto.randomUUID()}`,
                resource: diagnosisData,
                request: {
                    method: "POST",
                    url: "Condition"
                }
            });
        }

        // Kirim bundle jika ada Condition baru yang belum pernah ada di lokal/remote
        if (bundel.entry.length > 0) {
            let kirimBundle;
            try {
                kirimBundle = await fetchSatusehatBatch("POST", bundel);
            } catch (err) {
                countGagal++;
                console.error(`Error POST Bundle ${noRawat}:`, JSON.stringify(err, null, 2));
                return;
            }

            if (!kirimBundle || kirimBundle.total === 0) {
                countGagal++;
                console.error(`Error Kirim ICD 10 Date/No Rawat: ${noRawat}`);
                console.error(JSON.stringify(kirimBundle?.response?.issue, null, 2));
                return;
            }

            for (let i = 0; i < bundel.entry.length; i++) {
                const resource = bundel.entry[i].resource;
                const resourceId = kirimBundle.entry[i]?.response?.resourceID;
                if (!resourceId) continue;

                resource.id = resourceId;
                conditionBulkOps.push({
                    updateOne: {
                        filter: { id: resourceId },
                        update: { $setOnInsert: resource },
                        upsert: true
                    }
                });

                const ref = `Condition/${resourceId}`;
                if (!existingRefs.has(ref)) {
                    newDiagnosisEntries.push(
                        buildDiagnosisEntry(resourceId, resource.code.coding[0].display)
                    );
                    existingRefs.add(ref);
                }
            }
        }

        // Jika tidak ada diagnosa baru untuk ditambahkan ke Encounter
        if (newDiagnosisEntries.length === 0) {
            countDiSkip++;
            return;
        }

        // Gabungkan diagnosa lama + diagnosa baru
        const mergedDiagnosis = [...existingDiagnosis, ...newDiagnosisEntries];
        const patchOp = existingDiagnosis.length > 0 ? "replace" : "add";

        try {
            const patchPayload = [
                {
                    op: patchOp,
                    path: "/diagnosis",
                    value: mergedDiagnosis
                }
            ];
            const updateEncounter = await fetchSatusehatPatch(
                "PATCH",
                `Encounter/${enc.id}`,
                patchPayload
            );

            encounterBulkOps.push({
                updateOne: {
                    filter: { id: enc.id },
                    update: {
                        $set: {
                            diagnosis: updateEncounter.diagnosis,
                            meta: updateEncounter.meta
                        }
                    }
                }
            });

            countBerhasil++;
            console.log(
                `[${patchOp.toUpperCase()}] Finish Kirim ICD 10 ${noRawat} (+${newDiagnosisEntries.length} diagnosa, total: ${mergedDiagnosis.length})`
            );
        } catch (err) {
            countGagal++;
            console.error(`Gagal PATCH Encounter ${enc.id}:`, err);
        }
    });

    // 7. Eksekusi bulkWrite ke MongoDB sekaligus
    if (conditionBulkOps.length > 0) {
        await Condition.bulkWrite(conditionBulkOps, { ordered: false });
    }
    if (encounterBulkOps.length > 0) {
        await Encounter.bulkWrite(encounterBulkOps, { ordered: false });
    }

    const totalBelumSetelahRun = pendingEncounters.length - countBerhasil - countDiSkip;
    console.log(
        `Ringkasan Akhir [${dateFormatted}] -> Sudah Lengkap (Total): ${countSudahLengkap + countBerhasil + countDiSkip} | Berhasil Diproses Baru: ${countBerhasil} | Gagal/Belum: ${totalBelumSetelahRun} | Tanpa Diagnosa SIMRS: ${countTanpaDiagnosa}`
    );
    console.log("Selesai Kirim ICD 10 " + date);
}
module.exports = {
    kirimICD10
}