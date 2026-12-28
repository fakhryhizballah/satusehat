const mongoose = require('mongoose');
const crypto = require('crypto');
const Encounter = require("../modelsMongoose/Encounter");
const Patient = require("../modelsMongoose/Patient");
const { PatientSatusehat } = require('../template/Patient');
const { Op } = require("sequelize");
const { fetchSatusehat, fetchSatusehatPatch, fetchSatusehatBatch, getMasterData } = require("../helpersfetch/satusehat");
const { getPractitioner, getPatient } = require("./identitas");
const { reg_periksa,  pasien, kelurahan, kecamatan, kabupaten, propinsi, pegawai } = require("../models");
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('Terhubung ke MongoDB!'))
    .catch(err => console.error('Gagal terhubung ke MongoDB:', err));
const client = require("../config/redis");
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
async function findPx(date) {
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
            attributes: ['no_rawat', 'no_rkm_medis'],
            include: [{
                model: pasien,
                as: 'pasien',
                attributes: ['no_ktp', 'no_peserta', 'nm_pasien', 'jk', 'tgl_lahir', 'tmp_lahir','alamat', 'kd_prop', 'kd_kab', 'kd_kec','kd_kel'],
                include: [{
                    model: kelurahan,
                    as: 'kelurahan',
                }]
            }],
        })
    console.log(dataReg.lengh)
    let pasienNotExist =0;
    for (let x of dataReg) {

        let ihsPasen = await getPatient(x.pasien.no_ktp, 'id name')
        if (!ihsPasen) {
            pasienNotExist++
            console.log("pasien tidak ada", pasienNotExist, x.no_rawat, x.pasien.no_ktp)
            console.log(JSON.stringify(x.pasien, null, 2))
            if (x.pasien.no_ktp.includes("00000000")){
                console.log(x.pasien.nm_pasien)
                console.log(x.pasien.no_ktp)
                continue
            }
            if (x.pasien.no_ktp.includes("-")) {
                console.log(x.pasien.nm_pasien)
                console.log(x.pasien.no_ktp)
                continue
            }
            if (x.pasien.nm_pasien.includes('BY,')) {
                console.log(x.pasien.nm_pasien)
                continue
                return;
            }
            let newIdentitas = {
                nik: x.pasien.no_ktp,
                no_bpjs: x.pasien.no_peserta,
                name: x.pasien.nm_pasien,
                gender: x.pasien.jk === 'P' ? 'female' : 'male',
                birthDate: x.pasien.tgl_lahir,
                addressLine: x.pasien.alamat,
                provinceCode: String(x.pasien.kd_prop),
                // cityCode: "6107",
                // districtCode: "610701",
                // villageCode: "6107012004"
            }
            let kode_kab = await getMasterData('cities?province_codes', x.pasien.kd_prop)
            // console.log(JSON.stringify(kode_kab.data, null, 2))
            let cities = kode_kab.data.find(item => item.bps_code == x.pasien.kd_kab)
            newIdentitas.city = cities.name 
            newIdentitas.cityCode = cities.code 
            let kode_kec = await getMasterData('districts?city_codes', cities.code)
            let district = kode_kec.data.find(item => item.bps_code == x.pasien.kd_kec)
            console.log(district.name)
            newIdentitas.districtCode = district.code
            let kode_kel = await getMasterData('sub-districts?district_codes', district.code)
            let village = kode_kel.data.find(item => item.name.toLowerCase().replaceAll(" ", "") == x.pasien.kelurahan.nm_kel.toLowerCase().replaceAll(" ", ""))
            console.log(kode_kel)
            console.log(village)
            newIdentitas.villageCode = village.code
            console.log(newIdentitas)
            let dataNewPatientSatusehat = new PatientSatusehat(newIdentitas)
            console.log(JSON.stringify(dataNewPatientSatusehat, null, 4));
            let kirimDataPasien = await fetchSatusehat("POST", "/Patient", dataNewPatientSatusehat)
            console.log(JSON.stringify(kirimDataPasien,null,2))
            if (kirimDataPasien.total == 0){

                console.log("ERROR")
                console.log(kirimDataPasien)
                continue
            }else{
                let simpan = await Patient.create(kirimDataPasien);
                console.log(simpan)

            }
            // return
        }
    }
}
async function createPx(nik) {
    let isexist = await Patient.findOne({
        'identifier.value': nik
    }, 'id')
    if (isexist) {
        console.log('sudah ada')
        return isexist
    }
    let cariIHSnumber = await fetchSatusehat("GET", `/Patient?identifier=https://fhir.kemkes.go.id/id/nik|${nik}`)
    console.log(cariIHSnumber)
    if (cariIHSnumber.total > 0) {
        console.log('di tambahkan')
        let findPatient = await pasien.findOne({
            attributes: ['nm_pasien', 'no_ktp'],
            where: {
                no_ktp: nik
            },
        })
        // console.log(findPatient);
        let dataIHSnumber = cariIHSnumber.entry[0].resource
        // 1. Cari indeks tempat NIK berada
        let nikIndex = dataIHSnumber.identifier.findIndex(id =>
            id.system === "https://fhir.kemkes.go.id/id/nik"
        );
        if (nikIndex !== -1) {
            dataIHSnumber.identifier[nikIndex].value = nik;
        }
        if (!findPatient) {
            await Patient.create(dataIHSnumber);
            return dataIHSnumber
        }

        dataIHSnumber.name[0].text = findPatient.nm_pasien
        await Patient.create(dataIHSnumber);
        let hapus = await client.del(`satusehat:null:Patient:${nik}`);
        return dataIHSnumber
    }
    let findpx = await pasien.findOne({
        where: {
            no_ktp: nik
        },
        attributes: ['no_ktp', 'no_peserta', 'nm_pasien', 'jk', 'tgl_lahir', 'tmp_lahir', 'alamat', 'kd_prop', 'kd_kab', 'kd_kec', 'kd_kel'],
        include: [{
            model: kelurahan,
            as: 'kelurahan',
        }]
    })

    console.log(JSON.stringify(findpx, null, 2))
    let newIdentitas = {
        nik: findpx.no_ktp,
        no_bpjs: findpx.no_peserta,
        name: findpx.nm_pasien,
        gender: findpx.jk === 'P' ? 'female' : 'male',
        birthDate: findpx.tgl_lahir,
        addressLine: findpx.alamat,
        provinceCode: String(findpx.kd_prop),
    }
    try {
        const kode_kab = await getMasterData('cities?province_codes', findpx.kd_prop)
        // console.log(JSON.stringify(kode_kab.data, null, 2))
        const cities = kode_kab.data.find(item => item.bps_code == findpx.kd_kab)
        newIdentitas.city = cities.name
        newIdentitas.cityCode = cities.code
        const kode_kec = await getMasterData('districts?city_codes', cities.code)
        const district = kode_kec.data.find(item => item.bps_code == findpx.kd_kec)
        console.log(district.name)
        newIdentitas.districtCode = district.code
        const kode_kel = await getMasterData('sub-districts?district_codes', district.code)
        const village = kode_kel.data.find(item => item.name.toLowerCase().replaceAll(" ", "") == findpx.kelurahan.nm_kel.toLowerCase().replaceAll(" ", ""))
        console.log(kode_kel)
        console.log(village)
        newIdentitas.villageCode = village.code
        console.log(newIdentitas)

    } catch (error) {
        console.log(error)
        // await client.sAdd('nik:uncomplite', findpx.no_ktp);

    }
    let dataNewPatientSatusehat = new PatientSatusehat(newIdentitas)
    console.log(JSON.stringify(dataNewPatientSatusehat, null, 4));
    let kirimDataPasien = await fetchSatusehat("POST", "/Patient", dataNewPatientSatusehat)
    console.log(JSON.stringify(kirimDataPasien, null, 2))
    if (kirimDataPasien.total == 0) {
        console.log("ERROR")
        console.log(kirimDataPasien)
        // await client.sAdd('nik:error', findpx.no_ktp);

    } else {
        let simpan = await Patient.create(kirimDataPasien);
        console.log(simpan)
        let hapus = await client.del(`satusehat:null:Patient:${nik}`);
        console.log(hapus)
    }
}

async function PxNull() {
    let nullKeys = await client.keys('satusehat:null:Patient:61*');
    let data = nullKeys.map(item => item.split(':').pop());
    console.log(data)
    for (let x of data) {
        let pasienNotExist = 0;
        const sudahAda = await client.sIsMember('nik:uncomplite', x);
        const sudahAda2 = await client.sIsMember('nik:error', x);

        if (sudahAda) {
            continue
        }
        if (sudahAda2) {
            continue
        }
        let ihsPasen = await getPatient(x, 'id name')
        if (!ihsPasen) {
            pasienNotExist++
            console.log("pasien tidak ada", pasienNotExist, x)
            let findpx = await pasien.findOne({
                where: {
                    no_ktp: x
                },
                attributes: ['no_ktp', 'no_peserta', 'nm_pasien', 'jk', 'tgl_lahir', 'tmp_lahir', 'alamat', 'kd_prop', 'kd_kab', 'kd_kec', 'kd_kel'],
                include: [{
                    model: kelurahan,
                    as: 'kelurahan',
                }]
            })
            console.log(JSON.stringify(findpx, null, 2))
            let newIdentitas = {
                nik: findpx.no_ktp,
                no_bpjs: findpx.no_peserta,
                name: findpx.nm_pasien,
                gender: findpx.jk === 'P' ? 'female' : 'male',
                birthDate: findpx.tgl_lahir,
                addressLine: findpx.alamat,
                provinceCode: String(findpx.kd_prop),
            }
            try {
                const kode_kab = await getMasterData('cities?province_codes', findpx.kd_prop)
                // console.log(JSON.stringify(kode_kab.data, null, 2))
                const cities = kode_kab.data.find(item => item.bps_code == findpx.kd_kab)
                newIdentitas.city = cities.name
                newIdentitas.cityCode = cities.code
                const kode_kec = await getMasterData('districts?city_codes', cities.code)
                const district = kode_kec.data.find(item => item.bps_code == findpx.kd_kec)
                console.log(district.name)
                newIdentitas.districtCode = district.code
                const kode_kel = await getMasterData('sub-districts?district_codes', district.code)
                const village = kode_kel.data.find(item => item.name.toLowerCase().replaceAll(" ", "") == findpx.kelurahan.nm_kel.toLowerCase().replaceAll(" ", ""))
                console.log(kode_kel)
                console.log(village)
                newIdentitas.villageCode = village.code
                console.log(newIdentitas)

            } catch (error) {
                console.log(error)
                await client.sAdd('nik:uncomplite', findpx.no_ktp);
                continue
            }
            let dataNewPatientSatusehat = new PatientSatusehat(newIdentitas)
            console.log(JSON.stringify(dataNewPatientSatusehat, null, 4));
            let kirimDataPasien = await fetchSatusehat("POST", "/Patient", dataNewPatientSatusehat)
            console.log(JSON.stringify(kirimDataPasien, null, 2))
            if (kirimDataPasien.total == 0) {
                console.log("ERROR")
                console.log(kirimDataPasien)
                await client.sAdd('nik:error', findpx.no_ktp);
                continue
            } else {
                let simpan = await Patient.create(kirimDataPasien);
                console.log(simpan)
                let hapus = await client.del(`satusehat:null:Patient:${x}`);
                console.log(hapus)
                continue
                // 'satusehat:null:Patient:'
            }
            return
        }
    }
}
async function kabirasiKab(code) {
    let kode_kab = await getMasterData('cities?province_codes', code)
    console.log(kode_kab.data)
    let data = kode_kab.data.map(item => ({
        ...item,
        name: item.name
            // .replace(/^Kab\.\s*/, "Kabupaten ")
            .replace(/^Kab\.\s*/i, "Kabupaten ")
            .replace(/\b(Adm|Kep)\.\s*/gi, "")
            .replace(/\s+/g, " ")
            .toUpperCase()
    }));
    for (let x of data) {
        console.log(x)
        let bynameKab = await kabupaten.findOne({
            where: { nm_kab: x.name }
        })
        console.log(bynameKab)
        if (bynameKab == null) {
            let create = await kabupaten.create({
                kd_kab: x.bps_code,
                nm_kab: x.name
            })
            console.log('create', create)
            continue
        }
        if (x.bps_code == bynameKab.dataValues.kd_kab) {
            console.log("sama")
            continue
        }

        let statusUpdate = await kabupaten.update(
            { kd_kab: x.bps_code },
            { where: { nm_kab: x.name } }
        )
        if (statusUpdate[0] == 1) {
            console.log("Updated kd_kab to", x.bps_code)
            continue
        }
        console.log('Selesai?')


        return

    }

}
// kabirasiKab('18')
async function kabirasiKec(code) {
    let kode_kab = await getMasterData('districts?city_codes', code)
    console.log(kode_kab.data)
    let data = kode_kab.data.map(item => ({
        ...item,
        name: item.name
            // .replace(/^Kab\.\s*/, "Kabupaten ")
            .toUpperCase()
    }));
    for (let x of data) {
        console.log(x)
        let bynameKab = await kecamatan.findOne({
            where: { nm_kec: x.name }
        })
        console.log(bynameKab)
        if (bynameKab == null) {
            let create = await kecamatan.create({
                kd_kec: x.bps_code,
                nm_kec: x.name
            })
            console.log('create', create)
            continue
        }
        if (x.bps_code == bynameKab.dataValues.kd_kec) {
            console.log("sama")
            continue
        }
        else {

            console.log("TIDAK SAMA")
            return
        }

        // let statusUpdate = await kecamatan.update(
        //     { kd_kec: x.bps_code },
        //     { where: { nm_kec: x.name } }
        // )
        // if (statusUpdate[0] == 1) {
        //     console.log("Updated kec to", x.bps_code)
        //     continue
        // }
        console.log('Selesai?')


        return

    }
}
// kabirasiKec('3322')
module.exports = {
    findPx,
    PxNull,
    createPx
}
