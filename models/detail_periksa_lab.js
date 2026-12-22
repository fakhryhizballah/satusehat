'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class detail_periksa_lab extends Model {
    static associate(models) {
      // define association here
    }

  }
  detail_periksa_lab.init({
    no_rawat: {
      type: DataTypes.STRING(17),
      primaryKey: true,
    },
    kd_jenis_prw: {
      type: DataTypes.STRING(15),
      primaryKey: true,
    },
    tgl_periksa: {
      type: DataTypes.DATEONLY,
      primaryKey: true,
    },
    jam: {
      type: DataTypes.TIME,
      primaryKey: true,
    },
    id_template: {
      type: DataTypes.INTEGER,
      primaryKey: true,
    },
    nilai: {
      type: DataTypes.STRING(200),
    },
    nilai_rujukan: {
      type: DataTypes.STRING(255),
    },
    keterangan: {
      type: DataTypes.STRING(60),
    },
    bagian_rs: {
      type: DataTypes.DOUBLE,
    },
    bhp: {
      type: DataTypes.DOUBLE,
    },
    bagian_perujuk: {
      type: DataTypes.DOUBLE,
    },
    bagian_dokter: {
      type: DataTypes.DOUBLE,
    },
    bagian_laborat: {
      type: DataTypes.DOUBLE,
    },
    kso: {
      type: DataTypes.DOUBLE,
    },
    menejemen: {
      type: DataTypes.DOUBLE,
    },
    biaya_item: {
      type: DataTypes.DOUBLE,
    },
  }, {
    sequelize,
    modelName: 'detail_periksa_lab',
    tableName: 'detail_periksa_lab',
    timestamps: false,
    createdAt: false,
    updatedAt: false,
  });
  return detail_periksa_lab;
};