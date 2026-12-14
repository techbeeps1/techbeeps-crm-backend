const LogCommunication = require("../models/logCommunication");
const { ObjectId } = require("mongodb");

function buildEntityOrClauses(query = {}) {
  const orClauses = [];
  if (query.customerId && ObjectId.isValid(query.customerId)) {
    orClauses.push({ customerId: new ObjectId(query.customerId) });
  }
  if (query.financeId && ObjectId.isValid(query.financeId)) {
    orClauses.push({ financeId: new ObjectId(query.financeId) });
  }
  if (query.invoiceId && ObjectId.isValid(query.invoiceId)) {
    orClauses.push({ invoiceId: new ObjectId(query.invoiceId) });
  }
  return orClauses;
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildCommunicationTypeFilter(rawType) {
  const normalized = String(rawType || "").trim().toLowerCase();
  if (!normalized || normalized === "all") return null;
  const regexFilter = { $regex: `^${escapeRegex(normalized)}$`, $options: "i" };
  if (normalized === "email") {
    return {
      $or: [
        { communicationType: regexFilter },
        { communicationType: null },
        { communicationType: "" },
        { communicationType: { $exists: false } },
      ],
    };
  }
  return { communicationType: regexFilter };
}

exports.logCommunication = async (req, res) => {
  try {
    const logCommunication = new LogCommunication();
    if (req.body && req.body.logCommunicationFormData && req.body.logCommunicationFormData.customerId) {
      logCommunication.communicationType = req.body.logCommunicationFormData.communicationType;
      logCommunication.sender = req.body.logCommunicationFormData.sender;
      logCommunication.date = req.body.logCommunicationFormData.date;
      logCommunication.message = req.body.logCommunicationFormData.message;
      logCommunication.customerId = new ObjectId(req.body.logCommunicationFormData.customerId);
    } else {
      logCommunication.communicationType = req.body.communicationType;
      logCommunication.sender = req.body.sender;
      logCommunication.date = req.body.date;
      logCommunication.message = req.body.message;
      if (req.body.customerId && ObjectId.isValid(req.body.customerId)) {
        logCommunication.customerId = new ObjectId(req.body.customerId);
      } else if (req.body.financeId && ObjectId.isValid(req.body.financeId)) {
        logCommunication.financeId = new ObjectId(req.body.financeId);
      } else if (req.body.invoiceId && ObjectId.isValid(req.body.invoiceId)) {
        logCommunication.invoiceId = new ObjectId(req.body.invoiceId);
      }
    }

    const result = await logCommunication.save();
    return res.status(200).json({
      msg: "Send Successfully",
      data: result,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
};


exports.logCommunicationList = async (req, res) => {
  try {
    const orClauses = buildEntityOrClauses(req.query);
    if (orClauses.length === 0) {
      return res.json({
        totalLog: 0,
        allTotalLog: 0,
        currentCommunicationPage: 1,
        totalPages: 1,
        logList: [],
        typeCounts: { all: 0, email: 0, call: 0, sms: 0, whatsapp: 0 },
      });
    }

    const baseMatch = { $or: orClauses };
    const typeFilter = buildCommunicationTypeFilter(req.query.communicationType);
    const listMatch = typeFilter ? { $and: [baseMatch, typeFilter] } : baseMatch;

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const logPageSize = Math.max(1, parseInt(req.query.limit || req.query.logPageSize, 10) || 5);
    const sortField = 'sender';
    const pipeline = [
      { $match: listMatch },
      {
        $sort: { [sortField]: 1, createdAt: -1 },
      },
      {
        $skip: (page - 1) * logPageSize,
      },
      {
        $limit: logPageSize,
      },
    ];

    const typeBreakdownPipeline = [
      { $match: baseMatch },
      {
        $group: {
          _id: {
            $toLower: {
              $ifNull: [
                { $cond: [{ $eq: ["$communicationType", ""] }, "email", "$communicationType"] },
                "email",
              ],
            },
          },
          count: { $sum: 1 },
        },
      },
    ];

    const [logCommunicationList, filteredTotalLog, typeRows] = await Promise.all([
      LogCommunication.aggregate(pipeline),
      LogCommunication.countDocuments(listMatch),
      LogCommunication.aggregate(typeBreakdownPipeline),
    ]);

    const typeCounts = { all: 0, email: 0, call: 0, sms: 0, whatsapp: 0 };
    for (const row of typeRows) {
      const count = Number(row?.count || 0);
      typeCounts.all += count;
      const key = String(row?._id || "email").toLowerCase();
      if (Object.prototype.hasOwnProperty.call(typeCounts, key)) {
        typeCounts[key] += count;
      }
    }

    return res.json({
      totalLog: filteredTotalLog,
      allTotalLog: typeCounts.all,
      currentCommunicationPage: page,
      totalPages: Math.max(1, Math.ceil(filteredTotalLog / logPageSize)),
      logList: logCommunicationList,
      typeCounts,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Server error' });
  }
};


exports.logCommunicationCount = async (req, res) => {
  try {
    const orClauses = buildEntityOrClauses(req.query);
    if (orClauses.length === 0) {
      return res.json({ totalLog: 0 });
    }

    const totalLog = await LogCommunication.countDocuments({ $or: orClauses });
    return res.json({ totalLog });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
};
