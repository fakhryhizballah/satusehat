'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class permintaan_lab extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      permintaan_lab.hasMany(models.permintaan_detail_permintaan_lab, {
        foreignKey: 'noorder',
        as: 'permintaan_detail_permintaan_lab',
      })
      permintaan_lab.belongsTo(models.pegawai,
        {
          foreignKey: 'dokter_perujuk',
          as: 'pegawai'
        }
      )
    }

  }
  permintaan_lab.init({
    noorder: {
      type: DataTypes.STRING(15),
      primaryKey: true,
    },
    no_rawat: {
      type: DataTypes.STRING(17),
      field: 'no_rawat',
    },
    tgl_permintaan: {
      type: DataTypes.DATEONLY,
      field: 'tgl_permintaan',
    },
    jam_permintaan: {
      type: DataTypes.TIME,
      field: 'jam_permintaan',
    },
    tgl_sampel: {
      type: DataTypes.DATEONLY,
      field: 'tgl_sampel',
    },
    jam_sampel: {
      type: DataTypes.TIME,
      field: 'jam_sampel',
    },
    tgl_hasil: {
      type: DataTypes.DATEONLY,
      field: 'tgl_hasil',
    },
    jam_hasil: {
      type: DataTypes.TIME,
      field: 'jam_hasil',
    },
    dokter_perujuk: {
      type: DataTypes.STRING(20),
      field: 'dokter_perujuk',
    },
    status: {
      type: DataTypes.ENUM('ralan', 'ranap'),
    },
    informasi_tambahan: {
      type: DataTypes.STRING(60),
      field: 'informasi_tambahan',
    },
    diagnosa_klinis: {
      type: DataTypes.STRING(80),
      field: 'diagnosa_klinis',
    },
  }, {
    sequelize,
    modelName: 'permintaan_lab',
    tableName: 'permintaan_lab',
    timestamps: false,
    createdAt: false,
    updatedAt: false,
  });
  return permintaan_lab;
};