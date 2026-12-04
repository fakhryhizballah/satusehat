'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class template_laboratorium extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
    }

  }
  template_laboratorium.init({
    id_template: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      field: 'id_template',
      autoIncrement: true,
    },
    kd_jenis_prw: {
      type: DataTypes.STRING(15),
      field: 'kd_jenis_prw',
    },
    Pemeriksaan: {
      type: DataTypes.STRING(200),
    },
    satuan: {
      type: DataTypes.STRING(20),
    },
    nilai_rujukan_ld: {
      type: DataTypes.STRING(255),
      field: 'nilai_rujukan_ld',
    },
    nilai_rujukan_la: {
      type: DataTypes.STRING(1000),
      field: 'nilai_rujukan_la',
    },
    nilai_rujukan_pd: {
      type: DataTypes.STRING(255),
      field: 'nilai_rujukan_pd',
    },
    nilai_rujukan_pa: {
      type: DataTypes.STRING(1000),
      field: 'nilai_rujukan_pa',
    },
    bagian_rs: DataTypes.DOUBLE,
    bhp: DataTypes.DOUBLE,
    bagian_perujuk: DataTypes.DOUBLE,
    bagian_dokter: DataTypes.DOUBLE,
    bagian_laborat: DataTypes.DOUBLE,
    kso: DataTypes.DOUBLE,
    menejemen: DataTypes.DOUBLE,
    biaya_item: DataTypes.DOUBLE,
    urut: {
      type: DataTypes.INTEGER(4),
      field: 'urut',
    },

    // createdAt: { type: DataTypes.DATE, field: 'created_at' },
    // updatedAt: { type: DataTypes.DATE, field: 'updated_at' },
    // If don't want createdAt
  }, {
    sequelize,
    modelName: 'template_laboratorium',
    tableName: 'template_laboratorium',
    timestamps: false,
    createdAt: false,
    updatedAt: false,



  });
  return template_laboratorium;
};