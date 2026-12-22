require('dotenv').config()
const mongoose = require('mongoose');
const Practitioner = require("../modelsMongoose/Practitioner");
const Patient = require("../modelsMongoose/Patient");
const Encounter = require("../modelsMongoose/Encounter");
const Observation = require("../modelsMongoose/Observation");
const Careplan = require("../modelsMongoose/CarePlan");
const Lab = require("../modelsMongoose/Lab");
const Specimen = require("../modelsMongoose/Specimen");
const { pemeriksaan_ralan, pemeriksaan_ranap, pegawai, permintaan_lab, permintaan_detail_permintaan_lab, detail_periksa_lab } = require("../models");
const { Op } = require("sequelize");
const { normalizeNumber } = require("../helpers/index")
const { fetchSatusehat, fetchSatusehatPatch, fetchSatusehatBatch } = require("../helpersfetch/satusehat");
const { HeartRateObservation, BloodPressureObservation, BodyTemperatureObservation, RespiratoryRateObservation, BodyWeightObservation, BodyheightObservation, OxygenSaturationObservation, LaboratoryObservation } = require("../template/Observation");
const { ClinicalCarePlan } = require("../template/CarePlan");
const { getPractitioner } = require("./identitas");
const crypto = require('crypto');
// Helper function to check if entry already exists in bundel
function isEntryDuplicate(bundel, newEntry) {
    const newResource = newEntry.resource;

    return bundel.entry.some(existingEntry => {
        const existingResource = existingEntry.resource;

        // Compare key identifying properties
        return (
            existingResource.code?.coding?.[0]?.code === newResource.code?.coding?.[0]?.code &&
            existingResource.subject?.reference === newResource.subject?.reference &&
            existingResource.encounter?.reference === newResource.encounter?.reference &&
            existingResource.effectiveDateTime === newResource.effectiveDateTime &&
            JSON.stringify(existingResource.value) === JSON.stringify(newResource.value)
        );
    });
}

async function kirimObservation(date) {
    let dateFormatted = date.split("-").join("/").replace(/-/g, "/");
    console.log("Processing Observation Date/No Rawat:", dateFormatted);
    const encounters = await Encounter.find({
        'identifier.value': { $regex: new RegExp(`^${dateFormatted}`) }
    });
    let mapEncounter = encounters.map(encounter => encounter.id)

    // Batch query: find all observations for all encounters at once
    const allObservations = await Observation.find({
        'encounter.reference': {
            $in: mapEncounter.map(id => `Encounter/${id}`)
        }
    });


    // Create a map of observations by encounter reference for quick lookup
    const observationsByEncounter = new Map();
    allObservations.forEach(obs => {
        const key = obs.encounter.reference;
        if (!observationsByEncounter.has(key)) {
            observationsByEncounter.set(key, []);
        }
        observationsByEncounter.get(key).push(obs);
    });
    let ranap = 0;
    let ralan = 0;
    let loop = 0;

    for (let x of encounters) {
        let findObservation = observationsByEncounter.get(`Encounter/${x.id}`) || []
        if (findObservation.length === 0) {
            let findObservationSatuSehat = await fetchSatusehat('GET', `/Observation?encounter=Encounter/${x.id}`)
            if (findObservationSatuSehat.total !== 0) {
                const bulkOps = findObservationSatuSehat.entry.map(item => ({
                    replaceOne: {
                        filter: { id: item.resource.id },
                        replacement: item.resource,
                        upsert: true
                    }
                }));
                let saverecoll = await Observation.bulkWrite(bulkOps);
                console.log('Data Di simpan dari satu sehat' + saverecoll);
                continue
            }
            let norawat = x.identifier[0].value
            let bundel = {
                "resourceType": "Bundle",
                "type": "transaction",
                "entry": []
            }
            loop++
            if (x.class.code === 'AMB' || x.class.code === 'EMER') {
                let findperawatan = await pemeriksaan_ralan.findAll({
                    where: {
                        no_rawat: norawat
                    },
                    include: [{
                        model: pegawai,
                        as: 'pegawai',
                        attributes: ['nama', 'no_ktp']
                    }],
                    order: [
                        ['jam_rawat', 'DESC'], ['jam_rawat', 'DESC']
                    ],
                })
                if (findperawatan.length === 0) {
                    continue
                }
                const mapTampung = new Map();

                findperawatan.forEach(item => {
                    const ktp = item.pegawai?.no_ktp;

                    // Jika KTP ada dan belum pernah dimasukkan ke mapTampung, maka simpan
                    if (ktp && !mapTampung.has(ktp)) {
                        mapTampung.set(ktp, item);
                    }
                });

                const hasilFilter = Array.from(mapTampung.values());
                console.log("jumlah perawatan " + findperawatan.length);
                console.log("jumlah awal " + hasilFilter.length);
                let mapnama = hasilFilter.map((item) => item.pegawai?.nama)
                // Ensure patient has consent before creating observations
                const patientId = x.subject.reference.split("/")[1];

                for (let i of hasilFilter) {
                    let ihsPetugas = await getPractitioner(i.pegawai.no_ktp, 'id name')
                    if (ihsPetugas === false) {
                        continue;
                    }
                    let dateObj = new Date(i.tgl_perawatan + "T" + i.jam_rawat + "+07:00");
                    let utcString = dateObj.toISOString();
                    const sharedConfig = {
                        patientId: x.subject.reference.split("/")[1],
                        patientDisplay: x.subject.display,
                        encounterId: x.id,
                        practitionerId: ihsPetugas.id,
                        practitionerDisplay: ihsPetugas.name[0].text,
                        dateTime: utcString.split('.')[0] + "+00:00",
                        effectiveDate: utcString.split('.')[0] + "+00:00",
                        issued: utcString.split('.')[0] + "+00:00"
                    };
                    if (i.nadi != '' && i.nadi != 0) {
                        let dataHeartRateObservation = new HeartRateObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Nadi pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,
                            heartRate: i.nadi
                        });
                        const heartRateEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataHeartRateObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, heartRateEntry)) {
                            bundel.entry.push(heartRateEntry);
                        }
                    }
                    if (i.tekanan_darah != '') {
                        // Generate resource Sistolik
                        const systolicResource = new BloodPressureObservation({
                            ...sharedConfig,
                            type: 'systolic',
                            value: i.tensi.split("/")[0],
                            encounterDisplay: "Pemeriksaan Fisik Tekanan Darah pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat

                        });

                        // Generate resource Diastolik
                        const diastolicResource = new BloodPressureObservation({
                            ...sharedConfig,
                            type: 'diastolic',
                            value: i.tensi.split("/")[1],
                            encounterDisplay: "Pemeriksaan Fisik Tekanan Darah pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat

                        });

                        const systolicEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": systolicResource,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };

                        const diastolicEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": diastolicResource,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };

                        if (!isEntryDuplicate(bundel, systolicEntry)) {
                            bundel.entry.push(systolicEntry);
                        }
                        if (!isEntryDuplicate(bundel, diastolicEntry)) {
                            bundel.entry.push(diastolicEntry);
                        }
                    }
                    const suhu = normalizeNumber(i.suhu_tubuh);

                    if (suhu !== null && suhu !== 0) {
                        let dataTemperatureObservation = new BodyTemperatureObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Suhu Tubuh pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,
                            temperature: normalizeNumber(i.suhu_tubuh)
                        });
                        const temperatureEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataTemperatureObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, temperatureEntry)) {
                            bundel.entry.push(temperatureEntry);
                        }
                    }
                    if (i.respirasi != '' && i.respirasi != 0) {
                        let dataRespiratoryRateObservation = new RespiratoryRateObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Respirasi pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,

                            respiratoryRate: i.respirasi
                        });
                        const respiratoryEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataRespiratoryRateObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, respiratoryEntry)) {
                            bundel.entry.push(respiratoryEntry);
                        }
                    }
                    if (i.berat != '' && i.berat != 0) {
                        let dataBodyWeightObservation = new BodyWeightObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Berat Badan pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,
                            bodyWeight: normalizeNumber(i.berat)
                        });
                        const bodyWeightEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataBodyWeightObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, bodyWeightEntry)) {
                            bundel.entry.push(bodyWeightEntry);
                        }
                    }
                    if (i.tinggi != '' && i.tinggi != 0) {
                        let dataBodyheightObservation = new BodyheightObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Berat Badan pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,
                            height: i.tinggi
                        });
                        const BodyheightEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataBodyheightObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, BodyheightEntry)) {
                            bundel.entry.push(BodyheightEntry);
                        }
                    }
                    if (i.spo2 != '' && i.spo2 != 0) {
                        let dataOxygenSaturationObservation = new OxygenSaturationObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik SpO2 pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,

                            oxygenSaturation: i.spo2
                        });
                        const oxygenEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataOxygenSaturationObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, oxygenEntry)) {
                            bundel.entry.push(oxygenEntry);
                        }
                    }
                    if (i.intruksi != '') {
                        let dataClinicalCarePlan = new ClinicalCarePlan({
                            ...sharedConfig,
                            description: `instruksi: ${i.instruksi} RTL: ${i.rtl}`,
                            encounterDisplay: "Pemeriksaan Fisik instruksi dan RTL pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,

                        });
                        const carePlanEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataClinicalCarePlan,
                            "request": {
                                "method": "POST",
                                "url": "CarePlan"
                            }
                        };
                        if (!isEntryDuplicate(bundel, carePlanEntry)) {
                            bundel.entry.push(carePlanEntry);
                        }
                    }
                }
                console.log(JSON.stringify(bundel, null, 2));


                let kirimObservation = await fetchSatusehatBatch("POST", bundel);
                console.log(JSON.stringify(kirimObservation, null, 2));

                if (kirimObservation.total === 0) {
                    console.log(JSON.stringify(kirimObservation.response.issue, null, 2));
                    if (kirimObservation.response.issue[0].code == "duplicate") {
                        console.log(kirimObservation.response.issue[0].details.text);
                    }
                    return

                }
                ralan++
                console.log('kirimObservation ralan ' + ralan + ' dari ' + mapEncounter.length);
                console.log('jumlah bundel', bundel.entry.length);
                for (let i = 0; i < bundel.entry.length; i++) {
                    if (kirimObservation.entry[i] && kirimObservation.entry[i].response) {
                        if (kirimObservation.entry[i].response.resourceType === 'Observation') {
                            let dataobservation = bundel.entry[i].resource;
                            dataobservation.id = kirimObservation.entry[i].response.resourceID;
                            let x = await Observation.create(dataobservation)

                        }
                        if (kirimObservation.entry[i].response.resourceType === 'CarePlan') {
                            let dataobservation = bundel.entry[i].resource;
                            dataobservation.id = kirimObservation.entry[i].response.resourceID;
                            let x = await Careplan.create(dataobservation)
                        }
                    }
                }
            }
            if (x.class.code === 'IMP') {
                let datenow = new Date();
                let findperawatan = await pemeriksaan_ranap.findAll({
                    where: {
                        no_rawat: norawat,
                        tgl_perawatan: { [Op.lte]: datenow }
                    },
                    include: [{
                        model: pegawai,
                        as: 'pegawai',
                        attributes: ['nama', 'no_ktp']
                    }],
                    order: [
                        ['tgl_perawatan', 'DESC'], ['jam_rawat', 'DESC']
                    ],
                })
                if (findperawatan.length === 0) {
                    continue
                }
                const mapTampung = new Map();

                findperawatan.forEach(item => {
                    const ktp = item.pegawai?.no_ktp;

                    // Jika KTP ada dan belum pernah dimasukkan ke mapTampung, maka simpan
                    if (ktp && !mapTampung.has(ktp)) {
                        mapTampung.set(ktp, item);
                    }
                });

                const hasilFilter = Array.from(mapTampung.values());
                console.log("jumlah perawatan " + findperawatan.length);
                console.log("jumlah awal " + hasilFilter.length);
                let mapnama = hasilFilter.map((item) => item.pegawai?.nama)
                // Ensure patient has consent before creating observations
                const patientId = x.subject.reference.split("/")[1];

                for (let i of hasilFilter) {
                    let ihsPetugas = await getPractitioner(i.pegawai.no_ktp, 'id name')
                    if (ihsPetugas === false) {
                        continue;
                    }
                    let dateObj = new Date(i.tgl_perawatan + "T" + i.jam_rawat + "+07:00");
                    let utcString = dateObj.toISOString();
                    const sharedConfig = {
                        patientId: x.subject.reference.split("/")[1],
                        patientDisplay: x.subject.display,
                        encounterId: x.id,
                        practitionerId: ihsPetugas.id,
                        practitionerDisplay: ihsPetugas.name[0].text,
                        dateTime: utcString.split('.')[0] + "+00:00",
                        issued: utcString.split('.')[0] + "+00:00",
                        effectiveDate: utcString.split('.')[0] + "+00:00"
                    };
                    if (i.nadi != '' && i.nadi != 0) {
                        let dataHeartRateObservation = new HeartRateObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Nadi pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,
                            heartRate: i.nadi
                        });
                        const heartRateEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataHeartRateObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, heartRateEntry)) {
                            bundel.entry.push(heartRateEntry);
                        }
                    }
                    if (i.tekanan_darah != '') {
                        // Generate resource Sistolik
                        const systolicResource = new BloodPressureObservation({
                            ...sharedConfig,
                            type: 'systolic',
                            value: i.tensi.split("/")[0],

                        });

                        // Generate resource Diastolik
                        const diastolicResource = new BloodPressureObservation({
                            ...sharedConfig,
                            type: 'diastolic',
                            value: i.tensi.split("/")[1],

                        });

                        const systolicEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": systolicResource,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };

                        const diastolicEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": diastolicResource,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };

                        if (!isEntryDuplicate(bundel, systolicEntry)) {
                            bundel.entry.push(systolicEntry);
                        }
                        if (!isEntryDuplicate(bundel, diastolicEntry)) {
                            bundel.entry.push(diastolicEntry);
                        }
                    }
                    if (i.suhu_tubuh != '' && i.suhu_tubuh != 0) {
                        let dataTemperatureObservation = new BodyTemperatureObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Suhu Tubuh pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,
                            temperature: normalizeNumber(i.suhu_tubuh)
                        });
                        const temperatureEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataTemperatureObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, temperatureEntry)) {
                            bundel.entry.push(temperatureEntry);
                        }
                    }
                    if (i.respirasi != '' && i.respirasi != 0) {
                        let dataRespiratoryRateObservation = new RespiratoryRateObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Respirasi pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,

                            respiratoryRate: i.respirasi
                        });
                        const respiratoryEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataRespiratoryRateObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, respiratoryEntry)) {
                            bundel.entry.push(respiratoryEntry);
                        }
                    }
                    if (i.berat != '' && i.berat != 0) {
                        let dataBodyWeightObservation = new BodyWeightObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Berat Badan pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,
                            bodyWeight: normalizeNumber(i.berat)
                        });
                        const bodyWeightEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataBodyWeightObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, bodyWeightEntry)) {
                            bundel.entry.push(bodyWeightEntry);
                        }
                    }
                    if (i.tinggi != '' && i.tinggi != 0) {
                        let dataBodyheightObservation = new BodyheightObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik Berat Badan pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,
                            height: i.tinggi
                        });
                        const BodyheightEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataBodyheightObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, BodyheightEntry)) {
                            bundel.entry.push(BodyheightEntry);
                        }
                    }
                    if (i.spo2 != '' && i.spo2 !== 0) {
                        let dataOxygenSaturationObservation = new OxygenSaturationObservation({
                            ...sharedConfig,
                            encounterDisplay: "Pemeriksaan Fisik SpO2 pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,

                            oxygenSaturation: i.spo2
                        });
                        const oxygenEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataOxygenSaturationObservation,
                            "request": {
                                "method": "POST",
                                "url": "Observation"
                            }
                        };
                        if (!isEntryDuplicate(bundel, oxygenEntry)) {
                            bundel.entry.push(oxygenEntry);
                        }
                    }
                    if (i.intruksi != '') {
                        let dataClinicalCarePlan = new ClinicalCarePlan({
                            ...sharedConfig,
                            description: `instruksi: ${i.instruksi} RTL: ${i.rtl}`,
                            encounterDisplay: "Pemeriksaan Fisik instruksi dan RTL pada pasien " + x.subject.display + " pada tanggal " + i.tgl_perawatan + " " + i.jam_rawat + " no rawat " + norawat,

                        });
                        const carePlanEntry = {
                            "fullUrl": "urn:uuid:" + crypto.randomUUID(),
                            "resource": dataClinicalCarePlan,
                            "request": {
                                "method": "POST",
                                "url": "CarePlan"
                            }
                        };
                        if (!isEntryDuplicate(bundel, carePlanEntry)) {
                            bundel.entry.push(carePlanEntry);
                        }
                    }
                }

                let kirimObservation = await fetchSatusehatBatch("POST", bundel);
                console.log(kirimObservation)


                if (kirimObservation.total === 0) {
                    console.log(JSON.stringify(kirimObservation.response.issue, null, 2));
                    return
                }
                ranap++
                console.log('kirim observation rawat inap: ' + ranap);
                console.log(kirimObservation);
                console.log(bundel.entry.length);
                for (let i = 0; i < bundel.entry.length; i++) {
                    if (kirimObservation.entry[i] && kirimObservation.entry[i].response) {
                        if (kirimObservation.entry[i].response.resourceType === 'Observation') {
                            let dataobservation = bundel.entry[i].resource;
                            dataobservation.id = kirimObservation.entry[i].response.resourceID;
                            let x = await Observation.create(dataobservation)
                            console.log(x)

                        }
                        if (kirimObservation.entry[i].response.resourceType === 'CarePlan') {
                            let dataobservation = bundel.entry[i].resource;
                            dataobservation.id = kirimObservation.entry[i].response.resourceID;
                            let x = await Careplan.create(dataobservation)
                            console.log(x)
                        }
                    }
                }
                if (kirimObservation.error) {
                    console.log("kirimObservation.error");
                    console.log(kirimObservation.error);
                    // return;
                }
                // return;

            }
        }
    }
    console.log(mapEncounter.length)
    console.log(loop);
    console.log('selesai kirim observation rawat inap: ' + ranap + ' ralan: ' + ralan);
    return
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
        console.log(JSON.stringify(bundel, null, 2))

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


async function updateWheight(date) {
    const findExisitng = await Observation.aggregate(
        [{
            $match: {
                'code.coding.display': 'Body weight',
                'valueQuantity.value': 0,
                // Catatan: jika effectiveDateTime bertipe Date, ganti ke rentang $gte/$lt
                effectiveDateTime: { $regex: date }
            },
        },
        {
            $addFields: {
                encounterRef: {
                    $arrayElemAt: [{ $split: ['$encounter.reference', '/'] }, 1],
                },
                petugasId: {
                    $arrayElemAt: [
                        { $split: [{ $arrayElemAt: ['$performer.reference', 0] }, '/'] },
                        1,
                    ],
                },
            },
        },
        {
            $lookup: {
                from: 'encounters',
                let: { encId: '$encounterRef' },
                pipeline: [
                    { $match: { $expr: { $eq: ['$id', '$$encId'] } } },
                    {
                        $project: {
                            _id: 0,
                            noRawat: { $arrayElemAt: ['$identifier.value', 0] },
                            status: '$class.code',
                        },
                    },
                ],
                as: 'dataEncounter',
            },
        },
        {
            $lookup: {
                from: 'practitioners',
                let: { pracId: '$petugasId' },
                pipeline: [
                    { $match: { $expr: { $eq: ['$id', '$$pracId'] } } },
                    {
                        $project: {
                            _id: 0,
                            nip: { $arrayElemAt: ['$identifier.value', 2] },
                        },
                    },
                ],
                as: 'dataPetugas',
            },
        },
        {
            $project: {
                _id: 0,
                id: '$id',
                subject: '$subject.reference',
                noRawat: { $first: '$dataEncounter.noRawat' },
                status: { $first: '$dataEncounter.status' },
                nip: { $first: '$dataPetugas.nip' },
            },
        }]
    );
    for (let x of findExisitng) {
        console.log(x.status)
        if (x.status === "IMP") {
            let cekRanap = await pemeriksaan_ranap.findOne({
                where: {
                    no_rawat: x.noRawat,
                    tgl_perawatan: date,
                    nip: x.nip
                },
                attributes: ['berat']
            })
            if (!cekRanap) {
                continue
            }
            console.log(cekRanap)
            let berat = normalizeNumber(cekRanap.berat)
            if (!berat) {
                continue
            }
            console.log(x.id)
            console.log(berat)
            let update = await fetchSatusehatPatch("PATCH", `/Observation/${x.id}`, [
                {
                    "op": "replace",
                    "path": "/valueQuantity/value",
                    "value": berat
                }
            ])
            console.log(update)
            let simpanUpdate = await Observation.updateOne({ id: x.id }, { 'valueQuantity.value': update.valueQuantity.value })
            console.log(simpanUpdate)
        } else {
            let cekRalan = await pemeriksaan_ralan.findOne({
                where: {
                    no_rawat: x.noRawat,
                    tgl_perawatan: date,
                    nip: x.nip
                },
                attributes: ['berat']
            })
            if (!cekRalan) {
                continue
            }
            console.log(cekRalan)
            let berat = normalizeNumber(cekRalan.berat)
            if (!berat) {
                continue
            }
            console.log(x.id)
            console.log(berat)
            let update = await fetchSatusehatPatch("PATCH", `/Observation/${x.id}`, [
                {
                    "op": "replace",
                    "path": "/valueQuantity/value",
                    "value": berat
                }
            ])
            console.log(update)
            let simpanUpdate = await Observation.updateOne({ id: x.id }, { 'valueQuantity.value': update.valueQuantity.value })
            console.log(simpanUpdate)
        }

    }
    console.log("selesai", findExisitng.length)
    return
}

module.exports = {
    kirimObservation,
    kirimHasilObservationLab,
    updateWheight
}