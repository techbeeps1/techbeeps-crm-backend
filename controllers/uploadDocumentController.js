const mongoose = require("mongoose");
const Document = require("../models/document");
const { S3Client, GetObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const {
  extractSafeStorageKey,
  canAccessDocument,
} = require("../utils/uploadSecurityUtil");

// Cloudflare R2 Client (Private Bucket configuration)
const s3Client = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ACCOUNT_ID ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined,
  forcePathStyle: true,
  credentials: {
    accessKeyId: (process.env.R2_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
  },
});

function getCappedPresignedExpiry(defaultSeconds = 900) {
  const parsed = parseInt(process.env.R2_PRESIGNED_EXPIRES_IN, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return defaultSeconds;
  // Cap presigned URL TTL to max 1 hour (3600s) for security
  return Math.min(3600, Math.max(30, parsed));
}

// Upload Document (Store private key rather than leaking raw public URLs)
exports.uploadDocument = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        status: false,
        msg: "No file uploaded",
        data: null,
      });
    }

    let document = new Document();

    if (req.body.customer) {
      document.customer = req.body.customer;
    }

    if (req.body.email && req.body.isEmployee) {
      document.email = req.body.email;
      document.isEmployee = req.body.isEmployee;
    }

    // UM3-037: Store private object key, avoiding raw public bucket exposure
    document.path = req.file.key;
    document.name = req.file.key;

    document.fileName = req.body.fileName;
    document.documentType = req.body.documentType;

    const data = await document.save();

    return res.status(200).json({
      status: true,
      msg: "File uploaded successfully (secured private storage)",
      data,
    });

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      status: false,
      msg: "An error occurred while uploading the file",
      data: null,
    });
  }
};


// Document List with Presigned URLs for authenticated private access (UM3-037)
exports.documentList = async (req, res) => {
  try {
    const { customer, email, isEmployee } = req.query;

    const filter = customer
      ? { customer }
      : (email && isEmployee ? { email: String(email).trim(), isEmployee: String(isEmployee) } : null);

    if (!filter) {
      return res.status(400).json({ message: "Missing customer or employee filter" });
    }

    const rawDocs = await Document.find(filter).lean();

    const expiresIn = getCappedPresignedExpiry(900);
    const isR2Configured = Boolean(process.env.R2_BUCKET_NAME && process.env.R2_ACCESS_KEY_ID);

    const documentList = await Promise.all(
      rawDocs.map(async (doc) => {
        const key = extractSafeStorageKey(doc);
        let presignedUrl = null;
        if (key && isR2Configured) {
          try {
            const safeDownloadName = String(doc.fileName || key.split('/').pop() || 'document').replace(/["\r\n]/g, '_');
            const command = new GetObjectCommand({
              Bucket: process.env.R2_BUCKET_NAME,
              Key: key,
              ResponseContentDisposition: `attachment; filename="${safeDownloadName}"`,
            });
            presignedUrl = await getSignedUrl(s3Client, command, { expiresIn });
          } catch (e) {
            // Ignore signing error for individual document; do not fall back to raw URL
          }
        }
        return {
          ...doc,
          path: key || undefined,
          name: key || undefined,
          presignedUrl,
          downloadUrl: `/api/document/stream/${doc._id}`,
          isPrivate: true,
        };
      })
    );

    res.json({
      documentList,
    });

  } catch (err) {
    console.error(err);

    res.status(500).json({
      message: "Server error",
    });
  }
};

// Generates an on-demand presigned URL for an authenticated & authorized document request (UM3-037)
exports.getPresignedUrl = async (req, res) => {
  const { id } = req.params;
  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid document ID" });
    }
    const document = await Document.findById(id);
    if (!document) {
      return res.status(404).json({ message: "Document not found" });
    }

    if (!req.user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    const allowed = await canAccessDocument(req.user, document, "read");
    if (!allowed) {
      return res.status(403).json({ message: "Not authorized to access this document" });
    }

    const key = extractSafeStorageKey(document);
    if (!key) {
      return res.status(404).json({ message: "Document storage key not found" });
    }

    const expiresIn = getCappedPresignedExpiry(900);
    const safeDownloadName = String(document.fileName || key.split('/').pop() || 'document').replace(/["\r\n]/g, '_');
    const command = new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${safeDownloadName}"`,
    });

    const presignedUrl = await getSignedUrl(s3Client, command, { expiresIn });

    return res.status(200).json({
      status: true,
      presignedUrl,
      expiresIn,
      fileName: document.fileName,
      documentType: document.documentType,
    });
  } catch (error) {
    console.error("Error generating presigned URL:", error);
    return res.status(500).json({
      message: "Error generating presigned URL",
    });
  }
};


// Authenticated proxy stream (never exposes R2 URLs; enforces CRM session & permission on every download)
exports.streamDocument = async (req, res) => {
  const { id } = req.params;
  try {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid document ID" });
    }
    const document = await Document.findById(id);
    if (!document) {
      return res.status(404).json({ message: "Document not found" });
    }

    const allowed = await canAccessDocument(req.user, document, "read");
    if (!allowed) {
      return res.status(403).json({ message: "Not authorized to access this document" });
    }

    const key = extractSafeStorageKey(document);
    if (!key) {
      return res.status(404).json({ message: "Document storage key not found" });
    }

    const command = new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
    });
    const obj = await s3Client.send(command);
    const bytes = obj?.Body?.transformToByteArray
      ? Buffer.from(await obj.Body.transformToByteArray())
      : await new Promise((resolve, reject) => {
          const chunks = [];
          obj.Body.on("data", (chunk) => chunks.push(chunk));
          obj.Body.on("end", () => resolve(Buffer.concat(chunks)));
          obj.Body.on("error", reject);
        });

    const safeDownloadName = String(document.fileName || key.split("/").pop() || "document").replace(/["\r\n]/g, "_");
    res.set({
      "Content-Type": obj.ContentType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeDownloadName}"`,
      "Content-Length": bytes.length,
      "Cache-Control": "private, no-store",
    });
    return res.status(200).send(bytes);
  } catch (error) {
    if (error?.name === "NoSuchKey" || error?.Code === "NoSuchKey" || error?.$metadata?.httpStatusCode === 404) {
      return res.status(404).json({ message: "Document file not found in storage" });
    }
    console.error("Error streaming document:", error);
    return res.status(500).json({
      message: "Error streaming document",
    });
  }
};

// Download File (Restricted: only signs keys backed by an authorized Document record in MongoDB)
exports.downloadFile = async (req, res) => {
  const rawFilename = String(req.params.filename || '').trim();

  try {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    if (!rawFilename || rawFilename.includes('..') || rawFilename.includes('\\')) {
      return res.status(400).json({ message: "Invalid document key" });
    }

    const normalized = rawFilename.replace(/^\/+/, '');
    const candidates = Array.from(new Set([
      normalized,
      normalized.startsWith('documents/') ? normalized : `documents/${normalized}`,
    ]));

    const document = await Document.findOne({
      $or: [
        { name: { $in: candidates } },
        { path: { $in: candidates } },
      ],
    });

    if (!document) {
      return res.status(404).json({ message: "Document not found" });
    }

    const allowed = await canAccessDocument(req.user, document, "read");
    if (!allowed) {
      return res.status(403).json({ message: "Not authorized to download this document" });
    }

    const safeKey = extractSafeStorageKey(document);
    if (!safeKey) {
      return res.status(404).json({ message: "Document storage key not found" });
    }

    const safeDownloadName = String(document.fileName || safeKey.split('/').pop() || 'document').replace(/["\r\n]/g, '_');
    const command = new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: safeKey,
      ResponseContentDisposition: `attachment; filename="${safeDownloadName}"`,
    });

    // Signed URL valid for 60 seconds
    const signedUrl = await getSignedUrl(
      s3Client,
      command,
      { expiresIn: 60 }
    );

    return res.redirect(signedUrl);

  } catch (error) {
    console.error("Error generating signed URL:", error);

    return res.status(500).json({
      message: "Error downloading file",
    });
  }
};


// Delete Document
exports.deleteDocument = async (req, res) => {
  const documentId = req.params.id;

  try {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    if (!mongoose.Types.ObjectId.isValid(documentId)) {
      return res.status(400).json({ message: "Invalid document ID" });
    }

    const document = await Document.findById(documentId);

    if (!document) {
      return res.status(404).json({
        message: "Document not found",
      });
    }

    const allowed = await canAccessDocument(req.user, document, "delete");
    if (!allowed) {
      return res.status(403).json({
        message: "Not authorized to delete this document",
      });
    }

    // Delete file from Cloudflare R2 using validated key
    const safeKey = extractSafeStorageKey(document);
    if (safeKey) {
      const command = new DeleteObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: safeKey,
      });

      await s3Client.send(command);
    }

    // Delete MongoDB record
    await Document.findByIdAndDelete(documentId);

    return res.status(200).json({
      message: "Document deleted successfully",
    });

  } catch (err) {
    console.error("Error deleting document:", err);

    return res.status(500).json({
      message: "Server error",
    });
  }
};