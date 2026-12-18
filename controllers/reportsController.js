const Quote = require('../models/finance');
const Invoice = require('../models/invoice');
const Appointment = require('../models/appointmentModel');
const { roundToCents } = require('../utils/moneyCalculator');

function parseDateRange(startDate, endDate) {
  const end = endDate ? new Date(endDate) : new Date();
  if (Number.isNaN(end.getTime())) {
    return null;
  }
  end.setHours(23, 59, 59, 999);

  const start = startDate
    ? new Date(startDate)
    : new Date(end.getFullYear(), end.getMonth(), 1);
  if (Number.isNaN(start.getTime())) {
    return null;
  }
  start.setHours(0, 0, 0, 0);
  return { start, end };
}

exports.getReportsSummary = async (req, res) => {
  try {
    const range = parseDateRange(req.query.startDate, req.query.endDate);
    if (!range) {
      return res.status(400).json({ success: false, message: 'Invalid startDate or endDate' });
    }
    const { start, end } = range;
    const dateFilter = { createdAt: { $gte: start, $lte: end } };

    const [quotes, invoices, appointments] = await Promise.all([
      Quote.find({ ...dateFilter, deleted: { $ne: true } }).select('Status total createdAt').lean(),
      Invoice.find({ ...dateFilter, deleted: { $ne: true } }).select('Status total paidAmount date createdAt').lean(),
      Appointment.find({
        $or: [
          { date: { $gte: start, $lte: end } },
          { startTime: { $gte: start, $lte: end } },
          { createdAt: { $gte: start, $lte: end } },
        ],
        deleted: { $ne: true },
      })
        .populate('assignedEmployees', 'firstName lastName username name')
        .select('assignedEmployees date startTime endTime status createdAt')
        .lean(),
    ]);

    // 1. Quote Conversion
    const totalQuotes = quotes.length;
    const acceptedQuotes = quotes.filter((q) => {
      const s = String(q.Status || '').trim().toLowerCase();
      return s === 'accepted' || s === 'converted' || s === 'approved';
    }).length;
    const conversionRate = totalQuotes > 0 ? roundToCents((acceptedQuotes / totalQuotes) * 100) : 0;

    // 2. Revenue per Month
    const revenueMap = {};
    for (const inv of invoices) {
      const d = inv.date ? new Date(inv.date) : new Date(inv.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!revenueMap[monthKey]) {
        revenueMap[monthKey] = { month: monthKey, invoiceCount: 0, totalInvoiced: 0, totalPaid: 0 };
      }
      revenueMap[monthKey].invoiceCount += 1;
      revenueMap[monthKey].totalInvoiced += Number(inv.total || 0);
      revenueMap[monthKey].totalPaid += Number(inv.paidAmount || 0);
    }
    const revenueByMonth = Object.values(revenueMap)
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((r) => ({
        ...r,
        totalInvoiced: roundToCents(r.totalInvoiced),
        totalPaid: roundToCents(r.totalPaid),
      }));

    // 3. Hours per Employee
    const hoursMap = {};
    for (const appt of appointments) {
      let hrs = 0;
      if (appt.startTime && appt.endTime) {
        const diffMs = new Date(appt.endTime).getTime() - new Date(appt.startTime).getTime();
        if (diffMs > 0) hrs = diffMs / (1000 * 60 * 60);
      }
      const emps = Array.isArray(appt.assignedEmployees) ? appt.assignedEmployees : [];
      for (const emp of emps) {
        if (!emp?._id) continue;
        const empId = String(emp._id);
        const empName =
          emp.name ||
          emp.username ||
          `${emp.firstName || ''} ${emp.lastName || ''}`.trim() ||
          'Staff';
        if (!hoursMap[empId]) {
          hoursMap[empId] = { employeeId: empId, employeeName: empName, appointments: 0, totalHours: 0 };
        }
        hoursMap[empId].appointments += 1;
        hoursMap[empId].totalHours += hrs;
      }
    }
    const hoursByEmployee = Object.values(hoursMap)
      .sort((a, b) => b.totalHours - a.totalHours)
      .map((h) => ({ ...h, totalHours: roundToCents(h.totalHours) }));

    return res.status(200).json({
      success: true,
      range: { startDate: start.toISOString(), endDate: end.toISOString() },
      quoteConversion: { totalQuotes, acceptedQuotes, conversionRate },
      revenueByMonth,
      hoursByEmployee,
    });
  } catch (error) {
    console.error('[reportsController] getReportsSummary error:', error);
    return res.status(500).json({ success: false, message: 'Failed to generate reports' });
  }
};
