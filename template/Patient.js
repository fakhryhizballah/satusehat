/**
 * FHIR Patient Constructor (SATUSEHAT Kemenkes)
 * @param {Object} config - Konfigurasi data pasien
 * @param {string} config.nik - Nomor Induk Kependudukan (NIK) pasien
 * @param {string} [config.identifierSystem='https://fhir.kemkes.go.id/id/nik'] - System identifier pasien
 * @param {boolean} [config.active=true] - Status aktif pasien (default: true)
 * @param {string} config.name - Nama lengkap pasien sesuai KTP/identitas resmi
 * @param {string} config.gender - Jenis kelamin ('male' | 'female' | 'other' | 'unknown')
 * @param {string} config.birthDate - Tanggal lahir pasien (format: 'YYYY-MM-DD')
 * @param {boolean} [config.deceasedBoolean=false] - Status meninggal dunia (default: false)
 * @param {number} [config.multipleBirthInteger=0] - Urutan kelahiran kembar (default: 0)
 * @param {string} [config.addressLine] - Alamat jalan/dusun/RT/RW
 * @param {string} [config.city] - Nama kota/kabupaten
 * @param {string} [config.postalCode] - Kode pos
 * @param {string} [config.country='ID'] - Kode negara (default: 'ID')
 * @param {string} [config.provinceCode] - Kode provinsi Kemendagri (misal: '61')
 * @param {string} [config.cityCode] - Kode kota/kabupaten Kemendagri (misal: '6107')
 * @param {string} [config.districtCode] - Kode kecamatan Kemendagri (misal: '610701')
 * @param {string} [config.villageCode] - Kode kelurahan/desa Kemendagri (misal: '6107012004')
 * @param {string} [config.languageCode='id-ID'] - Kode bahasa BCP 47 (default: 'id-ID')
 * @param {string} [config.languageDisplay='Indonesian'] - Display bahasa (default: 'Indonesian')
 * @param {boolean} [config.languagePreferred=true] - Bahasa utama/pilihan (default: true)
 * @param {string} [config.citizenshipStatus='WNI'] - Status kewarganegaraan ('WNI' | 'WNA')
 */
function PatientSatusehat(config = {}) {
    this.resourceType = "Patient";

    this.meta = {
        profile: [
            "https://fhir.kemkes.go.id/r4/StructureDefinition/Patient"
        ]
    };

    this.identifier = [
        {
            use: "official",
            system: config.identifierSystem || "https://fhir.kemkes.go.id/id/nik",
            value: config.nik || ""
        }
    ];

    this.active = config.active !== undefined ? config.active : true;

    this.name = [
        {
            use: "official",
            text: config.name || ""
        }
    ];

    this.gender = config.gender || "unknown";
    this.birthDate = config.birthDate || "";
    this.deceasedBoolean = config.deceasedBoolean !== undefined ? config.deceasedBoolean : false;
    this.multipleBirthInteger = config.multipleBirthInteger !== undefined ? config.multipleBirthInteger : 0;

    // Bangun array address hanya jika ada data alamat yang diberikan
    if (config.addressLine || config.city || config.postalCode || config.provinceCode) {
        const addressObj = {
            use: "home",
            ...(config.addressLine && { line: Array.isArray(config.addressLine) ? config.addressLine : [config.addressLine] }),
            ...(config.city && { city: config.city }),
            // ...(config.postalCode && { postalCode: config.postalCode }),
            country: config.country || "ID"
        };

        const adminExtensions = [];
        if (config.provinceCode) adminExtensions.push({ url: "province", valueCode: config.provinceCode });
        if (config.cityCode) adminExtensions.push({ url: "city", valueCode: config.cityCode });
        if (config.districtCode) adminExtensions.push({ url: "district", valueCode: config.districtCode });
        if (config.villageCode) adminExtensions.push({ url: "village", valueCode: config.villageCode });

        if (adminExtensions.length > 0) {
            addressObj.extension = [
                {
                    url: "https://fhir.kemkes.go.id/r4/StructureDefinition/administrativeCode",
                    extension: adminExtensions
                }
            ];
        }

        this.address = [addressObj];
    }

    const langDisplay = config.languageDisplay || "Indonesian";
    this.communication = [
        {
            language: {
                coding: [
                    {
                        system: "urn:ietf:bcp:47",
                        code: config.languageCode || "id-ID",
                        display: langDisplay
                    }
                ],
                text: langDisplay
            },
            preferred: config.languagePreferred !== undefined ? config.languagePreferred : true
        }
    ];

    this.extension = [
        {
            url: "https://fhir.kemkes.go.id/r4/StructureDefinition/citizenshipStatus",
            valueCode: config.citizenshipStatus || "WNI"
        }
    ];
}

module.exports = { PatientSatusehat };