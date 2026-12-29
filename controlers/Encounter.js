const mongoose = require('mongoose');
const crypto = require('crypto');
const Encounter = require("../modelsMongoose/Encounter");
const Location = require("../modelsMongoose/Location");
const { bangsal, poliklinik, reg_periksa, kamar_inap, kamar, pasien, kelurahan, kecamatan, kabupaten, propinsi, pegawai, referensi_mobilejkn_bpjs_taskid, diagnosa_pasien, penyakit } = require("../models");
const { Op } = require("sequelize");
const { fetchSatusehat, fetchSatusehatPatch, fetchSatusehatBatch } = require("../helpersfetch/satusehat");
const { getPractitioner , getPatient } = require("./identitas");
const { chunkArray } = require('../helpers')

async function kirimEncounter(date) {
    let dateFormatted = date.split("-").join("/").replace(/-/g, "/");
    console.log('Prosess Encounter ', dateFormatted);
    let notIn = await blukEncounter(dateFormatted);
    let dataReg = await reg_periksa.findAll({
        where: {
            tgl_registrasi: date,
            no_rawat: {
                [Op.notIn]: notIn
            },
            stts: {
                [Op.not]: 'batal'
            }
        },
        attributes: ['no_rawat', 'no_rkm_medis', 'kd_dokter', 'kd_poli', 'status_lanjut', 'tgl_registrasi', 'jam_reg'],
        include: [{
            model: pasien,
            as: 'pasien',
            attributes: ['no_ktp', 'nm_pasien']
        },
        {
            model: pegawai,
            as: 'pegawai',
            attributes: ['nama', 'no_ktp'],
        }
        ],
    })
    let bundel = {
        "resourceType": "Bundle",
        "type": "transaction",
        "entry": []
    }
    let pasienNotExist = 0;
    for (let x of dataReg) {

        let ihsPasen = await getPatient(x.pasien.no_ktp, 'id name')
        if (!ihsPasen) {
            pasienNotExist++
            console.log("pasien tidak ada", pasienNotExist, x.no_rawat, x.pasien.no_ktp)
            continue
        }

        // let dataEncounter = await getEncounter(ihsPasen.id, x.no_rawat)
        // if (dataEncounter) {
        //     console.log(dataEncounter)
        //     console.log("encounter sudah ada")
        //     continue
        // }

        let ihsPetugas = await getPractitioner(x.pegawai.no_ktp, 'id name')
        if (!ihsPetugas) {
            console.log(x.pegawai)
            console.log("petugas tidak ada")
            return
            // continue
        }
        let datetime = new Date(x.dataValues.tgl_registrasi + "T" + x.dataValues.jam_reg + ".000Z").toISOString();
        let findLocation = await Location.findOne({
            'identifier.value': x.dataValues.kd_poli
        }, 'name id')
        if (!findLocation) {
            console.log(x.dataValues.kd_poli);
            console.log("location tidak ada")
            continue
        }
        let newEncounter = {
            "resourceType": "Encounter",
            "status": "arrived",
            "class": {
                "system": "http://terminology.hl7.org/CodeSystem/v3-ActCode",
                "code": "AMB",
                "display": "ambulatory"
            },
            "subject": {
                "reference": "Patient/" + ihsPasen.id,
                "display": x.pasien.nm_pasien
            },
            "participant": [
                {
                    "type": [
                        {
                            "coding": [
                                {
                                    "system": "http://terminology.hl7.org/CodeSystem/v3-ParticipationType",
                                    "code": "ATND",
                                    "display": "attender"
                                }
                            ]
                        }
                    ],
                    "individual": {
                        "reference": "Practitioner/" + ihsPetugas.id,
                        "display": ihsPetugas.name[0].text
                    }
                }
            ],
            "period": {
                "start": datetime,
                "end": datetime
            },
            "location": [
                {
                    "location": {
                        "reference": "Location/" + findLocation.id,
                        "display": findLocation.name
                    }
                }
            ],
            "statusHistory": [
                {
                    "status": "arrived",
                    "period": {
                        "start": datetime,
                        "end": datetime
                    }
                }
            ],
            "serviceProvider": {
                "reference": "Organization/" + process.env.Organization_id_SATUSEHAT
            },
            "identifier": [
                {
                    "system": "http://sys-ids.kemkes.go.id/encounter/" + process.env.Organization_id_SATUSEHAT,
                    "value": x.dataValues.no_rawat
                }
            ]
        }
        if (x.dataValues.kd_poli == 'IGDK') {
            newEncounter.class.code = "EMER"
            newEncounter.class.display = "emergency"
        }
        if (x.dataValues.status_lanjut == 'Ranap') {
            newEncounter.class.code = "IMP"
            newEncounter.class.display = "inpatient encounter"
        }
        const encounterEntry = {
            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
            "resource": newEncounter,
            "request": {
                "method": "POST",
                "url": "Encounter"
            }
        };
        bundel.entry.push(encounterEntry);
        console.log("data yang akan dikirim :", bundel.entry.length, "dari total data:", dataReg.length);
    }
    console.log('total Encounter:', bundel.entry.length);
    if (bundel.entry.length > 0) {
        // Pecah entry menjadi kelipatan 200
        const entryChunks = chunkArray(bundel.entry, 200);

        for (let index = 0; index < entryChunks.length; index++) {
            const currentChunk = entryChunks[index];

            // Buat payload baru untuk setiap chunk
            const batchPayload = {
                "resourceType": "Bundle",
                "type": "transaction",
                "entry": currentChunk
            };

            console.log(`Mengirim batch ${index + 1} dari ${entryChunks.length} (${currentChunk.length} entries)...`);

            let kirimBundle = await fetchSatusehatBatch("POST", batchPayload).catch((err) => {
                console.error(`Error pada batch ${index + 1}:`, JSON.stringify(err, null, 2));
                return null;
            });

            // Gunakan 'continue' agar jika 1 batch gagal/network error, batch berikutnya tetap berjalan
            if (!kirimBundle) continue;

            console.log(`Batch ${index + 1} berhasil terkirim:`, kirimBundle.total);

            if (kirimBundle.total == 0) {
                console.log(JSON.stringify(kirimBundle, null, 2));
                console.log(JSON.stringify(currentChunk, null, 2));

                if (kirimBundle.issue === "duplicate") {
                    for (let y of currentChunk) {
                        let subject = y.resource.subject.reference.replace('Patient/', '');
                        console.log(subject, y.resource.identifier[0].value);
                        await getEncounter(subject, y.resource.identifier[0].value);
                    }
                }
                // Tidak perlu 'return' agar loop tetap lanjut ke batch berikutnya
            } else {
                for (let i = 0; i < currentChunk.length; i++) {
                    let data = currentChunk[i].resource;
                    data.id = kirimBundle.entry[i]?.response?.resourceID; // Optional chaining untuk safety

                    if (data.id) {
                        await Encounter.create(data).catch(err => console.error('DB Insert Error:', err));
                    }
                }
            }
        }
    }
    console.log("selesai", "pasien tidak ada", pasienNotExist, "data yang akan dikirim :", bundel.entry.length, "dari total data:", dataReg.length);

    return
    // mongoose.disconnect();
}

async function getEncounter(subject, identifier, attributes) {
    let isexist = await Encounter.findOne({
        'identifier.value': identifier,
        'subject.reference': `Patient/${subject}`,
    }, attributes)
    if (isexist) {
        return isexist
    }
    let cariEncounter = await fetchSatusehat("GET", `/Encounter?subject=${subject}&identifier=${identifier}`)
    if (cariEncounter.total > 0) {
        let dataEncounter = await Encounter.create(cariEncounter.entry[0].resource);
        console.log(dataEncounter)
        return dataEncounter
    }
    return false
}
async function blukEncounter(noRawat) {
    let isexist = await Encounter.find({
        'identifier.value': { $regex: noRawat, $options: 'i' }
    }, 'identifier')
    if (isexist) {
        let dataEncounter = isexist.map(encounter => encounter.identifier.map(identifier => identifier.value).reduce((acc, cur) => acc.concat(cur),));
        return dataEncounter
    }
    return [];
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

const TASK_ID_TO_STATUS = {
    '1': 'arrived',
    '2': 'arrived',
    '3': 'arrived',
    '4': 'in-progress',
    '5': 'finished',
    '6': 'finished',
    '7': 'finished'
};

async function updateEncounter(date) {
    const dateFormatted = date.replace(/-/g, "/");
    console.log("Processing Update Encounter Rawat Jalan:", dateFormatted);

    // 1. Ambil semua Encounter AMB yang belum finished (1 query)
    const dataEncounter = await Encounter.find(
        {
            'identifier.value': { $regex: new RegExp(`^${dateFormatted}`, 'i') },
            status: { $ne: 'finished' },
            'class.code': 'AMB'
        },
        '_id id identifier status period statusHistory'
    ).lean();

    if (dataEncounter.length === 0) {
        console.log("Total Encounter: 0");
        return;
    }

    const noRawatList = [...new Set(dataEncounter.map(e => e.identifier?.[0]?.value).filter(Boolean))];

    // 2. Batch query Sequelize: semua taskid Mobile JKN sekaligus (1 query)
    const allTasks = await referensi_mobilejkn_bpjs_taskid.findAll({
        where: {
            no_rawat: { [Op.in]: noRawatList }
        },
        attributes: ['no_rawat', 'taskid', 'waktu'],
        order: [['waktu', 'ASC']],
        raw: true
    });

    // Grouping task records berdasarkan no_rawat
    const taskMap = new Map();
    for (const row of allTasks) {
        if (!taskMap.has(row.no_rawat)) taskMap.set(row.no_rawat, []);
        taskMap.get(row.no_rawat).push(row);
    }

    // 3. Klasifikasi awal: siap update vs data taskid belum cukup
    const pendingEncounters = [];
    let countTaskKurang = 0;

    for (const encounter of dataEncounter) {
        const noRawat = encounter.identifier?.[0]?.value;
        const taskRecords = taskMap.get(noRawat) || [];

        if (taskRecords.length < 2) {
            countTaskKurang++;
            continue;
        }
        pendingEncounters.push({ encounter, noRawat, taskRecords });
    }

    console.log(
        `Ringkasan Awal [${dateFormatted}] -> Total Belum Finished: ${dataEncounter.length} | Siap Update: ${pendingEncounters.length} | Task Kurang (<2): ${countTaskKurang}`
    );

    if (pendingEncounters.length === 0) {
        console.log("Selesai Update Encounter Rawat Jalan " + date);
        return;
    }

    let countBerhasil = 0;
    let countGagal = 0;
    const encounterBulkOps = [];
    const CONCURRENCY_LIMIT = 5;

    // 4. PATCH Encounter ke SATUSEHAT dengan controlled concurrency
    await runWithConcurrency(pendingEncounters, CONCURRENCY_LIMIT, async ({ encounter, noRawat, taskRecords }) => {
        const waktuStart = taskRecords[0].waktu;
        const waktuEnd = taskRecords[taskRecords.length - 1].waktu;

        const statusHistory = [];
        for (let i = 0; i < taskRecords.length - 1; i++) {
            const status = TASK_ID_TO_STATUS[String(taskRecords[i].taskid)] || 'arrived';
            statusHistory.push({
                period: {
                    start: taskRecords[i].waktu, // Perbaikan: pakai waktu task saat ini, bukan selalu waktuStart
                    end: taskRecords[i + 1].waktu
                },
                status
            });
        }

        statusHistory.push({
            period: {
                start: waktuEnd,
                end: waktuEnd
            },
            status: 'finished'
        });

        const period = {
            start: waktuStart,
            end: waktuEnd
        };

        const patchData = [
            {
                op: "replace",
                path: "/status",
                value: "finished"
            },
            {
                op: "replace",
                path: "/statusHistory",
                value: statusHistory
            },
            {
                op: "replace",
                path: "/period",
                value: period
            }
        ];

        try {
            const updatePatch = await fetchSatusehatPatch(
                "PATCH",
                `Encounter/${encounter.id}`,
                patchData
            );

            if (!updatePatch || updatePatch.total === 0) {
                countGagal++;
                console.log(`Failed to update encounter for ${noRawat}`);
                return;
            }

            encounterBulkOps.push({
                updateOne: {
                    filter: { _id: encounter._id },
                    update: {
                        $set: {
                            status: 'finished',
                            period,
                            statusHistory
                        }
                    }
                }
            });

            countBerhasil++;
            console.log(`Updated encounter ${noRawat}`);
        } catch (err) {
            countGagal++;
            console.error(`Error updating encounter ${noRawat}: ${err.message}`);
        }
    });

    // 5. Simpan semua perubahan ke MongoDB sekaligus (1 round-trip)
    if (encounterBulkOps.length > 0) {
        await Encounter.bulkWrite(encounterBulkOps, { ordered: false });
    }

    console.log(
        `Ringkasan Akhir [${dateFormatted}] -> Berhasil: ${countBerhasil} | Gagal/Belum: ${countGagal} | Task Kurang (<2): ${countTaskKurang}`
    );
    console.log("Selesai Update Encounter Rawat Jalan " + date);
}
function toIsoWib(tgl, jam) {
    if (!tgl || !jam || tgl === '0000-00-00') return null;
    const iso = `${tgl}T${jam}+07:00`;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : iso;
}

async function updateEncounterRanap(date) {
    const dateFormatted = date.replace(/-/g, "/");
    console.log("Processing Update Encounter Rawat Inap:", dateFormatted);

    // 1. Ambil semua Encounter IMP yang belum finished (1 query)
    const dataEncounter = await Encounter.find(
        {
            'identifier.value': { $regex: new RegExp(`^${dateFormatted}`, 'i') },
            status: { $ne: 'finished' },
            'class.code': 'IMP'
        },
        '_id id identifier status period statusHistory location'
    ).lean();

    if (dataEncounter.length === 0) {
        console.log("Total Encounter: 0");
        return;
    }

    const noRawatList = [...new Set(dataEncounter.map(e => e.identifier?.[0]?.value).filter(Boolean))];

    // 2. Batch query Sequelize: semua kamar_inap sekaligus (1 query)
    const allKamarInap = await kamar_inap.findAll({
        where: {
            no_rawat: { [Op.in]: noRawatList },
            stts_pulang: { [Op.notIn]: ['-', 'Pindah Kamar'] }
        },
        attributes: ['no_rawat', 'tgl_masuk', 'jam_masuk', 'tgl_keluar', 'jam_keluar', 'kd_kamar'],
        include: [
            {
                model: kamar,
                as: 'kode_kamar',
                attributes: ['kd_kamar', 'kd_bangsal']
            }
        ],
        raw: true
    });

    // Ambil 1 record kamar_inap per no_rawat (perilaku sama dengan findOne)
    const kamarMap = new Map();
    const kodeKamarSet = new Set();

    for (const row of allKamarInap) {
        if (!kamarMap.has(row.no_rawat)) {
            kamarMap.set(row.no_rawat, row);
        }
        if (row.kd_kamar) {
            kodeKamarSet.add(row.kd_kamar);
        }
    }

    // 3. Batch query MongoDB: semua Location yang dibutuhkan sekaligus (1 query)
    const locationDocs = kodeKamarSet.size > 0
        ? await Location.find(
            { 'identifier.value': { $in: [...kodeKamarSet] } },
            'id description identifier'
        ).lean()
        : [];

    const locationMap = new Map();
    for (const loc of locationDocs) {
        for (const ident of (loc.identifier || [])) {
            if (ident?.value && !locationMap.has(ident.value)) {
                locationMap.set(ident.value, loc);
            }
        }
    }

    // 4. Klasifikasi awal: siap update vs belum ada data kamar_inap
    const pendingEncounters = [];
    let countTanpaKamar = 0;

    for (const encounter of dataEncounter) {
        const noRawat = encounter.identifier?.[0]?.value;
        const kamarData = kamarMap.get(noRawat);

        if (!kamarData) {
            countTanpaKamar++;
            continue;
        }
        pendingEncounters.push({ encounter, noRawat, kamarData });
    }

    console.log(
        `Ringkasan Awal [${dateFormatted}] -> Total Belum Finished: ${dataEncounter.length} | Siap Update: ${pendingEncounters.length} | Tanpa Data Kamar Inap: ${countTanpaKamar}`
    );

    if (pendingEncounters.length === 0) {
        console.log("Selesai Update Encounter Rawat Inap " + date);
        return;
    }

    let countBerhasil = 0;
    let countGagal = 0;
    const encounterBulkOps = [];
    const CONCURRENCY_LIMIT = 5;

    // 5. PATCH Encounter ke SATUSEHAT dengan controlled concurrency
    await runWithConcurrency(pendingEncounters, CONCURRENCY_LIMIT, async ({ encounter, noRawat, kamarData }) => {
        const startDateTime = toIsoWib(kamarData.tgl_masuk, kamarData.jam_masuk);
        if (!startDateTime) {
            countGagal++;
            console.error(`Tanggal masuk tidak valid untuk ${noRawat}: ${kamarData.tgl_masuk} ${kamarData.jam_masuk}`);
            return;
        }

        const endDateTimeRaw = toIsoWib(kamarData.tgl_keluar, kamarData.jam_keluar);
        const isPulang = Boolean(endDateTimeRaw);
        const endDateTime = isPulang ? endDateTimeRaw : startDateTime;
        const newStatus = isPulang ? 'finished' : 'in-progress';

        const prevPeriodStart = encounter.period?.start || startDateTime;
        const prevPeriodEnd = encounter.period?.end || startDateTime;

        const statusHistory = [
            {
                status: "arrived",
                period: {
                    start: prevPeriodStart,
                    end: prevPeriodEnd
                }
            },
            {
                status: "in-progress",
                period: {
                    start: prevPeriodEnd,
                    end: endDateTime
                }
            }
        ];

        if (isPulang) {
            statusHistory.push({
                status: "finished",
                period: {
                    start: endDateTime,
                    end: endDateTime
                }
            });
        }

        const period = {
            start: startDateTime,
            end: endDateTime
        };

        const patchData = [
            {
                op: "replace",
                path: "/status",
                value: newStatus
            },
            {
                op: encounter.period ? "replace" : "add",
                path: "/period",
                value: period
            },
            {
                op: encounter.statusHistory?.length ? "replace" : "add",
                path: "/statusHistory",
                value: statusHistory
            }
        ];

        // Cek mapping lokasi dari Map dan cegah duplikasi jika Location sudah ada di Encounter
        let newLocationValue = null;
        const mappingLokasi = locationMap.get(kamarData.kd_kamar);
        if (mappingLokasi) {
            const locRef = `Location/${mappingLokasi.id}`;
            const alreadyHasLocation = (encounter.location || []).some(
                l => l?.location?.reference === locRef
            );

            if (!alreadyHasLocation) {
                newLocationValue = {
                    location: {
                        reference: locRef,
                        display: mappingLokasi.description
                    }
                };
                patchData.push({
                    op: encounter.location?.length ? "add" : "add",
                    path: encounter.location?.length ? "/location/-" : "/location",
                    value: encounter.location?.length ? newLocationValue : [newLocationValue]
                });
            }
        }

        try {
            const updatePatch = await fetchSatusehatPatch(
                "PATCH",
                `Encounter/${encounter.id}`,
                patchData
            );

            if (!updatePatch || updatePatch.total === 0) {
                countGagal++;
                console.log(`Failed to update encounter for ${noRawat}`);
                return;
            }

            // Gabungkan update status/period/statusHistory dan location dalam 1 operasi MongoDB
            const updateOp = {
                $set: {
                    status: newStatus,
                    period,
                    statusHistory
                }
            };
            if (newLocationValue) {
                updateOp.$push = { location: newLocationValue };
            }

            encounterBulkOps.push({
                updateOne: {
                    filter: { _id: encounter._id },
                    update: updateOp
                }
            });

            countBerhasil++;
            console.log(`Updated encounter ${noRawat} with status: ${newStatus}`);
        } catch (err) {
            countGagal++;
            console.error(`Error updating encounter ${noRawat}: ${err.message}`);
        }
    });

    // 6. Eksekusi semua update MongoDB sekaligus (1 round-trip)
    if (encounterBulkOps.length > 0) {
        await Encounter.bulkWrite(encounterBulkOps, { ordered: false });
    }

    console.log(
        `Ringkasan Akhir [${dateFormatted}] -> Berhasil: ${countBerhasil} | Gagal/Belum: ${countGagal} | Tanpa Data Kamar Inap: ${countTanpaKamar}`
    );
    console.log("Selesai Update Encounter Rawat Inap " + date);
}
const INPATIENT_CLASS = {
    system: "http://terminology.hl7.org/CodeSystem/v3-ActCode",
    code: "IMP",
    display: "inpatient encounter"
};

async function upgradeEncounterToRanap(date) {
    const dateFormatted = date.replace(/-/g, "/");
    console.log("Processing Upgrade Encounter (AMB/EMER -> IMP):", dateFormatted);

    // 1. Ambil semua Encounter dengan class AMB atau EMER pada tanggal tersebut (1 query)
    const dataEncounter = await Encounter.find(
        {
            'identifier.value': { $regex: new RegExp(`^${dateFormatted}`, 'i') },
            'class.code': { $in: ['AMB', 'EMER'] }
        },
        '_id id identifier class status'
    ).lean();

    if (dataEncounter.length === 0) {
        console.log("Total Encounter AMB/EMER: 0");
        return;
    }

    const noRawatList = [...new Set(dataEncounter.map(e => e.identifier?.[0]?.value).filter(Boolean))];

    // 2. Batch query Sequelize: cek reg_periksa yang status_lanjut = 'Ranap' (1 query)
    const ranapRegs = await reg_periksa.findAll({
        where: {
            no_rawat: { [Op.in]: noRawatList },
            status_lanjut: 'Ranap'
        },
        attributes: ['no_rawat', 'status_lanjut'],
        raw: true
    });

    const ranapSet = new Set(ranapRegs.map(r => r.no_rawat));

    // 3. Klasifikasi awal: mana yang pindah ke Ranap vs tetap Ralan
    const pendingEncounters = [];
    let countTetapRalan = 0;

    for (const encounter of dataEncounter) {
        const noRawat = encounter.identifier?.[0]?.value;
        if (ranapSet.has(noRawat)) {
            pendingEncounters.push({ encounter, noRawat });
        } else {
            countTetapRalan++;
        }
    }

    console.log(
        `Ringkasan Awal [${dateFormatted}] -> Total AMB/EMER: ${dataEncounter.length} | Perlu Upgrade ke IMP: ${pendingEncounters.length} | Tetap Ralan: ${countTetapRalan}`
    );

    if (pendingEncounters.length === 0) {
        console.log("Tidak ada Encounter yang perlu diubah ke IMP. Selesai " + date);
        return;
    }

    let countBerhasil = 0;
    let countGagal = 0;
    const encounterBulkOps = [];
    const CONCURRENCY_LIMIT = 5;

    // 4. PATCH /class ke IMP di SATUSEHAT dengan controlled concurrency
    await runWithConcurrency(pendingEncounters, CONCURRENCY_LIMIT, async ({ encounter, noRawat }) => {
        const oldClass = encounter.class?.code;
        const patchData = [
            {
                op: "replace",
                path: "/class",
                value: INPATIENT_CLASS
            }
        ];

        try {
            const updatePatch = await fetchSatusehatPatch(
                "PATCH",
                `Encounter/${encounter.id}`,
                patchData
            );

            if (!updatePatch || updatePatch.total === 0) {
                countGagal++;
                console.log(`Failed to upgrade encounter ${noRawat} (${oldClass} -> IMP)`);
                return;
            }

            encounterBulkOps.push({
                updateOne: {
                    filter: { _id: encounter._id },
                    update: {
                        $set: {
                            class: INPATIENT_CLASS,
                            ...(updatePatch.meta ? { meta: updatePatch.meta } : {})
                        }
                    }
                }
            });

            countBerhasil++;
            console.log(`Upgraded encounter ${noRawat}: ${oldClass} -> IMP`);
        } catch (err) {
            countGagal++;
            console.error(`Error upgrading encounter ${noRawat}: ${err.message}`);
        }
    });

    // 5. Simpan semua perubahan ke MongoDB sekaligus (1 round-trip)
    if (encounterBulkOps.length > 0) {
        await Encounter.bulkWrite(encounterBulkOps, { ordered: false });
    }

    console.log(
        `Ringkasan Akhir [${dateFormatted}] -> Berhasil Upgrade: ${countBerhasil} | Gagal/Belum: ${countGagal} | Tetap Ralan: ${countTetapRalan}`
    );
    console.log("Selesai Upgrade Encounter ke IMP " + date);
}
// kirimEncounter('x')
module.exports = { 
    kirimEncounter,
    blukEncounter,
    updateEncounter,
    updateEncounterRanap,
    upgradeEncounterToRanap
 }