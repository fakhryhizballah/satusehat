const Encounter = require("../modelsMongoose/Encounter");
const PatientAllergyIntolerance = require("../template/AllergyIntolerance");
const { fetchSatusehatBatch } = require("../helpersfetch/satusehat");
const { getPractitioner } = require("./identitas");
const { convertToISO2 } = require("../helpers/");