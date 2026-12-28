'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class penilaian_medis_ranap extends Model {
    /**
     * Helper method for defining associations.
     * This method is not part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      penilaian_medis_ranap.belongsTo(models.satu_sehat_encounter, {
        as: 'encounter',
        foreignKey: 'no_rawat',
      });
      penilaian_medis_ranap.belongsTo(models.pegawai, {
        as: 'dokter',
        foreignKey: 'kd_dokter',
        sourceKey: 'nik',
      });
    }

  }
  penilaian_medis_ranap.init({
    no_rawat: {
      type: DataTypes.STRING,
      primaryKey: true,
    },
    tanggal: DataTypes.DATE,
    kd_dokter: {
      type: DataTypes.STRING,
      field: 'kd_dokter',
    },
    anamnesis: DataTypes.ENUM('Autoanamnesis', 'Alloanamnesis'),
    hubungan: DataTypes.STRING,
    keluhan_utama: DataTypes.STRING,
    rps: DataTypes.STRING,
    rpd: DataTypes.STRING,
    rpk: DataTypes.STRING,
    rpo: DataTypes.STRING,
    alergi: DataTypes.STRING,
    keadaan: DataTypes.ENUM('Sehat', 'Sakit Ringan', 'Sakit Sedang', 'Sakit Berat'),
    gcs: DataTypes.STRING,
    kesadaran: DataTypes.ENUM('Compos Mentis', 'Apatis', 'Somnolen', 'Sopor', 'Koma'),
    td: DataTypes.STRING,
    nadi: DataTypes.STRING,
    rr: DataTypes.STRING,
    suhu: DataTypes.STRING,
    spo: DataTypes.STRING,
    bb: DataTypes.STRING,
    tb: DataTypes.STRING,
    kepala: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    mata: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    gigi: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    tht: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    thoraks: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    jantung: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    paru: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    abdomen: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    genital: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    ekstremitas: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    kulit: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    ket_fisik: DataTypes.TEXT,
    ket_lokalis: DataTypes.TEXT,
    lab: DataTypes.TEXT,
    rad: DataTypes.TEXT,
    penunjang: DataTypes.TEXT,
    diagnosis: DataTypes.STRING,
    tata: DataTypes.TEXT,
    edukasi: DataTypes.STRING,
  }, {
    sequelize,
    modelName: 'penilaian_medis_ranap',
    tableName: 'penilaian_medis_ranap',
    timestamps: false,
    createdAt: false,
    updatedAt: false,
  });
  return penilaian_medis_ranap;
};
