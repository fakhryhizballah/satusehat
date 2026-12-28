'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class penilaian_medis_ralan extends Model {
    /**
     * Helper method for defining associations.
     * This method is not part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      penilaian_medis_ralan.belongsTo(models.pegawai, {
        as: 'dokter',
        foreignKey: 'kd_dokter',
        sourceKey: 'nik',
      });
    }

  }
  penilaian_medis_ralan.init({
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
    gigi: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    tht: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    thoraks: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    abdomen: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    genital: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    ekstremitas: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    kulit: DataTypes.ENUM('Normal', 'Abnormal', 'Tidak Diperiksa'),
    ket_fisik: DataTypes.TEXT,
    ket_lokalis: DataTypes.TEXT,
    penunjang: DataTypes.TEXT,
    diagnosis: DataTypes.STRING,
    tata: DataTypes.TEXT,
    konsulrujuk: DataTypes.STRING,
  }, {
    sequelize,
    modelName: 'penilaian_medis_ralan',
    tableName: 'penilaian_medis_ralan',
    timestamps: false,
    createdAt: false,
    updatedAt: false,
  });
  return penilaian_medis_ralan;
};
