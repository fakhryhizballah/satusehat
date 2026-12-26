'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class saran_kesan_lab extends Model {
    static associate(models) {
      // define association here
        saran_kesan_lab.belongsTo(models.permintaan_lab,{
            foreignKey: 'no_rawat',
            targetKey: 'no_rawat',
            as:'permintaan_lab',
            constraints: false
        })
    }
  }
  saran_kesan_lab.init({
    no_rawat: {
      type: DataTypes.STRING(17),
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
    saran: {
      type: DataTypes.STRING(700),
    },
    kesan: {
      type: DataTypes.STRING(700),
    },
  }, {
    sequelize,
    modelName: 'saran_kesan_lab',
    tableName: 'saran_kesan_lab',
    timestamps: false,
    createdAt: false,
    updatedAt: false,
  });
  return saran_kesan_lab;
};