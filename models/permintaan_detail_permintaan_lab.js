'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class permintaan_detail_permintaan_lab extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      permintaan_detail_permintaan_lab.belongsTo(models.template_laboratorium, {
        foreignKey: "id_template",
        as: 'template_laboratorium'

      })
    }

  }
  permintaan_detail_permintaan_lab.init({
    noorder: {
      type: DataTypes.STRING(15),
      primaryKey: true,
    },
    kd_jenis_prw: {
      type: DataTypes.STRING(15),
      primaryKey: true,
    },
    id_template: {
      type: DataTypes.INTEGER,
      primaryKey: true,
    },
    stts_bayar: {
      type: DataTypes.ENUM('Sudah', 'Belum'),
      field: 'stts_bayar',
    },
  }, {
    sequelize,
    modelName: 'permintaan_detail_permintaan_lab',
    tableName: 'permintaan_detail_permintaan_lab',
    timestamps: false,
    createdAt: false,
    updatedAt: false,
  });
  return permintaan_detail_permintaan_lab;
};