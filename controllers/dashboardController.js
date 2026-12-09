const Customer = require('../models/customer');
const Invoice = require('../models/invoice');
const Finance = require('../models/finance');
const JobSchedule = require('../models/jobSchedule');
const Lead = require('../models/lead');
const NewsItems = require('../models/Communication/newsItems');
const { activeFilter } = require('../utils/softDeleteUtil');

const isTestRecord = (doc) => {
  if (!doc) return false;
  if (doc.isTest === true) return true;
  const code = String(doc.index || doc.invoiceNumber || doc.quoteNumber || '').trim();
  return /^(TEST|QA|DUMMY)[-_]/i.test(code);
};

exports.getDashboardKpis = async (req, res) => {
  try {
    const userRole = req.user?.role || 'Staff';

    // 1. Financials (Available to Admin and Management)
    // P03: Count only issued invoices (exclude drafts, cancelled/void, soft-deleted, and test invoices).
    // Credit notes reduce open balanceDue, but are NEVER counted as money received (totalPaid).
    const rawInvoices = await Invoice.find(
      activeFilter({
        Status: { $nin: ['Draft', 'draft', 'Cancelled', 'cancelled', 'Void', 'void'] },
      })
    ).select('index invoiceNumber total paid credited balanceDue subTotal Status payment createdAt isTest');
    const invoices = rawInvoices.filter((inv) => !isTestRecord(inv));
    let totalInvoiced = 0;
    let totalPaid = 0;
    let totalCredited = 0;
    let totalOutstanding = 0;
    let paidCount = 0;
    let pendingCount = 0;

    for (const inv of invoices) {
      const t = Number(inv.total) || 0;
      const p = Number(inv.paid) || 0;
      const c = Number(inv.credited) || 0;
      const bal = (inv.balanceDue !== undefined && !isNaN(Number(inv.balanceDue)))
        ? Math.max(0, Number(inv.balanceDue))
        : Math.max(0, t - p - c);

      totalInvoiced += t;
      totalPaid += p;
      totalCredited += c;
      totalOutstanding += bal;

      if (bal <= 0.005 && t > 0) {
        paidCount++;
      } else {
        pendingCount++;
      }
    }

    // 2. CRM Metrics (canonical KPI definitions shared with CustomerList & LeadList)
    const totalCustomers = await Customer.countDocuments(activeFilter({ type: 'Customer' }));
    const totalLeads = await Lead.countDocuments(activeFilter());
    const convertedLeads = await Lead.countDocuments(
      activeFilter({ status: { $in: ['Converted', 'converted'] } })
    );
    const activeLeads = await Lead.countDocuments(
      activeFilter({
        status: { $nin: ['Converted', 'converted', 'Lost', 'lost', 'Rejected', 'rejected', 'Not Interested'] },
      })
    );
    const conversionRate = totalLeads > 0 ? Number(((convertedLeads / totalLeads) * 100).toFixed(1)) : 0;

    // 3. Operations & Jobs
    const totalJobs = await JobSchedule.countDocuments(activeFilter());
    const activeJobs = await JobSchedule.countDocuments(
      activeFilter({ status: { $nin: ['COMPLETED', 'CANCELLED', 'Draft', 'draft'] } })
    );
    const completedJobs = await JobSchedule.countDocuments(activeFilter({ status: 'COMPLETED' }));

    // 4. Quotes & Offers (P03: exclude superseded versions, soft-deleted, and test quotes)
    const rawQuotes = await Finance.find(
      activeFilter({
        isSuperseded: { $ne: true },
        status: { $nin: ['Superseded', 'superseded'] },
      })
    ).select('index quoteNumber status total isTest');
    const activeQuotesList = rawQuotes.filter((q) => !isTestRecord(q));
    const totalQuotes = activeQuotesList.length;
    const acceptedQuotes = activeQuotesList.filter((q) => q.status === 'Accepted').length;
    const totalProposalsValue = Number(
      activeQuotesList.reduce((acc, q) => acc + (Number(q.total) || 0), 0).toFixed(2)
    );
    const quoteAcceptanceRate = totalQuotes > 0 ? Number(((acceptedQuotes / totalQuotes) * 100).toFixed(1)) : 0;

    // 5. Recent Announcements (Scoped by visibility)
    const newsFilter = {};
    if (userRole !== 'Admin' && userRole !== 'Manager') {
      newsFilter.publishAt = { $lte: new Date() };
    }
    const recentNews = await NewsItems.find(newsFilter)
      .sort({ publishAt: -1, createdAt: -1 })
      .limit(4)
      .select('title body publishAt publisherName createdAt');

    const kpiPayload = {
      financials: {
        totalInvoiced: Number(totalInvoiced.toFixed(2)),
        totalPaid: Number(totalPaid.toFixed(2)),
        totalCredited: Number(totalCredited.toFixed(2)),
        totalOutstanding: Number(totalOutstanding.toFixed(2)),
        collectionRatePercentage: totalInvoiced > 0 ? Number(((totalPaid / totalInvoiced) * 100).toFixed(1)) : 0,
        totalInvoicesCount: invoices.length,
        paidInvoicesCount: paidCount,
        pendingInvoicesCount: pendingCount,
      },
      crm: {
        totalCustomers,
        totalLeads,
        activeLeads,
        convertedLeads,
        conversionRatePercentage: conversionRate,
      },
      operations: {
        totalJobs,
        activeJobs,
        completedJobs,
      },
      quotes: {
        totalQuotes,
        acceptedQuotes,
        totalProposalsValue,
        acceptanceRatePercentage: quoteAcceptanceRate,
      },
      recentAnnouncements: recentNews.map(n => ({
        id: n._id,
        _id: n._id,
        title: n.title,
        body: n.body,
        publishAt: n.publishAt || n.createdAt,
        publisherName: n.publisherName || 'Management',
      })),
      timestamp: new Date().toISOString(),
    };

    return res.status(200).json({
      success: true,
      data: kpiPayload,
    });
  } catch (error) {
    console.error('[getDashboardKpis error]', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve dashboard KPIs',
      error: error.message,
    });
  }
};

