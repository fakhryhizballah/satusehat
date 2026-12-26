require('dotenv').config()
const axios = require('axios');
const qs = require('qs');
const { createClient } = require("redis");
const { convertToISO2, convertToISO3 } = require("../helpers/");
const { getlisttask } = require("../helpersfetch/bpjs");
const { satu_sehat_encounter, referensi_mobilejkn_bpjs_taskid } = require("../models");
const { Op } = require("sequelize");
const getRandomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const REDIS_DB = process.env.REDIS_DB || 0;

const client = createClient({
    password: process.env.REDIS_PASSWORD,
    socket: {
        host: process.env.REDIS_URL,
        port: process.env.REDIS_URL_PORT,
    },
    database: REDIS_DB, // letakkan di sini, bukan dalam socket
});
client.connect();


async function auth() {
    let rand = Math.floor(Math.random() * 10) + 1;
    let authData = await client.json.get('satusehat:auth:' + rand);
    if (!authData) {
        let data = qs.stringify({
            'client_id': `${process.env.CLIENT_ID_SATUSEHAT}`,
            'client_secret': `${process.env.CLIENT_SECRET_SATUSEHAT}`,
        });
        let config = {
            method: 'post',
            maxBodyLength: Infinity,
            url: 'https://api-satusehat.kemkes.go.id/oauth2/v1/accesstoken?grant_type=client_credentials',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            data: data
        };
        try {
            const response = await axios(config);
            // console.log(response.data);
            await client.json.set('satusehat:auth:' + rand, '$', response.data);
            await client.expire('satusehat:auth:' + rand, 12600);
            await new Promise(resolve => setTimeout(resolve, 2000));
            return response.data;
        }
        catch (error) {
            console.log(error);
        }
    }
    return authData;

}
// auth();
// async function fetchSatusehat(method, patch, data) {
//     let authData = await auth();
//     let config = {
//         method: method,
//         maxBodyLength: Infinity,
//         url: `${process.env.URL_SATUSEHAT}${patch}`,
//         headers: {
//             'Authorization': `Bearer ${authData.access_token}`
//         },
//         data: data
//     };
//     try {
//         const response = await axios(config);
//         // let random = getRandomInt(500, 1000);
//         // console.log("fetchSatusehat", random, method, patch);
//         // await new Promise(resolve => setTimeout(resolve, random));
//         return response.data;
//     }
//     catch (error) {
//         // console.log(error);
//         // await new Promise(resolve => setTimeout(resolve, 1000));
//         console.log(error.response.status, method, patch);
//         console.log(JSON.stringify(error.response.data));
//         return {
//             total: 0,
//             response: error.response.data
//         };
//     }
// }
async function fetchSatusehat(method, patch, data, retries = 3) {
    const authData = await auth();
    const config = {
        method: method,
        maxBodyLength: Infinity,
        url: `${process.env.URL_SATUSEHAT}${patch}`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`
        },
        data: data
    };

    try {
        const response = await axios(config);
        return response.data;
    } catch (error) {
        const status = error.response?.status;
        const responseData = error.response?.data;

        if (status === 429 && retries > 0) {
            const retryAfterHeader = error.response?.headers?.['retry-after'];
            const waitTimeMs = retryAfterHeader
                ? parseInt(retryAfterHeader, 10) * 1000
                : 30000;

            console.warn(`Rate limit (429) [${method} ${patch}]. Mengulang dalam ${waitTimeMs / 1000} detik... (Sisa percobaan: ${retries})`);
            await delay(waitTimeMs);

            return fetchSatusehat(method, patch, data, retries - 1);
        }

        console.log(status || error.message, method, patch);
        if (responseData) {
            console.log(JSON.stringify(responseData));
        }

        return {
            total: 0,
            response: responseData || error.message
        };
    }
}
// async function fetchSatusehatPatch(method, patch, data) {
//     let authData = await auth();
//     let config = {
//         method: method,
//         maxBodyLength: Infinity,
//         url: `${process.env.URL_SATUSEHAT}/${patch}`,
//         headers: {
//             'Authorization': `Bearer ${authData.access_token}`,
//             'Content-Type': 'application/json-patch+json'
//         },
//         data: data
//     };
//     try {
//         const response = await axios(config);
//         return response.data;
//     }
//     catch (error) {
//         console.log(error.response.status);
//         console.log(JSON.stringify(error.response.data));
//         return {
//             total: 0,
//             response: error.response.data
//         };
//     }
// }

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchSatusehatPatch(method, patch, data, retries = 3) {
    const authData = await auth();
    const config = {
        method: method,
        maxBodyLength: Infinity,
        url: `${process.env.URL_SATUSEHAT}/${patch}`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json-patch+json'
        },
        data: data
    };

    try {
        const response = await axios(config);
        return response.data;
    } catch (error) {
        const status = error.response?.status;
        const responseData = error.response?.data;

        if (status === 429 && retries > 0) {
            // Cek header Retry-After (dalam detik), jika tidak ada default ke 30 detik
            const retryAfterHeader = error.response?.headers?.['retry-after'];
            const waitTimeMs = retryAfterHeader
                ? parseInt(retryAfterHeader, 10) * 1000
                : 30000;

            console.warn(`Rate limit (429) terdeteksi. Mengulang dalam ${waitTimeMs / 1000} detik... (Sisa percobaan: ${retries})`);
            await delay(waitTimeMs);

            return fetchSatusehatPatch(method, patch, data, retries - 1);
        }

        console.error('Error Status:', status || error.message);
        if (responseData) {
            console.error('Error Data:', JSON.stringify(responseData));
        }

        return {
            total: 0,
            response: responseData || error.message
        };
    }
}

async function fetchSatusehatBatch(method, data, retryCount = 0) {
    const MAX_RETRIES = 3; // Batas maksimal percobaan ulang agar tidak infinite loop
    const RETRY_DELAY = 30000; // 10 detik dalam milidetik

    let authData = await auth();
    // data = JSON.stringify(data);
    // JANGAN timpa variabel 'data' asli! Gunakan variabel baru 'payload'
    const payload = typeof data === 'string' ? data : JSON.stringify(data);

    let config = {
        method: method,
        maxBodyLength: Infinity,
        url: `${process.env.URL_SATUSEHAT}`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json'
        },
        // data: data
        data: payload 
    };
    try {
        const response = await axios(config);
        // let random = getRandomInt(100, 1000);
        // console.log("fetchSatusehatBatch", random, method);
        // await new Promise(resolve => setTimeout(resolve, random));
        return response.data;
    }
    catch (error) {
        console.log(error.response.status, "fetchSatusehatBatch");
        console.log(JSON.stringify(error.response.data));
        // 1. Tangani Error 429 (Rate Limit)
        const status = error.response?.status;
        if (status === 429 && retryCount < MAX_RETRIES) {
            console.log(`Terkena Rate Limit (429). Mencoba kirim ulang dalam 10 detik... (Percobaan ke-${retryCount + 1})`);

            // Jeda 10 detik
            await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));

            // Panggil ulang fungsi ini dengan data asli (sebelum di-stringify ulang)
            return fetchSatusehatBatch(method, data, retryCount + 1);
        }

        // 2. Tangani error lain atau jika batas retry sudah habis
        // Menggunakan optional chaining (?.) agar tidak crash jika struktur JSON bukan FHIR OperationOutcome
        const issueCode = responseData?.issue?.[0]?.code
            || responseData?.fault?.detail?.errorcode
            || 'UNKNOWN_ERROR';

        return {
            total: 0,
            response: error.response.data,
            issue: issueCode
        };
    }
}

async function fetchKFH(keyword) {
    let authData = await auth();
    let config = {
        method: 'GET',
        maxBodyLength: Infinity,
        url: `https://api-satusehat.kemkes.go.id/kfa-v2/products/all?page=1&size=100&product_type=farmasi&keyword=${keyword}`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`
        }
    };
    try {
        const response = await axios(config);
        return response.data;
    }
    catch (error) {
        console.log(error);
        return {
            total: 0,
            response: error.response.data
        };
    }
}

async function getEncounterbyID(id) {
    let authData = await auth();
    let config = {
        method: 'get',
        maxBodyLength: Infinity,
        url: `${process.env.URL_SATUSEHAT}/Encounter/${id}`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`
        }
    };
    try {
        const response = await axios(config);
        // console.log(response.data);
        return response.data;
    }
    catch (error) {
        console.log(error);
    }
}

// 6172016609010003
// P01384567978

async function getEncounterbySubject(subject) {
    let authData = await auth();
    let config = {
        method: 'get',
        maxBodyLength: Infinity,
        url: `${process.env.URL_SATUSEHAT}/Encounter?subject=${subject}`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`
        }
    };
    try {
        const response = await axios(config);
        // console.log(response.data);
        return response.data;
    }
    catch (error) {
        console.log(error);
    }
}

// getEncounterbySubject('P01384567978');
async function getIHS(status, nik) {
    let getIHS = await client.json.get('satusehat:getIHS:' + status + ':' + nik);
    if (!getIHS) {
        let authData = await auth();
        let config = {
            method: 'get',
            maxBodyLength: Infinity,
            url: `${process.env.URL_SATUSEHAT}/${status}?identifier=https://fhir.kemkes.go.id/id/nik|${nik}`,
            headers: {
                'Authorization': `Bearer ${authData.access_token}`
            }
        };
        try {
            const response = await axios(config);
            // console.log(response.data.entry[0].resource);
            client.json.set('satusehat:getIHS:' + status + ':' + nik, '$', response.data);
            client.expire('satusehat:getIHS:' + status + ':' + nik, 604800 * 4);
            return response.data;
        }
        catch (error) {
            console.log(error);
        }
    }
    return getIHS;

}
async function getMasterData(params, id) {
    // https://api-satusehat.kemkes.go.id/masterdata/v1/cities?province_codes=61
    let authData = await auth();
    let config = {
        method: 'get',
        maxBodyLength: Infinity,
        url: `https://api-satusehat.kemkes.go.id/masterdata/v1/${params}=${id}`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`
        }
    };
    try {
        const response = await axios(config);
        // console.log(response.data.entry[0].resource);
        return response.data;
    }
    catch (error) {
        console.log(error);
    }
}
// getIHS('Patient', '6172016609010003');
// getIHS('Practitioner', '1271211711770003'); // dr

async function postEncouter(data, code) {
    let dataEX = {
        "resourceType": "Encounter",
        "status": "in-progress",
        "class": {
            "system": "http://terminology.hl7.org/CodeSystem/v3-ActCode",
            "code": code.id,
            "display": code.display
        },
    }
    try {
        let pxPatient = await getIHS('Patient', data.reg.pasien.no_ktp);
        if (pxPatient.entry.length == 0) {
            console.log('Patient not found');
            return undefined;
        }
        let subject = {
            "reference": "Patient/" + pxPatient.entry[0].resource.id,
            "display": data.reg.pasien.nm_pasien
        }
        dataEX.subject = subject;
    }
    catch (error) {
        console.log(error);
        return undefined
    }
    let get_taksid = await referensi_mobilejkn_bpjs_taskid.findAll({
        where: {
            taskid: {
                [Op.or]: [3, 4]
            },
            no_rawat: data.dataValues.no_rawat
        },
        attributes: ['taskid', 'waktu']
    })
    if (get_taksid.length < 2) {
        console.log('Belum Selsai');
        return undefined;
    }
    // console.log(get_taksid);
    let waktu3 = get_taksid[0].dataValues.waktu;
    let waktu4 = get_taksid[1].dataValues.waktu;


    let drPractitioner = await getIHS('Practitioner', data.reg.pegawai.no_ktp);
    let participant = [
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
                "reference": "Practitioner/" + drPractitioner.entry[0].resource.id,
                "display": drPractitioner.entry[0].resource.name[0].text
            }
        }
    ]
    dataEX.participant = participant;

    let period = {
        "start": waktu3,
        "end": waktu4
    }
    dataEX.period = period;
    let statusHistory = [
        {
            "status": "arrived",
            "period": {
                "start": waktu3,
                "end": waktu3
            }
        },
        {
            "status": "in-progress",
            "period": {
                "start": waktu3,
                "end": waktu4
            }
        },
    ]
    dataEX.statusHistory = statusHistory;
    let location = [
        {
            "location": {
                "reference": "Location/" + data.reg.satu_sehat_mapping_lokasi_ralan.id_lokasi_satusehat,
                "display": data.reg.poliklinik.nm_poli
            }
        }
    ]
    dataEX.location = location;

    let serviceProvider = {
        "reference": "Organization/" + process.env.Organization_id_SATUSEHAT,
    }
    dataEX.serviceProvider = serviceProvider;
    let identifier = [
        {
            "system": "http://sys-ids.kemkes.go.id/encounter/" + process.env.Organization_id_SATUSEHAT,
            "value": data.no_rawat
        }
    ]
    dataEX.identifier = identifier;
    // console.log(dataEX);
    dataEX = JSON.stringify(dataEX);
    let authData = await auth();
    let config = {
        method: 'post',
        maxBodyLength: Infinity,
        url: `${process.env.URL_SATUSEHAT}/Encounter`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json'
        },
        data: dataEX
    };
    try {
        const response = await axios(config);
        // console.log(response.data);
        await client.json.set('satusehat:Encounter:' + response.data.id, '$', response.data);
        await client.expire('satusehat:Encounter:' + response.data.id, 60 * 60 * 24);
        return response.data;
    }
    catch (error) {
        console.log(error);
        if (error.response && error.response.status === 400) {
            console.log("Bad Request: ", error.response.data);
            return undefined;
        } else {
            console.log(error);
        }
    }
}
async function updateEncounter(data, patch) {
    let authData = await auth();
    let config = {
        method: 'put',
        url: `${process.env.URL_SATUSEHAT}/${patch}`,
        maxBodyLength: Infinity,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json'
        },
        data: data
    };
    try {
        const response = await axios(config);
        console.log('update encounter ' + patch);
        await client.json.set('satusehat:Encounter:' + response.data.id, '$', response.data);
        await client.expire('satusehat:Encounter:' + response.data.id, 604800);
        // console.log(response);
        await satu_sehat_encounter.update({
            status: response.data.status,
            class: response.data.class.code,
        }, {
            where: {
                id_encounter: response.data.id
            }
        })
        return response;
    }
    catch (error) {
        // console.log(error);
        if (error.response && error.response.status === 400) {
            console.log("Bad Request: ", error.response.data);
            console.log(error.response.data.issue[0]);
        } else {
            console.log(error);
        }
        return undefined;
    }

}
async function postEncouter2(data, code) {
    let start_period = data.kamar_inap[[data.kamar_inap.length - 1]]
    if (start_period.stts_pulang === '-' && start_period.stts_pulang === 'Pindah Kamar') {
        return undefined
    }
    let dataEX = {
        "resourceType": "Encounter",
        "status": "in-progress",
        "class": {
            "system": "http://terminology.hl7.org/CodeSystem/v3-ActCode",
            "code": code.id,
            "display": code.display
        },
    }
    try {
        let pxPatient = await getIHS('Patient', data.pasien.no_ktp);
        // console.log(data.reg.pasien.no_ktp);
        if (pxPatient.entry.length == 0) {
            console.log('Patient not found');
            return;
        }
        let subject = {
            "reference": "Patient/" + pxPatient.entry[0].resource.id,
            "display": data.pasien.nm_pasien
        }
        dataEX.subject = subject;
    }
    catch (error) {
        console.log(error);
        return undefined
    }

    let drPractitioner = await getIHS('Practitioner', data.pegawai.no_ktp);
    let participant = [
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
                "reference": "Practitioner/" + drPractitioner.entry[0].resource.id,
                "display": data.pegawai.nama
            }
        }
    ]
    dataEX.participant = participant;
    let period = {
        "start": convertToISO2(data.kamar_inap[0].tgl_masuk + ' ' + data.kamar_inap[0].jam_masuk),
        "end": convertToISO2(data.kamar_inap[data.kamar_inap.length - 1].tgl_keluar + ' ' + data.kamar_inap[data.kamar_inap.length - 1].jam_keluar)
    }
    dataEX.period = period;

    let statusHistory = [
        {
            "status": "arrived",
            "period": {
                "start": convertToISO2(data.tgl_registrasi + ' ' + data.jam_reg), //"2022-06-14T07:00:00+07:00"
                "end": convertToISO2(data.kamar_inap[0].tgl_masuk + ' ' + data.kamar_inap[0].jam_masuk)
            }
        },
        {
            "status": "in-progress",
            "period": {
                "start": convertToISO2(data.kamar_inap[0].tgl_masuk + ' ' + data.kamar_inap[0].jam_masuk),
                "end": convertToISO2(data.kamar_inap[data.kamar_inap.length - 1].tgl_keluar + ' ' + data.kamar_inap[data.kamar_inap.length - 1].jam_keluar)
            }
        },
        // {
        //     "status": "finished",
        //     "period": {
        //         "start": convertToISO2(data.kamar_inap[data.kamar_inap.length - 1].tgl_keluar + ' ' + data.kamar_inap[data.kamar_inap.length - 1].jam_keluar),
        //         "end": convertToISO2(data.kamar_inap[data.kamar_inap.length - 1].tgl_keluar + ' ' + data.kamar_inap[data.kamar_inap.length - 1].jam_keluar)
        //     }
        // }
    ]
    dataEX.statusHistory = statusHistory;
    let location = [
        {
            "location": {
                "reference": "Location/" + data.satu_sehat_mapping_lokasi_ralan.id_lokasi_satusehat,
                "display": data.poliklinik.nm_poli
            }
        }
    ]
    dataEX.location = location;
    for (let i of data.kamar_inap) {
        let locat = {
            "location": {
                "reference": "Location/" + i.mapping_lokasi_ranap.id_lokasi_satusehat,
                "display": i.kd_kamar + ' - ' + i.kode_kamar.bangsal.nm_bangsal
            },
            period: {
                "start": convertToISO2(i.tgl_masuk + ' ' + i.jam_masuk),
                "end": convertToISO2(i.tgl_keluar + ' ' + i.jam_keluar)
            }
        }
        dataEX.location.push(locat);
    }
    let serviceProvider = {
        "reference": "Organization/" + process.env.Organization_id_SATUSEHAT,
    }
    dataEX.serviceProvider = serviceProvider;
    let identifier = [
        {
            "system": "http://sys-ids.kemkes.go.id/encounter/" + process.env.Organization_id_SATUSEHAT,
            "value": data.no_rawat
        }
    ]
    dataEX.identifier = identifier;
    console.log((JSON.stringify(dataEX, null, 2)));
    dataEX = JSON.stringify(dataEX);
    // return undefined
    let authData = await auth();
    let config = {
        method: 'post',
        maxBodyLength: Infinity,
        url: `${process.env.URL_SATUSEHAT}/Encounter`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json'
        },
        data: dataEX
    };
    try {
        const response = await axios(config);
        // console.log(response.data);
        return response.data;
    }
    catch (error) {
        console.log(error);
        if (error.response && error.response.status === 400) {
            console.log("Bad Request: ", error.response.data);
            return undefined;
        } else {
            console.log(error);
        }
    }
}

async function postData(data, patch) {
    let authData = await auth();
    let config = {
        method: 'post',
        url: `${process.env.URL_SATUSEHAT}/${patch}`,
        maxBodyLength: Infinity,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json'
        },
        data: data
    };
    try {
        const response = await axios(config);
        // console.log(response);
        return response;
    }
    catch (error) {
        // console.log(error);
        console.log(JSON.stringify(data, null, 2));
        if (error.response && error.response.status === 400) {
            console.log("Bad Request: ", error.response.data);
            console.log(error.response.data.issue[0]);
        } else {
            console.log(error);
        }
        return undefined;
    }
}
async function postObservation(code, subject, performer, encounter, effectiveDateTime, issued, valueQuantity) {
    let data = {
        "resourceType": "Observation",
        "status": "final",
        "category": [
            {
                "coding": [
                    {
                        "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                        "code": "vital-signs",
                        "display": "Vital Signs"
                    }
                ]
            }
        ]
    }
    data.code = code;
    data.subject = subject;
    data.performer = performer;
    data.encounter = encounter;
    data.effectiveDateTime = effectiveDateTime;
    data.issued = issued;
    data.valueQuantity = valueQuantity;
    let dataEX = JSON.stringify(data);
    console.log(dataEX);
    let authData = await auth();
    let config = {
        method: 'post',
        url: `${process.env.URL_SATUSEHAT}/Observation`,
        maxBodyLength: Infinity,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json'
        },
        data: dataEX
    };
    try {
        const response = await axios(config);
        console.log(response);
        return response;
    }
    catch (error) {
        console.log(error);
        if (error.response && error.response.status === 400) {
            console.log("Bad Request: ", error.response.data);
            return undefined;
        } else {
            console.log(error);
        }
    }
}
async function postObservationExam(subject, performer, encounter, effectiveDateTime, valueCodeableConcept) {
    let data = {
        "resourceType": "Observation",
        "status": "final",
        "category": [
            {
                "coding": [
                    {
                        "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                        "code": "exam",
                        "display": "Exam"
                    }
                ]
            }
        ],
        "code": {
            "coding": [
                {
                    "system": "http://snomed.info/sct",
                    "code": "1104441000000107",
                    "display": "ACVPU (Alert Confusion Voice Pain Unresponsive) scale score"
                }
            ]
        }
    }
    data.subject = subject;
    data.performer = performer;
    data.encounter = encounter;
    data.effectiveDateTime = effectiveDateTime;
    data.valueCodeableConcept = valueCodeableConcept;
    let dataEX = JSON.stringify(data);
    console.log(dataEX);
    let authData = await auth();
    let config = {
        method: 'post',
        url: `${process.env.URL_SATUSEHAT}/Observation`,
        maxBodyLength: Infinity,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json'
        },
        data: dataEX
    };
    try {
        const response = await axios(config);
        console.log(response);
        return response;
    }
    catch (error) {
        console.log(error);
        if (error.response && error.response.status === 400) {
            console.log("Bad Request: ", error.response.data);
            return undefined;
        } else {
            console.log(error);
        }
    }
}
async function postObservationTensi(code, subject, performer, encounter, effectiveDateTime, issued, component) {
    let data = {
        "resourceType": "Observation",
        "status": "final",
        "category": [
            {
                "coding": [
                    {
                        "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                        "code": "vital-signs",
                        "display": "Vital Signs"
                    }
                ]
            }
        ]
    }
    data.code = code;
    data.subject = subject;
    data.performer = performer;
    data.encounter = encounter;
    data.effectiveDateTime = effectiveDateTime;
    data.issued = issued;
    data.component = component;
    let dataEX = JSON.stringify(data);
    let authData = await auth();
    let config = {
        method: 'post',
        maxBodyLength: Infinity,
        url: `${process.env.URL_SATUSEHAT}/Observation`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json'
        },
        data: dataEX
    };
    try {
        const response = await axios(config);
        // console.log(response);
        return response.data;
    }
    catch (error) {
        console.log(error);
        if (error.response && error.response.status === 400) {
            console.log("Bad Request: ", error.response.data);
            return undefined;
        } else {
            console.log(error);
        }
    }
}
async function getEncounter(id) {
    let dataEncounter = await client.json.get('satusehat:Encounter:' + id);
    if (!dataEncounter) {
        let authData = await auth();
        let config = {
            method: 'get',
            url: `${process.env.URL_SATUSEHAT}/Encounter/${id}`,
            headers: {
                'Authorization': `Bearer ${authData.access_token}`,
                'Content-Type': 'application/json'
            }
        };
        try {
            const response = await axios(config);
            // console.log(response.data);
            await satu_sehat_encounter.update({
                status: response.data.status,
                class: response.data.class.code,
            }, {
                where: {
                    id_encounter: id
                }
            })
            console.log('get Encounter from api : ' + id);
            client.json.set('satusehat:Encounter:' + id, '$', response.data);
            client.expire('satusehat:Encounter:' + id, 604800);
            return response.data;
        }
        catch (error) {
            console.log(error);
            if (error.response && error.response.status === 400) {
                console.log("Bad Request: ", error.response.data);
                return undefined;
            } else {
                console.log(error);
            }
        }
    }
    else {
        console.log('get Encounter from redis : ' + id);
        return dataEncounter;
    }
}


async function getStatus(id, patch) {
    let authData = await auth();
    let config = {
        method: 'get',
        url: `${process.env.URL_SATUSEHAT}/${patch}?encounter=${id}`,
        headers: {
            'Authorization': `Bearer ${authData.access_token}`,
            'Content-Type': 'application/json'
        }
    };
    try {
        const response = await axios(config);
        // console.log(response.data);
        return response.data;
    }
    catch (error) {
        console.log(error);
        if (error.response && error.response.status === 400) {
            console.log("Bad Request: ", error.response.data);
            return undefined;
        } else {
            console.log(error);
        }
    }

}


module.exports = {
    getEncounterbyID,
    getEncounterbySubject,
    getIHS,
    postEncouter,
    updateEncounter,
    postEncouter2,
    postData,
    postObservation,
    postObservationExam,
    postObservationTensi,
    getEncounter,
    getStatus,
    fetchSatusehat,
    fetchSatusehatPatch,
    fetchSatusehatBatch,
    fetchKFH,
    getMasterData
}