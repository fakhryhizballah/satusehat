const Encounter = require("../modelsMongoose/Encounter");
const ClinicalImpression = require("../modelsMongoose/ClinicalImpression");
const { pegawai, pasien, penilaian_medis_ranap, sequelize } = require("../models");
const { Op } = require("sequelize");
const crypto = require('crypto');
const { ClinicalImpressionMedis } = require("../template/ClinicalImpression");
const { getPractitioner, getPatient } = require("./identitas");
const { fetchSatusehat, fetchSatusehatPatch, fetchSatusehatBatch } = require("../helpersfetch/satusehat");

async function KirimClinicalImpressionMedis(date) {
    let dateFormatted = date.split("-").join("/").replace(/-/g, "/");
    let dataAwalMedisRalan = await penilaian_medis_ranap.findAll({
        where: {
            no_rawat: {
                [Op.startsWith]: dateFormatted
            }
        },
        attributes: ['no_rawat', 'tanggal', 'kd_dokter', 'rps', 'rpd'],
        include: [{
            model: pegawai,
            as: 'dokter',
            attributes: ['nama', 'no_ktp'],
        }]
    })
    console.log(dataAwalMedisRalan)
    const bundel = {
        resourceType: "Bundle",
        type: "transaction",
        entry: []
    };
    totalBundel = 0;
    for (let x of dataAwalMedisRalan) {
        console.log(JSON.stringify(x, null, 2))
        let isExist = await ClinicalImpression.findOne(
            {'encounter.display': x.no_rawat},
            'id'
        )
        if (isExist){
            console.log('sudah ada', x.no_rawat)
            continue

        }
        let findEncounter = await Encounter.findOne(
            { 'identifier.value': x.no_rawat },
            'id subject'
        )
        if (!findEncounter){
            console.log('enconter belum ada', x.no_rawat)
            continue
        }
        let datagetPractitioner = await getPractitioner(x.dokter.no_ktp, 'id name')
        console.log(datagetPractitioner)
        console.log(findEncounter)
        let data = {
            effectiveDateTime: x.tanggal,
            encounterId: findEncounter.id,
            encounterDisplay: x.no_rawat,
            patientId: findEncounter.subject,
            practitionerId: datagetPractitioner.id,
            practitionerDisplay: x.dokter.dokter,
        }
        const dataClinicalImpressionRPS = new ClinicalImpressionMedis({
            ...data,
            summary: x.rps,
            codeSystem: "http://snomed.info/sct",
            code: "422625006",
            codeDisplay: "History of present illness section",
        });
        bundel.entry.push({
            fullUrl: `urn:uuid:${crypto.randomUUID()}`,
            resource: dataClinicalImpressionRPS,
            request: {
                method: "POST",
                url: "ClinicalImpression"
            }
        });
        const dataClinicalImpressionRDP = new ClinicalImpressionMedis({
            ...data,
            summary: x.rdp,
            codeSystem: "http://snomed.info/sct",
            code: "422625006",
            codeDisplay: "History of present illness section",
        });
        bundel.entry.push({
            fullUrl: `urn:uuid:${crypto.randomUUID()}`,
            resource: dataClinicalImpressionRDP,
            request: {
                method: "POST",
                url: "ClinicalImpression"
            }
        });
       
    }
    if (bundel.entry.length === 0) {
        console.log(`Tidak ada entry baru untuk dikirim dari spesimen ${dataAwalMedisRalan.length}`);
    }

    console.log(JSON.stringify(bundel, null, 2))
    const batchResponse = await fetchSatusehatBatch('POST', bundel);
    const issues = batchResponse?.issue || batchResponse?.response?.issue;
    if (!batchResponse || batchResponse.total === 0 || !Array.isArray(batchResponse.entry)) {
        if (issues?.[0]?.code === 'duplicate') {
            console.warn(issues[0].details?.text);
        }
    }

    console.log(`Berhasil kirim ClinicalImpression ${bundel.entry.length}`);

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
        await ClinicalImpression.insertMany(docsToInsert);
        totalBundel++;
    }
    console.log(`Bundel ClinicalImpression Terkirim ${totalBundel} dari ${dataAwalMedisRalan.length}`);

}
module.exports = { KirimClinicalImpressionMedis }
