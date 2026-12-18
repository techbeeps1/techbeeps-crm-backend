const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");
const uploadDocumentController = require("../controllers/uploadDocumentController");
const Document = require("../models/document");
const authMiddleware = require("../middlewares/authMiddlerware");
const {
  validateUploadFile,
  sanitizeStorageKey,
  canAccessDocument,
} = require("../utils/uploadSecurityUtil");

router.use(authMiddleware);

const { Upload } = require("@aws-sdk/lib-storage");
const { S3Client } = require("@aws-sdk/client-s3");

// S3 v3 client
const s3Client = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ACCOUNT_ID ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined,
  credentials: {
    accessKeyId: (process.env.R2_ACCESS_KEY_ID || "").trim(),
    secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || "").trim(),
  },
});

// Multer memory storage with 10MB file size limit + strict file type allow-list (UM3-037)
const multer = require("multer");
const MAX_FILE_SIZE_MB = 10;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024; // 10 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
  },
  fileFilter: (req, file, cb) => {
    const check = validateUploadFile(file, { kind: "document" });
    if (!check.valid) {
      const err = new Error(check.message);
      err.code = "INVALID_FILE_TYPE";
      return cb(err);
    }
    return cb(null, true);
  },
});

// Middleware wrapper to handle Multer & file type validation errors cleanly
const handleMulterUpload = (req, res, next) => {
  upload.single("file")(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
          status: false,
          error: "FILE_TOO_LARGE",
          msg: `File size exceeds the maximum allowed limit of ${MAX_FILE_SIZE_MB} MB. Please select a smaller file.`,
        });
      }
      return res.status(400).json({ status: false, error: err.code || "UPLOAD_ERROR", msg: err.message });
    } else if (err) {
      return res.status(400).json({
        status: false,
        error: err.code || "INVALID_FILE_TYPE",
        msg: err.message,
      });
    }
    next();
  });
};

router.post("/uploadDocument", handleMulterUpload, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ status: false, msg: "No file uploaded" });
    }

    if (req.file.size > MAX_FILE_SIZE_BYTES) {
      return res.status(400).json({
        status: false,
        error: "FILE_TOO_LARGE",
        msg: `File size exceeds the maximum allowed limit of ${MAX_FILE_SIZE_MB} MB`,
      });
    }

    const typeCheck = validateUploadFile(req.file, { kind: "document" });
    if (!typeCheck.valid) {
      return res.status(400).json({
        status: false,
        error: "INVALID_FILE_TYPE",
        msg: typeCheck.message,
      });
    }

    const scopeDoc = {
      customer: req.body.customer || undefined,
      email: req.body.email || undefined,
      isEmployee: req.body.isEmployee || undefined,
    };
    const allowed = await canAccessDocument(req.user, scopeDoc, "write");
    if (!allowed) {
      return res.status(403).json({
        status: false,
        error: "FORBIDDEN",
        msg: "You are not authorized to upload documents for this record.",
      });
    }

    if (req.body.customer && !mongoose.Types.ObjectId.isValid(req.body.customer)) {
      return res.status(400).json({
        status: false,
        error: "INVALID_CUSTOMER_ID",
        msg: "Invalid customer identifier.",
      });
    }

    const safeKey = sanitizeStorageKey(req.file.originalname, "documents");

    const uploadFile = new Upload({
      client: s3Client,
      params: {
        Bucket: process.env.R2_BUCKET_NAME,
        Key: safeKey,
        Body: req.file.buffer,
        ContentType: typeCheck.mime,
        ContentDisposition: "attachment",
      },
    });

    const result = await uploadFile.done();
    const storedKey = result?.Key && !String(result.Key).includes("..") ? result.Key : safeKey;

    let document = new Document();
    if (req.body.customer) {
      document.customer = req.body.customer;
    }
    if (req.body.email && req.body.isEmployee) {
      document.email = String(req.body.email).trim().toLowerCase();
      document.isEmployee = String(req.body.isEmployee);
    }
    // UM3-037: Store private object key rather than leaking raw public URLs
    document.path = storedKey;
    document.name = storedKey;
    document.fileName = String(req.body.fileName || req.file.originalname || "document").trim().slice(0, 200);
    document.documentType = String(req.body.documentType || "").trim().slice(0, 100);

    const data = await document.save();
    return res.status(200).json({
      status: true,
      msg: "File uploaded to private storage successfully",
      data: {
        _id: data._id,
        Key: storedKey,
        key: storedKey,
        fileName: data.fileName,
        documentType: data.documentType,
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      status: false,
      msg: "Upload failed",
    });
  }
});

// Scope authorization middleware for documentList on HTTP routes
const authorizeDocumentList = async (req, res, next) => {
  const { customer, email, isEmployee } = req.query || {};
  if (!customer && !(email && isEmployee)) {
    return res.status(400).json({
      status: false,
      error: "MISSING_SCOPE",
      message: "Provide customer or employee email scope to list documents.",
    });
  }
  if (customer && !mongoose.Types.ObjectId.isValid(customer)) {
    return res.status(400).json({ status: false, error: "INVALID_CUSTOMER_ID", message: "Invalid customer ID." });
  }
  const allowed = await canAccessDocument(req.user, { customer, email, isEmployee }, "read");
  if (!allowed) {
    return res.status(403).json({ status: false, error: "FORBIDDEN", message: "Not authorized to view these documents." });
  }
  return next();
};

router.get("/documentList", authorizeDocumentList, uploadDocumentController.documentList);
router.get("/document/presigned/:id", uploadDocumentController.getPresignedUrl);
router.get("/document/stream/:id", uploadDocumentController.streamDocument);
router.delete("/documents/:id", uploadDocumentController.deleteDocument);
router.get("/document/:filename(*)", uploadDocumentController.downloadFile);

module.exports = router;
