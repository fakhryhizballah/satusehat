const { ClinicalProcedure } = require('../template/Procedure');
const Encounter = require("../modelsMongoose/Encounter");
const Procedure = require("../modelsMongoose/Procedure");
const { prosedur_pasien, icd9 } = require("../models");
const { Op } = require("sequelize");
const crypto = require('crypto');
const { fetchSatusehat, fetchSatusehatPatch, fetchSatusehatBatch } = require("../helpersfetch/satusehat");
function chunkArray(array, maxSize) {
    const chunks = [];
    for (let i = 0; i < array.length; i += maxSize) {
        chunks.push(array.slice(i, i + maxSize));
    }
    return chunks;
}
async function kirimICD9(date) {
    let dateFormatted = date.split("-").join("/").replace(/-/g, "/");
    console.log("Processing Kirim ICD 9 Date/No Rawat:", dateFormatted);
    const encounters = await Encounter.aggregate([
        {
            // 1. Filter awal berdasarkan tanggal
            $match: {
                'identifier.value': { $regex: new RegExp(`^${dateFormatted}`) }
            }
        },
        {
            $addFields: {
                encounterRef: { $concat: ["Encounter/", "$id"] }
            }
        },
        {
            // 3. Left Outer Join dengan prosedur
            $lookup: {
                from: "procedures", // Pastikan nama collection fisik di MongoDB adalah "procedures"
                localField: "encounterRef",
                foreignField: "encounter.reference",
                as: "matchedProcedures"
            }
        },
        {
            // 4. Anti-Join: Buang Encounter yang memiliki kecocokan (eliminasi)
            // Ini memastikan hanya data yang array matchedProcedures-nya kosong yang lolos
            $match: {
                // Atau bisa juga menggunakan: matchedProcedures: { $eq: [] }
                matchedProcedures: { $size: 0 }
            }
        },
        {
            // 5. Proyeksi data untuk mengurangi payload
            $project: {
                _id: 0,
                id: "$id", // Pastikan field 'id' ini memang eksis di collection Encounter
                noRawat: {
                    $arrayElemAt: ["$identifier.value", 0]
                },
                subject: "$subject"
            }
        }
    ], { allowDiskUse: true });
    let NoRawat = encounters.map(encounter => encounter.noRawat);
    // let EncounterId = encounters.map(encounter => encounter.id);
    let cari_prodsedur = await prosedur_pasien.findAll({
        where: {
            no_rawat: { [Op.in]: NoRawat }
        },
        include: [
            {
                model: icd9,
                as: 'prosedur',
                where: {
                    kode: { [Op.notIn]: ['38.630'] }
                }
            }
        ],
        order: [
            ['no_rawat', 'ASC'],
            ['prioritas', 'ASC']
        ],
        // limit: 2
    })
    console.log("Total Encounter:", encounters.length);
    console.log("Total ICD9:", cari_prodsedur.length);
    let bundel = {
        "resourceType": "Bundle",
        "type": "transaction",
        "entry": []
    }
    for (let x of cari_prodsedur) {
        let findEncounter = encounters.find(encounter => encounter.noRawat == x.no_rawat);
        // let findisExist = await fetchSatusehat("GET", `/Procedure?encounter=${findEncounter.id}&code=${x.prosedur.kode}`)
        // if (findisExist.total > 0) {
        //     console.log("Procedure Exist: ", findisExist.entry[0].resource.id);
        //     let finddataCondition = await Procedure.findOne({
        //         'id': findisExist.entry[0].resource.id
        //     })
        //     if (!finddataCondition) {
        //         let dataExist = await Procedure.create(findisExist.entry[0].resource);
        //     }
        //     continue
        // } else {
        //     console.log("Not Exis", `/Procedure?encounter=${findEncounter.id}&code=${x.prosedur.kode}`)
        // }
        const procedureData = new ClinicalProcedure({
            icd9Code: x.prosedur.kode,
            icd9Display: x.prosedur.deskripsi_panjang,
            patientId: findEncounter.subject.reference.split("/")[1],
            patientName: findEncounter.subject.display,
            procedureValue: x.dataValues.no_rawat + "-" + x.dataValues.prioritas,
            encounterId: findEncounter.id,
            encounterDisplay: x.dataValues.no_rawat
        });
        const entry = {
            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
            "resource": procedureData,
            "request": {
                "method": "POST",
                "url": "Procedure"
            }
        };
        bundel.entry.push(entry);
    }
    // console.log(JSON.stringify(bundel, null, 2));
    const entryChunks = bundel.entry.length > 200
        ? chunkArray(bundel.entry, 100)
        : [bundel.entry];

    let totalTerkirim = 0;

    for (let index = 0; index < entryChunks.length; index++) {
        const chunk = entryChunks[index];
        const subBundel = {
            resourceType: "Bundle",
            type: "transaction",
            entry: chunk
        };

        console.log(`Mengirim batch ${index + 1}/${entryChunks.length} (${chunk.length} entry)...`);

        const kirimBundle = await fetchSatusehatBatch("POST", subBundel).catch((err) => {
            console.log(JSON.stringify(err, null, 2));
            return undefined;
        });

        // Pengecekan undefined ditaruh di awal agar tidak memicu TypeError saat membaca .total
        if (!kirimBundle || kirimBundle.total == 0) {
            console.log(JSON.stringify(subBundel, null, 2));
            console.log(JSON.stringify(kirimBundle, null, 2));
            throw new Error(kirimBundle?.error || `Gagal mengirim batch ${index + 1} ke SATUSEHAT`);
        }

        const proceduresData = subBundel.entry.map((entry, i) => {
            const data = { ...entry.resource };
            data.id = kirimBundle.entry?.[i]?.response?.resourceID;
            return data;
        });

        // Eksekusi bulk insert ke MongoDB per batch
        try {
            const result = await Procedure.insertMany(proceduresData, { ordered: false });
            console.log(`Batch ${index + 1}: Berhasil insert ${result.length} dokumen Procedure.`);
        } catch (err) {
            console.error(`Batch ${index + 1}: Gagal melakukan bulk insert:`, err);
        }

        totalTerkirim += kirimBundle.entry?.length || 0;
    }

    console.log("Total Kirim ICD9:", totalTerkirim);
    console.log("Selesai Kirim ICD9:", date);
    // let kirimBundle = await fetchSatusehatBatch("POST", bundel).catch((err) => {
    //     console.log(JSON.stringify(err, null, 2));
    //     return
    // });

    // if (kirimBundle.total == 0 || kirimBundle == undefined) {
    //     // console.log(kirimBundle.response);
    //     console.log(JSON.stringify(bundel, null, 2));
    //     console.log(JSON.stringify(kirimBundle, null, 2));
    //     throw new Error(kirimBundle.error);
    // }
    // // for (let i = 0; i < bundel.entry.length; i++) {
    // //     let data = bundel.entry[i].resource;
    // //     data.id = kirimBundle.entry[i].response.resourceID;
    // //     await Procedure.create(data).catch((err) => {
    // //         console.log(err);
    // //     });
    // // }
    // const proceduresData = bundel.entry.map((entry, i) => {
    //     const data = { ...entry.resource };
    //     data.id = kirimBundle.entry[i]?.response?.resourceID;
    //     return data;
    // });

    // // 2. Eksekusi bulk insert ke MongoDB
    // try {
    //     const result = await Procedure.insertMany(proceduresData, { ordered: false });
    //     console.log(`Berhasil insert ${result.length} dokumen Procedure.`);
    // } catch (err) {
    //     console.error("Gagal melakukan bulk insert:", err);
    // }
    // console.log("Total Kirim ICD9:", kirimBundle.entry.length);
    // console.log("Selesai Kirim ICD9:", date);
    return
}


module.exports = {
    kirimICD9
}