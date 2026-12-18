const multer = require("multer");
const path = require("path");
const fs = require("fs");
const CompanyDetails = require("../models/companyModel");
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { validateUploadFile, sanitizeStorageKey } = require('../utils/uploadSecurityUtil');

let s3Client = null;
if (process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY) {
  try {
    s3Client = new S3Client({
      region: "auto",
      endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      },
    });
  } catch (err) {
    console.error("Failed to initialize S3Client for R2:", err.message);
  }
}

const storage = multer.memoryStorage();
const upload = multer({
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
  },
  fileFilter: (req, file, cb) => {
    const check = validateUploadFile(file, { kind: 'logo' });
    if (!check.valid) {
      return cb(new Error(check.message));
    }
    return cb(null, true);
  },
});

exports.uploadLogo = async (req, res) => {
  upload.single("logo")(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ message: "No file uploaded" });
    }

    try {
      let fileUrl = '';
      const uploadsDir = path.join(__dirname, '../uploads');
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }

      const typeCheck = validateUploadFile(req.file, { kind: 'logo' });
      if (!typeCheck.valid) {
        return res.status(400).json({ error: typeCheck.message, message: typeCheck.message });
      }
      const ext = typeCheck.ext || '.png';
      const localFileName = `logo_${Date.now()}${ext}`;
      fs.writeFileSync(path.join(uploadsDir, localFileName), req.file.buffer);
      fs.writeFileSync(path.join(uploadsDir, 'logo.png'), req.file.buffer);
      fileUrl = `/uploads/${localFileName}`;

      // If R2 credentials exist, upload to Cloudflare R2 cloud storage
      if (s3Client && process.env.R2_BUCKET_NAME) {
        try {
          const r2FileName = sanitizeStorageKey(req.file.originalname || 'logo.png', 'logos');
          const uploadParams = {
            Bucket: process.env.R2_BUCKET_NAME,
            Key: r2FileName,
            Body: req.file.buffer,
            ContentType: typeCheck.mime || 'image/png',
          };
          const command = new PutObjectCommand(uploadParams);
          await s3Client.send(command);
          if (process.env.R2_PUBLIC_ASSETS_URL) {
            fileUrl = `${process.env.R2_PUBLIC_ASSETS_URL.replace(/\/+$/, '')}/${r2FileName}`;
          }
        } catch (r2Err) {
          console.warn("R2 upload skipped/failed, using local storage:", r2Err.message);
        }
      }

      // Save logoUrl in CompanyDetails database
      let company = await CompanyDetails.findOne();
      if (!company) {
        company = new CompanyDetails();
      }
      company.logoUrl = fileUrl;
      await company.save();

      return res.status(200).json({
        message: "Logo uploaded successfully",
        fileUrl,
        logoUrl: fileUrl,
      });
    } catch (error) {
      console.error("Error saving uploaded logo:", error);
      return res.status(500).json({
        message: "Error uploading logo",
        error: error.message,
      });
    }
  });
};

// Get Company Details
exports.getCompanyDetails = async (req, res) => {
  try {
    let company = await CompanyDetails.findOne();
    if (!company) {
      company = await CompanyDetails.create({
        companyName: 'Universal Movers B.V.',
        companyAddress: '',
        companyPostalCode: '',
        companyState: '',
        companyCountry: 'Netherlands',
        companyEmail: process.env.SMTP_USER || '',
        companyPhone: '',
        companyWebsite: '',
        companyRegNumber: '',
        companyVatNumber: '',
        companyTaxNumber: '',
        kvkNumber: '',
        btwNumber: '',
        bankName: '',
        iban: '',
        bic: '',
        logoUrl: ''
      });
    }
    const compObj = company.toObject ? company.toObject() : { ...company };
    compObj.kvkNumber = compObj.kvkNumber || compObj.companyRegNumber || '';
    compObj.btwNumber = compObj.btwNumber || compObj.companyVatNumber || compObj.companyTaxNumber || '';
    compObj.companyRegNumber = compObj.kvkNumber;
    compObj.companyVatNumber = compObj.btwNumber;
    compObj.companyTaxNumber = compObj.btwNumber;
    compObj.companyPostalCode = compObj.companyPostalCode || compObj.postcode || '';
    compObj.bankName = compObj.bankName || '';
    compObj.iban = compObj.iban || '';
    compObj.bic = compObj.bic || '';
    res.status(200).json(compObj);
  } catch (error) {
    res.status(500).json({ message: "Server Error" });
  }
};

// Add or Update Company Details
exports.saveCompanyDetails = async (req, res) => {
  try {
    const {
      companyName,
      companyAddress,
      companyPostalCode,
      postcode,
      companyState,
      companyCountry,
      companyEmail,
      companyPhone,
      companyWebsite,
      companyTaxNumber,
      companyVatNumber,
      companyRegNumber,
      kvkNumber,
      btwNumber,
      bankName,
      iban,
      bic,
      logoUrl,
    } = req.body;

    const resolvedKvk = companyRegNumber !== undefined ? companyRegNumber : (kvkNumber !== undefined ? kvkNumber : '');
    const resolvedBtw = companyVatNumber !== undefined ? companyVatNumber : (companyTaxNumber !== undefined ? companyTaxNumber : (btwNumber !== undefined ? btwNumber : ''));
    const resolvedPostalCode = companyPostalCode !== undefined ? companyPostalCode : (postcode !== undefined ? postcode : '');
    const resolvedBank = bankName !== undefined ? bankName : '';
    const resolvedIban = iban !== undefined ? iban : '';
    const resolvedBic = bic !== undefined ? bic : '';

    let company = await CompanyDetails.findOne();
    if (company) {
      if (companyName !== undefined) company.companyName = companyName;
      if (companyAddress !== undefined) company.companyAddress = companyAddress;
      if (companyPostalCode !== undefined || postcode !== undefined) company.companyPostalCode = resolvedPostalCode;
      if (companyState !== undefined) company.companyState = companyState;
      if (companyCountry !== undefined) company.companyCountry = companyCountry;
      if (companyEmail !== undefined) company.companyEmail = companyEmail;
      if (companyPhone !== undefined) company.companyPhone = companyPhone;
      if (companyWebsite !== undefined) company.companyWebsite = companyWebsite;
      if (kvkNumber !== undefined || companyRegNumber !== undefined) {
        company.companyRegNumber = resolvedKvk;
        company.kvkNumber = resolvedKvk;
      }
      if (btwNumber !== undefined || companyVatNumber !== undefined || companyTaxNumber !== undefined) {
        company.companyTaxNumber = resolvedBtw;
        company.companyVatNumber = resolvedBtw;
        company.btwNumber = resolvedBtw;
      }
      if (bankName !== undefined) company.bankName = resolvedBank;
      if (iban !== undefined) company.iban = resolvedIban;
      if (bic !== undefined) company.bic = resolvedBic;
      if (logoUrl !== undefined) company.logoUrl = logoUrl;
    } else {
      company = new CompanyDetails({
        companyName,
        companyAddress,
        companyPostalCode: resolvedPostalCode,
        companyState,
        companyCountry,
        companyEmail,
        companyPhone,
        companyWebsite,
        companyTaxNumber: resolvedBtw,
        companyVatNumber: resolvedBtw,
        companyRegNumber: resolvedKvk,
        kvkNumber: resolvedKvk,
        btwNumber: resolvedBtw,
        bankName: resolvedBank,
        iban: resolvedIban,
        bic: resolvedBic,
        logoUrl,
      });
    }
    await company.save();
    res.status(200).json({ message: "Company details saved successfully", company });
  } catch (error) {
    res.status(500).json({ message: "Server Error" });
  }
};
