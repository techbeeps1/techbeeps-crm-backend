const dns = require('dns');
try { dns.setServers(['8.8.8.8', '8.8.4.4']); } catch (_) {}
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const mongoose = require("mongoose");

const helmet = require('helmet');

const server = express();

// Security HTTP Headers via Helmet (Task 17 [UM3-032])
server.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: false,
}));

const expressWs = require("express-ws");

const { getWss, applyTo } = expressWs(server);

const allowedOrigins = [
  'http://localhost:5173',
  'https://universal-movers-front.vercel.app',
  'https://universal-movers-front-3wr2.vercel.app',
  'https://techbeepcrm.netlify.app',
  'https://osnl-videos.s3.eu-north-1.amazonaws.com',
];

server.use((req, res, next) => {
  const origin = req.headers.origin;
  const isAllowed = !origin ||
    allowedOrigins.includes(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
    (origin && /\.vercel\.app$/.test(new URL(origin).hostname));
  if (isAllowed) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
  }
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Correlation-ID, X-Idempotency-Key, X-Allow-Duplicate');
  res.setHeader('Access-Control-Expose-Headers', 'X-Correlation-ID, X-Idempotency-Key');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

// Health check endpoint for frontend connectivity probe & uptime monitoring
server.get('/health', (req, res) => res.status(200).json({ status: 'ok', time: new Date().toISOString() }));
server.get('/api/health', (req, res) => res.status(200).json({ status: 'ok', time: new Date().toISOString() }));

const { correlationMiddleware } = require("./middlewares/correlationMiddleware");
const { errorMiddleware, responseErrorSanitizerMiddleware } = require("./middlewares/errorMiddleware");
server.use(correlationMiddleware);
server.use(responseErrorSanitizerMiddleware);

// MongoDB connection singleton & caching for serverless (Vercel) + persistent servers
let cachedDbConnection = null;

async function connectToMongoDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  if (cachedDbConnection) {
    return cachedDbConnection;
  }

  try {
    const dns = require('dns');
    try {
      dns.setServers(['8.8.8.8', '8.8.4.4']);
    } catch (dnsErr) {
      // dns.setServers might fail in sandboxed or serverless environments
    }

    const mongoURI = process.env.MONGO_URI || process.env.MONGO_URL;
    if (!mongoURI) {
      throw new Error('MONGO_URI is not defined in environment variables');
    }

    cachedDbConnection = mongoose.connect(mongoURI, {
      retryWrites: true,
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
    }).then((m) => {
      console.log('Connected to MongoDB Atlas!');
      try {
        const { seedDefaultSettingsIfEmpty } = require('./services/pricingEngineV3Service');
        seedDefaultSettingsIfEmpty().catch(() => {});
      } catch (seedErr) {}
      return m;
    }).catch((err) => {
      cachedDbConnection = null;
      console.error('Error connecting to MongoDB:', err);
      throw err;
    });

    return await cachedDbConnection;
  } catch (error) {
    cachedDbConnection = null;
    console.error('Error in connectToMongoDB:', error);
    throw error;
  }
}

// Eagerly initiate database connection in background
connectToMongoDB().catch((err) => {
  console.error('[Startup DB Connect Error]', err.message);
});

// Database connection middleware: ensures MongoDB is connected before handling DB-dependent requests
server.use(async (req, res, next) => {
  if (req.method === 'OPTIONS' || req.path === '/health' || req.path === '/api/health' || req.path === '/') {
    return next();
  }
  try {
    await connectToMongoDB();
    next();
  } catch (err) {
    console.error('[DB Middleware Error]', err.message);
    return res.status(500).json({
      error: 'DATABASE_CONNECTION_ERROR',
      message: 'Service temporarily unavailable due to a database connection issue.',
    });
  }
});

server.use('/uploads', express.static(path.join(__dirname, 'uploads')));
server.use(express.static(path.join(__dirname, 'uploads')));
server.use(bodyParser.json({ limit: '50mb' }));
server.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));

// Register all core Mongoose models to prevent MissingSchemaError on cross-model populate
require("./models/customer");
require("./models/addressModel");
require("./models/user");
require("./models/PackageModel");
require("./models/documentTemplateModel");
require("./models/jobSchedule");
require("./models/salesgroupModel");
require("./models/invoice");
require("./models/finance");
require("./models/companyModel");
require("./models/appSettingModel");
require("./models/pricingSettingsModel");
require("./models/notificationModel");
require("./models/chatMessageModel");

const emailRoutes = require("./routes/emailRoutes");
const userRoutes = require("./routes/userRoutes");
const leadRoutes = require("./routes/leadRoutes");
const customerRoutes = require("./routes/customerRoutes");
const chatHttpRoutes = require("./routes/chatHttpRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const financeRoutes = require("./routes/financeRoutes");
const invoiceRoutes = require("./routes/invoiceRoutes");
const uploadDocumentRoutes = require("./routes/uploadDocumentRoutes");
const logCommunicationRoutes = require("./routes/logCommunicationRoutes");
const jobScheduleRoutes = require("./routes/jobScheduleRoutes");
const importRoutes = require("./routes/importRoutes");
const reportingRoutes = require("./routes/reportingRoutes");
const emailTemplateRoutes = require("./routes/emailTemplateRoutes");
const commentRoutes = require("./routes/commentRoutes");
const wareHouseRoutes = require("./routes/Resources/wareHouseRoutes");
const movingBoxRoutes = require("./routes/Resources/movingBoxRoutes");
const materialStockRoutes = require("./routes/Resources/materialStockRoutes");
const materialSupplierRoutes = require("./routes/Resources/materialSupplierRoutes");
const staffRoutes = require("./routes/Resources/staffRoutes");
const teamRoutes = require("./routes/Resources/teamRoutes");
const vehicleRoutes = require("./routes/Resources/vehicleRoutes");
const storageLoactionRoutes = require("./routes/Resources/storageLoactionRoutes");
const storageRoutes = require("./routes/Resources/stroageRoutes");

//const quoteRoutes = require("./routes/FinanceInvoice/quoteRoutes");
const newsItemsRoutes = require("./routes/Communication/newsItemsRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const companyRoutes = require("./routes/companyRoutes");
const packageRoutes = require("./routes/packageRoutes");
const salesGroupRoutes = require("./routes/salesGroupRoutes");
const documentTemplateRoutes = require("./routes/documenttemplateRoutes");
const taskRoutes = require("./routes/taskRoutes");
const dynamicInputController = require('./routes/dynamicinputRoutes')
const appointmentRoutes = require("./routes/appointmentRoutes")
const activityRoutes = require("./routes/activityRoutes");
const appSettingsRoutes = require("./routes/appSettingRoutes")
const valuationRoutes = require('./routes/Valuation/valuationRoutes');
const routingRoutes = require('./routes/routingRoutes');
const pricingV3Routes = require('./routes/pricingV3Routes');
//const iconRoutes = require('./routes/Valuation/iconRoutes');
const employabilityRoutes = require("./routes/employabilityRoutes");
const leaveRoutes = require("./routes/leaveRoutes");
const availabilityRoutes = require("./routes/availabilityRoutes");
const hoursRoutes = require("./routes/hoursRoutes");
const declarationRoutes = require("./routes/declarationRoutes");
const damageClaimRoutes = require("./routes/damageClaimRoutes");
const trashRoutes = require("./routes/trashRoutes");
const authMiddleware = require("./middlewares/authMiddlerware");


server.get("/", (req, res) => {
  res.send("Updated CRM backend is running on vercel");
});

server.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date() });
});

// Vercel Cron endpoint for recurring storage billing (CRON_SECRET protected)
server.get("/api/cron/storage-billing", async (req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers?.authorization || "";
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ success: false, message: "Unauthorized cron invocation" });
  }
  try {
    const { processRecurringStorageBilling } = require("./utils/storageBillingScheduler");
    const result = await processRecurringStorageBilling(new Date());
    return res.status(200).json(result);
  } catch (err) {
    console.error("[Cron Storage Billing Error]:", err);
    return res.status(500).json({ success: false, message: "Failed to process recurring storage billing." });
  }
});

// valuation routes 
// setting routes (public company details and settings)
server.use("/api", companyRoutes);
server.use("/api", appSettingsRoutes);

// valuation routes 
server.use("/api", valuationRoutes);
server.use("/api/routing", routingRoutes);
server.use("/api/pricing-v3", pricingV3Routes);
//server.use('/api/icons', iconRoutes);

server.use("/api", documentTemplateRoutes);

server.use("/api/task", authMiddleware, taskRoutes);

// user routes
server.use("/user", userRoutes);
server.use("/email", emailRoutes)
server.use("/api/notifications", notificationRoutes);
server.use("/api/chat", chatHttpRoutes);
server.use("/chatBackend", chatHttpRoutes);

server.use("/customer", authMiddleware, customerRoutes);
server.use("/invoice", authMiddleware, invoiceRoutes);
server.use("/api", paymentRoutes);
server.use('/api/packages', packageRoutes);
server.use("/api/sale_group", salesGroupRoutes);

server.use('/api/appointment', authMiddleware, appointmentRoutes);
server.use('/api/employability', authMiddleware, employabilityRoutes);
server.use('/api/leave', authMiddleware, leaveRoutes);
server.use('/api/availability', authMiddleware, availabilityRoutes);
server.use('/api/hours', authMiddleware, hoursRoutes);
server.use('/api/declarations', authMiddleware, declarationRoutes);
server.use('/api/damage-claims', authMiddleware, damageClaimRoutes);

server.use("/api/activities", activityRoutes);
server.use("/api", authMiddleware, teamRoutes);
server.use("/api/input", dynamicInputController);

//server.use("/quote", quoteRoutes);
server.use("/finance", financeRoutes);
server.use("/leads", authMiddleware, leadRoutes);

server.use("/api", uploadDocumentRoutes);
server.use("/api/admin/trash", trashRoutes);

server.use("/api", logCommunicationRoutes);
server.use("/api", jobScheduleRoutes);
server.use("/api/import", importRoutes);
server.use("/api", reportingRoutes);
server.use("/api", emailTemplateRoutes);
server.use("/api", commentRoutes);

// resources routes (authenticated internal operations)
server.use("/api", authMiddleware, wareHouseRoutes);
server.use("/api", authMiddleware, movingBoxRoutes);
server.use("/api", authMiddleware, materialStockRoutes);
server.use("/api", authMiddleware, materialSupplierRoutes);
server.use("/api", authMiddleware, vehicleRoutes);
server.use("/api", authMiddleware, storageLoactionRoutes);
server.use("/api", authMiddleware, storageRoutes);


//server.use("/api", staffRoutes);
server.use('/Communication', authMiddleware, newsItemsRoutes);
server.use('/api/reports', require('./routes/reportsRoutes'));

// EXEC-38: Management Dashboard KPI Definitions Endpoint
const dashboardController = require("./controllers/dashboardController");
server.get("/api/dashboard/kpis", authMiddleware, dashboardController.getDashboardKpis);

// EXEC-37: System Historical Data Inventory & Migration Rehearsal Endpoint
const { runMigrationDryRun } = require('./scripts/migrationDryRun');
server.get('/api/system/migration-audit', authMiddleware, async (req, res) => {
  try {
    const isLive = Boolean(req.query.mode === 'live' && req.user && req.user.role === 'Admin');
    const report = await runMigrationDryRun({ isLive });
    return res.status(200).json({
      success: true,
      data: report,
    });
  } catch (err) {
    console.error('[migration-audit error]', err);
    return res.status(500).json({
      success: false,
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to run migration audit.',
    });
  }
});

// EXEC-40: Final Release Acceptance Gate & Rollback Rehearsal Endpoint
const { runRollbackRehearsal } = require('./scripts/releaseRollbackRehearsal');
server.get('/api/system/rollback-audit', authMiddleware, async (req, res) => {
  try {
    if (req.user?.role !== 'Admin') {
      return res.status(403).json({
        success: false,
        error: 'FORBIDDEN',
        message: 'Only Admin can execute release rollback audits',
      });
    }
    const isLive = Boolean(req.query.mode === 'live');
    const report = await runRollbackRehearsal({ isLive });
    return res.status(200).json({
      success: true,
      data: report,
    });
  } catch (err) {
    console.error('[rollback-audit error]', err);
    return res.status(500).json({
      success: false,
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to run rollback audit.',
    });
  }
});

// EXEC-09: Centralized API 404 handler for unknown endpoints
server.use((req, res, next) => {
  const correlationId = req.correlationId || req.headers['x-correlation-id'] || null;
  res.status(404).json({
    error: 'NOT_FOUND',
    message: `API endpoint '${req.method} ${req.originalUrl}' not found`,
    correlationId,
  });
});

// Task 19 [UM3-076]: Centralized Safe Error Middleware (Strips raw database errors & stack traces)
server.use(errorMiddleware);

function assertRequiredSecrets() {
  if (!process.env.JWT_SECRET || !String(process.env.JWT_SECRET).trim()) {
    console.error('[FATAL] JWT_SECRET environment variable is required. Refusing to start server.');
    if (require.main === module) {
      process.exit(1);
    }
    throw new Error('JWT_SECRET environment variable is required');
  }
}

async function startServer() {
  assertRequiredSecrets();
  try {
    await connectToMongoDB();
    const port = process.env.PORT || 8080;
    server.listen(port, () => {
      console.log(`Server started on port ${port}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
  }
}

if (process.env.NODE_ENV === 'production') {
  assertRequiredSecrets();
}

if (require.main === module) {
  startServer();
}

module.exports = server;
